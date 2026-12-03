import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  FolderOpen,
  Headphones,
  ListVideo,
  Pencil,
  Play,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { CourseMetrics, CoursePlaylist, ScheduledDay } from '../types/study';
import { formatDurationTurkish } from '../utils/playlistParser';
import {
  computeCourseMetrics,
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
  onUpdateCourseCategory: (courseId: string, category: string) => void;
  onDeleteCategory?: (name: string) => void;
  onLoadSampleCourses?: () => void;
  trashedCount: number;
}

type SortOption = 'recent' | 'progress' | 'title';

interface CourseWithAnalytics {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  metrics: CourseMetrics;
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
  onUpdateCourseCategory,
  onDeleteCategory,
  onLoadSampleCourses,
  trashedCount,
}: HomeDashboardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('recent');

  // Inline rename state per playlist
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  // Inline category picker popover state per playlist
  const [openCategoryCourseId, setOpenCategoryCourseId] = useState<string | null>(null);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const categoryMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openCategoryCourseId) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (categoryMenuRef.current && !categoryMenuRef.current.contains(e.target as Node)) {
        setOpenCategoryCourseId(null);
        setNewCategoryInput('');
        setCategoryError('');
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenCategoryCourseId(null);
        setNewCategoryInput('');
        setCategoryError('');
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openCategoryCourseId]);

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
      const nextVideo = course.videos.find((v) => !v.completed);
      return {
        course,
        schedule,
        metrics,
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

  const toggleCategoryPopover = (courseId: string) => {
    setOpenCategoryCourseId((prev) => (prev === courseId ? null : courseId));
    setNewCategoryInput('');
    setCategoryError('');
  };

  const handleSelectCourseCategory = (courseId: string, nextCategory: string) => {
    onUpdateCourseCategory(courseId, nextCategory);
    setOpenCategoryCourseId(null);
    setNewCategoryInput('');
    setCategoryError('');
  };

  const handleCreateAndAssignCategory = (e: React.FormEvent, courseId: string) => {
    e.preventDefault();
    const cleaned = newCategoryInput.trim().slice(0, 40);
    if (!cleaned) {
      setCategoryError('Lütfen bir kategori adı yazın.');
      return;
    }
    const existing = categories.find(
      (c) => c.toLocaleLowerCase('tr-TR') === cleaned.toLocaleLowerCase('tr-TR')
    );
    if (!existing && categories.length >= 30) {
      setCategoryError('En fazla 30 kategori eklenebilir.');
      return;
    }
    onUpdateCourseCategory(courseId, existing ?? cleaned);
    setOpenCategoryCourseId(null);
    setNewCategoryInput('');
    setCategoryError('');
  };

  return (
    <div className="space-y-7">
      {/* Clean Editorial Workspace Header matching main theme */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-2 max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
            Oynatma Listeleri ve Ders İstatistikleri
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Her oynatma listesi için ilerleme oranını, kalan süreyi, tahmini bitiş tarihini ve haftalık yoğunluğu ayrı ayrı takip edin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenAddModal}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 dark:bg-teal-600 hover:bg-teal-800 dark:hover:bg-teal-500 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-xs transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Oynatma Listesi Ekle</span>
          </button>
          {courses.length === 0 && onLoadSampleCourses && (
            <button
              type="button"
              onClick={onLoadSampleCourses}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <span>Örnek Dersleri Yükle</span>
            </button>
          )}
          {trashedCount > 0 && (
            <button
              type="button"
              onClick={onOpenTrash}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Çöp Kutusu ({trashedCount})</span>
            </button>
          )}
        </div>
      </section>

      {/* Search, Category Filters & Sort Controls */}
      <section className="flex flex-col gap-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Oynatma listesi, kanal veya kategori ara..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="home-sort-select" className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Sırala:
            </label>
            <select
              id="home-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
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
                ? 'bg-teal-700 text-white dark:bg-teal-600'
                : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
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

      {/* Per-Playlist Statistics & Management Cards */}
      <section className="space-y-4">
        {filteredAndSortedCourses.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-12 text-center space-y-4">
            <FolderOpen className="h-10 w-10 text-slate-400 mx-auto" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {courses.length === 0
                  ? 'Henüz kayıtlı oynatma listeniz yok.'
                  : 'Aramanızla eşleşen oynatma listesi bulunamadı.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {courses.length === 0
                  ? 'YouTube oynatma listesi bağlantısı ekleyerek veya örnek dersleri yükleyerek başlayabilirsiniz.'
                  : 'Farklı bir arama kelimesi veya kategori seçmeyi deneyin.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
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
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <span>Örnek Dersleri Yükle</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {filteredAndSortedCourses.map(({ course, schedule, metrics, nextVideoId, nextVideoTitle }) => {
              const isEditing = editingCourseId === course.id;
              const isActive = course.id === activeCourseId;
              const chartDays = schedule.slice(0, 7);
              const dailyBudgetMins = Math.max(15, course.plan.dailyMinutes);
              const maxMinutes = Math.max(
                dailyBudgetMins * 1.25,
                ...chartDays.map((d) => Math.ceil(d.effectiveTotalSeconds / 60)),
                30
              );

              return (
                <article
                  key={course.id}
                  className={`rounded-xl border bg-white dark:bg-[#111827] flex flex-col justify-between transition-colors ${
                    isActive
                      ? 'border-teal-600/60 dark:border-teal-500/50'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {/* Top Header: Metadata + Title / Inline Rename + Actions */}
                  <div className="p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-2">
                        {/* Interactive Category Picker + Metadata Line */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <div
                            className="relative"
                            ref={openCategoryCourseId === course.id ? categoryMenuRef : undefined}
                          >
                            <button
                              id={`cat-${course.id}`}
                              type="button"
                              onClick={() => toggleCategoryPopover(course.id)}
                              aria-haspopup="listbox"
                              aria-expanded={openCategoryCourseId === course.id}
                              aria-label={`"${course.title}" kategorisi: ${course.category}`}
                              title="Kategoriyi değiştir veya yeni kategori ekle"
                              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                openCategoryCourseId === course.id
                                  ? 'border-teal-600 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/70 dark:text-teal-300'
                                  : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-teal-700 dark:text-teal-300 hover:border-teal-600/60 hover:bg-teal-50/70 dark:hover:border-teal-500/60 dark:hover:bg-teal-950/40'
                              }`}
                            >
                              <Tag className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span className="max-w-[140px] truncate">{course.category}</span>
                              <ChevronDown
                                className={`h-3 w-3 shrink-0 transition-transform ${
                                  openCategoryCourseId === course.id ? 'rotate-180' : ''
                                }`}
                                aria-hidden="true"
                              />
                            </button>

                            {openCategoryCourseId === course.id && (
                              <div
                                role="listbox"
                                aria-label={`"${course.title}" için kategori seç`}
                                className="absolute left-0 top-full mt-1.5 z-30 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-lg overflow-hidden"
                              >
                                <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                    Kategori Seç
                                  </span>
                                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                    {categories.length}/30
                                  </span>
                                </div>

                                <div className="max-h-48 overflow-y-auto p-1.5 space-y-0.5">
                                  {(categories.includes(course.category)
                                    ? categories
                                    : [...categories, course.category]
                                  ).map((cat) => {
                                    const isCurrent = cat === course.category;
                                    const canDelete =
                                      Boolean(onDeleteCategory) &&
                                      categories.includes(cat) &&
                                      categories.length > 1;
                                    const usageCount = categoryCounts.get(cat) ?? 0;

                                    return (
                                      <div
                                        key={cat}
                                        className={`flex items-center gap-1 rounded-lg transition-colors ${
                                          isCurrent
                                            ? 'bg-teal-50 dark:bg-teal-950/60'
                                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          role="option"
                                          aria-selected={isCurrent}
                                          onClick={() => handleSelectCourseCategory(course.id, cat)}
                                          className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs ${
                                            isCurrent
                                              ? 'font-semibold text-teal-800 dark:text-teal-300'
                                              : 'font-medium text-slate-700 dark:text-slate-200'
                                          }`}
                                        >
                                          <span className="truncate">{cat}</span>
                                          <span className="inline-flex items-center gap-1.5 shrink-0">
                                            {usageCount > 0 && (
                                              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                                                {usageCount}
                                              </span>
                                            )}
                                            {isCurrent && (
                                              <Check
                                                className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400"
                                                aria-hidden="true"
                                              />
                                            )}
                                          </span>
                                        </button>
                                        {canDelete && onDeleteCategory && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onDeleteCategory(cat);
                                            }}
                                            aria-label={`"${cat}" kategorisini sil`}
                                            title="Kategoriyi sil"
                                            className="mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/60 dark:hover:text-red-400 transition-colors"
                                          >
                                            <X className="h-3 w-3" aria-hidden="true" />
                                          </button>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>

                                <form
                                  onSubmit={(e) => handleCreateAndAssignCategory(e, course.id)}
                                  className="p-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-1.5"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={newCategoryInput}
                                      onChange={(e) => {
                                        setNewCategoryInput(e.target.value);
                                        if (categoryError) setCategoryError('');
                                      }}
                                      maxLength={40}
                                      placeholder="Yeni kategori ekle..."
                                      aria-label="Yeni kategori adı"
                                      className="flex-1 min-w-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                                    />
                                    <button
                                      type="submit"
                                      aria-label="Yeni kategoriyi ekle ve seç"
                                      className="inline-flex items-center gap-1 rounded-md bg-teal-700 dark:bg-teal-600 hover:bg-teal-800 dark:hover:bg-teal-500 px-2.5 py-1 text-xs font-semibold text-white transition-colors shrink-0"
                                    >
                                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Ekle</span>
                                    </button>
                                  </div>
                                  {categoryError && (
                                    <p
                                      role="alert"
                                      className="text-[11px] text-red-600 dark:text-red-400"
                                    >
                                      {categoryError}
                                    </p>
                                  )}
                                </form>
                              </div>
                            )}
                          </div>
                          {course.channel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[180px]">{course.channel}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{metrics.totalVideos} video</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatDurationTurkish(metrics.totalSeconds)}
                          </span>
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
                              className="flex-1 min-w-0 rounded-lg border border-teal-600 bg-white dark:bg-slate-900 px-3 py-1.5 font-display text-base font-semibold text-slate-900 dark:text-slate-100 focus:outline-none"
                            />
                            <button
                              type="submit"
                              aria-label="Yeni adı kaydet"
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 transition-colors"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={cancelEditingTitle}
                              aria-label="Düzenlemeyi iptal et"
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </form>
                        ) : (
                          <div className="flex items-start gap-2">
                            <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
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
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-teal-700 dark:hover:bg-slate-800 dark:hover:text-teal-400 transition-colors"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteCourse(course.id)}
                            aria-label={`"${course.title}" listesini çöp kutusuna taşı`}
                            title="Çöp kutusuna taşı"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Per-Playlist Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-teal-600 dark:bg-teal-500 transition-[width] duration-300"
                          style={{ width: `${metrics.completionPercent}%` }}
                        />
                      </div>
                    </div>

                    {/* Dedicated Per-Playlist 4-Stat Strip (hairline divided, single elevation) */}
                    <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                      <div className="p-3.5 space-y-1">
                        <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          İlerleme
                        </span>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            %{metrics.completionPercent}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            {metrics.completedVideos}/{metrics.totalVideos} video
                          </span>
                        </div>
                      </div>

                      <div className="p-3.5 space-y-1 border-t-0">
                        <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Kalan Süre ({course.plan.playbackSpeed}x)
                        </span>
                        <div className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100 truncate">
                          {metrics.remainingVideos === 0
                            ? '0 dk'
                            : formatDurationTurkish(metrics.effectiveRemainingSeconds)}
                        </div>
                      </div>

                      <div className="p-3.5 space-y-1">
                        <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Tahmini Bitiş
                        </span>
                        <div className="font-display text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 truncate">
                          {metrics.remainingVideos === 0
                            ? 'Tamamlandı'
                            : metrics.estimatedFinishDate
                              ? formatTurkishDate(metrics.estimatedFinishDate)
                              : '—'}
                        </div>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          Günde {course.plan.dailyMinutes} dk · {metrics.totalStudyDays} gün
                        </span>
                      </div>

                      <div className="p-3.5 space-y-1">
                        <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Çalışma Serisi
                        </span>
                        <div className="font-display text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {metrics.streakDays} gün
                        </div>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          İzlenen: {formatDurationTurkish(metrics.completedSeconds)}
                        </span>
                      </div>
                    </div>

                    {/* Compact 7-Day Workload Distribution + Next Video / Overdue Status */}
                    {chartDays.length > 0 && (
                      <div className="pt-1 space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>İlk {chartDays.length} gün yoğunluğu</span>
                          {metrics.overdueVideos.length > 0 ? (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                              <CalendarClock className="h-3 w-3" aria-hidden="true" />
                              <span>{metrics.overdueVideos.length} gecikmiş video</span>
                            </span>
                          ) : (
                            <span className="font-mono tabular-nums">
                              Hedef {dailyBudgetMins} dk/gün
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
                                        ? 'bg-teal-100 dark:bg-teal-950/80 ring-1 ring-teal-600/40'
                                        : 'bg-slate-100 dark:bg-slate-800'
                                    }`}
                                    style={{ height: `${barHeightPct}%` }}
                                  >
                                    <div
                                      className="absolute inset-x-0 bottom-0 bg-teal-600 dark:bg-teal-500"
                                      style={{ height: `${doneHeightPct}%` }}
                                    />
                                  </div>
                                </div>
                                <span
                                  className={`text-[10px] leading-none tabular-nums truncate max-w-full ${
                                    day.isToday
                                      ? 'font-semibold text-teal-700 dark:text-teal-400'
                                      : 'text-slate-400 dark:text-slate-500'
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
                      <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                        <span className="font-medium text-slate-500 dark:text-slate-400">Sıradaki: </span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">{nextVideoTitle}</span>
                      </p>
                    )}
                  </div>

                  {/* Card Action Footer */}
                  <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectCourseView(course.id, 'schedule')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-teal-600 hover:text-teal-700 dark:hover:border-teal-500 dark:hover:text-teal-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
                      >
                        <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Çizelge</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectCourseView(course.id, 'videos')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-teal-600 hover:text-teal-700 dark:hover:border-teal-500 dark:hover:text-teal-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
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
                          nextVideoId ? 'studio' : 'schedule',
                          nextVideoId
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 dark:bg-teal-600 hover:bg-teal-800 dark:hover:bg-teal-500 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                    >
                      {nextVideoId ? (
                        <>
                          <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Çalışmaya Devam Et</span>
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
