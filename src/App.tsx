import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CloudOff, Plus, RefreshCw, X } from 'lucide-react';
import type { ActiveView, StudyAppState, VideoItem } from './types/study';
import {
  generateStudySchedule,
  getEffectiveVideoSeconds,
  getTodayIso,
  scopeScheduleOptionsForCourse,
  type CheckedSegmentOverride,
  type GenerateScheduleOptions,
} from './utils/scheduler';
import { getEffectiveRemainingForVideo } from './utils/todaySummary';
import { extractYouTubePlaylistId } from './utils/playlistParser';
import { createToggleUndoStore, type ToggleUndoStore } from './utils/videoProgress';
import {
  readRecentWatchedHistory,
  recordRecentWatchedEntry,
  writeRecentWatchedHistory,
  type RecentWatchedEntry,
} from './utils/recentWatched';
import { VIDEO_PAUSE_SYNC_DELAY_MS } from './utils/pomodoro';
import {
  createInitialClientState,
  readCheckedSegmentsSession,
  readCourseTodayMinutesSession,
  writeCheckedSegmentsSession,
  writeCourseTodayMinutesSession,
  type CourseTodayMinutesSession,
} from './utils/sessionStorageState';
import { usePomodoroTimer } from './hooks/usePomodoroTimer';
import { useTodayIso } from './hooks/useTodayIso';
import { useAppOverlays } from './hooks/useAppOverlays';
import { useCloudAuthAndSync } from './hooks/useCloudAuthAndSync';
import { useCourseActions } from './hooks/useCourseActions';
import { usePracticeExams } from './hooks/usePracticeExams';
import { usePersonalCalendar } from './hooks/usePersonalCalendar';
import { formatNetScoreTurkish } from './utils/practiceExam';
import type { PlayerSyncStatus } from './components/YouTubeSyncPlayer';
import { Sidebar } from './components/Sidebar';
import { HomeDashboardView } from './components/HomeDashboardView';
import { ConfirmActionModal } from './components/ConfirmActionModal';
import { AppSplashScreen, WorkspaceLoadingSkeleton } from './components/AppSplashScreen';
import { SignInScreen } from './components/SignInScreen';
import { AppHeader } from './components/AppHeader';
import type { StudioSeekRequest } from './components/StudioView';

// Code-split secondary views, drawers & modals so initial bundle stays minimal and fast
const PlaylistsView = lazy(() =>
  import('./components/PlaylistsView').then((m) => ({ default: m.PlaylistsView }))
);
const ToolsView = lazy(() =>
  import('./components/ToolsView').then((m) => ({ default: m.ToolsView }))
);
const PracticeExamView = lazy(() =>
  import('./components/exam/PracticeExamView').then((m) => ({ default: m.PracticeExamView }))
);
const PersonalCalendarView = lazy(() =>
  import('./components/calendar/PersonalCalendarView').then((m) => ({
    default: m.PersonalCalendarView,
  }))
);
const ScheduleView = lazy(() =>
  import('./components/ScheduleView').then((m) => ({ default: m.ScheduleView }))
);
const VideoListView = lazy(() =>
  import('./components/VideoListView').then((m) => ({ default: m.VideoListView }))
);
const StudioView = lazy(() =>
  import('./components/StudioView').then((m) => ({ default: m.StudioView }))
);
const AddPlaylistModal = lazy(() =>
  import('./components/AddPlaylistModal').then((m) => ({ default: m.AddPlaylistModal }))
);
const TrashModal = lazy(() =>
  import('./components/TrashModal').then((m) => ({ default: m.TrashModal }))
);
const PomodoroTool = lazy(() =>
  import('./components/PomodoroTool').then((m) => ({ default: m.PomodoroTool }))
);
const SettingsDrawer = lazy(() =>
  import('./components/SettingsDrawer').then((m) => ({ default: m.SettingsDrawer }))
);

function ViewFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center py-20 text-xs text-ink-muted gap-3"
    >
      <div
        aria-hidden="true"
        className="w-36 h-1 rounded-full bg-line dark:bg-surface-hover overflow-hidden"
      >
        <div className="h-full w-[45%] rounded-full bg-gradient-to-r from-primary to-brand-sky dark:from-primary dark:to-accent dr-progress-bar" />
      </div>
      <span>Bölüm hazırlanıyor...</span>
    </div>
  );
}

