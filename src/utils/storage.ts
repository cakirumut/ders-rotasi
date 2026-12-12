import { DEFAULT_CATEGORIES, type CoursePlaylist, type StudyAppState, type VideoItem } from '../types/study';
import { isValidYouTubeVideoId } from './playlistParser';
import { getTodayIso } from './scheduler';
import { sanitizeVideoBookmarks } from './videoBookmarks';

export const MAX_VIDEOS_PER_COURSE = 250;

export function sanitizeCourseId(raw: unknown, fallbackPrefix = 'course'): string {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/[^a-zA-Z0-9_\-]/g, '-').replace(/-+/g, '-').slice(0, 80);
    if (cleaned.length >= 1 && /^[a-zA-Z0-9_\-]+$/.test(cleaned)) {
      return cleaned;
    }
  }
  const cleanedPrefix = fallbackPrefix
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80);
  return cleanedPrefix.length >= 1 && /^[a-zA-Z0-9_\-]+$/.test(cleanedPrefix)
    ? cleanedPrefix
    : 'course';
}

function sanitizeVideo(raw: unknown, idx: number): VideoItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const title = typeof v.title === 'string' ? v.title.trim().slice(0, 240) : '';
  if (!title) return null;

  const durationSeconds =
    typeof v.durationSeconds === 'number' && Number.isFinite(v.durationSeconds)
      ? Math.max(1, Math.min(86400, Math.round(v.durationSeconds)))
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
  const lastWatchedAt =
    typeof v.lastWatchedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.lastWatchedAt)
      ? v.lastWatchedAt
      : undefined;

  const youtubeId = isValidYouTubeVideoId(v.youtubeId) ? v.youtubeId : undefined;

  const bookmarks = sanitizeVideoBookmarks(v.bookmarks, durationSeconds);

  return {
    id: sanitizeCourseId(v.id, `vid-${idx}`),
    youtubeId,
    title,
    durationSeconds,
    watchedSeconds: completed ? durationSeconds : watchedSeconds,
    completed,
    completedAt,
    ...(lastWatchedAt ? { lastWatchedAt } : {}),
    notes: typeof v.notes === 'string' ? v.notes.slice(0, 4000) : '',
    bookmarked: Boolean(v.bookmarked) || bookmarks.length > 0,
    ...(bookmarks.length > 0 ? { bookmarks } : {}),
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
    .slice(0, MAX_VIDEOS_PER_COURSE);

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

  const deletedAt =
    typeof c.deletedAt === 'string' && !Number.isNaN(Date.parse(c.deletedAt))
      ? c.deletedAt.slice(0, 40)
      : undefined;

  const rawLastWatchedId =
    typeof c.lastWatchedVideoId === 'string' && c.lastWatchedVideoId.trim()
      ? sanitizeCourseId(c.lastWatchedVideoId, 'vid')
      : undefined;
  const lastWatchedVideoId =
    rawLastWatchedId && videos.some((v) => v.id === rawLastWatchedId)
      ? rawLastWatchedId
      : undefined;

  return {
    id: sanitizeCourseId(c.id, `course-${idx}`),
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
      ...(rawPlan.goalMode === 'days' ||
      rawPlan.goalMode === 'date' ||
      rawPlan.goalMode === 'minutes' ||
      rawPlan.goalMode === 'free'
        ? { goalMode: rawPlan.goalMode }
        : {}),
      ...(typeof rawPlan.targetDays === 'number' && Number.isFinite(rawPlan.targetDays)
        ? { targetDays: Math.max(1, Math.min(365, Math.round(rawPlan.targetDays))) }
        : {}),
      ...(typeof rawPlan.targetEndDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawPlan.targetEndDate)
        ? { targetEndDate: rawPlan.targetEndDate }
        : {}),
      studyDays: studyDays.length > 0 ? Array.from(new Set(studyDays)).sort((a, b) => a - b) : [1, 2, 3, 4, 5],
      playbackSpeed:
        typeof rawPlan.playbackSpeed === 'number' &&
        Number.isFinite(rawPlan.playbackSpeed) &&
        rawPlan.playbackSpeed >= 0.5 &&
        rawPlan.playbackSpeed <= 3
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
    ...(lastWatchedVideoId ? { lastWatchedVideoId } : {}),
    ...(deletedAt ? { deletedAt } : {}),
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
