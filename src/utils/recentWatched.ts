export interface RecentWatchedEntry {
  courseId: string;
  videoId: string;
  watchedAt: number;
}

export const RECENT_WATCHED_STORAGE_KEY = 'dersrotasi.recentWatched.v1';
export const MAX_RECENT_WATCHED_ENTRIES = 30;
const DEDUPE_COOLDOWN_MS = 2_000;

function getSafeStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function sanitizeRecentWatchedHistory(raw: unknown): RecentWatchedEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: RecentWatchedEntry[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const courseId = typeof rec.courseId === 'string' ? rec.courseId.trim() : '';
    const videoId = typeof rec.videoId === 'string' ? rec.videoId.trim() : '';
    const watchedAt =
      typeof rec.watchedAt === 'number' && Number.isFinite(rec.watchedAt) && rec.watchedAt > 0
        ? Math.round(rec.watchedAt)
        : 0;
    if (!courseId || !videoId) continue;
    const key = `${courseId}:${videoId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ courseId, videoId, watchedAt });
    if (out.length >= MAX_RECENT_WATCHED_ENTRIES) break;
  }

  out.sort((a, b) => b.watchedAt - a.watchedAt);
  return out;
}

export function recordRecentWatchedEntry(
  history: RecentWatchedEntry[],
  courseId: string,
  videoId: string,
  nowMs: number = Date.now()
): RecentWatchedEntry[] {
  const cleanCourseId = courseId.trim();
  const cleanVideoId = videoId.trim();
  if (!cleanCourseId || !cleanVideoId) return history;

  const safeNow = Number.isFinite(nowMs) && nowMs > 0 ? Math.round(nowMs) : Date.now();
  const head = history[0];
  if (
    head &&
    head.courseId === cleanCourseId &&
    head.videoId === cleanVideoId &&
    safeNow >= head.watchedAt &&
    safeNow - head.watchedAt < DEDUPE_COOLDOWN_MS
  ) {
    return history;
  }

  const next: RecentWatchedEntry[] = [
    { courseId: cleanCourseId, videoId: cleanVideoId, watchedAt: safeNow },
  ];
  for (const entry of history) {
    if (entry.courseId === cleanCourseId && entry.videoId === cleanVideoId) continue;
    next.push(entry);
    if (next.length >= MAX_RECENT_WATCHED_ENTRIES) break;
  }
  return next;
}

export function readRecentWatchedHistory(
  storage: Pick<Storage, 'getItem'> | null = getSafeStorage()
): RecentWatchedEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECENT_WATCHED_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeRecentWatchedHistory(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function writeRecentWatchedHistory(
  history: RecentWatchedEntry[],
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = getSafeStorage()
): void {
  if (!storage) return;
  try {
    if (history.length === 0) {
      storage.removeItem(RECENT_WATCHED_STORAGE_KEY);
    } else {
      storage.setItem(RECENT_WATCHED_STORAGE_KEY, JSON.stringify(history));
    }
  } catch {
    // Ignore storage quota or restricted context errors
  }
}
