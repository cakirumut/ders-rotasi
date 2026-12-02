import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Plus } from 'lucide-react';
import type { ActiveView, CoursePlaylist, StudyAppState, StudyPlanSettings } from './types/study';
import {
  exportStudyStateJson,
  loadStudyState,
  saveStudyState,
  validateImportedState,
} from './utils/storage';
import {
  computeCourseMetrics,
  generateStudySchedule,
  getTodayIso,
} from './utils/scheduler';
import {
  clearDriveAccessToken,
  clearYouTubeAccessToken,
  initGoogleAuth,
  signInForDrive,
  signInForYouTube,
  signOutGoogle,
  type GoogleAccountProfile,
} from './utils/googleAuth';
import {
  DRIVE_FOLDER_NAME,
  DriveAuthError,
  compareSyncTimestamps,
  inspectDriveBackup,
  saveStateToDrive,
  type DriveBackupSummary,
} from './utils/googleDriveSync';
import { Sidebar } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { ScheduleView } from './components/ScheduleView';
import { VideoListView } from './components/VideoListView';
import { StudioView } from './components/StudioView';
import { AddPlaylistModal } from './components/AddPlaylistModal';
import { UserProfileMenu } from './components/UserProfileMenu';
import { DriveSyncConfirmModal } from './components/DriveSyncConfirmModal';

const VIEW_LABELS: Record<ActiveView, string> = {
  overview: 'Genel Bakış',
  schedule: 'Çalışma Çizelgesi',
  videos: 'Video Listesi',
  studio: 'Odak Stüdyosu',
};

