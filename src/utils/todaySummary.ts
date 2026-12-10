import type { CourseMetrics, CoursePlaylist, VideoItem } from '../types/study';
import {
  addDaysIso,
  computeCourseMetrics,
  computeStudyStreak,
  generateStudySchedule,
  getEffectiveVideoSeconds,
  getTodayIso,
  isScheduledSegmentCompleted,
  parseIsoDate,
  scopeScheduleOptionsForCourse,
  type GenerateScheduleOptions,
} from './scheduler';

const TURKISH_MONTH_FULL = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
] as const;

const TURKISH_DAY_FULL = [
  'Pazar',
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
] as const;

const TURKISH_DAY_SHORT = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'] as const;

export function formatTurkishFullDate(iso: string): string {
  const dt = parseIsoDate(iso);
  const day = dt.getDate();
  const month = TURKISH_MONTH_FULL[dt.getMonth()];
  const year = dt.getFullYear();
  const weekday = TURKISH_DAY_FULL[dt.getDay()];
  return `${day} ${month} ${year}, ${weekday}`;
}

export function formatTurkishDayHeading(iso: string): string {
  const dt = parseIsoDate(iso);
  const day = dt.getDate();
  const month = TURKISH_MONTH_FULL[dt.getMonth()];
  const weekday = TURKISH_DAY_FULL[dt.getDay()];
  return `${day} ${month} ${weekday}`;
}

export interface TodayScheduledVideoItem {
  course: CoursePlaylist;
  video: VideoItem;
  effectiveSeconds: number;
  remainingEffectiveSeconds: number;
  completed?: boolean;
  startSeconds?: number;
  endSeconds?: number;
  partIndex?: number;
  totalParts?: number;
}

interface TodayOverdueVideoItem extends TodayScheduledVideoItem {
  scheduledDate: string;
}

interface TodayFreeCourseItem {
  course: CoursePlaylist;
  metrics: CourseMetrics;
  nextVideo?: VideoItem;
}

export interface TodayResumeTarget {
  course: CoursePlaylist;
  video: VideoItem;
  effectiveDurationSeconds: number;
  effectiveRemainingSeconds: number;
  watchedPercent: number;
  startSeconds?: number;
  endSeconds?: number;
  partIndex?: number;
  totalParts?: number;
}

export interface TodayPlanStats {
  totalVideos: number;
  completedVideos: number;
  remainingVideos: number;
  totalEffectiveSeconds: number;
  remainingEffectiveSeconds: number;
  completionPercent: number;
}

export type WeekDayStatus = 'completed' | 'partial' | 'today' | 'planned' | 'overdue' | 'empty';

export interface WeekStripDay {
  dateIso: string;
  dayShort: string;
  dayNumber: number;
  headingLabel: string;
  isToday: boolean;
  isPast: boolean;
  isFuture: boolean;
  status: WeekDayStatus;
  items: TodayScheduledVideoItem[];
  stats: TodayPlanStats;
  loggedMinutes: number;
  loggedCompletedVideos: number;
}

interface TodayDashboardData {
  todayIso: string;
  formattedDate: string;
  streakDays: number;
  weekDays: WeekStripDay[];
  activeCoursesCount: number;
  plannableCoursesCount: number;
  resumeTarget: TodayResumeTarget | null;
  freeCourses: TodayFreeCourseItem[];
  todayItems: TodayScheduledVideoItem[];
  todayStats: TodayPlanStats;
  overdueItems: TodayOverdueVideoItem[];
  overdueRemainingEffectiveSeconds: number;
  nextPlannedDate: string | null;
  allPlannedFinished: boolean;
}

export function getEffectiveRemainingForVideo(course: CoursePlaylist, video: VideoItem): number {
  if (video.completed) return 0;
  const clampedWatched = Math.min(video.durationSeconds, Math.max(0, video.watchedSeconds || 0));
  const rawLeft = Math.max(0, video.durationSeconds - clampedWatched);
  if (rawLeft === 0) return 0;
  return Math.max(1, getEffectiveVideoSeconds(rawLeft, course.plan));
}

function findPreferredCourseVideo(course: CoursePlaylist): VideoItem | undefined {
  if (course.lastWatchedVideoId) {
    const last = course.videos.find((v) => v.id === course.lastWatchedVideoId && !v.completed);
    if (last) return last;
  }
  const inProgress = course.videos.find((v) => !v.completed && (v.watchedSeconds || 0) > 0);
  if (inProgress) return inProgress;
  return course.videos.find((v) => !v.completed);
}

