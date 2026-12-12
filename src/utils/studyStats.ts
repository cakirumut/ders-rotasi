import type { CoursePlaylist, DailyLogEntry } from '../types/study';
import {
  TURKISH_MONTH_SHORT,
  addDaysIso,
  computeStudyStreak,
  formatTurkishDate,
  getEffectiveVideoSeconds,
  getTodayIso,
  parseIsoDate,
} from './scheduler';

export type DailyLogMap = Record<string, DailyLogEntry>;

interface StudyDayPoint {
  date: string;
  shortLabel: string;
  tooltipDate: string;
  minutes: number;
  completedVideos: number;
  isToday: boolean;
}

interface StudySummaryData {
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

export interface StudyBreakdownItem {
  id: string;
  label: string;
  subtitle?: string;
  courseId?: string;
  minutes: number;
  percent: number;
  courseCount?: number;
  colorIndex: number;
}

export interface StudyBreakdownData {
  rangeDays: 7 | 30;
  totalMinutes: number;
  byCategory: StudyBreakdownItem[];
  byCourse: StudyBreakdownItem[];
  dominantCategoryNotice: string | null;
  dominantCourseNotice: string | null;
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
 * Largest-remainder percentage distribution so non-empty slices sum cleanly to 100%.
 */
function distributePercentages(values: number[]): number[] {
  const total = values.reduce((acc, v) => acc + v, 0);
  if (total <= 0) return values.map(() => 0);

  const exact = values.map((v) => (v / total) * 100);
  const floors = exact.map((e) => Math.floor(e));
  let remainder = 100 - floors.reduce((acc, f) => acc + f, 0);

  const order = exact
    .map((e, idx) => ({ idx, frac: e - floors[idx] }))
    .sort((a, b) => b.frac - a.frac || a.idx - b.idx);

  for (let i = 0; i < remainder && i < order.length; i += 1) {
    floors[order[i].idx] += 1;
  }

  return floors;
}

function cleanByCourseMap(raw?: Record<string, number>): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const cleaned: Record<string, number> = {};
  for (const [courseId, mins] of Object.entries(raw)) {
    if (!courseId || !Number.isFinite(mins)) continue;
    const rounded = Math.max(0, Math.round(mins));
    if (rounded > 0) {
      cleaned[courseId] = rounded;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function areByCourseMapsEqual(
  a?: Record<string, number>,
  b?: Record<string, number>
): boolean {
  const keysA = a ? Object.keys(a) : [];
  const keysB = b ? Object.keys(b) : [];
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (a?.[k] !== b?.[k]) return false;
  }
  return true;
}

const GENERAL_BUCKET_ID = '__general__';

/**
 * Builds course- and category-level study time breakdown for the selected window
 * (`Son 7 Gün` or `Son 30 Gün`).
 *
 * Uses `dailyLog[date].byCourse` whenever recorded for a day, and seamlessly falls back
 * to completed videos' effective minutes (plus optional `courseTodayMinutes` for today)
 * on historical dates that predate per-course logging.
 */
export function buildStudyBreakdown(
  courses: CoursePlaylist[],
  dailyLog: DailyLogMap,
  rangeDays: 7 | 30,
  todayIso: string = getTodayIso(),
  courseTodayMinutes?: Record<string, number>
): StudyBreakdownData {
  const activeCourses = courses.filter((c) => !c.deletedAt);
  const courseMap = new Map<string, CoursePlaylist>();
  for (const c of activeCourses) {
    courseMap.set(c.id, c);
  }

  const windowDates: string[] = [];
  const windowDateSet = new Set<string>();
  for (let offset = -(rangeDays - 1); offset <= 0; offset += 1) {
    const iso = addDaysIso(todayIso, offset);
    windowDates.push(iso);
    windowDateSet.add(iso);
  }

  // Pre-compute fallback per-date, per-course minutes from active courses' completed videos
  const fallbackByDate = new Map<string, Map<string, number>>();
  for (const course of activeCourses) {
    const speed = course.plan?.playbackSpeed || 1;
    const fallbackDate = ISO_DATE_RE.test(course.createdAt) ? course.createdAt : todayIso;
    for (const video of course.videos) {
      if (!video.completed) continue;
      const completedDate =
        video.completedAt && ISO_DATE_RE.test(video.completedAt)
          ? video.completedAt
          : fallbackDate;
      if (!windowDateSet.has(completedDate)) continue;
      const effSeconds = getEffectiveVideoSeconds(video.durationSeconds, {
        playbackSpeed: speed,
        bufferMinutesPerVideo: 0,
      });
      const mins = Math.max(1, Math.round(effSeconds / 60));
      let dayMap = fallbackByDate.get(completedDate);
      if (!dayMap) {
        dayMap = new Map<string, number>();
        fallbackByDate.set(completedDate, dayMap);
      }
      dayMap.set(course.id, (dayMap.get(course.id) ?? 0) + mins);
    }
  }

  const courseTotals = new Map<string, number>();
  let unattributedTotal = 0;

  const addCourseMinutes = (courseId: string, mins: number) => {
    if (mins <= 0) return;
    if (courseMap.has(courseId)) {
      courseTotals.set(courseId, (courseTotals.get(courseId) ?? 0) + mins);
    } else {
      unattributedTotal += mins;
    }
  };

  for (const date of windowDates) {
    const logEntry = dailyLog[date];
    const loggedTotal =
      logEntry && Number.isFinite(logEntry.minutes) ? Math.max(0, Math.round(logEntry.minutes)) : 0;
    const recordedByCourse = cleanByCourseMap(logEntry?.byCourse);

    if (recordedByCourse) {
      let recordedSum = 0;
      for (const [cId, mins] of Object.entries(recordedByCourse)) {
        addCourseMinutes(cId, mins);
        recordedSum += mins;
      }
      if (loggedTotal > recordedSum) {
        unattributedTotal += loggedTotal - recordedSum;
      }
      continue;
    }

    // Legacy / no-byCourse day fallback: only attribute days that actually have logged study time
    // (or live courseTodayMinutes for today) so totalMinutes never diverges from StudySummaryChart.
    if (loggedTotal === 0 && !(date === todayIso && courseTodayMinutes)) {
      continue;
    }

    const dayFallback = new Map<string, number>(loggedTotal > 0 ? fallbackByDate.get(date) ?? [] : []);
    if (date === todayIso && courseTodayMinutes) {
      for (const [cId, mins] of Object.entries(courseTodayMinutes)) {
        if (!courseMap.has(cId) || !Number.isFinite(mins)) continue;
        const rounded = Math.max(0, Math.round(mins));
        if (rounded > 0) {
          dayFallback.set(cId, Math.max(dayFallback.get(cId) ?? 0, rounded));
        }
      }
    }

    const fallbackEntries = Array.from(dayFallback.entries()).filter(([, m]) => m > 0);
    const derivedSum = fallbackEntries.reduce((acc, [, m]) => acc + m, 0);

    if (loggedTotal > 0 && derivedSum > loggedTotal) {
      // Scale proportionally with largest-remainder rounding so breakdown total matches dailyLog exactly
      const exact = fallbackEntries.map(([, m]) => (m / derivedSum) * loggedTotal);
      const floors = exact.map((v) => Math.floor(v));
      let remainder = loggedTotal - floors.reduce((acc, f) => acc + f, 0);
      const order = exact
        .map((v, idx) => ({ idx, frac: v - floors[idx] }))
        .sort((a, b) => b.frac - a.frac || a.idx - b.idx);
      for (let i = 0; i < remainder && i < order.length; i += 1) {
        floors[order[i].idx] += 1;
      }
      fallbackEntries.forEach(([cId], idx) => {
        if (floors[idx] > 0) addCourseMinutes(cId, floors[idx]);
      });
    } else {
      for (const [cId, mins] of fallbackEntries) {
        addCourseMinutes(cId, mins);
      }
      if (loggedTotal > derivedSum) {
        unattributedTotal += loggedTotal - derivedSum;
      }
    }
  }

  // Build course rows
  const rawCourseEntries: Array<{
    id: string;
    label: string;
    subtitle: string;
    courseId?: string;
    minutes: number;
  }> = [];

  for (const [cId, mins] of courseTotals.entries()) {
    const course = courseMap.get(cId);
    if (!course || mins <= 0) continue;
    rawCourseEntries.push({
      id: course.id,
      label: course.title,
      subtitle: course.category.trim() || 'Genel',
      courseId: course.id,
      minutes: mins,
    });
  }

  if (unattributedTotal > 0) {
    rawCourseEntries.push({
      id: GENERAL_BUCKET_ID,
      label: 'Genel Çalışma',
      subtitle: 'Diğer',
      minutes: unattributedTotal,
    });
  }

  rawCourseEntries.sort(
    (a, b) => b.minutes - a.minutes || a.label.localeCompare(b.label, 'tr')
  );

  const totalMinutes = rawCourseEntries.reduce((acc, item) => acc + item.minutes, 0);
  const coursePercents = distributePercentages(rawCourseEntries.map((r) => r.minutes));
  const byCourse: StudyBreakdownItem[] = rawCourseEntries.map((entry, idx) => ({
    id: entry.id,
    label: entry.label,
    subtitle: entry.subtitle,
    courseId: entry.courseId,
    minutes: entry.minutes,
    percent: coursePercents[idx] ?? 0,
    colorIndex: idx,
  }));

  // Build category rows
  const categoryAgg = new Map<string, { minutes: number; courseCount: number }>();
  for (const [cId, mins] of courseTotals.entries()) {
    const course = courseMap.get(cId);
    if (!course || mins <= 0) continue;
    const cat = course.category.trim() || 'Genel';
    const prev = categoryAgg.get(cat) ?? { minutes: 0, courseCount: 0 };
    categoryAgg.set(cat, {
      minutes: prev.minutes + mins,
      courseCount: prev.courseCount + 1,
    });
  }
  if (unattributedTotal > 0) {
    const prev = categoryAgg.get('Diğer') ?? { minutes: 0, courseCount: 0 };
    categoryAgg.set('Diğer', {
      minutes: prev.minutes + unattributedTotal,
      courseCount: prev.courseCount,
    });
  }

  const rawCategoryEntries = Array.from(categoryAgg.entries())
    .map(([label, stats]) => ({
      id: `cat:${label}`,
      label,
      minutes: stats.minutes,
      courseCount: stats.courseCount,
    }))
    .sort((a, b) => b.minutes - a.minutes || a.label.localeCompare(b.label, 'tr'));

  const categoryPercents = distributePercentages(rawCategoryEntries.map((r) => r.minutes));
  const byCategory: StudyBreakdownItem[] = rawCategoryEntries.map((entry, idx) => ({
    id: entry.id,
    label: entry.label,
    subtitle:
      entry.courseCount > 0 ? `${entry.courseCount} ders` : 'Genel oturumlar',
    minutes: entry.minutes,
    percent: categoryPercents[idx] ?? 0,
    courseCount: entry.courseCount,
    colorIndex: idx,
  }));

  const dominantCategoryNotice =
    byCategory.length >= 2 && byCategory[0].percent >= 65
      ? `${byCategory[0].label} bu dönemde toplam sürenin %${byCategory[0].percent}'ini oluşturuyor.`
      : null;

  const dominantCourseNotice =
    byCourse.length >= 2 && byCourse[0].percent >= 65
      ? `${byCourse[0].label} bu dönemde toplam sürenin %${byCourse[0].percent}'ini oluşturuyor.`
      : null;

  return {
    rangeDays,
    totalMinutes,
    byCategory,
    byCourse,
    dominantCategoryNotice,
    dominantCourseNotice,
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
      const nextByCourse = { ...(prev.byCourse ?? {}) };
      nextByCourse[course.id] = (nextByCourse[course.id] ?? 0) + minutes;
      buckets[date] = {
        minutes: prev.minutes + minutes,
        completedVideos: prev.completedVideos + 1,
        byCourse: nextByCourse,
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
    const prevByCourse = cleanByCourseMap(rawPrev?.byCourse);

    const actual = rebuilt[date];
    const actualComp = actual?.completedVideos ?? 0;
    const actualMin = actual?.minutes ?? 0;
    const actualByCourse = cleanByCourseMap(actual?.byCourse);

    let nextMin = prevMin;
    let nextComp = prevComp;
    let nextByCourse: Record<string, number> | undefined = prevByCourse;

    if (prevComp === 0 && actualComp === 0) {
      // Pure Pomodoro / partial watch day — preserve valid minutes and course attribution
      nextMin = prevMin;
      nextComp = 0;
      nextByCourse = prevByCourse;
    } else if (prevComp !== actualComp) {
      nextComp = actualComp;
      if (actualComp === 0) {
        nextMin = 0;
        nextByCourse = undefined;
      } else if (prevComp > actualComp) {
        nextMin = actualMin;
        nextByCourse = actualByCourse;
      } else {
        nextMin = Math.max(prevMin, actualMin);
        const merged: Record<string, number> = { ...(prevByCourse ?? {}) };
        if (actualByCourse) {
          for (const [cId, mins] of Object.entries(actualByCourse)) {
            merged[cId] = Math.max(merged[cId] ?? 0, mins);
          }
        }
        nextByCourse = cleanByCourseMap(merged);
      }
    } else if (actualComp > 0 && prevMin < actualMin) {
      nextMin = actualMin;
      nextByCourse = actualByCourse ?? prevByCourse;
    } else if (actualComp > 0 && !prevByCourse && actualByCourse) {
      nextByCourse = actualByCourse;
    }

    if (nextMin > 0 || nextComp > 0) {
      nextLog[date] = nextByCourse
        ? { minutes: nextMin, completedVideos: nextComp, byCourse: nextByCourse }
        : { minutes: nextMin, completedVideos: nextComp };
    }
  }

  const prevKeys = Object.keys(dailyLog);
  const nextKeys = Object.keys(nextLog);
  let changed = prevKeys.length !== nextKeys.length;
  if (!changed) {
    for (const k of nextKeys) {
      const p = dailyLog[k];
      const n = nextLog[k];
      if (
        !p ||
        p.minutes !== n.minutes ||
        p.completedVideos !== n.completedVideos ||
        !areByCourseMapsEqual(cleanByCourseMap(p.byCourse), cleanByCourseMap(n.byCourse))
      ) {
        changed = true;
        break;
      }
    }
  }

  return { dailyLog: changed ? nextLog : dailyLog, changed };
}
