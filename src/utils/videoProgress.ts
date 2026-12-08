import type { StudyAppState } from '../types/study';
import { getEffectiveVideoSeconds } from './scheduler';
import { computeManualCompletionMinutes } from './studyStats';

/**
 * Resolves playback status when the YouTube player emits BUFFERING.
 * Prevents scrubbing/seeking while paused from falsely reporting 'playing'.
 */
export function resolveBufferingPlaybackStatus(wasPlaying: boolean): 'playing' | 'paused' {
  return wasPlaying ? 'playing' : 'paused';
}

/**
 * Consumes accumulated partial playback seconds (>= 30s) into whole minutes.
 * Leaves < 30s untouched when not yet settled so brief tab switches don't discard progress.
 */
export function consumePendingWatchMinutes(
  pendingSeconds: number,
  alreadySettled: boolean
): { loggedMinutes: number; nextPendingSeconds: number } {
  if (alreadySettled) {
    return { loggedMinutes: 0, nextPendingSeconds: 0 };
  }
  if (!Number.isFinite(pendingSeconds) || pendingSeconds < 30) {
    return {
      loggedMinutes: 0,
      nextPendingSeconds: Number.isFinite(pendingSeconds) ? Math.max(0, pendingSeconds) : 0,
    };
  }
  return {
    loggedMinutes: Math.round(pendingSeconds / 60),
    nextPendingSeconds: 0,
  };
}

/**
 * Pure state transition for incrementing daily study minutes.
 */
export function applyStudyMinutesLog(
  prev: StudyAppState,
  minutes: number,
  todayIso: string
): StudyAppState {
  if (!Number.isFinite(minutes) || minutes <= 0) return prev;
  const rounded = Math.round(minutes);
  if (rounded <= 0) return prev;
  const existing = prev.dailyLog[todayIso] ?? { minutes: 0, completedVideos: 0 };
  return {
    ...prev,
    dailyLog: {
      ...prev.dailyLog,
      [todayIso]: { ...existing, minutes: existing.minutes + rounded },
    },
  };
}

/**
 * True when playback progress reached >= 98% or within 3 seconds of the end.
 */
export function shouldAutoCompleteVideo(
  watchedSeconds: number,
  durationSeconds: number
): boolean {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return false;
  const dur = Math.round(durationSeconds);
  const clamped = Math.max(0, Math.min(dur, Math.round(watchedSeconds)));
  return clamped >= Math.max(dur - 3, Math.floor(dur * 0.98));
}

/**
 * Calculates real wall-clock seconds watched between two playback ticks,
 * scaled by playbackSpeed and bounded by actual elapsed wall time so
 * fast-forward seeks do not fabricate study minutes.
 */
export function computeCappedWallClockDeltaSeconds(
  prevVideoSec: number,
  nextVideoSec: number,
  elapsedWallMs: number | null,
  playbackSpeed: number
): number {
  if (nextVideoSec <= prevVideoSec) return 0;
  const videoDelta = nextVideoSec - prevVideoSec;
  if (videoDelta > 15) return 0;

  const speed = Math.max(0.5, Math.min(3, playbackSpeed || 1));
  const expectedWallSec = videoDelta / speed;

  if (elapsedWallMs !== null && Number.isFinite(elapsedWallMs) && elapsedWallMs >= 0) {
    const maxAllowedWallSec = elapsedWallMs / 1000 + 0.6;
    return Math.max(0, Math.min(expectedWallSec, maxAllowedWallSec));
  }

  return expectedWallSec;
}

/**
 * Calculates remaining unlogged effective minutes when a video reaches auto-completion or ends.
 */
export function computeRemainingCompletionMinutes(
  durationSeconds: number,
  initialWatchedSeconds: number,
  playbackSpeed: number,
  alreadyLoggedMinutes: number
): number {
  const dur = Math.max(0, Math.round(durationSeconds));
  const initialWatched = Math.max(0, Math.min(dur, Math.round(initialWatchedSeconds)));
  const unloggedVideoSeconds = Math.max(0, dur - initialWatched);
  if (unloggedVideoSeconds <= 0) return 0;

  const speed = Math.max(0.5, Math.min(3, playbackSpeed || 1));
  const effSeconds = getEffectiveVideoSeconds(unloggedVideoSeconds, {
    playbackSpeed: speed,
    bufferMinutesPerVideo: 0,
  });
  const targetEffectiveMins = Math.max(1, Math.round(effSeconds / 60));
  return Math.max(0, targetEffectiveMins - Math.max(0, Math.round(alreadyLoggedMinutes)));
}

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
      const reachedEnd = shouldAutoCompleteVideo(clamped, nextDuration);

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
