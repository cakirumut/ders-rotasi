import type { CourseMetrics, CoursePlaylist, ScheduledVideoSegment, VideoItem } from '../types/study';
import type { RecentWatchedEntry } from './recentWatched';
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
  TURKISH_MONTH_SHORT,
  type GenerateScheduleOptions,
} from './scheduler';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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

export function formatStripDateRange(startIso: string, endIso: string): string {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  const sDay = start.getDate();
  const eDay = end.getDate();
  const sMonth = start.getMonth();
  const eMonth = end.getMonth();
  const sYear = start.getFullYear();
  const eYear = end.getFullYear();

  if (sYear !== eYear) {
    return `${sDay} ${TURKISH_MONTH_SHORT[sMonth]} ${sYear} – ${eDay} ${TURKISH_MONTH_SHORT[eMonth]} ${eYear}`;
  }
  if (sMonth === eMonth) {
    return `${sDay} – ${eDay} ${TURKISH_MONTH_FULL[sMonth]}`;
  }
  return `${sDay} ${TURKISH_MONTH_SHORT[sMonth]} – ${eDay} ${TURKISH_MONTH_SHORT[eMonth]}`;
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

export interface TodayDashboardOptions extends GenerateScheduleOptions {
  stripStartIso?: string;
  selectedDateIso?: string;
  recentWatched?: RecentWatchedEntry[];
}

interface TodayDashboardData {
  todayIso: string;
  formattedDate: string;
  streakDays: number;
  stripStartIso: string;
  stripEndIso: string;
  stripRangeLabel: string;
  weekDays: WeekStripDay[];
  selectedDay: WeekStripDay;
  activeCoursesCount: number;
  plannableCoursesCount: number;
  resumeTarget: TodayResumeTarget | null;
  resumeTargets: TodayResumeTarget[];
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

export function getScheduledItemStartSeconds(
  item: Pick<
    TodayScheduledVideoItem,
    'video' | 'completed' | 'startSeconds' | 'endSeconds' | 'totalParts'
  >
): number | undefined {
  const isSplit = Boolean(item.totalParts && item.totalParts > 1);
  const itemDone = item.completed ?? item.video.completed;
  const watched = Math.max(0, item.video.watchedSeconds || 0);

  if (isSplit) {
    const segStart = item.startSeconds ?? 0;
    const segEnd = item.endSeconds ?? item.video.durationSeconds;
    if (itemDone) return segStart;
    if (watched > segStart && watched < segEnd) {
      return watched;
    }
    return segStart;
  }

  if (itemDone) return undefined;
  if (watched > 0 && watched < item.video.durationSeconds) {
    return watched;
  }
  if (item.startSeconds && item.startSeconds > 0) {
    return item.startSeconds;
  }
  return undefined;
}

export function getScheduledItemWatchedPercent(
  item: Pick<
    TodayScheduledVideoItem,
    'video' | 'completed' | 'startSeconds' | 'endSeconds' | 'totalParts'
  >
): number {
  const isSplit = Boolean(item.totalParts && item.totalParts > 1);
  const itemDone = item.completed ?? item.video.completed;
  if (itemDone) return 100;

  const watched = Math.max(0, Math.min(item.video.durationSeconds, item.video.watchedSeconds || 0));
  if (
    isSplit &&
    typeof item.startSeconds === 'number' &&
    typeof item.endSeconds === 'number' &&
    item.endSeconds > item.startSeconds
  ) {
    const segWatched = Math.max(0, Math.min(item.endSeconds, watched) - item.startSeconds);
    if (segWatched <= 0) return 0;
    return Math.min(99, Math.max(1, Math.round((segWatched / (item.endSeconds - item.startSeconds)) * 100)));
  }

  if (watched <= 0 || item.video.durationSeconds <= 0) return 0;
  return Math.min(99, Math.max(1, Math.round((watched / item.video.durationSeconds) * 100)));
}

function buildScheduledVideoItem(
  course: CoursePlaylist,
  seg: ScheduledVideoSegment
): TodayScheduledVideoItem {
  const isSplit = seg.totalParts > 1;
  const isSegCompleted = isScheduledSegmentCompleted(seg);
  const speed = Math.max(0.5, Math.min(3, course.plan.playbackSpeed || 1));
  const bufferSec = Math.max(0, course.plan.bufferMinutesPerVideo || 0) * 60;
  const clampedWatched = Math.min(
    seg.video.durationSeconds,
    Math.max(0, seg.video.watchedSeconds || 0)
  );
  const effectiveSeconds = isSplit
    ? seg.effectiveSeconds
    : getEffectiveVideoSeconds(seg.video.durationSeconds, course.plan);
  const segRemRaw = isSegCompleted
    ? 0
    : Math.max(0, seg.endSeconds - Math.max(seg.startSeconds, clampedWatched));
  const includeSegBuffer = seg.startSeconds === 0 && clampedWatched === 0;
  const segRemEff = isSegCompleted
    ? 0
    : isSplit
      ? segRemRaw > 0
        ? Math.min(
            effectiveSeconds,
            Math.max(1, Math.round(segRemRaw / speed) + (includeSegBuffer ? bufferSec : 0))
          )
        : 0
      : Math.min(effectiveSeconds, getEffectiveRemainingForVideo(course, seg.video));

  return {
    course,
    video: seg.video,
    effectiveSeconds,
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
}

export function buildTodayDashboardData(
  courses: CoursePlaylist[],
  activeCourseId: string | null,
  todayIso: string = getTodayIso(),
  options?: TodayDashboardOptions
): TodayDashboardData {
  const activeCourses = courses.filter((c) => !c.deletedAt);
  const plannableCourses = activeCourses.filter((c) => (c.plan.goalMode ?? 'minutes') !== 'free');
  const rawFreeCourses = activeCourses.filter((c) => c.plan.goalMode === 'free');

  // Build 7-day strip starting at stripStartIso (defaults to todayIso so today is first)
  const stripStartIso =
    options?.stripStartIso && ISO_DATE_RE.test(options.stripStartIso)
      ? options.stripStartIso
      : todayIso;
  const selectedDateIso =
    options?.selectedDateIso && ISO_DATE_RE.test(options.selectedDateIso)
      ? options.selectedDateIso
      : todayIso;

  const weekDateIsos: string[] = [];
  const trackedItemsByDate = new Map<string, TodayScheduledVideoItem[]>();
  for (let i = 0; i < 7; i += 1) {
    const iso = addDaysIso(stripStartIso, i);
    weekDateIsos.push(iso);
    trackedItemsByDate.set(iso, []);
  }
  if (!trackedItemsByDate.has(selectedDateIso)) {
    trackedItemsByDate.set(selectedDateIso, []);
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
      const trackedBucket = trackedItemsByDate.get(day.date);

      if (day.isToday || trackedBucket || day.isPast) {
        for (const seg of day.segments) {
          const scheduledItem = buildScheduledVideoItem(course, seg);

          if (day.isToday) {
            todayItems.push(scheduledItem);
          }
          if (trackedBucket) {
            trackedBucket.push(scheduledItem);
          }
          if (day.isPast && !scheduledItem.completed) {
            overdueItems.push({
              ...scheduledItem,
              scheduledDate: day.date,
              completed: false,
            });
          }
        }
      }

      if (day.date > todayIso && day.segments.some((seg) => !isScheduledSegmentCompleted(seg))) {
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

  // Compute resume targets: up to 3 most recently watched partially completed videos
  // (most recently watched first). Falls back to 1 next unfinished video only when no
  // partially watched videos exist anywhere.
  const activeCourse = activeCourses.find((c) => c.id === activeCourseId) ?? null;
  const courseById = new Map<string, CoursePlaylist>(activeCourses.map((c) => [c.id, c]));
  const todayScheduledByKey = new Map<string, TodayScheduledVideoItem>();
  for (const item of todayItems) {
    if (item.completed ?? item.video.completed) continue;
    const key = `${item.course.id}:${item.video.id}`;
    if (!todayScheduledByKey.has(key)) {
      todayScheduledByKey.set(key, item);
    }
  }

  const MAX_RESUME_TARGETS = 3;
  const resumeTargets: TodayResumeTarget[] = [];
  const seenResumeKeys = new Set<string>();

  const pushPartialTarget = (course: CoursePlaylist | undefined, video: VideoItem | undefined) => {
    if (resumeTargets.length >= MAX_RESUME_TARGETS) return;
    if (!course || !video || video.completed) return;
    const watched = video.watchedSeconds || 0;
    if (watched <= 0 || watched >= video.durationSeconds) return;
    const key = `${course.id}:${video.id}`;
    if (seenResumeKeys.has(key)) return;
    seenResumeKeys.add(key);
    resumeTargets.push(buildResumeTarget(course, video, todayScheduledByKey.get(key)));
  };

  // 1. Explicit recency history (most recently watched first)
  if (options?.recentWatched && options.recentWatched.length > 0) {
    const orderedRecent = [...options.recentWatched].sort((a, b) => b.watchedAt - a.watchedAt);
    for (const entry of orderedRecent) {
      if (resumeTargets.length >= MAX_RESUME_TARGETS) break;
      const course = courseById.get(entry.courseId);
      if (!course) continue;
      const video = course.videos.find((v) => v.id === entry.videoId);
      pushPartialTarget(course, video);
    }
  }

  // 2. Active course's lastWatchedVideoId (if partially watched)
  if (resumeTargets.length < MAX_RESUME_TARGETS && activeCourse?.lastWatchedVideoId) {
    const v = activeCourse.videos.find((item) => item.id === activeCourse.lastWatchedVideoId);
    pushPartialTarget(activeCourse, v);
  }

  // 3. Other active courses' lastWatchedVideoId (if partially watched)
  if (resumeTargets.length < MAX_RESUME_TARGETS) {
    for (const course of activeCourses) {
      if (resumeTargets.length >= MAX_RESUME_TARGETS) break;
      if (!course.lastWatchedVideoId) continue;
      const v = course.videos.find((item) => item.id === course.lastWatchedVideoId);
      pushPartialTarget(course, v);
    }
  }

  // 4. Remaining partially watched videos (active course first, then others)
  if (resumeTargets.length < MAX_RESUME_TARGETS && activeCourse) {
    for (const v of activeCourse.videos) {
      if (resumeTargets.length >= MAX_RESUME_TARGETS) break;
      pushPartialTarget(activeCourse, v);
    }
  }
  if (resumeTargets.length < MAX_RESUME_TARGETS) {
    for (const course of activeCourses) {
      if (resumeTargets.length >= MAX_RESUME_TARGETS) break;
      for (const v of course.videos) {
        if (resumeTargets.length >= MAX_RESUME_TARGETS) break;
        pushPartialTarget(course, v);
      }
    }
  }

  // 5. Only when ZERO partially watched videos exist: fall back to 1 next video to start
  if (resumeTargets.length === 0) {
    let fallback: TodayResumeTarget | null = null;
    const firstTodayPending = todayItems.find((item) => !(item.completed ?? item.video.completed));
    if (firstTodayPending) {
      fallback = buildResumeTarget(
        firstTodayPending.course,
        firstTodayPending.video,
        firstTodayPending
      );
    }
    if (!fallback && activeCourse) {
      const v = findPreferredCourseVideo(activeCourse);
      if (v) fallback = buildResumeTarget(activeCourse, v);
    }
    if (!fallback) {
      for (const course of activeCourses) {
        const v = findPreferredCourseVideo(course);
        if (v) {
          fallback = buildResumeTarget(course, v);
          break;
        }
      }
    }
    if (fallback) {
      resumeTargets.push(fallback);
    }
  }

  const resumeTarget: TodayResumeTarget | null = resumeTargets[0] ?? null;

  // Compute study streak from dailyLog (same definition as StudySummaryChart)
  const activeDateSet = new Set<string>();
  const dailyLog = options?.dailyLog ?? {};
  for (const [date, entry] of Object.entries(dailyLog)) {
    if ((entry?.minutes || 0) > 0 || (entry?.completedVideos || 0) > 0) {
      activeDateSet.add(date);
    }
  }
  const streakDays = computeStudyStreak(activeDateSet, todayIso);

  const buildWeekStripDay = (dateIso: string): WeekStripDay => {
    const dt = parseIsoDate(dateIso);
    const items = dateIso === todayIso ? todayItems : (trackedItemsByDate.get(dateIso) ?? []);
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
  };

  // Build 7-day strip and guaranteed selectedDay (even if selectedDateIso is outside visible strip)
  const weekDays: WeekStripDay[] = weekDateIsos.map(buildWeekStripDay);
  const selectedDay =
    weekDays.find((d) => d.dateIso === selectedDateIso) ?? buildWeekStripDay(selectedDateIso);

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

  const stripEndIso = weekDateIsos[weekDateIsos.length - 1];

  return {
    todayIso,
    formattedDate: formatTurkishFullDate(todayIso),
    streakDays,
    stripStartIso,
    stripEndIso,
    stripRangeLabel: formatStripDateRange(stripStartIso, stripEndIso),
    weekDays,
    selectedDay,
    activeCoursesCount: activeCourses.length,
    plannableCoursesCount: plannableCourses.length,
    resumeTarget,
    resumeTargets,
    freeCourses,
    todayItems,
    todayStats,
    overdueItems,
    overdueRemainingEffectiveSeconds,
    nextPlannedDate,
    allPlannedFinished,
  };
}
