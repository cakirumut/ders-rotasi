import { DEFAULT_CATEGORIES, type CoursePlaylist, type StudyAppState, type VideoItem } from '../types/study';
import { createSeedState } from '../data/seedData';
import { isValidYouTubeVideoId } from './playlistParser';
import { getTodayIso } from './scheduler';

const STORAGE_KEY = 'dersrotasi_state_v1';

function sanitizeVideo(raw: unknown, idx: number): VideoItem | null {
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
    id: typeof v.id === 'string' && v.id.trim() ? v.id.slice(0, 80) : `vid-${Date.now()}-${idx}`,
    youtubeId,
    title,
    durationSeconds,
    watchedSeconds: completed ? durationSeconds : watchedSeconds,
    completed,
    completedAt,
    notes: typeof v.notes === 'string' ? v.notes.slice(0, 4000) : '',
    bookmarked: Boolean(v.bookmarked),
    channel: typeof v.channel === 'string' ? v.channel.slice(0, 120) : undefined,
    thumbnailUrl: youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg` : undefined,
  };
}

function sanitizeCourse(raw: unknown, idx: number): CoursePlaylist | null {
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
    ? rawPlan.studyDays.filter((d): d is number => typeof d === 'number' && d >= 0 && d <= 6)
    : [1, 2, 3, 4, 5];

  const manualDayOverrides: Record<string, string> = {};
  if (c.manualDayOverrides && typeof c.manualDayOverrides === 'object') {
    for (const [k, v] of Object.entries(c.manualDayOverrides as Record<string, unknown>)) {
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
        manualDayOverrides[k] = v;
      }
    }
  }

  let safeSourceUrl: string | undefined;
  if (typeof c.sourceUrl === 'string' && /^https?:\/\//i.test(c.sourceUrl.trim())) {
    safeSourceUrl = c.sourceUrl.trim().slice(0, 500);
  }

  return {
    id: typeof c.id === 'string' && c.id.trim() ? c.id.slice(0, 80) : `course-${Date.now()}-${idx}`,
    title,
    channel: typeof c.channel === 'string' ? c.channel.slice(0, 120) : undefined,
    sourceUrl: safeSourceUrl,
    category: typeof c.category === 'string' && c.category.trim() ? c.category.slice(0, 40) : 'Genel',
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
  if (obj.dailyLog && typeof obj.dailyLog === 'object') {
    for (const [dateKey, entry] of Object.entries(obj.dailyLog as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey) && entry && typeof entry === 'object') {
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

export function loadStudyState(): StudyAppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createSeedState();
    }
    const parsed = JSON.parse(raw);
    const validated = validateImportedState(parsed);
    return validated ?? createSeedState();
  } catch {
    return createSeedState();
  }
}

export function saveStudyState(state: StudyAppState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors gracefully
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
