import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CloudOff, Loader2, Menu, Plus, RefreshCw, X } from 'lucide-react';
import type { ActiveView, CoursePlaylist, StudyAppState, StudyPlanSettings } from './types/study';
import { testFirestoreConnection } from './firebase';
import { createEmptySafeState } from './utils/storage';
import { createSeedState } from './data/seedData';
import {
  computeCourseMetrics,
  generateStudySchedule,
  getTodayIso,
} from './utils/scheduler';
import {
  clearYouTubeAccessToken,
  initGoogleAuth,
  signInForYouTube,
  signInWithGoogle,
  signOutGoogle,
  type GoogleAccountProfile,
} from './utils/googleAuth';
import { formatFirestoreErrorTurkish } from './utils/firestoreErrors';
import {
  FIRESTORE_DEBOUNCE_MS,
  computeDirtyChanges,
  computeSyncFingerprint,
  type SyncFingerprint,
} from './utils/firestoreSyncHelpers';
import {
  flushDirtyStateToCloud,
  loadUserCloudSnapshot,
  type RemoteCloudMeta,
} from './utils/firestoreSync';
import { Sidebar } from './components/Sidebar';
import { HomeDashboardView } from './components/HomeDashboardView';
import { UserProfileMenu, type CloudSyncStatus } from './components/UserProfileMenu';
import { ConfirmActionModal } from './components/ConfirmActionModal';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { PWAInstallButton } from './components/PWAInstallButton';

// Code-split secondary views & modals so initial bundle stays minimal and fast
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

const VIEW_LABELS: Record<ActiveView, string> = {
  home: 'Anasayfa',
  schedule: 'Çalışma Çizelgesi',
  videos: 'Video Listesi',
  studio: 'Odak Stüdyosu',
};

type PendingConfirmAction =
  | { kind: 'trash-course'; course: CoursePlaylist }
  | { kind: 'permanent-delete-course'; course: CoursePlaylist }
  | { kind: 'empty-trash'; count: number }
  | { kind: 'delete-video'; videoId: string; title: string };

function ViewFallback() {
  return (
    <div className="flex items-center justify-center py-20 text-xs text-slate-500 dark:text-slate-400 gap-2">
      <Loader2 className="h-4 w-4 animate-spin text-teal-600" aria-hidden="true" />
      <span>Yükleniyor...</span>
    </div>
  );
}