export default function App() {
  const [state, setState] = useState<StudyAppState>(() => loadStudyState());
  const [activeView, setActiveView] = useState<ActiveView>('overview');
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Google account & separate in-memory OAuth access tokens (never stored in localStorage)
  const [googleUser, setGoogleUser] = useState<GoogleAccountProfile | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const [youtubeAccessToken, setYouTubeAccessToken] = useState<string | null>(null);
  const [driveAuthLoading, setDriveAuthLoading] = useState(false);
  const [youtubeAuthLoading, setYouTubeAuthLoading] = useState(false);

  // Google Drive folder sync state
  const [driveBackup, setDriveBackup] = useState<DriveBackupSummary | null>(null);
  const [driveChecking, setDriveChecking] = useState(false);
  const [driveSyncing, setDriveSyncing] = useState(false);
  const [driveAutoSync, setDriveAutoSync] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveConfirmMode, setDriveConfirmMode] = useState<'save' | 'restore' | null>(null);

  const lastSyncedSnapshotRef = useRef<string>('');
  const driveBackupRef = useRef<DriveBackupSummary | null>(null);
  driveBackupRef.current = driveBackup;
  const stateRef = useRef<StudyAppState>(state);
  stateRef.current = state;

  const serializeForSyncDiff = (s: StudyAppState): string =>
    JSON.stringify({
      courses: s.courses,
      activeCourseId: s.activeCourseId,
      categories: s.categories,
      dailyLog: s.dailyLog,
      theme: s.theme,
    });

  // Initialize Firebase Google Auth listener
  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (profile, tokens) => {
        setGoogleUser(profile);
        setDriveAccessToken(tokens.driveAccessToken);
        setYouTubeAccessToken(tokens.youtubeAccessToken);
        if (!tokens.driveAccessToken) {
          setDriveAutoSync(false);
        }
      },
      () => {
        setGoogleUser(null);
        setDriveAccessToken(null);
        setYouTubeAccessToken(null);
        setDriveBackup(null);
        setDriveAutoSync(false);
        setDriveError(null);
      }
    );
    return unsubscribe;
  }, []);

  // Read-only check of the user's Google Drive DersRotası folder when a Drive access token is obtained
  const refreshDriveStatus = useCallback(async (token: string, notifyIfNewer = false) => {
    setDriveChecking(true);
    setDriveError(null);
    try {
      const summary = await inspectDriveBackup(token);
      setDriveBackup(summary);
      if (notifyIfNewer && summary.remoteState) {
        const cmp = compareSyncTimestamps(stateRef.current.updatedAt, summary.modifiedTime);
        if (cmp === 'remote-newer' || cmp === 'unknown') {
          setFeedback(
            `Google Drive'da "${DRIVE_FOLDER_NAME}" yedeğiniz bulundu. Profil menüsünden yükleyebilirsiniz.`
          );
        }
      }
    } catch (err) {
      if (err instanceof DriveAuthError && err.status === 401) {
        clearDriveAccessToken();
        setDriveAccessToken(null);
        setDriveAutoSync(false);
      }
      setDriveError(
        err instanceof Error ? err.message : 'Google Drive klasörü kontrol edilemedi.'
      );
    } finally {
      setDriveChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!driveAccessToken) return;
    void refreshDriveStatus(driveAccessToken, true);
  }, [driveAccessToken, refreshDriveStatus]);

  // Persist study progress & playlists to localStorage on every state update
  useEffect(() => {
    saveStudyState({ ...state, updatedAt: new Date().toISOString() });
  }, [state]);

  // Debounced auto-sync to Google Drive ONLY after the user explicitly enables it in the confirmation modal
  useEffect(() => {
    if (!driveAutoSync || !driveAccessToken) return;
    const snapshot = serializeForSyncDiff(state);
    if (snapshot === lastSyncedSnapshotRef.current) return;

    const timer = window.setTimeout(async () => {
      setDriveSyncing(true);
      setDriveError(null);
      try {
        const existing = driveBackupRef.current;
        const result = await saveStateToDrive(driveAccessToken, stateRef.current, {
          folderId: existing?.folderId,
          fileId: existing?.fileId,
        });
        lastSyncedSnapshotRef.current = serializeForSyncDiff(stateRef.current);
        setDriveBackup({
          folderId: result.folderId,
          folderUrl: result.folderUrl,
          fileId: result.fileId,
          modifiedTime: result.modifiedTime,
          remoteState: stateRef.current,
        });
      } catch (err) {
        if (err instanceof DriveAuthError && err.status === 401) {
          clearDriveAccessToken();
          setDriveAccessToken(null);
          setDriveAutoSync(false);
        }
        setDriveError(
          err instanceof Error ? err.message : 'Google Drive otomatik kaydı tamamlanamadı.'
        );
      } finally {
        setDriveSyncing(false);
      }
    }, 2500);

    return () => window.clearTimeout(timer);
  }, [state, driveAutoSync, driveAccessToken]);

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

  const handleDriveSignIn = async (loginHintEmail?: string): Promise<string | null> => {
    setDriveAuthLoading(true);
    try {
      const result = await signInForDrive(loginHintEmail);
      setGoogleUser(result.profile);
      setDriveAccessToken(result.driveAccessToken);
      setYouTubeAccessToken(result.youtubeAccessToken);
      setDriveError(null);
      setFeedback(
        loginHintEmail
          ? `Google Drive erişimi açıldı (${result.profile.displayName}).`
          : `Google Drive bağlandı (${result.profile.displayName}).`
      );
      return result.accessToken;
    } catch (err) {
      setFeedback(formatPopupAuthError(err, 'Google Drive bağlantısı kurulamadı. Lütfen tekrar deneyin.'));
      return null;
    } finally {
      setDriveAuthLoading(false);
    }
  };

  const handleYouTubeSignIn = async (loginHintEmail?: string): Promise<string | null> => {
    setYouTubeAuthLoading(true);
    try {
      const result = await signInForYouTube(loginHintEmail);
      setGoogleUser(result.profile);
      setDriveAccessToken(result.driveAccessToken);
      setYouTubeAccessToken(result.youtubeAccessToken);
      if (!result.driveAccessToken) {
        setDriveBackup(null);
        setDriveAutoSync(false);
        setDriveError(null);
      }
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
    await signOutGoogle();
    setGoogleUser(null);
    setDriveAccessToken(null);
    setYouTubeAccessToken(null);
    setDriveBackup(null);
    setDriveAutoSync(false);
    setDriveError(null);
    setDriveConfirmMode(null);
    setFeedback('Google hesabı bağlantısı kesildi.');
  };

  const handleYouTubeTokenExpired = () => {
    clearYouTubeAccessToken();
    setYouTubeAccessToken(null);
  };

  const handleConfirmDriveSave = async (enableAutoSync: boolean) => {
    if (!driveAccessToken) {
      setDriveConfirmMode(null);
      setFeedback('Kaydetmek için önce profil menüsünden Drive erişimini açın.');
      return;
    }
    setDriveSyncing(true);
    setDriveError(null);
    try {
      const existing = driveBackupRef.current;
      const result = await saveStateToDrive(driveAccessToken, stateRef.current, {
        folderId: existing?.folderId,
        fileId: existing?.fileId,
      });
      lastSyncedSnapshotRef.current = serializeForSyncDiff(stateRef.current);
      setDriveBackup({
        folderId: result.folderId,
        folderUrl: result.folderUrl,
        fileId: result.fileId,
        modifiedTime: result.modifiedTime,
        remoteState: stateRef.current,
      });
      setDriveAutoSync(enableAutoSync);
      setDriveConfirmMode(null);
      setFeedback(
        enableAutoSync
          ? `Verileriniz "${DRIVE_FOLDER_NAME}" Drive klasörüne kaydedildi ve otomatik kayıt açıldı.`
          : `Verileriniz "${DRIVE_FOLDER_NAME}" Drive klasörüne kaydedildi.`
      );
    } catch (err) {
      if (err instanceof DriveAuthError && err.status === 401) {
        clearDriveAccessToken();
        setDriveAccessToken(null);
        setDriveAutoSync(false);
      }
      const message =
        err instanceof Error ? err.message : 'Google Drive kaydı tamamlanamadı.';
      setDriveError(message);
      setDriveConfirmMode(null);
      setFeedback(message);
    } finally {
      setDriveSyncing(false);
    }
  };

  const handleConfirmDriveRestore = () => {
    const remote = driveBackup?.remoteState;
    if (!remote) {
      setDriveConfirmMode(null);
      return;
    }
    lastSyncedSnapshotRef.current = serializeForSyncDiff(remote);
    setState(remote);
    setActiveVideoId(null);
    setDriveConfirmMode(null);
    setFeedback(`"${DRIVE_FOLDER_NAME}" Drive klasöründeki verileriniz yüklendi.`);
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
            driveAccessToken={driveAccessToken}
            driveAuthLoading={driveAuthLoading}
            stats={profileStats}
            driveBackup={driveBackup}
            driveChecking={driveChecking}
            driveSyncing={driveSyncing}
            driveAutoSync={driveAutoSync}
            driveError={driveError}
            onDriveSignIn={handleDriveSignIn}
            onGoogleSignOut={handleGoogleSignOut}
            onRequestDriveSave={() => setDriveConfirmMode('save')}
            onRequestDriveRestore={() => setDriveConfirmMode('restore')}
            onRefreshDriveStatus={() => {
              if (driveAccessToken) {
                void refreshDriveStatus(driveAccessToken, false);
              }
            }}
            onDisableDriveAutoSync={() => {
              setDriveAutoSync(false);
              setFeedback('Otomatik Drive senkronizasyonu durduruldu.');
            }}
          />
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 pb-16">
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

      <DriveSyncConfirmModal
        mode={driveConfirmMode}
        busy={driveSyncing}
        hasExistingRemoteFile={Boolean(driveBackup?.fileId)}
        remoteModifiedTime={driveBackup?.modifiedTime ?? null}
        localCourseCount={state.courses.length}
        localVideoCount={profileStats.totalVideos}
        localCategoryCount={state.categories.length}
        remoteCourseCount={driveBackup?.remoteState?.courses.length ?? 0}
        remoteVideoCount={
          driveBackup?.remoteState?.courses.reduce((s, c) => s + c.videos.length, 0) ?? 0
        }
        initialAutoSync={driveAutoSync}
        onCancel={() => setDriveConfirmMode(null)}
        onConfirmSave={handleConfirmDriveSave}
        onConfirmRestore={handleConfirmDriveRestore}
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
