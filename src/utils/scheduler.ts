import type {
  CourseMetrics,
  CoursePlaylist,
  ScheduledDay,
  StudyPlanSettings,
  VideoItem,
} from '../types/study';

export const TURKISH_DAY_SHORT = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'] as const;
export const TURKISH_DAY_FULL = [
  'Pazar',
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
] as const;
export const TURKISH_MONTH_SHORT = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
] as const;

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIso(): string {
  return toIsoDate(new Date());
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDaysIso(iso: string, days: number): string {
  const dt = parseIsoDate(iso);
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt);
}

export function formatTurkishDate(iso: string): string {
  const dt = parseIsoDate(iso);
  const day = dt.getDate();
  const month = TURKISH_MONTH_SHORT[dt.getMonth()];
  const weekday = TURKISH_DAY_SHORT[dt.getDay()];
  return `${day} ${month}, ${weekday}`;
}

export function formatTurkishShortDate(iso: string): string {
  const dt = parseIsoDate(iso);
  return `${dt.getDate()} ${TURKISH_MONTH_SHORT[dt.getMonth()]}`;
}

/**
 * Effective seconds required to study a single video given playback speed and note buffer.
 */
export function getEffectiveVideoSeconds(
  durationSeconds: number,
  plan: Pick<StudyPlanSettings, 'playbackSpeed' | 'bufferMinutesPerVideo'>
): number {
  const speed = Math.max(0.5, Math.min(3, plan.playbackSpeed || 1));
  const buffer = Math.max(0, plan.bufferMinutesPerVideo || 0) * 60;
  return Math.round(Math.max(0, durationSeconds) / speed) + buffer;
}

/**
 * Finds the next valid study date on or after `fromIso` matching `studyDays`.
 */
export function nextValidStudyDate(fromIso: string, studyDays: number[]): string {
  const allowed = studyDays.length > 0 ? new Set(studyDays) : new Set([0, 1, 2, 3, 4, 5, 6]);
  let cursor = fromIso;
  for (let i = 0; i < 14; i++) {
    const dt = parseIsoDate(cursor);
    if (allowed.has(dt.getDay())) {
      return cursor;
    }
    cursor = addDaysIso(cursor, 1);
  }
  return fromIso;
}

/**
 * Generates an ordered day-by-day study schedule for a course playlist.
 * - Completed videos with `completedAt` are placed on their completion date (or override date).
 * - Remaining videos are packed sequentially into active study days respecting `dailyMinutes`.
 * - Manual overrides (`manualDayOverrides[videoId]`) pin a video to a specific date.
 * - If a single video exceeds the daily budget, it occupies its own day cleanly without infinite looping.
 */
export function generateStudySchedule(
  course: CoursePlaylist,
  todayIso: string = getTodayIso()
): ScheduledDay[] {
  const { videos, plan, manualDayOverrides } = course;
  if (videos.length === 0) return [];

  const dailyBudgetSeconds = Math.max(10, plan.dailyMinutes || 60) * 60;
  const buckets = new Map<string, VideoItem[]>();

  const pushToDay = (dateIso: string, video: VideoItem) => {
    const list = buckets.get(dateIso);
    if (list) {
      list.push(video);
    } else {
      buckets.set(dateIso, [video]);
    }
  };

  // Track effective time already assigned to each day via overrides
  const dayLoadSeconds = new Map<string, number>();

  // 1. Assign videos with explicit manual overrides or completedAt dates first
  const autoQueue: VideoItem[] = [];
  for (const video of videos) {
    const override = manualDayOverrides?.[video.id];
    if (override && /^\d{4}-\d{2}-\d{2}$/.test(override)) {
      pushToDay(override, video);
      const eff = getEffectiveVideoSeconds(video.durationSeconds, plan);
      dayLoadSeconds.set(override, (dayLoadSeconds.get(override) || 0) + eff);
      continue;
    }

    if (video.completed && video.completedAt && /^\d{4}-\d{2}-\d{2}$/.test(video.completedAt)) {
      pushToDay(video.completedAt, video);
      const eff = getEffectiveVideoSeconds(video.durationSeconds, plan);
      dayLoadSeconds.set(video.completedAt, (dayLoadSeconds.get(video.completedAt) || 0) + eff);
      continue;
    }

    autoQueue.push(video);
  }

  // 2. Pack remaining videos starting from max(plan.startDate, todayIso) for incomplete items
  // or plan.startDate if all items are scheduled from start.
  const baseStart =
    plan.startDate && /^\d{4}-\d{2}-\d{2}$/.test(plan.startDate) ? plan.startDate : todayIso;
  let cursorDate = nextValidStudyDate(baseStart, plan.studyDays);

  for (const video of autoQueue) {
    // If video is uncompleted and cursor is in the past before today, still respect plan.startDate
    // so users can see behind-schedule items, OR advance normally by daily budget.
    const effSec = getEffectiveVideoSeconds(video.durationSeconds, plan);

    let safety = 0;
    while (safety < 730) {
      safety++;
      const currentLoad = dayLoadSeconds.get(cursorDate) || 0;
      const existingCount = buckets.get(cursorDate)?.length || 0;

      // Place on cursorDate if day is empty OR fits within budget (with 15% soft overflow grace for tidy completion)
      if (existingCount === 0 || currentLoad + effSec <= dailyBudgetSeconds * 1.15) {
        pushToDay(cursorDate, video);
        dayLoadSeconds.set(cursorDate, currentLoad + effSec);
        // If this single video already filled/exceeded the budget, advance cursor for next video
        if (currentLoad + effSec >= dailyBudgetSeconds) {
          cursorDate = nextValidStudyDate(addDaysIso(cursorDate, 1), plan.studyDays);
        }
        break;
      }

      cursorDate = nextValidStudyDate(addDaysIso(cursorDate, 1), plan.studyDays);
    }
  }

  // 3. Build sorted ScheduledDay array
  const sortedDates = Array.from(buckets.keys()).sort();

  return sortedDates.map((date) => {
    const dayVideos = buckets.get(date) || [];
    const rawTotalSeconds = dayVideos.reduce((acc, v) => acc + v.durationSeconds, 0);
    const effectiveTotalSeconds = dayVideos.reduce(
      (acc, v) => acc + getEffectiveVideoSeconds(v.durationSeconds, plan),
      0
    );
    const completedCount = dayVideos.filter((v) => v.completed).length;
    const dt = parseIsoDate(date);

    return {
      date,
      dayOfWeek: dt.getDay(),
      isToday: date === todayIso,
      isPast: date < todayIso,
      videos: dayVideos,
      rawTotalSeconds,
      effectiveTotalSeconds,
      completedCount,
      isCompletedDay: dayVideos.length > 0 && completedCount === dayVideos.length,
    };
  });
}

