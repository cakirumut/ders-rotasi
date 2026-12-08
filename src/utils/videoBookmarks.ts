import type { VideoBookmark, VideoItem } from '../types/study';
import { sanitizeCourseId } from './storage';

export const MAX_BOOKMARKS_PER_VIDEO = 20;
export const MAX_BOOKMARK_NOTE_LENGTH = 240;

export function sanitizeVideoBookmarks(
  raw: unknown,
  durationSeconds: number
): VideoBookmark[] {
  if (!Array.isArray(raw)) return [];
  const maxSec = Math.max(1, Math.round(durationSeconds || 86400));
  const out: VideoBookmark[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length && out.length < MAX_BOOKMARKS_PER_VIDEO; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;

    const rawTime = obj.timeSeconds;
    if (typeof rawTime !== 'number' || !Number.isFinite(rawTime)) continue;
    const timeSeconds = Math.max(0, Math.min(maxSec, Math.round(rawTime)));

    let id = sanitizeCourseId(obj.id, `bm-${i}`);
    if (seenIds.has(id)) {
      id = `${id.slice(0, 68)}-${i}`;
    }
    seenIds.add(id);

    const note =
      typeof obj.note === 'string'
        ? obj.note.trim().slice(0, MAX_BOOKMARK_NOTE_LENGTH)
        : '';

    const createdAt =
      typeof obj.createdAt === 'string' && !Number.isNaN(Date.parse(obj.createdAt))
        ? obj.createdAt.slice(0, 40)
        : undefined;

    out.push({
      id,
      timeSeconds,
      note,
      ...(createdAt ? { createdAt } : {}),
    });
  }

  return out.sort((a, b) => a.timeSeconds - b.timeSeconds);
}

export function addVideoBookmark(
  video: VideoItem,
  timeSeconds: number,
  note: string,
  bookmarkId: string = `bm-${Date.now()}`,
  createdAt?: string
): VideoItem {
  const existing = sanitizeVideoBookmarks(video.bookmarks, video.durationSeconds);
  const clampedTime = Math.max(
    0,
    Math.min(Math.max(1, Math.round(video.durationSeconds || 86400)), Math.round(timeSeconds || 0))
  );
  const cleanedNote = note.trim().slice(0, MAX_BOOKMARK_NOTE_LENGTH);

  const safeId = sanitizeCourseId(bookmarkId, `bm-${existing.length}`);
  const deduped = existing.filter((b) => b.id !== safeId);

  // If the same second is marked again, update its description rather than duplicating the exact timestamp
  const sameSecondIdx = deduped.findIndex((b) => b.timeSeconds === clampedTime);
  let nextList: VideoBookmark[];
  if (sameSecondIdx !== -1) {
    nextList = deduped.map((b, idx) =>
      idx === sameSecondIdx
        ? {
            ...b,
            note: cleanedNote || b.note,
            ...(createdAt ? { createdAt } : {}),
          }
        : b
    );
  } else {
    if (deduped.length >= MAX_BOOKMARKS_PER_VIDEO) {
      return video;
    }
    nextList = [
      ...deduped,
      {
        id: safeId,
        timeSeconds: clampedTime,
        note: cleanedNote,
        ...(createdAt ? { createdAt } : {}),
      },
    ].sort((a, b) => a.timeSeconds - b.timeSeconds);
  }

  return {
    ...video,
    bookmarked: true,
    bookmarks: nextList,
  };
}

export function updateVideoBookmarkNote(
  video: VideoItem,
  bookmarkId: string,
  note: string
): VideoItem {
  const existing = sanitizeVideoBookmarks(video.bookmarks, video.durationSeconds);
  if (existing.length === 0) return video;

  const cleanedNote = note.trim().slice(0, MAX_BOOKMARK_NOTE_LENGTH);
  let changed = false;
  const nextList = existing.map((b) => {
    if (b.id !== bookmarkId) return b;
    if (b.note === cleanedNote) return b;
    changed = true;
    return { ...b, note: cleanedNote };
  });

  if (!changed) return video;
  return {
    ...video,
    bookmarked: true,
    bookmarks: nextList,
  };
}

export function deleteVideoBookmark(video: VideoItem, bookmarkId: string): VideoItem {
  const existing = sanitizeVideoBookmarks(video.bookmarks, video.durationSeconds);
  const nextList = existing.filter((b) => b.id !== bookmarkId);
  if (nextList.length === existing.length) return video;

  const { bookmarks: _removed, ...rest } = video;
  if (nextList.length === 0) {
    return {
      ...rest,
      bookmarked: false,
    };
  }
  return {
    ...rest,
    bookmarked: true,
    bookmarks: nextList,
  };
}

export function getPrimaryBookmarkSeconds(video: Pick<VideoItem, 'bookmarks'>): number | undefined {
  if (!video.bookmarks || video.bookmarks.length === 0) return undefined;
  return video.bookmarks[0]?.timeSeconds;
}

export function isVideoBookmarked(
  video: Pick<VideoItem, 'bookmarked' | 'bookmarks'>
): boolean {
  return Boolean(video.bookmarked) || (video.bookmarks?.length ?? 0) > 0;
}

