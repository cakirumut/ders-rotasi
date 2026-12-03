import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CalendarDays,
  Check,
  FolderOpen,
  ListVideo,
  MonitorPlay,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CourseMetrics,
  CoursePlaylist,
  SchedulePaceSummary,
  ScheduledDay,
} from '../types/study';
import { formatDurationTurkish } from '../utils/playlistParser';
import {
  computeCourseMetrics,
  computeSchedulePaceSummary,
  formatTurkishDate,
  formatTurkishShortDate,
  generateStudySchedule,
  getEffectiveVideoSeconds,
} from '../utils/scheduler';

interface HomeDashboardViewProps {
  courses: CoursePlaylist[];
  categories: string[];
  activeCourseId: string | null;
  onSelectCourseView: (courseId: string, view: 'schedule' | 'videos' | 'studio', videoId?: string) => void;
  onOpenAddModal: () => void;
  onOpenTrash: () => void;
  onDeleteCourse: (courseId: string) => void;
  onRenameCourse: (courseId: string, newTitle: string) => void;
  onLoadSampleCourses?: () => void;
  trashedCount: number;
}

type SortOption = 'recent' | 'progress' | 'title';

interface CourseWithAnalytics {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  metrics: CourseMetrics;
  paceSummary: SchedulePaceSummary;
  nextVideoId?: string;
  nextVideoTitle?: string;
}

