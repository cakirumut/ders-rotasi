import type { CoursePlaylist } from '../types/study';
import {
  TURKISH_MONTH_SHORT,
  addDaysIso,
  computeStudyStreak,
  formatTurkishDate,
  getEffectiveVideoSeconds,
  getTodayIso,
  parseIsoDate,
} from './scheduler';

export type DailyLogMap = Record<string, { minutes: number; completedVideos: number }>;

export interface StudyDayPoint {
  date: string;
  shortLabel: string;
  tooltipDate: string;
  minutes: number;
  completedVideos: number;
  isToday: boolean;
}

export interface StudySummaryData {
  rangeDays: 7 | 30;
  days: StudyDayPoint[];
  totalMinutes: number;
  totalCompletedVideos: number;
  activeDays: number;
  avgMinutesPerDay: number;
  avgActiveDayMinutes: number;
  maxMinutes: number;
  peakDay: StudyDayPoint | null;
  streakDays: number;
}

function formatAxisLabel(iso: string): string {
  const dt = parseIsoDate(iso);
  return `${dt.getDate()} ${TURKISH_MONTH_SHORT[dt.getMonth()]}`;
}

export function buildStudySummary(
  dailyLog: DailyLogMap,
  rangeDays: 7 | 30,
  todayIso: string = getTodayIso()
): StudySummaryData {
  const days: StudyDayPoint[] = [];
  let totalMinutes = 0;
  let totalCompletedVideos = 0;
  let activeDays = 0;
  let maxMinutes = 0;
  let peakDay: StudyDayPoint | null = null;
  let maxCompletedFallback = 0;
  let completedFallbackPeak: StudyDayPoint | null = null;

  for (let offset = -(rangeDays - 1); offset <= 0; offset += 1) {
    const date = addDaysIso(todayIso, offset);
    const raw = dailyLog[date];
    const minutes = raw && Number.isFinite(raw.minutes) ? Math.max(0, Math.round(raw.minutes)) : 0;
    const completedVideos =
      raw && Number.isFinite(raw.completedVideos)
        ? Math.max(0, Math.round(raw.completedVideos))
        : 0;

    totalMinutes += minutes;
    totalCompletedVideos += completedVideos;
    if (minutes > 0 || completedVideos > 0) {
      activeDays += 1;
    }

    const point: StudyDayPoint = {
      date,
      shortLabel: formatAxisLabel(date),
      tooltipDate: formatTurkishDate(date),
      minutes,
      completedVideos,
      isToday: date === todayIso,
    };
    days.push(point);

    if (minutes > maxMinutes) {
      maxMinutes = minutes;
      peakDay = point;
    }
    if (completedVideos > maxCompletedFallback) {
      maxCompletedFallback = completedVideos;
      completedFallbackPeak = point;
    }
  }

  const activeDateSet = new Set<string>();
  for (const [date, entry] of Object.entries(dailyLog)) {
    if ((entry?.minutes || 0) > 0 || (entry?.completedVideos || 0) > 0) {
      activeDateSet.add(date);
    }
  }

  return {
    rangeDays,
    days,
    totalMinutes,
    totalCompletedVideos,
    activeDays,
    avgMinutesPerDay: Math.round(totalMinutes / rangeDays),
    avgActiveDayMinutes: activeDays > 0 ? Math.round(totalMinutes / activeDays) : 0,
    maxMinutes,
    peakDay: peakDay ?? completedFallbackPeak,
    streakDays: computeStudyStreak(activeDateSet, todayIso),
  };
}

/**
 * Estimates unlogged effective study minutes when a video is toggled complete manually.
 */
