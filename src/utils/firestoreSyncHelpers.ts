import {
  DEFAULT_CATEGORIES,
  type CoursePlaylist,
  type DailyLogEntry,
  type ExamTarget,
  type StudyAppState,
  type VideoItem,
} from '../types/study';
import { sanitizeExamTargets } from './agsCountdown';
import { MAX_VIDEOS_PER_COURSE, sanitizeCourse, sanitizeCourseId } from './storage';
import { sanitizeVideoBookmarks } from './videoBookmarks';

/** Leave comfortable headroom under Firestore's hard 1,048,576-byte document limit. */
export const MAX_COURSE_DOC_BYTES = 900_000;
export const FIRESTORE_DEBOUNCE_MS = 3_000;
export const FIRESTORE_MAX_WAIT_MS = 15_000;

export interface SyncFingerprint {
  profileHash: string;
  courseHashes: Record<string, string>;
}

export interface DirtyCloudChanges {
  profileDirty: boolean;
  dirtyCourseIds: string[];
  deletedCourseIds: string[];
}

export type ParsedCloudSnapshot =
  | { status: 'empty' }
  | {
      status: 'ok';
      state: StudyAppState;
      updatedAtIso: string | null;
      hasProfileDoc: boolean;
      knownCourseIds: string[];
    }
  | {
      status: 'corrupted';
      reason: string;
    };

function normalizeCategories(rawCategories: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const cat of rawCategories) {
    if (typeof cat !== 'string') continue;
    const cleaned = cat.trim().slice(0, 40);
    if (!cleaned) continue;
    const key = cleaned.toLocaleLowerCase('tr-TR');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 30) break;
  }
  return out.length > 0 ? out : [...DEFAULT_CATEGORIES];
}

function normalizeByCourse(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, number> = {};
  let count = 0;
  for (const [rawId, rawMin] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 50) break;
    if (typeof rawMin !== 'number' || !Number.isFinite(rawMin)) continue;
    const mins = Math.round(rawMin);
    if (mins <= 0) continue;
    const id = sanitizeCourseId(rawId, '');
    if (!id) continue;
    out[id] = (out[id] ?? 0) + mins;
    count += 1;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeDailyLog(
  raw: Record<string, DailyLogEntry>
): Record<string, DailyLogEntry> {
  const entries = Object.entries(raw)
    .filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && v && typeof v === 'object')
    .sort(([a], [b]) => b.localeCompare(a));

  const out: Record<string, DailyLogEntry> = {};
  for (const [k, v] of entries) {
    const minutes = Number.isFinite(v.minutes) ? Math.max(0, Math.round(v.minutes)) : 0;
    const completedVideos = Number.isFinite(v.completedVideos)
      ? Math.max(0, Math.round(v.completedVideos))
      : 0;
    if (minutes === 0 && completedVideos === 0) continue;
    const byCourse = normalizeByCourse(v.byCourse);
    out[k] = { minutes, completedVideos, ...(byCourse ? { byCourse } : {}) };
    if (Object.keys(out).length >= 400) break;
  }
  return out;
}

function serializeExamTargets(raw: ExamTarget[] | undefined): Record<string, unknown>[] | undefined {
  const clean = sanitizeExamTargets(raw);
  if (!clean || clean.length === 0) return undefined;
  return clean.map((t) => ({
    id: t.id,
    title: t.title,
    ...(t.subtitle ? { subtitle: t.subtitle } : {}),
    targetDate: t.targetDate,
    ...(t.targetTime ? { targetTime: t.targetTime } : {}),
    ...(t.startDate ? { startDate: t.startDate } : {}),
    ...(t.presetKey ? { presetKey: t.presetKey } : {}),
  }));
}

function stripUndefinedVideoFields(video: VideoItem, idx: number): Record<string, unknown> {
  const durationSeconds = Math.max(1, Math.min(86400, Math.round(video.durationSeconds || 600)));
  const watchedSeconds = Math.max(
    0,
    Math.min(durationSeconds, Math.round(video.completed ? durationSeconds : video.watchedSeconds || 0))
  );

  const bookmarks = sanitizeVideoBookmarks(video.bookmarks, durationSeconds);

  const payload: Record<string, unknown> = {
    id: sanitizeCourseId(video.id, `vid-${idx}`),
    title: (video.title || 'Adsız Video').trim().slice(0, 240) || 'Adsız Video',
    durationSeconds,
    watchedSeconds,
    completed: Boolean(video.completed),
    notes: typeof video.notes === 'string' ? video.notes.slice(0, 4000) : '',
  };

  if (video.youtubeId) payload.youtubeId = video.youtubeId;
  if (video.completedAt && /^\d{4}-\d{2}-\d{2}$/.test(video.completedAt)) {
    payload.completedAt = video.completedAt;
  }
  if (video.lastWatchedAt && /^\d{4}-\d{2}-\d{2}$/.test(video.lastWatchedAt)) {
    payload.lastWatchedAt = video.lastWatchedAt;
  }
  if (video.bookmarked || bookmarks.length > 0) payload.bookmarked = true;
  if (bookmarks.length > 0) {
    payload.bookmarks = bookmarks.map((b) => ({
      id: b.id,
      timeSeconds: b.timeSeconds,
      note: b.note,
      ...(b.createdAt ? { createdAt: b.createdAt } : {}),
    }));
  }
  if (video.channel && video.channel.trim()) payload.channel = video.channel.trim().slice(0, 120);
  if (video.thumbnailUrl && /^https?:\/\//i.test(video.thumbnailUrl)) {
    payload.thumbnailUrl = video.thumbnailUrl.slice(0, 300);
  }
  return payload;
}

