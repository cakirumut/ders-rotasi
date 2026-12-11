import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Coffee,
  ExternalLink,
  Info,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  SkipForward,
  SlidersHorizontal,
  Timer,
  Video,
  X,
} from 'lucide-react';
import type { CoursePlaylist, VideoItem } from '../types/study';
import {
  usePomodoroClock,
  type UsePomodoroTimerResult,
} from '../hooks/usePomodoroTimer';
import {
  POMODORO_SETTING_LIMITS,
  countRemainingPomodoros,
  formatClock,
  planFocusBlocks,
  type PomodoroMode,
} from '../utils/pomodoro';
import { formatDurationTurkish } from '../utils/playlistParser';
import type { CheckedSegmentOverride, ScheduleDailyLog } from '../utils/scheduler';
import {
  buildTodayDashboardData,
  getEffectiveRemainingForVideo,
} from '../utils/todaySummary';
import { useTodayIso } from '../hooks/useTodayIso';
import { ConfirmActionModal } from './ConfirmActionModal';

interface PomodoroToolProps {
  open: boolean;
  onClose: () => void;
  timer: UsePomodoroTimerResult;
  courses: CoursePlaylist[];
  activeCourseId: string | null;
  dailyLog?: ScheduleDailyLog;
  checkedSegmentsToday?: CheckedSegmentOverride[];
  courseTodayMinutes?: Record<string, number>;
  onOpenVideoInStudio?: (courseId: string, videoId: string) => void;
}

type VideoCandidateGroup = 'resume' | 'today' | 'overdue' | 'course';

interface VideoCandidate {
  key: string;
  orderNumber: number;
  course: CoursePlaylist;
  video: VideoItem;
  effectiveRemainingSeconds: number;
  group: VideoCandidateGroup;
  groupLabel: string;
}

interface CourseSummary {
  course: CoursePlaylist;
  incompleteCount: number;
  totalVideosCount: number;
  totalRemainingEffectiveSeconds: number;
  remainingPomodoros: number;
  todayCount: number;
  overdueCount: number;
  preferredVideoId: string | null;
}

const GROUP_BADGE_STYLES: Record<VideoCandidateGroup, string> = {
  resume: 'bg-primary/15 text-primary dark:text-accent border-primary/25',
  today: 'bg-surface-tint text-ink-body border-line-strong',
  overdue: 'bg-warning-soft text-warning-ink border-warning-line',
  course: 'bg-surface-hover text-ink-muted border-line',
};

const TIMER_RING_RADIUS = 88;
const TIMER_RING_CIRCUMFERENCE = 2 * Math.PI * TIMER_RING_RADIUS;