export default function App() {
  const [state, setState] = useState<StudyAppState>(() => createEmptySafeState());
  const [activeView, setActiveView] = useState<ActiveView>('home');
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [trashModalOpen, setTrashModalOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Firebase Google Auth state
  const [authInitialized, setAuthInitialized] = useState(false);
  const [googleUser, setGoogleUser] = useState<GoogleAccountProfile | null>(null);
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
  const lastSyncedFingerprintRef = useRef<SyncFingerprint | null>(null);
  const remoteMetaRef = useRef<RemoteCloudMeta>({
    hasProfileDoc: false,
    knownCourseIds: new Set<string>(),
  });
  const activeSyncUidRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const wasOfflineRef = useRef<boolean>(typeof navigator !== 'undefined' ? !navigator.onLine : false);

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
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  // Load the signed-in user's study data directly from Firebase Firestore (single source of truth)
  const loadFromFirebase = useCallback(
    async (uid: string, notifyLoaded = false) => {
      activeSyncUidRef.current = uid;
      clearPendingDebounce();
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
          remoteMetaRef.current = {
            hasProfileDoc: false,
            knownCourseIds: new Set<string>(),
          };
          lastSyncedFingerprintRef.current = computeSyncFingerprint(empty);
          setState(empty);
          setActiveVideoId(null);
          setCloudLastSyncedAt(null);
          setCloudReady(true);
          setCloudStatus(navigator.onLine ? 'synced' : 'offline');
          if (notifyLoaded) {
            setFeedback('Firebase veritabanınız hazır.');
          }
          return;
        }

        remoteMetaRef.current = {
          hasProfileDoc: snapshot.hasProfileDoc,
          knownCourseIds: new Set(snapshot.knownCourseIds),
        };
        lastSyncedFingerprintRef.current = computeSyncFingerprint(snapshot.state);
        setState(snapshot.state);
        setActiveVideoId(null);
        setCloudLastSyncedAt(snapshot.updatedAtIso ?? new Date().toISOString());
        setCloudReady(true);
        setCloudStatus(navigator.onLine ? 'synced' : 'offline');
        if (notifyLoaded) {
          setFeedback('Firebase veritabanından en güncel veriler yüklendi.');
        }
      } catch (err) {
        if (activeSyncUidRef.current !== uid) return;
        setCloudReady(false);
        setCloudStatus('error');
        setCloudError(formatFirestoreErrorTurkish(err, 'Firebase verilerini yükleme'));
      }
    },
    [clearPendingDebounce]
  );

  // Initialize Firebase Google Auth listener
  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (profile, tokens) => {
        setGoogleUser(profile);
        setYouTubeAccessToken(tokens.youtubeAccessToken);
        setAuthInitialized(true);
      },
      () => {
        activeSyncUidRef.current = null;
        clearPendingDebounce();
        setGoogleUser(null);
        setYouTubeAccessToken(null);
        setState(createEmptySafeState());
        setActiveVideoId(null);
        setCloudReady(false);
        setCloudStatus('idle');
        setCloudLastSyncedAt(null);
        setCloudError(null);
        lastSyncedFingerprintRef.current = null;
        remoteMetaRef.current = { hasProfileDoc: false, knownCourseIds: new Set<string>() };
        setAuthInitialized(true);
      }
    );
    return unsubscribe;
  }, [clearPendingDebounce]);

  // Automatically load from Firebase whenever a Google user signs in
  useEffect(() => {
    if (!googleUser?.uid) return;
    if (activeSyncUidRef.current === googleUser.uid) return;
    void loadFromFirebase(googleUser.uid, false);
  }, [googleUser?.uid, loadFromFirebase]);

  // Flush only dirty profile / changed courses / deleted courses to Firestore
  const flushDirtyNow = useCallback(
    async (manualTrigger = false): Promise<boolean> => {
      if (!googleUser || !cloudReady) return false;
      const uid = googleUser.uid;
      const diff = computeDirtyChanges(lastSyncedFingerprintRef.current, stateRef.current);
      const hasChanges =
        diff.profileDirty || diff.dirtyCourseIds.length > 0 || diff.deletedCourseIds.length > 0;
      if (!hasChanges) {
        setCloudStatus(navigator.onLine ? 'synced' : 'offline');
        if (manualTrigger) {
          setFeedback('Verileriniz Firebase veritabanı ile güncel.');
        }
        return false;
      }

      setCloudStatus('syncing');
      setCloudError(null);
      try {
        const result = await flushDirtyStateToCloud(
          uid,
          stateRef.current,
          diff,
          remoteMetaRef.current
        );
        if (activeSyncUidRef.current !== uid) return false;

        remoteMetaRef.current = {
          hasProfileDoc: result.hasProfileDoc,
          knownCourseIds: result.knownCourseIds,
        };
        lastSyncedFingerprintRef.current = computeSyncFingerprint(stateRef.current);
        setCloudLastSyncedAt(result.syncedAtIso);
        setCloudStatus(navigator.onLine ? 'synced' : 'offline');
        if (manualTrigger) {
          setFeedback('Değişiklikler Firebase veritabanına kaydedildi.');
        }
        return true;
      } catch (err) {
        if (activeSyncUidRef.current !== uid) return false;
        setCloudStatus('error');
        setCloudError(formatFirestoreErrorTurkish(err, 'Firebase kaydı'));
        return false;
      }
    },
    [googleUser, cloudReady]
  );

  // 3-second debounced dirty-only Firestore writes to protect daily write quota
  useEffect(() => {
    if (!googleUser || !cloudReady) return;

    const diff = computeDirtyChanges(lastSyncedFingerprintRef.current, state);
    const hasChanges =
      diff.profileDirty || diff.dirtyCourseIds.length > 0 || diff.deletedCourseIds.length > 0;
    if (!hasChanges) return;

    clearPendingDebounce();
    setCloudStatus(isOnline ? 'pending' : 'offline');

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void flushDirtyNow(false);
    }, FIRESTORE_DEBOUNCE_MS);

    return clearPendingDebounce;
  }, [state, googleUser, cloudReady, isOnline, clearPendingDebounce, flushDirtyNow]);

  // Flush pending changes immediately if the user hides or leaves the tab/PWA
  useEffect(() => {
    if (!googleUser || !cloudReady) return;
    const flushOnLeave = () => {
      if (debounceTimerRef.current !== null) {
        clearPendingDebounce();
        void flushDirtyNow(false);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushOnLeave();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', flushOnLeave);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', flushOnLeave);
    };
  }, [googleUser, cloudReady, clearPendingDebounce, flushDirtyNow]);

  // Automatically resync strictly on an offline -> online connectivity transition
  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }
    if (!wasOfflineRef.current) return;
    wasOfflineRef.current = false;
    if (!googleUser) return;
    if (cloudReady) {
      void flushDirtyNow(false);
    } else {
      void loadFromFirebase(googleUser.uid, false);
    }
  }, [isOnline, googleUser, cloudReady, flushDirtyNow, loadFromFirebase]);

  // Sync Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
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

  const schedule = useMemo(
    () => (activeCourse ? generateStudySchedule(activeCourse) : []),
    [activeCourse]
  );

  const metrics = useMemo(
    () => (activeCourse ? computeCourseMetrics(activeCourse, schedule) : null),
    [activeCourse, schedule]
  );

  const profileStats = useMemo(() => {
    let totalVideos = 0;
    let completedVideos = 0;
    let totalWatchedSeconds = 0;
    for (const course of activeCourses) {
      for (const video of course.videos) {
        totalVideos += 1;
        if (video.completed) {
          completedVideos += 1;
          totalWatchedSeconds += video.durationSeconds;
        } else {
          totalWatchedSeconds += Math.min(video.durationSeconds, video.watchedSeconds || 0);
        }
      }
    }
    return {
      totalCourses: activeCourses.length,
      completedVideos,
      totalVideos,
      totalWatchedSeconds,
    };
  }, [activeCourses]);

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
      return 'Tarayıcı açılır pencereyi engelledi. İzin verip tekrar deneyin.';
    }
    return fallback;
  };

  const handleGoogleSignIn = useCallback(async (): Promise<void> => {
    setGoogleAuthLoading(true);
    try {
      const result = await signInWithGoogle();
      setGoogleUser(result.profile);
      setYouTubeAccessToken(result.youtubeAccessToken);
      setFeedback(`Hoş geldiniz, ${result.profile.displayName}.`);
    } catch (err) {
      setFeedback(formatPopupAuthError(err, 'Google ile giriş yapılamadı. Lütfen tekrar deneyin.'));
    } finally {
      setGoogleAuthLoading(false);
    }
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
      setFeedback(formatPopupAuthError(err, 'YouTube hesabına bağlanılamadı. Lütfen tekrar deneyin.'));
      return null;
    } finally {
      setYouTubeAuthLoading(false);
    }
  }, []);

  const handleGoogleSignOut = useCallback(async () => {
    clearPendingDebounce();
    if (cloudReady) {
      await flushDirtyNow(false);
    }
    await signOutGoogle();
    setFeedback('Oturum kapatıldı.');
  }, [clearPendingDebounce, cloudReady, flushDirtyNow]);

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
    await flushDirtyNow(true);
  }, [googleUser, cloudReady, clearPendingDebounce, loadFromFirebase, flushDirtyNow]);

  const handleReloadFromCloud = useCallback(() => {
    if (!googleUser) return;
    clearPendingDebounce();
    void loadFromFirebase(googleUser.uid, true);
  }, [googleUser, clearPendingDebounce, loadFromFirebase]);

  const handleToggleComplete = useCallback(
    (videoId: string) => {
      if (!activeCourseId) return;
      const today = getTodayIso();
      setState((prev) => {
        let deltaCompleted = 0;
        const nextCourses = prev.courses.map((course) => {
          if (course.id !== activeCourseId) return course;
          return {
            ...course,
            videos: course.videos.map((v) => {
              if (v.id !== videoId) return v;
              const nextCompleted = !v.completed;
              deltaCompleted = nextCompleted ? 1 : -1;
              return {
                ...v,
                completed: nextCompleted,
                completedAt: nextCompleted ? today : undefined,
                watchedSeconds: nextCompleted ? v.durationSeconds : 0,
              };
            }),
          };
        });
        if (deltaCompleted === 0) return prev;
        const existingLog = prev.dailyLog[today] ?? { minutes: 0, completedVideos: 0 };
        return {
          ...prev,
          courses: nextCourses,
          dailyLog: {
            ...prev.dailyLog,
            [today]: {
              ...existingLog,
              completedVideos: Math.max(0, existingLog.completedVideos + deltaCompleted),
            },
          },
        };
      });
    },
    [activeCourseId]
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

  const handleUpdateWatchedSeconds = useCallback(
    (videoId: string, watchedSeconds: number, actualDurationSeconds?: number) => {
      const today = getTodayIso();
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) => {
          if (v.id !== videoId) return v;
          const duration =
            actualDurationSeconds && actualDurationSeconds > 10
              ? Math.round(actualDurationSeconds)
              : v.durationSeconds;
          const clamped = Math.max(0, Math.min(duration, Math.round(watchedSeconds)));
          const isFinished =
            duration > 0 && clamped >= Math.max(duration - 3, Math.floor(duration * 0.98));
          return {
            ...v,
            durationSeconds: duration,
            watchedSeconds: isFinished ? duration : clamped,
            completed: isFinished ? true : v.completed && clamped >= duration,
            completedAt: isFinished
              ? v.completedAt || today
              : clamped < duration
                ? undefined
                : v.completedAt,
          };
        }),
      }));
    },
    [updateActiveCourse]
  );

  const handleUpdateNotes = useCallback(
    (videoId: string, notes: string) => {
      updateActiveCourse((course) => ({
        ...course,
        videos: course.videos.map((v) => (v.id === videoId ? { ...v, notes } : v)),
      }));
    },
    [updateActiveCourse]
  );

  const handleRequestDeleteVideo = useCallback(
    (videoId: string) => {
      const target = activeCourse?.videos.find((v) => v.id === videoId);
      if (!target) return;
      setPendingConfirm({ kind: 'delete-video', videoId, title: target.title });
    },
    [activeCourse]
  );

  const handleConfirmDeleteVideo = useCallback(
    (videoId: string) => {
      updateActiveCourse((course) => {
        const nextOverrides = { ...course.manualDayOverrides };
        delete nextOverrides[videoId];
        return {
          ...course,
          videos: course.videos.filter((v) => v.id !== videoId),
          manualDayOverrides: nextOverrides,
        };
      });
      setActiveVideoId((prev) => (prev === videoId ? null : prev));
      setFeedback('Video listeden silindi.');
    },
    [updateActiveCourse]
  );

  const handleAddVideo = useCallback(
    (title: string, durationSeconds: number) => {
      updateActiveCourse((course) => ({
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
      }));
      setFeedback('Video listeye eklendi ve çizelge güncellendi.');
    },
    [updateActiveCourse]
  );

  const handleUpdatePlan = useCallback(
    (patch: Partial<StudyPlanSettings>) => {
      updateActiveCourse((course) => ({
        ...course,
        plan: { ...course.plan, ...patch },
      }));
    },
    [updateActiveCourse]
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

  const handlePullOverdueToToday = useCallback(() => {
    if (!metrics || metrics.overdueVideos.length === 0) return;
    const today = getTodayIso();
    updateActiveCourse((course) => {
      const nextOverrides = { ...course.manualDayOverrides };
      for (const v of metrics.overdueVideos) {
        nextOverrides[v.id] = today;
      }
      return { ...course, manualDayOverrides: nextOverrides };
    });
    setFeedback('Gecikmiş videolar bugünün programına aktarıldı.');
  }, [metrics, updateActiveCourse]);

  const handleOpenInStudio = useCallback((videoId: string) => {
    setActiveVideoId(videoId);
    setActiveView('studio');
  }, []);

  const handleCreateCourse = useCallback((course: CoursePlaylist) => {
    setState((prev) => ({
      ...prev,
      courses: [course, ...prev.courses],
      activeCourseId: course.id,
    }));
    setActiveVideoId(course.videos[0]?.id ?? null);
    setActiveView('schedule');
    setFeedback(`"${course.title}" için çalışma çizelgesi oluşturuldu.`);
  }, []);

  const handleLoadSampleCourses = useCallback(() => {
    const seed = createSeedState();
    setState(seed);
    setFeedback('Örnek ders programları yüklendi.');
  }, []);

  const handleUpdateCourseCategory = useCallback((courseId: string, category: string) => {
    setState((prev) => ({
      ...prev,
      courses: prev.courses.map((c) => (c.id === courseId ? { ...c, category } : c)),
    }));
    setFeedback('Ders kategorisi güncellendi.');
  }, []);

  const handleRequestDeleteCourse = useCallback(
    (courseId: string) => {
      const target = activeCourses.find((c) => c.id === courseId);
      if (!target) return;
      setPendingConfirm({ kind: 'trash-course', course: target });
    },
    [activeCourses]
  );

  const handleConfirmTrashCourse = useCallback(
    (courseId: string) => {
      const deletedAt = new Date().toISOString();
      setState((prev) => {
        const updated = prev.courses.map((c) => (c.id === courseId ? { ...c, deletedAt } : c));
        const remainingActive = updated.filter((c) => !c.deletedAt);
        return {
          ...prev,
          courses: updated,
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
      return {
        ...prev,
        courses: updated,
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
    }
  }, [
    pendingConfirm,
    handleConfirmTrashCourse,
    handleConfirmPermanentDeleteCourse,
    handleConfirmEmptyTrash,
    handleConfirmDeleteVideo,
  ]);

  const confirmDialogConfig = useMemo(() => {
    if (!pendingConfirm) return null;
    switch (pendingConfirm.kind) {
      case 'trash-course':
        return {
          title: 'Oynatma listesi çöp kutusuna taşınsın mı?',
          description: `"${pendingConfirm.course.title}" (${pendingConfirm.course.videos.length} video) çöp kutusuna taşınacak. İstediğiniz zaman çöp kutusundan geri yükleyebilirsiniz.`,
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
          description: `"${pendingConfirm.title}" videosu ve bu videoya ait notlar listeden kaldırılacak. Çalışma çizelgesi kalan videolara göre güncellenir.`,
          confirmLabel: 'Videoyu Sil',
          tone: 'danger' as const,
        };
    }
  }, [pendingConfirm]);

  const handleAddCategory = useCallback((rawName: string): string | null => {
    const cleaned = rawName.trim().slice(0, 40);
    if (!cleaned) return null;
    const key = cleaned.toLocaleLowerCase('tr-TR');
    const exists = stateRef.current.categories.some((c) => c.toLocaleLowerCase('tr-TR') === key);
    if (exists) return null;
    setState((prev) => ({
      ...prev,
      categories: [...prev.categories, cleaned],
    }));
    setFeedback(`"${cleaned}" kategorisi eklendi.`);
    return cleaned;
  }, []);

  const handleDeleteCategory = useCallback((name: string) => {
    setState((prev) => {
      if (prev.categories.length <= 1) return prev;
      return {
        ...prev,
        categories: prev.categories.filter((c) => c !== name),
      };
    });
    setFeedback(`"${name}" kategorisi silindi.`);
  }, []);

  const handleLogStudyMinutes = useCallback((minutes: number) => {
    const today = getTodayIso();
    setState((prev) => {
      const existing = prev.dailyLog[today] ?? { minutes: 0, completedVideos: 0 };
      return {
        ...prev,
        dailyLog: {
          ...prev.dailyLog,
          [today]: { ...existing, minutes: existing.minutes + minutes },
        },
      };
    });
  }, []);

  const handleSelectCourse = useCallback((id: string) => {
    setState((prev) => ({ ...prev, activeCourseId: id }));
    setActiveVideoId(null);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setState((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }));
  }, []);

  const handleCloseMobile = useCallback(() => setMobileMenuOpen(false), []);
  const handleOpenTrash = useCallback(() => setTrashModalOpen(true), []);
  const handleOpenAddModal = useCallback(() => setAddModalOpen(true), []);
  const handleNavigateSchedule = useCallback(() => setActiveView('schedule'), []);
  const handleNavigateVideos = useCallback(() => setActiveView('videos'), []);

  // Auth restoring state — prevents flicker before Firebase restores persistent session
  if (!authInitialized) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300 px-4">
        <Loader2 className="h-6 w-6 animate-spin text-teal-600 dark:text-teal-400" aria-hidden="true" />
        <p className="text-sm font-medium">DersRotası hazırlanıyor...</p>
      </div>
    );
  }

  // Firebase-only Sign-In Gate (no localStorage guest mode)
  if (!googleUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 px-4">
        <section className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 shadow-sm text-center space-y-6">
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              DersRotası
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Kişisel video ders takip ve çalışma çizelgesi uygulamanız. Tüm listeleriniz, notlarınız ve ilerlemeniz yalnızca Firebase veritabanında saklanır.
            </p>
          </div>

          <GoogleSignInButton
            loading={googleAuthLoading}
            label="Google ile Giriş Yap"
            onClick={() => {
              void handleGoogleSignIn();
            }}
            className="w-full"
          />

          {feedback && (
            <p role="status" className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {feedback}
            </p>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <Sidebar
        courses={activeCourses}
        trashedCount={trashedCourses.length}
        activeCourseId={activeCourse?.id ?? null}
        activeView={activeView}
        theme={state.theme}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={handleCloseMobile}
        onSelectView={setActiveView}
        onSelectCourse={handleSelectCourse}
        onDeleteCourse={handleRequestDeleteCourse}
        onOpenTrash={handleOpenTrash}
        onOpenAddModal={handleOpenAddModal}
        onToggleTheme={handleToggleTheme}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Menüyü aç"
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <nav aria-label="Konum" className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-semibold sm:font-medium text-slate-900 sm:text-slate-500 dark:text-slate-100 sm:dark:text-slate-400 whitespace-nowrap shrink-0">
                {VIEW_LABELS[activeView]}
              </span>
              {activeCourse && activeView !== 'home' && (
                <>
                  <span
                    aria-hidden="true"
                    className="hidden sm:inline text-slate-300 dark:text-slate-700"
                  >
                    /
                  </span>
                  <span className="hidden sm:inline font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {activeCourse.title}
                  </span>
                </>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <PWAInstallButton />
            <UserProfileMenu
              googleUser={googleUser}
              cloudStatus={cloudStatus}
              cloudLastSyncedAt={cloudLastSyncedAt}
              cloudError={cloudError}
              isOnline={isOnline}
              onGoogleSignOut={handleGoogleSignOut}
              onSyncNow={handleManualSyncNow}
              onReloadFromCloud={handleReloadFromCloud}
            />
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 pb-16">
          {/* Visible Turkish Alerts: Offline or Cloud Errors */}
          {!isOnline && (
            <div
              role="status"
              className="mb-5 flex items-center gap-2.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200"
            >
              <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Çevrimdışı moddasınız. Değişiklikleriniz Firebase çevrimdışı önbelleğinde tutulur ve bağlantı döndüğünde otomatik eşitlenir.
              </span>
            </div>
          )}

          {cloudError && (
            <div
              role="alert"
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-800 dark:text-red-200"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="leading-relaxed">{cloudError}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleReloadFromCloud}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tekrar Dene</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCloudError(null)}
                  aria-label="Uyarıyı kapat"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-red-600 hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-900/40"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {!cloudReady && cloudStatus === 'loading' ? (
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-slate-500 dark:text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-teal-600 dark:text-teal-400" aria-hidden="true" />
              <p className="text-sm font-medium">Firebase verileriniz yükleniyor...</p>
            </div>
          ) : activeView === 'home' ? (
            <Suspense fallback={<ViewFallback />}>
              <HomeDashboardView
                courses={activeCourses}
                categories={state.categories}
                activeCourseId={activeCourse?.id ?? null}
                onSelectCourse={(id) => {
                  handleSelectCourse(id);
                  setActiveView('schedule');
                }}
                onOpenAddModal={handleOpenAddModal}
                onOpenTrash={handleOpenTrash}
                onDeleteCourse={handleRequestDeleteCourse}
                onUpdateCourseCategory={handleUpdateCourseCategory}
                onLoadSampleCourses={handleLoadSampleCourses}
                trashedCount={trashedCourses.length}
              />
            </Suspense>
          ) : !activeCourse || !metrics ? (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-6 py-16 text-center max-w-xl mx-auto space-y-4">
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                İlk Çalışma Programınızı Oluşturun
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                Bir YouTube oynatma listesi bağlantısı yapıştırın; DersRotası sizin için günlük çalışma çizelgesini ve tahmini bitiş tarihini hemen oluştursun.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleOpenAddModal}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 dark:bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Oynatma Listesi Ekle</span>
                </button>
                {trashedCourses.length > 0 && (
                  <button
                    type="button"
                    onClick={handleOpenTrash}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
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
                  onUpdatePlan={handleUpdatePlan}
                  onMoveVideoToDate={handleMoveVideoToDate}
                  onClearManualOverrides={handleClearManualOverrides}
                  onToggleComplete={handleToggleComplete}
                  onOpenInStudio={handleOpenInStudio}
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
                  onOpenInStudio={handleOpenInStudio}
                />
              )}

              {activeView === 'studio' && (
                <StudioView
                  course={activeCourse}
                  activeVideoId={activeVideoId}
                  onSelectVideo={setActiveVideoId}
                  onToggleComplete={handleToggleComplete}
                  onToggleBookmark={handleToggleBookmark}
                  onUpdateWatchedSeconds={handleUpdateWatchedSeconds}
                  onUpdateNotes={handleUpdateNotes}
                  onLogStudyMinutes={handleLogStudyMinutes}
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
            youtubeAccessToken={youtubeAccessToken}
            youtubeAuthLoading={youtubeAuthLoading}
            onAddCategory={handleAddCategory}
            onDeleteCategory={handleDeleteCategory}
            onYouTubeSignIn={handleYouTubeSignIn}
            onYouTubeTokenExpired={handleYouTubeTokenExpired}
            onClose={() => setAddModalOpen(false)}
            onCreateCourse={handleCreateCourse}
          />
        </Suspense>
      )}

      {trashModalOpen && (
        <Suspense fallback={null}>
          <TrashModal
            open={trashModalOpen}
            trashedCourses={trashedCourses}
            onClose={() => {
              if (!pendingConfirm) setTrashModalOpen(false);
            }}
            onRestoreCourse={handleRestoreCourse}
            onRequestPermanentDelete={(course) =>
              setPendingConfirm({ kind: 'permanent-delete-course', course })
            }
            onRequestEmptyTrash={() =>
              setPendingConfirm({ kind: 'empty-trash', count: trashedCourses.length })
            }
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
        onCancel={() => setPendingConfirm(null)}
      />

      {/* Live status toast */}
      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-slate-100 px-4 py-2.5 text-xs font-medium text-white dark:text-slate-900 shadow-lg whitespace-nowrap max-w-[92vw] truncate"
        >
          {feedback}
        </div>
      )}
    </div>
  );
}