export function buildUserProfileDocData(
  uid: string,
  state: StudyAppState,
  timestampSentinel: unknown,
  isCreate: boolean
): Record<string, unknown> {
  const courseOrder = state.courses
    .slice(0, 50)
    .map((c, idx) => sanitizeCourseId(c.id, `course-${idx}`));

  const activeIds = state.courses
    .filter((c) => !c.deletedAt)
    .slice(0, 50)
    .map((c, idx) => sanitizeCourseId(c.id, `course-${idx}`));

  const activeCourseId =
    state.activeCourseId && activeIds.includes(state.activeCourseId)
      ? state.activeCourseId
      : activeIds[0] ?? null;

  const examTargets = serializeExamTargets(state.examTargets);
  const mutableFields: Record<string, unknown> = {
    activeCourseId,
    categories: normalizeCategories(state.categories),
    dailyLog: normalizeDailyLog(state.dailyLog),
    ...(examTargets ? { examTargets } : {}),
    theme: state.theme === 'dark' ? 'dark' : 'light',
    courseOrder,
    updatedAt: timestampSentinel,
  };

  if (isCreate) {
    return {
      uid,
      version: 1,
      ...mutableFields,
      createdAt: timestampSentinel,
    };
  }
  return mutableFields;
}

export function estimateUtf8Bytes(value: unknown): number {
  const json = JSON.stringify(value);
  return new TextEncoder().encode(json).length;
}

export function buildCourseDocData(
  uid: string,
  course: CoursePlaylist,
  timestampSentinel: unknown,
  isCreate: boolean
): { courseId: string; data: Record<string, unknown>; byteSize: number } {
  const courseId = sanitizeCourseId(course.id, 'course');
  const videos = course.videos.slice(0, MAX_VIDEOS_PER_COURSE).map((v, i) => stripUndefinedVideoFields(v, i));

  const studyDays = Array.isArray(course.plan?.studyDays)
    ? Array.from(
        new Set(
          course.plan.studyDays.filter((d) => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6)
        )
      ).sort((a, b) => a - b)
    : [1, 2, 3, 4, 5];

  const manualDayOverrides: Record<string, string> = {};
  if (course.manualDayOverrides && typeof course.manualDayOverrides === 'object') {
    let count = 0;
    for (const [k, v] of Object.entries(course.manualDayOverrides)) {
      if (count >= 250) break;
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && k.trim().length > 0 && k.length <= 80) {
        manualDayOverrides[k] = v;
        count += 1;
      }
    }
  }

  const mutableFields: Record<string, unknown> = {
    title: (course.title || 'Adsız Liste').trim().slice(0, 160) || 'Adsız Liste',
    category: (course.category || 'Genel').trim().slice(0, 40) || 'Genel',
    videos,
    plan: {
      dailyMinutes: Math.max(15, Math.min(600, Math.round(course.plan?.dailyMinutes || 60))),
      ...(course.plan?.goalMode === 'days' ||
      course.plan?.goalMode === 'date' ||
      course.plan?.goalMode === 'minutes' ||
      course.plan?.goalMode === 'free'
        ? { goalMode: course.plan.goalMode }
        : {}),
      ...(typeof course.plan?.targetDays === 'number' && Number.isFinite(course.plan.targetDays)
        ? { targetDays: Math.max(1, Math.min(365, Math.round(course.plan.targetDays))) }
        : {}),
      ...(typeof course.plan?.targetEndDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(course.plan.targetEndDate)
        ? { targetEndDate: course.plan.targetEndDate }
        : {}),
      studyDays: studyDays.length > 0 ? studyDays : [1, 2, 3, 4, 5],
      playbackSpeed:
        typeof course.plan?.playbackSpeed === 'number' &&
        course.plan.playbackSpeed >= 0.5 &&
        course.plan.playbackSpeed <= 3
          ? course.plan.playbackSpeed
          : 1,
      startDate:
        typeof course.plan?.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(course.plan.startDate)
          ? course.plan.startDate
          : '2026-01-01',
      bufferMinutesPerVideo: Math.max(
        0,
        Math.min(30, Math.round(course.plan?.bufferMinutesPerVideo || 0))
      ),
    },
    manualDayOverrides,
    updatedAt: timestampSentinel,
  };

  if (course.channel && course.channel.trim()) {
    mutableFields.channel = course.channel.trim().slice(0, 120);
  }
  if (course.sourceUrl && /^https?:\/\//i.test(course.sourceUrl.trim())) {
    mutableFields.sourceUrl = course.sourceUrl.trim().slice(0, 500);
  }
  if (course.deletedAt && !Number.isNaN(Date.parse(course.deletedAt))) {
    mutableFields.deletedAt = course.deletedAt.slice(0, 40);
  } else if (!isCreate) {
    // Explicitly clear deletedAt in Firestore when restoring a trashed playlist
    mutableFields.deletedAt = null;
  }

  const sanitizedLastWatched =
    typeof course.lastWatchedVideoId === 'string' && course.lastWatchedVideoId.trim()
      ? sanitizeCourseId(course.lastWatchedVideoId, 'vid')
      : null;
  const hasValidLastWatched = Boolean(
    sanitizedLastWatched && videos.some((v) => v.id === sanitizedLastWatched)
  );
  if (hasValidLastWatched && sanitizedLastWatched) {
    mutableFields.lastWatchedVideoId = sanitizedLastWatched;
  } else if (!isCreate) {
    mutableFields.lastWatchedVideoId = null;
  }

  const data = isCreate
    ? {
        id: courseId,
        ownerUid: uid,
        createdAt:
          typeof course.createdAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(course.createdAt)
            ? course.createdAt
            : '2026-01-01',
        ...mutableFields,
        serverCreatedAt: timestampSentinel,
      }
    : mutableFields;

  // Estimate serialized size (replace sentinel with a representative timestamp object)
  const byteSize = estimateUtf8Bytes({
    ...data,
    updatedAt: '2026-12-02T00:00:00.000Z',
    ...(isCreate ? { serverCreatedAt: '2026-12-02T00:00:00.000Z' } : {}),
  });

  if (byteSize > MAX_COURSE_DOC_BYTES) {
    throw new Error(
      `"${mutableFields.title}" dersi 1 MB bulut boyut sınırına yaklaştı (${Math.round(byteSize / 1024)} KB). Video sayısını azaltarak tekrar dene.`
    );
  }

  return { courseId, data, byteSize };
}

