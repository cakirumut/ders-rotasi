import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  MonitorPlay,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { CoursePlaylist, ScheduledDay } from '../types/study';
import { normalizeCourseCategory } from '../utils/courseOrganization';
import { CategorySelect } from './CategorySelect';
import {
  formatDurationClock,
  formatDurationTurkish,
  parseDurationText,
} from '../utils/playlistParser';
import { formatTurkishShortDate, getEffectiveVideoSeconds } from '../utils/scheduler';
import { MAX_VIDEOS_PER_COURSE } from '../utils/storage';
import { getPrimaryBookmarkSeconds, isVideoBookmarked } from '../utils/videoBookmarks';

interface VideoListViewProps {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  categories?: string[];
  onUpdateCategory?: (category: string) => void;
  onToggleComplete: (videoId: string) => void;
  onToggleBookmark: (videoId: string) => void;
  onDeleteVideo: (videoId: string) => void;
  onAddVideo: (title: string, durationSeconds: number) => void;
  onEditVideo?: (videoId: string, title: string, durationSeconds: number) => void;
  onOpenInStudio: (videoId: string, startSeconds?: number) => void;
}

type StatusFilter = 'all' | 'pending' | 'completed' | 'bookmarked';

export const VideoListView = React.memo(function VideoListView({
  course,
  schedule,
  categories,
  onUpdateCategory,
  onToggleComplete,
  onToggleBookmark,
  onDeleteVideo,
  onAddVideo,
  onEditVideo,
  onOpenInStudio,
}: VideoListViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [showAddRow, setShowAddRow] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDuration, setNewDuration] = useState('20:00');
  const [addError, setAddError] = useState('');
  const [editingVideoId, setEditingVideoId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDuration, setEditDuration] = useState('');
  const [editError, setEditError] = useState('');

  useEffect(() => {
    setEditingVideoId(null);
    setEditError('');
  }, [course.id]);

  const videoDateMap = useMemo(() => {
    const map = new Map<string, { first: string; last: string }>();
    for (const day of schedule) {
      for (const v of day.videos) {
        const existing = map.get(v.id);
        if (!existing) {
          map.set(v.id, { first: day.date, last: day.date });
        } else {
          existing.last = day.date;
        }
      }
    }
    return map;
  }, [schedule]);

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return course.videos.filter((video) => {
      if (filter === 'pending' && video.completed) return false;
      if (filter === 'completed' && !video.completed) return false;
      if (filter === 'bookmarked' && !isVideoBookmarked(video)) return false;
      if (!q) return true;
      return video.title.toLocaleLowerCase('tr-TR').includes(q);
    });
  }, [course.videos, filter, searchQuery]);

  const isAtVideoLimit = course.videos.length >= MAX_VIDEOS_PER_COURSE;

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isAtVideoLimit) {
      setAddError(`Bir derste en fazla ${MAX_VIDEOS_PER_COURSE} video saklanabilir.`);
      return;
    }
    const trimmed = newTitle.trim();
    const parsedSeconds = parseDurationText(newDuration);
    if (!trimmed) {
      setAddError('Bir video başlığı gir.');
      return;
    }
    if (parsedSeconds < 30) {
      setAddError('Geçerli bir süre gir (ör. 18:30 veya 25 dk).');
      return;
    }
    setAddError('');
    onAddVideo(trimmed, parsedSeconds);
    setNewTitle('');
    setNewDuration('20:00');
    setShowAddRow(false);
  };

  const startEditingVideo = (video: CoursePlaylist['videos'][number]) => {
    setEditingVideoId(video.id);
    setEditTitle(video.title);
    setEditDuration(formatDurationClock(video.durationSeconds));
    setEditError('');
  };

  const cancelEditingVideo = () => {
    setEditingVideoId(null);
    setEditError('');
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVideoId || !onEditVideo) return;
    const trimmed = editTitle.trim();
    const parsedSeconds = parseDurationText(editDuration);
    if (!trimmed) {
      setEditError('Bir video başlığı gir.');
      return;
    }
    if (parsedSeconds < 30) {
      setEditError('Geçerli bir süre gir (ör. 18:30 veya 25 dk).');
      return;
    }
    onEditVideo(editingVideoId, trimmed, parsedSeconds);
    setEditingVideoId(null);
    setEditError('');
  };

  const isFreeMode = course.plan.goalMode === 'free';

  const {
    counts,
    totalDurationSeconds,
    remainingEffectiveSeconds,
    watchedPercent,
    resumeVideo,
  } = useMemo(() => {
    let pending = 0;
    let completed = 0;
    let bookmarked = 0;
    let totalDuration = 0;
    let totalWatched = 0;
    let remEffSec = 0;
    let inProgressCandidate: typeof course.videos[number] | undefined;
    let firstPendingCandidate: typeof course.videos[number] | undefined;

    for (const v of course.videos) {
      totalDuration += v.durationSeconds;
      if (v.completed) {
        completed += 1;
        totalWatched += v.durationSeconds;
      } else {
        pending += 1;
        const watched = Math.min(v.durationSeconds, Math.max(0, v.watchedSeconds || 0));
        totalWatched += watched;
        const left = Math.max(0, v.durationSeconds - watched);
        remEffSec += getEffectiveVideoSeconds(left, course.plan);
        if (!firstPendingCandidate) firstPendingCandidate = v;
        if (!inProgressCandidate && watched > 0) inProgressCandidate = v;
      }
      if (isVideoBookmarked(v)) {
        bookmarked += 1;
      }
    }
    const lastWatchedCandidate = course.lastWatchedVideoId
      ? course.videos.find((v) => v.id === course.lastWatchedVideoId && !v.completed)
      : undefined;
    return {
      counts: {
        all: course.videos.length,
        pending,
        completed,
        bookmarked,
      },
      totalDurationSeconds: totalDuration,
      remainingEffectiveSeconds: remEffSec,
      watchedPercent:
        totalDuration > 0 ? Math.min(100, Math.round((totalWatched / totalDuration) * 100)) : 0,
      resumeVideo: lastWatchedCandidate ?? inProgressCandidate ?? firstPendingCandidate,
    };
  }, [course.videos, course.plan, course.lastWatchedVideoId]);

  const normalizedCategories = useMemo(
    () => (categories ? categories.map((c) => normalizeCourseCategory(c)) : undefined),
    [categories]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
            Video Listesi
          </h1>
          <p className="text-sm text-ink-muted mt-1 tabular-nums">
            {counts.all} video · {counts.completed}/{counts.all} tamamlandı
            {counts.pending > 0
              ? ` · Kalan ${formatDurationTurkish(remainingEffectiveSeconds)} (${course.plan.playbackSpeed}x)`
              : counts.all > 0
                ? ` · Toplam ${formatDurationTurkish(totalDurationSeconds)}`
                : ''}
            {isFreeMode ? ' · Serbest çalışma' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {normalizedCategories && onUpdateCategory && (
            <CategorySelect
              ariaLabel="Liste kategorisi"
              showTagIcon
              align="right"
              value={normalizeCourseCategory(course.category)}
              options={normalizedCategories}
              onChange={onUpdateCategory}
            />
          )}
          {resumeVideo && (
            <button
              type="button"
              onClick={() => onOpenInStudio(resumeVideo.id)}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {(resumeVideo.watchedSeconds || 0) > 0 ? 'Kaldığın Yerden Devam Et' : 'Çalışmaya Başla'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShowAddRow((v) => !v);
              setAddError('');
            }}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:border-primary hover:text-primary transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Video Ekle</span>
          </button>
        </div>
      </div>

      {/* Inline Add Video Form */}
      {showAddRow && (
        <form
          onSubmit={handleAddSubmit}
          className="rounded-xl border border-line bg-surface p-4 space-y-3"
        >
          {isAtVideoLimit ? (
            <p role="status" className="text-xs font-medium text-warning-ink">
              Bir derste en fazla {MAX_VIDEOS_PER_COURSE} video saklanabilir. Yeni video eklemek için mevcut videolardan birini silebilirsin.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-7">
                <label htmlFor="new-video-title" className="block text-xs font-medium text-ink-body mb-1">
                  Video Başlığı
                </label>
                <input
                  id="new-video-title"
                  type="text"
                  value={newTitle}
                  onChange={(e) => {
                    setNewTitle(e.target.value);
                    if (addError) setAddError('');
                  }}
                  placeholder="Örn: 11. Permütasyon ve Kombinasyon"
                  className="w-full rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="new-video-duration" className="block text-xs font-medium text-ink-body mb-1">
                  Süre (dk:sn veya dk)
                </label>
                <input
                  id="new-video-duration"
                  type="text"
                  value={newDuration}
                  onChange={(e) => {
                    setNewDuration(e.target.value);
                    if (addError) setAddError('');
                  }}
                  placeholder="24:15"
                  className="w-full rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 py-2 font-mono text-sm tabular-nums text-ink focus:border-primary focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2 flex items-end">
                <button
                  type="submit"
                  className="w-full min-h-[38px] rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Listeye Ekle
                </button>
              </div>
            </div>
          )}
          {addError && !isAtVideoLimit && (
            <p className="text-xs font-medium text-danger-ink">{addError}</p>
          )}
        </form>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px] lg:max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Video başlığı ara..."
            aria-label="Video ara"
            className="w-full min-h-[38px] rounded-lg border border-line-strong dark:border-line bg-surface pl-9 pr-3 py-1.5 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
          />
        </div>

        <div
          role="group"
          aria-label="Durum filtresi"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-surface-tint p-1 max-w-full"
        >
          {(
            [
              { id: 'all', label: `Tümü (${counts.all})` },
              { id: 'pending', label: `Bekleyen (${counts.pending})` },
              { id: 'completed', label: `Tamamlanan (${counts.completed})` },
              { id: 'bookmarked', label: `İşaretli (${counts.bookmarked})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              aria-pressed={filter === tab.id}
              className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-surface text-ink shadow-xs font-semibold'
                  : 'text-ink-body dark:text-ink-muted hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Data Table */}
      <div className="rounded-xl border border-line bg-surface overflow-hidden">
        {counts.all > 0 && (
          <div className="h-1 w-full bg-surface-tint overflow-hidden" aria-hidden="true">
            <div
              className="h-full bg-primary transition-[width] duration-300"
              style={{ width: `${watchedPercent}%` }}
            />
          </div>
        )}
        {filteredVideos.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <p className="text-sm font-medium text-ink">
              Filtreye uygun video bulunamadı.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFilter('all');
              }}
              className="inline-flex min-h-[34px] items-center justify-center px-3 text-xs sm:text-sm font-medium text-primary hover:underline"
            >
              Filtreleri temizle
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line bg-surface-hover/55 dark:bg-page/45 text-xs font-semibold text-ink-muted">
                  <th className="py-3 pl-4 pr-2 w-10">Durum</th>
                  <th className="py-3 px-3">Video Başlığı</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Süre</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap hidden sm:table-cell">
                    {course.plan.playbackSpeed}x Süre
                  </th>
                  {!isFreeMode && (
                    <th className="py-3 px-3 whitespace-nowrap hidden md:table-cell">Planlanan Gün</th>
                  )}
                  <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-sm">
                {filteredVideos.map((video) => {
                  const effSec = getEffectiveVideoSeconds(video.durationSeconds, course.plan);
                  const plannedDate = videoDateMap.get(video.id);
                  const pct = video.completed
                    ? 100
                    : video.durationSeconds > 0
                      ? Math.round((video.watchedSeconds / video.durationSeconds) * 100)
                      : 0;
                  const bookmarks = video.bookmarks ?? [];
                  const primaryBookmarkSec = getPrimaryBookmarkSeconds(video);
                  const openStartSeconds =
                    filter === 'bookmarked' ? primaryBookmarkSec : undefined;
                  const isEditing = editingVideoId === video.id && Boolean(onEditVideo);

                  if (isEditing) {
                    return (
                      <tr key={video.id} className="bg-surface-hover/55 dark:bg-surface-hover/40">
                        <td colSpan={isFreeMode ? 5 : 6} className="px-4 py-3">
                          <form onSubmit={handleEditSubmit} className="space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                              <div className="sm:col-span-6">
                                <label
                                  htmlFor={`edit-video-title-${video.id}`}
                                  className="block text-[11px] font-medium text-ink-muted mb-1"
                                >
                                  Video Başlığı
                                </label>
                                <input
                                  id={`edit-video-title-${video.id}`}
                                  type="text"
                                  autoFocus
                                  value={editTitle}
                                  maxLength={160}
                                  onChange={(e) => {
                                    setEditTitle(e.target.value);
                                    if (editError) setEditError('');
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') cancelEditingVideo();
                                  }}
                                  aria-label="Video başlığını düzenle"
                                  className="w-full min-h-[36px] rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm text-ink focus:border-primary focus:outline-none"
                                />
                              </div>
                              <div className="sm:col-span-3">
                                <label
                                  htmlFor={`edit-video-duration-${video.id}`}
                                  className="block text-[11px] font-medium text-ink-muted mb-1"
                                >
                                  Süre (dk:sn veya dk)
                                </label>
                                <input
                                  id={`edit-video-duration-${video.id}`}
                                  type="text"
                                  value={editDuration}
                                  onChange={(e) => {
                                    setEditDuration(e.target.value);
                                    if (editError) setEditError('');
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') cancelEditingVideo();
                                  }}
                                  aria-label="Video süresini düzenle"
                                  className="w-full min-h-[36px] rounded-lg border border-line-strong bg-surface px-3 py-1.5 font-mono text-sm tabular-nums text-ink focus:border-primary focus:outline-none"
                                />
                              </div>
                              <div className="sm:col-span-3 flex items-center justify-end gap-1.5">
                                <button
                                  type="submit"
                                  className="inline-flex min-h-[36px] items-center justify-center rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
                                >
                                  Kaydet
                                </button>
                                <button
                                  type="button"
                                  onClick={cancelEditingVideo}
                                  aria-label="Düzenlemeyi iptal et"
                                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
                                >
                                  <X className="h-4 w-4" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                            {editError && (
                              <p role="alert" className="text-xs font-medium text-danger-ink">
                                {editError}
                              </p>
                            )}
                          </form>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr
                      key={video.id}
                      className="hover:bg-surface-hover/55 dark:hover:bg-surface-hover/60 transition-colors"
                    >
                      <td className="py-2 pl-2.5 pr-1 align-middle">
                        <button
                          type="button"
                          onClick={() => onToggleComplete(video.id)}
                          aria-pressed={video.completed}
                          aria-label={
                            video.completed
                              ? `"${video.title}" tamamlandı işaretini kaldır`
                              : `"${video.title}" videosunu tamamlandı işaretle`
                          }
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-surface-tint dark:hover:bg-line transition-colors"
                        >
                          <span
                            className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors ${
                              video.completed
                                ? 'border-success bg-success text-white'
                                : 'border-line-strong bg-surface dark:bg-surface-hover'
                            }`}
                          >
                            {video.completed && <Check className="h-3 w-3 stroke-[2.5]" />}
                          </span>
                        </button>
                      </td>

                      <td className="py-2 px-3 align-middle max-w-md">
                        <button
                          type="button"
                          onClick={() => onOpenInStudio(video.id, openStartSeconds)}
                          className={`block py-1 text-left font-medium hover:text-primary transition-colors ${
                            video.completed
                              ? 'line-through text-ink-muted dark:text-ink-muted/70'
                              : 'text-ink'
                          }`}
                        >
                          {video.title}
                        </button>
                        {pct > 0 && !video.completed && (
                          <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-muted">
                            <span className="h-1 w-14 rounded-full bg-surface-tint overflow-hidden" aria-hidden="true">
                              <span
                                className="block h-full rounded-full bg-primary"
                                style={{ width: `${pct}%` }}
                              />
                            </span>
                            <span className="font-mono tabular-nums text-primary dark:text-accent font-medium">
                              %{pct} izlendi
                            </span>
                          </div>
                        )}
                        {bookmarks.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {bookmarks.slice(0, 3).map((bm) => (
                              <button
                                key={bm.id}
                                type="button"
                                onClick={() => onOpenInStudio(video.id, bm.timeSeconds)}
                                title={
                                  bm.note
                                    ? `${formatDurationClock(bm.timeSeconds)} · ${bm.note}`
                                    : `${formatDurationClock(bm.timeSeconds)} anından oynat`
                                }
                                aria-label={`"${video.title}" ${formatDurationClock(bm.timeSeconds)} anından oynat${bm.note ? `: ${bm.note}` : ''}`}
                                className="inline-flex max-w-full items-center gap-1 rounded border border-warning-line bg-warning-soft/80 px-2 py-0.5 text-[11px] text-warning-ink hover:bg-warning-soft transition-colors"
                              >
                                <Play className="h-2.5 w-2.5 fill-current shrink-0" aria-hidden="true" />
                                <span className="font-mono font-semibold tabular-nums shrink-0">
                                  {formatDurationClock(bm.timeSeconds)}
                                </span>
                                {bm.note && (
                                  <span className="truncate max-w-[160px] font-normal">
                                    · {bm.note}
                                  </span>
                                )}
                              </button>
                            ))}
                            {bookmarks.length > 3 && (
                              <span className="text-[11px] text-ink-muted font-mono tabular-nums">
                                +{bookmarks.length - 3} an
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-middle text-right font-mono text-xs tabular-nums text-ink-body whitespace-nowrap">
                        {formatDurationClock(video.durationSeconds)}
                      </td>

                      <td className="py-3 px-3 align-middle text-right font-mono text-xs tabular-nums text-ink-muted whitespace-nowrap hidden sm:table-cell">
                        {formatDurationTurkish(effSec)}
                      </td>

                      {!isFreeMode && (
                        <td className="py-3 px-3 align-middle text-xs tabular-nums text-ink-body whitespace-nowrap hidden md:table-cell">
                          {plannedDate
                            ? plannedDate.first === plannedDate.last
                              ? formatTurkishShortDate(plannedDate.first)
                              : `${formatTurkishShortDate(plannedDate.first)} – ${formatTurkishShortDate(plannedDate.last)}`
                            : '—'}
                        </td>
                      )}

                      <td className="py-2 pl-2 pr-3 align-middle text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              bookmarks.length > 0
                                ? onOpenInStudio(video.id, primaryBookmarkSec)
                                : onToggleBookmark(video.id)
                            }
                            aria-pressed={bookmarks.length === 0 ? Boolean(video.bookmarked) : undefined}
                            aria-label={
                              bookmarks.length > 0
                                ? `"${video.title}" işaretli anlarını aç (${bookmarks.length})`
                                : `"${video.title}" yer imi`
                            }
                            title={
                              bookmarks.length > 0
                                ? `${bookmarks.length} işaretli an — Çalışma Ortamında aç`
                                : 'Yer imi ekle veya kaldır'
                            }
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                              isVideoBookmarked(video)
                                ? 'text-warning-ink bg-warning-soft'
                                : 'text-ink-muted hover:text-ink hover:bg-surface-hover'
                            }`}
                          >
                            <Bookmark className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInStudio(video.id, openStartSeconds)}
                            aria-label={
                              filter === 'bookmarked' && typeof primaryBookmarkSec === 'number'
                                ? `"${video.title}" videosunu işaretli ${formatDurationClock(primaryBookmarkSec)} anından oynat`
                                : `"${video.title}" videosunu çalışma ortamında çalış`
                            }
                            className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-line-strong px-2.5 text-xs font-medium text-ink hover:border-primary hover:text-primary transition-colors"
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {filter === 'bookmarked' && typeof primaryBookmarkSec === 'number'
                                ? `Oynat · ${formatDurationClock(primaryBookmarkSec)}`
                                : filter === 'bookmarked'
                                  ? 'Oynat'
                                  : 'Çalış'}
                            </span>
                          </button>
                          {onEditVideo && (
                            <button
                              type="button"
                              onClick={() => startEditingVideo(video)}
                              aria-label={`"${video.title}" videosunu düzenle`}
                              title="Başlık ve süreyi düzenle"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteVideo(video.id)}
                            aria-label={`"${video.title}" videosunu sil`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:text-danger-ink hover:bg-danger-soft transition-colors"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
});
