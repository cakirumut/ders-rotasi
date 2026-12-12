import type { CoursePlaylist } from '../types/study';
import { cleanPlaylistVideoTitles } from './titleCleaner';

export interface VideoTitleChange {
  videoId: string;
  before: string;
  after: string;
}

export interface CourseTitleCleanupPlan {
  courseId: string;
  courseTitle: string;
  changes: VideoTitleChange[];
}

export interface CourseTitleCleanupPreview {
  plans: CourseTitleCleanupPlan[];
  totalChangedVideos: number;
  affectedCoursesCount: number;
}

/**
 * Map of courseId -> { videoId: previousTitle } used for lossless title undo.
 */
export type TitleCleanupUndoSnapshot = Record<string, Record<string, string>>;

export interface ApplyCourseTitleCleanupResult {
  courses: CoursePlaylist[];
  changedVideosCount: number;
  affectedCoursesCount: number;
  undoSnapshot: TitleCleanupUndoSnapshot;
}

export interface RestoreCourseTitlesResult {
  courses: CoursePlaylist[];
  restoredVideosCount: number;
  affectedCoursesCount: number;
}

/**
 * Computes a read-only before/after preview of topic title cleanup for active
 * (non-trashed) playlists. Does not mutate any course or video.
 */
export function buildCourseTitleCleanupPreview(
  courses: CoursePlaylist[],
  targetCourseIds?: string[]
): CourseTitleCleanupPreview {
  const scopeSet = targetCourseIds ? new Set(targetCourseIds) : null;
  const plans: CourseTitleCleanupPlan[] = [];
  let totalChangedVideos = 0;

  for (const course of courses) {
    if (course.deletedAt) continue;
    if (scopeSet && !scopeSet.has(course.id)) continue;
    if (course.videos.length === 0) continue;

    const cleanedTitles = cleanPlaylistVideoTitles(
      course.videos.map((v) => v.title),
      { playlistTitle: course.title, channel: course.channel }
    );

    const changes: VideoTitleChange[] = [];
    for (let i = 0; i < course.videos.length; i++) {
      const video = course.videos[i];
      const nextTitle = (cleanedTitles[i] ?? video.title).trim();
      if (nextTitle && nextTitle !== video.title) {
        changes.push({
          videoId: video.id,
          before: video.title,
          after: nextTitle,
        });
      }
    }

    if (changes.length > 0) {
      plans.push({
        courseId: course.id,
        courseTitle: course.title,
        changes,
      });
      totalChangedVideos += changes.length;
    }
  }

  return {
    plans,
    totalChangedVideos,
    affectedCoursesCount: plans.length,
  };
}

/**
 * Applies topic title cleanup strictly to `video.title` on targeted active courses.
 * Preserves all IDs, watch progress (`watchedSeconds`), completion flags/dates,
 * bookmarks, notes, durations, schedules, and manual overrides verbatim.
 */
export function applyCourseTitleCleanup(
  courses: CoursePlaylist[],
  targetCourseIds?: string[]
): ApplyCourseTitleCleanupResult {
  const preview = buildCourseTitleCleanupPreview(courses, targetCourseIds);
  if (preview.totalChangedVideos === 0) {
    return {
      courses,
      changedVideosCount: 0,
      affectedCoursesCount: 0,
      undoSnapshot: {},
    };
  }

  const changesByCourseId = new Map<string, Map<string, VideoTitleChange>>();
  const undoSnapshot: TitleCleanupUndoSnapshot = {};

  for (const plan of preview.plans) {
    const map = new Map<string, VideoTitleChange>();
    const courseSnapshot: Record<string, string> = {};
    for (const ch of plan.changes) {
      map.set(ch.videoId, ch);
      courseSnapshot[ch.videoId] = ch.before;
    }
    changesByCourseId.set(plan.courseId, map);
    undoSnapshot[plan.courseId] = courseSnapshot;
  }

  const nextCourses = courses.map((course) => {
    const courseChanges = changesByCourseId.get(course.id);
    if (!courseChanges) return course;

    return {
      ...course,
      videos: course.videos.map((video) => {
        const change = courseChanges.get(video.id);
        if (!change) return video;
        return {
          ...video,
          title: change.after,
        };
      }),
    };
  });

  return {
    courses: nextCourses,
    changedVideosCount: preview.totalChangedVideos,
    affectedCoursesCount: preview.affectedCoursesCount,
    undoSnapshot,
  };
}

/**
 * Restores previous video titles from a TitleCleanupUndoSnapshot without altering
 * any watch progress, completion states, notes, bookmarks, or statistics updated since.
 */
export function restoreCourseTitlesFromSnapshot(
  courses: CoursePlaylist[],
  undoSnapshot: TitleCleanupUndoSnapshot
): RestoreCourseTitlesResult {
  let restoredVideosCount = 0;
  let affectedCoursesCount = 0;

  const nextCourses = courses.map((course) => {
    const courseSnapshot = undoSnapshot[course.id];
    if (!courseSnapshot) return course;

    let courseRestored = 0;
    const nextVideos = course.videos.map((video) => {
      const originalTitle = courseSnapshot[video.id];
      if (typeof originalTitle !== 'string' || originalTitle === video.title) {
        return video;
      }
      courseRestored += 1;
      return {
        ...video,
        title: originalTitle,
      };
    });

    if (courseRestored === 0) return course;
    restoredVideosCount += courseRestored;
    affectedCoursesCount += 1;
    return {
      ...course,
      videos: nextVideos,
    };
  });

  return {
    courses: restoredVideosCount > 0 ? nextCourses : courses,
    restoredVideosCount,
    affectedCoursesCount,
  };
}
