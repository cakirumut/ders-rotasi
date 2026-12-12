import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CloudOff,
  Menu,
  MonitorPlay,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import type {
  ActiveView,
  CoursePlaylist,
  ExamTarget,
  StudyAppState,
  StudyPlanSettings,
  VideoItem,
} from './types/study';
import { auth, testFirestoreConnection } from './firebase';
import { MAX_VIDEOS_PER_COURSE, createEmptySafeState } from './utils/storage';
import {
  MAX_BACKUP_FILE_BYTES,
  buildBackupFilename,
  parseBackupJson,
  serializeBackupJson,
  type ParseBackupSuccess,
} from './utils/backupJson';
import {
  generateStudySchedule,
  getEffectiveVideoSeconds,
  getTodayIso,
  replanOverdueCourse,
  scopeScheduleOptionsForCourse,
  type CheckedSegmentOverride,
  type GenerateScheduleOptions,
} from './utils/scheduler';
import { getEffectiveRemainingForVideo } from './utils/todaySummary';
import { moveCourseInList, normalizeCourseCategory } from './utils/courseOrganization';
import {
  rebuildDailyLogFromCourses,
  reconcileDailyLogWithCourses,
} from './utils/studyStats';
import { formatDurationClock } from './utils/playlistParser';
import {
  addVideoBookmark,
  deleteVideoBookmark,
  updateVideoBookmarkNote,
} from './utils/videoBookmarks';
import {
  applyStudyMinutesLog,
  applyToggleVideoComplete,
  applyWatchedSecondsUpdate,
  createToggleUndoStore,
  type ToggleUndoStore,
  type VideoToggleSegment,
} from './utils/videoProgress';
import {
  readRecentWatchedHistory,
  recordRecentWatchedEntry,
  writeRecentWatchedHistory,
  type RecentWatchedEntry,
} from './utils/recentWatched';
import {
  clearYouTubeAccessToken,
  initGoogleAuth,
  signInForYouTube,
  signInWithGoogle,
  signOutGoogle,
  type GoogleAccountProfile,
} from './utils/googleAuth';
import { formatFirestoreErrorTurkish } from './utils/firestoreErrors';
import { FirestoreSyncCoordinator } from './utils/firestoreSyncCoordinator';
import {
  flushDirtyStateToCloud,
  loadUserCloudSnapshot,
} from './utils/firestoreSync';
import { VIDEO_PAUSE_SYNC_DELAY_MS } from './utils/pomodoro';
import {
  getGuestSamplePlaylist,
  loadGuestState,
  readGuestActiveFlag,
  resetGuestState,
  saveGuestState,
  shouldAutoStartGuestFromSearch,
  writeGuestActiveFlag,
} from './utils/guestMode';
import {
  fetchAuthenticatedYouTubePlaylist,
  YouTubeAuthError,
} from './utils/youtubeApi';
import {
  getSyncableYouTubePlaylistId,
  mergeFetchedPlaylistVideos,
  type FetchedSyncVideo,
} from './utils/playlistSync';
import { usePomodoroTimer } from './hooks/usePomodoroTimer';
import { useTodayIso } from './hooks/useTodayIso';
import type { PlayerSyncStatus } from './components/YouTubeSyncPlayer';
import { Sidebar } from './components/Sidebar';
import { HomeDashboardView } from './components/HomeDashboardView';
import { UserProfileMenu, type CloudSyncStatus } from './components/UserProfileMenu';
import type { SettingsSectionId } from './utils/settingsDrawer';
import {
  getEffectiveSidebarAutoCloseDelayMs,
  readSidebarAutoHideSettings,
  writeSidebarAutoHideSettings,
  type SidebarAutoHideDelaySeconds,
  type SidebarAutoHideSettings,
} from './utils/sidebarAutoHide';
import { ConfirmActionModal } from './components/ConfirmActionModal';
import { PomodoroHeaderBadge } from './components/PomodoroHeaderBadge';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { HeaderCourseSwitcher } from './components/HeaderCourseSwitcher';
import { PWAInstallButton } from './components/PWAInstallButton';
import { AppSplashScreen, WorkspaceLoadingSkeleton } from './components/AppSplashScreen';

// Code-split secondary views, drawers & modals so initial bundle stays minimal and fast
const PlaylistsView = lazy(() =>
  import('./components/PlaylistsView').then((m) => ({ default: m.PlaylistsView }))
);
const ToolsView = lazy(() =>
  import('./components/ToolsView').then((m) => ({ default: m.ToolsView }))
);
const AgsCounterView = lazy(() =>
  import('./components/AgsCounterView').then((m) => ({ default: m.AgsCounterView }))
);
const ScheduleView = lazy(() =>
  import('./components/ScheduleView').then((m) => ({ default: m.ScheduleView }))
);
const VideoListView = lazy(() =>
  import('./components/VideoListView').then((m) => ({ default: m.VideoListView }))
);
import type { StudioPendingFlush, StudioSeekRequest } from './components/StudioView';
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

const VIEW_LABELS: Record<ActiveView, string> = {
  home: 'Ana Sayfa',
  playlists: 'Oynatma Listeleri',
  schedule: 'Çalışma Çizelgesi',
  videos: 'Video Listesi',
  studio: 'Çalışma Ortamı',
  tools: 'Araçlar',
};

type PendingConfirmAction =
  | { kind: 'trash-course'; course: CoursePlaylist }
  | { kind: 'permanent-delete-course'; course: CoursePlaylist }
  | { kind: 'empty-trash'; count: number }
  | { kind: 'delete-video'; videoId: string; title: string }
  | { kind: 'restore-backup'; parsed: ParseBackupSuccess; fileName: string };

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

const CHECKED_SEGMENTS_SESSION_KEY = 'dersrotasi.checked-segments.v1';
const COURSE_TODAY_MINUTES_SESSION_KEY = 'dersrotasi.course-today-minutes.v1';
const FOREGROUND_CLOUD_CHECK_THROTTLE_MS = 4000;

interface CourseTodayMinutesSession {
  dateIso: string;
  byCourse: Record<string, number>;
}

function readCourseTodayMinutesSession(todayIso: string): CourseTodayMinutesSession {
  if (typeof window === 'undefined') return { dateIso: todayIso, byCourse: {} };
  try {
    const raw = window.sessionStorage.getItem(COURSE_TODAY_MINUTES_SESSION_KEY);
    if (!raw) return { dateIso: todayIso, byCourse: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || parsed.dateIso !== todayIso || !parsed.byCourse) {
      return { dateIso: todayIso, byCourse: {} };
    }
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed.byCourse as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        clean[k] = v;
      }
    }
    return { dateIso: todayIso, byCourse: clean };
  } catch {
    return { dateIso: todayIso, byCourse: {} };
  }
}