export default function App() {
  const [state, setState] = useState<StudyAppState>(() => createInitialClientState());
  const stateRef = useRef<StudyAppState>(state);
  stateRef.current = state;

  const todayIso = useTodayIso();
  const [checkedSegmentsToday, setCheckedSegmentsToday] = useState<CheckedSegmentOverride[]>(() =>
    readCheckedSegmentsSession(getTodayIso())
  );
  const [courseTodayMinutesState, setCourseTodayMinutesState] =
    useState<CourseTodayMinutesSession>(() => readCourseTodayMinutesSession(getTodayIso()));
  const [activeView, setActiveView] = useState<ActiveView>('home');
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const studioSeekNonceRef = useRef(0);
  const [studioSeekRequest, setStudioSeekRequest] = useState<StudioSeekRequest | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const toggleUndoStoreRef = useRef<ToggleUndoStore>(createToggleUndoStore());

  const [recentWatchedHistory, setRecentWatchedHistory] = useState<RecentWatchedEntry[]>(() =>
    readRecentWatchedHistory()
  );
  const markRecentlyWatched = useCallback((courseId: string, videoId: string) => {
    setRecentWatchedHistory((prev) => {
      const next = recordRecentWatchedEntry(prev, courseId, videoId);
      if (next !== prev) {
        writeRecentWatchedHistory(next);
      }
      return next;
    });
  }, []);

  const activeCourses = useMemo(
    () => state.courses.filter((c) => !c.deletedAt),
    [state.courses]
  );

  const existingPlaylistIds = useMemo(() => {
    const ids: string[] = [];
    for (const course of activeCourses) {
      if (!course.sourceUrl) continue;
      const listId = extractYouTubePlaylistId(course.sourceUrl);
      if (listId) ids.push(listId);
    }
    return ids;
  }, [activeCourses]);

  const trashedCourses = useMemo(
    () =>
      state.courses
        .filter((c) => Boolean(c.deletedAt))
        .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '')),
    [state.courses]
  );

  const activeCourse = useMemo(
    () => activeCourses.find((c) => c.id === state.activeCourseId) ?? activeCourses[0] ?? null,
    [activeCourses, state.activeCourseId]
  );
  const activeCourseId = activeCourse?.id ?? null;

  const overlays = useAppOverlays(activeView, trashedCourses.length);

  const cloud = useCloudAuthAndSync({
    state,
    stateRef,
    setState,
    toggleUndoStoreRef,
    setCheckedSegmentsToday,
    setCourseTodayMinutesState,
    setRecentWatchedHistory,
    markRecentlyWatched,
    setActiveView,
    setActiveVideoId,
    setStudioSeekRequest,
    setPendingConfirm: overlays.setPendingConfirm,
    closeAllOverlays: overlays.closeAllOverlays,
    setFeedback,
  });

  const [toolsSubView, setToolsSubView] = useState<'list' | 'pomodoro' | 'practice-exam' | 'calendar'>('list');
  const [toolsLoadedOnce, setToolsLoadedOnce] = useState(false);

  useEffect(() => {
    if (activeView === 'tools' && !toolsLoadedOnce) {
      setToolsLoadedOnce(true);
    }
  }, [activeView, toolsLoadedOnce]);

  const toolsDataEnabled = toolsLoadedOnce || (!cloud.googleUser && cloud.isGuestMode);

  const practiceExams = usePracticeExams({
    uid: cloud.googleUser?.uid ?? null,
    isGuest: !cloud.googleUser && cloud.isGuestMode,
    enabled: toolsDataEnabled,
    onFeedback: setFeedback,
  });
  const personalCalendar = usePersonalCalendar({
    uid: cloud.googleUser?.uid ?? null,
    isGuest: !cloud.googleUser && cloud.isGuestMode,
    enabled: toolsDataEnabled,
    onFeedback: setFeedback,
  });

  // Sync Tailwind v4 `.dark` class on <html> and persist UI theme hint for splash screen
  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('dersrotasi-theme', state.theme);
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) {
        themeMeta.setAttribute('content', state.theme === 'dark' ? '#061A1F' : '#0E6B78');
      }
    } catch {
      // Ignore storage errors
    }
  }, [state.theme]);

  // Auto-dismiss transient feedback toast
  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 3500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const validCheckedSegmentsToday = useMemo(() => {
    if (checkedSegmentsToday.length === 0) return [];
    const courseMap = new Map(activeCourses.map((c) => [c.id, c]));
    return checkedSegmentsToday.filter((entry) => {
      if (entry.dateIso !== todayIso || !entry.courseId) return false;
      const course = courseMap.get(entry.courseId);
      if (!course) return false;
      const video = course.videos.find((v) => v.id === entry.videoId);
      if (!video) return false;
      if (video.completed) {
        return video.completedAt === todayIso && entry.endSeconds <= video.durationSeconds;
      }
      if (entry.endSeconds >= video.durationSeconds) return false;
      return (video.watchedSeconds || 0) >= entry.endSeconds;
    });
  }, [checkedSegmentsToday, activeCourses, todayIso]);

  useEffect(() => {
    writeCheckedSegmentsSession(validCheckedSegmentsToday);
  }, [validCheckedSegmentsToday]);

  const validCourseTodayMinutes = useMemo(
    () => (courseTodayMinutesState.dateIso === todayIso ? courseTodayMinutesState.byCourse : {}),
    [courseTodayMinutesState, todayIso]
  );

  useEffect(() => {
    writeCourseTodayMinutesSession({
      dateIso: todayIso,
      byCourse: validCourseTodayMinutes,
    });
  }, [todayIso, validCourseTodayMinutes]);

  const scheduleOptions = useMemo<GenerateScheduleOptions>(
    () => ({
      dailyLog: state.dailyLog,
      checkedSegmentsToday: validCheckedSegmentsToday,
      courseTodayMinutes: validCourseTodayMinutes,
    }),
    [state.dailyLog, validCheckedSegmentsToday, validCourseTodayMinutes]
  );
  const scheduleOptionsRef = useRef<GenerateScheduleOptions>(scheduleOptions);
  scheduleOptionsRef.current = scheduleOptions;

  const activeCourseScheduleOptions = useMemo<GenerateScheduleOptions>(
    () =>
      activeCourse
        ? scopeScheduleOptionsForCourse(activeCourses, activeCourse.id, todayIso, scheduleOptions) ??
          scheduleOptions
        : scheduleOptions,
    [activeCourse, activeCourses, todayIso, scheduleOptions]
  );

  const schedule = useMemo(() => {
    if (
      !activeCourse ||
      (activeView !== 'schedule' && activeView !== 'videos' && activeView !== 'studio')
    ) {
      return [];
    }
    return generateStudySchedule(activeCourse, todayIso, activeCourseScheduleOptions);
  }, [activeCourse, activeView, todayIso, activeCourseScheduleOptions]);

  const courseActions = useCourseActions({
    activeCourseId,
    stateRef,
    setState,
    toggleUndoStoreRef,
    scheduleOptionsRef,
    isGuestMode: cloud.isGuestMode,
    youtubeAccessToken: cloud.youtubeAccessToken,
    onYouTubeTokenExpired: cloud.handleYouTubeTokenExpired,
    markRecentlyWatched,
    setCheckedSegmentsToday,
    setCourseTodayMinutesState,
    setActiveView,
    setActiveVideoId,
    setSidebarOpen: overlays.setSidebarOpen,
    setTrashModalOpen: overlays.setTrashModalOpen,
    setPendingConfirm: overlays.setPendingConfirm,
    setFeedback,
  });

  const handleExecutePendingConfirm = useCallback(() => {
    if (!overlays.pendingConfirm) return;
    const action = overlays.pendingConfirm;
    overlays.setPendingConfirm(null);
    switch (action.kind) {
      case 'trash-course':
        courseActions.handleConfirmTrashCourse(action.course.id);
        break;
      case 'permanent-delete-course':
        courseActions.handleConfirmPermanentDeleteCourse(action.course.id);
        break;
      case 'empty-trash':
        courseActions.handleConfirmEmptyTrash();
        break;
      case 'delete-video':
        courseActions.handleConfirmDeleteVideo(action.videoId);
        break;
      case 'restore-backup':
        cloud.applyRestoredBackup(action.parsed);
        break;
    }
  }, [overlays, courseActions, cloud]);

  const pomodoroTimer = usePomodoroTimer({
    onLogStudyMinutes: courseActions.handleLogStudyMinutes,
  });

  const playedStudioKeyRef = useRef<string | null>(null);
  const videoPauseTimerRef = useRef<number | null>(null);

  const clearVideoPauseTimer = useCallback(() => {
    if (videoPauseTimerRef.current !== null) {
      window.clearTimeout(videoPauseTimerRef.current);
      videoPauseTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!pomodoroTimer.settings.pauseWithVideo || pomodoroTimer.phase !== 'focus') {
      clearVideoPauseTimer();
    }
  }, [pomodoroTimer.settings.pauseWithVideo, pomodoroTimer.phase, clearVideoPauseTimer]);

  useEffect(() => {
    return () => {
      clearVideoPauseTimer();
    };
  }, [clearVideoPauseTimer]);

  const handleStudioPlaybackStatusChange = useCallback(
    (courseId: string, videoId: string, status: PlayerSyncStatus | 'inactive') => {
      const key = `${courseId}:${videoId}`;
      if (status === 'playing') {
        clearVideoPauseTimer();
        playedStudioKeyRef.current = key;
        pomodoroTimer.resumeByVideo(courseId, videoId);
        return;
      }

      if (status === 'paused') {
        if (playedStudioKeyRef.current !== key) return;
        clearVideoPauseTimer();
        videoPauseTimerRef.current = window.setTimeout(() => {
          videoPauseTimerRef.current = null;
          pomodoroTimer.pauseByVideo(courseId, videoId);
        }, VIDEO_PAUSE_SYNC_DELAY_MS);
        return;
      }

      if (status === 'ended' || status === 'inactive' || status === 'error') {
        clearVideoPauseTimer();
        if (playedStudioKeyRef.current === key && (status === 'ended' || status === 'inactive')) {
          playedStudioKeyRef.current = null;
        }
      }
    },
    [clearVideoPauseTimer, pomodoroTimer.pauseByVideo, pomodoroTimer.resumeByVideo]
  );

  const handleSelectVideoInStudio = useCallback(
    (videoId: string) => {
      setStudioSeekRequest(null);
      setActiveVideoId(videoId);
      if (activeCourseId) {
        markRecentlyWatched(activeCourseId, videoId);
      }
      courseActions.updateActiveCourse((course) => {
        if (course.lastWatchedVideoId === videoId) return course;
        if (!course.videos.some((v) => v.id === videoId)) return course;
        return { ...course, lastWatchedVideoId: videoId };
      });
    },
    [activeCourseId, markRecentlyWatched, courseActions.updateActiveCourse]
  );

  const handleOpenInStudio = useCallback(
    (videoId: string, startSeconds?: number) => {
      if (typeof startSeconds === 'number' && Number.isFinite(startSeconds) && startSeconds >= 0) {
        studioSeekNonceRef.current += 1;
        setStudioSeekRequest({
          videoId,
          seconds: Math.round(startSeconds),
          autoPlay: true,
          nonce: studioSeekNonceRef.current,
        });
      } else {
        setStudioSeekRequest(null);
      }
      setActiveVideoId(videoId);
      setActiveView('studio');
      if (activeCourseId) {
        markRecentlyWatched(activeCourseId, videoId);
      }
      courseActions.updateActiveCourse((course) => {
        if (course.lastWatchedVideoId === videoId) return course;
        if (!course.videos.some((v) => v.id === videoId)) return course;
        return { ...course, lastWatchedVideoId: videoId };
      });
    },
    [activeCourseId, markRecentlyWatched, courseActions.updateActiveCourse]
  );

  const handleSelectCourse = useCallback(
    (id: string) => {
      cloud.flushStudioProgressSynchronously();
      const selected = stateRef.current.courses.find((c) => c.id === id);
      const isFree = selected?.plan.goalMode === 'free';
      setState((prev) => ({ ...prev, activeCourseId: id }));
      setStudioSeekRequest(null);
      setActiveVideoId(null);
      setActiveView((prevView) =>
        prevView === 'home' || prevView === 'playlists' || prevView === 'tools'
          ? isFree
            ? 'videos'
            : 'schedule'
          : prevView
      );
    },
    [cloud.flushStudioProgressSynchronously]
  );

  const handleSelectView = useCallback(
    (view: ActiveView) => {
      if (view !== 'studio') {
        cloud.flushStudioProgressSynchronously();
      }
      if (toolsSubView === 'practice-exam') {
        practiceExams.updateSession((prev) => (prev && !prev.paused ? { ...prev, paused: true } : prev));
      }
      if (toolsSubView !== 'list') {
        setToolsSubView('list');
      }
      setActiveView(view);
    },
    [cloud.flushStudioProgressSynchronously, toolsSubView, practiceExams.updateSession]
  );

  const handleSelectCourseView = useCallback(
    (
      id: string,
      view: 'schedule' | 'videos' | 'studio',
      videoId?: string,
      startSeconds?: number
    ) => {
      cloud.flushStudioProgressSynchronously();
      if (
        view === 'studio' &&
        videoId &&
        typeof startSeconds === 'number' &&
        Number.isFinite(startSeconds) &&
        startSeconds >= 0
      ) {
        studioSeekNonceRef.current += 1;
        setStudioSeekRequest({
          videoId,
          seconds: Math.round(startSeconds),
          autoPlay: true,
          nonce: studioSeekNonceRef.current,
        });
      } else {
        setStudioSeekRequest(null);
      }
      setState((prev) => ({
        ...prev,
        activeCourseId: id,
        courses:
          videoId && view === 'studio'
            ? prev.courses.map((c) =>
                c.id === id &&
                c.lastWatchedVideoId !== videoId &&
                c.videos.some((v) => v.id === videoId)
                  ? { ...c, lastWatchedVideoId: videoId }
                  : c
              )
            : prev.courses,
      }));
      if (view === 'studio' && videoId) {
        markRecentlyWatched(id, videoId);
      }
      setActiveVideoId(videoId ?? null);
      setActiveView(view);
    },
    [cloud.flushStudioProgressSynchronously, markRecentlyWatched]
  );

  const handleOpenPomodoroView = useCallback(() => {
    cloud.flushStudioProgressSynchronously();
    overlays.closeAllOverlays();
    setActiveView('tools');
    setToolsSubView('pomodoro');
  }, [cloud.flushStudioProgressSynchronously, overlays.closeAllOverlays]);

  const handleOpenVideoInStudioFromPomodoro = useCallback(
    (courseId: string, videoId: string) => {
      setToolsSubView('list');
      handleSelectCourseView(courseId, 'studio', videoId);
    },
    [handleSelectCourseView]
  );

  const handleStartPomodoroFromStudio = useCallback(
    (video: VideoItem) => {
      if (!activeCourseId) return;
      const course = stateRef.current.courses.find(
        (c) => !c.deletedAt && c.id === activeCourseId
      );
      if (!course) return;
      const remainingEff = getEffectiveRemainingForVideo(course, video);
      const fallbackEff = getEffectiveVideoSeconds(video.durationSeconds, course.plan);
      const totalSeconds = Math.max(60, remainingEff || fallbackEff);
      pomodoroTimer.startVideo({ courseId: course.id, videoId: video.id }, totalSeconds);
      setFeedback(`"${video.title}" için Pomodoro başlatıldı.`);
    },
    [activeCourseId, pomodoroTimer.startVideo]
  );

  const studioPomodoroStatus = useMemo(
    () => ({
      phase: pomodoroTimer.phase,
      running: pomodoroTimer.running,
      targetCourseId: pomodoroTimer.target?.courseId ?? null,
      targetVideoId: pomodoroTimer.target?.videoId ?? null,
    }),
    [
      pomodoroTimer.phase,
      pomodoroTimer.running,
      pomodoroTimer.target?.courseId,
      pomodoroTimer.target?.videoId,
    ]
  );

  const toolsPomodoroSummary = useMemo(
    () => ({
      phase: pomodoroTimer.phase,
      running: pomodoroTimer.running,
      focusMinutes: pomodoroTimer.settings.focusMinutes,
      shortBreakMinutes: pomodoroTimer.settings.shortBreakMinutes,
    }),
    [
      pomodoroTimer.phase,
      pomodoroTimer.running,
      pomodoroTimer.settings.focusMinutes,
      pomodoroTimer.settings.shortBreakMinutes,
    ]
  );

  const toolsPracticeExamSummary = useMemo(() => {
    const active = practiceExams.activeSession;
    const latest = practiceExams.attempts[0];
    return {
      attemptsCount: practiceExams.attempts.length,
      lastSubject: latest?.subject,
      lastNetLabel: latest ? formatNetScoreTurkish(latest.netScore) : undefined,
      activeDraftLabel: active
        ? `Yarım kalan: ${active.subject} (${active.answers.filter(Boolean).length}/${active.questionCount})`
        : undefined,
    };
  }, [practiceExams.activeSession, practiceExams.attempts]);

  const totalVideosCount = useMemo(
    () => activeCourses.reduce((sum, c) => sum + c.videos.length, 0),
    [activeCourses]
  );

  const handleToggleTheme = useCallback(() => {
    setState((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }));
  }, []);

  const handleSetTheme = useCallback((theme: 'light' | 'dark') => {
    setState((prev) => (prev.theme === theme ? prev : { ...prev, theme }));
  }, []);

  const handleOpenVideosView = useCallback(() => setActiveView('videos'), []);

  const handleToggleSidebar = useCallback(() => {
    if (overlays.sidebarOpen) {
      overlays.handleCloseSidebar();
    } else {
      overlays.handleOpenSidebar();
    }
  }, [overlays.sidebarOpen, overlays.handleCloseSidebar, overlays.handleOpenSidebar]);

  if (!cloud.authInitialized) {
    return <AppSplashScreen statusText="Oturum doğrulanıyor..." />;
  }

  if (!cloud.googleUser && !cloud.isGuestMode) {
    return (
      <SignInScreen
        theme={state.theme}
        googleAuthLoading={cloud.googleAuthLoading}
        feedback={feedback}
        onToggleTheme={handleToggleTheme}
        onGoogleSignIn={cloud.handleEnterGoogleAuth}
        onEnterGuestMode={cloud.handleEnterGuestMode}
      />
    );
  }

  const isGuest = !cloud.googleUser && cloud.isGuestMode;

  return (
    <div className="min-h-screen flex bg-page text-ink">
      <Sidebar
        coursesCount={activeCourses.length}
        activeView={activeView}
        theme={state.theme}
        open={overlays.sidebarOpen}
        autoHideEnabled={overlays.sidebarAutoHideSettings.enabled}
        autoHideDelayMs={overlays.effectiveSidebarAutoCloseDelayMs}
        hasBlockingOverlay={overlays.hasBlockingOverlay}
        onClose={overlays.handleCloseSidebar}
        onSelectView={handleSelectView}
        onToggleTheme={handleToggleTheme}
        settingsOpen={overlays.settingsOpen}
        settingsTriggerRef={overlays.sidebarSettingsBtnRef}
        onOpenSettings={overlays.handleOpenSettingsFromSidebar}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <AppHeader
          activeView={activeView}
          sidebarOpen={overlays.sidebarOpen}
          sidebarToggleBtnRef={overlays.sidebarToggleBtnRef}
          pomodoroOpen={activeView === 'tools' && toolsSubView === 'pomodoro'}
          pomodoroTimer={pomodoroTimer}
          googleUser={cloud.googleUser}
          isGuest={isGuest}
          cloudStatus={cloud.cloudStatus}
          cloudLastSyncedAt={cloud.cloudLastSyncedAt}
          cloudError={cloud.cloudError}
          isOnline={cloud.isOnline}
          isRestoringBackup={cloud.isRestoringBackup}
          settingsOpen={overlays.settingsOpen}
          onToggleSidebar={handleToggleSidebar}
          onOpenPomodoro={handleOpenPomodoroView}
          onOpenSettings={overlays.handleOpenSettings}
        />

        {/* Main Workspace Viewport */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 pb-16">
          {/* Visible Turkish Alerts: Offline (signed-in only) or Cloud Errors */}
          {cloud.googleUser && !cloud.isOnline && (
            <div
              role="status"
              className="mb-5 flex items-center gap-2.5 rounded-xl border border-warning-line bg-warning-soft px-4 py-3 text-xs text-warning-ink"
            >
              <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Çevrimdışısın; bağlantı gelince eşitlenecek.</span>
            </div>
          )}

          {cloud.cloudError && (
            <div
              role="alert"
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-xs text-danger-ink"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="leading-relaxed">{cloud.cloudError}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={cloud.handleReloadFromCloud}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-danger-line bg-surface px-3 py-1.5 text-xs font-semibold text-danger-ink hover:bg-danger-soft transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tekrar Dene</span>
                </button>
                <button
                  type="button"
                  onClick={() => cloud.setCloudError(null)}
                  aria-label="Uyarıyı kapat"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-danger-ink hover:bg-danger-soft"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {cloud.googleUser && !cloud.cloudReady && cloud.cloudStatus === 'loading' ? (
            <WorkspaceLoadingSkeleton />
          ) : activeView === 'home' ? (
            <HomeDashboardView
              courses={activeCourses}
              activeCourseId={activeCourse?.id ?? null}
              dailyLog={state.dailyLog}
              checkedSegmentsToday={validCheckedSegmentsToday}
              courseTodayMinutes={validCourseTodayMinutes}
              recentWatched={recentWatchedHistory}
              onSelectCourseView={handleSelectCourseView}
              onToggleCompleteInCourse={courseActions.handleToggleCompleteInCourse}
              onOpenAddPlaylist={overlays.handleOpenAddModal}
              onReplanAllOverdue={courseActions.handleReplanAllOverdue}
              onRebuildSummary={cloud.handleRebuildStudySummaryFromFirebase}
              rebuildingSummary={cloud.rebuildingSummary}
            />
          ) : activeView === 'playlists' ? (
            <Suspense fallback={<ViewFallback />}>
              <PlaylistsView
                courses={activeCourses}
                categories={state.categories}
                trashedCount={trashedCourses.length}
                activeCourseId={activeCourse?.id ?? null}
                dailyLog={state.dailyLog}
                checkedSegmentsToday={validCheckedSegmentsToday}
                syncingCourseId={courseActions.syncingCourseId}
                onSelectCourseView={handleSelectCourseView}
                onOpenAddModal={overlays.handleOpenAddModal}
                onOpenTrash={overlays.handleOpenTrash}
                onRenameCourse={courseActions.handleRenameCourse}
                onUpdateCourseCategory={courseActions.handleUpdateCourseCategory}
                onMoveCourse={courseActions.handleMoveCourse}
                onDeleteCourse={courseActions.handleRequestDeleteCourse}
                onSyncCourseFromYouTube={courseActions.handleSyncCourseFromYouTube}
                onCleanCourseTitles={courseActions.handleCleanCourseTitles}
                titleCleanupUndo={courseActions.lastTitleCleanupUndo}
                onUndoTitleCleanup={courseActions.handleUndoCleanCourseTitles}
                onDismissTitleCleanupUndo={courseActions.handleDismissTitleCleanupUndo}
                onAddCategory={courseActions.handleAddCategory}
                onDeleteCategory={courseActions.handleDeleteCategory}
              />
            </Suspense>
          ) : activeView === 'tools' ? (
            <Suspense fallback={<ViewFallback />}>
              {toolsSubView === 'pomodoro' ? (
                <PomodoroTool
                  onBackToTools={() => setToolsSubView('list')}
                  timer={pomodoroTimer}
                  courses={activeCourses}
                  activeCourseId={activeCourse?.id ?? null}
                  dailyLog={state.dailyLog}
                  checkedSegmentsToday={validCheckedSegmentsToday}
                  courseTodayMinutes={validCourseTodayMinutes}
                  onOpenVideoInStudio={handleOpenVideoInStudioFromPomodoro}
                />
              ) : toolsSubView === 'practice-exam' ? (
                <PracticeExamView
                  practiceExams={practiceExams}
                  onBackToTools={() => setToolsSubView('list')}
                />
              ) : toolsSubView === 'calendar' ? (
                <PersonalCalendarView
                  calendar={personalCalendar}
                  examTargets={state.examTargets}
                  onUpdateExamTargets={courseActions.handleUpdateExamTargets}
                  onFeedback={setFeedback}
                  onBackToTools={() => setToolsSubView('list')}
                />
              ) : (
                <ToolsView
                  examTargets={state.examTargets}
                  calendarEventsCount={personalCalendar.events.length}
                  pomodoroSummary={toolsPomodoroSummary}
                  practiceExamSummary={toolsPracticeExamSummary}
                  onOpenPomodoro={() => setToolsSubView('pomodoro')}
                  onOpenPersonalCalendar={() => setToolsSubView('calendar')}
                  onOpenPracticeExam={() => setToolsSubView('practice-exam')}
                />
              )}
            </Suspense>
          ) : !activeCourse ? (
            <section className="rounded-xl border border-line-strong dark:border-line bg-surface px-6 py-16 text-center max-w-xl mx-auto space-y-4">
              <h1 className="font-display text-2xl font-bold text-ink">
                İlk Çalışma Programını Oluştur
              </h1>
              <p className="text-sm text-ink-muted leading-relaxed">
                Bir YouTube oynatma listesi bağlantısı yapıştır; DersRotası senin için günlük çalışma çizelgesini ve tahmini bitiş tarihini hemen oluştursun.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={overlays.handleOpenAddModal}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Liste Ekle</span>
                </button>
                {trashedCourses.length > 0 && (
                  <button
                    type="button"
                    onClick={overlays.handleOpenTrash}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-4 py-2 text-sm font-medium text-ink hover:bg-surface-hover dark:hover:bg-line transition-colors"
                  >
                    <span>Çöp Kutusunu Aç ({trashedCourses.length})</span>
                  </button>
                )}
              </div>
            </section>
          ) : (
            <Suspense fallback={<ViewFallback />}>
              {activeView === 'schedule' && (
                <ScheduleView
                  course={activeCourse}
                  courses={activeCourses}
                  schedule={schedule}
                  dailyLog={activeCourseScheduleOptions.dailyLog}
                  checkedSegmentsToday={activeCourseScheduleOptions.checkedSegmentsToday}
                  onSelectCourse={handleSelectCourse}
                  onUpdatePlan={courseActions.handleUpdatePlan}
                  onMoveVideoToDate={courseActions.handleMoveVideoToDate}
                  onClearVideoOverride={courseActions.handleClearVideoOverride}
                  onClearManualOverrides={courseActions.handleClearManualOverrides}
                  onReplanOverdue={courseActions.handleReplanOverdueCourse}
                  onToggleComplete={courseActions.handleToggleComplete}
                  onOpenInStudio={handleOpenInStudio}
                  onOpenVideos={handleOpenVideosView}
                />
              )}

              {activeView === 'videos' && (
                <VideoListView
                  course={activeCourse}
                  courses={activeCourses}
                  schedule={schedule}
                  onSelectCourse={handleSelectCourse}
                  onToggleComplete={courseActions.handleToggleComplete}
                  onToggleBookmark={courseActions.handleToggleBookmark}
                  onDeleteVideo={courseActions.handleRequestDeleteVideo}
                  onAddVideo={courseActions.handleAddVideo}
                  onEditVideo={courseActions.handleEditVideo}
                  onOpenInStudio={handleOpenInStudio}
                />
              )}

              {activeView === 'studio' && (
                <StudioView
                  course={activeCourse}
                  courses={activeCourses}
                  schedule={schedule}
                  todayIso={todayIso}
                  activeVideoId={activeVideoId}
                  seekRequest={studioSeekRequest}
                  onSelectCourse={handleSelectCourse}
                  onSelectVideo={handleSelectVideoInStudio}
                  onToggleComplete={courseActions.handleToggleComplete}
                  onToggleBookmark={courseActions.handleToggleBookmark}
                  onAddBookmark={courseActions.handleAddBookmark}
                  onUpdateBookmarkNote={courseActions.handleUpdateBookmarkNote}
                  onDeleteBookmark={courseActions.handleDeleteBookmark}
                  onUpdateWatchedSeconds={courseActions.handleUpdateWatchedSeconds}
                  onLogStudyMinutes={courseActions.handleLogStudyMinutes}
                  onUpdatePlaybackSpeed={courseActions.handleUpdatePlaybackSpeed}
                  onPlaybackStatusChange={handleStudioPlaybackStatusChange}
                  onRegisterLeaveFlush={cloud.registerStudioLeaveFlush}
                  pomodoroStatus={studioPomodoroStatus}
                  onStartPomodoroForVideo={handleStartPomodoroFromStudio}
                  onOpenPomodoro={handleOpenPomodoroView}
                />
              )}
            </Suspense>
          )}
        </main>
      </div>

      {overlays.addModalOpen && (
        <Suspense fallback={null}>
          <AddPlaylistModal
            open={overlays.addModalOpen}
            categories={state.categories}
            existingPlaylistIds={existingPlaylistIds}
            googleUser={cloud.googleUser}
            isGuest={isGuest}
            youtubeAccessToken={cloud.youtubeAccessToken}
            youtubeAuthLoading={cloud.youtubeAuthLoading}
            onYouTubeSignIn={cloud.handleYouTubeSignIn}
            onYouTubeTokenExpired={cloud.handleYouTubeTokenExpired}
            onClose={overlays.handleCloseAddModal}
            onCreateCourse={courseActions.handleCreateCourse}
          />
        </Suspense>
      )}

      {overlays.trashModalOpen && (
        <Suspense fallback={null}>
          <TrashModal
            open={overlays.trashModalOpen}
            trashedCourses={trashedCourses}
            onClose={overlays.handleCloseTrash}
            onRestoreCourse={courseActions.handleRestoreCourse}
            onRequestPermanentDelete={overlays.handleRequestPermanentDelete}
            onRequestEmptyTrash={overlays.handleRequestEmptyTrash}
          />
        </Suspense>
      )}

      {overlays.settingsMountedOnce && (
        <Suspense fallback={null}>
          <SettingsDrawer
            open={overlays.settingsOpen}
            initialSection={overlays.settingsInitialSection}
            openNonce={overlays.settingsOpenNonce}
            confirmOpen={Boolean(overlays.confirmDialogConfig)}
            googleUser={cloud.googleUser}
            isGuest={isGuest}
            cloudStatus={cloud.cloudStatus}
            cloudLastSyncedAt={cloud.cloudLastSyncedAt}
            cloudError={cloud.cloudError}
            isOnline={cloud.isOnline}
            isRestoringBackup={cloud.isRestoringBackup}
            rebuildingSummary={cloud.rebuildingSummary}
            theme={state.theme}
            sidebarAutoHideEnabled={overlays.sidebarAutoHideSettings.enabled}
            sidebarAutoHideDelaySeconds={overlays.sidebarAutoHideSettings.delaySeconds}
            pomodoroSettings={pomodoroTimer.settings}
            activeCoursesCount={activeCourses.length}
            totalVideosCount={totalVideosCount}
            trashedCount={trashedCourses.length}
            onClose={overlays.handleCloseSettings}
            onRestoreFocus={overlays.handleRestoreSettingsFocus}
            onGoogleSignOut={isGuest ? cloud.handleExitGuestMode : cloud.handleGoogleSignOut}
            onEnterGoogleAuth={cloud.handleEnterGoogleAuth}
            onResetGuestData={cloud.handleResetGuestData}
            onSyncNow={cloud.handleManualSyncNow}
            onReloadFromCloud={cloud.handleReloadFromCloud}
            onExportBackup={cloud.handleExportBackup}
            onSelectBackupFile={cloud.handleSelectBackupFile}
            onSetTheme={handleSetTheme}
            onToggleSidebarAutoHide={overlays.handleToggleSidebarAutoHide}
            onSelectSidebarAutoHideDelay={overlays.handleSelectSidebarAutoHideDelay}
            onUpdatePomodoroSettings={pomodoroTimer.updateSettings}
            onOpenPomodoro={handleOpenPomodoroView}
            onRebuildSummary={cloud.handleRebuildStudySummaryFromFirebase}
            onOpenTrash={overlays.handleOpenTrash}
          />
        </Suspense>
      )}

      <ConfirmActionModal
        open={Boolean(overlays.confirmDialogConfig)}
        title={overlays.confirmDialogConfig?.title ?? ''}
        description={overlays.confirmDialogConfig?.description ?? ''}
        confirmLabel={overlays.confirmDialogConfig?.confirmLabel ?? 'Onayla'}
        tone={overlays.confirmDialogConfig?.tone ?? 'danger'}
        onConfirm={handleExecutePendingConfirm}
        onCancel={overlays.handleCancelConfirm}
      />

      {/* Live status toast */}
      {feedback && (
        <div
          role="status"
          aria-live="polite"
          data-testid="app-feedback-toast"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] inline-flex items-center gap-2.5 rounded-lg border border-primary dark:border-primary/40 bg-primary dark:bg-ink pl-4 pr-2 py-2 text-xs font-medium text-on-primary shadow-lg max-w-[min(92vw,32rem)] leading-snug"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Bildirimi kapat"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-on-primary/80 hover:text-on-primary hover:bg-on-primary/15 transition-colors"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
