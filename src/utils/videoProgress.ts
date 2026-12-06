import type { StudyAppState } from '../types/study';
import { computeManualCompletionMinutes } from './studyStats';

/**
 * Pure state transition for manual video completion toggle.
 * - On completion: records `completedAt: todayIso` and increments `dailyLog[todayIso]`.
 * - On un-completion: reverts from the video's original `completedAt` date (not `todayIso`)
 *   and subtracts its effective minutes so repeated toggles never inflate study time.
 */
export function applyToggleVideoComplete(
  prev: StudyAppState,
  courseId: string,
  videoId: string,
  todayIso: string
): StudyAppState {
  let changed = false;
  let targetDate = todayIso;
  let deltaCompleted = 0;
  let deltaMinutes = 0;

  const nextCourses = prev.courses.map((course) => {
    if (course.id !== courseId) return course;
    return {
      ...course,
      videos: course.videos.map((v) => {
        if (v.id !== videoId) return v;
        changed = true;
        const nextCompleted = !v.completed;
        if (nextCompleted) {
          targetDate = todayIso;
          deltaCompleted = 1;
          deltaMinutes = computeManualCompletionMinutes(
            v.durationSeconds,
            v.watchedSeconds,
            course.plan.playbackSpeed
          );
          return {
            ...v,
            completed: true,
            completedAt: todayIso,
            watchedSeconds: v.durationSeconds,
          };
        }

        targetDate =
          v.completedAt && /^\d{4}-\d{2}-\d{2}$/.test(v.completedAt)
            ? v.completedAt
            : todayIso;
        deltaCompleted = -1;
        deltaMinutes = -computeManualCompletionMinutes(
          v.durationSeconds,
          0,
          course.plan.playbackSpeed
        );
        return {
          ...v,
          completed: false,
          completedAt: undefined,
          watchedSeconds: 0,
        };
      }),
    };
  });

  if (!changed) return prev;

  const existingLog = prev.dailyLog[targetDate] ?? { minutes: 0, completedVideos: 0 };
  const nextMinutes = Math.max(0, existingLog.minutes + deltaMinutes);
  const nextCompletedVideos = Math.max(0, existingLog.completedVideos + deltaCompleted);

  const nextDailyLog = { ...prev.dailyLog };
  if (nextMinutes === 0 && nextCompletedVideos === 0) {
    delete nextDailyLog[targetDate];
  } else {
    nextDailyLog[targetDate] = {
      minutes: nextMinutes,
      completedVideos: nextCompletedVideos,
    };
  }

  return {
    ...prev,
    courses: nextCourses,
    dailyLog: nextDailyLog,
  };
}

/**
 * Pure state transition for live video progress updates.
 * - Preserves `completed: true` on already-completed videos (never un-completes during playback/seek).
 * - Automatically marks a video complete at >= 98% or within 3 seconds of the end, incrementing `dailyLog[today].completedVideos`.
 * - Returns the exact `prev` state reference when nothing actually changed to prevent redundant renders and cloud writes.
 */
export function applyWatchedSecondsUpdate(
  prev: StudyAppState,
  activeCourseId: string | null,
  videoId: string,
  watchedSeconds: number,
  todayIso: string,
  actualDurationSeconds?: number
): StudyAppState {
  if (!activeCourseId) return prev;

  let changed = false;
  let newlyCompleted = 0;

  const nextCourses = prev.courses.map((course) => {
    if (course.id !== activeCourseId) return course;

    let courseChanged = false;
    const nextVideos = course.videos.map((v) => {
      if (v.id !== videoId) return v;

      const nextDuration =
        actualDurationSeconds && actualDurationSeconds > 10
          ? Math.round(actualDurationSeconds)
          : v.durationSeconds;

      const clamped = Math.max(0, Math.min(nextDuration, Math.round(watchedSeconds)));
      const reachedEnd =
        nextDuration > 0 && clamped >= Math.max(nextDuration - 3, Math.floor(nextDuration * 0.98));

      const nextCompleted = v.completed || reachedEnd;
      const nextWatched = nextCompleted ? nextDuration : clamped;
      const nextCompletedAt = nextCompleted ? v.completedAt || todayIso : v.completedAt;

      if (
        nextDuration === v.durationSeconds &&
        nextWatched === v.watchedSeconds &&
        nextCompleted === v.completed &&
        nextCompletedAt === v.completedAt
      ) {
        return v;
      }

      courseChanged = true;
      changed = true;
      if (!v.completed && nextCompleted) {
        newlyCompleted += 1;
      }

      return {
        ...v,
        durationSeconds: nextDuration,
        watchedSeconds: nextWatched,
        completed: nextCompleted,
        completedAt: nextCompletedAt,
      };
    });

    return courseChanged
      ? { ...course, videos: nextVideos, lastWatchedVideoId: videoId }
      : course;
  });

  if (!changed) return prev;

  if (newlyCompleted === 0) {
    return {
      ...prev,
      courses: nextCourses,
    };
  }

  const existingLog = prev.dailyLog[todayIso] ?? { minutes: 0, completedVideos: 0 };
  return {
    ...prev,
    courses: nextCourses,
    dailyLog: {
      ...prev.dailyLog,
      [todayIso]: {
        ...existingLog,
        completedVideos: existingLog.completedVideos + newlyCompleted,
      },
    },
  };
}
