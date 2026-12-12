import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ActiveView, StudyAppState } from '../types/study';
import { testFirestoreConnection } from '../firebase';
import { createEmptySafeState } from '../utils/storage';
import {
  MAX_BACKUP_FILE_BYTES,
  buildBackupFilename,
  parseBackupJson,
  serializeBackupJson,
  type ParseBackupSuccess,
} from '../utils/backupJson';
import { getTodayIso, type CheckedSegmentOverride } from '../utils/scheduler';
import {
  rebuildDailyLogFromCourses,
  reconcileDailyLogWithCourses,
} from '../utils/studyStats';
import { applyStudyMinutesLog, applyWatchedSecondsUpdate, type ToggleUndoStore } from '../utils/videoProgress';
import { writeRecentWatchedHistory, type RecentWatchedEntry } from '../utils/recentWatched';
import {
  clearYouTubeAccessToken,
  initGoogleAuth,
  signInForYouTube,
  signInWithGoogle,
  signOutGoogle,
  type GoogleAccountProfile,
} from '../utils/googleAuth';
import { formatFirestoreErrorTurkish } from '../utils/firestoreErrors';
import { FirestoreSyncCoordinator } from '../utils/firestoreSyncCoordinator';
import { flushDirtyStateToCloud, loadUserCloudSnapshot } from '../utils/firestoreSync';
import {
  loadGuestState,
  readGuestActiveFlag,
  resetGuestState,
  saveGuestState,
  shouldAutoStartGuestFromSearch,
  writeGuestActiveFlag,
} from '../utils/guestMode';
import type { CloudSyncStatus } from '../components/UserProfileMenu';
import type { StudioPendingFlush, StudioSeekRequest } from '../components/StudioView';
import {
  formatPopupAuthError,
  type CourseTodayMinutesSession,
  type PendingConfirmAction,
} from '../utils/sessionStorageState';

const FOREGROUND_CLOUD_CHECK_THROTTLE_MS = 4000;

interface UseCloudAuthAndSyncParams {
  state: StudyAppState;
  stateRef: React.MutableRefObject<StudyAppState>;
  setState: React.Dispatch<React.SetStateAction<StudyAppState>>;
  toggleUndoStoreRef: React.MutableRefObject<ToggleUndoStore>;
  setCheckedSegmentsToday: React.Dispatch<React.SetStateAction<CheckedSegmentOverride[]>>;
  setCourseTodayMinutesState: React.Dispatch<React.SetStateAction<CourseTodayMinutesSession>>;
  setRecentWatchedHistory: React.Dispatch<React.SetStateAction<RecentWatchedEntry[]>>;
  markRecentlyWatched: (courseId: string, videoId: string) => void;
  setActiveView: React.Dispatch<React.SetStateAction<ActiveView>>;
  setActiveVideoId: React.Dispatch<React.SetStateAction<string | null>>;
  setStudioSeekRequest: React.Dispatch<React.SetStateAction<StudioSeekRequest | null>>;
  setPendingConfirm: React.Dispatch<React.SetStateAction<PendingConfirmAction | null>>;
  closeAllOverlays: () => void;
  setFeedback: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useCloudAuthAndSync({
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
  setPendingConfirm,
  closeAllOverlays,
  setFeedback,
}: UseCloudAuthAndSyncParams) {
  const [authInitialized, setAuthInitialized] = useState(false);
  const [googleUser, setGoogleUser] = useState<GoogleAccountProfile | null>(null);
  const [isGuestMode, setIsGuestMode] = useState(false);
  const [youtubeAccessToken, setYouTubeAccessToken] = useState<string | null>(null);
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [youtubeAuthLoading, setYouTubeAuthLoading] = useState(false);

  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>('idle');
  const [cloudReady, setCloudReady] = useState<boolean>(false);
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const [rebuildingSummary, setRebuildingSummary] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const googleUserRef = useRef<GoogleAccountProfile | null>(googleUser);
  googleUserRef.current = googleUser;
  const cloudReadyRef = useRef<boolean>(cloudReady);
  cloudReadyRef.current = cloudReady;
  const activeSyncUidRef = useRef<string | null>(null);
  const wasOfflineRef = useRef<boolean>(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const studioLeaveFlushRef = useRef<(() => StudioPendingFlush | null) | null>(null);
  const autoGuestAppliedRef = useRef<boolean>(false);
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

  useEffect(() => {
    void testFirestoreConnection();
  }, []);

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
    [
      stateRef,
      setState,
      toggleUndoStoreRef,
      setCheckedSegmentsToday,
      setCourseTodayMinutesState,
      setActiveVideoId,
      setFeedback,
    ]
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
        closeAllOverlays();
        setIsRestoringBackup(false);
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
  }, [
    closeAllOverlays,
    setActiveVideoId,
    setActiveView,
    setCheckedSegmentsToday,
    setCourseTodayMinutesState,
    setRecentWatchedHistory,
    setState,
    toggleUndoStoreRef,
  ]);

  // Persist Guest Mode changes locally in browser storage
  useEffect(() => {
    if (!authInitialized || googleUser || !isGuestMode) return;
    saveGuestState(state);
  }, [authInitialized, googleUser, isGuestMode, state]);

  // Load from Firebase whenever a Google user signs in
  useEffect(() => {
    if (!googleUser?.uid) return;
    if (activeSyncUidRef.current === googleUser.uid) return;
    void loadFromFirebase(googleUser.uid, false);
  }, [googleUser?.uid, loadFromFirebase]);