function buildResumeTarget(
  course: CoursePlaylist,
  video: VideoItem,
  scheduledItem?: TodayScheduledVideoItem
): TodayResumeTarget {
  const isSplit = Boolean(scheduledItem?.totalParts && scheduledItem.totalParts > 1);
  const effectiveDurationSeconds = isSplit && scheduledItem
    ? Math.max(1, scheduledItem.effectiveSeconds)
    : Math.max(1, getEffectiveVideoSeconds(video.durationSeconds, course.plan));
  const effectiveRemainingSeconds = isSplit && scheduledItem
    ? scheduledItem.remainingEffectiveSeconds
    : getEffectiveRemainingForVideo(course, video);
  const clampedWatched = Math.min(video.durationSeconds, Math.max(0, video.watchedSeconds || 0));
  const watchedPercent =
    video.durationSeconds > 0
      ? Math.min(100, Math.round((clampedWatched / video.durationSeconds) * 100))
      : 0;

  return {
    course,
    video,
    effectiveDurationSeconds,
    effectiveRemainingSeconds,
    watchedPercent,
    ...(isSplit && scheduledItem
      ? {
          startSeconds: scheduledItem.startSeconds,
          endSeconds: scheduledItem.endSeconds,
          partIndex: scheduledItem.partIndex,
          totalParts: scheduledItem.totalParts,
        }
      : {}),
  };
}

function computePlanStats(items: TodayScheduledVideoItem[]): TodayPlanStats {
  const totalVideos = items.length;
  let completedVideos = 0;
  let totalEffectiveSeconds = 0;
  let remainingEffectiveSeconds = 0;
  let completedEffectiveSeconds = 0;

  for (const item of items) {
    totalEffectiveSeconds += item.effectiveSeconds;
    remainingEffectiveSeconds += item.remainingEffectiveSeconds;
    if (item.completed ?? item.video.completed) {
      completedVideos += 1;
      completedEffectiveSeconds += item.effectiveSeconds;
    } else {
      completedEffectiveSeconds += Math.max(0, item.effectiveSeconds - item.remainingEffectiveSeconds);
    }
  }

  const remainingVideos = totalVideos - completedVideos;
  const completionPercent =
    totalVideos === 0
      ? 0
      : remainingVideos === 0
        ? 100
        : totalEffectiveSeconds > 0
          ? Math.min(99, Math.round((completedEffectiveSeconds / totalEffectiveSeconds) * 100))
          : 0;

  return {
    totalVideos,
    completedVideos,
    remainingVideos,
    totalEffectiveSeconds,
    remainingEffectiveSeconds,
    completionPercent,
  };
}

function resolveWeekDayStatus(
  items: TodayScheduledVideoItem[],
  stats: TodayPlanStats,
  isToday: boolean,
  isPast: boolean,
  loggedMinutes: number,
  loggedCompletedVideos: number
): WeekDayStatus {
  const hasPartialProgress = items.some(
    (item) =>
      !(item.completed ?? item.video.completed) &&
      item.remainingEffectiveSeconds < item.effectiveSeconds
  );
  const hasLoggedActivity = loggedMinutes > 0 || loggedCompletedVideos > 0;

  if (stats.totalVideos > 0) {
    if (stats.completedVideos === stats.totalVideos) {
      return 'completed';
    }
    if (isPast) {
      return 'overdue';
    }
    if (stats.completedVideos > 0 || hasPartialProgress) {
      return 'partial';
    }
    if (isToday) {
      return 'today';
    }
    return 'planned';
  }

  // No scheduled items for this day
  if (isToday) {
    if (loggedCompletedVideos > 0) return 'completed';
    if (loggedMinutes > 0) return 'partial';
    return 'today';
  }
  if (isPast && hasLoggedActivity) {
    return loggedCompletedVideos > 0 ? 'completed' : 'partial';
  }
  return 'empty';
}