function stableProfileFingerprint(state: StudyAppState): string {
  const courseOrder = state.courses.slice(0, 50).map((c, i) => sanitizeCourseId(c.id, `course-${i}`));
  const activeIds = state.courses
    .filter((c) => !c.deletedAt)
    .slice(0, 50)
    .map((c, i) => sanitizeCourseId(c.id, `course-${i}`));
  return JSON.stringify({
    activeCourseId:
      state.activeCourseId && activeIds.includes(state.activeCourseId)
        ? state.activeCourseId
        : activeIds[0] ?? null,
    categories: normalizeCategories(state.categories),
    dailyLog: normalizeDailyLog(state.dailyLog),
    examTargets: sanitizeExamTargets(state.examTargets) ?? null,
    theme: state.theme === 'dark' ? 'dark' : 'light',
    courseOrder,
  });
}

const courseFingerprintCache = new WeakMap<CoursePlaylist, string>();

function stableCourseFingerprint(course: CoursePlaylist): string {
  const cached = courseFingerprintCache.get(course);
  if (cached !== undefined) {
    return cached;
  }

  const hash = JSON.stringify({
    id: course.id,
    title: course.title,
    channel: course.channel?.trim() || null,
    sourceUrl: course.sourceUrl?.trim() || null,
    category: course.category,
    createdAt: course.createdAt,
    lastWatchedVideoId: course.lastWatchedVideoId ?? null,
    deletedAt: course.deletedAt ?? null,
    videos: course.videos.map((v) => ({
      id: v.id,
      youtubeId: v.youtubeId ?? null,
      title: v.title,
      durationSeconds: v.durationSeconds,
      watchedSeconds: v.completed ? v.durationSeconds : v.watchedSeconds,
      completed: Boolean(v.completed),
      completedAt: v.completedAt ?? null,
      lastWatchedAt: v.lastWatchedAt ?? null,
      notes: v.notes ?? '',
      bookmarked: Boolean(v.bookmarked) || Boolean(v.bookmarks && v.bookmarks.length > 0),
      bookmarks: (v.bookmarks ?? []).map((b) => ({
        id: b.id,
        timeSeconds: b.timeSeconds,
        note: b.note,
      })),
      channel: v.channel?.trim() || null,
      thumbnailUrl: v.thumbnailUrl ?? null,
    })),
    plan: {
      dailyMinutes: course.plan.dailyMinutes,
      goalMode: course.plan.goalMode ?? 'minutes',
      targetDays: course.plan.targetDays ?? null,
      targetEndDate: course.plan.targetEndDate ?? null,
      studyDays: [...course.plan.studyDays].sort((a, b) => a - b),
      playbackSpeed: course.plan.playbackSpeed,
      startDate: course.plan.startDate,
      bufferMinutesPerVideo: course.plan.bufferMinutesPerVideo,
    },
    manualDayOverrides: Object.fromEntries(
      Object.entries(course.manualDayOverrides || {}).sort(([a], [b]) => a.localeCompare(b))
    ),
  });
  courseFingerprintCache.set(course, hash);
  return hash;
}

export function computeSyncFingerprint(state: StudyAppState): SyncFingerprint {
  const courseHashes: Record<string, string> = {};
  for (const course of state.courses.slice(0, 50)) {
    courseHashes[course.id] = stableCourseFingerprint(course);
  }
  return {
    profileHash: stableProfileFingerprint(state),
    courseHashes,
  };
}

export function computeDirtyChanges(
  prev: SyncFingerprint | null,
  nextState: StudyAppState
): DirtyCloudChanges {
  const next = computeSyncFingerprint(nextState);
  if (!prev) {
    return {
      profileDirty: true,
      dirtyCourseIds: Object.keys(next.courseHashes),
      deletedCourseIds: [],
    };
  }

  const profileDirty = prev.profileHash !== next.profileHash;
  const dirtyCourseIds: string[] = [];
  for (const [id, hash] of Object.entries(next.courseHashes)) {
    if (prev.courseHashes[id] !== hash) {
      dirtyCourseIds.push(id);
    }
  }

  const deletedCourseIds: string[] = [];
  for (const prevId of Object.keys(prev.courseHashes)) {
    if (!(prevId in next.courseHashes)) {
      deletedCourseIds.push(prevId);
    }
  }

  return { profileDirty, dirtyCourseIds, deletedCourseIds };
}

export function areStatesContentEqual(a: StudyAppState, b: StudyAppState): boolean {
  const fpA = computeSyncFingerprint(a);
  const fpB = computeSyncFingerprint(b);
  if (fpA.profileHash !== fpB.profileHash) return false;
  const keysA = Object.keys(fpA.courseHashes);
  const keysB = Object.keys(fpB.courseHashes);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => fpA.courseHashes[k] === fpB.courseHashes[k]);
}