export const PomodoroTool = memo(function PomodoroTool({
  open,
  onClose,
  timer,
  courses,
  activeCourseId,
  dailyLog,
  checkedSegmentsToday,
  courseTodayMinutes,
  onOpenVideoInStudio,
}: PomodoroToolProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [settingsExpanded, setSettingsExpanded] = useState(false);
  const [announcement, setAnnouncement] = useState('');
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

  const activeCourses = useMemo(
    () => courses.filter((c) => !c.deletedAt),
    [courses]
  );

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

  const handleSelectCourse = (summary: CourseSummary) => {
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
  };

  // Focus management on open/close
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const rafId = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
    };
  }, [open]);

  // Escape closes panel (unless reset confirm modal is open)
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmResetOpen) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, confirmResetOpen, onClose]);

  // Screen reader announcement strictly on phase/status transitions (never per-second)
  const prevStateSigRef = useRef<string>('');
  useEffect(() => {
    const sig = `${timer.phase}|${timer.running}|${timer.phaseEnded}|${timer.endedReason}|${timer.blockIndex}`;
    if (!prevStateSigRef.current) {
      prevStateSigRef.current = sig;
      return;
    }
    if (prevStateSigRef.current === sig) return;
    prevStateSigRef.current = sig;

    if (timer.phaseEnded) {
      if (timer.endedReason === 'stale') {
        setAnnouncement('Süre dolmuştu');
      } else if (timer.phase === 'focus') {
        setAnnouncement('Odak bitti');
      } else {
        setAnnouncement('Mola bitti');
      }
      return;
    }

    if (timer.phase === 'idle') {
      setAnnouncement('Sayaç hazır');
      return;
    }

    const phaseText =
      timer.phase === 'focus'
        ? 'Odak'
        : timer.breakKind === 'long'
          ? 'Uzun mola'
          : 'Kısa mola';
    setAnnouncement(timer.running ? `${phaseText} başladı` : `${phaseText} duraklatıldı`);
  }, [
    timer.phase,
    timer.running,
    timer.phaseEnded,
    timer.endedReason,
    timer.blockIndex,
    timer.breakKind,
  ]);

  const selectedCandidate = useMemo(() => {
    if (selectedCourseVideos.length > 0) {
      return (
        selectedCourseVideos.find((c) => c.key === selectedVideoKey) ??
        selectedCourseVideos[0]
      );
    }
    if (timer.mode === 'video' && timer.target) {
      const course = activeCourses.find((c) => c.id === timer.target?.courseId);
      const videoIdx = course?.videos.findIndex(
        (v) => v.id === timer.target?.videoId && !v.completed
      ) ?? -1;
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
            group: 'resume' as VideoCandidateGroup,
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

  const selectedVideoSummary = useMemo(() => {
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

  if (!open) return null;

  const todayRemainingPomodoros = countRemainingPomodoros(
    todayData.todayStats.remainingEffectiveSeconds,
    timer.settings.focusMinutes
  );
  const overdueRemainingPomodoros = countRemainingPomodoros(
    todayData.overdueRemainingEffectiveSeconds,
    timer.settings.focusMinutes
  );

  const phaseLabel =
    timer.phase === 'idle'
      ? 'Hazır'
      : timer.phase === 'focus'
        ? 'Odak'
        : timer.breakKind === 'long'
          ? 'Uzun mola'
          : 'Kısa mola';

  const blockStatusLabel =
    timer.phase === 'idle'
      ? modeTab === 'video' && selectedVideoSummary && selectedVideoSummary.blocks.length > 0
        ? `Plan: ${selectedVideoSummary.blocks.length} blok (${selectedVideoSummary.blocks.join(' + ')} dk)`
        : `Serbest odak · ${timer.settings.focusMinutes} dk`
      : timer.mode === 'video'
        ? `Blok ${timer.blockIndex + 1}/${timer.blockMinutes.length} · ${timer.blockMinutes[timer.blockIndex] ?? timer.settings.focusMinutes} dk`
        : `Serbest odak · ${timer.blockMinutes[0] ?? timer.settings.focusMinutes} dk`;

  const cycleTotal = timer.settings.longBreakEvery;
  const cycleFilled =
    timer.completedBlocks === 0
      ? 0
      : timer.completedBlocks % cycleTotal === 0
        ? cycleTotal
        : timer.completedBlocks % cycleTotal;

  const { displayMs, progressRatio } = usePomodoroClock({
    phase: timer.phase,
    running: timer.running,
    endsAt: timer.endsAt,
    remainingMs: timer.remainingMs,
    focusMinutes: timer.settings.focusMinutes,
    totalPhaseMs: timer.totalPhaseMs,
  });

  const dashOffset =
    TIMER_RING_CIRCUMFERENCE * (1 - Math.max(0, Math.min(1, progressRatio)));

  const ringStrokeClass =
    timer.phase === 'break'
      ? 'stroke-success'
      : timer.phaseEnded && timer.endedReason === 'stale'
        ? 'stroke-warning'
        : 'stroke-primary';

  const handlePrimaryStart = () => {
    if (modeTab === 'video' && selectedCandidate) {
      timer.startVideo(
        {
          courseId: selectedCandidate.course.id,
          videoId: selectedCandidate.video.id,
        },
        selectedCandidate.effectiveRemainingSeconds
      );
      return;
    }
    timer.startFree();
  };

  const stepSetting = (
    key: keyof typeof POMODORO_SETTING_LIMITS,
    delta: number
  ) => {
    const currentVal = timer.settings[key];
    timer.updateSettings({ [key]: currentVal + delta });
  };

  const isRunningOtherModeOrVideo =
    timer.phase !== 'idle' &&
    selectedCandidate !== null &&
    (timer.mode !== 'video' ||
      timer.target?.courseId !== selectedCandidate.course.id ||
      timer.target?.videoId !== selectedCandidate.video.id);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pomodoro-tool-title"
      data-testid="pomodoro-tool-panel"
      className="fixed inset-0 z-50 flex flex-col bg-page text-ink overflow-hidden"
    >
      {/* Screen-reader live region updated strictly on phase/status transitions */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Top Panel Header */}
      <header className="shrink-0 bg-surface border-b border-line px-4 sm:px-6 lg:px-8 py-3">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-tint text-primary dark:text-accent">
              <Timer className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="pomodoro-tool-title"
                className="font-display text-lg sm:text-xl font-bold text-ink truncate"
              >
                Odak Sayacı
              </h2>
              <p className="text-xs text-ink-muted truncate">
                Video sürelerine uyarlı akıllı pomodoro sayacı
              </p>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Odak sayacını kapat"
            className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-semibold text-ink-body hover:bg-surface-hover hover:text-ink transition-colors shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Kapat</span>
          </button>
        </div>
      </header>

      {/* Main Scrollable Workspace */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
        <div className="max-w-5xl mx-auto space-y-5">
          {/* Daily Summary Strip (Always visible in both Video & Free mode) */}
          <section
            aria-label="Günlük pomodoro özeti"
            className="rounded-2xl border border-line bg-surface p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <p className="text-sm sm:text-base font-semibold text-ink tabular-nums">
                Bugün ≈ {todayRemainingPomodoros} pomodoro kaldı
              </p>
              {todayData.overdueRemainingEffectiveSeconds > 0 && (
                <p className="text-xs font-medium text-warning-ink tabular-nums">
                  +{overdueRemainingPomodoros} pomodoro gecikmiş
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div
                className="flex items-center gap-2"
                aria-label={`Uzun mola döngüsü: ${cycleFilled} / ${cycleTotal} blok`}
              >
                {Array.from({ length: cycleTotal }).map((_, idx) => {
                  const filled = idx < cycleFilled;
                  return (
                    <span
                      key={idx}
                      aria-hidden="true"
                      className={`h-3.5 w-3.5 rounded-full border transition-colors motion-reduce:transition-none ${
                        filled
                          ? 'bg-primary border-primary dark:bg-accent dark:border-accent'
                          : 'bg-surface-hover border-line-strong'
                      }`}
                    />
                  );
                })}
              </div>
              <span className="text-xs font-medium text-ink-muted tabular-nums">
                {timer.completedBlocks} odak tamamlandı
              </span>
            </div>
          </section>

          {/* Mode Switcher */}
          <div
            role="group"
            aria-label="Odak sayacı modu"
            className="grid grid-cols-2 gap-2 rounded-2xl border border-line bg-surface p-1.5"
          >
            <button
              type="button"
              aria-pressed={modeTab === 'video'}
              onClick={() => setModeTab('video')}
              className={`min-h-[40px] inline-flex items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors motion-reduce:transition-none ${
                modeTab === 'video'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-ink-body hover:bg-surface-hover hover:text-ink'
              }`}
            >
              <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Video modu</span>
            </button>

            <button
              type="button"
              aria-pressed={modeTab === 'free'}
              onClick={() => setModeTab('free')}
              className={`min-h-[40px] inline-flex items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors motion-reduce:transition-none ${
                modeTab === 'free'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-ink-body hover:bg-surface-hover hover:text-ink'
              }`}
            >
              <Coffee className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Serbest odak</span>
            </button>
          </div>

          {/* Main Grid: Timer Card + Mode / Video Picker */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left / Top: Large Timer & Controls */}
            <section
              aria-label="Sayaç görünümü"
              className="lg:col-span-6 rounded-2xl border border-line bg-surface p-5 sm:p-6 space-y-6"
            >
              {/* Active Phase Header */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    timer.phase === 'break'
                      ? 'bg-success-soft text-success-ink border-success-line'
                      : timer.phase === 'focus'
                        ? 'bg-surface-tint text-primary dark:text-accent border-line-strong'
                        : 'bg-surface-hover text-ink-body border-line'
                  }`}
                >
                  {phaseLabel}
                </span>

                <span className="font-mono text-xs font-medium text-ink-muted tabular-nums">
                  {blockStatusLabel}
                </span>
              </div>

              {/* Active Target Info if running in Video Mode */}
              {timer.phase !== 'idle' && timer.mode === 'video' && activeTimerTargetInfo && (
                <div className="rounded-xl border border-line bg-surface-hover/60 px-3.5 py-2.5 space-y-0.5">
                  <p className="text-xs font-medium text-ink-muted truncate">
                    {activeTimerTargetInfo.course.title}
                  </p>
                  <p className="text-sm font-semibold text-ink truncate">
                    {activeTimerTargetInfo.video.title}
                  </p>
                </div>
              )}

              {/* Circular Clock Display */}
              <div className="flex flex-col items-center justify-center py-2">
                <div className="relative h-56 w-56 sm:h-60 sm:w-60">
                  <svg
                    viewBox="0 0 200 200"
                    className="h-full w-full -rotate-90"
                    aria-hidden="true"
                  >
                    <circle
                      cx="100"
                      cy="100"
                      r={TIMER_RING_RADIUS}
                      fill="none"
                      strokeWidth="10"
                      className="stroke-line"
                    />
                    <circle
                      cx="100"
                      cy="100"
                      r={TIMER_RING_RADIUS}
                      fill="none"
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={TIMER_RING_CIRCUMFERENCE}
                      strokeDashoffset={dashOffset}
                      className={`${ringStrokeClass} transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none`}
                    />
                  </svg>

                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                    <span
                      data-testid="pomodoro-clock-display"
                      className="font-mono text-5xl sm:text-6xl font-bold tracking-tight text-ink tabular-nums leading-none"
                    >
                      {formatClock(displayMs)}
                    </span>
                    <span className="mt-2 text-xs font-medium text-ink-muted">
                      {timer.phaseEnded
                        ? timer.endedReason === 'stale'
                          ? 'Süre dolmuştu'
                          : timer.phase === 'focus'
                            ? 'Odak bitti'
                            : 'Mola bitti'
                        : timer.running
                          ? 'Çalışıyor'
                          : timer.phase === 'idle'
                            ? 'Başlamaya hazır'
                            : timer.pauseReason === 'video'
                              ? 'Video durduğu için duraklatıldı'
                              : 'Duraklatıldı'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Phase Ended Banner */}
              {timer.phaseEnded && (
                <div
                  role="status"
                  className={`rounded-xl border px-4 py-3 text-center space-y-1 ${
                    timer.endedReason === 'stale'
                      ? 'border-warning-line bg-warning-soft text-warning-ink'
                      : 'border-success-line bg-success-soft text-success-ink'
                  }`}
                >
                  <p className="text-sm font-bold flex items-center justify-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {timer.endedReason === 'stale'
                        ? 'Süre dolmuştu'
                        : timer.phase === 'focus'
                          ? 'Odak bitti'
                          : 'Mola bitti'}
                    </span>
                  </p>
                  <p className="text-xs">
                    {timer.endedReason === 'stale'
                      ? 'Süre 2 dakikadan önce dolduğu için dakika kaydedilmedi. Hazır olduğunda Sonraki ile devam et.'
                      : timer.phase === 'focus'
                        ? `${timer.breakKind === 'long' ? 'Uzun' : 'Kısa'} molaya geçmek için Sonraki düğmesine dokun.`
                        : 'Bir sonraki odak bloğu için Sonraki düğmesine dokun.'}
                  </p>
                </div>
              )}

              {/* Primary Timer Controls */}
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {timer.phase === 'idle' ? (
                  <button
                    type="button"
                    disabled={modeTab === 'video' && !selectedCandidate}
                    onClick={handlePrimaryStart}
                    className="h-11 flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors motion-reduce:transition-none"
                  >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {modeTab === 'video' && !selectedCandidate
                        ? 'Önce Ders ve Video Seç'
                        : 'Başlat'}
                    </span>
                  </button>
                ) : timer.phaseEnded ? (
                  <>
                    <button
                      type="button"
                      onClick={timer.startNextPhase}
                      className="h-11 flex-1 min-w-[150px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors motion-reduce:transition-none"
                    >
                      <Play className="h-4 w-4" aria-hidden="true" />
                      <span>Sonraki</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetOpen(true)}
                      className="min-h-[40px] min-w-[110px] inline-flex items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-ink-body hover:bg-surface-hover hover:text-ink transition-colors motion-reduce:transition-none"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span>Sıfırla</span>
                    </button>
                  </>
                ) : (
                  <>
                    {timer.running ? (
                      <button
                        type="button"
                        onClick={timer.pause}
                        className="h-11 flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors motion-reduce:transition-none"
                      >
                        <Pause className="h-4 w-4" aria-hidden="true" />
                        <span>Duraklat</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={timer.resume}
                        className="h-11 flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors motion-reduce:transition-none"
                      >
                        <Play className="h-4 w-4" aria-hidden="true" />
                        <span>Devam</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={timer.skip}
                      className="min-h-[40px] min-w-[100px] inline-flex items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-hover transition-colors motion-reduce:transition-none"
                    >
                      <SkipForward className="h-4 w-4" aria-hidden="true" />
                      <span>Atla</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmResetOpen(true)}
                      className="min-h-[40px] min-w-[100px] inline-flex items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-ink-body hover:bg-surface-hover hover:text-ink transition-colors motion-reduce:transition-none"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span>Sıfırla</span>
                    </button>
                  </>
                )}
              </div>

              {/* Mode-specific minute-logging note */}
              {modeTab === 'video' ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-tint/60 px-3.5 py-3 text-xs text-ink-body">
                  <Info className="h-4 w-4 shrink-0 text-primary mt-0.5" aria-hidden="true" />
                  <span>Video modunda süre, Çalışma Ortamı tarafından kaydedilir.</span>
                </div>
              ) : (
                <div className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-tint/60 px-3.5 py-3 text-xs text-ink-body">
                  <Info className="h-4 w-4 shrink-0 text-primary mt-0.5" aria-hidden="true" />
                  <span>
                    Serbest odak modunda tamamlanan bloklar günlük çalışma sürene otomatik eklenir.
                  </span>
                </div>
              )}
            </section>

            {/* Right / Bottom: Mode Workspace + Settings */}
            <div className="lg:col-span-6 space-y-5">
              {modeTab === 'video' ? (
                <section
                  aria-label="Ders ve video seçimi"
                  className="rounded-2xl border border-line bg-surface p-5 space-y-4"
                >
                  {coursesWithRemaining.length === 0 ? (
                    <div className="rounded-xl border border-line bg-surface-hover/50 p-5 text-center space-y-3">
                      <p className="text-sm font-medium text-ink">
                        Bekleyen video bulunamadı
                      </p>
                      <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                        Derslerinde tamamlanmamış video yok. Dilersen Serbest odak modunda sayaç başlatabilirsin.
                      </p>
                      <button
                        type="button"
                        onClick={() => setModeTab('free')}
                        className="min-h-[38px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
                      >
                        <Coffee className="h-4 w-4" aria-hidden="true" />
                        <span>Serbest Odak Moduna Geç</span>
                      </button>
                    </div>
                  ) : !selectedCourseSummary ? (
                    /* Step 1: Course Selection */
                    <div className="space-y-4" data-testid="pomodoro-course-picker">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="font-display text-base font-bold text-ink">
                            1. Ders Seç
                          </h3>
                          <p className="text-xs text-ink-muted">
                            Bir ders seçtiğinde o dersin video listesi açılır
                          </p>
                        </div>
                        <span className="text-xs font-medium text-ink-muted tabular-nums shrink-0">
                          {coursesWithRemaining.length} ders
                        </span>
                      </div>

                      {/* Quick Resume Shortcut */}
                      {todayData.resumeTarget && (
                        <button
                          type="button"
                          onClick={() => {
                            const targetSummary = coursesWithRemaining.find(
                              (c) => c.course.id === todayData.resumeTarget?.course.id
                            );
                            if (targetSummary) {
                              setSelectedCourseId(targetSummary.course.id);
                              setVideoSearch('');
                              setVideoFilter('all');
                              setSelectedVideoKey(
                                `${todayData.resumeTarget!.course.id}:${todayData.resumeTarget!.video.id}`
                              );
                            }
                          }}
                          className="min-h-[40px] w-full flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-surface-tint/70 px-4 py-2.5 text-left hover:bg-surface-tint transition-colors"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-semibold text-primary dark:text-accent">
                              Son kalınan videodan devam et
                            </p>
                            <p className="text-sm font-bold text-ink truncate">
                              {todayData.resumeTarget.course.title} · {todayData.resumeTarget.video.title}
                            </p>
                          </div>
                          <ChevronRight className="h-5 w-5 shrink-0 text-primary dark:text-accent" aria-hidden="true" />
                        </button>
                      )}

                      {coursesWithRemaining.length > 4 && (
                        <div className="relative">
                          <Search
                            className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                            aria-hidden="true"
                          />
                          <input
                            type="search"
                            value={courseSearch}
                            onChange={(e) => setCourseSearch(e.target.value)}
                            placeholder="Ders veya kategori ara..."
                            aria-label="Dersler içinde ara"
                            className="min-h-[40px] w-full rounded-xl border border-line-strong bg-surface-hover/50 dark:bg-surface-hover pl-10 pr-4 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
                          />
                        </div>
                      )}

                      {filteredCourses.length === 0 ? (
                        <p className="rounded-xl border border-line px-4 py-6 text-center text-xs text-ink-muted">
                          Aramanla eşleşen ders bulunamadı.
                        </p>
                      ) : (
                        <ul
                          aria-label="Ders listesi"
                          className="max-h-96 overflow-y-auto space-y-2.5 pr-0.5"
                        >
                          {filteredCourses.map((summary) => {
                            const isRunningCourse =
                              timer.phase !== 'idle' &&
                              timer.mode === 'video' &&
                              timer.target?.courseId === summary.course.id;
                            const isActiveAppCourse = summary.course.id === activeCourseId;

                            return (
                              <li key={summary.course.id}>
                                <button
                                  type="button"
                                  onClick={() => handleSelectCourse(summary)}
                                  className={`min-h-[40px] w-full flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                                    isRunningCourse
                                      ? 'border-primary bg-surface-tint text-ink'
                                      : 'border-line bg-surface hover:bg-surface-hover text-ink'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1 space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted">
                                        <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                        <span>{summary.course.category}</span>
                                      </span>
                                      {isRunningCourse && (
                                        <span className="inline-block rounded-md border border-primary/30 bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary dark:text-accent">
                                          Aktif sayaç
                                        </span>
                                      )}
                                      {!isRunningCourse && isActiveAppCourse && (
                                        <span className="inline-block rounded-md border border-line-strong bg-surface-tint px-2 py-0.5 text-xs font-semibold text-ink-body">
                                          Seçili ders
                                        </span>
                                      )}
                                      {summary.overdueCount > 0 && (
                                        <span className="inline-block rounded-md border border-warning-line bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-ink tabular-nums">
                                          {summary.overdueCount} gecikmiş
                                        </span>
                                      )}
                                      {summary.todayCount > 0 && (
                                        <span className="inline-block rounded-md border border-line-strong bg-surface-hover px-2 py-0.5 text-xs font-semibold text-ink-body tabular-nums">
                                          Bugün {summary.todayCount}
                                        </span>
                                      )}
                                    </div>

                                    <p className="text-sm font-bold text-ink truncate">
                                      {summary.course.title}
                                    </p>

                                    <p className="text-xs text-ink-muted tabular-nums">
                                      {summary.incompleteCount} video kaldı ·{' '}
                                      {formatDurationTurkish(summary.totalRemainingEffectiveSeconds)}
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-2.5 shrink-0">
                                    <span className="font-mono text-xs font-semibold text-primary dark:text-accent tabular-nums">
                                      ≈ {summary.remainingPomodoros} pom.
                                    </span>
                                    <ChevronRight className="h-5 w-5 text-ink-muted" aria-hidden="true" />
                                  </div>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  ) : (
                    /* Step 2: Selected Course's Video List */
                    <div className="space-y-4" data-testid="pomodoro-video-picker">
                      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-line">
                        <button
                          type="button"
                          onClick={() => setSelectedCourseId(null)}
                          className="min-h-[38px] inline-flex items-center gap-2 rounded-xl border border-line-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-hover transition-colors"
                        >
                          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Derslere Dön</span>
                        </button>

                        <div className="min-w-0 flex-1 text-right">
                          <h3 className="font-display text-sm sm:text-base font-bold text-ink truncate">
                            {selectedCourseSummary.course.title}
                          </h3>
                          <p className="text-xs text-ink-muted tabular-nums">
                            {selectedCourseVideos.length} video kaldı
                          </p>
                        </div>
                      </div>

                      {/* Selected Video Summary & Quick Actions */}
                      {selectedCandidate && selectedVideoSummary && (
                        <div className="rounded-xl border border-line-strong bg-surface-tint/65 p-4 space-y-3">
                          <div className="space-y-1">
                            <p className="text-xs font-medium text-ink-muted truncate">
                              Seçili video
                            </p>
                            <p className="text-sm font-bold text-ink leading-snug">
                              {selectedCandidate.video.title}
                            </p>
                          </div>

                          <div className="space-y-1 text-xs text-ink-body">
                            <p className="font-semibold text-ink tabular-nums">
                              Bu video ≈ {selectedVideoSummary.pomodoroCount} pomodoro:{' '}
                              {selectedVideoSummary.speed}x ile {selectedVideoSummary.watchMins} dk
                              {selectedVideoSummary.bufferMins > 0
                                ? ` + ${selectedVideoSummary.bufferMins} dk ek süre`
                                : ''}
                            </p>
                            <p className="font-mono text-xs text-ink-muted tabular-nums">
                              {selectedVideoSummary.blocks.join(' + ')} dk
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                timer.startVideo(
                                  {
                                    courseId: selectedCandidate.course.id,
                                    videoId: selectedCandidate.video.id,
                                  },
                                  selectedCandidate.effectiveRemainingSeconds
                                )
                              }
                              className="min-h-[38px] flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
                            >
                              <Play className="h-4 w-4" aria-hidden="true" />
                              <span>
                                {isRunningOtherModeOrVideo ? 'Bu Videoyla Başlat' : 'Başlat'}
                              </span>
                            </button>

                            {onOpenVideoInStudio && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenVideoInStudio(
                                    selectedCandidate.course.id,
                                    selectedCandidate.video.id
                                  )
                                }
                                className="min-h-[38px] inline-flex items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 py-2 text-xs font-semibold text-ink hover:bg-surface-hover transition-colors"
                              >
                                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                <span>Çalışma Ortamında Aç</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Filter / Search within Selected Course */}
                      {(selectedCourseSummary.todayCount + selectedCourseSummary.overdueCount > 0 ||
                        selectedCourseVideos.length > 6) && (
                        <div className="flex flex-col xl:flex-row gap-2.5">
                          {selectedCourseSummary.todayCount + selectedCourseSummary.overdueCount > 0 && (
                            <div
                              role="group"
                              aria-label="Video filtresi"
                              className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-surface-hover/50 p-1 shrink-0"
                            >
                              <button
                                type="button"
                                aria-pressed={videoFilter === 'all'}
                                onClick={() => setVideoFilter('all')}
                                className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                  videoFilter === 'all'
                                    ? 'bg-surface text-ink shadow-xs'
                                    : 'text-ink-muted hover:text-ink'
                                }`}
                              >
                                Tümü ({selectedCourseVideos.length})
                              </button>
                              <button
                                type="button"
                                aria-pressed={videoFilter === 'planned'}
                                onClick={() => setVideoFilter('planned')}
                                className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                  videoFilter === 'planned'
                                    ? 'bg-surface text-ink shadow-xs'
                                    : 'text-ink-muted hover:text-ink'
                                }`}
                              >
                                Bugün & Geciken (
                                {selectedCourseSummary.todayCount +
                                  selectedCourseSummary.overdueCount}
                                )
                              </button>
                            </div>
                          )}

                          {selectedCourseVideos.length > 6 && (
                            <div className="relative flex-1">
                              <Search
                                className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                                aria-hidden="true"
                              />
                              <input
                                type="search"
                                value={videoSearch}
                                onChange={(e) => setVideoSearch(e.target.value)}
                                placeholder="Videolarda ara..."
                                aria-label="Ders videolarında ara"
                                className="min-h-[40px] w-full rounded-xl border border-line-strong bg-surface-hover/50 dark:bg-surface-hover pl-10 pr-4 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Course Video List (each row >= 48px touch target) */}
                      {filteredCourseVideos.length === 0 ? (
                        <p className="rounded-xl border border-line px-4 py-6 text-center text-xs text-ink-muted">
                          Filtreyle eşleşen video bulunamadı.
                        </p>
                      ) : (
                        <ul
                          aria-label={`${selectedCourseSummary.course.title} videoları`}
                          className="max-h-72 overflow-y-auto divide-y divide-line rounded-xl border border-line"
                        >
                          {filteredCourseVideos.map((item) => {
                            const isSelected = selectedCandidate?.key === item.key;
                            const itemPomodoros = countRemainingPomodoros(
                              item.effectiveRemainingSeconds,
                              timer.settings.focusMinutes
                            );
                            return (
                              <li key={item.key}>
                                <button
                                  type="button"
                                  onClick={() => setSelectedVideoKey(item.key)}
                                  aria-pressed={isSelected}
                                  className={`min-h-[40px] w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                                    isSelected
                                      ? 'bg-surface-tint text-ink'
                                      : 'bg-surface hover:bg-surface-hover text-ink-body'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-mono text-xs text-ink-muted tabular-nums">
                                        {String(item.orderNumber).padStart(2, '0')}
                                      </span>
                                      {item.group !== 'course' && (
                                        <span
                                          className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${GROUP_BADGE_STYLES[item.group]}`}
                                        >
                                          {item.groupLabel}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs sm:text-sm font-semibold text-ink truncate">
                                      {item.video.title}
                                    </p>
                                  </div>

                                  <div className="shrink-0 text-right space-y-0.5">
                                    <p className="font-mono text-xs font-semibold text-primary dark:text-accent tabular-nums">
                                      ≈ {itemPomodoros} pom.
                                    </p>
                                    <p className="text-xs text-ink-muted tabular-nums">
                                      {formatDurationTurkish(item.effectiveRemainingSeconds)}
                                    </p>
                                  </div>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                </section>
              ) : (
                <section
                  aria-label="Serbest odak başlatma"
                  className="rounded-2xl border border-line bg-surface p-5 space-y-4"
                >
                  <div className="space-y-1">
                    <h3 className="font-display text-base font-bold text-ink">
                      Serbest Odak Oturumu
                    </h3>
                    <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                      Belirli bir videoya bağlı olmadan {timer.settings.focusMinutes} dakikalık
                      odak blokları başlat. Tamamlanan her odak bloğu günlük çalışma sürene
                      eklenir.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={timer.startFree}
                    className="h-11 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors"
                  >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {timer.phase !== 'idle' && timer.mode === 'video'
                        ? `Serbest Odak Başlat (${timer.settings.focusMinutes} dk)`
                        : `Serbest Odak (${timer.settings.focusMinutes} dk)`}
                    </span>
                  </button>
                </section>
              )}

              {/* Settings Panel */}
              <section
                aria-label="Pomodoro süre ayarları"
                className="rounded-2xl border border-line bg-surface overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setSettingsExpanded((prev) => !prev)}
                  aria-expanded={settingsExpanded}
                  className="min-h-[40px] w-full flex items-center justify-between gap-3 px-5 py-2.5 text-left hover:bg-surface-hover transition-colors"
                >
                  <span className="inline-flex items-center gap-2.5 text-sm font-bold text-ink">
                    <SlidersHorizontal className="h-4 w-4 text-primary" aria-hidden="true" />
                    <span>Süre Ayarları</span>
                  </span>
                  <span className="font-mono text-xs text-ink-muted tabular-nums">
                    {timer.settings.focusMinutes}/{timer.settings.shortBreakMinutes}/
                    {timer.settings.longBreakMinutes} dk
                  </span>
                </button>

                {settingsExpanded && (
                  <div className="border-t border-line px-5 py-4 space-y-3">
                    {(
                      [
                        {
                          key: 'focusMinutes' as const,
                          label: 'Odak süresi',
                          unit: 'dk',
                          step: 5,
                        },
                        {
                          key: 'shortBreakMinutes' as const,
                          label: 'Kısa mola',
                          unit: 'dk',
                          step: 1,
                        },
                        {
                          key: 'longBreakMinutes' as const,
                          label: 'Uzun mola',
                          unit: 'dk',
                          step: 5,
                        },
                        {
                          key: 'longBreakEvery' as const,
                          label: 'Uzun mola sıklığı',
                          unit: 'blok',
                          step: 1,
                        },
                      ] as const
                    ).map((item) => {
                      const limits = POMODORO_SETTING_LIMITS[item.key];
                      const value = timer.settings[item.key];
                      return (
                        <div
                          key={item.key}
                          className="flex items-center justify-between gap-3 py-1"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-ink">{item.label}</p>
                            <p className="text-xs text-ink-muted tabular-nums">
                              Aralık: {limits.min}–{limits.max} {item.unit}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              aria-label={`${item.label} azalt`}
                              disabled={value <= limits.min}
                              onClick={() => stepSetting(item.key, -item.step)}
                              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-line-strong bg-surface text-ink hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            >
                              <Minus className="h-4 w-4" aria-hidden="true" />
                            </button>

                            <span className="min-w-[60px] text-center font-mono text-sm font-bold text-ink tabular-nums">
                              {value} {item.unit}
                            </span>

                            <button
                              type="button"
                              aria-label={`${item.label} artır`}
                              disabled={value >= limits.max}
                              onClick={() => stepSetting(item.key, item.step)}
                              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-line-strong bg-surface text-ink hover:bg-surface-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            >
                              <Plus className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    <div className="pt-2 border-t border-line">
                      <label className="flex items-start justify-between gap-3 py-1 cursor-pointer">
                        <div className="min-w-0 space-y-0.5">
                          <span className="block text-sm font-medium text-ink">
                            Video durunca sayacı duraklat
                          </span>
                          <span className="block text-xs text-ink-muted leading-relaxed">
                            Seçili video Çalışma Ortamında 5 sn durursa odak sayacı durur, oynatınca devam eder.
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={timer.settings.pauseWithVideo}
                          onChange={(e) =>
                            timer.updateSettings({ pauseWithVideo: e.target.checked })
                          }
                          className="mt-1 h-5 w-5 shrink-0 rounded border-line-strong text-primary accent-primary cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>

      <ConfirmActionModal
        open={confirmResetOpen}
        title="Odak Sayacını Sıfırla"
        description="Mevcut odak veya mola oturumu sıfırlanacak ve sayaç başlangıç durumuna dönecek. Devam etmek istiyor musun?"
        confirmLabel="Sıfırla"
        tone="warning"
        onConfirm={() => {
          timer.reset();
          setConfirmResetOpen(false);
        }}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
});