function writeCourseTodayMinutesSession(session: CourseTodayMinutesSession): void {
  if (typeof window === 'undefined') return;
  try {
    if (Object.keys(session.byCourse).length === 0) {
      window.sessionStorage.removeItem(COURSE_TODAY_MINUTES_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(COURSE_TODAY_MINUTES_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

function readCheckedSegmentsSession(todayIso: string): CheckedSegmentOverride[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(CHECKED_SEGMENTS_SESSION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is CheckedSegmentOverride =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        entry.dateIso === todayIso &&
        typeof entry.videoId === 'string' &&
        (entry.courseId === undefined || typeof entry.courseId === 'string') &&
        typeof entry.startSeconds === 'number' &&
        Number.isFinite(entry.startSeconds) &&
        entry.startSeconds >= 0 &&
        typeof entry.endSeconds === 'number' &&
        Number.isFinite(entry.endSeconds) &&
        entry.endSeconds > entry.startSeconds &&
        (entry.partIndex === undefined ||
          (typeof entry.partIndex === 'number' &&
            Number.isInteger(entry.partIndex) &&
            entry.partIndex >= 1)) &&
        (entry.totalParts === undefined ||
          (typeof entry.totalParts === 'number' &&
            Number.isInteger(entry.totalParts) &&
            entry.totalParts >= 1))
    );
  } catch {
    return [];
  }
}

function writeCheckedSegmentsSession(entries: CheckedSegmentOverride[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (entries.length === 0) {
      window.sessionStorage.removeItem(CHECKED_SEGMENTS_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(CHECKED_SEGMENTS_SESSION_KEY, JSON.stringify(entries));
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

function createInitialClientState(): StudyAppState {
  const initial = createEmptySafeState();
  if (typeof window !== 'undefined') {
    try {
      const savedTheme = window.localStorage.getItem('dersrotasi-theme');
      if (savedTheme === 'dark' || savedTheme === 'light') {
        initial.theme = savedTheme;
      } else if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
        initial.theme = 'dark';
      }
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }
  return initial;
}

export default function App() {
  const [state, setState] = useState<StudyAppState>(() => createInitialClientState());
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
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [trashModalOpen, setTrashModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMountedOnce, setSettingsMountedOnce] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] =
    useState<SettingsSectionId>('account');
  const [settingsOpenNonce, setSettingsOpenNonce] = useState(0);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarAutoHideSettings, setSidebarAutoHideSettings] = useState<SidebarAutoHideSettings>(
    () => readSidebarAutoHideSettings()
  );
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
  const [pomodoroOpen, setPomodoroOpen] = useState(false);
  const [examCounterOpen, setExamCounterOpen] = useState(false);
  const sidebarToggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const sidebarSettingsBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastSettingsOpenerRef = useRef<HTMLElement | null>(null);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const [rebuildingSummary, setRebuildingSummary] = useState(false);
  const [syncingCourseId, setSyncingCourseId] = useState<string | null>(null);
  const syncingCourseIdRef = useRef<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Firebase Google Auth & Guest Mode state
  const [authInitialized, setAuthInitialized] = useState(false);
  const [googleUser, setGoogleUser] = useState<GoogleAccountProfile | null>(null);
  const [isGuestMode, setIsGuestMode] = useState(false);
  const [youtubeAccessToken, setYouTubeAccessToken] = useState<string | null>(null);
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [youtubeAuthLoading, setYouTubeAuthLoading] = useState(false);

  // Firestore database state
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>('idle');
  const [cloudReady, setCloudReady] = useState<boolean>(false);
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const stateRef = useRef<StudyAppState>(state);
  stateRef.current = state;
  const googleUserRef = useRef<GoogleAccountProfile | null>(googleUser);
  googleUserRef.current = googleUser;
  const cloudReadyRef = useRef<boolean>(cloudReady);
  cloudReadyRef.current = cloudReady;
  const activeSyncUidRef = useRef<string | null>(null);
  const wasOfflineRef = useRef<boolean>(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const studioLeaveFlushRef = useRef<(() => StudioPendingFlush | null) | null>(null);
  const autoGuestAppliedRef = useRef<boolean>(false);
  const toggleUndoStoreRef = useRef<ToggleUndoStore>(createToggleUndoStore());
  const lastForegroundCloudCheckAtRef = useRef<number>(0);

  const syncCoordinatorRef = useRef<FirestoreSyncCoordinator | null>(null);
  if (!syncCoordinatorRef.current) {
    syncCoordinatorRef.current = new FirestoreSyncCoordinator({
      getState: () => stateRef.current,
      canSync: () => ({
        uid: googleUserRef.current?.uid ?? null,
        ready: cloudReadyRef.current && activeSyncUidRef.current === googleUserRef.current?.uid,
      }),
      isOnline: () => navigator.onLine,
      readFromCloud: (uid) => loadUserCloudSnapshot(uid, 'server'),
      writeToCloud: (uid, snapshot, diff, remoteMeta) =>
        flushDirtyStateToCloud(uid, snapshot, diff, remoteMeta),
      onRemoteStateApplied: (nextRemoteOrMerged, info) => {
        const reconciled =
          info.mode === 'remote'
            ? reconcileDailyLogWithCourses(nextRemoteOrMerged.dailyLog, nextRemoteOrMerged.courses)
            : { changed: false, dailyLog: nextRemoteOrMerged.dailyLog };
        const finalState = reconciled.changed
          ? { ...nextRemoteOrMerged, dailyLog: reconciled.dailyLog }
          : nextRemoteOrMerged;

        // Sync ref immediately before coordinator evaluates remaining local dirty diff
        stateRef.current = finalState;
        setState(finalState);
        setActiveVideoId((prevVid) => {
          if (!prevVid) return null;
          const activeCourseAfter =
            finalState.courses.find((c) => !c.deletedAt && c.id === finalState.activeCourseId) ??
            finalState.courses.find((c) => !c.deletedAt);
          return activeCourseAfter?.videos.some((v) => v.id === prevVid) ? prevVid : null;
        });
        if (info.updatedAtIso) {
          setCloudLastSyncedAt(info.updatedAtIso);
        }
        setFeedback(
          info.mode === 'merged'
            ? 'Buluttaki güncel veriler yerel değişikliklerinle birleştirildi.'
            : 'Buluttaki en güncel veriler yüklendi.'
        );
      },
      onStatusChange: (status) => setCloudStatus(status),
      onSynced: (syncedAtIso) => setCloudLastSyncedAt(syncedAtIso),
      onError: (err) => {
        if (err === null) {
          setCloudError(null);
        } else {
          setCloudError(formatFirestoreErrorTurkish(err, 'Eşitleme'));
        }
      },
      onFeedback: (msg) => setFeedback(msg),
    });
  }

  // Validate Firestore connectivity once on startup
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  // Track online/offline network transitions for automatic resync
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => {
      setIsOnline(false);
      setCloudStatus((prev) => (prev === 'error' ? prev : 'offline'));
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const clearPendingDebounce = useCallback(() => {
    syncCoordinatorRef.current?.clearTimers();
  }, []);

  // Load the signed-in user's study data directly from Firebase Firestore (single source of truth)
  const loadFromFirebase = useCallback(
    async (uid: string, notifyLoaded = false) => {
      activeSyncUidRef.current = uid;
      syncCoordinatorRef.current?.reset();
      setCloudStatus('loading');
      setCloudError(null);

      try {
        const snapshot = await loadUserCloudSnapshot(uid, 'server');
        if (activeSyncUidRef.current !== uid) return;

        if (snapshot.status === 'corrupted') {
          setCloudReady(false);
          setCloudStatus('error');
          setCloudError(snapshot.reason);
          return;
        }

        if (snapshot.status === 'empty') {
          const empty = createEmptySafeState();
          syncCoordinatorRef.current?.setBaseline(
            empty,
            {
              hasProfileDoc: false,
              knownCourseIds: new Set<string>(),
            },
            null
          );
          toggleUndoStoreRef.current.clear();
          setCheckedSegmentsToday([]);
          setCourseTodayMinutesState({ dateIso: getTodayIso(), byCourse: {} });
          stateRef.current = empty;
          setState(empty);
          setActiveVideoId(null);
          setCloudLastSyncedAt(null);
          setCloudReady(true);
          setCloudStatus(navigator.onLine ? 'synced' : 'offline');
          if (notifyLoaded) {
            setFeedback('Hazır.');
          }
          return;
        }

        const reconciled = reconcileDailyLogWithCourses(
          snapshot.state.dailyLog,
          snapshot.state.courses
        );
        const nextLoadedState = reconciled.changed
          ? { ...snapshot.state, dailyLog: reconciled.dailyLog }
          : snapshot.state;

        syncCoordinatorRef.current?.setBaseline(
          snapshot.state,
          {
            hasProfileDoc: snapshot.hasProfileDoc,
            knownCourseIds: new Set(snapshot.knownCourseIds),
          },
          snapshot.updatedAtIso
        );
        toggleUndoStoreRef.current.clear();
        setCheckedSegmentsToday([]);
        setCourseTodayMinutesState({ dateIso: getTodayIso(), byCourse: {} });
        stateRef.current = nextLoadedState;
        setState(nextLoadedState);
        setActiveVideoId(null);
        setCloudLastSyncedAt(snapshot.updatedAtIso ?? new Date().toISOString());
        setCloudReady(true);
        setCloudStatus(navigator.onLine ? 'synced' : 'offline');
        if (notifyLoaded) {
          setFeedback('En güncel veriler yüklendi.');
        }
      } catch (err) {
        if (activeSyncUidRef.current !== uid) return;
        setCloudReady(false);
        setCloudStatus('error');
        setCloudError(formatFirestoreErrorTurkish(err, 'Verileri yükleme'));
      }
    },
    []
  );

  // Initialize Firebase Google Auth listener
  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (profile, tokens) => {
        writeGuestActiveFlag(false);
        setIsGuestMode(false);
        setGoogleUser(profile);
        setYouTubeAccessToken(tokens.youtubeAccessToken);
        setAuthInitialized(true);
      },
      () => {
        activeSyncUidRef.current = null;
        syncCoordinatorRef.current?.reset();
        toggleUndoStoreRef.current.clear();
        setCheckedSegmentsToday([]);
        setCourseTodayMinutesState({ dateIso: getTodayIso(), byCourse: {} });
        setRecentWatchedHistory([]);
        writeRecentWatchedHistory([]);
        setGoogleUser(null);
        setYouTubeAccessToken(null);
        setAddModalOpen(false);
        setTrashModalOpen(false);
        setSettingsOpen(false);
        setSidebarOpen(false);
        setExamCounterOpen(false);
        setPomodoroOpen(false);
        setIsRestoringBackup(false);
        setPendingConfirm(null);
        setCloudReady(false);
        setCloudStatus('idle');
        setCloudLastSyncedAt(null);
        setCloudError(null);

        const autoStartGuest =
          !autoGuestAppliedRef.current &&
          typeof window !== 'undefined' &&
          shouldAutoStartGuestFromSearch(window.location.search);
        autoGuestAppliedRef.current = true;

        if (autoStartGuest || readGuestActiveFlag()) {
          writeGuestActiveFlag(true);
          setIsGuestMode(true);
          setState((prev) => loadGuestState(getTodayIso(), prev.theme));
        } else {
          setIsGuestMode(false);
          setState((prev) => ({ ...createEmptySafeState(), theme: prev.theme }));
          setActiveView('home');
        }
        setActiveVideoId(null);
        setAuthInitialized(true);
      }
    );
    return unsubscribe;
  }, []);

  // Persist Guest Mode changes locally in browser storage (never touches Firestore)
  useEffect(() => {
    if (!authInitialized || googleUser || !isGuestMode) return;
    saveGuestState(state);
  }, [authInitialized, googleUser, isGuestMode, state]);

  // Automatically load from Firebase whenever a Google user signs in
  useEffect(() => {
    if (!googleUser?.uid) return;
    if (activeSyncUidRef.current === googleUser.uid) return;
    void loadFromFirebase(googleUser.uid, false);
  }, [googleUser?.uid, loadFromFirebase]);

  // Flush only dirty profile / changed courses / deleted courses to Firestore
  const flushDirtyNow = useCallback(
    async (manualTrigger = false): Promise<boolean> => {
      if (!syncCoordinatorRef.current) return false;
      return syncCoordinatorRef.current.flushNow(manualTrigger);
    },
    []
  );

  // 3-second quiet debounce with a guaranteed 15-second max-wait flush during continuous playback/edits
  useEffect(() => {
    if (!googleUser || !cloudReady) return;
    syncCoordinatorRef.current?.onStateChanged(state);
  }, [state, googleUser, cloudReady]);

  // Clear pending sync timers on unmount
  useEffect(() => {
    return () => {
      syncCoordinatorRef.current?.clearTimers();
    };
  }, []);

  const registerStudioLeaveFlush = useCallback(
    (fn: (() => StudioPendingFlush | null) | null) => {
      studioLeaveFlushRef.current = fn;
    },
    []
  );

  const flushStudioProgressSynchronously = useCallback((): boolean => {
    const pending = studioLeaveFlushRef.current?.();
    if (!pending) return false;
    const today = getTodayIso();
    let nextState = stateRef.current;
    if (typeof pending.watchedSeconds === 'number') {
      if (pending.watchedSeconds > 0) {
        markRecentlyWatched(pending.courseId, pending.videoId);
      }
      nextState = applyWatchedSecondsUpdate(
        nextState,
        pending.courseId,
        pending.videoId,
        pending.watchedSeconds,
        today,
        pending.actualDurationSeconds
      );
    }
    if (pending.minutes > 0) {
      nextState = applyStudyMinutesLog(nextState, pending.minutes, today, pending.courseId);
    }
    if (nextState !== stateRef.current) {
      stateRef.current = nextState;
      setState(nextState);
      if (googleUserRef.current && cloudReadyRef.current) {
        syncCoordinatorRef.current?.onStateChanged(nextState);
      }
      return true;
    }
    return false;
  }, [markRecentlyWatched]);

  // Flush pending Studio watch progress and reconcile newer cloud snapshots across background/foreground transitions
  useEffect(() => {
    const flushOnLeave = () => {
      flushStudioProgressSynchronously();
      if (googleUserRef.current && cloudReadyRef.current) {
        syncCoordinatorRef.current?.markNeedsRemoteCheck();
        void syncCoordinatorRef.current?.flushIfScheduled();
      }
    };

    const checkCloudOnForeground = () => {
      const uid = googleUserRef.current?.uid;
      if (!uid || activeSyncUidRef.current !== uid) return;
      syncCoordinatorRef.current?.markNeedsRemoteCheck();

      const now = Date.now();
      if (now - lastForegroundCloudCheckAtRef.current < FOREGROUND_CLOUD_CHECK_THROTTLE_MS) {
        return;
      }
      if (!navigator.onLine) return;
      lastForegroundCloudCheckAtRef.current = now;

      if (cloudReadyRef.current) {
        void syncCoordinatorRef.current?.syncWithCloudCheck({ flushAfter: true });
      } else {
        void loadFromFirebase(uid, false);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushOnLeave();
      } else if (document.visibilityState === 'visible') {
        checkCloudOnForeground();
      }
    };

    const handleWindowFocus = () => {
      if (document.visibilityState === 'visible') {
        checkCloudOnForeground();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('pagehide', flushOnLeave);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('pagehide', flushOnLeave);
    };
  }, [flushStudioProgressSynchronously, loadFromFirebase]);

  // Automatically check/merge cloud before writing on an offline -> online connectivity transition
  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }
    if (!wasOfflineRef.current) return;
    wasOfflineRef.current = false;
    if (!googleUser) return;
    if (cloudReady) {
      syncCoordinatorRef.current?.markNeedsRemoteCheck();
      void syncCoordinatorRef.current?.syncWithCloudCheck({ flushAfter: true });
    } else {
      void loadFromFirebase(googleUser.uid, false);
    }
  }, [isOnline, googleUser, cloudReady, loadFromFirebase]);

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

  const activeCourses = useMemo(
    () => state.courses.filter((c) => !c.deletedAt),
    [state.courses]
  );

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

  const activeCourseId = activeCourse?.id ?? null;

  const updateActiveCourse = useCallback(
    (updater: (course: CoursePlaylist) => CoursePlaylist) => {
      if (!activeCourseId) return;
      setState((prev) => ({
        ...prev,
        courses: prev.courses.map((c) => (c.id === activeCourseId ? updater(c) : c)),
      }));
    },
    [activeCourseId]
  );

  const formatPopupAuthError = (err: unknown, fallback: string): string => {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-closed-by-user') {
      return 'Google giriş penceresi kapatıldı.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Tarayıcı açılır pencereyi engelledi. İzin verip tekrar dene.';
    }
    return fallback;
  };

  const handleGoogleSignIn = useCallback(async (): Promise<void> => {
    setGoogleAuthLoading(true);
    try {
      const result = await signInWithGoogle();
      writeGuestActiveFlag(false);
      setIsGuestMode(false);
      setGoogleUser(result.profile);
      setYouTubeAccessToken(result.youtubeAccessToken);
      setFeedback(`Hoş geldin, ${result.profile.displayName}.`);
    } catch (err) {
      setFeedback(formatPopupAuthError(err, 'Google ile giriş yapılamadı. Tekrar dene.'));
    } finally {
      setGoogleAuthLoading(false);
    }
  }, []);

  const handleEnterGuestMode = useCallback(() => {
    writeGuestActiveFlag(true);
    toggleUndoStoreRef.current.clear();
    setCheckedSegmentsToday([]);
    setCourseTodayMinutesState({ dateIso: getTodayIso(), byCourse: {} });
    setState((prev) => loadGuestState(getTodayIso(), prev.theme));
    setIsGuestMode(true);
    setActiveView('home');
    setActiveVideoId(null);
    setStudioSeekRequest(null);
    setFeedback('Misafir modu açıldı. Örnek derslerle uygulamayı deneyebilirsin.');
  }, []);

  const handleExitGuestMode = useCallback(() => {
    flushStudioProgressSynchronously();
    writeGuestActiveFlag(false);
    toggleUndoStoreRef.current.clear();
    setCheckedSegmentsToday([]);
    setCourseTodayMinutesState({ dateIso: getTodayIso(), byCourse: {} });
    setRecentWatchedHistory([]);
    writeRecentWatchedHistory([]);
    setIsGuestMode(false);
    setAddModalOpen(false);
    setTrashModalOpen(false);
    setSettingsOpen(false);
    setSidebarOpen(false);
    setPomodoroOpen(false);
    setPendingConfirm(null);
    setActiveView('home');
    setActiveVideoId(null);
    setStudioSeekRequest(null);
    setState((prev) => ({ ...createEmptySafeState(), theme: prev.theme }));
    setFeedback('Misafir modundan çıkıldı.');
  }, [flushStudioProgressSynchronously]);

  const handleResetGuestData = useCallback(() => {
    toggleUndoStoreRef.current.clear();
    setCheckedSegmentsToday([]);
    setCourseTodayMinutesState({ dateIso: getTodayIso(), byCourse: {} });
    setRecentWatchedHistory([]);
    writeRecentWatchedHistory([]);
    setState((prev) => resetGuestState(getTodayIso(), prev.theme));
    setActiveVideoId(null);
    setStudioSeekRequest(null);
    setFeedback('Misafir örnek verileri sıfırlandı.');
  }, []);

  const handleYouTubeSignIn = useCallback(async (loginHintEmail?: string): Promise<string | null> => {
    setYouTubeAuthLoading(true);
    try {
      const result = await signInForYouTube(loginHintEmail);
      setGoogleUser(result.profile);
      setYouTubeAccessToken(result.youtubeAccessToken);
      setFeedback(
        loginHintEmail
          ? `YouTube erişimi açıldı (${result.profile.displayName}).`
          : `YouTube hesabı bağlandı (${result.profile.displayName}).`
      );
      return result.accessToken;
    } catch (err) {
      setFeedback(formatPopupAuthError(err, 'YouTube hesabına bağlanılamadı. Tekrar dene.'));
      return null;
    } finally {
      setYouTubeAuthLoading(false);
    }
  }, []);

  const handleGoogleSignOut = useCallback(async () => {
    flushStudioProgressSynchronously();
    clearPendingDebounce();
    if (cloudReady) {
      await flushDirtyNow(false);
    }
    await signOutGoogle();
    setFeedback('Oturum kapatıldı.');
  }, [flushStudioProgressSynchronously, clearPendingDebounce, cloudReady, flushDirtyNow]);

  const handleYouTubeTokenExpired = useCallback(() => {
    clearYouTubeAccessToken();
    setYouTubeAccessToken(null);
  }, []);

  const handleManualSyncNow = useCallback(async () => {
    if (!googleUser) return;
    clearPendingDebounce();
    if (!cloudReady) {
      await loadFromFirebase(googleUser.uid, true);
      return;
    }
    syncCoordinatorRef.current?.markNeedsRemoteCheck();
    await flushDirtyNow(true);
  }, [googleUser, cloudReady, clearPendingDebounce, loadFromFirebase, flushDirtyNow]);

  const handleReloadFromCloud = useCallback(() => {
    if (!googleUser) return;
    clearPendingDebounce();
    void loadFromFirebase(googleUser.uid, true);
  }, [googleUser, clearPendingDebounce, loadFromFirebase]);

  const handleRebuildStudySummaryFromFirebase = useCallback(async () => {
    if (rebuildingSummary) return;
    setRebuildingSummary(true);
    try {
      const uid = googleUserRef.current?.uid;
      if (!uid) {
        setState((prev) => ({
          ...prev,
          dailyLog: rebuildDailyLogFromCourses(prev.courses),
        }));
        setFeedback('Çalışma özeti ders verilerinden yeniden oluşturuldu.');
        return;
      }

      clearPendingDebounce();
      setCloudError(null);
      const snapshot = await loadUserCloudSnapshot(uid, 'server');
      if (activeSyncUidRef.current !== uid) return;

      if (snapshot.status === 'corrupted') {
        setCloudStatus('error');
        setCloudError(snapshot.reason);
        return;
      }

      if (snapshot.status === 'empty') {
        const empty = createEmptySafeState();
        syncCoordinatorRef.current?.setBaseline(
          empty,
          {
            hasProfileDoc: false,
            knownCourseIds: new Set<string>(),
          },
          null
        );
        stateRef.current = empty;
        setState(empty);
        setCloudReady(true);
        setCloudStatus(navigator.onLine ? 'synced' : 'offline');
        setFeedback('Çalışma özeti sıfırlandı.');
        return;
      }

      const rebuiltDailyLog = rebuildDailyLogFromCourses(snapshot.state.courses);
      const nextState: StudyAppState = {
        ...snapshot.state,
        dailyLog: rebuiltDailyLog,
      };

      syncCoordinatorRef.current?.setBaseline(
        snapshot.state,
        {
          hasProfileDoc: snapshot.hasProfileDoc,
          knownCourseIds: new Set(snapshot.knownCourseIds),
        },
        snapshot.updatedAtIso
      );
      stateRef.current = nextState;
      setState(nextState);
      setCloudReady(true);
      setCloudLastSyncedAt(snapshot.updatedAtIso ?? new Date().toISOString());

      await syncCoordinatorRef.current?.flushNow(false);
      setFeedback('Çalışma özeti ders verilerinden yeniden oluşturuldu ve güncellendi.');
    } catch (err) {
      setFeedback(formatFirestoreErrorTurkish(err, 'Çalışma özetini yeniden oluşturma'));
    } finally {
      setRebuildingSummary(false);
    }
  }, [rebuildingSummary, clearPendingDebounce]);

  const applyRestoredBackup = useCallback((parsed: ParseBackupSuccess) => {
    toggleUndoStoreRef.current.clear();
    setCheckedSegmentsToday([]);
    setCourseTodayMinutesState({ dateIso: getTodayIso(), byCourse: {} });
    setRecentWatchedHistory([]);
    writeRecentWatchedHistory([]);
    stateRef.current = parsed.state;
    setState(parsed.state);
    setActiveVideoId(null);
    setActiveView('home');
    setAddModalOpen(false);
    setTrashModalOpen(false);
    setSettingsOpen(false);
    setSidebarOpen(false);
    setExamCounterOpen(false);
    setPomodoroOpen(false);
    const skippedNote =
      parsed.stats.skippedCourses > 0
        ? ` (${parsed.stats.skippedCourses} geçersiz kayıt atlandı)`
        : '';
    setFeedback(
      `Yedek geri yüklendi: ${parsed.stats.activeCourses} aktif ders, ${parsed.stats.totalVideos} video.${skippedNote}`
    );
  }, []);

  const handleExportBackup = useCallback(() => {
    try {
      const json = serializeBackupJson(stateRef.current);
      const filename = buildBackupFilename(getTodayIso());
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFeedback(`JSON yedeği indirildi (${filename}).`);
    } catch {
      setFeedback('JSON yedek dosyası oluşturulamadı. Tekrar dene.');
    }
  }, []);

  const handleSelectBackupFile = useCallback(
    async (file: File) => {
      setIsRestoringBackup(true);
      try {
        if (file.size > MAX_BACKUP_FILE_BYTES) {
          setFeedback('Yedek dosyası 10 MB sınırını aşıyor. Geçerli bir DersRotası yedeği seç.');
          return;
        }
        const text = await file.text();
        const parsed = parseBackupJson(text);
        if (!parsed.ok) {
          setFeedback(parsed.error);
          return;
        }
        const current = stateRef.current;
        const hasExistingData =
          current.courses.length > 0 || Object.keys(current.dailyLog).length > 0;
        if (!hasExistingData) {
          applyRestoredBackup(parsed);
          return;
        }
        setPendingConfirm({
          kind: 'restore-backup',
          parsed,
          fileName: file.name || 'yedek.json',
        });
      } catch {
        setFeedback('Yedek dosyası okunurken bir hata oluştu.');
      } finally {
        setIsRestoringBackup(false);
      }
    },
    [applyRestoredBackup]
  );

  const handleToggleCompleteInCourse = useCallback(
    (courseId: string, videoId: string, segment?: VideoToggleSegment) => {
      const today = getTodayIso();
      const prevState = stateRef.current;
      const prevCourse = prevState.courses.find((c) => c.id === courseId);
      const prevVideo = prevCourse?.videos.find((v) => v.id === videoId);
      const nextState = applyToggleVideoComplete(
        prevState,
        courseId,
        videoId,
        today,
        segment,
        toggleUndoStoreRef.current
      );
      if (nextState === prevState) return;
      stateRef.current = nextState;
      setState(nextState);

      const prevTodayMins = prevState.dailyLog[today]?.minutes ?? 0;
      const nextTodayMins = nextState.dailyLog[today]?.minutes ?? 0;
      const todayDelta = nextTodayMins - prevTodayMins;
      if (todayDelta !== 0) {
        setCourseTodayMinutesState((prevSession) => {
          const base = prevSession.dateIso === today ? prevSession.byCourse : {};
          const nextCourseMins = Math.max(0, (base[courseId] ?? 0) + todayDelta);
          const nextByCourse = { ...base };
          if (nextCourseMins === 0) {
            delete nextByCourse[courseId];
          } else {
            nextByCourse[courseId] = nextCourseMins;
          }
          return { dateIso: today, byCourse: nextByCourse };
        });
      }

      const nextCourse = nextState.courses.find((c) => c.id === courseId);
      const nextVideo = nextCourse?.videos.find((v) => v.id === videoId);
      if (!nextVideo) return;

      const prevWatched = prevVideo ? prevVideo.watchedSeconds || 0 : 0;
      const segStart = segment ? Math.max(0, Math.round(segment.startSeconds)) : 0;
      const segEnd = segment ? Math.round(segment.endSeconds) : 0;

      if (
        segment &&
        !nextVideo.completed &&
        segEnd < nextVideo.durationSeconds &&
        nextVideo.watchedSeconds >= segEnd &&
        (!prevVideo || (!prevVideo.completed && prevWatched < segEnd))
      ) {
        // If user ticked a later split part (e.g. Part 2/3) before Part 1/3, cover from prevWatched so no hole appears
        const entryStart = prevWatched < segStart ? Math.max(0, Math.round(prevWatched)) : segStart;
        setCheckedSegmentsToday((prevEntries) => {
          const filtered = prevEntries.filter(
            (e) =>
              e.dateIso === today &&
              !(
                e.courseId === courseId &&
                e.videoId === videoId &&
                (Math.round(e.endSeconds) === segEnd ||
                  (e.startSeconds >= entryStart && e.endSeconds <= segEnd))
              )
          );
          return [
            ...filtered,
            {
              courseId,
              videoId,
              dateIso: today,
              startSeconds: entryStart,
              endSeconds: segEnd,
              ...(typeof segment.partIndex === 'number' ? { partIndex: segment.partIndex } : {}),
              ...(typeof segment.totalParts === 'number' ? { totalParts: segment.totalParts } : {}),
            },
          ];
        });
        markRecentlyWatched(courseId, videoId);
      } else if (
        segment &&
        segment.totalParts &&
        segment.totalParts > 1 &&
        nextVideo.completed &&
        nextVideo.completedAt === today &&
        segEnd >= nextVideo.durationSeconds
      ) {
        if (prevWatched >= segStart && segStart > 0) {
          // Final split part finished today after earlier part(s) were already watched/checked
          setCheckedSegmentsToday((prevEntries) => {
            const kept = prevEntries.filter((e) => {
              if (e.dateIso !== today) return false;
              if (e.courseId !== courseId || e.videoId !== videoId) return true;
              return e.endSeconds <= segStart;
            });
            return [
              ...kept,
              {
                courseId,
                videoId,
                dateIso: today,
                startSeconds: segStart,
                endSeconds: nextVideo.durationSeconds,
                ...(typeof segment.partIndex === 'number' ? { partIndex: segment.partIndex } : {}),
                ...(typeof segment.totalParts === 'number' ? { totalParts: segment.totalParts } : {}),
              },
            ];
          });
        } else {
          // User ticked final part directly from 0 (whole video done today)
          setCheckedSegmentsToday((prevEntries) =>
            prevEntries.filter(
              (e) => e.dateIso === today && !(e.courseId === courseId && e.videoId === videoId)
            )
          );
        }
      } else {
        setCheckedSegmentsToday((prevEntries) =>
          prevEntries.filter((e) => {
            if (e.dateIso !== today) return false;
            if (e.courseId !== courseId || e.videoId !== videoId) return true;
            if (nextVideo.completed) {
              return nextVideo.completedAt === today && e.endSeconds <= nextVideo.durationSeconds;
            }
            return (
              nextVideo.watchedSeconds >= e.endSeconds && e.endSeconds < nextVideo.durationSeconds
            );
          })
        );
      }
    },
    [markRecentlyWatched]
  );

  const handleToggleComplete = useCallback(
    (videoId: string, segment?: VideoToggleSegment) => {
      if (!activeCourseId) return;
      handleToggleCompleteInCourse(activeCourseId, videoId, segment);
    },
    [activeCourseId, handleToggleCompleteInCourse]
  );

  const handleToggleBookmark = useCallback(
    (videoId: string) => {
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) =>
          v.id === videoId ? { ...v, bookmarked: !v.bookmarked } : v
        ),
      }));
    },
    [updateActiveCourse]
  );

  const handleAddBookmark = useCallback(
    (videoId: string, timeSeconds: number, note: string) => {
      const clampedSec = Math.max(0, Math.round(timeSeconds));
      const nowIso = new Date().toISOString();
      const bmId = `bm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) =>
          v.id === videoId
            ? addVideoBookmark(v, clampedSec, note, bmId, nowIso)
            : v
        ),
      }));
      setFeedback(`${formatDurationClock(clampedSec)} anı işaretlendi.`);
    },
    [updateActiveCourse]
  );

  const handleUpdateBookmarkNote = useCallback(
    (videoId: string, bookmarkId: string, note: string) => {
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) =>
          v.id === videoId ? updateVideoBookmarkNote(v, bookmarkId, note) : v
        ),
      }));
      setFeedback('İşaret açıklaması güncellendi.');
    },
    [updateActiveCourse]
  );

  const handleDeleteBookmark = useCallback(
    (videoId: string, bookmarkId: string) => {
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) =>
          v.id === videoId ? deleteVideoBookmark(v, bookmarkId) : v
        ),
      }));
      setFeedback('İşaretli an kaldırıldı.');
    },
    [updateActiveCourse]
  );

  const handleUpdateWatchedSeconds = useCallback(
    (videoId: string, watchedSeconds: number, actualDurationSeconds?: number) => {
      if (!activeCourseId) return;
      const today = getTodayIso();
      const prevState = stateRef.current;
      const nextState = applyWatchedSecondsUpdate(
        prevState,
        activeCourseId,
        videoId,
        watchedSeconds,
        today,
        actualDurationSeconds
      );
      if (nextState === prevState) return;
      stateRef.current = nextState;
      setState(nextState);
      if (watchedSeconds > 0) {
        markRecentlyWatched(activeCourseId, videoId);
      }

      const prevTodayMins = prevState.dailyLog[today]?.minutes ?? 0;
      const nextTodayMins = nextState.dailyLog[today]?.minutes ?? 0;
      const todayDelta = nextTodayMins - prevTodayMins;
      if (todayDelta !== 0) {
        setCourseTodayMinutesState((prevSession) => {
          const base = prevSession.dateIso === today ? prevSession.byCourse : {};
          const nextCourseMins = Math.max(0, (base[activeCourseId] ?? 0) + todayDelta);
          const nextByCourse = { ...base };
          if (nextCourseMins === 0) {
            delete nextByCourse[activeCourseId];
          } else {
            nextByCourse[activeCourseId] = nextCourseMins;
          }
          return { dateIso: today, byCourse: nextByCourse };
        });
      }
    },
    [activeCourseId, markRecentlyWatched]
  );

  const handleRequestDeleteVideo = useCallback(
    (videoId: string) => {
      if (!activeCourseId) return;
      const course = stateRef.current.courses.find(
        (c) => !c.deletedAt && c.id === activeCourseId
      );
      const target = course?.videos.find((v) => v.id === videoId);
      if (!target) return;
      setPendingConfirm({ kind: 'delete-video', videoId, title: target.title });
    },
    [activeCourseId]
  );

  const handleConfirmDeleteVideo = useCallback(
    (videoId: string) => {
      if (!activeCourseId) return;
      setState((prev) => {
        const nextCourses = prev.courses.map((course) => {
          if (course.id !== activeCourseId) return course;
          const nextOverrides = { ...course.manualDayOverrides };
          delete nextOverrides[videoId];
          const nextVideos = course.videos.filter((v) => v.id !== videoId);
          const { lastWatchedVideoId, ...restCourse } = course;
          return {
            ...restCourse,
            videos: nextVideos,
            manualDayOverrides: nextOverrides,
            ...(lastWatchedVideoId && lastWatchedVideoId !== videoId
              ? { lastWatchedVideoId }
              : {}),
          };
        });
        const reconciled = reconcileDailyLogWithCourses(prev.dailyLog, nextCourses);
        return {
          ...prev,
          courses: nextCourses,
          dailyLog: reconciled.dailyLog,
        };
      });
      setActiveVideoId((prev) => (prev === videoId ? null : prev));
      setFeedback('Video listeden silindi.');
    },
    [activeCourseId]
  );

  const handleAddVideo = useCallback(
    (title: string, durationSeconds: number) => {
      const active = stateRef.current.courses.find((c) => c.id === stateRef.current.activeCourseId);
      if (active && active.videos.length >= MAX_VIDEOS_PER_COURSE) {
        setFeedback(`Bir derste en fazla ${MAX_VIDEOS_PER_COURSE} video saklanabilir.`);
        return;
      }
      updateActiveCourse((course) => {
        if (course.videos.length >= MAX_VIDEOS_PER_COURSE) return course;
        return {
          ...course,
          videos: [
            ...course.videos,
            {
              id: `v-${Date.now()}`,
              title,
              durationSeconds,
              watchedSeconds: 0,
              completed: false,
              notes: '',
            },
          ],
        };
      });
      setFeedback('Video listeye eklendi ve çizelge güncellendi.');
    },
    [updateActiveCourse]
  );

  const handleEditVideo = useCallback(
    (videoId: string, title: string, durationSeconds: number) => {
      const cleanedTitle = title.trim().slice(0, 160);
      const clampedDuration = Math.max(30, Math.round(durationSeconds));
      if (!cleanedTitle) return;
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) => {
          if (v.id !== videoId) return v;
          const nextWatched = v.completed
            ? clampedDuration
            : Math.min(clampedDuration, Math.max(0, v.watchedSeconds));
          return {
            ...v,
            title: cleanedTitle,
            durationSeconds: clampedDuration,
            watchedSeconds: nextWatched,
          };
        }),
      }));
      setFeedback('Video bilgileri güncellendi.');
    },
    [updateActiveCourse]
  );

  const handleUpdatePlan = useCallback(
    (patch: Partial<StudyPlanSettings>, notifyMessage?: string) => {
      updateActiveCourse((course) => ({
        ...course,
        plan: { ...course.plan, ...patch },
      }));
      if (notifyMessage) {
        setFeedback(notifyMessage);
      }
    },
    [updateActiveCourse]
  );

  const handleUpdatePlaybackSpeed = useCallback(
    (speed: number) => {
      handleUpdatePlan({ playbackSpeed: speed });
    },
    [handleUpdatePlan]
  );

  const handleMoveVideoToDate = useCallback(
    (videoId: string, newDateIso: string) => {
      updateActiveCourse((course) => ({
        ...course,
        manualDayOverrides: {
          ...course.manualDayOverrides,
          [videoId]: newDateIso,
        },
      }));
    },
    [updateActiveCourse]
  );

  const handleClearManualOverrides = useCallback(() => {
    updateActiveCourse((course) => ({
      ...course,
      manualDayOverrides: {},
    }));
    setFeedback('Çizelge otomatik olarak yeniden sıralandı.');
  }, [updateActiveCourse]);

  const handleReplanOverdueCourse = useCallback(() => {
    if (!activeCourseId) return;
    const today = getTodayIso();
    const activeList = stateRef.current.courses.filter((c) => !c.deletedAt);
    const opts = scopeScheduleOptionsForCourse(
      activeList,
      activeCourseId,
      today,
      scheduleOptionsRef.current
    );
    const target = stateRef.current.courses.find((c) => c.id === activeCourseId);
    if (!target || replanOverdueCourse(target, today, opts) === target) return;

    setState((prev) => ({
      ...prev,
      courses: prev.courses.map((course) =>
        course.id === activeCourseId ? replanOverdueCourse(course, today, opts) : course
      ),
    }));
    setFeedback('Gecikmiş videolar bugünden itibaren yeniden planlandı.');
  }, [activeCourseId]);

  const handleReplanAllOverdue = useCallback(() => {
    const today = getTodayIso();
    const activeList = stateRef.current.courses.filter((c) => !c.deletedAt);
    const baseOpts = scheduleOptionsRef.current;
    const changedCount = activeList.filter((c) => {
      const scoped = scopeScheduleOptionsForCourse(activeList, c.id, today, baseOpts);
      return replanOverdueCourse(c, today, scoped) !== c;
    }).length;
    if (changedCount === 0) return;

    setState((prev) => ({
      ...prev,
      courses: prev.courses.map((c) => {
        if (c.deletedAt) return c;
        const scoped = scopeScheduleOptionsForCourse(activeList, c.id, today, baseOpts);
        return replanOverdueCourse(c, today, scoped);
      }),
    }));
    setFeedback(
      changedCount === 1
        ? 'Gecikmiş videolar bugünden itibaren yeniden planlandı.'
        : `${changedCount} dersteki gecikmiş videolar bugünden itibaren yeniden planlandı.`
    );
  }, []);

  const handleSelectVideoInStudio = useCallback(
    (videoId: string) => {
      setStudioSeekRequest(null);
      setActiveVideoId(videoId);
      if (activeCourseId) {
        markRecentlyWatched(activeCourseId, videoId);
      }
      updateActiveCourse((course) => {
        if (course.lastWatchedVideoId === videoId) return course;
        if (!course.videos.some((v) => v.id === videoId)) return course;
        return { ...course, lastWatchedVideoId: videoId };
      });
    },
    [activeCourseId, markRecentlyWatched, updateActiveCourse]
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
      updateActiveCourse((course) => {
        if (course.lastWatchedVideoId === videoId) return course;
        if (!course.videos.some((v) => v.id === videoId)) return course;
        return { ...course, lastWatchedVideoId: videoId };
      });
    },
    [activeCourseId, markRecentlyWatched, updateActiveCourse]
  );

  const handleCreateCourse = useCallback((course: CoursePlaylist) => {
    if (stateRef.current.courses.length >= 50) {
      setFeedback('En fazla 50 oynatma listesi saklanabilir. Çöp kutusunu boşaltıp tekrar dene.');
      return;
    }
    setState((prev) => {
      if (prev.courses.length >= 50) return prev;
      return {
        ...prev,
        courses: [course, ...prev.courses],
        activeCourseId: course.id,
      };
    });
    const isFree = course.plan.goalMode === 'free';
    setActiveVideoId(course.videos[0]?.id ?? null);
    setActiveView(isFree ? 'videos' : 'schedule');
    setFeedback(
      isFree
        ? `"${course.title}" serbest çalışma listesi olarak eklendi.`
        : `"${course.title}" için çalışma çizelgesi oluşturuldu.`
    );
  }, []);

  const handleRenameCourse = useCallback((courseId: string, newTitle: string) => {
    const cleaned = newTitle.trim().slice(0, 120);
    if (!cleaned) return;
    setState((prev) => ({
      ...prev,
      courses: prev.courses.map((c) => (c.id === courseId ? { ...c, title: cleaned } : c)),
    }));
    setFeedback('Oynatma listesi adı güncellendi.');
  }, []);

  const handleMoveCourse = useCallback(
    (courseId: string, direction: 'up' | 'down', scopeIds: string[]) => {
      setState((prev) => {
        const nextCourses = moveCourseInList(prev.courses, courseId, direction, scopeIds);
        if (nextCourses === prev.courses) return prev;
        return {
          ...prev,
          courses: nextCourses,
        };
      });
    },
    []
  );

  const handleUpdateCourseCategory = useCallback((courseId: string, newCategory: string) => {
    const cleaned = normalizeCourseCategory(newCategory);
    setState((prev) => {
      const target = prev.courses.find((c) => c.id === courseId);
      if (!target || normalizeCourseCategory(target.category) === cleaned) return prev;
      const hasCategory = prev.categories.some(
        (c) => c.toLocaleLowerCase('tr-TR') === cleaned.toLocaleLowerCase('tr-TR')
      );
      return {
        ...prev,
        categories:
          hasCategory || prev.categories.length >= 30
            ? prev.categories
            : [...prev.categories, cleaned],
        courses: prev.courses.map((c) =>
          c.id === courseId ? { ...c, category: cleaned } : c
        ),
      };
    });
    setFeedback(`Liste kategorisi "${cleaned}" olarak güncellendi.`);
  }, []);

  const handleRequestDeleteCourse = useCallback((courseId: string) => {
    const target = stateRef.current.courses.find((c) => !c.deletedAt && c.id === courseId);
    if (!target) return;
    setSidebarOpen(false);
    setPendingConfirm({ kind: 'trash-course', course: target });
  }, []);

  const handleSyncCourseFromYouTube = useCallback(
    async (courseId: string) => {
      if (syncingCourseIdRef.current) return;
      const target = stateRef.current.courses.find((c) => !c.deletedAt && c.id === courseId);
      if (!target) return;

      const playlistId = getSyncableYouTubePlaylistId(target);
      if (!playlistId) {
        setFeedback('Bu liste YouTube oynatma listesi bağlantısına sahip değil.');
        return;
      }

      syncingCourseIdRef.current = courseId;
      setSyncingCourseId(courseId);

      try {
        let fetchedVideos: FetchedSyncVideo[] | null = null;
        let fetchedTitle: string | undefined;
        let fetchedChannel: string | undefined;

        // 1. If YouTube OAuth token is active, try YouTube Data API v3 first (supports Katıl / private lists)
        if (youtubeAccessToken) {
          try {
            const authData = await fetchAuthenticatedYouTubePlaylist(
              playlistId,
              youtubeAccessToken
            );
            fetchedVideos = authData.videos;
            fetchedTitle = authData.title;
            fetchedChannel = authData.channel;
          } catch (err) {
            if (err instanceof YouTubeAuthError && err.status === 401) {
              handleYouTubeTokenExpired();
              if (!auth.currentUser) {
                setFeedback(
                  'YouTube erişim süresi doldu. Yeni Liste Ekle penceresinden YouTube bağlantını yenileyebilirsin.'
                );
                return;
              }
            }
            // Fall through to public backend route when signed in
          }
        }

        // 2. Fallback to guest demo or authenticated backend route
        if (!fetchedVideos) {
          const currentUser = auth.currentUser;
          if (!currentUser) {
            if (isGuestMode) {
              const sample = getGuestSamplePlaylist();
              if (playlistId === sample.playlistId) {
                fetchedVideos = sample.videos;
                fetchedTitle = sample.title;
                fetchedChannel = sample.channel;
              } else {
                setFeedback(
                  'Misafir modunda gerçek YouTube listeleri taranamaz. Google hesabınla giriş yaparak listelerini güncelleyebilirsin.'
                );
                return;
              }
            } else {
              setFeedback('Listeyi YouTube\'dan güncellemek için Google hesabınla giriş yap.');
              return;
            }
          } else {
            const requestUrl =
              target.sourceUrl?.trim() ||
              `https://www.youtube.com/playlist?list=${playlistId}`;
            let idToken = await currentUser.getIdToken();
            let res = await fetch('/api/playlist', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({ url: requestUrl }),
            });

            if (res.status === 401) {
              idToken = await currentUser.getIdToken(true);
              res = await fetch('/api/playlist', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({ url: requestUrl }),
              });
            }

            const data = (await res.json().catch(() => null)) as {
              title?: string;
              playlistTitle?: string;
              channel?: string;
              videos?: FetchedSyncVideo[];
              error?: string;
            } | null;

            if (!res.ok || !data || !Array.isArray(data.videos)) {
              const baseErr = data?.error || 'YouTube listesi güncellenemedi.';
              setFeedback(
                res.status === 401 || res.status === 403 || res.status === 429
                  ? baseErr
                  : `${baseErr} Gizli veya Katıl listesi ise YouTube erişimini açarak tekrar dene.`
              );
              return;
            }

            fetchedVideos = data.videos;
            fetchedTitle = data.title ?? data.playlistTitle;
            fetchedChannel = data.channel;
          }
        }

        const latestCourse = stateRef.current.courses.find(
          (c) => !c.deletedAt && c.id === courseId
        );
        if (!latestCourse) return;

        const merged = mergeFetchedPlaylistVideos(latestCourse, fetchedVideos, {
          playlistTitle: fetchedTitle,
          channel: fetchedChannel,
          cleanTitles: true,
        });

        if (merged.addedCount > 0) {
          setState((prev) => ({
            ...prev,
            courses: prev.courses.map((c) => (c.id === courseId ? merged.nextCourse : c)),
          }));
          if (merged.skippedDueToCap > 0) {
            setFeedback(
              `"${latestCourse.title}" listesine ${merged.addedCount} yeni video eklendi (liste ${MAX_VIDEOS_PER_COURSE} video sınırına ulaştığı için ${merged.skippedDueToCap} video eklenmedi).`
            );
          } else {
            setFeedback(
              `"${latestCourse.title}" listesine ${merged.addedCount} yeni video eklendi.`
            );
          }
        } else if (merged.skippedDueToCap > 0) {
          setFeedback(
            `"${latestCourse.title}" zaten ${MAX_VIDEOS_PER_COURSE} video sınırında; yeni video eklenemedi.`
          );
        } else {
          setFeedback(`"${latestCourse.title}" zaten güncel; yeni video bulunamadı.`);
        }
      } catch {
        setFeedback('YouTube bağlantısı kurulamadı. İnternet bağlantını kontrol edip tekrar dene.');
      } finally {
        syncingCourseIdRef.current = null;
        setSyncingCourseId(null);
      }
    },
    [handleYouTubeTokenExpired, isGuestMode, youtubeAccessToken]
  );

  const handleConfirmTrashCourse = useCallback(
    (courseId: string) => {
      const deletedAt = new Date().toISOString();
      setState((prev) => {
        const updated = prev.courses.map((c) => (c.id === courseId ? { ...c, deletedAt } : c));
        const remainingActive = updated.filter((c) => !c.deletedAt);
        const reconciled = reconcileDailyLogWithCourses(prev.dailyLog, updated);
        return {
          ...prev,
          courses: updated,
          dailyLog: reconciled.dailyLog,
          activeCourseId:
            prev.activeCourseId === courseId ? remainingActive[0]?.id ?? null : prev.activeCourseId,
        };
      });
      if (activeCourse?.id === courseId) {
        setActiveVideoId(null);
      }
      setFeedback('Oynatma listesi çöp kutusuna taşındı.');
    },
    [activeCourse?.id]
  );

  const handleRestoreCourse = useCallback((courseId: string) => {
    setState((prev) => {
      const updated: CoursePlaylist[] = prev.courses.map((c) => {
        if (c.id !== courseId) return c;
        const { deletedAt: _removed, ...rest } = c;
        return rest;
      });
      const hasCurrentActive = updated.some((c) => !c.deletedAt && c.id === prev.activeCourseId);
      const reconciled = reconcileDailyLogWithCourses(prev.dailyLog, updated);
      return {
        ...prev,
        courses: updated,
        dailyLog: reconciled.dailyLog,
        activeCourseId: hasCurrentActive ? prev.activeCourseId : courseId,
      };
    });
    setFeedback('Oynatma listesi çöp kutusundan geri yüklendi.');
  }, []);

  const handleConfirmPermanentDeleteCourse = useCallback((courseId: string) => {
    setState((prev) => ({
      ...prev,
      courses: prev.courses.filter((c) => c.id !== courseId),
    }));
    setFeedback('Oynatma listesi kalıcı olarak silindi.');
  }, []);

  const handleConfirmEmptyTrash = useCallback(() => {
    setState((prev) => ({
      ...prev,
      courses: prev.courses.filter((c) => !c.deletedAt),
    }));
    setTrashModalOpen(false);
    setFeedback('Çöp kutusu boşaltıldı.');
  }, []);

  const handleExecutePendingConfirm = useCallback(() => {
    if (!pendingConfirm) return;
    const action = pendingConfirm;
    setPendingConfirm(null);
    switch (action.kind) {
      case 'trash-course':
        handleConfirmTrashCourse(action.course.id);
        break;
      case 'permanent-delete-course':
        handleConfirmPermanentDeleteCourse(action.course.id);
        break;
      case 'empty-trash':
        handleConfirmEmptyTrash();
        break;
      case 'delete-video':
        handleConfirmDeleteVideo(action.videoId);
        break;
      case 'restore-backup':
        applyRestoredBackup(action.parsed);
        break;
    }
  }, [
    pendingConfirm,
    handleConfirmTrashCourse,
    handleConfirmPermanentDeleteCourse,
    handleConfirmEmptyTrash,
    handleConfirmDeleteVideo,
    applyRestoredBackup,
  ]);

  const confirmDialogConfig = useMemo(() => {
    if (!pendingConfirm) return null;
    switch (pendingConfirm.kind) {
      case 'trash-course':
        return {
          title: 'Oynatma listesi çöp kutusuna taşınsın mı?',
          description: `"${pendingConfirm.course.title}" (${pendingConfirm.course.videos.length} video) çöp kutusuna taşınacak. İstediğin zaman çöp kutusundan geri yükleyebilirsin.`,
          confirmLabel: 'Çöp Kutusuna Taşı',
          tone: 'warning' as const,
        };
      case 'permanent-delete-course':
        return {
          title: 'Oynatma listesi kalıcı olarak silinsin mi?',
          description: `"${pendingConfirm.course.title}" ve içindeki ${pendingConfirm.course.videos.length} video kalıcı olarak silinecek. Bu işlem geri alınamaz.`,
          confirmLabel: 'Kalıcı Olarak Sil',
          tone: 'danger' as const,
        };
      case 'empty-trash':
        return {
          title: 'Çöp kutusu boşaltılsın mı?',
          description: `Çöp kutusundaki ${pendingConfirm.count} oynatma listesi kalıcı olarak silinecek. Bu işlem geri alınamaz.`,
          confirmLabel: 'Tümünü Kalıcı Sil',
          tone: 'danger' as const,
        };
      case 'delete-video':
        return {
          title: 'Video listeden silinsin mi?',
          description: `"${pendingConfirm.title}" videosu listeden kaldırılacak. Çalışma çizelgesi kalan videolara göre güncellenir.`,
          confirmLabel: 'Videoyu Sil',
          tone: 'danger' as const,
        };
      case 'restore-backup':
        return {
          title: 'JSON yedeği geri yüklensin mi?',
          description: `"${pendingConfirm.fileName}" dosyasından ${pendingConfirm.parsed.stats.activeCourses} aktif ders${
            pendingConfirm.parsed.stats.trashedCourses > 0
              ? `, ${pendingConfirm.parsed.stats.trashedCourses} çöp kutusu dersi`
              : ''
          } (${pendingConfirm.parsed.stats.totalVideos} video) ve ${pendingConfirm.parsed.stats.dailyLogDays} günlük kayıt yüklenecek. Mevcut çalışma verilerinin yerini alacak.`,
          confirmLabel: 'Yedeği Geri Yükle',
          tone: 'warning' as const,
        };
    }
  }, [pendingConfirm]);

  const handleAddCategory = useCallback((rawName: string): string | null => {
    const cleaned = rawName.trim().slice(0, 40);
    if (!cleaned) return null;
    const key = cleaned.toLocaleLowerCase('tr-TR');
    const exists = stateRef.current.categories.some((c) => c.toLocaleLowerCase('tr-TR') === key);
    if (exists) return null;
    if (stateRef.current.categories.length >= 30) {
      setFeedback('En fazla 30 kategori eklenebilir.');
      return null;
    }
    setState((prev) => {
      if (prev.categories.length >= 30) return prev;
      if (prev.categories.some((c) => c.toLocaleLowerCase('tr-TR') === key)) return prev;
      return {
        ...prev,
        categories: [...prev.categories, cleaned],
      };
    });
    setFeedback(`"${cleaned}" kategorisi eklendi.`);
    return cleaned;
  }, []);

  const handleDeleteCategory = useCallback((name: string) => {
    setState((prev) => {
      if (prev.categories.length <= 1) return prev;
      const nextCategories = prev.categories.filter((c) => c !== name);
      if (nextCategories.length === prev.categories.length) return prev;
      const fallbackCategory = nextCategories.includes('Genel') ? 'Genel' : nextCategories[0];
      return {
        ...prev,
        categories: nextCategories,
        courses: prev.courses.map((c) =>
          c.category === name ? { ...c, category: fallbackCategory } : c
        ),
      };
    });
    setFeedback(`"${name}" kategorisi silindi.`);
  }, []);

  const handleUpdateExamTargets = useCallback((nextTargets: ExamTarget[]) => {
    setState((prev) => ({
      ...prev,
      examTargets: nextTargets,
    }));
  }, []);

  const handleLogStudyMinutes = useCallback((minutes: number) => {
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    const today = getTodayIso();
    const prevState = stateRef.current;
    const targetCourseId = prevState.activeCourseId;
    const nextState = applyStudyMinutesLog(prevState, minutes, today, targetCourseId);
    if (nextState === prevState) return;
    stateRef.current = nextState;
    setState(nextState);

    const delta = (nextState.dailyLog[today]?.minutes ?? 0) - (prevState.dailyLog[today]?.minutes ?? 0);
    if (delta > 0 && targetCourseId) {
      setCourseTodayMinutesState((prevSession) => {
        const base = prevSession.dateIso === today ? prevSession.byCourse : {};
        return {
          dateIso: today,
          byCourse: {
            ...base,
            [targetCourseId]: (base[targetCourseId] ?? 0) + delta,
          },
        };
      });
    }
  }, []);

  const pomodoroTimer = usePomodoroTimer({
    onLogStudyMinutes: handleLogStudyMinutes,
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

  const handleSelectCourse = useCallback(
    (id: string) => {
      flushStudioProgressSynchronously();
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
    [flushStudioProgressSynchronously]
  );

  const handleSelectView = useCallback(
    (view: ActiveView) => {
      if (view !== 'studio') {
        flushStudioProgressSynchronously();
      }
      setActiveView(view);
    },
    [flushStudioProgressSynchronously]
  );

  const handleOpenSettings = useCallback(
    (section: SettingsSectionId = 'account', opener?: HTMLElement | null) => {
      if (opener) {
        lastSettingsOpenerRef.current = opener;
      } else if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        lastSettingsOpenerRef.current = document.activeElement;
      }
      setAddModalOpen(false);
      setTrashModalOpen(false);
      setPomodoroOpen(false);
      setExamCounterOpen(false);
      setSidebarOpen(false);
      setPendingConfirm(null);
      setSettingsInitialSection(section);
      setSettingsOpenNonce((n) => n + 1);
      setSettingsMountedOnce(true);
      setSettingsOpen(true);
    },
    []
  );

  const handleOpenSettingsFromSidebar = useCallback(
    (opener?: HTMLElement | null) => {
      handleOpenSettings('account', opener);
    },
    [handleOpenSettings]
  );

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const handleRestoreSettingsFocus = useCallback(() => {
    const gearBtn = sidebarSettingsBtnRef.current;
    if (gearBtn && gearBtn.isConnected && gearBtn.offsetParent !== null) {
      gearBtn.focus();
      return;
    }
    const fallback = lastSettingsOpenerRef.current;
    if (fallback && fallback.isConnected && fallback.offsetParent !== null) {
      fallback.focus();
      return;
    }
    const toggleBtn = sidebarToggleBtnRef.current;
    if (toggleBtn && toggleBtn.isConnected && toggleBtn.offsetParent !== null) {
      toggleBtn.focus();
    }
  }, []);

  const handleOpenSidebar = useCallback(() => {
    setSettingsOpen(false);
    setAddModalOpen(false);
    setTrashModalOpen(false);
    setPomodoroOpen(false);
    setExamCounterOpen(false);
    setSidebarOpen(true);
  }, []);

  const handleCloseSidebar = useCallback(() => {
    setSidebarOpen(false);
  }, []);

  const handleOpenPomodoro = useCallback(() => {
    setSettingsOpen(false);
    setAddModalOpen(false);
    setTrashModalOpen(false);
    setExamCounterOpen(false);
    setSidebarOpen(false);
    setPomodoroOpen(true);
  }, []);

  const handleClosePomodoro = useCallback(() => {
    setPomodoroOpen(false);
  }, []);

  const handleOpenExamCounter = useCallback(() => {
    setSettingsOpen(false);
    setAddModalOpen(false);
    setTrashModalOpen(false);
    setPomodoroOpen(false);
    setSidebarOpen(false);
    setExamCounterOpen(true);
  }, []);

  const handleCloseExamCounter = useCallback(() => {
    setExamCounterOpen(false);
  }, []);

  const handleSelectCourseView = useCallback(
    (
      id: string,
      view: 'schedule' | 'videos' | 'studio',
      videoId?: string,
      startSeconds?: number
    ) => {
      flushStudioProgressSynchronously();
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
    [flushStudioProgressSynchronously, markRecentlyWatched]
  );

  const handleOpenVideoInStudioFromPomodoro = useCallback(
    (courseId: string, videoId: string) => {
      setPomodoroOpen(false);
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
      pomodoroTimer.startVideo(
        { courseId: course.id, videoId: video.id },
        totalSeconds
      );
      setFeedback(`"${video.title}" için Odak Sayacı başlatıldı.`);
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

  const handleToggleSidebarAutoHide = useCallback(() => {
    setSidebarAutoHideSettings((prev) => {
      const next: SidebarAutoHideSettings = { ...prev, enabled: !prev.enabled };
      writeSidebarAutoHideSettings(next);
      return next;
    });
  }, []);

  const handleSelectSidebarAutoHideDelay = useCallback(
    (delaySeconds: SidebarAutoHideDelaySeconds) => {
      setSidebarAutoHideSettings((prev) => {
        if (prev.delaySeconds === delaySeconds) return prev;
        const next: SidebarAutoHideSettings = { ...prev, delaySeconds };
        writeSidebarAutoHideSettings(next);
        return next;
      });
    },
    []
  );

  const effectiveSidebarAutoCloseDelayMs = getEffectiveSidebarAutoCloseDelayMs(
    activeView,
    sidebarAutoHideSettings.delaySeconds
  );
  const hasBlockingOverlay = Boolean(
    settingsOpen ||
      addModalOpen ||
      trashModalOpen ||
      pomodoroOpen ||
      examCounterOpen ||
      pendingConfirm
  );

  const handleEnterGoogleAuth = useCallback(() => {
    void handleGoogleSignIn();
  }, [handleGoogleSignIn]);
  const handleOpenTrash = useCallback(() => {
    setSettingsOpen(false);
    setAddModalOpen(false);
    setPomodoroOpen(false);
    setExamCounterOpen(false);
    setSidebarOpen(false);
    setTrashModalOpen(true);
  }, []);
  const handleCloseTrash = useCallback(() => {
    if (!pendingConfirm) setTrashModalOpen(false);
  }, [pendingConfirm]);
  const handleRequestPermanentDelete = useCallback((course: CoursePlaylist) => {
    setPendingConfirm({ kind: 'permanent-delete-course', course });
  }, []);
  const handleRequestEmptyTrash = useCallback(() => {
    setPendingConfirm({ kind: 'empty-trash', count: trashedCourses.length });
  }, [trashedCourses.length]);
  const handleOpenAddModal = useCallback(() => {
    setSettingsOpen(false);
    setTrashModalOpen(false);
    setPomodoroOpen(false);
    setExamCounterOpen(false);
    setSidebarOpen(false);
    setAddModalOpen(true);
  }, []);
  const handleCloseAddModal = useCallback(() => setAddModalOpen(false), []);
  const handleOpenVideosView = useCallback(() => setActiveView('videos'), []);
  const handleCancelConfirm = useCallback(() => setPendingConfirm(null), []);

  // Auth restoring state — seamless continuation of pre-hydration PWA splash
  if (!authInitialized) {
    return <AppSplashScreen statusText="Oturum doğrulanıyor..." />;
  }

  // Theme-consistent Sign-In Screen (matches main app layout, palette & typography)
  if (!googleUser && !isGuestMode) {
    return (
      <div className="min-h-screen flex flex-col bg-page text-ink">
        {/* Top Utility Header matching workspace header */}
        <header className="h-16 flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 bg-surface/95 border-b border-line shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/favicon.svg"
              alt="DersRotası"
              className="h-7 w-7 rounded-lg shrink-0 object-cover shadow-xs"
            />
            <span className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap">
              DersRotası
            </span>
          </div>

          <div className="flex items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={state.theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 text-xs font-medium text-ink hover:bg-surface-hover dark:hover:bg-line transition-colors"
            >
              {state.theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  <span className="hidden sm:inline">Açık Tema</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span className="hidden sm:inline">Koyu Tema</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Main 2-Column Editorial Auth Workspace */}
        <main className="flex-1 flex items-center justify-center px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
          <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            {/* Left: Value Proposition & 3 Key Features */}
            <section className="lg:col-span-7 space-y-7">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-primary dark:text-accent">
                  Video Ders Planlayıcı · Bulut Eşitlemeli
                </p>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink leading-tight [text-wrap:balance]">
                  YouTube oynatma listelerini kişisel ders programına dönüştür.
                </h1>
                <p className="text-sm sm:text-base text-ink-body leading-relaxed max-w-xl">
                  Günlük çalışma süreni ve izleme hızını belirle; DersRotası tüm derslerini günlere dağıtsın, ilerlemeni Google hesabınla bulutta güvenle saklasın.
                </p>
              </div>

              <ul className="divide-y divide-line-strong dark:divide-line border-y border-line-strong dark:border-line">
                <li className="py-4 flex items-start gap-3.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/35 dark:bg-primary/15 text-primary dark:text-accent mt-0.5">
                    <CalendarDays className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="space-y-0.5">
                    <h2 className="text-sm font-semibold text-ink">
                      Otomatik Çalışma Çizelgesi
                    </h2>
                    <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                      Seçtiğin çalışma günleri ve günlük dakika bütçene göre videoları dengeli biçimde günlere böler.
                    </p>
                  </div>
                </li>
                <li className="py-4 flex items-start gap-3.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-sky/20 dark:bg-primary/15 text-primary mt-0.5">
                    <BarChart3 className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="space-y-0.5">
                    <h2 className="text-sm font-semibold text-ink">
                      Her Liste İçin Ayrı İstatistikler
                    </h2>
                    <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                      Her oynatma listesi için tamamlanma yüzdesini, kalan süreyi, tahmini bitiş tarihini ve serini takip et.
                    </p>
                  </div>
                </li>
                <li className="py-4 flex items-start gap-3.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/35 dark:bg-primary/15 text-primary dark:text-accent mt-0.5">
                    <MonitorPlay className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="space-y-0.5">
                    <h2 className="text-sm font-semibold text-ink">
                      Odaklanmış Çalışma Ortamı
                    </h2>
                    <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                      Dikkatin dağılmadan video izle, oynatma hızını ve ilerlemeni anlık takip et; tüm verilerin her cihazdan erişilebilir kalsın.
                    </p>
                  </div>
                </li>
              </ul>
            </section>

            {/* Right: Sign-In Card */}
            <section className="lg:col-span-5">
              <div className="rounded-xl border border-line-strong dark:border-line bg-surface p-6 sm:p-8 shadow-sm space-y-6">
                <div className="flex items-center gap-3">
                  <img
                    src="/favicon.svg"
                    alt=""
                    aria-hidden="true"
                    className="h-10 w-10 rounded-xl shrink-0 shadow-xs"
                  />
                  <div>
                    <h2 className="font-display text-xl font-bold tracking-tight text-ink">
                      Oturum Aç
                    </h2>
                    <p className="text-xs sm:text-sm text-ink-muted">
                      Verilerin Google hesabınla bulutta saklanır
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <GoogleSignInButton
                    loading={googleAuthLoading}
                    label="Google ile Giriş Yap"
                    onClick={() => {
                      void handleGoogleSignIn();
                    }}
                    className="w-full"
                  />

                  <div className="relative flex items-center py-0.5">
                    <span className="flex-1 border-t border-line" />
                    <span className="px-3 text-[11px] font-medium text-ink-muted">
                      veya
                    </span>
                    <span className="flex-1 border-t border-line" />
                  </div>

                  <button
                    type="button"
                    data-testid="guest-mode-btn"
                    onClick={handleEnterGuestMode}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface hover:bg-surface-hover dark:bg-surface-hover dark:hover:bg-line px-4 py-2 text-xs sm:text-sm font-semibold text-ink transition-colors whitespace-nowrap"
                  >
                    <UserRound className="h-4 w-4 text-primary dark:text-accent shrink-0" aria-hidden="true" />
                    <span>Misafir Olarak Devam Et</span>
                  </button>
                </div>

                <p className="text-xs sm:text-sm text-ink-muted leading-relaxed text-center">
                  Bulut eşitleme için Google hesabınla giriş yapabilir ya da hesap açmadan örnek derslerle misafir modunda test edebilirsin.
                </p>

                {feedback && (
                  <p role="status" className="text-xs font-medium text-center text-warning-ink">
                    {feedback}
                  </p>
                )}
              </div>
            </section>
          </div>
        </main>

        <footer className="py-4 px-6 border-t border-line text-center text-xs text-ink-muted">
          DersRotası · Kişisel Video Ders ve Çalışma Takip Uygulaması
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-page text-ink">
      <Sidebar
        coursesCount={activeCourses.length}
        activeView={activeView}
        theme={state.theme}
        open={sidebarOpen}
        autoHideEnabled={sidebarAutoHideSettings.enabled}
        autoHideDelayMs={effectiveSidebarAutoCloseDelayMs}
        hasBlockingOverlay={hasBlockingOverlay}
        onClose={handleCloseSidebar}
        onSelectView={handleSelectView}
        onToggleTheme={handleToggleTheme}
        settingsOpen={settingsOpen}
        settingsTriggerRef={sidebarSettingsBtnRef}
        onOpenSettings={handleOpenSettingsFromSidebar}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 bg-surface/95 backdrop-blur-xs border-b border-line shrink-0">
          <div className="flex flex-1 items-center gap-3 min-w-0">
            <button
              ref={sidebarToggleBtnRef}
              type="button"
              onClick={() => (sidebarOpen ? handleCloseSidebar() : handleOpenSidebar())}
              aria-expanded={sidebarOpen}
              aria-label={sidebarOpen ? 'Yan paneli kapat' : 'Yan paneli aç'}
              title={sidebarOpen ? 'Yan paneli kapat' : 'Yan paneli aç'}
              data-testid="sidebar-toggle-btn"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line-strong bg-surface dark:bg-surface-hover text-ink-body hover:bg-surface-hover dark:hover:bg-line hover:text-ink transition-colors shrink-0"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <nav aria-label="Konum" className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-semibold sm:font-medium text-ink sm:text-ink-muted whitespace-nowrap shrink-0">
                {VIEW_LABELS[activeView]}
              </span>
              {activeCourse &&
                activeView !== 'home' &&
                activeView !== 'playlists' &&
                activeView !== 'tools' && (
                <>
                  <span
                    aria-hidden="true"
                    className="hidden sm:inline text-line-strong dark:text-brand-navy"
                  >
                    /
                  </span>
                  <HeaderCourseSwitcher
                    courses={activeCourses}
                    activeCourse={activeCourse}
                    onSelectCourse={handleSelectCourse}
                  />
                </>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {pomodoroTimer.phase !== 'idle' && !pomodoroOpen && (
              <PomodoroHeaderBadge
                phase={pomodoroTimer.phase}
                running={pomodoroTimer.running}
                endsAt={pomodoroTimer.endsAt}
                remainingMs={pomodoroTimer.remainingMs}
                focusMinutes={pomodoroTimer.settings.focusMinutes}
                totalPhaseMs={pomodoroTimer.totalPhaseMs}
                phaseEnded={pomodoroTimer.phaseEnded}
                endedReason={pomodoroTimer.endedReason}
                pauseReason={pomodoroTimer.pauseReason}
                onOpen={handleOpenPomodoro}
              />
            )}
            <PWAInstallButton />
            <UserProfileMenu
              googleUser={googleUser}
              isGuest={!googleUser && isGuestMode}
              cloudStatus={cloudStatus}
              cloudLastSyncedAt={cloudLastSyncedAt}
              cloudError={cloudError}
              isOnline={isOnline}
              isRestoringBackup={isRestoringBackup}
              settingsOpen={settingsOpen}
              onOpenSettings={handleOpenSettings}
            />
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 pb-16">

          {/* Visible Turkish Alerts: Offline (signed-in only) or Cloud Errors */}
          {googleUser && !isOnline && (
            <div
              role="status"
              className="mb-5 flex items-center gap-2.5 rounded-xl border border-warning-line bg-warning-soft px-4 py-3 text-xs text-warning-ink"
            >
              <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Çevrimdışısın; bağlantı gelince eşitlenecek.
              </span>
            </div>
          )}

          {cloudError && (
            <div
              role="alert"
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-xs text-danger-ink"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="leading-relaxed">{cloudError}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleReloadFromCloud}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-danger-line bg-surface px-3 py-1.5 text-xs font-semibold text-danger-ink hover:bg-danger-soft transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tekrar Dene</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCloudError(null)}
                  aria-label="Uyarıyı kapat"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-danger-ink hover:bg-danger-soft"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {googleUser && !cloudReady && cloudStatus === 'loading' ? (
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
              onToggleCompleteInCourse={handleToggleCompleteInCourse}
              onOpenAddPlaylist={handleOpenAddModal}
              onReplanAllOverdue={handleReplanAllOverdue}
              onRebuildSummary={handleRebuildStudySummaryFromFirebase}
              rebuildingSummary={rebuildingSummary}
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
                syncingCourseId={syncingCourseId}
                onSelectCourseView={handleSelectCourseView}
                onOpenAddModal={handleOpenAddModal}
                onOpenTrash={handleOpenTrash}
                onRenameCourse={handleRenameCourse}
                onUpdateCourseCategory={handleUpdateCourseCategory}
                onMoveCourse={handleMoveCourse}
                onDeleteCourse={handleRequestDeleteCourse}
                onSyncCourseFromYouTube={handleSyncCourseFromYouTube}
                onAddCategory={handleAddCategory}
                onDeleteCategory={handleDeleteCategory}
              />
            </Suspense>
          ) : activeView === 'tools' ? (
            <Suspense fallback={<ViewFallback />}>
              <ToolsView
                examTargets={state.examTargets}
                pomodoroSummary={toolsPomodoroSummary}
                onOpenPomodoro={handleOpenPomodoro}
                onOpenExamCounter={handleOpenExamCounter}
              />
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
                  onClick={handleOpenAddModal}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Liste Ekle</span>
                </button>
                {trashedCourses.length > 0 && (
                  <button
                    type="button"
                    onClick={handleOpenTrash}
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
                  schedule={schedule}
                  dailyLog={activeCourseScheduleOptions.dailyLog}
                  checkedSegmentsToday={activeCourseScheduleOptions.checkedSegmentsToday}
                  onUpdatePlan={handleUpdatePlan}
                  onMoveVideoToDate={handleMoveVideoToDate}
                  onClearManualOverrides={handleClearManualOverrides}
                  onReplanOverdue={handleReplanOverdueCourse}
                  onToggleComplete={handleToggleComplete}
                  onOpenInStudio={handleOpenInStudio}
                  onOpenVideos={handleOpenVideosView}
                />
              )}

              {activeView === 'videos' && (
                <VideoListView
                  course={activeCourse}
                  schedule={schedule}
                  onToggleComplete={handleToggleComplete}
                  onToggleBookmark={handleToggleBookmark}
                  onDeleteVideo={handleRequestDeleteVideo}
                  onAddVideo={handleAddVideo}
                  onEditVideo={handleEditVideo}
                  onOpenInStudio={handleOpenInStudio}
                />
              )}

              {activeView === 'studio' && (
                <StudioView
                  course={activeCourse}
                  schedule={schedule}
                  todayIso={todayIso}
                  activeVideoId={activeVideoId}
                  seekRequest={studioSeekRequest}
                  onSelectVideo={handleSelectVideoInStudio}
                  onToggleComplete={handleToggleComplete}
                  onToggleBookmark={handleToggleBookmark}
                  onAddBookmark={handleAddBookmark}
                  onUpdateBookmarkNote={handleUpdateBookmarkNote}
                  onDeleteBookmark={handleDeleteBookmark}
                  onUpdateWatchedSeconds={handleUpdateWatchedSeconds}
                  onLogStudyMinutes={handleLogStudyMinutes}
                  onUpdatePlaybackSpeed={handleUpdatePlaybackSpeed}
                  onPlaybackStatusChange={handleStudioPlaybackStatusChange}
                  onRegisterLeaveFlush={registerStudioLeaveFlush}
                  pomodoroStatus={studioPomodoroStatus}
                  onStartPomodoroForVideo={handleStartPomodoroFromStudio}
                  onOpenPomodoro={handleOpenPomodoro}
                />
              )}
            </Suspense>
          )}
        </main>
      </div>

      {addModalOpen && (
        <Suspense fallback={null}>
          <AddPlaylistModal
            open={addModalOpen}
            categories={state.categories}
            googleUser={googleUser}
            isGuest={!googleUser && isGuestMode}
            youtubeAccessToken={youtubeAccessToken}
            youtubeAuthLoading={youtubeAuthLoading}
            onYouTubeSignIn={handleYouTubeSignIn}
            onYouTubeTokenExpired={handleYouTubeTokenExpired}
            onClose={handleCloseAddModal}
            onCreateCourse={handleCreateCourse}
          />
        </Suspense>
      )}

      {trashModalOpen && (
        <Suspense fallback={null}>
          <TrashModal
            open={trashModalOpen}
            trashedCourses={trashedCourses}
            onClose={handleCloseTrash}
            onRestoreCourse={handleRestoreCourse}
            onRequestPermanentDelete={handleRequestPermanentDelete}
            onRequestEmptyTrash={handleRequestEmptyTrash}
          />
        </Suspense>
      )}

      {pomodoroOpen && (
        <Suspense fallback={null}>
          <PomodoroTool
            open={pomodoroOpen}
            onClose={handleClosePomodoro}
            timer={pomodoroTimer}
            courses={activeCourses}
            activeCourseId={activeCourse?.id ?? null}
            dailyLog={state.dailyLog}
            checkedSegmentsToday={validCheckedSegmentsToday}
            courseTodayMinutes={validCourseTodayMinutes}
            onOpenVideoInStudio={handleOpenVideoInStudioFromPomodoro}
          />
        </Suspense>
      )}

      {examCounterOpen && (
        <Suspense fallback={null}>
          <AgsCounterView
            open={examCounterOpen}
            onClose={handleCloseExamCounter}
            courses={activeCourses}
            examTargets={state.examTargets}
            onUpdateExamTargets={handleUpdateExamTargets}
            onSelectCourseView={handleSelectCourseView}
            onOpenAddPlaylist={handleOpenAddModal}
          />
        </Suspense>
      )}

      {settingsMountedOnce && (
        <Suspense fallback={null}>
          <SettingsDrawer
            open={settingsOpen}
            initialSection={settingsInitialSection}
            openNonce={settingsOpenNonce}
            confirmOpen={Boolean(confirmDialogConfig)}
            googleUser={googleUser}
            isGuest={!googleUser && isGuestMode}
            cloudStatus={cloudStatus}
            cloudLastSyncedAt={cloudLastSyncedAt}
            cloudError={cloudError}
            isOnline={isOnline}
            isRestoringBackup={isRestoringBackup}
            rebuildingSummary={rebuildingSummary}
            theme={state.theme}
            sidebarAutoHideEnabled={sidebarAutoHideSettings.enabled}
            sidebarAutoHideDelaySeconds={sidebarAutoHideSettings.delaySeconds}
            pomodoroSettings={pomodoroTimer.settings}
            activeCoursesCount={activeCourses.length}
            totalVideosCount={totalVideosCount}
            trashedCount={trashedCourses.length}
            onClose={handleCloseSettings}
            onRestoreFocus={handleRestoreSettingsFocus}
            onGoogleSignOut={!googleUser && isGuestMode ? handleExitGuestMode : handleGoogleSignOut}
            onEnterGoogleAuth={handleEnterGoogleAuth}
            onResetGuestData={handleResetGuestData}
            onSyncNow={handleManualSyncNow}
            onReloadFromCloud={handleReloadFromCloud}
            onExportBackup={handleExportBackup}
            onSelectBackupFile={handleSelectBackupFile}
            onSetTheme={handleSetTheme}
            onToggleSidebarAutoHide={handleToggleSidebarAutoHide}
            onSelectSidebarAutoHideDelay={handleSelectSidebarAutoHideDelay}
            onUpdatePomodoroSettings={pomodoroTimer.updateSettings}
            onOpenPomodoro={handleOpenPomodoro}
            onRebuildSummary={handleRebuildStudySummaryFromFirebase}
            onOpenTrash={handleOpenTrash}
          />
        </Suspense>
      )}

      <ConfirmActionModal
        open={Boolean(confirmDialogConfig)}
        title={confirmDialogConfig?.title ?? ''}
        description={confirmDialogConfig?.description ?? ''}
        confirmLabel={confirmDialogConfig?.confirmLabel ?? 'Onayla'}
        tone={confirmDialogConfig?.tone ?? 'danger'}
        onConfirm={handleExecutePendingConfirm}
        onCancel={handleCancelConfirm}
      />

      {/* Live status toast (layered above SettingsDrawer z-50 & ConfirmActionModal z-60) */}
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