function extractIsoFromTimestamp(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  if (typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    const d = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof value === 'object' && 'seconds' in value && typeof (value as { seconds: unknown }).seconds === 'number') {
    return new Date((value as { seconds: number }).seconds * 1000).toISOString();
  }
  return null;
}

/**
 * Strictly parses Firestore documents into StudyAppState.
 * Never silently falls back to sample seed data if cloud documents are corrupted.
 */
export function parseCloudSnapshot(
  uid: string,
  profileData: Record<string, unknown> | null,
  courseDocEntries: Array<{ id: string; data: Record<string, unknown> }>
): ParsedCloudSnapshot {
  if (!profileData && courseDocEntries.length === 0) {
    return { status: 'empty' };
  }

  if (profileData) {
    if (profileData.uid !== uid || profileData.version !== 1 || !Array.isArray(profileData.categories)) {
      return {
        status: 'corrupted',
        reason: 'Buluttaki kullanıcı profil belgesi beklenen biçimde değil. Güvenlik için üzerine yazılmadı.',
      };
    }
  }

  const parsedCourses: CoursePlaylist[] = [];
  const knownCourseIds: string[] = [];
  for (let i = 0; i < courseDocEntries.length; i += 1) {
    const entry = courseDocEntries[i];
    knownCourseIds.push(entry.id);
    if (entry.data.ownerUid && entry.data.ownerUid !== uid) {
      return {
        status: 'corrupted',
        reason: 'Buluttaki ders belgelerinden birinin sahiplik bilgisi uyuşmuyor.',
      };
    }
    const course = sanitizeCourse({ ...entry.data, id: entry.id }, i);
    if (!course) {
      return {
        status: 'corrupted',
        reason: `Buluttaki "${entry.id}" dersi bozuk veya okunamaz durumda. Güvenlik için üzerine yazılmadı.`,
      };
    }
    parsedCourses.push(course);
  }

  // Order courses deterministically using profileData.courseOrder if present
  const orderList = Array.isArray(profileData?.courseOrder)
    ? profileData.courseOrder.filter((id): id is string => typeof id === 'string')
    : [];
  const orderIndex = new Map<string, number>();
  orderList.forEach((id, idx) => orderIndex.set(id, idx));

  parsedCourses.sort((a, b) => {
    const ia = orderIndex.has(a.id) ? orderIndex.get(a.id)! : Number.MAX_SAFE_INTEGER;
    const ib = orderIndex.has(b.id) ? orderIndex.get(b.id)! : Number.MAX_SAFE_INTEGER;
    if (ia !== ib) return ia - ib;
    return b.createdAt.localeCompare(a.createdAt);
  });

  const activeCourses = parsedCourses.filter((c) => !c.deletedAt);
  const activeCourseId =
    typeof profileData?.activeCourseId === 'string' &&
    activeCourses.some((c) => c.id === profileData.activeCourseId)
      ? profileData.activeCourseId
      : activeCourses[0]?.id ?? null;

  const dailyLog: Record<string, DailyLogEntry> = {};
  if (profileData?.dailyLog && typeof profileData.dailyLog === 'object' && !Array.isArray(profileData.dailyLog)) {
    for (const [k, rawEntry] of Object.entries(profileData.dailyLog as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && rawEntry && typeof rawEntry === 'object') {
        const e = rawEntry as Record<string, unknown>;
        const byCourse = normalizeByCourse(e.byCourse);
        dailyLog[k] = {
          minutes: typeof e.minutes === 'number' && Number.isFinite(e.minutes) ? Math.max(0, Math.round(e.minutes)) : 0,
          completedVideos:
            typeof e.completedVideos === 'number' && Number.isFinite(e.completedVideos)
              ? Math.max(0, Math.round(e.completedVideos))
              : 0,
          ...(byCourse ? { byCourse } : {}),
        };
      }
    }
  }

  const rawCategories = Array.isArray(profileData?.categories)
    ? profileData.categories.filter((c): c is string => typeof c === 'string')
    : [];
  const categories = normalizeCategories(rawCategories);
  const examTargets = sanitizeExamTargets(profileData?.examTargets);

  const updatedAtCandidates = [
    extractIsoFromTimestamp(profileData?.updatedAt),
    ...courseDocEntries.map((entry) => extractIsoFromTimestamp(entry.data.updatedAt)),
  ].filter((ts): ts is string => ts !== null);
  const updatedAtIso = updatedAtCandidates.sort().pop() ?? null;

  return {
    status: 'ok',
    hasProfileDoc: Boolean(profileData),
    knownCourseIds,
    updatedAtIso,
    state: {
      version: 1,
      courses: parsedCourses,
      activeCourseId,
      categories,
      dailyLog,
      ...(examTargets ? { examTargets } : {}),
      theme: profileData?.theme === 'dark' ? 'dark' : 'light',
      updatedAt: updatedAtIso ?? undefined,
    },
  };
}

export function formatCloudTimeTurkish(iso: string | null | undefined): string {
  if (!iso) return 'Henüz eşitlenmedi';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Bilinmiyor';
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(parsed);
  } catch {
    return iso;
  }
}

function pickThreeWay<T>(
  baseVal: T,
  localVal: T,
  remoteVal: T,
  hasBaseline: boolean,
  isEqual: (a: T, b: T) => boolean = (a, b) => a === b
): T {
  if (!hasBaseline) {
    return remoteVal;
  }
  const localChanged = !isEqual(localVal, baseVal);
  const remoteChanged = !isEqual(remoteVal, baseVal);
  if (localChanged && !remoteChanged) return localVal;
  if (!localChanged && remoteChanged) return remoteVal;
  if (localChanged && remoteChanged) return localVal;
  return remoteVal;
}

