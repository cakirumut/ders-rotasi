import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  ListVideo,
  MonitorPlay,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import {
  getCourseCompletionPercent,
  getSidebarCategoryChips,
  isCourseCompleted,
  normalizeCourseCategory,
} from '../utils/courseOrganization';
import {
  filterPlaylists,
  getCourseResumeVideo,
  getSyncableYouTubePlaylistId,
  type PlaylistStatusFilter,
} from '../utils/playlistSync';
import {
  computeSchedulePaceSummary,
  formatTurkishShortDate,
  generateStudySchedule,
  hasOverdueScheduleVideos,
  scopeScheduleOptionsForCourse,
  type CheckedSegmentOverride,
  type ScheduleDailyLog,
} from '../utils/scheduler';
import { getEffectiveRemainingForVideo } from '../utils/todaySummary';
import { formatDurationTurkish } from '../utils/playlistParser';
import { buildCourseTitleCleanupPreview } from '../utils/courseTitleCleanup';
import { useTodayIso } from '../hooks/useTodayIso';
import { CategorySelect } from './CategorySelect';
import { CleanTitlesModal } from './CleanTitlesModal';

interface PlaylistsViewProps {
  courses: CoursePlaylist[];
  categories: string[];
  trashedCount: number;
  activeCourseId: string | null;
  dailyLog: ScheduleDailyLog;
  checkedSegmentsToday: CheckedSegmentOverride[];
  syncingCourseId: string | null;
  onSelectCourseView: (
    courseId: string,
    view: 'schedule' | 'videos' | 'studio',
    videoId?: string
  ) => void;
  onOpenAddModal: () => void;
  onOpenTrash: () => void;
  onRenameCourse: (courseId: string, newTitle: string) => void;
  onUpdateCourseCategory: (courseId: string, newCategory: string) => void;
  onMoveCourse: (courseId: string, direction: 'up' | 'down', scopeIds: string[]) => void;
  onDeleteCourse: (courseId: string) => void;
  onSyncCourseFromYouTube: (courseId: string) => void;
  onCleanCourseTitles: (targetCourseIds?: string[]) => void;
  titleCleanupUndo: { changedVideosCount: number; affectedCoursesCount: number } | null;
  onUndoTitleCleanup: () => void;
  onDismissTitleCleanupUndo: () => void;
  onAddCategory: (name: string) => string | null;
  onDeleteCategory: (name: string) => void;
}

interface CourseCardDerived {
  pct: number;
  isCompleted: boolean;
  completedVideos: number;
  totalVideos: number;
  remainingEffectiveSeconds: number;
  overdueCount: number;
  isFreeMode: boolean;
  paceLabel: string;
  estimatedFinishDate: string | null;
  resumeVideoId: string | undefined;
  hasInProgressVideo: boolean;
  syncablePlaylistId: string | null;
}

