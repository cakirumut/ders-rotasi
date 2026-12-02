import { DEFAULT_CATEGORIES, type CoursePlaylist, type StudyAppState, type VideoItem } from '../types/study';
import { createSeedState } from '../data/seedData';
import { isValidYouTubeVideoId } from './playlistParser';
import { getTodayIso } from './scheduler';

const STORAGE_KEY = 'dersrotasi_state_v1';

export interface LocalLoadResult {
  state: StudyAppState;
  status: 'ok' | 'seed' | 'corrupted';
  errorMessage?: string;
}

export function sanitizeCourseId(raw: unknown, fallbackPrefix = 'course'): string {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/[^a-zA-Z0-9_\-]/g, '-').replace(/-+/g, '-').slice(0, 80);
    if (cleaned.length >= 1 && /^[a-zA-Z0-9_\-]+$/.test(cleaned)) {
      return cleaned;
    }
  }
  return `${fallbackPrefix}-${Date.now()}`;
}

export function sanitizeVideo(raw: unknown, idx: number): VideoItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const title = typeof v.title === 'string' ? v.title.trim().slice(0, 240) : '';
  if (!title) return null;

  const durationSeconds =
    typeof v.durationSeconds === 'number' && Number.isFinite(v.durationSeconds)
      ? Math.max(30, Math.min(86400, Math.round(v.durationSeconds)))
      : 600;

  const watchedSeconds =
    typeof v.watchedSeconds === 'number' && Number.isFinite(v.watchedSeconds)
      ? Math.max(0, Math.min(durationSeconds, Math.round(v.watchedSeconds)))
      : 0;

  const completed = Boolean(v.completed);
  const completedAt =
    typeof v.completedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.completedAt)
      ? v.completedAt
      : undefined;

  const youtubeId = isValidYouTubeVideoId(v.youtubeId) ? v.youtubeId : undefined;

  return {
    id: sanitizeCourseId(v.id, `vid-${Date.now()}-${idx}`),
    youtubeId,
    title,
    durationSeconds,
    watchedSeconds: completed ? durationSeconds : watchedSeconds,
    completed,
    completedAt,
    notes: typeof v.notes === 'string' ? v.notes.slice(0, 4000) : '',
    bookmarked: Boolean(v.bookmarked),
    channel: typeof v.channel === 'string' && v.channel.trim() ? v.channel.trim().slice(0, 120) : undefined,
    thumbnailUrl: youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg` : undefined,
  };
}

export function sanitizeCourse(raw: unknown, idx: number): CoursePlaylist | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const title = typeof c.title === 'string' ? c.title.trim().slice(0, 160) : '';
  if (!title) return null;

  const rawVideos = Array.isArray(c.videos) ? c.videos : [];
  const videos = rawVideos
    .map((item, i) => sanitizeVideo(item, i))
    .filter((item): item is VideoItem => item !== null)
    .slice(0, 250);

  const rawPlan = (c.plan && typeof c.plan === 'object' ? c.plan : {}) as Record<string, unknown>;
  const studyDays = Array.isArray(rawPlan.studyDays)
    ? rawPlan.studyDays.filter((d): d is number => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6)
    : [1, 2, 3, 4, 5];

  const manualDayOverrides: Record<string, string> = {};
  if (c.manualDayOverrides && typeof c.manualDayOverrides === 'object' && !Array.isArray(c.manualDayOverrides)) {
    let count = 0;
    for (const [k, v] of Object.entries(c.manualDayOverrides as Record<string, unknown>)) {
      if (count >= 250) break;
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && k.trim().length > 0 && k.length <= 80) {
        manualDayOverrides[k] = v;
        count += 1;
      }
    }
  }

  let safeSourceUrl: string | undefined;
  if (typeof c.sourceUrl === 'string' && /^https?:\/\//i.test(c.sourceUrl.trim())) {
    safeSourceUrl = c.sourceUrl.trim().slice(0, 500);
  }

  return {
    id: sanitizeCourseId(c.id, `course-${Date.now()}-${idx}`),
    title,
    channel: typeof c.channel === 'string' && c.channel.trim() ? c.channel.trim().slice(0, 120) : undefined,
    sourceUrl: safeSourceUrl,
    category: typeof c.category === 'string' && c.category.trim() ? c.category.trim().slice(0, 40) : 'Genel',
    createdAt:
      typeof c.createdAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.createdAt)
        ? c.createdAt
        : getTodayIso(),
    videos,
    plan: {
      dailyMinutes:
        typeof rawPlan.dailyMinutes === 'number' && Number.isFinite(rawPlan.dailyMinutes)
          ? Math.max(15, Math.min(600, Math.round(rawPlan.dailyMinutes)))
          : 60,
      studyDays: studyDays.length > 0 ? Array.from(new Set(studyDays)).sort() : [1, 2, 3, 4, 5],
      playbackSpeed:
        typeof rawPlan.playbackSpeed === 'number' &&
        [1, 1.25, 1.5, 1.75, 2].includes(rawPlan.playbackSpeed)
          ? rawPlan.playbackSpeed
          : 1,
      startDate:
        typeof rawPlan.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawPlan.startDate)
          ? rawPlan.startDate
          : getTodayIso(),
      bufferMinutesPerVideo:
        typeof rawPlan.bufferMinutesPerVideo === 'number' &&
        Number.isFinite(rawPlan.bufferMinutesPerVideo)
          ? Math.max(0, Math.min(30, Math.round(rawPlan.bufferMinutesPerVideo)))
          : 0,
    },
    manualDayOverrides,
  };
}

export function validateImportedState(parsed: unknown): StudyAppState | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.courses)) return null;

  const courses = obj.courses
    .map((item, i) => sanitizeCourse(item, i))
    .filter((item): item is CoursePlaylist => item !== null)
    .slice(0, 50);

  const activeCourseId =
    typeof obj.activeCourseId === 'string' && courses.some((c) => c.id === obj.activeCourseId)
      ? obj.activeCourseId
      : courses[0]?.id ?? null;

  const dailyLog: Record<string, { minutes: number; completedVideos: number }> = {};
  if (obj.dailyLog && typeof obj.dailyLog === 'object' && !Array.isArray(obj.dailyLog)) {
    const validEntries = Object.entries(obj.dailyLog as Record<string, unknown>)
      .filter(([dateKey, entry]) => /^\d{4}-\d{2}-\d{2}$/.test(dateKey) && entry && typeof entry === 'object')
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 400);

    for (const [dateKey, entry] of validEntries) {
      const e = entry as Record<string, unknown>;
      dailyLog[dateKey] = {
        minutes: typeof e.minutes === 'number' && Number.isFinite(e.minutes) ? Math.max(0, Math.round(e.minutes)) : 0,
        completedVideos:
          typeof e.completedVideos === 'number' && Number.isFinite(e.completedVideos)
            ? Math.max(0, Math.round(e.completedVideos))
            : 0,
      };
    }
  }

  let categories: string[] = [];
  if (Array.isArray(obj.categories)) {
    const seen = new Set<string>();
    for (const rawCat of obj.categories) {
      if (typeof rawCat !== 'string') continue;
      const cleaned = rawCat.trim().slice(0, 40);
      if (!cleaned) continue;
      const key = cleaned.toLocaleLowerCase('tr-TR');
      if (seen.has(key)) continue;
      seen.add(key);
      categories.push(cleaned);
      if (categories.length >= 30) break;
    }
  }
  if (categories.length === 0) {
    categories = [...DEFAULT_CATEGORIES];
  }

  const updatedAt =
    typeof obj.updatedAt === 'string' && !Number.isNaN(Date.parse(obj.updatedAt))
      ? obj.updatedAt
      : undefined;

  return {
    version: 1,
    courses,
    activeCourseId,
    categories,
    dailyLog,
    theme: obj.theme === 'dark' ? 'dark' : 'light',
    updatedAt,
  };
}

export function createEmptySafeState(): StudyAppState {
  return {
    version: 1,
    courses: [],
    activeCourseId: null,
    categories: [...DEFAULT_CATEGORIES],
    dailyLog: {},
    theme: 'light',
  };
}

/**
 * Loads localStorage state without silently overwriting corrupted data with sample seed courses.
 */
export function loadStudyStateWithStatus(): LocalLoadResult {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { state: createSeedState(), status: 'seed' };
    }
    const parsed = JSON.parse(raw);
    const validated = validateImportedState(parsed);
    if (!validated) {
      return {
        state: createEmptySafeState(),
        status: 'corrupted',
        errorMessage:
          'Bu cihazdaki yerel çalışma verisi bozuk görünüyor. Veri kaybını önlemek için üzerine örnek veri yazılmadı; bulut hesabınızdan yükleyebilir veya yedek dosyanızı içe aktarabilirsiniz.',
      };
    }
    return { state: validated, status: 'ok' };
  } catch {
    return {
      state: createEmptySafeState(),
      status: 'corrupted',
      errorMessage:
        'Bu cihazdaki yerel çalışma verisi okunamadı (bozuk JSON). Üzerine örnek veri yazılmadı; bulut hesabınızdan geri yükleyebilir veya JSON yedeğinizi içe aktarabilirsiniz.',
    };
  }
}

export function loadStudyState(): StudyAppState {
  return loadStudyStateWithStatus().state;
}

export function saveStudyState(state: StudyAppState): { ok: boolean; error?: string } {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Tarayıcı yerel depolama alanı dolu olduğu için bu cihaza kayıt yapılamadı.',
    };
  }
}

export function exportStudyStateJson(state: StudyAppState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `dersrotasi-yedek-${getTodayIso()}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
