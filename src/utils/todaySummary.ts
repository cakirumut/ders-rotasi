import type { CourseMetrics, CoursePlaylist, VideoItem } from '../types/study';
import {
  computeCourseMetrics,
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

export function formatTurkishFullDate(iso: string): string {
  const dt = parseIsoDate(iso);
  const day = dt.getDate();
  const month = TURKISH_MONTH_FULL[dt.getMonth()];
  const year = dt.getFullYear();
  const weekday = TURKISH_DAY_FULL[dt.getDay()];
  return `${day} ${month} ${year}, ${weekday}`;
}

interface TodayScheduledVideoItem {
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

interface TodayResumeTarget {
  course: CoursePlaylist;
  video: VideoItem;
  effectiveDurationSeconds: number;
  effectiveRemainingSeconds: number;
  watchedPercent: number;
}

interface TodayPlanStats {
  totalVideos: number;
  completedVideos: number;
  remainingVideos: number;
  totalEffectiveSeconds: number;
  remainingEffectiveSeconds: number;
  completionPercent: number;
}

interface TodayDashboardData {
  todayIso: string;
  formattedDate: string;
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

function buildResumeTarget(course: CoursePlaylist, video: VideoItem): TodayResumeTarget {
  const effectiveDurationSeconds = Math.max(1, getEffectiveVideoSeconds(video.durationSeconds, course.plan));
  const effectiveRemainingSeconds = getEffectiveRemainingForVideo(course, video);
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
  };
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
      if (day.isToday) {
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

          todayItems.push({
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
          });
        }
      } else if (day.isPast) {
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

  // Compute resume target priority
  const activeCourse = activeCourses.find((c) => c.id === activeCourseId) ?? null;
  let resumeTarget: TodayResumeTarget | null = null;

  // 1. Active course's explicit lastWatchedVideoId or in-progress video
  if (activeCourse) {
    const activeLast = activeCourse.lastWatchedVideoId
      ? activeCourse.videos.find((v) => v.id === activeCourse.lastWatchedVideoId && !v.completed)
      : undefined;
    const activeInProgress = activeCourse.videos.find((v) => !v.completed && (v.watchedSeconds || 0) > 0);
    const candidate = activeLast ?? activeInProgress;
    if (candidate) {
      resumeTarget = buildResumeTarget(activeCourse, candidate);
    }
  }

  // 2. Any course's explicit incomplete lastWatchedVideoId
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

  // 3. Any course's in-progress video
  if (!resumeTarget) {
    for (const course of activeCourses) {
      const v = course.videos.find((item) => !item.completed && (item.watchedSeconds || 0) > 0);
      if (v) {
        resumeTarget = buildResumeTarget(course, v);
        break;
      }
    }
  }

  // 4. First incomplete segment scheduled for today
  if (!resumeTarget) {
    const firstTodayPending = todayItems.find((item) => !(item.completed ?? item.video.completed));
    if (firstTodayPending) {
      resumeTarget = buildResumeTarget(firstTodayPending.course, firstTodayPending.video);
    }
  }

  // 5. Active course's or any course's first incomplete video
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

  // Today plan stats
  const totalVideos = todayItems.length;
  let completedVideos = 0;
  let totalEffectiveSeconds = 0;
  let remainingEffectiveSeconds = 0;
  let completedEffectiveSeconds = 0;

  for (const item of todayItems) {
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
    activeCoursesCount: activeCourses.length,
    plannableCoursesCount: plannableCourses.length,
    resumeTarget,
    freeCourses,
    todayItems,
    todayStats: {
      totalVideos,
      completedVideos,
      remainingVideos,
      totalEffectiveSeconds,
      remainingEffectiveSeconds,
      completionPercent,
    },
    overdueItems,
    overdueRemainingEffectiveSeconds,
    nextPlannedDate,
    allPlannedFinished,
  };
}