export function HomeDashboardView({
  courses,
  categories,
  activeCourseId,
  onSelectCourseView,
  onOpenAddModal,
  onOpenTrash,
  onDeleteCourse,
  onRenameCourse,
  onLoadSampleCourses,
  trashedCount,
}: HomeDashboardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('recent');

  // Inline rename state per playlist
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const { filterCategories, categoryCounts } = useMemo(() => {
    const seen = new Set(categories);
    const extras: string[] = [];
    const counts = new Map<string, number>();
    for (const c of courses) {
      if (c.category) {
        counts.set(c.category, (counts.get(c.category) ?? 0) + 1);
        if (!seen.has(c.category)) {
          seen.add(c.category);
          extras.push(c.category);
        }
      }
    }
    return {
      filterCategories: [...categories, ...extras],
      categoryCounts: counts,
    };
  }, [categories, courses]);

  useEffect(() => {
    if (
      selectedCategory !== 'all' &&
      courses.length > 0 &&
      !courses.some((c) => c.category === selectedCategory)
    ) {
      setSelectedCategory('all');
    }
  }, [courses, selectedCategory]);

  const coursesWithAnalytics = useMemo<CourseWithAnalytics[]>(() => {
    return courses.map((course) => {
      const schedule = generateStudySchedule(course);
      const metrics = computeCourseMetrics(course, schedule);
      const paceSummary = computeSchedulePaceSummary(course, schedule);
      const lastWatched = course.lastWatchedVideoId
        ? course.videos.find((v) => v.id === course.lastWatchedVideoId && !v.completed)
        : undefined;
      const nextVideo = lastWatched ?? course.videos.find((v) => !v.completed);
      return {
        course,
        schedule,
        metrics,
        paceSummary,
        nextVideoId: nextVideo?.id,
        nextVideoTitle: nextVideo?.title,
      };
    });
  }, [courses]);

  const filteredAndSortedCourses = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    const filtered = coursesWithAnalytics.filter(({ course }) => {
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

    if (sortBy === 'progress') {
      return [...filtered].sort((a, b) => b.metrics.completionPercent - a.metrics.completionPercent);
    }
    if (sortBy === 'title') {
      return [...filtered].sort((a, b) =>
        a.course.title.localeCompare(b.course.title, 'tr-TR')
      );
    }
    return filtered;
  }, [coursesWithAnalytics, searchQuery, selectedCategory, sortBy]);

  const startEditingTitle = (course: CoursePlaylist) => {
    setEditingCourseId(course.id);
    setEditingTitle(course.title);
  };

  const cancelEditingTitle = () => {
    setEditingCourseId(null);
    setEditingTitle('');
  };

  const submitEditingTitle = (e: React.FormEvent, courseId: string) => {
    e.preventDefault();
    const cleaned = editingTitle.trim();
    if (!cleaned) return;
    onRenameCourse(courseId, cleaned);
    setEditingCourseId(null);
    setEditingTitle('');
  };

  return (
    <div className="space-y-7">
      {/* Clean Editorial Workspace Header matching main theme */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-[#E2E6B8] dark:border-[#243766]">
        <div className="space-y-2 max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#162342] dark:text-[#FBFDD8] [text-wrap:balance]">
            Oynatma Listeleri ve Ders İstatistikleri
          </h1>
          <p className="text-sm text-[#3B4C75] dark:text-[#CBD5EB] leading-relaxed">
            Her oynatma listesi için ilerleme oranını, kalan süreyi, tahmini bitiş tarihini ve haftalık yoğunluğu ayrı ayrı takip edin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenAddModal}
            className="inline-flex items-center gap-2 rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-4 py-2.5 text-xs sm:text-sm font-semibold shadow-xs transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Oynatma Listesi Ekle</span>
          </button>
          {courses.length === 0 && onLoadSampleCourses && (
            <button
              type="button"
              onClick={onLoadSampleCourses}
              className="inline-flex items-center gap-2 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] px-4 py-2.5 text-xs sm:text-sm font-medium text-[#162342] dark:text-[#FBFDD8] transition-colors whitespace-nowrap"
            >
              <span>Örnek Dersleri Yükle</span>
            </button>
          )}
          {trashedCount > 0 && (
            <button
              type="button"
              onClick={onOpenTrash}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] px-3.5 py-2.5 text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] transition-colors whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5 text-[#5A6B91] dark:text-[#96A9CA]" aria-hidden="true" />
              <span>Çöp Kutusu ({trashedCount})</span>
            </button>
          )}
        </div>
      </section>

      {/* Search, Category Filters & Sort Controls */}
      <section className="flex flex-col gap-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5A6B91] dark:text-[#96A9CA]" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Oynatma listesi, kanal veya kategori ara..."
              className="w-full rounded-lg border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] pl-10 pr-4 py-2 text-sm text-[#162342] dark:text-[#FBFDD8] placeholder:text-[#5A6B91] dark:placeholder:text-[#96A9CA] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="home-sort-select" className="text-xs font-medium text-[#5A6B91] dark:text-[#96A9CA] whitespace-nowrap">
              Sırala:
            </label>
            <select
              id="home-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="rounded-lg border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] px-3 py-2 text-xs font-medium text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
            >
              <option value="recent">Eklenme Sırası</option>
              <option value="progress">Tamamlanma (%)</option>
              <option value="title">İsme Göre (A-Z)</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              selectedCategory === 'all'
                ? 'bg-[#324E90] text-[#FBFDD8] dark:bg-[#53A2C7] dark:text-[#0D1529] font-semibold'
                : 'border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C]'
            }`}
          >
            Tümü ({courses.length})
          </button>
          {filterCategories.map((cat) => {
            const count = categoryCounts.get(cat) ?? 0;
            if (count === 0 && selectedCategory !== cat) return null;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  selectedCategory === cat
                    ? 'bg-[#324E90] text-[#FBFDD8] dark:bg-[#53A2C7] dark:text-[#0D1529] font-semibold'
                    : 'border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C]'
                }`}
              >
                {cat} ({count})
              </button>
            );
          })}
        </div>
      </section>

      {/* Per-Playlist Statistics & Management Cards */}
      <section className="space-y-4">
        {filteredAndSortedCourses.length === 0 ? (
          <div className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-12 text-center space-y-4">
            <FolderOpen className="h-10 w-10 text-[#5A6B91] dark:text-[#96A9CA] mx-auto" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#162342] dark:text-[#FBFDD8]">
                {courses.length === 0
                  ? 'Henüz kayıtlı oynatma listeniz yok.'
                  : 'Aramanızla eşleşen oynatma listesi bulunamadı.'}
              </p>
              <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA]">
                {courses.length === 0
                  ? 'YouTube oynatma listesi bağlantısı ekleyerek veya örnek dersleri yükleyerek başlayabilirsiniz.'
                  : 'Farklı bir arama kelimesi veya kategori seçmeyi deneyin.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenAddModal}
                className="inline-flex items-center gap-2 rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-4 py-2 text-xs font-semibold transition-colors"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Yeni Liste Ekle</span>
              </button>
              {courses.length === 0 && onLoadSampleCourses && (
                <button
                  type="button"
                  onClick={onLoadSampleCourses}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-4 py-2 text-xs font-semibold text-[#162342] dark:text-[#FBFDD8] hover:bg-[#F4F6D2] dark:hover:bg-[#223361] transition-colors"
                >
                  <span>Örnek Dersleri Yükle</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {filteredAndSortedCourses.map(({ course, schedule, metrics, paceSummary, nextVideoId, nextVideoTitle }) => {
              const isEditing = editingCourseId === course.id;
              const isActive = course.id === activeCourseId;
              const isFreeMode = course.plan.goalMode === 'free';
              const chartDays = schedule.slice(0, 7);
              const dailyBudgetMins = Math.max(
                15,
                paceSummary.avgMinutesPerDay || course.plan.dailyMinutes
              );
              const maxMinutes = Math.max(
                dailyBudgetMins * 1.25,
                ...chartDays.map((d) => Math.ceil(d.effectiveTotalSeconds / 60)),
                30
              );

              return (
                <article
                  key={course.id}
                  className={`rounded-xl border bg-white dark:bg-[#131E3A] flex flex-col justify-between transition-colors ${
                    isActive
                      ? 'border-[#324E90] dark:border-[#53A2C7]'
                      : 'border-[#E2E6B8] dark:border-[#243766] hover:border-[#53A2C7] dark:hover:border-[#3A5699]'
                  }`}
                >
                  {/* Top Header: Metadata + Title / Inline Rename + Actions */}
                  <div className="p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-2">
                        {/* Metadata Line */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5A6B91] dark:text-[#96A9CA]">
                          {course.channel && (
                            <>
                              <span className="truncate max-w-[180px] font-medium text-[#3B4C75] dark:text-[#CBD5EB]">
                                {course.channel}
                              </span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span className="tabular-nums">{metrics.totalVideos} video</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatDurationTurkish(metrics.totalSeconds)}
                          </span>
                          {isFreeMode && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-[#324E90] dark:text-[#53A2C7]">
                                Serbest çalışma
                              </span>
                            </>
                          )}
                        </div>

                        {/* Title or Inline Rename Input */}
                        {isEditing ? (
                          <form
                            onSubmit={(e) => submitEditingTitle(e, course.id)}
                            className="flex items-center gap-2"
                          >
                            <input
                              type="text"
                              value={editingTitle}
                              onChange={(e) => setEditingTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  cancelEditingTitle();
                                }
                              }}
                              maxLength={120}
                              autoFocus
                              aria-label="Yeni oynatma listesi adı"
                              className="flex-1 min-w-0 rounded-lg border border-[#324E90] dark:border-[#53A2C7] bg-white dark:bg-[#1A284C] px-3 py-1.5 font-display text-base font-semibold text-[#162342] dark:text-[#FBFDD8] focus:outline-none"
                            />
                            <button
                              type="submit"
                              aria-label="Yeni adı kaydet"
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] transition-colors"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={cancelEditingTitle}
                              aria-label="Düzenlemeyi iptal et"
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] text-[#5A6B91] dark:text-[#96A9CA] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </form>
                        ) : (
                          <div className="flex items-start gap-2">
                            <h2 className="font-display text-lg font-bold tracking-tight text-[#162342] dark:text-[#FBFDD8] leading-snug line-clamp-2">
                              {course.title}
                            </h2>
                          </div>
                        )}
                      </div>

                      {!isEditing && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditingTitle(course)}
                            aria-label={`"${course.title}" adını değiştir`}
                            title="İsmi değiştir"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5A6B91] dark:text-[#96A9CA] hover:bg-[#F4F6D2] hover:text-[#324E90] dark:hover:bg-[#1A284C] dark:hover:text-[#53A2C7] transition-colors"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteCourse(course.id)}
                            aria-label={`"${course.title}" listesini çöp kutusuna taşı`}
                            title="Çöp kutusuna taşı"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5A6B91] dark:text-[#96A9CA] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Per-Playlist Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="h-1.5 w-full rounded-full bg-[#E6E9BE] dark:bg-[#1E2E54] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#324E90] to-[#53A2C7] dark:from-[#53A2C7] dark:to-[#CFD661] transition-[width] duration-300"
                          style={{ width: `${metrics.completionPercent}%` }}
                        />
                      </div>
                    </div>

                    {/* Dedicated Per-Playlist 4-Stat Strip (hairline divided, single elevation) */}
                    <div className="grid grid-cols-2 divide-x divide-y divide-[#E2E6B8] dark:divide-[#243766] rounded-lg border border-[#E2E6B8] dark:border-[#243766] overflow-hidden">
                      <div className="p-3.5 space-y-1">
                        <span className="block text-[11px] font-medium text-[#5A6B91] dark:text-[#96A9CA]">
                          İlerleme
                        </span>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-display text-lg font-bold tabular-nums text-[#162342] dark:text-[#FBFDD8]">
                            %{metrics.completionPercent}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
                            {metrics.completedVideos}/{metrics.totalVideos} video
                          </span>
                        </div>
                      </div>

                      <div className="p-3.5 space-y-1 border-t-0">
                        <span className="block text-[11px] font-medium text-[#5A6B91] dark:text-[#96A9CA]">
                          Kalan Süre ({course.plan.playbackSpeed}x)
                        </span>
                        <div className="font-display text-lg font-bold tabular-nums text-[#162342] dark:text-[#FBFDD8] truncate">
                          {metrics.remainingVideos === 0
                            ? '0 dk'
                            : formatDurationTurkish(metrics.effectiveRemainingSeconds)}
                        </div>
                      </div>

                      <div className="p-3.5 space-y-1">
                        <span className="block text-[11px] font-medium text-[#5A6B91] dark:text-[#96A9CA]">
                          {isFreeMode ? 'Çalışma Modu' : 'Tahmini Bitiş'}
                        </span>
                        <div className="font-display text-base font-bold tabular-nums text-[#162342] dark:text-[#FBFDD8] truncate">
                          {metrics.remainingVideos === 0
                            ? 'Tamamlandı'
                            : isFreeMode
                              ? 'Serbest Çalışma'
                              : metrics.estimatedFinishDate
                                ? formatTurkishDate(metrics.estimatedFinishDate)
                                : '—'}
                        </div>
                        <span className="block text-[11px] text-[#5A6B91] dark:text-[#96A9CA] tabular-nums truncate">
                          {metrics.remainingVideos === 0
                            ? isFreeMode
                              ? `${metrics.totalVideos} video tamamlandı`
                              : `${metrics.totalStudyDays} çalışma günü`
                            : isFreeMode
                              ? 'Takvim ve bitiş hedefi yok'
                              : `${paceSummary.paceLabel} · ${paceSummary.plannedStudyDays} gün`}
                        </span>
                      </div>

                      <div className="p-3.5 space-y-1">
                        <span className="block text-[11px] font-medium text-[#5A6B91] dark:text-[#96A9CA]">
                          Çalışma Serisi
                        </span>
                        <div className="font-display text-base font-bold tabular-nums text-[#162342] dark:text-[#FBFDD8]">
                          {metrics.streakDays} gün
                        </div>
                        <span className="block text-[11px] text-[#5A6B91] dark:text-[#96A9CA] tabular-nums">
                          İzlenen: {formatDurationTurkish(metrics.completedSeconds)}
                        </span>
                      </div>
                    </div>

                    {/* Compact 7-Day Workload Distribution + Next Video / Overdue Status */}
                    {!isFreeMode && chartDays.length > 0 && (
                      <div className="pt-1 space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-[#5A6B91] dark:text-[#96A9CA]">
                          <span>İlk {chartDays.length} gün yoğunluğu</span>
                          {metrics.overdueVideos.length > 0 ? (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                              <CalendarClock className="h-3 w-3" aria-hidden="true" />
                              <span>{metrics.overdueVideos.length} gecikmiş video</span>
                            </span>
                          ) : (
                            <span className="font-mono tabular-nums">
                              {paceSummary.goalMode === 'minutes'
                                ? `Hedef ${dailyBudgetMins} dk/gün`
                                : `Ort. ${dailyBudgetMins} dk/gün`}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-7 gap-1.5 items-end h-12 pt-1">
                          {chartDays.map((day) => {
                            const plannedMins = Math.round(day.effectiveTotalSeconds / 60);
                            const doneMins = Math.round(
                              day.videos
                                .filter((v) => v.completed)
                                .reduce(
                                  (s, v) => s + getEffectiveVideoSeconds(v.durationSeconds, course.plan),
                                  0
                                ) / 60
                            );
                            const barHeightPct = Math.max(
                              16,
                              Math.min(100, (plannedMins / maxMinutes) * 100)
                            );
                            const doneHeightPct =
                              plannedMins > 0
                                ? Math.min(100, Math.round((doneMins / plannedMins) * 100))
                                : 0;
                            return (
                              <div
                                key={day.date}
                                className="flex flex-col items-center h-full justify-end gap-1"
                                title={`${formatTurkishDate(day.date)}: ${plannedMins} dk (${doneMins} dk tamamlandı)`}
                              >
                                <div className="w-full flex-1 flex items-end">
                                  <div
                                    className={`relative w-full rounded-t-sm overflow-hidden ${
                                      day.isToday
                                        ? 'bg-[#CFD661]/35 ring-1 ring-[#324E90]/50 dark:bg-[#324E90]/40 dark:ring-[#CFD661]/60'
                                        : 'bg-[#E7EBC2] dark:bg-[#1E2E54]'
                                    }`}
                                    style={{ height: `${barHeightPct}%` }}
                                  >
                                    <div
                                      className="absolute inset-x-0 bottom-0 bg-[#324E90] dark:bg-[#53A2C7]"
                                      style={{ height: `${doneHeightPct}%` }}
                                    />
                                  </div>
                                </div>
                                <span
                                  className={`text-[10px] leading-none tabular-nums truncate max-w-full ${
                                    day.isToday
                                      ? 'font-semibold text-[#324E90] dark:text-[#CFD661]'
                                      : 'text-[#5A6B91] dark:text-[#96A9CA]'
                                  }`}
                                >
                                  {day.isToday ? 'Bugün' : formatTurkishShortDate(day.date)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Next video indicator */}
                    {nextVideoTitle && (
                      <p className="text-xs text-[#3B4C75] dark:text-[#CBD5EB] truncate">
                        <span className="font-medium text-[#5A6B91] dark:text-[#96A9CA]">Sıradaki: </span>
                        <span className="font-medium text-[#162342] dark:text-[#FBFDD8]">{nextVideoTitle}</span>
                      </p>
                    )}
                  </div>

                  {/* Card Action Footer */}
                  <div className="px-5 py-3.5 border-t border-[#E2E6B8] dark:border-[#243766] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {!isFreeMode && (
                        <button
                          type="button"
                          onClick={() => onSelectCourseView(course.id, 'schedule')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] hover:border-[#324E90] hover:text-[#324E90] dark:hover:border-[#53A2C7] dark:hover:text-[#53A2C7] px-3 py-1.5 text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] transition-colors whitespace-nowrap"
                        >
                          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Çizelge</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectCourseView(course.id, 'videos')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] hover:border-[#324E90] hover:text-[#324E90] dark:hover:border-[#53A2C7] dark:hover:text-[#53A2C7] px-3 py-1.5 text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] transition-colors whitespace-nowrap"
                      >
                        <ListVideo className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Videolar</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onSelectCourseView(
                          course.id,
                          nextVideoId ? 'studio' : isFreeMode ? 'videos' : 'schedule',
                          nextVideoId
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      {nextVideoId ? (
                        <>
                          <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Çalışmaya Devam Et</span>
                        </>
                      ) : isFreeMode ? (
                        <>
                          <ListVideo className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Listeyi İncele</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Programı İncele</span>
                        </>
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