function mergeCategoriesThreeWay(
  baseCats: string[] | undefined,
  localCats: string[],
  remoteCats: string[],
  usedByCourses: string[]
): string[] {
  const hasBase = Array.isArray(baseCats);
  const baseKeys = new Set((baseCats ?? []).map((c) => c.trim().toLocaleLowerCase('tr-TR')));
  const localKeys = new Set(localCats.map((c) => c.trim().toLocaleLowerCase('tr-TR')));
  const remoteKeys = new Set(remoteCats.map((c) => c.trim().toLocaleLowerCase('tr-TR')));

  const out: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (cat: string) => {
    const cleaned = cat.trim().slice(0, 40);
    if (!cleaned) return;
    const key = cleaned.toLocaleLowerCase('tr-TR');
    if (seen.has(key)) return;
    seen.add(key);
    out.push(cleaned);
  };

  for (const cat of remoteCats) {
    const key = cat.trim().toLocaleLowerCase('tr-TR');
    if (hasBase && baseKeys.has(key) && !localKeys.has(key)) {
      continue;
    }
    pushUnique(cat);
  }

  for (const cat of localCats) {
    const key = cat.trim().toLocaleLowerCase('tr-TR');
    if (hasBase && baseKeys.has(key) && !remoteKeys.has(key)) {
      continue;
    }
    pushUnique(cat);
  }

  for (const cat of usedByCourses) {
    pushUnique(cat);
  }

  return normalizeCategories(out);
}

function mergeDailyLogThreeWay(
  baseLog: StudyAppState['dailyLog'] | undefined,
  localLog: StudyAppState['dailyLog'],
  remoteLog: StudyAppState['dailyLog']
): StudyAppState['dailyLog'] {
  const hasBase = Boolean(baseLog);
  const dates = new Set<string>([
    ...Object.keys(baseLog ?? {}),
    ...Object.keys(localLog),
    ...Object.keys(remoteLog),
  ]);

  const merged: StudyAppState['dailyLog'] = {};
  for (const date of dates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const b = baseLog?.[date];
    const l = localLog[date];
    const r = remoteLog[date];

    const bMin = b?.minutes ?? 0;
    const lMin = l?.minutes ?? 0;
    const rMin = r?.minutes ?? 0;

    let minutes: number;
    if (!hasBase) {
      minutes = Math.max(lMin, rMin);
    } else if (lMin === bMin) {
      minutes = rMin;
    } else if (rMin === bMin) {
      minutes = lMin;
    } else {
      minutes = Math.max(0, bMin + (lMin - bMin) + (rMin - bMin));
    }

    const bComp = b?.completedVideos ?? 0;
    const lComp = l?.completedVideos ?? 0;
    const rComp = r?.completedVideos ?? 0;

    let completedVideos: number;
    if (!hasBase) {
      completedVideos = Math.max(lComp, rComp);
    } else if (lComp === bComp) {
      completedVideos = rComp;
    } else if (rComp === bComp) {
      completedVideos = lComp;
    } else {
      completedVideos = Math.max(0, bComp + (lComp - bComp) + (rComp - bComp));
    }

    // Merge per-course minutes if present on either side
    const courseIds = new Set<string>([
      ...Object.keys(b?.byCourse ?? {}),
      ...Object.keys(l?.byCourse ?? {}),
      ...Object.keys(r?.byCourse ?? {}),
    ]);
    let mergedByCourse: Record<string, number> | undefined;
    if (courseIds.size > 0) {
      const bc: Record<string, number> = {};
      for (const cid of courseIds) {
        const bC = b?.byCourse?.[cid] ?? 0;
        const lC = l?.byCourse?.[cid] ?? 0;
        const rC = r?.byCourse?.[cid] ?? 0;
        let nextC: number;
        if (!hasBase) {
          nextC = Math.max(lC, rC);
        } else if (lC === bC) {
          nextC = rC;
        } else if (rC === bC) {
          nextC = lC;
        } else {
          nextC = Math.max(0, bC + (lC - bC) + (rC - bC));
        }
        if (nextC > 0) {
          bc[cid] = nextC;
        }
      }
      if (Object.keys(bc).length > 0) {
        mergedByCourse = bc;
      }
    }

    if (minutes > 0 || completedVideos > 0) {
      merged[date] = {
        minutes,
        completedVideos,
        ...(mergedByCourse ? { byCourse: mergedByCourse } : {}),
      };
    }
  }

  return normalizeDailyLog(merged);
}

function mergeBookmarksThreeWay(
  baseList: VideoItem['bookmarks'] | undefined,
  localList: VideoItem['bookmarks'] | undefined,
  remoteList: VideoItem['bookmarks'] | undefined,
  hasBase: boolean
): NonNullable<VideoItem['bookmarks']> {
  const baseMap = new Map((baseList ?? []).map((b) => [b.id, b]));
  const localMap = new Map((localList ?? []).map((b) => [b.id, b]));
  const remoteMap = new Map((remoteList ?? []).map((b) => [b.id, b]));

  const allIds = new Set<string>([...remoteMap.keys(), ...localMap.keys()]);
  const out: NonNullable<VideoItem['bookmarks']> = [];

  for (const id of allIds) {
    const b = baseMap.get(id);
    const l = localMap.get(id);
    const r = remoteMap.get(id);

    if (l && r) {
      const note = pickThreeWay(b?.note ?? '', l.note, r.note, hasBase && Boolean(b));
      const timeSeconds = pickThreeWay(
        b?.timeSeconds ?? r.timeSeconds,
        l.timeSeconds,
        r.timeSeconds,
        hasBase && Boolean(b)
      );
      out.push({
        id,
        timeSeconds,
        note,
        ...(l.createdAt || r.createdAt ? { createdAt: r.createdAt ?? l.createdAt } : {}),
      });
    } else if (l && !r) {
      if (!hasBase || !b) {
        out.push(l);
      } else if (b.note !== l.note || b.timeSeconds !== l.timeSeconds) {
        out.push(l);
      }
    } else if (!l && r) {
      if (!hasBase || !b) {
        out.push(r);
      } else if (b.note !== r.note || b.timeSeconds !== r.timeSeconds) {
        out.push(r);
      }
    }
  }

  return out
    .sort((a, b) => a.timeSeconds - b.timeSeconds)
    .slice(0, 50);
}

