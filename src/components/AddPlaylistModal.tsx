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
import { GoogleSignInButton } from './GoogleSignInButton';
import { detectCourseCategory } from '../utils/categoryDetector';
import { cleanPlaylistVideoTitles } from '../utils/titleCleaner';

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
  const fetchReqIdRef = useRef(0);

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
  const [examDate, setExamDate] = useState<string>('');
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
    setExamDate('');
    setCleanTopicTitles(true);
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
        if (reqId === fetchReqIdRef.current) {
          setFetchError('Oynatma listesi getirmek için Google hesabınızla giriş yapın.');
        }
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
      if (reqId !== fetchReqIdRef.current) return;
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
      if (reqId === fetchReqIdRef.current) {
        setFetchError('Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.');
      }
    } finally {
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

    const resolvedAvgDaily = livePreview
      ? Math.max(15, Math.min(600, livePreview.pace.avgMinutesPerDay || dailyMinutes))
      : dailyMinutes;

    const plan: StudyPlanSettings = {
      dailyMinutes: goalMode === 'minutes' ? dailyMinutes : goalMode === 'free' ? 60 : resolvedAvgDaily,
      goalMode,
      ...(goalMode === 'days' ? { targetDays } : {}),
      ...(goalMode === 'date' ? { targetEndDate } : {}),
      ...(examDate && /^\d{4}-\d{2}-\d{2}$/.test(examDate) ? { examDate } : {}),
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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D1529]/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-playlist-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) resetAndClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] shadow-xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6B8] dark:border-[#243766] shrink-0">
          <h2
            id="add-playlist-title"
            className="font-display text-lg font-bold text-[#162342] dark:text-[#FBFDD8]"
          >
            Yeni Oynatma Listesi ve Program Oluştur
          </h2>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Pencereyi kapat"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#5A6B91] dark:text-[#96A9CA] hover:bg-[#F4F6D2] hover:text-[#162342] dark:hover:bg-[#1A284C] dark:hover:text-[#FBFDD8] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="space-y-4">
            {/* YouTube Account Connection Strip for Katıl / Members-Only & Private Playlists */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[#E2E6B8] dark:border-[#243766] bg-[#F9FAD8] dark:bg-[#0F1830] px-4 py-3">
              {googleUser && youtubeAccessToken ? (
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#162342] dark:text-[#FBFDD8] truncate">
                    YouTube bağlı · {googleUser.email || googleUser.displayName}
                  </p>
                  <p className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA] mt-0.5">
                    Katıl üyeliğine özel ve hesabınıza açık oynatma listeleri otomatik okunur.
                  </p>
                </div>
              ) : googleUser ? (
                <>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#162342] dark:text-[#FBFDD8] truncate">
                      {googleUser.displayName} · YouTube erişimi kapalı
                    </p>
                    <p className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA] mt-0.5">
                      Katıl veya özel listeler için YouTube erişimini tek tıkla açın.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={youtubeAuthLoading}
                      onClick={handleConnectOrRefreshInModal}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-3 py-1.5 text-xs font-semibold disabled:opacity-60 transition-colors whitespace-nowrap"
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
                    <p className="text-xs font-semibold text-[#162342] dark:text-[#FBFDD8]">
                      Katıl videoları ve özel listeler için YouTube&apos;a bağlanın
                    </p>
                    <p className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA] mt-0.5">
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
                className="block text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]"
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
                  className="flex-1 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-3.5 py-2.5 text-sm text-[#162342] dark:text-[#FBFDD8] placeholder:text-[#5A6B91] dark:placeholder:text-[#96A9CA] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={fetching}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-4 py-2.5 text-xs font-semibold disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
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
                <div className="space-y-2.5">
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

                  {cleanedPreviewSamples.length > 0 && (
                    <div className="rounded-lg border border-[#E2E6B8] dark:border-[#243766] bg-[#F9FAD8] dark:bg-[#0F1830] px-4 py-3 space-y-2">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cleanTopicTitles}
                          onChange={(e) => setCleanTopicTitles(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-[#C9D092] text-[#324E90] accent-[#324E90] dark:accent-[#53A2C7]"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <span className="block text-xs font-semibold text-[#162342] dark:text-[#FBFDD8]">
                            Sadece konu adlarını al
                          </span>
                          <span className="block text-[11px] text-[#5A6B91] dark:text-[#96A9CA]">
                            Sıra numarası, gün bilgisi (1. Gün) ve tekrar eden ders/kanal eklerini otomatik temizler.
                          </span>
                        </div>
                      </label>

                      {cleanTopicTitles && (
                        <ul className="pl-6 space-y-1 border-t border-[#E2E6B8] dark:border-[#243766] pt-2">
                          {cleanedPreviewSamples.map((sample, idx) => (
                            <li
                              key={idx}
                              className="text-[11px] text-[#3B4C75] dark:text-[#CBD5EB] flex flex-wrap items-baseline gap-1.5"
                            >
                              <span className="line-through text-[#5A6B91] dark:text-[#96A9CA] truncate max-w-[260px]">
                                {sample.raw}
                              </span>
                              <span aria-hidden="true" className="text-[#5A6B91] dark:text-[#96A9CA]">
                                →
                              </span>
                              <span className="font-semibold text-[#162342] dark:text-[#FBFDD8]">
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
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-4 border-t border-[#E2E6B8] dark:border-[#243766]">
            <div className="sm:col-span-8">
              <label
                htmlFor="modal-course-title"
                className="block text-xs font-semibold text-[#162342] dark:text-[#CBD5EB] mb-1.5"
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
                className="w-full rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-3.5 py-2 text-sm text-[#162342] dark:text-[#FBFDD8] placeholder:text-[#5A6B91] dark:placeholder:text-[#96A9CA] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-4">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="modal-course-category"
                  className="block text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]"
                >
                  Kategori
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setManageCategoriesOpen((prev) => !prev);
                    setCategoryError('');
                  }}
                  className="text-[11px] font-semibold text-[#324E90] dark:text-[#53A2C7] hover:underline whitespace-nowrap"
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
                className="w-full rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-3.5 py-2 text-sm text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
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
            <div className="rounded-lg border border-[#E2E6B8] dark:border-[#243766] bg-[#F9FAD8] dark:bg-[#0F1830] p-4 space-y-3">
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
                  className="flex-1 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] px-3 py-1.5 text-xs text-[#162342] dark:text-[#FBFDD8] placeholder:text-[#5A6B91] dark:placeholder:text-[#96A9CA] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCategorySubmit}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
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
                          ? 'border-[#324E90] bg-[#CFD661]/35 text-[#223668] dark:border-[#53A2C7] dark:bg-[#1A284C] dark:text-[#CFD661]'
                          : 'border-[#DCE0AC] bg-white text-[#3B4C75] dark:border-[#2A3F73] dark:bg-[#131E3A] dark:text-[#CBD5EB]'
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
                        className="pr-1.5 pl-0.5 py-1 text-[#5A6B91] dark:text-[#96A9CA] hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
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
          <div className="space-y-5 pt-4 border-t border-[#E2E6B8] dark:border-[#243766]">
            {/* Goal Mode Switcher */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]">
                  Bitirme Hedefi
                </span>
                <div
                  role="group"
                  aria-label="Bitirme hedefi türü"
                  className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#EFF2C8] dark:bg-[#1A284C] p-1"
                >
                  <button
                    type="button"
                    onClick={() => setGoalMode('days')}
                    aria-pressed={goalMode === 'days'}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      goalMode === 'days'
                        ? 'bg-white dark:bg-[#131E3A] text-[#324E90] dark:text-[#CFD661] shadow-xs font-semibold'
                        : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
                    }`}
                  >
                    Gün Sayısı
                  </button>
                  <button
                    type="button"
                    onClick={() => setGoalMode('date')}
                    aria-pressed={goalMode === 'date'}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      goalMode === 'date'
                        ? 'bg-white dark:bg-[#131E3A] text-[#324E90] dark:text-[#CFD661] shadow-xs font-semibold'
                        : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
                    }`}
                  >
                    Hedef Tarih
                  </button>
                  <button
                    type="button"
                    onClick={() => setGoalMode('minutes')}
                    aria-pressed={goalMode === 'minutes'}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      goalMode === 'minutes'
                        ? 'bg-white dark:bg-[#131E3A] text-[#324E90] dark:text-[#CFD661] shadow-xs font-semibold'
                        : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
                    }`}
                  >
                    Günlük Süre
                  </button>
                  <button
                    type="button"
                    onClick={() => setGoalMode('free')}
                    aria-pressed={goalMode === 'free'}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      goalMode === 'free'
                        ? 'bg-white dark:bg-[#131E3A] text-[#324E90] dark:text-[#CFD661] shadow-xs font-semibold'
                        : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
                    }`}
                  >
                    Serbest Çalışma
                  </button>
                </div>
              </div>

              {goalMode === 'days' && (
                <div className="rounded-lg border border-[#E2E6B8] dark:border-[#243766] bg-[#F9FAD8] dark:bg-[#0F1830] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="modal-target-days"
                      className="text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB]"
                    >
                      Bu listeyi kaç çalışma gününde bitirmek istersiniz?
                    </label>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#324E90] dark:text-[#CFD661] shrink-0">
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
                    className="w-full accent-[#324E90] dark:accent-[#53A2C7] cursor-pointer"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {[7, 14, 21, 30].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setTargetDays(preset);
                            setTargetDaysManuallyEdited(true);
                          }}
                          className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                            targetDays === preset
                              ? 'bg-[#324E90] text-[#FBFDD8] dark:bg-[#53A2C7] dark:text-[#0D1529] font-semibold'
                              : 'border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C]'
                          }`}
                        >
                          {preset} gün
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA]">
                      Sıra bozulmadan dengeli dağıtılır
                    </span>
                  </div>
                </div>
              )}

              {goalMode === 'date' && (
                <div className="rounded-lg border border-[#E2E6B8] dark:border-[#243766] bg-[#F9FAD8] dark:bg-[#0F1830] p-3.5 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label
                      htmlFor="modal-target-end-date"
                      className="text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB]"
                    >
                      Hangi tarihe kadar bitirmek istersiniz?
                    </label>
                    <input
                      id="modal-target-end-date"
                      type="date"
                      min={startDate}
                      value={targetEndDate}
                      onChange={(e) => e.target.value && setTargetEndDate(e.target.value)}
                      className="rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-3 py-1.5 font-mono text-xs tabular-nums text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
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
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            targetEndDate === nextDate
                              ? 'bg-[#324E90] text-[#FBFDD8] dark:bg-[#53A2C7] dark:text-[#0D1529] font-semibold'
                              : 'border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C]'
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
                <div className="rounded-lg border border-[#E2E6B8] dark:border-[#243766] bg-[#F9FAD8] dark:bg-[#0F1830] p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="modal-daily-minutes"
                      className="text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB]"
                    >
                      Günlük Çalışma Süresi
                    </label>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#324E90] dark:text-[#CFD661]">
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
                    className="w-full accent-[#324E90] dark:accent-[#53A2C7] cursor-pointer"
                  />
                </div>
              )}

              {goalMode === 'free' && (
                <div
                  data-testid="modal-free-mode-info"
                  className="rounded-lg border border-[#53A2C7]/45 dark:border-[#53A2C7]/40 bg-[#F9FAD8] dark:bg-[#0F1830] p-3.5 space-y-1"
                >
                  <p className="text-xs font-semibold text-[#162342] dark:text-[#FBFDD8]">
                    Takvim ve Bitiş Tarihi Olmadan Takip
                  </p>
                  <p className="text-xs text-[#3B4C75] dark:text-[#CBD5EB] leading-relaxed">
                    Bu liste günlük çalışma çizelgesine bağlanmaz; gecikme uyarısı veya tahmini bitiş tarihi oluşturulmaz. Yalnızca video ilerlemenizi, kalan sürenizi ve notlarınızı takip edersiniz. İsterseniz daha sonra programa dönüştürebilirsiniz.
                  </p>
                </div>
              )}
            </div>

            {/* Live Smart Distribution Preview */}
            {livePreview && (
              <div
                data-testid="modal-live-pace-preview"
                className="rounded-lg border border-[#53A2C7]/45 dark:border-[#53A2C7]/40 bg-[#EFF2C8]/65 dark:bg-[#1A284C]/80 px-4 py-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#162342] dark:text-[#FBFDD8]">
                    <Sparkles className="h-3.5 w-3.5 text-[#324E90] dark:text-[#CFD661]" aria-hidden="true" />
                    <span className="font-mono tabular-nums">{livePreview.pace.paceLabel}</span>
                  </div>
                  {livePreview.pace.estimatedFinishDate && (
                    <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#3B4C75] dark:text-[#CBD5EB]">
                      <Calendar className="h-3.5 w-3.5 text-[#324E90] dark:text-[#53A2C7]" aria-hidden="true" />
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
                            className="w-full rounded-t-xs bg-[#324E90]/85 dark:bg-[#53A2C7]"
                            style={{ height: `${pct}%` }}
                          />
                        </div>
                      );
                    })}
                    {livePreview.schedule.length > 14 && (
                      <span className="text-[10px] font-mono text-[#5A6B91] dark:text-[#96A9CA] pl-1 self-center">
                        +{livePreview.schedule.length - 14}g
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Playback Speed, Study Days & Start Date */}
            <div className={`grid grid-cols-1 ${goalMode === 'free' ? 'sm:grid-cols-1' : 'sm:grid-cols-3'} gap-4`}>
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]">
                  İzleme Hızı
                </span>
                <div className="flex items-center gap-1 rounded-lg bg-[#EFF2C8] dark:bg-[#1A284C] p-1">
                  {SPEED_OPTIONS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setPlaybackSpeed(spd)}
                      aria-pressed={playbackSpeed === spd}
                      className={`flex-1 rounded-md py-1 font-mono text-xs tabular-nums transition-colors ${
                        playbackSpeed === spd
                          ? 'bg-white dark:bg-[#131E3A] text-[#324E90] dark:text-[#CFD661] shadow-xs font-semibold'
                          : 'text-[#3B4C75] dark:text-[#96A9CA]'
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
                    <span className="block text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]">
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
                                ? 'bg-[#324E90] text-[#FBFDD8] dark:bg-[#53A2C7] dark:text-[#0D1529] font-semibold'
                                : 'bg-[#EFF2C8] text-[#3B4C75] dark:bg-[#1A284C] dark:text-[#96A9CA]'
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
                      className="block text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]"
                    >
                      Başlangıç Tarihi
                    </label>
                    <input
                      id="modal-start-date"
                      type="date"
                      value={startDate}
                      onChange={(e) => e.target.value && setStartDate(e.target.value)}
                      className="w-full rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-3 py-1.5 font-mono text-xs tabular-nums text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-[#E2E6B8] dark:border-[#243766]">
              <label
                htmlFor="modal-exam-date"
                className="text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]"
              >
                Sınav Tarihi (İsteğe bağlı)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="modal-exam-date"
                  type="date"
                  min={startDate}
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-3 py-1.5 font-mono text-xs tabular-nums text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
                />
                {examDate && (
                  <button
                    type="button"
                    onClick={() => setExamDate('')}
                    className="text-xs font-medium text-[#5A6B91] hover:text-red-600 dark:text-[#96A9CA] dark:hover:text-red-400"
                  >
                    Temizle
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-t border-[#E2E6B8] dark:border-[#243766] bg-[#F9FAD8] dark:bg-[#0F1830] shrink-0">
          <span className="text-xs text-[#5A6B91] dark:text-[#96A9CA] font-mono tabular-nums">
            {activeVideosCount > 0
              ? `${activeVideosCount} video · ${formatDurationTurkish(activeTotalSeconds)}`
              : 'YouTube oynatma listesi bekleniyor'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetAndClose}
              className="rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] px-4 py-2 text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors whitespace-nowrap"
            >
              Vazgeç
            </button>
            <button
              type="button"
              onClick={handleCreate}
              className="rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {goalMode === 'free' ? 'Listeyi Oluştur' : 'Programı Oluştur'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