export function computeManualCompletionMinutes(
  durationSeconds: number,
  watchedSeconds: number,
  playbackSpeed: number
): number {
  const clampedWatched = Math.max(0, Math.min(durationSeconds, watchedSeconds || 0));
  // If user already watched >= 85% via player, playback logging already accounted for most of it
  if (durationSeconds > 0 && clampedWatched >= durationSeconds * 0.85) {
    return 0;
  }
  const unloggedRawSeconds = Math.max(0, durationSeconds - clampedWatched);
  const effSeconds = getEffectiveVideoSeconds(unloggedRawSeconds, {
    playbackSpeed,
    bufferMinutesPerVideo: 0,
  });
  return Math.max(1, Math.round(effSeconds / 60));
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Rebuilds the entire dailyLog strictly from active (non-trashed) courses' completed videos
 * grouped by `completedAt` (with fallback to `course.createdAt`), adjusted for playbackSpeed.
 */
export function rebuildDailyLogFromCourses(
  courses: CoursePlaylist[],
  todayIso: string = getTodayIso()
): DailyLogMap {
  const buckets: DailyLogMap = {};

  for (const course of courses) {
    if (course.deletedAt) continue;
    const speed = course.plan?.playbackSpeed || 1;
    const fallbackDate = ISO_DATE_RE.test(course.createdAt) ? course.createdAt : todayIso;

    for (const video of course.videos) {
      if (!video.completed) continue;
      const date =
        video.completedAt && ISO_DATE_RE.test(video.completedAt)
          ? video.completedAt
          : fallbackDate;
      const effSeconds = getEffectiveVideoSeconds(video.durationSeconds, {
        playbackSpeed: speed,
        bufferMinutesPerVideo: 0,
      });
      const minutes = Math.max(1, Math.round(effSeconds / 60));

      const prev = buckets[date] ?? { minutes: 0, completedVideos: 0 };
      buckets[date] = {
        minutes: prev.minutes + minutes,
        completedVideos: prev.completedVideos + 1,
      };
    }
  }

  const orderedEntries = Object.entries(buckets)
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 400);

  return Object.fromEntries(orderedEntries);
}

/**
 * Reconciles `dailyLog` against actual active courses without wiping out valid Pomodoro-only
 * or partial-watch days (`completedVideos === 0 && minutes > 0`).
 * Fixes drifted `completedVideos` counts (from deleted/trashed/unchecked videos) and repairs
 * zero/inflated minutes on dates where `completedVideos` diverged.
 */
export function reconcileDailyLogWithCourses(
  dailyLog: DailyLogMap,
  courses: CoursePlaylist[],
  todayIso: string = getTodayIso()
): { dailyLog: DailyLogMap; changed: boolean } {
  const rebuilt = rebuildDailyLogFromCourses(courses, todayIso);
  const allDates = new Set<string>([
    ...Object.keys(dailyLog).filter((d) => ISO_DATE_RE.test(d)),
    ...Object.keys(rebuilt),
  ]);

  const nextLog: DailyLogMap = {};
  for (const date of Array.from(allDates).sort((a, b) => b.localeCompare(a))) {
    if (Object.keys(nextLog).length >= 400) break;

    const rawPrev = dailyLog[date];
    const prevMin =
      rawPrev && Number.isFinite(rawPrev.minutes) ? Math.max(0, Math.round(rawPrev.minutes)) : 0;
    const prevComp =
      rawPrev && Number.isFinite(rawPrev.completedVideos)
        ? Math.max(0, Math.round(rawPrev.completedVideos))
        : 0;

    const actual = rebuilt[date];
    const actualComp = actual?.completedVideos ?? 0;
    const actualMin = actual?.minutes ?? 0;

    let nextMin = prevMin;
    let nextComp = prevComp;

    if (prevComp === 0 && actualComp === 0) {
      // Pure Pomodoro / partial watch day — preserve valid minutes
      nextMin = prevMin;
      nextComp = 0;
    } else if (prevComp !== actualComp) {
      nextComp = actualComp;
      if (actualComp === 0) {
        nextMin = 0;
      } else if (prevComp > actualComp) {
        nextMin = actualMin;
      } else {
        nextMin = Math.max(prevMin, actualMin);
      }
    } else if (actualComp > 0 && prevMin < actualMin) {
      nextMin = actualMin;
    }

    if (nextMin > 0 || nextComp > 0) {
      nextLog[date] = { minutes: nextMin, completedVideos: nextComp };
    }
  }

  const prevKeys = Object.keys(dailyLog);
  const nextKeys = Object.keys(nextLog);
  let changed = prevKeys.length !== nextKeys.length;
  if (!changed) {
    for (const k of nextKeys) {
      const p = dailyLog[k];
      const n = nextLog[k];
      if (!p || p.minutes !== n.minutes || p.completedVideos !== n.completedVideos) {
        changed = true;
        break;
      }
    }
  }

  return { dailyLog: changed ? nextLog : dailyLog, changed };
}
