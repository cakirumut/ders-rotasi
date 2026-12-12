import type { StudyAppState, VideoItem } from '../types/study';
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
 * Pure state transition for incrementing daily study minutes (with optional per-course attribution).
 */
export function applyStudyMinutesLog(
  prev: StudyAppState,
  minutes: number,
  todayIso: string,
  courseId?: string | null
): StudyAppState {
  if (!Number.isFinite(minutes) || minutes <= 0) return prev;
  const rounded = Math.round(minutes);
  if (rounded <= 0) return prev;
  const existing = prev.dailyLog[todayIso] ?? { minutes: 0, completedVideos: 0 };
  const normalizedCourseId = typeof courseId === 'string' && courseId.trim() ? courseId.trim() : null;
  let nextByCourse = existing.byCourse;
  if (normalizedCourseId) {
    nextByCourse = {
      ...(existing.byCourse ?? {}),
      [normalizedCourseId]: (existing.byCourse?.[normalizedCourseId] ?? 0) + rounded,
    };
  }
  return {
    ...prev,
    dailyLog: {
      ...prev.dailyLog,
      [todayIso]: nextByCourse
        ? { ...existing, minutes: existing.minutes + rounded, byCourse: nextByCourse }
        : { ...existing, minutes: existing.minutes + rounded },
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

export interface VideoToggleSegment {
  startSeconds: number;
  endSeconds: number;
  partIndex?: number;
  totalParts?: number;
}

export interface ToggleUndoEntry {
  prevWatched: number;
  postWatched: number;
  wasCompleted: boolean;
  wasCompletedAt?: string;
  targetDate: string;
  deltaMinutes: number;
  deltaCompleted: number;
}

export type ToggleUndoStore = Map<string, ToggleUndoEntry[]>;

export function createToggleUndoStore(): ToggleUndoStore {
  return new Map();
}

const videoUndoWeakMap = new WeakMap<VideoItem, ToggleUndoEntry[]>();

function findUndoEntryIndex(
  stack: ToggleUndoEntry[],
  watchedSeconds: number,
  targetEnd: number,
  isFinalOrWhole: boolean
): number {
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i];
    if (isFinalOrWhole) {
      if (entry.postWatched === watchedSeconds) return i;
    } else {
      if (entry.postWatched === targetEnd) return i;
      if (entry.postWatched >= targetEnd && entry.prevWatched < targetEnd) return i;
    }
  }
  return -1;
}

/**
 * Pure state transition for manual video or split-segment completion toggle.
 * - On split segment (non-final) completion: advances `watchedSeconds` only up to `segment.endSeconds`
 *   and logs only that segment's effective minutes without marking the whole video completed.
 * - On final/whole completion: records `completedAt: todayIso` and increments `dailyLog[todayIso]`.
 * - On un-completion: preserves/restores the previous `watchedSeconds` position and reverts the exact
 *   logged minutes/completions on their original `targetDate` (never inflating study time).
 */
export function applyToggleVideoComplete(
  prev: StudyAppState,
  courseId: string,
  videoId: string,
  todayIso: string,
  segment?: VideoToggleSegment,
  undoStore?: ToggleUndoStore
): StudyAppState {
  let changed = false;
  const logAdjustments: Array<{ date: string; deltaMinutes: number; deltaCompleted: number }> = [];
  const storeKey = `${courseId}:${videoId}`;

  const nextCourses = prev.courses.map((course) => {
    if (course.id !== courseId) return course;
    return {
      ...course,
      videos: course.videos.map((v) => {
        if (v.id !== videoId) return v;
        changed = true;

        const isFinalOrWhole =
          !segment ||
          segment.endSeconds >= v.durationSeconds ||
          shouldAutoCompleteVideo(segment.endSeconds, v.durationSeconds);

        const targetEnd = isFinalOrWhole
          ? v.durationSeconds
          : Math.max(0, Math.min(v.durationSeconds, Math.round(segment.endSeconds)));

        const currentWatched = Math.max(
          0,
          Math.min(v.durationSeconds, Math.round(v.watchedSeconds || 0))
        );

        const isCurrentlyDone = isFinalOrWhole
          ? v.completed
          : v.completed || currentWatched >= targetEnd;

        const existingStack = [
          ...(undoStore?.get(storeKey) ?? videoUndoWeakMap.get(v) ?? []),
        ];

        if (!isCurrentlyDone) {
          let targetDate = todayIso;
          let deltaCompleted = 0;
          let deltaMinutes = 0;
          let nextCompleted = v.completed;
          let nextCompletedAt = v.completedAt;
          let nextWatched = currentWatched;

          if (isFinalOrWhole) {
            nextCompleted = true;
            nextCompletedAt = todayIso;
            nextWatched = v.durationSeconds;
            targetDate = todayIso;
            deltaCompleted = 1;
            deltaMinutes = computeManualCompletionMinutes(
              v.durationSeconds,
              currentWatched,
              course.plan.playbackSpeed
            );
          } else {
            nextCompleted = false;
            nextCompletedAt = undefined;
            nextWatched = Math.max(currentWatched, targetEnd);
            targetDate = todayIso;
            deltaCompleted = 0;
            deltaMinutes =
              nextWatched > currentWatched
                ? computeManualCompletionMinutes(
                    nextWatched,
                    currentWatched,
                    course.plan.playbackSpeed
                  )
                : 0;
          }

          if (deltaMinutes !== 0 || deltaCompleted !== 0) {
            logAdjustments.push({ date: targetDate, deltaMinutes, deltaCompleted });
          }

          const updatedVideo: VideoItem = {
            ...v,
            completed: nextCompleted,
            completedAt: nextCompletedAt,
            lastWatchedAt: nextWatched > 0 ? todayIso : v.lastWatchedAt,
            watchedSeconds: nextWatched,
          };

          const entry: ToggleUndoEntry = {
            prevWatched: currentWatched,
            postWatched: nextWatched,
            wasCompleted: v.completed,
            wasCompletedAt: v.completedAt,
            targetDate,
            deltaMinutes,
            deltaCompleted,
          };
          const nextStack = [...existingStack, entry].slice(-10);
          videoUndoWeakMap.set(updatedVideo, nextStack);
          undoStore?.set(storeKey, nextStack);

          return updatedVideo;
        }

        // Unchecking (segment or whole video)
        const matchIdx = findUndoEntryIndex(existingStack, currentWatched, targetEnd, isFinalOrWhole);
        let restoredWatched: number;
        let nextStack = existingStack;

        if (matchIdx >= 0) {
          const matched = existingStack[matchIdx];
          restoredWatched = Math.max(0, Math.min(v.durationSeconds, matched.prevWatched));
          // If unchecking an earlier split segment while a later segment had completed the whole video,
          // revert every subsequent toggle entry from matchIdx onward so dailyLog & watch position stay exact.
          const revertedEntries = existingStack.slice(matchIdx);
          nextStack = existingStack.slice(0, matchIdx);

          if (v.completed && revertedEntries.every((e) => e.deltaCompleted === 0)) {
            const origDate =
              v.completedAt && /^\d{4}-\d{2}-\d{2}$/.test(v.completedAt)
                ? v.completedAt
                : todayIso;
            logAdjustments.push({
              date: origDate,
              deltaMinutes: -computeManualCompletionMinutes(
                v.durationSeconds,
                matched.postWatched,
                course.plan.playbackSpeed
              ),
              deltaCompleted: -1,
            });
          }

          for (const e of revertedEntries) {
            if (e.deltaMinutes !== 0 || e.deltaCompleted !== 0) {
              logAdjustments.push({
                date: e.targetDate,
                deltaMinutes: -e.deltaMinutes,
                deltaCompleted: -e.deltaCompleted,
              });
            }
          }
        } else {
          // No in-memory undo history (e.g. after page reload)
          restoredWatched =
            segment && segment.startSeconds > 0
              ? Math.max(0, Math.min(v.durationSeconds, Math.round(segment.startSeconds)))
              : 0;

          if (v.completed) {
            const origDate =
              v.completedAt && /^\d{4}-\d{2}-\d{2}$/.test(v.completedAt)
                ? v.completedAt
                : todayIso;
            logAdjustments.push({
              date: origDate,
              deltaMinutes: -computeManualCompletionMinutes(
                v.durationSeconds,
                restoredWatched,
                course.plan.playbackSpeed
              ),
              deltaCompleted: -1,
            });
          } else if (currentWatched > restoredWatched) {
            const cappedCurrent = Math.min(currentWatched, targetEnd);
            if (cappedCurrent > restoredWatched) {
              logAdjustments.push({
                date: todayIso,
                deltaMinutes: -computeManualCompletionMinutes(
                  cappedCurrent,
                  restoredWatched,
                  course.plan.playbackSpeed
                ),
                deltaCompleted: 0,
              });
            }
          }
        }

        const updatedVideo: VideoItem = {
          ...v,
          completed: false,
          completedAt: undefined,
          lastWatchedAt: restoredWatched > 0 ? v.lastWatchedAt : undefined,
          watchedSeconds: restoredWatched,
        };
        if (nextStack.length > 0) {
          videoUndoWeakMap.set(updatedVideo, nextStack);
          undoStore?.set(storeKey, nextStack);
        } else {
          undoStore?.delete(storeKey);
        }

        return updatedVideo;
      }),
    };
  });

  if (!changed) return prev;

  const nextDailyLog = { ...prev.dailyLog };
  for (const adj of logAdjustments) {
    const existingLog = nextDailyLog[adj.date] ?? { minutes: 0, completedVideos: 0 };
    const nextMinutes = Math.max(0, existingLog.minutes + adj.deltaMinutes);
    const nextCompletedVideos = Math.max(0, existingLog.completedVideos + adj.deltaCompleted);
    const nextByCourse: Record<string, number> = { ...(existingLog.byCourse ?? {}) };
    if (adj.deltaMinutes !== 0) {
      const updatedCourseMinutes = Math.max(0, (nextByCourse[courseId] ?? 0) + adj.deltaMinutes);
      if (updatedCourseMinutes > 0) {
        nextByCourse[courseId] = updatedCourseMinutes;
      } else {
        delete nextByCourse[courseId];
      }
    }
    if (nextMinutes === 0 && nextCompletedVideos === 0) {
      delete nextDailyLog[adj.date];
    } else if (Object.keys(nextByCourse).length > 0) {
      nextDailyLog[adj.date] = {
        minutes: nextMinutes,
        completedVideos: nextCompletedVideos,
        byCourse: nextByCourse,
      };
    } else {
      nextDailyLog[adj.date] = {
        minutes: nextMinutes,
        completedVideos: nextCompletedVideos,
      };
    }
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
      const nextLastWatchedAt =
        nextCompleted
          ? v.lastWatchedAt
          : nextWatched > 0
            ? nextWatched !== v.watchedSeconds
              ? todayIso
              : v.lastWatchedAt
            : undefined;

      if (
        nextDuration === v.durationSeconds &&
        nextWatched === v.watchedSeconds &&
        nextCompleted === v.completed &&
        nextCompletedAt === v.completedAt &&
        nextLastWatchedAt === v.lastWatchedAt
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
        lastWatchedAt: nextLastWatchedAt,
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
