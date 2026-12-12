import type { CoursePlaylist, VideoItem } from '../types/study';
import { isCourseCompleted, normalizeCourseCategory } from './courseOrganization';
import { extractYouTubePlaylistId, isValidYouTubeVideoId } from './playlistParser';
import { MAX_VIDEOS_PER_COURSE } from './storage';
import { cleanPlaylistVideoTitles } from './titleCleaner';

export type PlaylistStatusFilter = 'all' | 'in-progress' | 'completed';

export interface FetchedSyncVideo {
  youtubeId: string;
  title: string;
  durationSeconds: number;
  channel?: string;
  thumbnailUrl?: string;
}

export interface PlaylistFilterOptions {
  query: string;
  category: string; // 'ALL' or normalized category name
  status: PlaylistStatusFilter;
}

export interface PlaylistFilterResult {
  filtered: CoursePlaylist[];
  statusCounts: {
    all: number;
    inProgress: number;
    completed: number;
  };
}

export interface MergePlaylistVideosResult {
  nextCourse: CoursePlaylist;
  addedCount: number;
  skippedDueToCap: number;
  totalFetchedCount: number;
}

/**
 * Filters active courses by search query, category, and completion status,
 * and computes status tab counts within the current search + category scope.
 */
export function filterPlaylists(
  courses: CoursePlaylist[],
  options: PlaylistFilterOptions
): PlaylistFilterResult {
  const normalizedQuery = options.query.trim().toLocaleLowerCase('tr-TR');

  const scoped = courses.filter((course) => {
    if (
      options.category !== 'ALL' &&
      normalizeCourseCategory(course.category) !== options.category
    ) {
      return false;
    }

    if (!normalizedQuery) return true;

    const haystack = [
      course.title,
      course.channel ?? '',
      normalizeCourseCategory(course.category),
    ]
      .join(' ')
      .toLocaleLowerCase('tr-TR');

    return haystack.includes(normalizedQuery);
  });

  let inProgress = 0;
  let completed = 0;
  const filtered: CoursePlaylist[] = [];

  for (const course of scoped) {
    const done = isCourseCompleted(course);
    if (done) {
      completed += 1;
    } else {
      inProgress += 1;
    }

    if (
      options.status === 'all' ||
      (options.status === 'completed' && done) ||
      (options.status === 'in-progress' && !done)
    ) {
      filtered.push(course);
    }
  }

  return {
    filtered,
    statusCounts: {
      all: scoped.length,
      inProgress,
      completed,
    },
  };
}

/**
 * Returns the validated YouTube playlist ID if this course is linked to a YouTube playlist.
 */
export function getSyncableYouTubePlaylistId(course: CoursePlaylist): string | null {
  if (!course.sourceUrl) return null;
  return extractYouTubePlaylistId(course.sourceUrl);
}

/**
 * Picks the most useful video to jump into when opening a playlist in Çalışma Ortamı.
 */
export function getCourseResumeVideo(course: CoursePlaylist): VideoItem | null {
  if (course.videos.length === 0) return null;

  if (course.lastWatchedVideoId) {
    const last = course.videos.find((v) => v.id === course.lastWatchedVideoId);
    if (last && !last.completed) return last;
  }

  const inProgress = course.videos.find((v) => !v.completed && (v.watchedSeconds || 0) > 0);
  if (inProgress) return inProgress;

  const firstPending = course.videos.find((v) => !v.completed);
  if (firstPending) return firstPending;

  return course.videos[0] ?? null;
}

/**
 * Appends only newly discovered YouTube videos to an existing course playlist,
 * strictly preserving all existing videos' progress, notes, bookmarks, and order.
 */
export function mergeFetchedPlaylistVideos(
  course: CoursePlaylist,
  fetchedVideos: FetchedSyncVideo[],
  options?: {
    playlistTitle?: string;
    channel?: string;
    cleanTitles?: boolean;
    idFactory?: (index: number, youtubeId: string) => string;
  }
): MergePlaylistVideosResult {
  const existingYouTubeIds = new Set<string>();
  const existingVideoIds = new Set<string>();
  for (const v of course.videos) {
    existingVideoIds.add(v.id);
    if (v.youtubeId) {
      existingYouTubeIds.add(v.youtubeId);
    }
  }

  const uniqueNewRaw: FetchedSyncVideo[] = [];
  const seenInBatch = new Set<string>();

  for (const candidate of fetchedVideos) {
    if (!isValidYouTubeVideoId(candidate.youtubeId)) continue;
    if (existingYouTubeIds.has(candidate.youtubeId)) continue;
    if (seenInBatch.has(candidate.youtubeId)) continue;
    const trimmedTitle = (candidate.title || '').trim();
    if (!trimmedTitle) continue;
    seenInBatch.add(candidate.youtubeId);
    uniqueNewRaw.push({
      ...candidate,
      title: trimmedTitle,
    });
  }

  if (uniqueNewRaw.length === 0) {
    return {
      nextCourse: course,
      addedCount: 0,
      skippedDueToCap: 0,
      totalFetchedCount: fetchedVideos.length,
    };
  }

  const remainingSlots = Math.max(0, MAX_VIDEOS_PER_COURSE - course.videos.length);
  if (remainingSlots === 0) {
    return {
      nextCourse: course,
      addedCount: 0,
      skippedDueToCap: uniqueNewRaw.length,
      totalFetchedCount: fetchedVideos.length,
    };
  }

  const toAppendRaw = uniqueNewRaw.slice(0, remainingSlots);
  const skippedDueToCap = uniqueNewRaw.length - toAppendRaw.length;

  const shouldClean = options?.cleanTitles ?? true;
  const resolvedTitles = shouldClean
    ? cleanPlaylistVideoTitles(
        toAppendRaw.map((v) => v.title),
        {
          playlistTitle: options?.playlistTitle || course.title,
          channel: options?.channel || course.channel,
        }
      )
    : toAppendRaw.map((v) => v.title);

  const nowTag = Date.now().toString(36);
  const appendedVideos: VideoItem[] = toAppendRaw.map((raw, idx) => {
    let generatedId =
      options?.idFactory?.(idx, raw.youtubeId) ?? `vid-${nowTag}-${idx}-${raw.youtubeId.slice(0, 6)}`;
    while (existingVideoIds.has(generatedId)) {
      generatedId = `${generatedId}-x`;
    }
    existingVideoIds.add(generatedId);

    const safeDuration =
      typeof raw.durationSeconds === 'number' &&
      Number.isFinite(raw.durationSeconds) &&
      raw.durationSeconds > 0
        ? Math.round(raw.durationSeconds)
        : 600;

    return {
      id: generatedId,
      youtubeId: raw.youtubeId,
      title: (resolvedTitles[idx] || raw.title).slice(0, 180),
      durationSeconds: safeDuration,
      watchedSeconds: 0,
      completed: false,
      notes: '',
      ...(raw.channel ? { channel: raw.channel.slice(0, 120) } : {}),
      ...(raw.thumbnailUrl ? { thumbnailUrl: raw.thumbnailUrl } : {}),
    };
  });

  const nextChannel =
    course.channel && course.channel !== 'YouTube Kanalı'
      ? course.channel
      : options?.channel || course.channel;

  return {
    nextCourse: {
      ...course,
      ...(nextChannel ? { channel: nextChannel } : {}),
      videos: [...course.videos, ...appendedVideos],
    },
    addedCount: appendedVideos.length,
    skippedDueToCap,
    totalFetchedCount: fetchedVideos.length,
  };
}