export const PlaylistsView = memo(function PlaylistsView({
  courses,
  categories,
  trashedCount,
  activeCourseId,
  dailyLog,
  checkedSegmentsToday,
  syncingCourseId,
  onSelectCourseView,
  onOpenAddModal,
  onOpenTrash,
  onRenameCourse,
  onUpdateCourseCategory,
  onMoveCourse,
  onDeleteCourse,
  onSyncCourseFromYouTube,
  onCleanCourseTitles,
  titleCleanupUndo,
  onUndoTitleCleanup,
  onDismissTitleCleanupUndo,
  onAddCategory,
  onDeleteCategory,
}: PlaylistsViewProps) {
  const todayIso = useTodayIso();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<PlaylistStatusFilter>('all');
  const [manageCategoriesOpen, setManageCategoriesOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState('');

  const [openMenuCourseId, setOpenMenuCourseId] = useState<string | null>(null);
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingCategoryCourseId, setEditingCategoryCourseId] = useState<string | null>(null);
  const [cleanModalOpen, setCleanModalOpen] = useState(false);
  const [cleanModalCourseId, setCleanModalCourseId] = useState<string | null>(null);

  const activeMenuRef = useRef<HTMLDivElement | null>(null);

  const titleCleanupSummary = useMemo(
    () => buildCourseTitleCleanupPreview(courses),
    [courses]
  );

  const cleanableCountByCourseId = useMemo(() => {
    const map = new Map<string, number>();
    for (const plan of titleCleanupSummary.plans) {
      map.set(plan.courseId, plan.changes.length);
    }
    return map;
  }, [titleCleanupSummary]);

  const normalizedCategories = useMemo(
    () => categories.map((c) => normalizeCourseCategory(c)),
    [categories]
  );

  const categoryChips = useMemo(
    () => getSidebarCategoryChips(courses, categories),
    [courses, categories]
  );

  useEffect(() => {
    if (
      selectedCategory !== 'ALL' &&
      !categoryChips.some((chip) => chip.category === selectedCategory)
    ) {
      setSelectedCategory('ALL');
    }
  }, [categoryChips, selectedCategory]);

  useEffect(() => {
    if (!openMenuCourseId) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (activeMenuRef.current && !activeMenuRef.current.contains(e.target as Node)) {
        setOpenMenuCourseId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuCourseId(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuCourseId]);

  useEffect(() => {
    if (editingCourseId && !courses.some((c) => c.id === editingCourseId)) {
      setEditingCourseId(null);
      setEditingTitle('');
    }
    if (editingCategoryCourseId && !courses.some((c) => c.id === editingCategoryCourseId)) {
      setEditingCategoryCourseId(null);
    }
    if (openMenuCourseId && !courses.some((c) => c.id === openMenuCourseId)) {
      setOpenMenuCourseId(null);
    }
  }, [courses, editingCourseId, editingCategoryCourseId, openMenuCourseId]);

  const { filtered: visibleCourses, statusCounts } = useMemo(
    () =>
      filterPlaylists(courses, {
        query: searchQuery,
        category: selectedCategory,
        status: statusFilter,
      }),
    [courses, searchQuery, selectedCategory, statusFilter]
  );

  const overallSummary = useMemo(() => {
    let totalVideos = 0;
    let completedVideos = 0;
    let remainingEffectiveSeconds = 0;
    let completedCoursesCount = 0;

    for (const course of courses) {
      totalVideos += course.videos.length;
      if (isCourseCompleted(course)) {
        completedCoursesCount += 1;
      }
      for (const v of course.videos) {
        if (v.completed) {
          completedVideos += 1;
        } else {
          remainingEffectiveSeconds += getEffectiveRemainingForVideo(course, v);
        }
      }
    }

    const overallPct = totalVideos > 0 ? Math.round((completedVideos / totalVideos) * 100) : 0;
    return {
      totalVideos,
      completedVideos,
      remainingEffectiveSeconds,
      completedCoursesCount,
      overallPct,
    };
  }, [courses]);

  const derivedByCourseId = useMemo(() => {
    const map = new Map<string, CourseCardDerived>();
    const baseScheduleOptions = { dailyLog, checkedSegmentsToday };

    for (const course of courses) {
      const pct = getCourseCompletionPercent(course);
      const completed = isCourseCompleted(course);
      let completedVideos = 0;
      let remainingEffectiveSeconds = 0;
      let hasInProgressVideo = false;

      for (const v of course.videos) {
        if (v.completed) {
          completedVideos += 1;
        } else {
          remainingEffectiveSeconds += getEffectiveRemainingForVideo(course, v);
          if ((v.watchedSeconds || 0) > 0) {
            hasInProgressVideo = true;
          }
        }
      }

      const isFreeMode = course.plan.goalMode === 'free';
      let overdueCount = 0;
      let paceLabel = 'Serbest çalışma';
      let estimatedFinishDate: string | null = null;

      if (!isFreeMode && !completed && course.videos.length > 0) {
        const scopedOpts = scopeScheduleOptionsForCourse(
          courses,
          course.id,
          todayIso,
          baseScheduleOptions
        );
        const schedule = generateStudySchedule(course, todayIso, scopedOpts);
        const pace = computeSchedulePaceSummary(course, schedule);
        paceLabel = pace.paceLabel;
        estimatedFinishDate = pace.estimatedFinishDate;
        if (hasOverdueScheduleVideos(schedule)) {
          for (const day of schedule) {
            if (day.isPast) {
              overdueCount += day.segments.filter((seg) => !seg.video.completed).length;
            }
          }
        }
      }

      const resumeVideo = getCourseResumeVideo(course);
      map.set(course.id, {
        pct,
        isCompleted: completed,
        completedVideos,
        totalVideos: course.videos.length,
        remainingEffectiveSeconds,
        overdueCount,
        isFreeMode,
        paceLabel,
        estimatedFinishDate,
        resumeVideoId: resumeVideo?.id,
        hasInProgressVideo,
        syncablePlaylistId: getSyncableYouTubePlaylistId(course),
      });
    }

    return map;
  }, [courses, dailyLog, checkedSegmentsToday, todayIso]);

  const visibleCourseIds = useMemo(() => visibleCourses.map((c) => c.id), [visibleCourses]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || selectedCategory !== 'ALL' || statusFilter !== 'all';

  const handleClearFilters = useCallback(() => {
    setSearchQuery('');
    setSelectedCategory('ALL');
    setStatusFilter('all');
  }, []);

  const handleSubmitNewCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCategoryName.trim();
    if (!cleaned) {
      setCategoryError('Bir kategori adı gir.');
      return;
    }
    const added = onAddCategory(cleaned);
    if (!added) {
      setCategoryError('Bu kategori zaten mevcut.');
      return;
    }
    setNewCategoryName('');
    setCategoryError('');
  };

  const startEditingTitle = (course: CoursePlaylist) => {
    setEditingCategoryCourseId(null);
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

  const categoryUsageCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of courses) {
      const cat = normalizeCourseCategory(c.category);
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    return counts;
  }, [courses]);

  return (
    <div className="space-y-6" data-testid="playlists-view">
      {/* Page Header */}
      <section className="pb-4 border-b border-line flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <p className="text-xs font-medium text-ink-muted">Çalışma Kütüphanesi</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
            Oynatma Listeleri
          </h1>
          <p className="text-xs sm:text-sm text-ink-muted tabular-nums">
            {courses.length === 0 ? (
              'Henüz kayıtlı oynatma listen yok.'
            ) : (
              <>
                {courses.length} aktif liste · {overallSummary.completedVideos}/{overallSummary.totalVideos} video
                {overallSummary.remainingEffectiveSeconds > 0
                  ? ` · Kalan ${formatDurationTurkish(overallSummary.remainingEffectiveSeconds)}`
                  : ' · Tümü tamamlandı'}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {courses.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setCleanModalCourseId(null);
                setCleanModalOpen(true);
              }}
              data-testid="playlists-clean-titles-btn"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3.5 py-2 text-xs sm:text-sm font-medium text-ink-body hover:bg-surface-hover hover:text-ink transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
              <span>Başlıkları Temizle</span>
              {titleCleanupSummary.totalChangedVideos > 0 && (
                <span className="font-mono text-xs tabular-nums text-primary dark:text-accent font-semibold">
                  ({titleCleanupSummary.totalChangedVideos})
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenTrash}
            data-testid="playlists-open-trash-btn"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3.5 py-2 text-xs sm:text-sm font-medium text-ink-body hover:bg-surface-hover hover:text-ink transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Çöp Kutusu</span>
            {trashedCount > 0 && (
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                ({trashedCount})
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onOpenAddModal}
            data-testid="playlists-add-btn"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs sm:text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Yeni Liste Ekle</span>
          </button>
        </div>
      </section>

      {titleCleanupUndo && (
        <div
          role="status"
          data-testid="playlists-title-cleanup-undo-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success-line bg-success-soft px-4 py-2.5 text-xs text-success-ink"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {titleCleanupUndo.affectedCoursesCount === 1
                ? `${titleCleanupUndo.changedVideosCount} video başlığı temizlendi · İlerleme ve istatistikler korundu.`
                : `${titleCleanupUndo.affectedCoursesCount} listede ${titleCleanupUndo.changedVideosCount} video başlığı temizlendi · İlerleme ve istatistikler korundu.`}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onUndoTitleCleanup}
              data-testid="playlists-undo-clean-titles-btn"
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-success-line bg-surface px-3 py-1 text-xs font-semibold text-ink hover:bg-surface-hover transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Geri Al</span>
            </button>
            <button
              type="button"
              onClick={onDismissTitleCleanupUndo}
              aria-label="Bildirimi kapat"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-success-ink hover:bg-surface/60 transition-colors"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {courses.length === 0 ? (
        <section className="rounded-xl border border-line-strong dark:border-line bg-surface px-6 py-16 text-center max-w-xl mx-auto space-y-4">
          <h2 className="font-display text-xl font-bold text-ink">
            İlk Oynatma Listeni Ekle
          </h2>
          <p className="text-sm text-ink-muted leading-relaxed">
            Bir YouTube oynatma listesi bağlantısı yapıştır; videoları otomatik çekip sana özel günlük çalışma programını oluşturalım.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onOpenAddModal}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Yeni Liste Ekle</span>
            </button>
            {trashedCount > 0 && (
              <button
                type="button"
                onClick={onOpenTrash}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-4 py-2 text-sm font-medium text-ink hover:bg-surface-hover transition-colors whitespace-nowrap"
              >
                <span>Çöp Kutusunu Aç ({trashedCount})</span>
              </button>
            )}
          </div>
        </section>
      ) : (
        <>
          {/* Search, Status & Category Controls */}
          <section aria-label="Liste filtreleri" className="space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* Search input */}
              <div className="relative flex-1 max-w-md">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Liste adı, kanal veya kategori ara..."
                  aria-label="Oynatma listelerinde ara"
                  data-testid="playlists-search-input"
                  className="w-full min-h-[40px] rounded-lg border border-line-strong bg-surface pl-9 pr-9 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Aramayı temizle"
                    className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Status segmented control + Category management toggle */}
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Tamamlanma durumu filtresi"
                  className="inline-flex items-center gap-1 rounded-lg bg-surface-tint p-1"
                >
                  {(
                    [
                      { id: 'all', label: 'Tümü', count: statusCounts.all },
                      { id: 'in-progress', label: 'Devam Eden', count: statusCounts.inProgress },
                      { id: 'completed', label: 'Tamamlanan', count: statusCounts.completed },
                    ] as const
                  ).map((tab) => {
                    const active = statusFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStatusFilter(tab.id)}
                        aria-pressed={active}
                        data-testid={`playlists-status-${tab.id}`}
                        className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-surface text-ink dark:text-accent font-semibold shadow-xs'
                            : 'text-ink-body dark:text-ink-muted hover:text-ink'
                        }`}
                      >
                        {tab.label} ({tab.count})
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setManageCategoriesOpen((v) => !v);
                    setCategoryError('');
                  }}
                  aria-expanded={manageCategoriesOpen}
                  data-testid="playlists-manage-categories-btn"
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    manageCategoriesOpen
                      ? 'border-primary/40 bg-primary-soft/60 text-primary dark:text-accent'
                      : 'border-line-strong bg-surface text-ink-body hover:bg-surface-hover hover:text-ink'
                  }`}
                >
                  <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Kategoriler</span>
                </button>
              </div>
            </div>

            {/* Category filter tabs */}
            {categoryChips.length > 0 && (
              <div
                role="group"
                aria-label="Kategori filtresi"
                className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-lg bg-surface-tint p-1"
              >
                <button
                  type="button"
                  onClick={() => setSelectedCategory('ALL')}
                  aria-pressed={selectedCategory === 'ALL'}
                  data-testid="playlists-category-ALL"
                  className={`min-h-[32px] shrink-0 whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium tabular-nums transition-colors ${
                    selectedCategory === 'ALL'
                      ? 'bg-surface text-primary dark:text-accent font-semibold shadow-xs'
                      : 'text-ink-body dark:text-ink-muted hover:text-ink'
                  }`}
                >
                  Tüm Kategoriler ({courses.length})
                </button>
                {categoryChips.map((chip) => {
                  const active = selectedCategory === chip.category;
                  return (
                    <button
                      key={chip.category}
                      type="button"
                      onClick={() =>
                        setSelectedCategory((prev) =>
                          prev === chip.category ? 'ALL' : chip.category
                        )
                      }
                      aria-pressed={active}
                      data-testid={`playlists-category-${chip.category}`}
                      className={`min-h-[32px] shrink-0 whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium tabular-nums transition-colors ${
                        active
                          ? 'bg-surface text-primary dark:text-accent font-semibold shadow-xs'
                          : 'text-ink-body dark:text-ink-muted hover:text-ink'
                      }`}
                    >
                      {chip.category} ({chip.count})
                    </button>
                  );
                })}
              </div>
            )}

            {/* Inline Category Manager Drawer */}
            {manageCategoriesOpen && (
              <div
                data-testid="playlists-category-manager"
                className="rounded-xl border border-line bg-surface p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-ink">Kategori Yönetimi</h2>
                    <p className="text-xs text-ink-muted">
                      Derslerini gruplamak için yeni kategori ekleyebilir veya kullanılmayanları kaldırabilirsin.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setManageCategoriesOpen(false)}
                    aria-label="Kategori yönetimini kapat"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <form onSubmit={handleSubmitNewCategory} className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => {
                      setNewCategoryName(e.target.value);
                      if (categoryError) setCategoryError('');
                    }}
                    placeholder="Örn. KPSS, Fizik, İngilizce..."
                    maxLength={40}
                    aria-label="Yeni kategori adı"
                    data-testid="playlists-new-category-input"
                    className="flex-1 min-w-[180px] min-h-[38px] rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
                  />
                  <button
                    type="submit"
                    data-testid="playlists-add-category-submit"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Kategori Ekle</span>
                  </button>
                </form>

                {categoryError && (
                  <p role="alert" className="text-xs text-danger-ink">
                    {categoryError}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-line">
                  {normalizedCategories.map((cat) => {
                    const count = categoryUsageCounts.get(cat) ?? 0;
                    const canDelete = normalizedCategories.length > 1;
                    return (
                      <div
                        key={cat}
                        className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-tint/60 pl-2.5 pr-1.5 py-1 text-xs text-ink-body"
                      >
                        <span className="font-medium">{cat}</span>
                        <span className="font-mono text-ink-muted tabular-nums">({count})</span>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => onDeleteCategory(cat)}
                            aria-label={`"${cat}" kategorisini sil`}
                            title="Kategoriyi sil"
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-danger-soft hover:text-danger-ink transition-colors"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Filtered Empty State or Course Cards Grid */}
          {visibleCourses.length === 0 ? (
            <section className="rounded-xl border border-line bg-surface px-6 py-12 text-center space-y-3">
              <p className="text-sm font-medium text-ink">
                Bu filtrelere uyan oynatma listesi bulunamadı.
              </p>
              <p className="text-xs text-ink-muted">
                Arama kelimesini değiştirebilir veya filtreleri sıfırlayabilirsin.
              </p>
              {hasActiveFilters && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="inline-flex min-h-[38px] items-center rounded-lg border border-line-strong bg-surface px-4 py-1.5 text-xs font-semibold text-ink hover:bg-surface-hover transition-colors whitespace-nowrap"
                  >
                    Filtreleri Temizle
                  </button>
                </div>
              )}
            </section>
          ) : (
            <section aria-label="Kayıtlı oynatma listeleri">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {visibleCourses.map((course, idx) => {
                  const derived = derivedByCourseId.get(course.id);
                  if (!derived) return null;

                  const isSelected = course.id === activeCourseId;
                  const isEditingTitle = editingCourseId === course.id;
                  const isEditingCategory = editingCategoryCourseId === course.id;
                  const isMenuOpen = openMenuCourseId === course.id;
                  const isSyncing = syncingCourseId === course.id;
                  const isFirst = idx === 0;
                  const isLast = idx === visibleCourses.length - 1;
                  const categoryLabel = normalizeCourseCategory(course.category);

                  const primaryCtaLabel = derived.isCompleted
                    ? 'Tekrar İzle'
                    : derived.hasInProgressVideo
                      ? 'Devam Et'
                      : 'Çalışmaya Başla';

                  return (
                    <article
                      key={course.id}
                      data-testid={`playlist-card-${course.id}`}
                      className={`relative flex flex-col justify-between rounded-xl border bg-surface p-5 transition-colors ${
                        isMenuOpen ? 'z-20' : ''
                      } ${
                        isSelected
                          ? 'border-primary/45 dark:border-accent/45'
                          : 'border-line hover:border-line-strong'
                      }`}
                    >
                      <div className="space-y-3">
                        {/* Top metadata row (unboxed typographic metadata) + action icons */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                              <span className="font-medium text-ink-body">{categoryLabel}</span>
                              {course.channel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate max-w-[14rem]">{course.channel}</span>
                                </>
                              )}
                              {isSelected && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-primary dark:text-accent">
                                    Seçili ders
                                  </span>
                                </>
                              )}
                              {derived.overdueCount > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-warning-ink tabular-nums">
                                    {derived.overdueCount} geciken
                                  </span>
                                </>
                              )}
                            </div>

                            {isEditingTitle ? (
                              <form
                                onSubmit={(e) => submitEditingTitle(e, course.id)}
                                className="flex items-center gap-1.5 pt-0.5"
                              >
                                <input
                                  type="text"
                                  value={editingTitle}
                                  onChange={(e) => setEditingTitle(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') cancelEditingTitle();
                                  }}
                                  maxLength={120}
                                  autoFocus
                                  aria-label="Yeni oynatma listesi adı"
                                  data-testid={`playlist-rename-input-${course.id}`}
                                  className="flex-1 min-w-0 rounded-lg border border-primary bg-surface px-2.5 py-1.5 text-sm font-semibold text-ink focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  disabled={!editingTitle.trim()}
                                  aria-label="Yeni adı kaydet"
                                  title="Kaydet"
                                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-on-primary hover:bg-primary-hover disabled:opacity-40 transition-colors"
                                >
                                  <Check className="h-4 w-4" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={cancelEditingTitle}
                                  aria-label="Düzenlemeyi iptal et"
                                  title="İptal"
                                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line-strong text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors"
                                >
                                  <X className="h-4 w-4" aria-hidden="true" />
                                </button>
                              </form>
                            ) : (
                              <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-ink leading-snug">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSelectCourseView(
                                      course.id,
                                      derived.isFreeMode ? 'videos' : 'schedule'
                                    )
                                  }
                                  className="text-left hover:text-primary dark:hover:text-accent transition-colors line-clamp-2"
                                >
                                  {course.title}
                                </button>
                              </h2>
                            )}
                          </div>

                          {/* Card-level quick refresh + action menu */}
                          {!isEditingTitle && (
                            <div className="flex items-center gap-1 shrink-0">
                              {derived.syncablePlaylistId && (
                                <button
                                  type="button"
                                  disabled={isSyncing}
                                  onClick={() => onSyncCourseFromYouTube(course.id)}
                                  aria-label={`"${course.title}" listesini YouTube'dan güncelle`}
                                  title="YouTube'dan yeni videoları kontrol et"
                                  data-testid={`playlist-sync-btn-${course.id}`}
                                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover hover:text-primary disabled:opacity-60 transition-colors"
                                >
                                  <RefreshCw
                                    className={`h-4 w-4 ${isSyncing ? 'animate-spin text-primary' : ''}`}
                                    aria-hidden="true"
                                  />
                                </button>
                              )}

                              <div
                                ref={(el) => {
                                  if (isMenuOpen) activeMenuRef.current = el;
                                }}
                                className="relative"
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenMenuCourseId((prev) =>
                                      prev === course.id ? null : course.id
                                    );
                                  }}
                                  aria-haspopup="menu"
                                  aria-expanded={isMenuOpen}
                                  aria-label={`"${course.title}" listesi işlemleri`}
                                  title="İşlemler"
                                  data-testid={`playlist-menu-btn-${course.id}`}
                                  className={`inline-flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                                    isMenuOpen
                                      ? 'bg-surface-hover text-ink'
                                      : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
                                  }`}
                                >
                                  <MoreVertical className="h-4 w-4" aria-hidden="true" />
                                </button>

                                {isMenuOpen && (
                                  <div
                                    role="menu"
                                    aria-label={`"${course.title}" işlemleri`}
                                    className="absolute right-0 top-full mt-1 z-30 w-52 rounded-lg border border-line-strong bg-surface p-1 shadow-lg"
                                  >
                                    {derived.syncablePlaylistId && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        disabled={isSyncing}
                                        onClick={() => {
                                          setOpenMenuCourseId(null);
                                          onSyncCourseFromYouTube(course.id);
                                        }}
                                        className="flex min-h-[36px] w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-primary disabled:opacity-50 transition-colors whitespace-nowrap"
                                      >
                                        <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                        <span>YouTube&apos;dan güncelle</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      role="menuitem"
                                      data-testid={`playlist-clean-titles-btn-${course.id}`}
                                      onClick={() => {
                                        setOpenMenuCourseId(null);
                                        setCleanModalCourseId(course.id);
                                        setCleanModalOpen(true);
                                      }}
                                      className="flex min-h-[36px] w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-primary transition-colors whitespace-nowrap"
                                    >
                                      <span className="inline-flex items-center gap-2">
                                        <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                        <span>Başlıkları temizle</span>
                                      </span>
                                      {(cleanableCountByCourseId.get(course.id) ?? 0) > 0 && (
                                        <span className="font-mono text-[11px] tabular-nums text-primary dark:text-accent font-semibold">
                                          {cleanableCountByCourseId.get(course.id)}
                                        </span>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuCourseId(null);
                                        startEditingTitle(course);
                                      }}
                                      className="flex min-h-[36px] w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink transition-colors whitespace-nowrap"
                                    >
                                      <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>Adını düzenle</span>
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuCourseId(null);
                                        setEditingCourseId(null);
                                        setEditingCategoryCourseId((prev) =>
                                          prev === course.id ? null : course.id
                                        );
                                      }}
                                      className="flex min-h-[36px] w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink transition-colors whitespace-nowrap"
                                    >
                                      <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>Kategoriyi değiştir</span>
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      disabled={isFirst}
                                      onClick={() => {
                                        setOpenMenuCourseId(null);
                                        onMoveCourse(course.id, 'up', visibleCourseIds);
                                      }}
                                      className="flex min-h-[36px] w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                                    >
                                      <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>Yukarı taşı</span>
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      disabled={isLast}
                                      onClick={() => {
                                        setOpenMenuCourseId(null);
                                        onMoveCourse(course.id, 'down', visibleCourseIds);
                                      }}
                                      className="flex min-h-[36px] w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                                    >
                                      <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>Aşağı taşı</span>
                                    </button>
                                    <div className="my-1 border-t border-line" role="separator" />
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuCourseId(null);
                                        onDeleteCourse(course.id);
                                      }}
                                      className="flex min-h-[36px] w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-danger-ink hover:bg-danger-soft transition-colors whitespace-nowrap"
                                    >
                                      <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>Çöp kutusuna taşı</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Inline category picker (only visible when requested from menu) */}
                        {isEditingCategory && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                            <span className="text-xs font-medium text-ink-muted">
                              Yeni kategori seç:
                            </span>
                            <div className="flex items-center gap-1.5">
                              <CategorySelect
                                ariaLabel={`"${course.title}" kategorisi`}
                                showTagIcon
                                align="right"
                                value={categoryLabel}
                                options={normalizedCategories}
                                onChange={(nextCat) => {
                                  onUpdateCourseCategory(course.id, nextCat);
                                  setEditingCategoryCourseId(null);
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => setEditingCategoryCourseId(null)}
                                aria-label="Kategori seçimini kapat"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Progress bar & tabular stats */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                            <span className="text-ink-body font-medium">
                              {derived.completedVideos}/{derived.totalVideos} video
                              {!derived.isCompleted && derived.remainingEffectiveSeconds > 0
                                ? ` · Kalan ${formatDurationTurkish(derived.remainingEffectiveSeconds)}`
                                : ''}
                            </span>
                            <span
                              className={`font-mono font-semibold ${
                                derived.isCompleted
                                  ? 'text-success-ink'
                                  : 'text-primary dark:text-accent'
                              }`}
                            >
                              %{derived.pct}
                            </span>
                          </div>
                          <div
                            className="h-1.5 w-full rounded-full bg-surface-tint overflow-hidden"
                            role="progressbar"
                            aria-valuenow={derived.pct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${course.title} ilerleme yüzdesi`}
                          >
                            <div
                              className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${
                                derived.isCompleted ? 'bg-success' : 'bg-primary'
                              }`}
                              style={{ width: `${derived.pct}%` }}
                            />
                          </div>
                        </div>

                        {/* Plan summary */}
                        <p className="text-xs text-ink-muted tabular-nums">
                          {derived.isCompleted ? (
                            <span className="text-success-ink font-medium">
                              Tüm videolar tamamlandı
                            </span>
                          ) : derived.isFreeMode ? (
                            <>Serbest çalışma · {course.plan.playbackSpeed}x hız</>
                          ) : (
                            <>
                              {derived.paceLabel} · {course.plan.playbackSpeed}x
                              {derived.estimatedFinishDate
                                ? ` · Tahmini bitiş ${formatTurkishShortDate(derived.estimatedFinishDate)}`
                                : ''}
                            </>
                          )}
                        </p>
                      </div>

                      {/* Card Footer Quick Actions */}
                      <div className="mt-4 pt-3 border-t border-line flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onSelectCourseView(course.id, 'studio', derived.resumeVideoId)
                          }
                          disabled={course.videos.length === 0}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                        >
                          <MonitorPlay className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{primaryCtaLabel}</span>
                        </button>

                        <div className="flex items-center gap-1.5">
                          {!derived.isFreeMode && (
                            <button
                              type="button"
                              onClick={() => onSelectCourseView(course.id, 'schedule')}
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink transition-colors whitespace-nowrap shrink-0"
                            >
                              <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Çizelge</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectCourseView(course.id, 'videos')}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink transition-colors whitespace-nowrap shrink-0"
                          >
                            <ListVideo className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Videolar</span>
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      <CleanTitlesModal
        open={cleanModalOpen}
        courses={courses}
        scopedCourseId={cleanModalCourseId}
        onClose={() => {
          setCleanModalOpen(false);
          setCleanModalCourseId(null);
        }}
        onApply={(courseIds) => onCleanCourseTitles(courseIds)}
      />
    </div>
  );
});
