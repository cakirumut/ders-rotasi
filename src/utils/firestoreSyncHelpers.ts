import { DEFAULT_CATEGORIES, type CoursePlaylist, type StudyAppState, type VideoItem } from '../types/study';
import { sanitizeCourse, sanitizeCourseId } from './storage';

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

function normalizeDailyLog(
  raw: Record<string, { minutes: number; completedVideos: number }>
): Record<string, { minutes: number; completedVideos: number }> {
  const entries = Object.entries(raw)
    .filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && v && typeof v === 'object')
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 400);

  const out: Record<string, { minutes: number; completedVideos: number }> = {};
  for (const [k, v] of entries) {
    out[k] = {
      minutes: Number.isFinite(v.minutes) ? Math.max(0, Math.round(v.minutes)) : 0,
      completedVideos: Number.isFinite(v.completedVideos)
        ? Math.max(0, Math.round(v.completedVideos))
        : 0,
    };
  }
  return out;
}

function stripUndefinedVideoFields(video: VideoItem, idx: number): Record<string, unknown> {
  const durationSeconds = Math.max(1, Math.min(86400, Math.round(video.durationSeconds || 600)));
  const watchedSeconds = Math.max(
    0,
    Math.min(durationSeconds, Math.round(video.completed ? durationSeconds : video.watchedSeconds || 0))
  );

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
  if (video.bookmarked) payload.bookmarked = true;
  if (video.channel && video.channel.trim()) payload.channel = video.channel.trim().slice(0, 120);
  if (video.thumbnailUrl && /^https?:\/\//i.test(video.thumbnailUrl)) {
    payload.thumbnailUrl = video.thumbnailUrl.slice(0, 300);
  }
  return payload;
}

function normalizeReminder(
  raw: unknown
): { enabled: boolean; time: string } | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const time =
    typeof r.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? r.time : '20:00';
  return {
    enabled: Boolean(r.enabled),
    time,
  };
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

  const normalizedReminder = normalizeReminder(state.reminder);

  const mutableFields: Record<string, unknown> = {
    activeCourseId,
    categories: normalizeCategories(state.categories),
    dailyLog: normalizeDailyLog(state.dailyLog),
    theme: state.theme === 'dark' ? 'dark' : 'light',
    courseOrder,
    ...(normalizedReminder ? { reminder: normalizedReminder } : {}),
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
  const videos = course.videos.slice(0, 250).map((v, i) => stripUndefinedVideoFields(v, i));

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
      ...(typeof course.plan?.examDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(course.plan.examDate)
        ? { examDate: course.plan.examDate }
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
      `"${mutableFields.title}" dersi Firestore 1 MB belge sınırına yaklaştı (${Math.round(byteSize / 1024)} KB). Notları kısaltarak tekrar deneyin.`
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
    theme: state.theme === 'dark' ? 'dark' : 'light',
    courseOrder,
    reminder: normalizeReminder(state.reminder) ?? null,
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
      notes: v.notes ?? '',
      bookmarked: Boolean(v.bookmarked),
      channel: v.channel?.trim() || null,
      thumbnailUrl: v.thumbnailUrl ?? null,
    })),
    plan: {
      dailyMinutes: course.plan.dailyMinutes,
      goalMode: course.plan.goalMode ?? 'minutes',
      targetDays: course.plan.targetDays ?? null,
      targetEndDate: course.plan.targetEndDate ?? null,
      examDate: course.plan.examDate ?? null,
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

  const dailyLog: Record<string, { minutes: number; completedVideos: number }> = {};
  if (profileData?.dailyLog && typeof profileData.dailyLog === 'object' && !Array.isArray(profileData.dailyLog)) {
    for (const [k, rawEntry] of Object.entries(profileData.dailyLog as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && rawEntry && typeof rawEntry === 'object') {
        const e = rawEntry as Record<string, unknown>;
        dailyLog[k] = {
          minutes: typeof e.minutes === 'number' && Number.isFinite(e.minutes) ? Math.max(0, Math.round(e.minutes)) : 0,
          completedVideos:
            typeof e.completedVideos === 'number' && Number.isFinite(e.completedVideos)
              ? Math.max(0, Math.round(e.completedVideos))
              : 0,
        };
      }
    }
  }

  const rawCategories = Array.isArray(profileData?.categories)
    ? profileData.categories.filter((c): c is string => typeof c === 'string')
    : [];
  const categories = normalizeCategories(rawCategories);

  const updatedAtIso =
    extractIsoFromTimestamp(profileData?.updatedAt) ??
    courseDocEntries
      .map((entry) => extractIsoFromTimestamp(entry.data.updatedAt))
      .filter((ts): ts is string => ts !== null)
      .sort()
      .pop() ??
    null;

  const parsedReminder = normalizeReminder(profileData?.reminder);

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
      theme: profileData?.theme === 'dark' ? 'dark' : 'light',
      ...(parsedReminder ? { reminder: parsedReminder } : {}),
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
