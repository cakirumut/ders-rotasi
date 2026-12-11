import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { CoursePlaylist, StudyGoalMode, StudyPlanSettings, VideoItem } from '../types/study';
import { auth } from '../firebase';
import type { GoogleAccountProfile } from '../utils/googleAuth';
import {
  extractYouTubePlaylistId,
  formatDurationTurkish,
} from '../utils/playlistParser';
import {
  YouTubeAuthError,
  fetchAuthenticatedYouTubePlaylist,
} from '../utils/youtubeApi';
import {
  DAILY_MINUTES_STEP,
  DEFAULT_TARGET_DAYS,
  MAX_DAILY_MINUTES,
  MIN_DAILY_MINUTES,
  TURKISH_DAY_SHORT,
  addDaysIso,
  computeSchedulePaceSummary,
  computeSuggestedTargetDays,
  formatTurkishDate,
  formatTurkishShortDate,
  generateStudySchedule,
  getTodayIso,
} from '../utils/scheduler';
import { CategorySelect } from './CategorySelect';
import { GoogleSignInButton } from './GoogleSignInButton';
import { detectCourseCategory } from '../utils/categoryDetector';
import { cleanPlaylistVideoTitles } from '../utils/titleCleaner';
import { getGuestSamplePlaylist } from '../utils/guestMode';

interface AddPlaylistModalProps {
  open: boolean;
  categories: string[];
  googleUser: GoogleAccountProfile | null;
  isGuest?: boolean;
  youtubeAccessToken: string | null;
  youtubeAuthLoading: boolean;
  onAddCategory: (name: string) => string | null;
  onDeleteCategory: (name: string) => void;
  onYouTubeSignIn: (loginHintEmail?: string) => Promise<string | null>;
  onYouTubeTokenExpired: () => void;
  onClose: () => void;
  onCreateCourse: (course: CoursePlaylist) => void;
}

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2];

interface FetchedPlaylistResponse {
  playlistId: string;
  title: string;
  channel: string;
  sourceUrl: string;
  authenticated?: boolean;
  truncated?: boolean;
  videos: {
    youtubeId: string;
    title: string;
    durationSeconds: number;
    channel: string;
    thumbnailUrl: string;
  }[];
}