function mergeVideoItemsThreeWay(
  baseV: VideoItem | undefined,
  localV: VideoItem,
  remoteV: VideoItem,
  hasBaseCourse: boolean
): VideoItem {
  const hasBase = hasBaseCourse && Boolean(baseV);

  const durationSeconds = pickThreeWay(
    baseV?.durationSeconds ?? remoteV.durationSeconds,
    localV.durationSeconds,
    remoteV.durationSeconds,
    hasBase
  );
  const title = pickThreeWay(baseV?.title ?? remoteV.title, localV.title, remoteV.title, hasBase);
  const channel = pickThreeWay(
    baseV?.channel ?? remoteV.channel,
    localV.channel,
    remoteV.channel,
    hasBase
  );
  const thumbnailUrl = pickThreeWay(
    baseV?.thumbnailUrl ?? remoteV.thumbnailUrl,
    localV.thumbnailUrl,
    remoteV.thumbnailUrl,
    hasBase
  );
  const youtubeId = pickThreeWay(
    baseV?.youtubeId ?? remoteV.youtubeId,
    localV.youtubeId,
    remoteV.youtubeId,
    hasBase
  );

  // Merge watch progress
  const localProgSame =
    hasBase &&
    Boolean(localV.completed) === Boolean(baseV?.completed) &&
    (localV.watchedSeconds || 0) === (baseV?.watchedSeconds || 0) &&
    (localV.completedAt ?? undefined) === (baseV?.completedAt ?? undefined);
  const remoteProgSame =
    hasBase &&
    Boolean(remoteV.completed) === Boolean(baseV?.completed) &&
    (remoteV.watchedSeconds || 0) === (baseV?.watchedSeconds || 0) &&
    (remoteV.completedAt ?? undefined) === (baseV?.completedAt ?? undefined);

  let completed: boolean;
  let completedAt: string | undefined;
  let lastWatchedAt: string | undefined;
  let watchedSeconds: number;

  if (localProgSame) {
    completed = Boolean(remoteV.completed);
    completedAt = remoteV.completedAt;
    lastWatchedAt = remoteV.lastWatchedAt;
    watchedSeconds = remoteV.watchedSeconds;
  } else if (remoteProgSame) {
    completed = Boolean(localV.completed);
    completedAt = localV.completedAt;
    lastWatchedAt = localV.lastWatchedAt;
    watchedSeconds = localV.watchedSeconds;
  } else if (localV.completed || remoteV.completed) {
    completed = true;
    watchedSeconds = durationSeconds;
    completedAt = localV.completedAt ?? remoteV.completedAt;
    lastWatchedAt = localV.lastWatchedAt ?? remoteV.lastWatchedAt;
  } else {
    completed = false;
    completedAt = undefined;
    watchedSeconds = Math.min(
      durationSeconds,
      Math.max(localV.watchedSeconds || 0, remoteV.watchedSeconds || 0)
    );
    if (watchedSeconds > 0) {
      if (localV.lastWatchedAt && remoteV.lastWatchedAt) {
        lastWatchedAt =
          localV.lastWatchedAt >= remoteV.lastWatchedAt
            ? localV.lastWatchedAt
            : remoteV.lastWatchedAt;
      } else {
        lastWatchedAt = localV.lastWatchedAt ?? remoteV.lastWatchedAt;
      }
    }
  }

  // Merge notes
  const bNote = baseV?.notes ?? '';
  const lNote = localV.notes ?? '';
  const rNote = remoteV.notes ?? '';
  let notes: string;
  if (!hasBase) {
    if (lNote === rNote) notes = lNote;
    else if (!lNote) notes = rNote;
    else if (!rNote) notes = lNote;
    else notes = `${rNote}\n---\n${lNote}`.slice(0, 4000);
  } else if (lNote === bNote) {
    notes = rNote;
  } else if (rNote === bNote || lNote === rNote) {
    notes = lNote;
  } else if (!lNote) {
    notes = rNote;
  } else if (!rNote) {
    notes = lNote;
  } else {
    notes = `${rNote}\n---\n${lNote}`.slice(0, 4000);
  }

  // Merge bookmarks & bookmarked flag
  const mergedBookmarks = mergeBookmarksThreeWay(
    baseV?.bookmarks,
    localV.bookmarks,
    remoteV.bookmarks,
    hasBase
  );
  const bookmarkedChangedLocal = hasBase && Boolean(localV.bookmarked) !== Boolean(baseV?.bookmarked);
  const bookmarkedChangedRemote =
    hasBase && Boolean(remoteV.bookmarked) !== Boolean(baseV?.bookmarked);
  const bookmarked =
    mergedBookmarks.length > 0 ||
    (bookmarkedChangedLocal && !bookmarkedChangedRemote
      ? Boolean(localV.bookmarked)
      : !bookmarkedChangedLocal && bookmarkedChangedRemote
        ? Boolean(remoteV.bookmarked)
        : Boolean(localV.bookmarked || remoteV.bookmarked));

  return {
    id: remoteV.id,
    title,
    durationSeconds,
    watchedSeconds: completed ? durationSeconds : Math.max(0, Math.min(durationSeconds, watchedSeconds)),
    completed,
    ...(completed && completedAt ? { completedAt } : {}),
    ...(lastWatchedAt ? { lastWatchedAt } : {}),
    notes,
    ...(bookmarked ? { bookmarked: true } : {}),
    ...(mergedBookmarks.length > 0 ? { bookmarks: mergedBookmarks } : {}),
    ...(youtubeId ? { youtubeId } : {}),
    ...(channel ? { channel } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
  };
}

function mergeCourseThreeWay(
  baseC: CoursePlaylist | undefined,
  localC: CoursePlaylist,
  remoteC: CoursePlaylist,
  hasBaseline: boolean
): CoursePlaylist {
  const hasBase = hasBaseline && Boolean(baseC);
  if (hasBase && baseC) {
    if (stableCourseFingerprint(localC) === stableCourseFingerprint(baseC)) {
      return remoteC;
    }
    if (stableCourseFingerprint(remoteC) === stableCourseFingerprint(baseC)) {
      return localC;
    }
  }

  const bPlan = baseC?.plan;
  const lPlan = localC.plan;
  const rPlan = remoteC.plan;
  const sameDays = (a: number[], b: number[]) =>
    a.length === b.length && [...a].sort().every((v, idx) => v === [...b].sort()[idx]);

  const mergedPlan: CoursePlaylist['plan'] = {
    dailyMinutes: pickThreeWay(
      bPlan?.dailyMinutes ?? rPlan.dailyMinutes,
      lPlan.dailyMinutes,
      rPlan.dailyMinutes,
      hasBase
    ),
    goalMode: pickThreeWay(bPlan?.goalMode, lPlan.goalMode, rPlan.goalMode, hasBase),
    targetDays: pickThreeWay(bPlan?.targetDays, lPlan.targetDays, rPlan.targetDays, hasBase),
    targetEndDate: pickThreeWay(
      bPlan?.targetEndDate,
      lPlan.targetEndDate,
      rPlan.targetEndDate,
      hasBase
    ),
    studyDays: pickThreeWay(
      bPlan?.studyDays ?? rPlan.studyDays,
      lPlan.studyDays,
      rPlan.studyDays,
      hasBase,
      sameDays
    ),
    playbackSpeed: pickThreeWay(
      bPlan?.playbackSpeed ?? rPlan.playbackSpeed,
      lPlan.playbackSpeed,
      rPlan.playbackSpeed,
      hasBase
    ),
    startDate: pickThreeWay(
      bPlan?.startDate ?? rPlan.startDate,
      lPlan.startDate,
      rPlan.startDate,
      hasBase
    ),
    bufferMinutesPerVideo: pickThreeWay(
      bPlan?.bufferMinutesPerVideo ?? rPlan.bufferMinutesPerVideo,
      lPlan.bufferMinutesPerVideo,
      rPlan.bufferMinutesPerVideo,
      hasBase
    ),
  };

  // Merge manualDayOverrides
  const bOverrides = baseC?.manualDayOverrides ?? {};
  const lOverrides = localC.manualDayOverrides ?? {};
  const rOverrides = remoteC.manualDayOverrides ?? {};
  const overrideKeys = new Set([
    ...Object.keys(bOverrides),
    ...Object.keys(lOverrides),
    ...Object.keys(rOverrides),
  ]);
  const mergedOverrides: Record<string, string> = {};
  for (const k of overrideKeys) {
    const picked = pickThreeWay(bOverrides[k], lOverrides[k], rOverrides[k], hasBase);
    if (picked) {
      mergedOverrides[k] = picked;
    }
  }

  // Merge videos preserving remote order + local additions
  const bVideoMap = new Map((baseC?.videos ?? []).map((v) => [v.id, v]));
  const lVideoMap = new Map(localC.videos.map((v) => [v.id, v]));

  const mergedVideos: VideoItem[] = [];
  const addedVideoIds = new Set<string>();

  for (const rVid of remoteC.videos) {
    const bVid = bVideoMap.get(rVid.id);
    const lVid = lVideoMap.get(rVid.id);
    if (lVid) {
      mergedVideos.push(mergeVideoItemsThreeWay(bVid, lVid, rVid, hasBase));
      addedVideoIds.add(rVid.id);
    } else if (!hasBase || !bVid) {
      mergedVideos.push(rVid);
      addedVideoIds.add(rVid.id);
    }
  }

  for (const lVid of localC.videos) {
    if (addedVideoIds.has(lVid.id)) continue;
    const bVid = bVideoMap.get(lVid.id);
    if (!hasBase || !bVid) {
      mergedVideos.push(lVid);
      addedVideoIds.add(lVid.id);
    }
  }

  // Deleted status: if both changed differently, prefer active (undefined) so neither side loses work
  const localDeletedChanged = hasBase && (localC.deletedAt ?? null) !== (baseC?.deletedAt ?? null);
  const remoteDeletedChanged = hasBase && (remoteC.deletedAt ?? null) !== (baseC?.deletedAt ?? null);
  let deletedAt: string | undefined;
  if (localDeletedChanged && !remoteDeletedChanged) {
    deletedAt = localC.deletedAt;
  } else if (!localDeletedChanged && remoteDeletedChanged) {
    deletedAt = remoteC.deletedAt;
  } else if (localDeletedChanged && remoteDeletedChanged) {
    deletedAt = !localC.deletedAt || !remoteC.deletedAt ? undefined : localC.deletedAt;
  } else {
    deletedAt = remoteC.deletedAt ?? localC.deletedAt;
  }

  const lastWatchedRaw = pickThreeWay(
    baseC?.lastWatchedVideoId,
    localC.lastWatchedVideoId,
    remoteC.lastWatchedVideoId,
    hasBase
  );
  const lastWatchedVideoId =
    lastWatchedRaw && mergedVideos.some((v) => v.id === lastWatchedRaw)
      ? lastWatchedRaw
      : undefined;

  return {
    id: remoteC.id,
    title: pickThreeWay(baseC?.title ?? remoteC.title, localC.title, remoteC.title, hasBase),
    category: pickThreeWay(
      baseC?.category ?? remoteC.category,
      localC.category,
      remoteC.category,
      hasBase
    ),
    createdAt: remoteC.createdAt || localC.createdAt,
    videos: mergedVideos.slice(0, MAX_VIDEOS_PER_COURSE),
    plan: mergedPlan,
    manualDayOverrides: mergedOverrides,
    ...(pickThreeWay(baseC?.channel, localC.channel, remoteC.channel, hasBase)
      ? { channel: pickThreeWay(baseC?.channel, localC.channel, remoteC.channel, hasBase) }
      : {}),
    ...(pickThreeWay(baseC?.sourceUrl, localC.sourceUrl, remoteC.sourceUrl, hasBase)
      ? { sourceUrl: pickThreeWay(baseC?.sourceUrl, localC.sourceUrl, remoteC.sourceUrl, hasBase) }
      : {}),
    ...(lastWatchedVideoId ? { lastWatchedVideoId } : {}),
    ...(deletedAt ? { deletedAt } : {}),
  };
}

/**
 * Lossless 3-way merge of local unsynced changes onto a newer remote cloud snapshot,
 * preserving remote updates while retaining unsynced local additions, watch progress,
 * notes, bookmarks, plan changes, and dailyLog minutes.
 */
export function mergeStudyAppStates(
  baseline: StudyAppState | null,
  local: StudyAppState,
  remote: StudyAppState
): StudyAppState {
  const hasBaseline = baseline !== null;
  const baseCourses = new Map((baseline?.courses ?? []).map((c) => [c.id, c]));
  const localCourses = new Map(local.courses.map((c) => [c.id, c]));
  const remoteCourses = new Map(remote.courses.map((c) => [c.id, c]));

  const mergedCourses: CoursePlaylist[] = [];
  const seenCourseIds = new Set<string>();

  // Prepend newly added local-only courses so newly created playlists appear at the top
  for (const lCourse of local.courses) {
    if (!remoteCourses.has(lCourse.id) && (!hasBaseline || !baseCourses.has(lCourse.id))) {
      mergedCourses.push(lCourse);
      seenCourseIds.add(lCourse.id);
    }
  }

  for (const rCourse of remote.courses) {
    if (seenCourseIds.has(rCourse.id)) continue;
    const bCourse = baseCourses.get(rCourse.id);
    const lCourse = localCourses.get(rCourse.id);

    if (lCourse) {
      mergedCourses.push(mergeCourseThreeWay(bCourse, lCourse, rCourse, hasBaseline));
      seenCourseIds.add(rCourse.id);
    } else if (!hasBaseline || !bCourse) {
      mergedCourses.push(rCourse);
      seenCourseIds.add(rCourse.id);
    } else if (stableCourseFingerprint(rCourse) !== stableCourseFingerprint(bCourse)) {
      // Remote modified a course that local removed -> preserve remote edits
      mergedCourses.push(rCourse);
      seenCourseIds.add(rCourse.id);
    }
  }

  // Keep any local courses that were modified locally even if removed remotely
  for (const lCourse of local.courses) {
    if (seenCourseIds.has(lCourse.id)) continue;
    const bCourse = baseCourses.get(lCourse.id);
    if (!hasBaseline || !bCourse || stableCourseFingerprint(lCourse) !== stableCourseFingerprint(bCourse)) {
      mergedCourses.push(lCourse);
      seenCourseIds.add(lCourse.id);
    }
  }

  const finalCourses = mergedCourses.slice(0, 50);
  const categories = mergeCategoriesThreeWay(
    baseline?.categories,
    local.categories,
    remote.categories,
    finalCourses.map((c) => c.category)
  );
  const dailyLog = mergeDailyLogThreeWay(baseline?.dailyLog, local.dailyLog, remote.dailyLog);

  const activeSet = new Set(finalCourses.filter((c) => !c.deletedAt).map((c) => c.id));
  const pickedActive = pickThreeWay(
    baseline?.activeCourseId ?? null,
    local.activeCourseId,
    remote.activeCourseId,
    hasBaseline
  );
  const activeCourseId =
    pickedActive && activeSet.has(pickedActive)
      ? pickedActive
      : remote.activeCourseId && activeSet.has(remote.activeCourseId)
        ? remote.activeCourseId
        : local.activeCourseId && activeSet.has(local.activeCourseId)
          ? local.activeCourseId
          : finalCourses.find((c) => !c.deletedAt)?.id ?? null;

  const theme = pickThreeWay(
    baseline?.theme ?? remote.theme,
    local.theme,
    remote.theme,
    hasBaseline
  );

  const examTargets = pickThreeWay(
    baseline?.examTargets,
    local.examTargets,
    remote.examTargets,
    hasBaseline,
    (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  );

  return {
    version: 1,
    courses: finalCourses,
    activeCourseId,
    categories,
    dailyLog,
    ...(examTargets && examTargets.length > 0 ? { examTargets } : {}),
    theme,
    ...(remote.updatedAt ? { updatedAt: remote.updatedAt } : {}),
  };
}
