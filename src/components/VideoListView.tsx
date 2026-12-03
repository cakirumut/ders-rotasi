import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  MonitorPlay,
  Play,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { CoursePlaylist, ScheduledDay } from '../types/study';
import {
  formatDurationClock,
  formatDurationTurkish,
  parseDurationText,
} from '../utils/playlistParser';
import { formatTurkishShortDate, getEffectiveVideoSeconds } from '../utils/scheduler';

interface VideoListViewProps {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  onToggleComplete: (videoId: string) => void;
  onToggleBookmark: (videoId: string) => void;
  onDeleteVideo: (videoId: string) => void;
  onAddVideo: (title: string, durationSeconds: number) => void;
  onOpenInStudio: (videoId: string) => void;
}

type StatusFilter = 'all' | 'pending' | 'completed' | 'bookmarked';

export const VideoListView = React.memo(function VideoListView({
  course,
  schedule,
  onToggleComplete,
  onToggleBookmark,
  onDeleteVideo,
  onAddVideo,
  onOpenInStudio,
}: VideoListViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [showAddRow, setShowAddRow] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDuration, setNewDuration] = useState('20:00');
  const [addError, setAddError] = useState('');

  const videoDateMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const day of schedule) {
      for (const v of day.videos) {
        map.set(v.id, day.date);
      }
    }
    return map;
  }, [schedule]);

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return course.videos.filter((video) => {
      if (filter === 'pending' && video.completed) return false;
      if (filter === 'completed' && !video.completed) return false;
      if (filter === 'bookmarked' && !video.bookmarked) return false;
      if (!q) return true;
      return (
        video.title.toLocaleLowerCase('tr-TR').includes(q) ||
        video.notes.toLocaleLowerCase('tr-TR').includes(q)
      );
    });
  }, [course.videos, filter, searchQuery]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTitle.trim();
    const parsedSeconds = parseDurationText(newDuration);
    if (!trimmed) {
      setAddError('Lütfen bir video başlığı girin.');
      return;
    }
    if (parsedSeconds < 30) {
      setAddError('Geçerli bir süre girin (ör. 18:30 veya 25 dk).');
      return;
    }
    setAddError('');
    onAddVideo(trimmed, parsedSeconds);
    setNewTitle('');
    setNewDuration('20:00');
    setShowAddRow(false);
  };

  const isFreeMode = course.plan.goalMode === 'free';

  const { counts, totalDurationSeconds, remainingEffectiveSeconds, resumeVideo } = useMemo(() => {
    let pending = 0;
    let completed = 0;
    let bookmarked = 0;
    let totalDuration = 0;
    let remEffSec = 0;
    let inProgressCandidate: typeof course.videos[number] | undefined;
    let firstPendingCandidate: typeof course.videos[number] | undefined;

    for (const v of course.videos) {
      totalDuration += v.durationSeconds;
      if (v.completed) {
        completed += 1;
      } else {
        pending += 1;
        const left = Math.max(0, v.durationSeconds - Math.min(v.durationSeconds, v.watchedSeconds || 0));
        remEffSec += getEffectiveVideoSeconds(left, course.plan);
        if (!firstPendingCandidate) firstPendingCandidate = v;
        if (!inProgressCandidate && (v.watchedSeconds || 0) > 0) inProgressCandidate = v;
      }
      if (v.bookmarked) {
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
      resumeVideo: lastWatchedCandidate ?? inProgressCandidate ?? firstPendingCandidate,
    };
  }, [course.videos, course.plan, course.lastWatchedVideoId]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#162342] dark:text-[#FBFDD8]">
            Video Listesi
          </h1>
          <p className="text-sm text-[#5A6B91] dark:text-[#96A9CA] mt-1 tabular-nums">
            {course.videos.length} video · Toplam {formatDurationTurkish(totalDurationSeconds)}
            {isFreeMode && (
              <>
                {' · '}
                {counts.completed}/{counts.all} tamamlandı
                {counts.pending > 0
                  ? ` · Kalan ${formatDurationTurkish(remainingEffectiveSeconds)} (${course.plan.playbackSpeed}x)`
                  : ' · Serbest çalışma'}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isFreeMode && resumeVideo && (
            <button
              type="button"
              onClick={() => onOpenInStudio(resumeVideo.id)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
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
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] px-3.5 py-2 text-xs font-medium text-[#162342] dark:text-[#FBFDD8] hover:border-[#324E90] hover:text-[#324E90] dark:hover:border-[#53A2C7] dark:hover:text-[#53A2C7] transition-colors whitespace-nowrap shrink-0"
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
          className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7">
              <label htmlFor="new-video-title" className="block text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] mb-1">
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
                className="w-full rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-3 py-2 text-sm text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="new-video-duration" className="block text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] mb-1">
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
                className="w-full rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-3 py-2 font-mono text-sm tabular-nums text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                className="w-full rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                Listeye Ekle
              </button>
            </div>
          </div>
          {addError && <p className="text-xs font-medium text-red-600 dark:text-red-400">{addError}</p>}
        </form>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5A6B91] dark:text-[#96A9CA]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Video başlığı veya not ara..."
            aria-label="Video ara"
            className="w-full rounded-lg border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] pl-9 pr-3 py-2 text-sm text-[#162342] dark:text-[#FBFDD8] placeholder:text-[#5A6B91] dark:placeholder:text-[#96A9CA] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
          />
        </div>

        <div
          role="group"
          aria-label="Durum filtresi"
          className="inline-flex items-center gap-1 rounded-lg bg-[#EFF2C8] dark:bg-[#1A284C] p-1 overflow-x-auto"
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
              className={`rounded-md px-3 py-1.5 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-white dark:bg-[#131E3A] text-[#162342] dark:text-[#FBFDD8] shadow-xs font-semibold'
                  : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Data Table */}
      <div className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] overflow-hidden">
        {filteredVideos.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <p className="text-sm font-medium text-[#162342] dark:text-[#FBFDD8]">
              Filtreye uygun video bulunamadı.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFilter('all');
              }}
              className="text-xs font-medium text-[#324E90] dark:text-[#53A2C7] hover:underline"
            >
              Filtreleri temizle
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E6B8] dark:border-[#243766] bg-[#F9FAD8] dark:bg-[#0F1830] text-xs font-semibold text-[#5A6B91] dark:text-[#96A9CA]">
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
              <tbody className="divide-y divide-[#E2E6B8] dark:divide-[#243766] text-sm">
                {filteredVideos.map((video) => {
                  const effSec = getEffectiveVideoSeconds(video.durationSeconds, course.plan);
                  const plannedDate = videoDateMap.get(video.id);
                  const pct = video.completed
                    ? 100
                    : video.durationSeconds > 0
                      ? Math.round((video.watchedSeconds / video.durationSeconds) * 100)
                      : 0;

                  return (
                    <tr
                      key={video.id}
                      className="hover:bg-[#F9FAD8] dark:hover:bg-[#1A284C]/60 transition-colors"
                    >
                      <td className="py-3 pl-4 pr-2 align-middle">
                        <button
                          type="button"
                          onClick={() => onToggleComplete(video.id)}
                          aria-pressed={video.completed}
                          aria-label={
                            video.completed
                              ? `"${video.title}" tamamlandı işaretini kaldır`
                              : `"${video.title}" videosunu tamamlandı işaretle`
                          }
                          className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors ${
                            video.completed
                              ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500'
                              : 'border-[#C8CD8F] dark:border-[#3A5699] bg-white dark:bg-[#1A284C] hover:border-[#324E90] dark:hover:border-[#53A2C7]'
                          }`}
                        >
                          {video.completed && <Check className="h-3 w-3 stroke-[2.5]" />}
                        </button>
                      </td>

                      <td className="py-3 px-3 align-middle max-w-md">
                        <button
                          type="button"
                          onClick={() => onOpenInStudio(video.id)}
                          className={`block text-left font-medium hover:text-[#324E90] dark:hover:text-[#53A2C7] transition-colors ${
                            video.completed
                              ? 'line-through text-[#5A6B91] dark:text-[#96A9CA]/70'
                              : 'text-[#162342] dark:text-[#FBFDD8]'
                          }`}
                        >
                          {video.title}
                        </button>
                        <div className="mt-1 flex items-center gap-2 text-xs text-[#5A6B91] dark:text-[#96A9CA]">
                          {pct > 0 && !video.completed && (
                            <span className="font-mono tabular-nums text-[#324E90] dark:text-[#CFD661] font-medium">
                              %{pct} izlendi
                            </span>
                          )}
                          {video.notes && (
                            <span className="truncate max-w-xs">
                              {pct > 0 && !video.completed ? '· ' : ''}
                              Not: {video.notes}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-middle text-right font-mono text-xs tabular-nums text-[#3B4C75] dark:text-[#CBD5EB] whitespace-nowrap">
                        {formatDurationClock(video.durationSeconds)}
                      </td>

                      <td className="py-3 px-3 align-middle text-right font-mono text-xs tabular-nums text-[#5A6B91] dark:text-[#96A9CA] whitespace-nowrap hidden sm:table-cell">
                        {formatDurationTurkish(effSec)}
                      </td>

                      {!isFreeMode && (
                        <td className="py-3 px-3 align-middle text-xs tabular-nums text-[#3B4C75] dark:text-[#CBD5EB] whitespace-nowrap hidden md:table-cell">
                          {plannedDate ? formatTurkishShortDate(plannedDate) : '—'}
                        </td>
                      )}

                      <td className="py-3 pl-3 pr-4 align-middle text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onToggleBookmark(video.id)}
                            aria-pressed={Boolean(video.bookmarked)}
                            aria-label={`"${video.title}" yer imi`}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                              video.bookmarked
                                ? 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50'
                                : 'text-[#5A6B91] dark:text-[#96A9CA] hover:text-[#162342] hover:bg-[#F4F6D2] dark:hover:text-[#FBFDD8] dark:hover:bg-[#1A284C]'
                            }`}
                          >
                            <Bookmark className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInStudio(video.id)}
                            aria-label={`"${video.title}" videosunu çalışma ortamında çalış`}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#DCE0AC] dark:border-[#2A3F73] px-2.5 text-xs font-medium text-[#162342] dark:text-[#FBFDD8] hover:border-[#324E90] hover:text-[#324E90] dark:hover:border-[#53A2C7] dark:hover:text-[#53A2C7] transition-colors"
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>Çalış</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteVideo(video.id)}
                            aria-label={`"${video.title}" videosunu sil`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#5A6B91] dark:text-[#96A9CA] hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/50 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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