export function AddPlaylistModal({
  open,
  categories,
  googleUser,
  isGuest = false,
  youtubeAccessToken,
  youtubeAuthLoading,
  onAddCategory,
  onDeleteCategory,
  onYouTubeSignIn,
  onYouTubeTokenExpired,
  onClose,
  onCreateCourse,
}: AddPlaylistModalProps) {
  // YouTube fetch state
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [fetched, setFetched] = useState<FetchedPlaylistResponse | null>(null);
  const fetchReqIdRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);

  // Course & schedule settings
  const [courseTitle, setCourseTitle] = useState('');
  const [titleManuallyEdited, setTitleManuallyEdited] = useState(false);
  const [category, setCategory] = useState<string>(() => categories[categories.length - 1] || 'Genel');
  const [categoryManuallyEdited, setCategoryManuallyEdited] = useState(false);
  const [manageCategoriesOpen, setManageCategoriesOpen] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [goalMode, setGoalMode] = useState<StudyGoalMode>('days');
  const [targetDays, setTargetDays] = useState<number>(DEFAULT_TARGET_DAYS);
  const [targetDaysManuallyEdited, setTargetDaysManuallyEdited] = useState(false);
  const [targetEndDate, setTargetEndDate] = useState<string>(() => addDaysIso(getTodayIso(), 14));
  const [dailyMinutes, setDailyMinutes] = useState(60);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.25);
  const [studyDays, setStudyDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startDate, setStartDate] = useState<string>(getTodayIso());
  const [cleanTopicTitles, setCleanTopicTitles] = useState(true);

  useEffect(() => {
    if (categories.length > 0 && !categories.includes(category)) {
      setCategory(categories[0]);
    }
  }, [categories, category]);

  useEffect(() => {
    if (targetEndDate < startDate) {
      setTargetEndDate(addDaysIso(startDate, Math.max(1, targetDays - 1)));
    }
  }, [startDate, targetEndDate, targetDays]);

  const resetAndClose = useCallback(() => {
    const today = getTodayIso();
    fetchReqIdRef.current += 1;
    fetchAbortRef.current?.abort();
    fetchAbortRef.current = null;
    setFetching(false);
    setPlaylistUrl('');
    setFetchError('');
    setFetched(null);
    setCourseTitle('');
    setTitleManuallyEdited(false);
    setCategoryManuallyEdited(false);
    setManageCategoriesOpen(false);
    setNewCategoryInput('');
    setCategoryError('');
    setGoalMode('days');
    setTargetDays(DEFAULT_TARGET_DAYS);
    setTargetDaysManuallyEdited(false);
    setTargetEndDate(addDaysIso(today, 14));
    setDailyMinutes(60);
    setPlaybackSpeed(1.25);
    setStudyDays([1, 2, 3, 4, 5]);
    setStartDate(today);
    setCleanTopicTitles(true);
    onClose();
  }, [onClose]);

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        resetAndClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, resetAndClose]);

  const cleanedVideoTitles = useMemo(() => {
    if (!fetched || fetched.videos.length === 0) return [];
    return cleanPlaylistVideoTitles(
      fetched.videos.map((v) => v.title),
      { playlistTitle: fetched.title, channel: fetched.channel }
    );
  }, [fetched]);

  const cleanedPreviewSamples = useMemo(() => {
    if (!fetched) return [];
    const samples: { raw: string; clean: string }[] = [];
    for (let i = 0; i < fetched.videos.length; i++) {
      const raw = fetched.videos[i].title;
      const clean = cleanedVideoTitles[i] ?? raw;
      if (clean !== raw) {
        samples.push({ raw, clean });
        if (samples.length >= 2) break;
      }
    }
    return samples;
  }, [fetched, cleanedVideoTitles]);

  const livePreview = useMemo(() => {
    if (!open || goalMode === 'free' || !fetched || fetched.videos.length === 0) return null;
    const today = getTodayIso();
    const previewCourse: CoursePlaylist = {
      id: 'preview-course',
      title: fetched.title,
      category: 'Genel',
      createdAt: today,
      videos: fetched.videos.map((v, idx) => ({
        id: `preview-v-${idx}`,
        youtubeId: v.youtubeId,
        title: v.title,
        durationSeconds: v.durationSeconds,
        watchedSeconds: 0,
        completed: false,
        notes: '',
      })),
      plan: {
        dailyMinutes,
        goalMode,
        ...(goalMode === 'days' ? { targetDays } : {}),
        ...(goalMode === 'date' ? { targetEndDate } : {}),
        studyDays,
        playbackSpeed,
        startDate,
        bufferMinutesPerVideo: 0,
      },
      manualDayOverrides: {},
    };
    const schedule = generateStudySchedule(previewCourse, today);
    const pace = computeSchedulePaceSummary(previewCourse, schedule);
    return { schedule, pace };
  }, [
    open,
    fetched,
    dailyMinutes,
    goalMode,
    targetDays,
    targetEndDate,
    studyDays,
    playbackSpeed,
    startDate,
  ]);

  if (!open) return null;

  const handleAddCategorySubmit = () => {
    const trimmed = newCategoryInput.trim();
    if (!trimmed) {
      setCategoryError('Bir kategori adı gir.');
      return;
    }
    const added = onAddCategory(trimmed);
    if (!added) {
      setCategoryError('Bu kategori zaten listede mevcut.');
      return;
    }
    setCategory(added);
    setCategoryManuallyEdited(true);
    setNewCategoryInput('');
    setCategoryError('');
  };

  const handleRemoveCategory = (name: string) => {
    if (categories.length <= 1) return;
    if (category === name) {
      const next = categories.find((c) => c !== name);
      if (next) setCategory(next);
    }
    onDeleteCategory(name);
    setCategoryError('');
  };

  const toggleDay = (dayIdx: number) => {
    setStudyDays((prev) => {
      if (prev.includes(dayIdx)) {
        if (prev.length === 1) return prev;
        return prev.filter((d) => d !== dayIdx);
      }
      return [...prev, dayIdx].sort((a, b) => a - b);
    });
  };

  const applyPlaylistMetadata = (data: FetchedPlaylistResponse) => {
    const sampleTitles = data.videos.slice(0, 6).map((v) => v.title);
    if (!titleManuallyEdited) {
      setCourseTitle(data.title);
    }
    if (!categoryManuallyEdited) {
      setCategory(detectCourseCategory(data.title, data.channel, categories, sampleTitles));
    }
    if (!targetDaysManuallyEdited && data.videos.length > 0) {
      const suggested = computeSuggestedTargetDays(
        data.videos.map((v) => ({ durationSeconds: v.durationSeconds, completed: false })),
        { playbackSpeed, bufferMinutesPerVideo: 0 }
      );
      setTargetDays(suggested);
    }
  };

  const fetchByListId = async (listId: string, rawInputUrl: string, explicitToken?: string | null) => {
    const reqId = ++fetchReqIdRef.current;
    fetchAbortRef.current?.abort();
    const abortController = new AbortController();
    fetchAbortRef.current = abortController;
    setFetchError('');
    setFetched(null);
    setFetching(true);

    const tokenToUse = explicitToken !== undefined ? explicitToken : youtubeAccessToken;

    try {
      // 1. If YouTube access token is active, use YouTube Data API v3 directly (supports Katıl & private lists)
      if (tokenToUse) {
        try {
          const authData = await fetchAuthenticatedYouTubePlaylist(listId, tokenToUse);
          if (reqId !== fetchReqIdRef.current) return;
          setFetched(authData);
          applyPlaylistMetadata(authData);
          return;
        } catch (err) {
          if (reqId !== fetchReqIdRef.current) return;
          if (err instanceof YouTubeAuthError && err.status === 401) {
            onYouTubeTokenExpired();
            setFetchError(
              'YouTube erişim süresi doldu. Yukarıdan "YouTube Erişimini Aç" butonuna tıkla.'
            );
            return;
          }
          // Fall through to public backend route if YouTube API returned an error
        }
      }

      // 2. Guest demo fallback OR authenticated backend route for public/unlisted playlists
      const currentUser = auth.currentUser;
      if (!currentUser) {
        if (isGuest) {
          const sample = getGuestSamplePlaylist();
          if (listId === sample.playlistId || listId.startsWith('PLDemo')) {
            setFetched(sample);
            applyPlaylistMetadata(sample);
          } else if (reqId === fetchReqIdRef.current) {
            setFetchError(
              'Misafir modunda gerçek YouTube listeleri çekilemez. Yukarıdaki "Örnek Liste Yükle" butonuyla test edebilir veya Google ile giriş yapabilirsin.'
            );
          }
          return;
        }
        if (reqId === fetchReqIdRef.current) {
          setFetchError('Oynatma listesi getirmek için Google hesabınla giriş yap.');
        }
        return;
      }

      let idToken = await currentUser.getIdToken();
      let res = await fetch('/api/playlist', {
        method: 'POST',
        signal: abortController.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ url: rawInputUrl }),
      });

      if (res.status === 401) {
        idToken = await currentUser.getIdToken(true);
        res = await fetch('/api/playlist', {
          method: 'POST',
          signal: abortController.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ url: rawInputUrl }),
        });
      }

      const data = (await res.json().catch(() => null)) as
        | (FetchedPlaylistResponse & { error?: string })
        | null;
      if (reqId !== fetchReqIdRef.current) return;
      if (!res.ok || !data) {
        const baseErr = data?.error || 'Oynatma listesi alınamadı.';
        if (res.status === 401 || res.status === 403 || res.status === 429 || tokenToUse) {
          setFetchError(baseErr);
        } else if (googleUser) {
          setFetchError(
            `${baseErr} Katıl üyeliğine özel veya gizli bir listeyse yukarıdan "YouTube Erişimini Aç" butonuna tıkla.`
          );
        } else {
          setFetchError(
            `${baseErr} Katıl üyeliğine özel veya gizli bir listeyse yukarıdan "YouTube ile Bağlan" seçeneğini kullan.`
          );
        }
        return;
      }
      setFetched(data);
      applyPlaylistMetadata(data);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (reqId === fetchReqIdRef.current) {
        setFetchError('Sunucuya ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.');
      }
    } finally {
      if (fetchAbortRef.current === abortController) {
        fetchAbortRef.current = null;
      }
      if (reqId === fetchReqIdRef.current) {
        setFetching(false);
      }
    }
  };

  const handleFetchYouTube = async (e: React.FormEvent) => {
    e.preventDefault();
    setFetchError('');
    setFetched(null);

    const listId = extractYouTubePlaylistId(playlistUrl);
    if (!listId) {
      setFetchError(
        'Geçerli bir YouTube oynatma listesi linki gir (ör. https://www.youtube.com/playlist?list=PL...).'
      );
      return;
    }

    await fetchByListId(listId, playlistUrl.trim());
  };

  const handleLoadGuestSample = () => {
    const sample = getGuestSamplePlaylist();
    setFetchError('');
    setPlaylistUrl(sample.sourceUrl);
    setTitleManuallyEdited(false);
    setCategoryManuallyEdited(false);
    setFetched(sample);
    applyPlaylistMetadata(sample);
  };

  const handleConnectOrRefreshInModal = async () => {
    setFetchError('');
    const token = await onYouTubeSignIn(googleUser?.email || undefined);
    if (token && playlistUrl.trim()) {
      const listId = extractYouTubePlaylistId(playlistUrl);
      if (listId) {
        await fetchByListId(listId, playlistUrl.trim(), token);
      }
    }
  };

  const handleCreate = () => {
    if (!fetched || fetched.videos.length === 0) {
      setFetchError('Önce geçerli bir YouTube oynatma listesi bağlantısı getirmen gerekiyor.');
      return;
    }

    const resolvedAvgDaily = livePreview
      ? Math.max(15, Math.min(600, livePreview.pace.avgMinutesPerDay || dailyMinutes))
      : dailyMinutes;

    const plan: StudyPlanSettings = {
      dailyMinutes: goalMode === 'minutes' ? dailyMinutes : goalMode === 'free' ? 60 : resolvedAvgDaily,
      goalMode,
      ...(goalMode === 'days' ? { targetDays } : {}),
      ...(goalMode === 'date' ? { targetEndDate } : {}),
      studyDays,
      playbackSpeed,
      startDate,
      bufferMinutesPerVideo: 0,
    };

    const finalTitle = courseTitle.trim() || fetched.title;
    const nowId = `course-${Date.now()}`;
    const videos: VideoItem[] = fetched.videos.map((v, idx) => ({
      id: `${nowId}-v${idx + 1}`,
      youtubeId: v.youtubeId,
      title: cleanTopicTitles ? cleanedVideoTitles[idx] || v.title : v.title,
      durationSeconds: v.durationSeconds,
      watchedSeconds: 0,
      completed: false,
      notes: '',
      channel: v.channel,
      thumbnailUrl: v.thumbnailUrl,
    }));

    onCreateCourse({
      id: nowId,
      title: finalTitle,
      channel: fetched.channel,
      sourceUrl: fetched.sourceUrl,
      category,
      createdAt: getTodayIso(),
      videos,
      plan,
      manualDayOverrides: {},
    });
    resetAndClose();
  };

  const activeVideosCount = fetched?.videos.length || 0;
  const activeTotalSeconds = (fetched?.videos || []).reduce((s, v) => s + v.durationSeconds, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60 dark:bg-page/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-playlist-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) resetAndClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-line-strong dark:border-line bg-surface shadow-xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line shrink-0">
          <h2
            id="add-playlist-title"
            className="font-display text-lg font-bold text-ink"
          >
            Yeni Oynatma Listesi ve Program Oluştur
          </h2>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Pencereyi kapat"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="space-y-4">
            {/* YouTube Account Connection Strip for Katıl / Members-Only & Private Playlists */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-line bg-surface-hover/55 dark:bg-page/45 px-4 py-3">
              {googleUser && youtubeAccessToken ? (
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink truncate">
                    YouTube bağlı · {googleUser.email || googleUser.displayName}
                  </p>
                  <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
                    Katıl üyeliğine özel ve hesabına açık oynatma listeleri otomatik okunur.
                  </p>
                </div>
              ) : googleUser ? (
                <>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink truncate">
                      {googleUser.displayName} · YouTube erişimi kapalı
                    </p>
                    <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
                      Katıl veya özel listeler için YouTube erişimini tek tıkla aç.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={youtubeAuthLoading}
                      onClick={handleConnectOrRefreshInModal}
                      className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-3.5 py-1.5 text-xs font-semibold disabled:opacity-60 transition-colors whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${youtubeAuthLoading ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>YouTube Erişimini Aç</span>
                    </button>
                  </div>
                </>
              ) : isGuest ? (
                <>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink">
                      Misafir Modunda Örnek Liste Ekle
                    </p>
                    <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
                      Gerçek YouTube bağlantıları için giriş gerekir; hemen denemek için örnek liste yükleyebilirsin.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="guest-sample-playlist-btn"
                    onClick={handleLoadGuestSample}
                    className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Örnek Liste Yükle</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink">
                      Katıl videoları ve özel listeler için YouTube&apos;a bağlan
                    </p>
                    <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
                      Herkese açık listeler giriş yapmadan da eklenebilir.
                    </p>
                  </div>
                  <GoogleSignInButton
                    compact
                    loading={youtubeAuthLoading}
                    label="YouTube ile Bağlan"
                    onClick={handleConnectOrRefreshInModal}
                    className="shrink-0"
                  />
                </>
              )}
            </div>

            <form onSubmit={handleFetchYouTube} className="space-y-3">
              <label
                htmlFor="youtube-playlist-url"
                className="block text-xs font-semibold text-ink dark:text-ink-body"
              >
                YouTube Oynatma Listesi Bağlantısı
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="youtube-playlist-url"
                  type="url"
                  value={playlistUrl}
                  onChange={(e) => {
                    setPlaylistUrl(e.target.value);
                    setTitleManuallyEdited(false);
                    setCategoryManuallyEdited(false);
                  }}
                  placeholder="https://www.youtube.com/playlist?list=PL..."
                  className="min-h-[40px] flex-1 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3.5 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={fetching}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-4 py-2 text-xs font-semibold disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  {fetching ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Alınıyor...</span>
                    </>
                  ) : (
                    <span>Listeyi Getir</span>
                  )}
                </button>
              </div>

              {fetchError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs text-danger-ink"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{fetchError}</span>
                </div>
              )}

              {fetched && (
                <div className="space-y-2.5">
                  <div className="rounded-lg border border-success-line bg-success-soft px-4 py-3 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-success-ink">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{fetched.title}</span>
                    </div>
                    <p className="text-xs text-success-ink font-mono tabular-nums">
                      {fetched.channel} · {fetched.videos.length} video · Toplam{' '}
                      {formatDurationTurkish(activeTotalSeconds)}
                      {fetched.authenticated ? ' · Google hesabı ile doğrulandı' : ''}
                    </p>
                  </div>

                  {fetched.truncated && (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-lg border border-warning-line bg-warning-soft px-3.5 py-2.5 text-xs text-warning-ink"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        Bu oynatma listesinde 250&apos;den fazla video bulunuyor. Bulut depolama sınırı nedeniyle ilk 250 video eklendi.
                      </span>
                    </div>
                  )}

                  {cleanedPreviewSamples.length > 0 && (
                    <div className="rounded-lg border border-line bg-surface-hover/55 dark:bg-page/45 px-4 py-3 space-y-2">
                      <label className="flex items-start gap-2.5 cursor-pointer py-1">
                        <input
                          type="checkbox"
                          checked={cleanTopicTitles}
                          onChange={(e) => setCleanTopicTitles(e.target.checked)}
                          className="mt-0.5 h-5 w-5 rounded border-line-strong text-primary accent-primary"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <span className="block text-xs font-semibold text-ink">
                            Sadece konu adlarını al
                          </span>
                          <span className="block text-xs sm:text-sm text-ink-muted">
                            Sıra numarası, gün bilgisi (1. Gün) ve tekrar eden ders/kanal eklerini otomatik temizler.
                          </span>
                        </div>
                      </label>

                      {cleanTopicTitles && (
                        <ul className="pl-6 space-y-1 border-t border-line pt-2">
                          {cleanedPreviewSamples.map((sample, idx) => (
                            <li
                              key={idx}
                              className="text-xs text-ink-body flex flex-wrap items-baseline gap-1.5"
                            >
                              <span className="line-through text-ink-muted truncate max-w-[260px]">
                                {sample.raw}
                              </span>
                              <span aria-hidden="true" className="text-ink-muted">
                                →
                              </span>
                              <span className="font-semibold text-ink">
                                {sample.clean}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}
            </form>
          </div>

          {/* Course Title & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-4 border-t border-line items-end">
            <div className="sm:col-span-7">
              <label
                htmlFor="modal-course-title"
                className="block text-xs font-semibold text-ink dark:text-ink-body mb-1.5"
              >
                Ders / Program Adı
              </label>
              <input
                id="modal-course-title"
                type="text"
                value={courseTitle}
                onChange={(e) => {
                  const val = e.target.value;
                  setCourseTitle(val);
                  setTitleManuallyEdited(val.trim().length > 0);
                }}
                placeholder="Liste getirilince otomatik doldurulur"
                className="min-h-[38px] w-full rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3.5 py-1.5 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
              />
            </div>
            <div className="sm:col-span-5">
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="modal-course-category"
                  className="block text-xs font-semibold text-ink dark:text-ink-body"
                >
                  Kategori
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setManageCategoriesOpen((prev) => !prev);
                    setCategoryError('');
                  }}
                  className="inline-flex min-h-[32px] items-center justify-end px-1.5 text-xs font-semibold text-primary hover:underline whitespace-nowrap"
                >
                  {manageCategoriesOpen ? 'Kapat' : 'Ekle / Sil'}
                </button>
              </div>
              <CategorySelect
                id="modal-course-category"
                ariaLabel="Kategori"
                fullWidth
                align="right"
                value={category}
                options={categories}
                onChange={(val) => {
                  setCategory(val);
                  setCategoryManuallyEdited(true);
                }}
              />
            </div>
          </div>

          {/* Inline Category Manager (Add & Delete) */}
          {manageCategoriesOpen && (
            <div className="rounded-lg border border-line bg-surface-hover/55 dark:bg-page/45 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newCategoryInput}
                  onChange={(e) => {
                    setNewCategoryInput(e.target.value);
                    if (categoryError) setCategoryError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCategorySubmit();
                    }
                  }}
                  maxLength={40}
                  placeholder="Yeni kategori adı (ör. KPSS Tarih)"
                  aria-label="Yeni kategori adı"
                  className="min-h-[36px] flex-1 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCategorySubmit}
                  className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kategori Ekle</span>
                </button>
              </div>

              {categoryError && (
                <p role="alert" className="text-xs text-danger-ink">
                  {categoryError}
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                {categories.map((cat) => {
                  const isSelected = cat === category;
                  const canDelete = categories.length > 1;
                  return (
                    <div
                      key={cat}
                      className={`inline-flex items-center rounded-md border text-xs transition-colors overflow-hidden ${
                        isSelected
                          ? 'border-primary bg-accent/35 text-ink dark:bg-surface-hover dark:text-accent'
                          : 'border-line-strong bg-surface text-ink-body'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setCategory(cat);
                          setCategoryManuallyEdited(true);
                        }}
                        className="min-h-[34px] px-2.5 py-1 font-medium"
                      >
                        {cat}
                      </button>
                      <button
                        type="button"
                        disabled={!canDelete}
                        onClick={() => handleRemoveCategory(cat)}
                        aria-label={`"${cat}" kategorisini sil`}
                        title={canDelete ? 'Kategoriyi sil' : 'En az bir kategori kalmalıdır'}
                        className="inline-flex h-8 w-8 items-center justify-center text-ink-muted hover:text-danger-ink disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Initial Schedule Preferences & Finish Goal */}
          <div className="space-y-5 pt-4 border-t border-line">
            {/* Goal Mode Switcher */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink dark:text-ink-body">
                  Bitirme Hedefi
                </span>
                <div
                  role="group"
                  aria-label="Bitirme hedefi türü"
                  className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-surface-tint p-1"
                >
                  <button
                    type="button"
                    onClick={() => setGoalMode('days')}
                    aria-pressed={goalMode === 'days'}
                    className={`min-h-[34px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      goalMode === 'days'
                        ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                        : 'text-ink-body dark:text-ink-muted hover:text-ink'
                    }`}
                  >
                    Gün Sayısı
                  </button>
                  <button
                    type="button"
                    onClick={() => setGoalMode('date')}
                    aria-pressed={goalMode === 'date'}
                    className={`min-h-[34px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      goalMode === 'date'
                        ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                        : 'text-ink-body dark:text-ink-muted hover:text-ink'
                    }`}
                  >
                    Hedef Tarih
                  </button>
                  <button
                    type="button"
                    onClick={() => setGoalMode('minutes')}
                    aria-pressed={goalMode === 'minutes'}
                    className={`min-h-[34px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      goalMode === 'minutes'
                        ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                        : 'text-ink-body dark:text-ink-muted hover:text-ink'
                    }`}
                  >
                    Günlük Süre
                  </button>
                  <button
                    type="button"
                    onClick={() => setGoalMode('free')}
                    aria-pressed={goalMode === 'free'}
                    className={`min-h-[34px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      goalMode === 'free'
                        ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                        : 'text-ink-body dark:text-ink-muted hover:text-ink'
                    }`}
                  >
                    Serbest Çalışma
                  </button>
                </div>
              </div>

              {goalMode === 'days' && (
                <div className="rounded-lg border border-line bg-surface-hover/55 dark:bg-page/45 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="modal-target-days"
                      className="text-xs font-medium text-ink-body"
                    >
                      Bu listeyi kaç çalışma gününde bitirmek istersin?
                    </label>
                    <span className="font-mono text-xs font-bold tabular-nums text-primary dark:text-accent shrink-0">
                      {targetDays} günde bitir
                    </span>
                  </div>
                  <input
                    id="modal-target-days"
                    type="range"
                    min={1}
                    max={Math.max(30, Math.min(90, activeVideosCount || 60))}
                    step={1}
                    value={targetDays}
                    onChange={(e) => {
                      setTargetDays(Number(e.target.value));
                      setTargetDaysManuallyEdited(true);
                    }}
                    className="w-full accent-primary cursor-pointer"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[7, 14, 21, 30].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setTargetDays(preset);
                            setTargetDaysManuallyEdited(true);
                          }}
                          className={`min-h-[30px] rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                            targetDays === preset
                              ? 'bg-primary text-on-primary font-semibold'
                              : 'border border-line-strong bg-surface text-ink-body hover:bg-surface-hover'
                          }`}
                        >
                          {preset} gün
                        </button>
                      ))}
                    </div>
                    <span className="text-xs text-ink-muted">
                      Sıra bozulmadan dengeli dağıtılır
                    </span>
                  </div>
                </div>
              )}

              {goalMode === 'date' && (
                <div className="rounded-lg border border-line bg-surface-hover/55 dark:bg-page/45 p-3.5 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label
                      htmlFor="modal-target-end-date"
                      className="text-xs font-medium text-ink-body"
                    >
                      Hangi tarihe kadar bitirmek istersin?
                    </label>
                    <input
                      id="modal-target-end-date"
                      type="date"
                      min={startDate}
                      value={targetEndDate}
                      onChange={(e) => e.target.value && setTargetEndDate(e.target.value)}
                      className="min-h-[38px] rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 py-1.5 font-mono text-xs tabular-nums text-ink focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: '+1 hafta', days: 7 },
                      { label: '+2 hafta', days: 14 },
                      { label: '+1 ay', days: 30 },
                    ].map((opt) => {
                      const nextDate = addDaysIso(startDate, opt.days);
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => setTargetEndDate(nextDate)}
                          className={`min-h-[30px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            targetEndDate === nextDate
                              ? 'bg-primary text-on-primary font-semibold'
                              : 'border border-line-strong bg-surface text-ink-body hover:bg-surface-hover'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {goalMode === 'minutes' && (
                <div className="rounded-lg border border-line bg-surface-hover/55 dark:bg-page/45 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="modal-daily-minutes"
                      className="text-xs font-medium text-ink-body"
                    >
                      Günlük Çalışma Süresi
                    </label>
                    <span className="font-mono text-xs font-bold tabular-nums text-primary dark:text-accent">
                      {dailyMinutes} dk/gün
                    </span>
                  </div>
                  <input
                    id="modal-daily-minutes"
                    type="range"
                    min={MIN_DAILY_MINUTES}
                    max={MAX_DAILY_MINUTES}
                    step={DAILY_MINUTES_STEP}
                    value={dailyMinutes}
                    onChange={(e) => setDailyMinutes(Number(e.target.value))}
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>
              )}

              {goalMode === 'free' && (
                <div
                  data-testid="modal-free-mode-info"
                  className="rounded-lg border border-brand-sky/45 dark:border-primary/40 bg-surface-hover/55 dark:bg-page/45 p-3.5 space-y-1"
                >
                  <p className="text-xs font-semibold text-ink">
                    Takvim ve Bitiş Tarihi Olmadan Takip
                  </p>
                  <p className="text-xs sm:text-sm text-ink-body leading-relaxed">
                    Bu liste günlük çalışma çizelgesine bağlanmaz; gecikme uyarısı veya tahmini bitiş tarihi oluşturulmaz. Yalnızca video ilerlemeni ve kalan süreni takip edersin. İstersen daha sonra programa dönüştürebilirsin.
                  </p>
                </div>
              )}
            </div>

            {/* Live Smart Distribution Preview */}
            {livePreview && (
              <div
                data-testid="modal-live-pace-preview"
                className="rounded-lg border border-brand-sky/45 dark:border-primary/40 bg-surface-tint/65 dark:bg-surface-tint/80 px-4 py-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                    <Sparkles className="h-3.5 w-3.5 text-primary dark:text-accent" aria-hidden="true" />
                    <span className="font-mono tabular-nums">{livePreview.pace.paceLabel}</span>
                  </div>
                  {livePreview.pace.estimatedFinishDate && (
                    <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-ink-body">
                      <Calendar className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                      <span>
                        Bitiş: {formatTurkishDate(livePreview.pace.estimatedFinishDate)} (
                        {livePreview.pace.plannedStudyDays} gün)
                      </span>
                    </div>
                  )}
                </div>

                {/* Mini balanced load bars for first up to 14 planned days */}
                {livePreview.schedule.length > 0 && (
                  <div className="flex items-end gap-1 h-8 pt-0.5" aria-hidden="true">
                    {livePreview.schedule.slice(0, 14).map((day) => {
                      const dayMins = Math.max(1, Math.round(day.effectiveTotalSeconds / 60));
                      const peak = Math.max(1, livePreview.pace.maxMinutesPerDay);
                      const pct = Math.max(22, Math.min(100, Math.round((dayMins / peak) * 100)));
                      return (
                        <div
                          key={day.date}
                          className="flex-1 h-full flex items-end"
                          title={`${formatTurkishShortDate(day.date)}: ${dayMins} dk · ${day.videos.length} video`}
                        >
                          <div
                            className="w-full rounded-t-xs bg-primary/85 dark:bg-primary"
                            style={{ height: `${pct}%` }}
                          />
                        </div>
                      );
                    })}
                    {livePreview.schedule.length > 14 && (
                      <span className="text-xs font-mono text-ink-muted pl-1 self-center">
                        +{livePreview.schedule.length - 14}g
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Playback Speed, Start Date & Study Days */}
            <div className={`grid grid-cols-1 ${goalMode === 'free' ? '' : 'sm:grid-cols-2'} gap-4`}>
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-ink dark:text-ink-body">
                  İzleme Hızı
                </span>
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-surface-tint p-1">
                  {SPEED_OPTIONS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setPlaybackSpeed(spd)}
                      aria-pressed={playbackSpeed === spd}
                      className={`min-h-[34px] min-w-[36px] flex-1 rounded-md py-1.5 font-mono text-xs tabular-nums transition-colors ${
                        playbackSpeed === spd
                          ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                          : 'text-ink-body dark:text-ink-muted'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>

              {goalMode !== 'free' && (
                <>
                  <div className="space-y-2">
                    <label
                      htmlFor="modal-start-date"
                      className="block text-xs font-semibold text-ink dark:text-ink-body"
                    >
                      Başlangıç Tarihi
                    </label>
                    <input
                      id="modal-start-date"
                      type="date"
                      value={startDate}
                      onChange={(e) => e.target.value && setStartDate(e.target.value)}
                      className="min-h-[38px] w-full rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 py-1.5 font-mono text-xs tabular-nums text-ink focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2 space-y-2">
                    <span className="block text-xs font-semibold text-ink dark:text-ink-body">
                      Çalışma Günleri
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {WEEKDAY_ORDER.map((dayIdx) => {
                        const active = studyDays.includes(dayIdx);
                        return (
                          <button
                            key={dayIdx}
                            type="button"
                            onClick={() => toggleDay(dayIdx)}
                            aria-pressed={active}
                            className={`min-h-[34px] min-w-[36px] flex-1 rounded-md py-1.5 text-xs font-medium transition-colors ${
                              active
                                ? 'bg-primary text-on-primary font-semibold'
                                : 'bg-surface-tint text-ink-body dark:text-ink-muted'
                            }`}
                          >
                            {TURKISH_DAY_SHORT[dayIdx]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-t border-line bg-surface-hover/55 dark:bg-page/45 shrink-0">
          <span className="text-xs text-ink-muted font-mono tabular-nums">
            {activeVideosCount > 0
              ? `${activeVideosCount} video · ${formatDurationTurkish(activeTotalSeconds)}`
              : 'YouTube oynatma listesi bekleniyor'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetAndClose}
              className="min-h-[38px] rounded-lg border border-line-strong bg-surface px-4 py-2 text-xs font-medium text-ink-body hover:bg-surface-hover transition-colors whitespace-nowrap"
            >
              Vazgeç
            </button>
            <button
              type="button"
              onClick={handleCreate}
              className="min-h-[38px] rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {goalMode === 'free' ? 'Listeyi Oluştur' : 'Programı Oluştur'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
