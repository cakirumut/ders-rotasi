import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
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

export function VideoListView({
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
    const q = searchQuery.trim().toLocaleLowerCase('tr');
    return course.videos.filter((video) => {
      if (filter === 'pending' && video.completed) return false;
      if (filter === 'completed' && !video.completed) return false;
      if (filter === 'bookmarked' && !video.bookmarked) return false;
      if (!q) return true;
      return (
        video.title.toLocaleLowerCase('tr').includes(q) ||
        video.notes.toLocaleLowerCase('tr').includes(q)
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

  const { counts, totalDurationSeconds } = useMemo(() => {
    let pending = 0;
    let completed = 0;
    let bookmarked = 0;
    let totalDuration = 0;
    for (const v of course.videos) {
      totalDuration += v.durationSeconds;
      if (v.completed) {
        completed += 1;
      } else {
        pending += 1;
      }
      if (v.bookmarked) {
        bookmarked += 1;
      }
    }
    return {
      counts: {
        all: course.videos.length,
        pending,
        completed,
        bookmarked,
      },
      totalDurationSeconds: totalDuration,
    };
  }, [course.videos]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Video Listesi
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {course.videos.length} video · Toplam {formatDurationTurkish(totalDurationSeconds)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddRow((v) => !v)}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-600 hover:text-teal-700 dark:hover:border-teal-500 dark:hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Video Ekle</span>
        </button>
      </div>

      {/* Inline Add Video Form */}
      {showAddRow && (
        <form
          onSubmit={handleAddSubmit}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7">
              <label htmlFor="new-video-title" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Video Başlığı
              </label>
              <input
                id="new-video-title"
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Örn: 11. Permütasyon ve Kombinasyon"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="new-video-duration" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Süre (dk:sn veya dk)
              </label>
              <input
                id="new-video-duration"
                type="text"
                value={newDuration}
                onChange={(e) => setNewDuration(e.target.value)}
                placeholder="24:15"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                className="w-full rounded-lg bg-teal-700 dark:bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors whitespace-nowrap"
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
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Video başlığı veya not ara..."
            aria-label="Video ara"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
          />
        </div>

        <div
          role="group"
          aria-label="Durum filtresi"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1 overflow-x-auto"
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
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Data Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        {filteredVideos.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Filtreye uygun video bulunamadı.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFilter('all');
              }}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              Filtreleri temizle
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-4 pr-2 w-10">Durum</th>
                  <th className="py-3 px-3">Video Başlığı</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Süre</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap hidden sm:table-cell">
                    {course.plan.playbackSpeed}x Süre
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap hidden md:table-cell">Planlanan Gün</th>
                  <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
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
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/35 transition-colors"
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
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:border-teal-600'
                          }`}
                        >
                          {video.completed && <Check className="h-3 w-3 stroke-[2.5]" />}
                        </button>
                      </td>

                      <td className="py-3 px-3 align-middle max-w-md">
                        <button
                          type="button"
                          onClick={() => onOpenInStudio(video.id)}
                          className={`block text-left font-medium hover:text-teal-700 dark:hover:text-teal-400 transition-colors ${
                            video.completed
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {video.title}
                        </button>
                        <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          {pct > 0 && !video.completed && (
                            <span className="font-mono tabular-nums text-teal-700 dark:text-teal-400">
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

                      <td className="py-3 px-3 align-middle text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatDurationClock(video.durationSeconds)}
                      </td>

                      <td className="py-3 px-3 align-middle text-right font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap hidden sm:table-cell">
                        {formatDurationTurkish(effSec)}
                      </td>

                      <td className="py-3 px-3 align-middle text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap hidden md:table-cell">
                        {plannedDate ? formatTurkishShortDate(plannedDate) : '—'}
                      </td>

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
                                : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Bookmark className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInStudio(video.id)}
                            aria-label={`"${video.title}" videosunu stüdyoda çalış`}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-600 hover:text-teal-700 dark:hover:border-teal-500 dark:hover:text-teal-300 transition-colors"
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>Çalış</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteVideo(video.id)}
                            aria-label={`"${video.title}" videosunu sil`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/50 transition-colors"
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
}
