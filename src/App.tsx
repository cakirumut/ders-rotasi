import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CloudOff, Menu, Plus, RefreshCw, X } from 'lucide-react';
import type { ActiveView, CoursePlaylist, StudyAppState, StudyPlanSettings } from './types/study';
import { testFirestoreConnection } from './firebase';
import { createSeedState } from './data/seedData';
import {
  exportStudyStateJson,
  loadStudyStateWithStatus,
  saveStudyState,
  validateImportedState,
} from './utils/storage';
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
  areStatesContentEqual,
  computeDirtyChanges,
  computeSyncFingerprint,
  type SyncFingerprint,
} from './utils/firestoreSyncHelpers';
import {
  flushDirtyStateToCloud,
  loadUserCloudSnapshot,
  pushFullStateToCloud,
  type RemoteCloudMeta,
} from './utils/firestoreSync';
import { Sidebar } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { ScheduleView } from './components/ScheduleView';
import { VideoListView } from './components/VideoListView';
import { StudioView } from './components/StudioView';
import { AddPlaylistModal } from './components/AddPlaylistModal';
import { UserProfileMenu, type CloudSyncStatus } from './components/UserProfileMenu';
import { CloudSyncConflictModal } from './components/CloudSyncConflictModal';

const VIEW_LABELS: Record<ActiveView, string> = {
  overview: 'Genel Bakış',
  schedule: 'Çalışma Çizelgesi',
  videos: 'Video Listesi',
  studio: 'Odak Stüdyosu',
};

interface PendingCloudConflict {
  cloudState: StudyAppState;
  cloudUpdatedAtIso: string | null;
  hasProfileDoc: boolean;
  knownCourseIds: string[];
}

