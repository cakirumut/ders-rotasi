import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  Compass,
  Flame,
  FolderOpen,
  Plus,
  Play,
  Search,
  Trash2,
} from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import { formatDurationTurkish } from '../utils/playlistParser';

interface HomeDashboardViewProps {
  courses: CoursePlaylist[];
  categories: string[];
  activeCourseId: string | null;
  onSelectCourse: (courseId: string) => void;
  onOpenAddModal: () => void;
  onOpenTrash: () => void;
  onDeleteCourse: (courseId: string) => void;
  onUpdateCourseCategory: (courseId: string, category: string) => void;
  onLoadSampleCourses?: () => void;
  trashedCount: number;
}

export function HomeDashboardView({
  courses,
  categories,
  activeCourseId,
  onSelectCourse,
  onOpenAddModal,
  onOpenTrash,
  onDeleteCourse,
  onUpdateCourseCategory,
  onLoadSampleCourses,
  trashedCount,
}: HomeDashboardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  // Aggregate global statistics across all active courses
  const globalStats = useMemo(() => {
    let totalVideos = 0;
    let completedVideos = 0;
    let totalWatchedSeconds = 0;
    let totalSeconds = 0;

    for (const course of courses) {
      for (const v of course.videos) {
        totalVideos += 1;
        totalSeconds += v.durationSeconds;
        if (v.completed) {
          completedVideos += 1;
          totalWatchedSeconds += v.durationSeconds;
        } else {
          totalWatchedSeconds += Math.min(v.durationSeconds, v.watchedSeconds || 0);
        }
      }
    }

    const completionPercent = totalSeconds > 0 ? Math.round((totalWatchedSeconds / totalSeconds) * 100) : 0;
    return {
      totalCourses: courses.length,
      totalVideos,
      completedVideos,
      totalWatchedSeconds,
      completionPercent,
    };
  }, [courses]);

  // Filter courses by search and category
  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return courses.filter((course) => {
      if (selectedCategory !== 'all' && course.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        course.title.toLocaleLowerCase('tr-TR').includes(q) ||
        (course.channel && course.channel.toLocaleLowerCase('tr-TR').includes(q)) ||
        course.category.toLocaleLowerCase('tr-TR').includes(q)
      );
    });
  }, [courses, searchQuery, selectedCategory]);

  return (
    <div className="space-y-8">
      {/* Hero Welcome & Aggregate Stats Banner */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-teal-900 via-slate-900 to-[#0B1120] text-white p-6 sm:p-8 shadow-lg relative overflow-hidden">
        <div className="absolute -right-10 -bottom-10 w-64 h-64 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />
        
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-teal-500/20 border border-teal-500/30 px-3 py-1 text-xs font-semibold text-teal-300">
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>DersRotası Çalışma Paneli</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Tüm Oynatma Listeleriniz ve İlerlemeniz
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Eklediğiniz tüm YouTube ders programlarını tek ekrandan yönetin, kategorilere göre filtreleyin ve çalışma hızınızı takip edin.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenAddModal}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-500 px-5 py-3 text-sm font-semibold text-white shadow-md transition-colors"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Oynatma Listesi Ekle</span>
            </button>
            {courses.length === 0 && onLoadSampleCourses && (
              <button
                type="button"
                onClick={onLoadSampleCourses}
                className="inline-flex items-center gap-2 rounded-xl border border-teal-500/60 bg-teal-500/10 hover:bg-teal-500/20 px-4 py-3 text-sm font-semibold text-teal-200 transition-colors"
              >
                <span>Örnek Dersleri Yükle</span>
              </button>
            )}
            {trashedCount > 0 && (
              <button
                type="button"
                onClick={onOpenTrash}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 px-4 py-3 text-sm font-medium text-slate-200 transition-colors"
              >
                <Trash2 className="h-4 w-4 text-slate-400" aria-hidden="true" />
                <span>Çöp Kutusu ({trashedCount})</span>
              </button>
            )}
          </div>
        </div>

        {/* 4 Stat Cards */}
        <div className="relative z-10 mt-8 grid grid-cols-2 lg:grid-cols-4 gap-4 pt-6 border-t border-slate-800">
          <div className="bg-slate-800/50 backdrop-blur-xs rounded-xl p-4 border border-slate-700/60 space-y-1">
            <p className="text-xs font-medium text-slate-400">Kayıtlı Oynatma Listesi</p>
            <p className="font-display text-2xl font-bold tabular-nums text-white">
              {globalStats.totalCourses}
            </p>
          </div>
          <div className="bg-slate-800/50 backdrop-blur-xs rounded-xl p-4 border border-slate-700/60 space-y-1">
            <p className="text-xs font-medium text-slate-400">Tamamlanan Video</p>
            <p className="font-display text-2xl font-bold tabular-nums text-white">
              {globalStats.completedVideos} <span className="text-xs font-normal text-slate-400">/ {globalStats.totalVideos}</span>
            </p>
          </div>
          <div className="bg-slate-800/50 backdrop-blur-xs rounded-xl p-4 border border-slate-700/60 space-y-1">
            <p className="text-xs font-medium text-slate-400">Toplam İzlenen Süre</p>
            <p className="font-display text-2xl font-bold tabular-nums text-white">
              {formatDurationTurkish(globalStats.totalWatchedSeconds)}
            </p>
          </div>
          <div className="bg-slate-800/50 backdrop-blur-xs rounded-xl p-4 border border-slate-700/60 space-y-1">
            <p className="text-xs font-medium text-slate-400">Genel Tamamlanma</p>
            <p className="font-display text-2xl font-bold tabular-nums text-teal-400">
              %{globalStats.completionPercent}
            </p>
          </div>
        </div>
      </section>

      {/* Search & Category Filter Bar */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Oynatma listesi, kanal veya kategori ara..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              selectedCategory === 'all'
                ? 'bg-teal-700 text-white dark:bg-teal-600'
                : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            Tümü ({courses.length})
          </button>
          {categories.map((cat) => {
            const count = courses.filter((c) => c.category === cat).length;
            if (count === 0 && selectedCategory !== cat) return null;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  selectedCategory === cat
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {cat} ({count})
              </button>
            );
          })}
        </div>
      </section>

      {/* Course Playlists Grid */}
      <section className="space-y-4">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
          Oynatma Listelerim ({filteredCourses.length})
        </h2>

        {filteredCourses.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-12 text-center space-y-4">
            <FolderOpen className="h-10 w-10 text-slate-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {courses.length === 0 ? 'Henüz kayıtlı oynatma listeniz yok.' : 'Eşleşen oynatma listesi bulunamadı.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onOpenAddModal}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 dark:bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Yeni Liste Ekle</span>
              </button>
              {courses.length === 0 && onLoadSampleCourses && (
                <button
                  type="button"
                  onClick={onLoadSampleCourses}
                  className="inline-flex items-center gap-2 rounded-lg border border-teal-600 dark:border-teal-500 bg-teal-50 dark:bg-teal-950/40 px-4 py-2 text-xs font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-100 transition-colors"
                >
                  <span>Örnek Dersleri Yükle</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredCourses.map((course) => {
              const totalV = course.videos.length;
              const completedV = course.videos.filter((v) => v.completed).length;
              const pct = totalV > 0 ? Math.round((completedV / totalV) * 100) : 0;
              const totalSec = course.videos.reduce((s, v) => s + v.durationSeconds, 0);

              return (
                <div
                  key={course.id}
                  className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 shadow-xs hover:border-teal-500/50 transition-all flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-semibold bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border border-teal-200 dark:border-teal-900/50">
                        {course.category}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteCourse(course.id)}
                        aria-label={`"${course.title}" listesini sil`}
                        className="opacity-0 group-hover:opacity-100 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400 transition-all"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div>
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                        {course.title}
                      </h3>
                      {course.channel && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                          {course.channel}
                        </p>
                      )}
                    </div>

                    {/* Progress Bar */}
                    <div className="space-y-1.5 pt-2">
                      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span>{completedV} / {totalV} video</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">%{pct}</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-teal-600 dark:bg-teal-500 transition-[width]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {formatDurationTurkish(totalSec)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectCourse(course.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 dark:bg-teal-600 hover:bg-teal-800 dark:hover:bg-teal-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>Çalışmaya Başla</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
