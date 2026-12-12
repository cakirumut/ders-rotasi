import type { CoursePlaylist, ScheduledDay, StudyPlanSettings } from '../types/study';
import { getEffectiveVideoSeconds, isScheduledSegmentCompleted } from './scheduler';

export const SCHEDULE_SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2] as const;
export const SCHEDULE_DAILY_MINUTE_PRESETS = [45, 60, 90, 120, 180] as const;
// Display week starting Monday (1..6, 0)
export const SCHEDULE_WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
export const SCHEDULE_WEEKDAY_WORKDAYS = [1, 2, 3, 4, 5];
export const SCHEDULE_WEEKDAY_ALL = [0, 1, 2, 3, 4, 5, 6];

export interface ScheduleSummaryStats {
  finishDate: string | null;
  remainingStudyDays: number;
  totalStudyDays: number;
  remainingEffectiveSeconds: number;
  watchedEffectiveSeconds: number;
  totalEffectiveSeconds: number;
  watchedPercent: number;
  remainingVideoCount: number;
}

export type ScheduleDayFilter = 'all' | 'remaining' | 'completed';

export function cloneStudyPlan(plan: StudyPlanSettings): StudyPlanSettings {
  return {
    ...plan,
    studyDays: [...plan.studyDays].sort((a, b) => a - b),
  };
}

export function areStudyDaysEqual(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  for (let i = 0; i < sa.length; i++) {
    if (sa[i] !== sb[i]) return false;
  }
  return true;
}

export function areStudyPlansEqual(a: StudyPlanSettings, b: StudyPlanSettings): boolean {
  const modeA = a.goalMode ?? 'minutes';
  const modeB = b.goalMode ?? 'minutes';
  return (
    modeA === modeB &&
    a.dailyMinutes === b.dailyMinutes &&
    (a.targetDays ?? null) === (b.targetDays ?? null) &&
    (a.targetEndDate ?? null) === (b.targetEndDate ?? null) &&
    a.playbackSpeed === b.playbackSpeed &&
    a.startDate === b.startDate &&
    a.bufferMinutesPerVideo === b.bufferMinutesPerVideo &&
    areStudyDaysEqual(a.studyDays, b.studyDays)
  );
}

export function computeScheduleSummary(
  videos: CoursePlaylist['videos'],
  targetPlan: StudyPlanSettings,
  targetSchedule: ScheduledDay[]
): ScheduleSummaryStats {
  const incompleteDays = targetSchedule.filter((d) => !d.isCompletedDay);
  const finishDate =
    incompleteDays.length > 0
      ? incompleteDays[incompleteDays.length - 1].date
      : targetSchedule.length > 0
        ? targetSchedule[targetSchedule.length - 1].date
        : null;

  let remainingEffectiveSeconds = 0;
  let totalEffectiveSeconds = 0;
  let remainingVideoCount = 0;
  for (const v of videos) {
    totalEffectiveSeconds += getEffectiveVideoSeconds(v.durationSeconds, targetPlan);
    if (!v.completed) {
      remainingVideoCount += 1;
      const clampedWatched = Math.min(v.durationSeconds, Math.max(0, v.watchedSeconds || 0));
      const remRaw = Math.max(0, v.durationSeconds - clampedWatched);
      remainingEffectiveSeconds +=
        remRaw > 0 ? getEffectiveVideoSeconds(remRaw, targetPlan) : 0;
    }
  }

  const watchedEffectiveSeconds = Math.max(0, totalEffectiveSeconds - remainingEffectiveSeconds);
  const watchedPercent =
    totalEffectiveSeconds <= 0
      ? 0
      : remainingVideoCount === 0
        ? 100
        : watchedEffectiveSeconds > 0
          ? Math.min(99, Math.max(1, Math.round((watchedEffectiveSeconds / totalEffectiveSeconds) * 100)))
          : 0;

  return {
    finishDate,
    remainingStudyDays: incompleteDays.length,
    totalStudyDays: targetSchedule.length,
    remainingEffectiveSeconds,
    watchedEffectiveSeconds,
    totalEffectiveSeconds,
    watchedPercent,
    remainingVideoCount,
  };
}

export function filterScheduleDays(
  schedule: ScheduledDay[],
  filter: ScheduleDayFilter
): ScheduledDay[] {
  if (filter === 'all') return schedule;
  if (filter === 'completed') {
    return schedule.filter((d) => d.isCompletedDay);
  }
  return schedule.filter((d) => !d.isCompletedDay);
}

export function buildFirstUncompletedPartMap(schedule: ScheduledDay[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const day of schedule) {
    for (const seg of day.segments) {
      if (isScheduledSegmentCompleted(seg)) continue;
      const prev = map.get(seg.video.id);
      if (prev === undefined || seg.partIndex < prev) {
        map.set(seg.video.id, seg.partIndex);
      }
    }
  }
  return map;
}
