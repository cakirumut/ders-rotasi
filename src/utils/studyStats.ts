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
    peakDay,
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