export function buildTodayDashboardData(
  courses: CoursePlaylist[],
  activeCourseId: string | null,
  todayIso: string = getTodayIso(),
  options?: GenerateScheduleOptions
): TodayDashboardData {
  const activeCourses = courses.filter((c) => !c.deletedAt);
  const plannableCourses = activeCourses.filter((c) => (c.plan.goalMode ?? 'minutes') !== 'free');
  const rawFreeCourses = activeCourses.filter((c) => c.plan.goalMode === 'free');

  // Build Monday–Sunday ISO dates for the current week containing todayIso
  const todayDate = parseIsoDate(todayIso);
  const todayJsDay = todayDate.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const mondayOffset = todayJsDay === 0 ? -6 : 1 - todayJsDay;
  const weekStartIso = addDaysIso(todayIso, mondayOffset);
  const weekDateIsos: string[] = [];
  const weekItemsByDate = new Map<string, TodayScheduledVideoItem[]>();
  for (let i = 0; i < 7; i += 1) {
    const iso = addDaysIso(weekStartIso, i);
    weekDateIsos.push(iso);
    weekItemsByDate.set(iso, []);
  }

  const todayItems: TodayScheduledVideoItem[] = [];
  const overdueItems: TodayOverdueVideoItem[] = [];
  let nextPlannedDate: string | null = null;
  let totalPlannedVideosAcrossCourses = 0;
  let remainingPlannedVideosAcrossCourses = 0;

  for (const course of plannableCourses) {
    totalPlannedVideosAcrossCourses += course.videos.length;
    remainingPlannedVideosAcrossCourses += course.videos.filter((v) => !v.completed).length;

    const scopedOptions = scopeScheduleOptionsForCourse(
      plannableCourses,
      course.id,
      todayIso,
      options
    );
    const schedule = generateStudySchedule(course, todayIso, scopedOptions);
    for (const day of schedule) {
      const weekBucket = weekItemsByDate.get(day.date);

      if (day.isToday || weekBucket) {
        for (const seg of day.segments) {
          const isSplit = seg.totalParts > 1;
          const isSegCompleted = isScheduledSegmentCompleted(seg);
          const clampedWatched = Math.min(
            seg.video.durationSeconds,
            Math.max(0, seg.video.watchedSeconds || 0)
          );
          const segRemRaw = isSegCompleted
            ? 0
            : Math.max(0, seg.endSeconds - Math.max(seg.startSeconds, clampedWatched));
          const segRemEff = isSegCompleted
            ? 0
            : isSplit
              ? segRemRaw > 0
                ? Math.max(1, getEffectiveVideoSeconds(segRemRaw, course.plan))
                : 0
              : getEffectiveRemainingForVideo(course, seg.video);

          const scheduledItem: TodayScheduledVideoItem = {
            course,
            video: seg.video,
            effectiveSeconds: isSplit
              ? seg.effectiveSeconds
              : getEffectiveVideoSeconds(seg.video.durationSeconds, course.plan),
            remainingEffectiveSeconds: segRemEff,
            completed: isSegCompleted,
            ...(isSplit || seg.startSeconds > 0 ? { startSeconds: seg.startSeconds } : {}),
            ...(isSplit
              ? {
                  endSeconds: seg.endSeconds,
                  partIndex: seg.partIndex,
                  totalParts: seg.totalParts,
                }
              : {}),
          };

          if (day.isToday) {
            todayItems.push(scheduledItem);
          }
          if (weekBucket) {
            weekBucket.push(scheduledItem);
          }
        }
      }

      if (day.isPast) {
        for (const seg of day.segments) {
          if (isScheduledSegmentCompleted(seg)) continue;
          const isSplit = seg.totalParts > 1;
          const clampedWatched = Math.min(
            seg.video.durationSeconds,
            Math.max(0, seg.video.watchedSeconds || 0)
          );
          const segRemRaw = Math.max(
            0,
            seg.endSeconds - Math.max(seg.startSeconds, clampedWatched)
          );
          overdueItems.push({
            course,
            video: seg.video,
            scheduledDate: day.date,
            effectiveSeconds: isSplit
              ? seg.effectiveSeconds
              : getEffectiveVideoSeconds(seg.video.durationSeconds, course.plan),
            remainingEffectiveSeconds: isSplit
              ? segRemRaw > 0
                ? Math.max(1, getEffectiveVideoSeconds(segRemRaw, course.plan))
                : 0
              : getEffectiveRemainingForVideo(course, seg.video),
            completed: false,
            ...(isSplit || seg.startSeconds > 0 ? { startSeconds: seg.startSeconds } : {}),
            ...(isSplit
              ? {
                  endSeconds: seg.endSeconds,
                  partIndex: seg.partIndex,
                  totalParts: seg.totalParts,
                }
              : {}),
          });
        }
      } else if (day.date > todayIso && day.segments.some((seg) => !isScheduledSegmentCompleted(seg))) {
        if (!nextPlannedDate || day.date < nextPlannedDate) {
          nextPlannedDate = day.date;
        }
      }
    }
  }

  const freeCourses: TodayFreeCourseItem[] = rawFreeCourses.map((course) => {
    const metrics = computeCourseMetrics(course, [], todayIso);
    const nextVideo = findPreferredCourseVideo(course);
    return {
      course,
      metrics,
      nextVideo,
    };
  });

  // Compute resume target priority:
  // 1. First incomplete video/segment scheduled in today's plan
  const activeCourse = activeCourses.find((c) => c.id === activeCourseId) ?? null;
  let resumeTarget: TodayResumeTarget | null = null;

  const firstTodayPending = todayItems.find((item) => !(item.completed ?? item.video.completed));
  if (firstTodayPending) {
    resumeTarget = buildResumeTarget(
      firstTodayPending.course,
      firstTodayPending.video,
      firstTodayPending
    );
  }

  // 2. Fallback: active course's explicit lastWatchedVideoId or in-progress video
  if (!resumeTarget && activeCourse) {
    const activeLast = activeCourse.lastWatchedVideoId
      ? activeCourse.videos.find((v) => v.id === activeCourse.lastWatchedVideoId && !v.completed)
      : undefined;
    const activeInProgress = activeCourse.videos.find((v) => !v.completed && (v.watchedSeconds || 0) > 0);
    const candidate = activeLast ?? activeInProgress;
    if (candidate) {
      resumeTarget = buildResumeTarget(activeCourse, candidate);
    }
  }

  // 3. Fallback: any course's explicit incomplete lastWatchedVideoId
  if (!resumeTarget) {
    for (const course of activeCourses) {
      if (!course.lastWatchedVideoId) continue;
      const v = course.videos.find((item) => item.id === course.lastWatchedVideoId && !item.completed);
      if (v) {
        resumeTarget = buildResumeTarget(course, v);
        break;
      }
    }
  }

  // 4. Fallback: any course's in-progress video
  if (!resumeTarget) {
    for (const course of activeCourses) {
      const v = course.videos.find((item) => !item.completed && (item.watchedSeconds || 0) > 0);
      if (v) {
        resumeTarget = buildResumeTarget(course, v);
        break;
      }
    }
  }

  // 5. Fallback: active course's or any course's first incomplete video
  if (!resumeTarget && activeCourse) {
    const v = findPreferredCourseVideo(activeCourse);
    if (v) {
      resumeTarget = buildResumeTarget(activeCourse, v);
    }
  }
  if (!resumeTarget) {
    for (const course of activeCourses) {
      const v = findPreferredCourseVideo(course);
      if (v) {
        resumeTarget = buildResumeTarget(course, v);
        break;
      }
    }
  }

  // Compute study streak from dailyLog (same definition as StudySummaryChart)
  const activeDateSet = new Set<string>();
  const dailyLog = options?.dailyLog ?? {};
  for (const [date, entry] of Object.entries(dailyLog)) {
    if ((entry?.minutes || 0) > 0 || (entry?.completedVideos || 0) > 0) {
      activeDateSet.add(date);
    }
  }
  const streakDays = computeStudyStreak(activeDateSet, todayIso);

  // Build 7-day week strip
  const weekDays: WeekStripDay[] = weekDateIsos.map((dateIso) => {
    const dt = parseIsoDate(dateIso);
    const items = weekItemsByDate.get(dateIso) ?? [];
    const stats = computePlanStats(items);
    const isToday = dateIso === todayIso;
    const isPast = dateIso < todayIso;
    const isFuture = dateIso > todayIso;
    const logEntry = dailyLog[dateIso];
    const loggedMinutes =
      logEntry && Number.isFinite(logEntry.minutes) ? Math.max(0, Math.round(logEntry.minutes)) : 0;
    const loggedCompletedVideos =
      logEntry && Number.isFinite(logEntry.completedVideos)
        ? Math.max(0, Math.round(logEntry.completedVideos))
        : 0;

    return {
      dateIso,
      dayShort: TURKISH_DAY_SHORT[dt.getDay()],
      dayNumber: dt.getDate(),
      headingLabel: formatTurkishDayHeading(dateIso),
      isToday,
      isPast,
      isFuture,
      status: resolveWeekDayStatus(
        items,
        stats,
        isToday,
        isPast,
        loggedMinutes,
        loggedCompletedVideos
      ),
      items,
      stats,
      loggedMinutes,
      loggedCompletedVideos,
    };
  });

  const todayStats = computePlanStats(todayItems);

  overdueItems.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));

  const overdueRemainingEffectiveSeconds = overdueItems.reduce(
    (sum, item) => sum + item.remainingEffectiveSeconds,
    0
  );

  const allPlannedFinished =
    plannableCourses.length > 0 &&
    totalPlannedVideosAcrossCourses > 0 &&
    remainingPlannedVideosAcrossCourses === 0;

  return {
    todayIso,
    formattedDate: formatTurkishFullDate(todayIso),
    streakDays,
    weekDays,
    activeCoursesCount: activeCourses.length,
    plannableCoursesCount: plannableCourses.length,
    resumeTarget,
    freeCourses,
    todayItems,
    todayStats,
    overdueItems,
    overdueRemainingEffectiveSeconds,
    nextPlannedDate,
    allPlannedFinished,
  };
}
