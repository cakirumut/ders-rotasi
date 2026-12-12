import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CoursePlaylist } from '../types/study';
import type { UsePomodoroTimerResult } from './usePomodoroTimer';
import {
  countRemainingPomodoros,
  planFocusBlocks,
  type PomodoroMode,
} from '../utils/pomodoro';
import type { CheckedSegmentOverride, ScheduleDailyLog } from '../utils/scheduler';
import {
  buildTodayDashboardData,
  getEffectiveRemainingForVideo,
} from '../utils/todaySummary';
import { useTodayIso } from './useTodayIso';
import type {
  CourseSummary,
  SelectedVideoSummary,
  VideoCandidate,
  VideoCandidateGroup,
} from '../components/pomodoro/types';

interface UsePomodoroCourseSelectionParams {
  open: boolean;
  timer: UsePomodoroTimerResult;
  courses: CoursePlaylist[];
  activeCourseId: string | null;
  dailyLog?: ScheduleDailyLog;
  checkedSegmentsToday?: CheckedSegmentOverride[];
  courseTodayMinutes?: Record<string, number>;
}

export function usePomodoroCourseSelection({
  open,
  timer,
  courses,
  activeCourseId,
  dailyLog,
  checkedSegmentsToday,
  courseTodayMinutes,
}: UsePomodoroCourseSelectionParams) {
  const [courseSearch, setCourseSearch] = useState('');
  const [videoSearch, setVideoSearch] = useState('');
  const [videoFilter, setVideoFilter] = useState<'all' | 'planned'>('all');

  const todayIso = useTodayIso();
  const todayData = useMemo(
    () =>
      buildTodayDashboardData(courses, activeCourseId, todayIso, {
        dailyLog,
        checkedSegmentsToday,
        courseTodayMinutes,
      }),
    [courses, activeCourseId, todayIso, dailyLog, checkedSegmentsToday, courseTodayMinutes]
  );

  const todayVideoIdsByCourse = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const item of todayData.todayItems) {
      if (item.video.completed) continue;
      let set = map.get(item.course.id);
      if (!set) {
        set = new Set<string>();
        map.set(item.course.id, set);
      }
      set.add(item.video.id);
    }
    return map;
  }, [todayData.todayItems]);

  const overdueVideoIdsByCourse = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const item of todayData.overdueItems) {
      if (item.video.completed) continue;
      let set = map.get(item.course.id);
      if (!set) {
        set = new Set<string>();
        map.set(item.course.id, set);
      }
      set.add(item.video.id);
    }
    return map;
  }, [todayData.overdueItems]);

  const activeCourses = useMemo(() => courses.filter((c) => !c.deletedAt), [courses]);

  const courseSummaries = useMemo<CourseSummary[]>(() => {
    const list = activeCourses.map((course) => {
      const todaySet = todayVideoIdsByCourse.get(course.id);
      const overdueSet = overdueVideoIdsByCourse.get(course.id);
      let incompleteCount = 0;
      let totalRemainingEffectiveSeconds = 0;
      let todayCount = 0;
      let overdueCount = 0;

      for (const video of course.videos) {
        if (video.completed) continue;
        const eff = getEffectiveRemainingForVideo(course, video);
        if (eff <= 0) continue;
        incompleteCount += 1;
        totalRemainingEffectiveSeconds += eff;
        if (todaySet?.has(video.id)) todayCount += 1;
        if (overdueSet?.has(video.id)) overdueCount += 1;
      }

      const lastWatchedValid = course.lastWatchedVideoId
        ? course.videos.find(
            (v) =>
              v.id === course.lastWatchedVideoId &&
              !v.completed &&
              getEffectiveRemainingForVideo(course, v) > 0
          )
        : undefined;
      const inProgress = course.videos.find(
        (v) =>
          !v.completed &&
          (v.watchedSeconds || 0) > 0 &&
          getEffectiveRemainingForVideo(course, v) > 0
      );
      const firstIncomplete = course.videos.find(
        (v) => !v.completed && getEffectiveRemainingForVideo(course, v) > 0
      );
      const preferredVideoId =
        lastWatchedValid?.id ?? inProgress?.id ?? firstIncomplete?.id ?? null;

      return {
        course,
        incompleteCount,
        totalVideosCount: course.videos.length,
        totalRemainingEffectiveSeconds,
        remainingPomodoros: countRemainingPomodoros(
          totalRemainingEffectiveSeconds,
          timer.settings.focusMinutes
        ),
        todayCount,
        overdueCount,
        preferredVideoId,
      };
    });

    return list.sort((a, b) => {
      if ((a.incompleteCount > 0) !== (b.incompleteCount > 0)) {
        return a.incompleteCount > 0 ? -1 : 1;
      }
      const aRunning = timer.mode === 'video' && timer.target?.courseId === a.course.id;
      const bRunning = timer.mode === 'video' && timer.target?.courseId === b.course.id;
      if (aRunning !== bRunning) return aRunning ? -1 : 1;
      const aActive = a.course.id === activeCourseId;
      const bActive = b.course.id === activeCourseId;
      if (aActive !== bActive) return aActive ? -1 : 1;
      const aUrgent = a.todayCount + a.overdueCount;
      const bUrgent = b.todayCount + b.overdueCount;
      if ((aUrgent > 0) !== (bUrgent > 0)) return aUrgent > 0 ? -1 : 1;
      return 0;
    });
  }, [
    activeCourses,
    todayVideoIdsByCourse,
    overdueVideoIdsByCourse,
    timer.settings.focusMinutes,
    timer.mode,
    timer.target?.courseId,
    activeCourseId,
  ]);

  const coursesWithRemaining = useMemo(
    () => courseSummaries.filter((item) => item.incompleteCount > 0),
    [courseSummaries]
  );

  const [modeTab, setModeTab] = useState<PomodoroMode>(() =>
    timer.phase !== 'idle'
      ? timer.mode
      : coursesWithRemaining.length > 0
        ? 'video'
        : 'free'
  );

  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(() => {
    if (timer.phase !== 'idle' && timer.mode === 'video' && timer.target) {
      return timer.target.courseId;
    }
    return null;
  });

  const [selectedVideoKey, setSelectedVideoKey] = useState<string>(() => {
    if (timer.target) {
      return `${timer.target.courseId}:${timer.target.videoId}`;
    }
    return '';
  });

  // Sync mode tab, course step & selected video only when modal transitions open
  const prevOpenRef = useRef(false);
  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;

    setCourseSearch('');
    setVideoSearch('');
    setVideoFilter('all');

    if (timer.phase !== 'idle') {
      setModeTab(timer.mode);
      if (timer.mode === 'video' && timer.target) {
        setSelectedCourseId(timer.target.courseId);
        setSelectedVideoKey(`${timer.target.courseId}:${timer.target.videoId}`);
      } else {
        setSelectedCourseId(null);
      }
    } else if (coursesWithRemaining.length === 0) {
      setModeTab('free');
      setSelectedCourseId(null);
      setSelectedVideoKey('');
    } else {
      setSelectedCourseId(null);
      setSelectedVideoKey('');
    }
  }, [open, timer.phase, timer.mode, timer.target, coursesWithRemaining.length]);

  const selectedCourseSummary = useMemo(
    () =>
      selectedCourseId
        ? courseSummaries.find((item) => item.course.id === selectedCourseId) ?? null
        : null,
    [courseSummaries, selectedCourseId]
  );

  const selectedCourseVideos = useMemo<VideoCandidate[]>(() => {
    if (!selectedCourseSummary) return [];
    const { course, preferredVideoId } = selectedCourseSummary;
    const todaySet = todayVideoIdsByCourse.get(course.id);
    const overdueSet = overdueVideoIdsByCourse.get(course.id);
    const items: VideoCandidate[] = [];

    for (let i = 0; i < course.videos.length; i++) {
      const video = course.videos[i];
      if (video.completed) continue;
      const eff = getEffectiveRemainingForVideo(course, video);
      if (eff <= 0) continue;

      let group: VideoCandidateGroup = 'course';
      let groupLabel = 'Ders videosu';
      if (overdueSet?.has(video.id)) {
        group = 'overdue';
        groupLabel = 'Geciken';
      } else if (todaySet?.has(video.id)) {
        group = 'today';
        groupLabel = 'Bugün';
      } else if (video.id === preferredVideoId || (video.watchedSeconds || 0) > 0) {
        group = 'resume';
        groupLabel = 'Devam et';
      }

      items.push({
        key: `${course.id}:${video.id}`,
        orderNumber: i + 1,
        course,
        video,
        effectiveRemainingSeconds: eff,
        group,
        groupLabel,
      });
    }

    return items;
  }, [selectedCourseSummary, todayVideoIdsByCourse, overdueVideoIdsByCourse]);

  // Ensure selectedVideoKey stays aligned with selectedCourseVideos
  useEffect(() => {
    if (!selectedCourseSummary) return;
    if (selectedCourseVideos.length === 0) {
      setSelectedVideoKey('');
      return;
    }
    if (!selectedCourseVideos.some((v) => v.key === selectedVideoKey)) {
      const preferredKey = selectedCourseSummary.preferredVideoId
        ? `${selectedCourseSummary.course.id}:${selectedCourseSummary.preferredVideoId}`
        : '';
      const matchPreferred = selectedCourseVideos.find((v) => v.key === preferredKey);
      setSelectedVideoKey((matchPreferred ?? selectedCourseVideos[0]).key);
    }
  }, [selectedCourseSummary, selectedCourseVideos, selectedVideoKey]);

  const handleSelectCourse = useCallback(
    (summary: CourseSummary) => {
      setSelectedCourseId(summary.course.id);
      setVideoSearch('');
      setVideoFilter('all');
      if (
        timer.mode === 'video' &&
        timer.target?.courseId === summary.course.id &&
        summary.course.videos.some((v) => v.id === timer.target?.videoId && !v.completed)
      ) {
        setSelectedVideoKey(`${summary.course.id}:${timer.target.videoId}`);
      } else if (summary.preferredVideoId) {
        setSelectedVideoKey(`${summary.course.id}:${summary.preferredVideoId}`);
      } else {
        setSelectedVideoKey('');
      }
    },
    [timer.mode, timer.target]
  );

  const handleSelectResumeTarget = useCallback(() => {
    if (!todayData.resumeTarget) return;
    const targetSummary = coursesWithRemaining.find(
      (c) => c.course.id === todayData.resumeTarget?.course.id
    );
    if (targetSummary) {
      setSelectedCourseId(targetSummary.course.id);
      setVideoSearch('');
      setVideoFilter('all');
      setSelectedVideoKey(
        `${todayData.resumeTarget.course.id}:${todayData.resumeTarget.video.id}`
      );
    }
  }, [todayData.resumeTarget, coursesWithRemaining]);

  const selectedCandidate = useMemo<VideoCandidate | null>(() => {
    if (selectedCourseVideos.length > 0) {
      return (
        selectedCourseVideos.find((c) => c.key === selectedVideoKey) ??
        selectedCourseVideos[0]
      );
    }
    if (timer.mode === 'video' && timer.target) {
      const course = activeCourses.find((c) => c.id === timer.target?.courseId);
      const videoIdx =
        course?.videos.findIndex((v) => v.id === timer.target?.videoId && !v.completed) ?? -1;
      const video = videoIdx >= 0 && course ? course.videos[videoIdx] : undefined;
      if (course && video) {
        const eff = getEffectiveRemainingForVideo(course, video);
        if (eff > 0) {
          return {
            key: `${course.id}:${video.id}`,
            orderNumber: videoIdx + 1,
            course,
            video,
            effectiveRemainingSeconds: eff,
            group: 'resume',
            groupLabel: 'Aktif sayaç',
          };
        }
      }
    }
    return null;
  }, [selectedCourseVideos, selectedVideoKey, timer.mode, timer.target, activeCourses]);

  const filteredCourses = useMemo(() => {
    const query = courseSearch.trim().toLocaleLowerCase('tr-TR');
    if (!query) return coursesWithRemaining;
    return coursesWithRemaining.filter(
      (item) =>
        item.course.title.toLocaleLowerCase('tr-TR').includes(query) ||
        item.course.category.toLocaleLowerCase('tr-TR').includes(query)
    );
  }, [coursesWithRemaining, courseSearch]);

  const filteredCourseVideos = useMemo(() => {
    const query = videoSearch.trim().toLocaleLowerCase('tr-TR');
    return selectedCourseVideos.filter((item) => {
      if (videoFilter === 'planned' && item.group !== 'today' && item.group !== 'overdue') {
        return false;
      }
      if (query && !item.video.title.toLocaleLowerCase('tr-TR').includes(query)) {
        return false;
      }
      return true;
    });
  }, [selectedCourseVideos, videoSearch, videoFilter]);

  const activeTimerTargetInfo = useMemo(() => {
    if (timer.mode !== 'video' || !timer.target) return null;
    const course = courses.find((c) => !c.deletedAt && c.id === timer.target?.courseId);
    const video = course?.videos.find((v) => v.id === timer.target?.videoId);
    if (!course || !video) return null;
    return { course, video };
  }, [timer.mode, timer.target, courses]);

  const selectedVideoSummary = useMemo<SelectedVideoSummary | null>(() => {
    if (!selectedCandidate) return null;
    const { course, video, effectiveRemainingSeconds } = selectedCandidate;
    const clampedWatched = Math.min(video.durationSeconds, Math.max(0, video.watchedSeconds || 0));
    const rawLeft = Math.max(0, video.durationSeconds - clampedWatched);
    const speed = Math.max(0.5, Math.min(3, course.plan.playbackSpeed || 1));
    const watchMins = rawLeft > 0 ? Math.max(1, Math.round(rawLeft / speed / 60)) : 0;
    const bufferMins = Math.max(0, course.plan.bufferMinutesPerVideo || 0);
    const pomodoroCount = countRemainingPomodoros(
      effectiveRemainingSeconds,
      timer.settings.focusMinutes
    );
    const blocks = planFocusBlocks(effectiveRemainingSeconds, timer.settings.focusMinutes);
    return {
      speed,
      watchMins,
      bufferMins,
      pomodoroCount,
      blocks,
    };
  }, [selectedCandidate, timer.settings.focusMinutes]);

  return {
    todayData,
    coursesWithRemaining,
    modeTab,
    setModeTab,
    selectedCourseId,
    setSelectedCourseId,
    selectedVideoKey,
    setSelectedVideoKey,
    courseSearch,
    setCourseSearch,
    videoSearch,
    setVideoSearch,
    videoFilter,
    setVideoFilter,
    selectedCourseSummary,
    selectedCourseVideos,
    selectedCandidate,
    filteredCourses,
    filteredCourseVideos,
    activeTimerTargetInfo,
    selectedVideoSummary,
    handleSelectCourse,
    handleSelectResumeTarget,
  };
}