  const flushDirtyNow = useCallback(async (manualTrigger = false): Promise<boolean> => {
    if (!syncCoordinatorRef.current) return false;
    return syncCoordinatorRef.current.flushNow(manualTrigger);
  }, []);

  useEffect(() => {
    if (!googleUser || !cloudReady) return;
    syncCoordinatorRef.current?.onStateChanged(state);
  }, [state, googleUser, cloudReady]);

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
  }, [markRecentlyWatched, setState, stateRef]);

  // Flush pending Studio watch progress and reconcile cloud snapshots across background/foreground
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

  // Check/merge cloud on offline -> online transition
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
  }, [setFeedback]);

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
  }, [
    setActiveVideoId,
    setActiveView,
    setCheckedSegmentsToday,
    setCourseTodayMinutesState,
    setFeedback,
    setState,
    setStudioSeekRequest,
    toggleUndoStoreRef,
  ]);

  const handleExitGuestMode = useCallback(() => {
    flushStudioProgressSynchronously();
    writeGuestActiveFlag(false);
    toggleUndoStoreRef.current.clear();
    setCheckedSegmentsToday([]);
    setCourseTodayMinutesState({ dateIso: getTodayIso(), byCourse: {} });
    setRecentWatchedHistory([]);
    writeRecentWatchedHistory([]);
    setIsGuestMode(false);
    closeAllOverlays();
    setActiveView('home');
    setActiveVideoId(null);
    setStudioSeekRequest(null);
    setState((prev) => ({ ...createEmptySafeState(), theme: prev.theme }));
    setFeedback('Misafir modundan çıkıldı.');
  }, [
    closeAllOverlays,
    flushStudioProgressSynchronously,
    setActiveVideoId,
    setActiveView,
    setCheckedSegmentsToday,
    setCourseTodayMinutesState,
    setFeedback,
    setRecentWatchedHistory,
    setState,
    setStudioSeekRequest,
    toggleUndoStoreRef,
  ]);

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
  }, [
    setActiveVideoId,
    setCheckedSegmentsToday,
    setCourseTodayMinutesState,
    setFeedback,
    setRecentWatchedHistory,
    setState,
    setStudioSeekRequest,
    toggleUndoStoreRef,
  ]);

  const handleYouTubeSignIn = useCallback(
    async (loginHintEmail?: string): Promise<string | null> => {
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
    },
    [setFeedback]
  );

  const handleGoogleSignOut = useCallback(async () => {
    flushStudioProgressSynchronously();
    clearPendingDebounce();
    if (cloudReady) {
      await flushDirtyNow(false);
    }
    await signOutGoogle();
    setFeedback('Oturum kapatıldı.');
  }, [
    flushStudioProgressSynchronously,
    clearPendingDebounce,
    cloudReady,
    flushDirtyNow,
    setFeedback,
  ]);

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
  }, [rebuildingSummary, clearPendingDebounce, setFeedback, setState, stateRef]);

  const applyRestoredBackup = useCallback(
    (parsed: ParseBackupSuccess) => {
      toggleUndoStoreRef.current.clear();
      setCheckedSegmentsToday([]);
      setCourseTodayMinutesState({ dateIso: getTodayIso(), byCourse: {} });
      setRecentWatchedHistory([]);
      writeRecentWatchedHistory([]);
      stateRef.current = parsed.state;
      setState(parsed.state);
      setActiveVideoId(null);
      setActiveView('home');
      closeAllOverlays();
      const skippedNote =
        parsed.stats.skippedCourses > 0
          ? ` (${parsed.stats.skippedCourses} geçersiz kayıt atlandı)`
          : '';
      setFeedback(
        `Yedek geri yüklendi: ${parsed.stats.activeCourses} aktif ders, ${parsed.stats.totalVideos} video.${skippedNote}`
      );
    },
    [
      closeAllOverlays,
      setActiveVideoId,
      setActiveView,
      setCheckedSegmentsToday,
      setCourseTodayMinutesState,
      setFeedback,
      setRecentWatchedHistory,
      setState,
      stateRef,
      toggleUndoStoreRef,
    ]
  );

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
  }, [setFeedback, stateRef]);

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
    [applyRestoredBackup, setFeedback, setPendingConfirm, stateRef]
  );

  const handleEnterGoogleAuth = useCallback(() => {
    void handleGoogleSignIn();
  }, [handleGoogleSignIn]);

  return {
    authInitialized,
    googleUser,
    isGuestMode,
    youtubeAccessToken,
    googleAuthLoading,
    youtubeAuthLoading,
    cloudStatus,
    cloudReady,
    cloudLastSyncedAt,
    cloudError,
    setCloudError,
    isRestoringBackup,
    rebuildingSummary,
    isOnline,
    registerStudioLeaveFlush,
    flushStudioProgressSynchronously,
    handleGoogleSignIn,
    handleEnterGoogleAuth,
    handleEnterGuestMode,
    handleExitGuestMode,
    handleResetGuestData,
    handleYouTubeSignIn,
    handleGoogleSignOut,
    handleYouTubeTokenExpired,
    handleManualSyncNow,
    handleReloadFromCloud,
    handleRebuildStudySummaryFromFirebase,
    applyRestoredBackup,
    handleExportBackup,
    handleSelectBackupFile,
  };
}