/**
 * Computes consecutive daily study streak ending today (or yesterday if not studied yet today).
 */
export function computeStudyStreak(
  completedDates: Set<string>,
  todayIso: string = getTodayIso()
): number {
  let streak = 0;
  let cursor = completedDates.has(todayIso) ? todayIso : addDaysIso(todayIso, -1);

  while (completedDates.has(cursor)) {
    streak++;
    cursor = addDaysIso(cursor, -1);
  }
  return streak;
}

/**
 * Computes high-level progress & timing metrics for a course.
 */
export function computeCourseMetrics(
  course: CoursePlaylist,
  schedule: ScheduledDay[],
  todayIso: string = getTodayIso()
): CourseMetrics {
  const totalVideos = course.videos.length;
  let completedVideos = 0;
  let totalSeconds = 0;
  let completedSeconds = 0;
  let remainingSeconds = 0;
  let effectiveRemainingSeconds = 0;

  const completedDateSet = new Set<string>();

  for (const video of course.videos) {
    totalSeconds += video.durationSeconds;
    if (video.completed) {
      completedVideos++;
      completedSeconds += video.durationSeconds;
      if (video.completedAt) {
        completedDateSet.add(video.completedAt);
      }
    } else {
      const clampedWatched = Math.min(video.durationSeconds, Math.max(0, video.watchedSeconds || 0));
      completedSeconds += clampedWatched;
      const left = Math.max(0, video.durationSeconds - clampedWatched);
      remainingSeconds += left;
      effectiveRemainingSeconds += getEffectiveVideoSeconds(left, course.plan);
    }
  }

  const remainingVideos = totalVideos - completedVideos;
  const completionPercent =
    totalSeconds > 0 ? Math.min(100, Math.round((completedSeconds / totalSeconds) * 100)) : 0;

  // Find latest scheduled day containing an incomplete video (or last day overall)
  const incompleteDays = schedule.filter((d) => !d.isCompletedDay);
  const estimatedFinishDate =
    incompleteDays.length > 0
      ? incompleteDays[incompleteDays.length - 1].date
      : schedule.length > 0
        ? schedule[schedule.length - 1].date
        : null;

  const todayEntry = schedule.find((d) => d.isToday);
  const todayVideos = todayEntry ? todayEntry.videos : [];
  const overdueVideos = schedule
    .filter((d) => d.isPast)
    .flatMap((d) => d.videos.filter((v) => !v.completed));

  return {
    totalVideos,
    completedVideos,
    remainingVideos,
    totalSeconds,
    completedSeconds,
    remainingSeconds,
    effectiveRemainingSeconds,
    completionPercent,
    estimatedFinishDate,
    totalStudyDays: schedule.length,
    todayVideos,
    overdueVideos,
    streakDays: computeStudyStreak(completedDateSet, todayIso),
  };
}

export const MIN_DAILY_MINUTES = 20;
export const MAX_DAILY_MINUTES = 480;
export const DAILY_MINUTES_STEP = 5;

/**
 * Recommends a daily study minutes budget needed to finish remaining videos by `targetDateIso`,
 * always aligned to valid slider steps within [MIN_DAILY_MINUTES, MAX_DAILY_MINUTES].
 */
export function calculateRequiredDailyMinutes(
  course: CoursePlaylist,
  targetDateIso: string,
  todayIso: string = getTodayIso()
): number {
  const remainingEffectiveSeconds = course.videos
    .filter((v) => !v.completed)
    .reduce((sum, v) => sum + getEffectiveVideoSeconds(v.durationSeconds, course.plan), 0);

  if (remainingEffectiveSeconds <= 0) {
    return Math.min(MAX_DAILY_MINUTES, Math.max(MIN_DAILY_MINUTES, course.plan.dailyMinutes));
  }

  const allowed =
    course.plan.studyDays.length > 0
      ? new Set(course.plan.studyDays)
      : new Set([0, 1, 2, 3, 4, 5, 6]);

  const effectiveStart =
    course.plan.startDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(course.plan.startDate) &&
    course.plan.startDate > todayIso
      ? course.plan.startDate
      : todayIso;

  let availableDays = 0;
  let cursor = effectiveStart;
  let safety = 0;
  while (cursor <= targetDateIso && safety < 730) {
    safety++;
    if (allowed.has(parseIsoDate(cursor).getDay())) {
      availableDays++;
    }
    cursor = addDaysIso(cursor, 1);
  }

  const days = Math.max(1, availableDays);
  const rounded =
    Math.ceil(remainingEffectiveSeconds / 60 / days / DAILY_MINUTES_STEP) * DAILY_MINUTES_STEP;
  return Math.min(MAX_DAILY_MINUTES, Math.max(MIN_DAILY_MINUTES, rounded));
}
