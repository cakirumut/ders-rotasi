import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import type { CoursePlaylist, StudyPlanSettings, VideoItem } from '../types/study';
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
  MAX_DAILY_MINUTES,
  MIN_DAILY_MINUTES,
  TURKISH_DAY_SHORT,
  getTodayIso,
} from '../utils/scheduler';
import { GoogleSignInButton } from './GoogleSignInButton';
import { detectCourseCategory } from '../utils/categoryDetector';

interface AddPlaylistModalProps {
  open: boolean;
  categories: string[];
  googleUser: GoogleAccountProfile | null;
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

  // Course & schedule settings
  const [courseTitle, setCourseTitle] = useState('');
  const [titleManuallyEdited, setTitleManuallyEdited] = useState(false);
  const [category, setCategory] = useState<string>(() => categories[categories.length - 1] || 'Genel');
  const [categoryManuallyEdited, setCategoryManuallyEdited] = useState(false);
  const [manageCategoriesOpen, setManageCategoriesOpen] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [dailyMinutes, setDailyMinutes] = useState(60);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.25);
  const [studyDays, setStudyDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startDate, setStartDate] = useState<string>(getTodayIso());

  useEffect(() => {
    if (categories.length > 0 && !categories.includes(category)) {
      setCategory(categories[0]);
    }
  }, [categories, category]);

  const resetAndClose = useCallback(() => {
    setPlaylistUrl('');
    setFetchError('');
    setFetched(null);
    setCourseTitle('');
    setTitleManuallyEdited(false);
    setCategoryManuallyEdited(false);
    setManageCategoriesOpen(false);
    setNewCategoryInput('');
    setCategoryError('');
    setDailyMinutes(60);
    setPlaybackSpeed(1.25);
    setStudyDays([1, 2, 3, 4, 5]);
    setStartDate(getTodayIso());
    onClose();
  }, [onClose]);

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

  if (!open) return null;

  const handleAddCategorySubmit = () => {
    const trimmed = newCategoryInput.trim();
    if (!trimmed) {
      setCategoryError('Lütfen bir kategori adı girin.');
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
      return [...prev, dayIdx].sort();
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
  };

  const fetchByListId = async (listId: string, rawInputUrl: string, explicitToken?: string | null) => {
    setFetchError('');
    setFetched(null);
    setFetching(true);

    const tokenToUse = explicitToken !== undefined ? explicitToken : youtubeAccessToken;

    try {
      // 1. If YouTube access token is active, use YouTube Data API v3 directly (supports Katıl & private lists)
      if (tokenToUse) {
        try {
          const authData = await fetchAuthenticatedYouTubePlaylist(listId, tokenToUse);
          setFetched(authData);
          applyPlaylistMetadata(authData);
          return;
        } catch (err) {
          if (err instanceof YouTubeAuthError && err.status === 401) {
            onYouTubeTokenExpired();
            setFetchError(
              'YouTube erişim süresi doldu. Yukarıdan "YouTube Erişimini Aç" butonuna tıklayın.'
            );
            return;
          }
          // Fall through to public backend route if YouTube API returned an error
        }
      }

      // 2. Authenticated backend route for public/unlisted playlists
      const currentUser = auth.currentUser;
      if (!currentUser) {
        setFetchError('Oynatma listesi getirmek için Google hesabınızla giriş yapın.');
        return;
      }

      let idToken = await currentUser.getIdToken();
      let res = await fetch('/api/playlist', {
        method: 'POST',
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
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ url: rawInputUrl }),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        const baseErr = data?.error || 'Oynatma listesi alınamadı.';
        if (res.status === 401 || res.status === 403 || res.status === 429 || tokenToUse) {
          setFetchError(baseErr);
        } else if (googleUser) {
          setFetchError(
            `${baseErr} Katıl üyeliğine özel veya gizli bir listeyse yukarıdan "YouTube Erişimini Aç" butonuna tıklayın.`
          );
        } else {
          setFetchError(
            `${baseErr} Katıl üyeliğine özel veya gizli bir listeyse yukarıdan "YouTube ile Bağlan" seçeneğini kullanın.`
          );
        }
        return;
      }
      const typed = data as FetchedPlaylistResponse;
      setFetched(typed);
      applyPlaylistMetadata(typed);
    } catch {
      setFetchError('Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.');
    } finally {
      setFetching(false);
    }
  };

  const handleFetchYouTube = async (e: React.FormEvent) => {
    e.preventDefault();
    setFetchError('');
    setFetched(null);

    const listId = extractYouTubePlaylistId(playlistUrl);
    if (!listId) {
      setFetchError(
        'Geçerli bir YouTube oynatma listesi linki girin (ör. https://www.youtube.com/playlist?list=PL...).'
      );
      return;
    }

    await fetchByListId(listId, playlistUrl.trim());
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
      setFetchError('Önce geçerli bir YouTube oynatma listesi bağlantısı getirmeniz gerekiyor.');
      return;
    }

    const plan: StudyPlanSettings = {
      dailyMinutes,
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
      title: v.title,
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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-playlist-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) resetAndClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h2
            id="add-playlist-title"
            className="font-display text-lg font-bold text-slate-900 dark:text-slate-100"
          >
            Yeni Oynatma Listesi ve Program Oluştur
          </h2>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Pencereyi kapat"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="space-y-4">
            {/* YouTube Account Connection Strip for Katıl / Members-Only & Private Playlists */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-3">
              {googleUser && youtubeAccessToken ? (
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    YouTube bağlı · {googleUser.email || googleUser.displayName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Katıl üyeliğine özel ve hesabınıza açık oynatma listeleri otomatik okunur.
                  </p>
                </div>
              ) : googleUser ? (
                <>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {googleUser.displayName} · YouTube erişimi kapalı
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Katıl veya özel listeler için YouTube erişimini tek tıkla açın.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={youtubeAuthLoading}
                      onClick={handleConnectOrRefreshInModal}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 dark:bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:hover:bg-teal-500 disabled:opacity-60 transition-colors whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${youtubeAuthLoading ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>YouTube Erişimini Aç</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Katıl videoları ve özel listeler için YouTube&apos;a bağlanın
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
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
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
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
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={fetching}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2.5 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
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
                  className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{fetchError}</span>
                </div>
              )}

              {fetched && (
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-3 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{fetched.title}</span>
                  </div>
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                    {fetched.channel} · {fetched.videos.length} video · Toplam{' '}
                    {formatDurationTurkish(activeTotalSeconds)}
                    {fetched.authenticated ? ' · Google hesabı ile doğrulandı' : ''}
                  </p>
                </div>
              )}
            </form>
          </div>

          {/* Course Title & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="sm:col-span-8">
              <label
                htmlFor="modal-course-title"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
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
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-4">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="modal-course-category"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Kategori
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setManageCategoriesOpen((prev) => !prev);
                    setCategoryError('');
                  }}
                  className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                >
                  {manageCategoriesOpen ? 'Kapat' : 'Ekle / Sil'}
                </button>
              </div>
              <select
                id="modal-course-category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setCategoryManuallyEdited(true);
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Inline Category Manager (Add & Delete) */}
          {manageCategoriesOpen && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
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
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCategorySubmit}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kategori Ekle</span>
                </button>
              </div>

              {categoryError && (
                <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">
                  {categoryError}
                </p>
              )}

              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => {
                  const isSelected = cat === category;
                  const canDelete = categories.length > 1;
                  return (
                    <div
                      key={cat}
                      className={`inline-flex items-center gap-1 rounded-md border text-xs transition-colors ${
                        isSelected
                          ? 'border-teal-600 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-300'
                          : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setCategory(cat);
                          setCategoryManuallyEdited(true);
                        }}
                        className="px-2.5 py-1 font-medium"
                      >
                        {cat}
                      </button>
                      <button
                        type="button"
                        disabled={!canDelete}
                        onClick={() => handleRemoveCategory(cat)}
                        aria-label={`"${cat}" kategorisini sil`}
                        title={canDelete ? 'Kategoriyi sil' : 'En az bir kategori kalmalıdır'}
                        className="pr-1.5 pl-0.5 py-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Initial Schedule Preferences */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="modal-daily-minutes"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Günlük Çalışma Hedefi
                </label>
                <span className="font-mono text-xs font-semibold tabular-nums text-teal-700 dark:text-teal-400">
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
                className="w-full accent-teal-600 cursor-pointer"
              />
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                İzleme Hızı
              </span>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1">
                {SPEED_OPTIONS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setPlaybackSpeed(spd)}
                    aria-pressed={playbackSpeed === spd}
                    className={`flex-1 rounded-md py-1 font-mono text-xs tabular-nums transition-colors ${
                      playbackSpeed === spd
                        ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Çalışma Günleri
              </span>
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAY_ORDER.map((dayIdx) => {
                  const active = studyDays.includes(dayIdx);
                  return (
                    <button
                      key={dayIdx}
                      type="button"
                      onClick={() => toggleDay(dayIdx)}
                      aria-pressed={active}
                      className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-teal-600 text-white'
                          : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {TURKISH_DAY_SHORT[dayIdx]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="modal-start-date"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Başlangıç Tarihi
              </label>
              <input
                id="modal-start-date"
                type="date"
                value={startDate}
                onChange={(e) => e.target.value && setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {activeVideosCount > 0
              ? `${activeVideosCount} video · ${formatDurationTurkish(activeTotalSeconds)}`
              : 'YouTube oynatma listesi bekleniyor'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Vazgeç
            </button>
            <button
              type="button"
              onClick={handleCreate}
              className="rounded-lg bg-teal-700 dark:bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors whitespace-nowrap"
            >
              Programı Oluştur
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