export default function App() {
  const initialLocalLoad = useMemo(() => loadStudyStateWithStatus(), []);

  const [state, setState] = useState<StudyAppState>(() => initialLocalLoad.state);
  const [localCorrupted, setLocalCorrupted] = useState<boolean>(
    () => initialLocalLoad.status === 'corrupted'
  );
  const [localStorageError, setLocalStorageError] = useState<string | null>(
    () => initialLocalLoad.errorMessage ?? null
  );
  const [activeView, setActiveView] = useState<ActiveView>('overview');
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Google account profile & optional in-memory YouTube import token
  const [googleUser, setGoogleUser] = useState<GoogleAccountProfile | null>(null);
  const [youtubeAccessToken, setYouTubeAccessToken] = useState<string | null>(null);
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [youtubeAuthLoading, setYouTubeAuthLoading] = useState(false);

  // Firestore cloud sync state
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>('idle');
  const [cloudReady, setCloudReady] = useState<boolean>(false);
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudConflict, setCloudConflict] = useState<PendingCloudConflict | null>(null);
  const [conflictBusy, setConflictBusy] = useState<boolean>(false);

  const stateRef = useRef<StudyAppState>(state);
  stateRef.current = state;
  const localCorruptedRef = useRef<boolean>(localCorrupted);
  localCorruptedRef.current = localCorrupted;
  const lastSyncedFingerprintRef = useRef<SyncFingerprint | null>(null);
  const remoteMetaRef = useRef<RemoteCloudMeta>({
    hasProfileDoc: false,
    knownCourseIds: new Set<string>(),
  });
  const activeSyncUidRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  // Validate Firestore connectivity once on startup
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  // Track online/offline network transitions for automatic resync
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => {
      setIsOnline(false);
      setCloudStatus((prev) => (prev === 'conflict' || prev === 'error' ? prev : 'offline'));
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

  // Inspect Firestore for the signed-in user without silently overwriting or deleting any data
  const bootstrapCloudForUser = useCallback(
    async (uid: string, forceCheck = false) => {
      if (!forceCheck && activeSyncUidRef.current === uid && cloudReady) {
        return;
      }
      activeSyncUidRef.current = uid;
      clearPendingDebounce();
      setCloudStatus('loading');
      setCloudError(null);

      try {
        const snapshot = await loadUserCloudSnapshot(uid);
        // Ignore stale async completion if user signed out or switched accounts
        if (activeSyncUidRef.current !== uid) return;

        if (snapshot.status === 'corrupted') {
          setCloudReady(false);
          setCloudStatus('error');
          setCloudError(snapshot.reason);
          return;
        }

        if (snapshot.status === 'empty') {
          if (localCorruptedRef.current) {
            setCloudReady(false);
            setCloudStatus('error');
            setCloudError(
              'Bulutta kayıtlı veri bulunamadı ve bu cihazdaki yerel veri bozuk olduğu için otomatik aktarım durduruldu.'
            );
            return;
          }

          // First sign-in with empty cloud: upload current localStorage data to Firestore
          setCloudStatus('syncing');
          const uploadResult = await pushFullStateToCloud(uid, stateRef.current, {
            hasProfileDoc: false,
            knownCourseIds: new Set<string>(),
          });
          if (activeSyncUidRef.current !== uid) return;

          remoteMetaRef.current = {
            hasProfileDoc: uploadResult.hasProfileDoc,
            knownCourseIds: uploadResult.knownCourseIds,
          };
          lastSyncedFingerprintRef.current = computeSyncFingerprint(stateRef.current);
          setCloudLastSyncedAt(uploadResult.syncedAtIso);
          setCloudReady(true);
          setCloudStatus('synced');
          setFeedback('Yerel verileriniz Firebase bulut veritabanına aktarıldı.');
          return;
        }

        // Cloud has valid data
        remoteMetaRef.current = {
          hasProfileDoc: snapshot.hasProfileDoc,
          knownCourseIds: new Set(snapshot.knownCourseIds),
        };

        // If local data was corrupted, safely recover from valid cloud data
        if (localCorruptedRef.current) {
          setLocalCorrupted(false);
          setLocalStorageError(null);
          setState(snapshot.state);
          lastSyncedFingerprintRef.current = computeSyncFingerprint(snapshot.state);
          setCloudLastSyncedAt(snapshot.updatedAtIso);
          setCloudReady(true);
          setCloudStatus('synced');
          setFeedback('Firebase bulut hesabınızdaki sağlam veriler yüklendi.');
          return;
        }

        if (areStatesContentEqual(stateRef.current, snapshot.state)) {
          lastSyncedFingerprintRef.current = computeSyncFingerprint(snapshot.state);
          setCloudLastSyncedAt(snapshot.updatedAtIso);
          setCloudReady(true);
          setCloudStatus('synced');
          return;
        }

        // Cloud and local differ: ask the user explicitly before overwriting either side
        setCloudReady(false);
        setCloudStatus('conflict');
        setCloudConflict({
          cloudState: snapshot.state,
          cloudUpdatedAtIso: snapshot.updatedAtIso,
          hasProfileDoc: snapshot.hasProfileDoc,
          knownCourseIds: snapshot.knownCourseIds,
        });
      } catch (err) {
        if (activeSyncUidRef.current !== uid) return;
        setCloudReady(false);
        setCloudStatus('error');
        setCloudError(formatFirestoreErrorTurkish(err, 'Bulut verileri yükleme'));
      }
    },
    [clearPendingDebounce, cloudReady]
  );

  // Initialize Firebase Google Auth listener
  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (profile, tokens) => {
        setGoogleUser(profile);
        setYouTubeAccessToken(tokens.youtubeAccessToken);
      },
      () => {
        activeSyncUidRef.current = null;
        clearPendingDebounce();
        setGoogleUser(null);
        setYouTubeAccessToken(null);
        setCloudReady(false);
        setCloudStatus('idle');
        setCloudLastSyncedAt(null);
        setCloudError(null);
        setCloudConflict(null);
        lastSyncedFingerprintRef.current = null;
        remoteMetaRef.current = { hasProfileDoc: false, knownCourseIds: new Set<string>() };
      }
    );
    return unsubscribe;
  }, [clearPendingDebounce]);

  // Trigger initial Firestore check whenever a Google user signs in
  useEffect(() => {
    if (!googleUser?.uid) return;
    if (activeSyncUidRef.current === googleUser.uid) return;
    void bootstrapCloudForUser(googleUser.uid, true);
  }, [googleUser?.uid, bootstrapCloudForUser]);

  // Persist to localStorage (secondary local cache) — never overwrite corrupted localStorage until resolved
  useEffect(() => {
    if (localCorrupted) return;
    const result = saveStudyState({ ...state, updatedAt: new Date().toISOString() });
    if (!result.ok && result.error) {
      setLocalStorageError(result.error);
    }
  }, [state, localCorrupted]);

  // Flush only dirty profile / changed courses / deleted courses to Firestore
  const flushDirtyNow = useCallback(async () => {
    if (!googleUser || !cloudReady || cloudConflict || localCorrupted) return;
    const uid = googleUser.uid;
    const diff = computeDirtyChanges(lastSyncedFingerprintRef.current, stateRef.current);
    const hasChanges =
      diff.profileDirty || diff.dirtyCourseIds.length > 0 || diff.deletedCourseIds.length > 0;
    if (!hasChanges) {
      setCloudStatus(isOnline ? 'synced' : 'offline');
      return;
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
      if (activeSyncUidRef.current !== uid) return;

      remoteMetaRef.current = {
        hasProfileDoc: result.hasProfileDoc,
        knownCourseIds: result.knownCourseIds,
      };
      lastSyncedFingerprintRef.current = computeSyncFingerprint(stateRef.current);
      setCloudLastSyncedAt(result.syncedAtIso);
      setCloudStatus(navigator.onLine ? 'synced' : 'offline');
    } catch (err) {
      if (activeSyncUidRef.current !== uid) return;
      setCloudStatus('error');
      setCloudError(formatFirestoreErrorTurkish(err, 'Bulut kaydı'));
    }
  }, [googleUser, cloudReady, cloudConflict, localCorrupted, isOnline]);

  // 3-second debounced dirty-only Firestore writes to protect daily write quota
  useEffect(() => {
    if (!googleUser || !cloudReady || cloudConflict || localCorrupted) return;

    const diff = computeDirtyChanges(lastSyncedFingerprintRef.current, state);
    const hasChanges =
      diff.profileDirty || diff.dirtyCourseIds.length > 0 || diff.deletedCourseIds.length > 0;
    if (!hasChanges) return;

    clearPendingDebounce();
    setCloudStatus(isOnline ? 'pending' : 'offline');

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void flushDirtyNow();
    }, FIRESTORE_DEBOUNCE_MS);

    return clearPendingDebounce;
  }, [
    state,
    googleUser,
    cloudReady,
    cloudConflict,
    localCorrupted,
    isOnline,
    clearPendingDebounce,
    flushDirtyNow,
  ]);

  // Automatically resync when connectivity returns
  useEffect(() => {
    if (!isOnline || !googleUser) return;
    if (cloudReady && !cloudConflict) {
      void flushDirtyNow();
    } else if (cloudStatus === 'error' || cloudStatus === 'offline') {
      void bootstrapCloudForUser(googleUser.uid, true);
    }
  }, [
    isOnline,
    googleUser,
    cloudReady,
    cloudConflict,
    cloudStatus,
    flushDirtyNow,
    bootstrapCloudForUser,
  ]);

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

  const activeCourse = useMemo(
    () => state.courses.find((c) => c.id === state.activeCourseId) ?? state.courses[0] ?? null,
    [state.courses, state.activeCourseId]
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
    for (const course of state.courses) {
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
      totalCourses: state.courses.length,
      completedVideos,
      totalVideos,
      totalWatchedSeconds,
    };
  }, [state.courses]);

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

  const handleGoogleSignIn = async (): Promise<void> => {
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
  };

  const handleYouTubeSignIn = async (loginHintEmail?: string): Promise<string | null> => {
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
  };

  const handleGoogleSignOut = async () => {
    clearPendingDebounce();
    await signOutGoogle();
    activeSyncUidRef.current = null;
    setGoogleUser(null);
    setYouTubeAccessToken(null);
    setCloudReady(false);
    setCloudStatus('idle');
    setCloudLastSyncedAt(null);
    setCloudError(null);
    setCloudConflict(null);
    lastSyncedFingerprintRef.current = null;
    remoteMetaRef.current = { hasProfileDoc: false, knownCourseIds: new Set<string>() };
    setFeedback('Google oturumu kapatıldı. Verileriniz bu cihazda saklanmaya devam eder.');
  };

  const handleYouTubeTokenExpired = () => {
    clearYouTubeAccessToken();
    setYouTubeAccessToken(null);
  };

  const handleResolveUseCloud = () => {
    if (!cloudConflict) return;
    setConflictBusy(true);
    try {
      const chosen = cloudConflict.cloudState;
      remoteMetaRef.current = {
        hasProfileDoc: cloudConflict.hasProfileDoc,
        knownCourseIds: new Set(cloudConflict.knownCourseIds),
      };
      lastSyncedFingerprintRef.current = computeSyncFingerprint(chosen);
      setLocalCorrupted(false);
      setLocalStorageError(null);
      setState(chosen);
      setActiveVideoId(null);
      setCloudLastSyncedAt(cloudConflict.cloudUpdatedAtIso);
      setCloudConflict(null);
      setCloudReady(true);
      setCloudStatus(isOnline ? 'synced' : 'offline');
      setCloudError(null);
      setFeedback('Firebase buluttaki verileriniz bu cihaza yüklendi.');
    } finally {
      setConflictBusy(false);
    }
  };

  const handleResolveUseLocal = async () => {
    if (!cloudConflict || !googleUser) return;
    setConflictBusy(true);
    setCloudError(null);
    try {
      const result = await pushFullStateToCloud(googleUser.uid, stateRef.current, {
        hasProfileDoc: cloudConflict.hasProfileDoc,
        knownCourseIds: new Set(cloudConflict.knownCourseIds),
      });
      remoteMetaRef.current = {
        hasProfileDoc: result.hasProfileDoc,
        knownCourseIds: result.knownCourseIds,
      };
      lastSyncedFingerprintRef.current = computeSyncFingerprint(stateRef.current);
      setCloudLastSyncedAt(result.syncedAtIso);
      setCloudConflict(null);
      setCloudReady(true);
      setCloudStatus(isOnline ? 'synced' : 'offline');
      setFeedback('Bu cihazdaki verileriniz Firebase bulut veritabanına kaydedildi.');
    } catch (err) {
      setCloudError(formatFirestoreErrorTurkish(err, 'Bulut kaydı'));
      setCloudStatus('error');
    } finally {
      setConflictBusy(false);
    }
  };

  const handleManualSyncNow = () => {
    if (!googleUser) return;
    clearPendingDebounce();
    if (!cloudReady) {
      void bootstrapCloudForUser(googleUser.uid, true);
    } else {
      void flushDirtyNow();
    }
  };

  const handleReloadFromCloud = () => {
    if (!googleUser) return;
    void bootstrapCloudForUser(googleUser.uid, true);
  };

  const handleResetCorruptedLocal = () => {
    const fresh = createSeedState();
    setLocalCorrupted(false);
    setLocalStorageError(null);
    setState(fresh);
    setFeedback('Yeni temiz yerel veri oluşturuldu.');
  };

  const handleToggleComplete = (videoId: string) => {
    const today = getTodayIso();
    updateActiveCourse((course) => ({
      ...course,
      videos: course.videos.map((v) => {
        if (v.id !== videoId) return v;
        const nextCompleted = !v.completed;
        return {
          ...v,
          completed: nextCompleted,
          completedAt: nextCompleted ? today : undefined,
          watchedSeconds: nextCompleted ? v.durationSeconds : 0,
        };
      }),
    }));
  };

  const handleToggleBookmark = (videoId: string) => {
    updateActiveCourse((course) => ({
      ...course,
      videos: course.videos.map((v) =>
        v.id === videoId ? { ...v, bookmarked: !v.bookmarked } : v
      ),
    }));
  };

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
          const isFinished = duration > 0 && clamped >= Math.max(duration - 3, Math.floor(duration * 0.98));
          return {
            ...v,
            durationSeconds: duration,
            watchedSeconds: isFinished ? duration : clamped,
            completed: isFinished ? true : v.completed && clamped >= duration,
            completedAt: isFinished ? v.completedAt || today : clamped < duration ? undefined : v.completedAt,
          };
        }),
      }));
    },
    [updateActiveCourse]
  );

  const handleUpdateNotes = (videoId: string, notes: string) => {
    updateActiveCourse((course) => ({
      ...course,
      videos: course.videos.map((v) => (v.id === videoId ? { ...v, notes } : v)),
    }));
  };

  const handleDeleteVideo = (videoId: string) => {
    updateActiveCourse((course) => {
      const nextOverrides = { ...course.manualDayOverrides };
      delete nextOverrides[videoId];
      return {
        ...course,
        videos: course.videos.filter((v) => v.id !== videoId),
        manualDayOverrides: nextOverrides,
      };
    });
    if (activeVideoId === videoId) {
      setActiveVideoId(null);
    }
  };

  const handleAddVideo = (title: string, durationSeconds: number) => {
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
  };

  const handleUpdatePlan = (patch: Partial<StudyPlanSettings>) => {
    updateActiveCourse((course) => ({
      ...course,
      plan: { ...course.plan, ...patch },
    }));
  };

  const handleMoveVideoToDate = (videoId: string, newDateIso: string) => {
    updateActiveCourse((course) => ({
      ...course,
      manualDayOverrides: {
        ...course.manualDayOverrides,
        [videoId]: newDateIso,
      },
    }));
  };

  const handleClearManualOverrides = () => {
    updateActiveCourse((course) => ({
      ...course,
      manualDayOverrides: {},
    }));
    setFeedback('Çizelge otomatik olarak yeniden sıralandı.');
  };

  const handlePullOverdueToToday = () => {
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
  };

  const handleOpenInStudio = (videoId: string) => {
    setActiveVideoId(videoId);
    setActiveView('studio');
  };

  const handleCreateCourse = (course: CoursePlaylist) => {
    setLocalCorrupted(false);
    setLocalStorageError(null);
    setState((prev) => ({
      ...prev,
      courses: [course, ...prev.courses],
      activeCourseId: course.id,
    }));
    setActiveVideoId(course.videos[0]?.id ?? null);
    setActiveView('schedule');
    setFeedback(`"${course.title}" için çalışma çizelgesi oluşturuldu.`);
  };

  const handleDeleteCourse = (courseId: string) => {
    setState((prev) => {
      const remaining = prev.courses.filter((c) => c.id !== courseId);
      return {
        ...prev,
        courses: remaining,
        activeCourseId:
          prev.activeCourseId === courseId ? remaining[0]?.id ?? null : prev.activeCourseId,
      };
    });
  };

  const handleAddCategory = (rawName: string): string | null => {
    const cleaned = rawName.trim().slice(0, 40);
    if (!cleaned) return null;
    const key = cleaned.toLocaleLowerCase('tr-TR');
    const exists = state.categories.some((c) => c.toLocaleLowerCase('tr-TR') === key);
    if (exists) return null;
    setState((prev) => ({
      ...prev,
      categories: [...prev.categories, cleaned],
    }));
    setFeedback(`"${cleaned}" kategorisi eklendi.`);
    return cleaned;
  };

  const handleDeleteCategory = (name: string) => {
    setState((prev) => {
      if (prev.categories.length <= 1) return prev;
      return {
        ...prev,
        categories: prev.categories.filter((c) => c !== name),
      };
    });
    setFeedback(`"${name}" kategorisi silindi.`);
  };

  const handleLogStudyMinutes = (minutes: number) => {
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
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const validated = validateImportedState(parsed);
      if (!validated) {
        setFeedback('Geçersiz yedek dosyası formatı.');
        return;
      }
      setLocalCorrupted(false);
      setLocalStorageError(null);
      setState(validated);
      setFeedback('Yedek başarıyla yüklendi.');
    } catch {
      setFeedback('Yedek dosyası okunamadı.');
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <Sidebar
        courses={state.courses}
        activeCourseId={activeCourse?.id ?? null}
        activeView={activeView}
        theme={state.theme}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onSelectView={setActiveView}
        onSelectCourse={(id) => {
          setState((prev) => ({ ...prev, activeCourseId: id }));
          setActiveVideoId(null);
        }}
        onDeleteCourse={handleDeleteCourse}
        onOpenAddModal={() => setAddModalOpen(true)}
        onToggleTheme={() =>
          setState((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }))
        }
        onExportBackup={() => {
          exportStudyStateJson(state);
          setFeedback('Yerel çalışma verileriniz JSON olarak indirildi.');
        }}
        onImportBackup={handleImportBackup}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean SaaS Top Bar: Breadcrumb on Left, User Profile Menu on Right */}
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
              {activeCourse && (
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

          <UserProfileMenu
            googleUser={googleUser}
            authLoading={googleAuthLoading}
            stats={profileStats}
            cloudStatus={cloudStatus}
            cloudLastSyncedAt={cloudLastSyncedAt}
            cloudError={cloudError}
            isOnline={isOnline}
            onGoogleSignIn={handleGoogleSignIn}
            onGoogleSignOut={handleGoogleSignOut}
            onSyncNow={handleManualSyncNow}
            onReloadFromCloud={handleReloadFromCloud}
          />
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 pb-16">
          {/* Visible Turkish Alerts: Offline, Cloud Errors, or Corrupted Local Data */}
          {!isOnline && (
            <div
              role="status"
              className="mb-5 flex items-center gap-2.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200"
            >
              <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Çevrimdışı moddasınız. Değişiklikleriniz önbellekte saklanır ve internet bağlantısı döndüğünde Firebase bulut veritabanıyla otomatik eşitlenir.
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
                {googleUser && (
                  <button
                    type="button"
                    onClick={handleManualSyncNow}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tekrar Dene</span>
                  </button>
                )}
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

          {localStorageError && (
            <div
              role="alert"
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="leading-relaxed">{localStorageError}</span>
              </div>
              {localCorrupted && (
                <button
                  type="button"
                  onClick={handleResetCorruptedLocal}
                  className="rounded-lg border border-amber-400 dark:border-amber-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/60 transition-colors whitespace-nowrap shrink-0"
                >
                  Temiz Veri ile Başla
                </button>
              )}
            </div>
          )}

          {!activeCourse || !metrics ? (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-6 py-16 text-center max-w-xl mx-auto space-y-4">
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                İlk Çalışma Programınızı Oluşturun
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                Bir YouTube oynatma listesi bağlantısı yapıştırın; DersRotası sizin için günlük çalışma çizelgesini ve tahmini bitiş tarihini hemen oluştursun.
              </p>
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 dark:bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Oynatma Listesi Ekle</span>
              </button>
            </section>
          ) : (
            <>
              {activeView === 'overview' && (
                <OverviewView
                  course={activeCourse}
                  schedule={schedule}
                  metrics={metrics}
                  onToggleComplete={handleToggleComplete}
                  onOpenInStudio={handleOpenInStudio}
                  onPullOverdueToToday={handlePullOverdueToToday}
                  onNavigateSchedule={() => setActiveView('schedule')}
                  onNavigateVideos={() => setActiveView('videos')}
                />
              )}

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
                  onDeleteVideo={handleDeleteVideo}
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
            </>
          )}
        </main>
      </div>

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

      <CloudSyncConflictModal
        open={Boolean(cloudConflict)}
        busy={conflictBusy}
        cloudState={cloudConflict?.cloudState ?? null}
        cloudUpdatedAtIso={cloudConflict?.cloudUpdatedAtIso ?? null}
        localState={state}
        onUseCloud={handleResolveUseCloud}
        onUseLocal={handleResolveUseLocal}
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
