import React, { memo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  ListVideo,
  MonitorPlay,
  Moon,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { ActiveView, CoursePlaylist } from '../types/study';
import {
  getCourseCompletionPercent,
  getSidebarCategoryChips,
  normalizeCourseCategory,
  partitionCoursesByCompletion,
} from '../utils/courseOrganization';
import {
  SIDEBAR_AUTO_HIDE_LEAVE_DELAY_MS,
  shouldAutoHideSidebarOnInteraction,
  shouldScheduleAutoHideOnPointerLeave,
} from '../utils/sidebarAutoHide';

interface SidebarProps {
  courses: CoursePlaylist[];
  categories: string[];
  trashedCount: number;
  activeCourseId: string | null;
  activeView: ActiveView;
  theme: 'light' | 'dark';
  mobileOpen: boolean;
  desktopOpen: boolean;
  autoHideDesktop: boolean;
  onCloseMobile: () => void;
  onAutoHideDesktop: () => void;
  onToggleAutoHideDesktop: () => void;
  onSelectView: (view: ActiveView) => void;
  onSelectCourse: (courseId: string) => void;
  onRenameCourse: (courseId: string, newTitle: string) => void;
  onMoveCourse: (courseId: string, direction: 'up' | 'down', scopeIds: string[]) => void;
  onDeleteCourse: (courseId: string) => void;
  onOpenTrash: () => void;
  onOpenAddModal: () => void;
  onToggleTheme: () => void;
  settingsOpen?: boolean;
  settingsTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  onOpenSettings: (opener?: HTMLElement | null) => void;
}

const NAV_ITEMS: { id: ActiveView; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', label: 'Ana Sayfa', icon: CalendarCheck },
  { id: 'schedule', label: 'Çalışma Çizelgesi', icon: CalendarDays },
  { id: 'videos', label: 'Video Listesi', icon: ListVideo },
  { id: 'studio', label: 'Çalışma Ortamı', icon: MonitorPlay },
  { id: 'tools', label: 'Araçlar', icon: LayoutGrid },
];

export const Sidebar = memo(function Sidebar({
  courses,
  categories,
  trashedCount,
  activeCourseId,
  activeView,
  theme,
  mobileOpen,
  desktopOpen,
  autoHideDesktop,
  onCloseMobile,
  onAutoHideDesktop,
  onToggleAutoHideDesktop,
  onSelectView,
  onSelectCourse,
  onRenameCourse,
  onMoveCourse,
  onDeleteCourse,
  onOpenTrash,
  onOpenAddModal,
  onToggleTheme,
  settingsOpen = false,
  settingsTriggerRef,
  onOpenSettings,
}: SidebarProps) {
  const [editingCourseId, setEditingCourseId] = React.useState<string | null>(null);
  const [editingTitle, setEditingTitle] = React.useState('');
  const [selectedCategory, setSelectedCategory] = React.useState<string>('ALL');
  const [completedExpanded, setCompletedExpanded] = React.useState<boolean>(true);
  const [openMenuCourseId, setOpenMenuCourseId] = React.useState<string | null>(null);
  const [openMenuUpward, setOpenMenuUpward] = React.useState<boolean>(false);
  const activeMenuRef = React.useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const categoryTabsRef = React.useRef<HTMLDivElement | null>(null);
  const leaveTimerRef = React.useRef<number | null>(null);
  const pointerEnteredRef = React.useRef<boolean>(false);
  const [overlayRendered, setOverlayRendered] = React.useState<boolean>(
    () => autoHideDesktop && desktopOpen
  );
  const [overlayVisible, setOverlayVisible] = React.useState<boolean>(
    () => autoHideDesktop && desktopOpen
  );
  const [catScrollEdges, setCatScrollEdges] = React.useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const clearLeaveTimer = React.useCallback(() => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    return () => clearLeaveTimer();
  }, [clearLeaveTimer]);

  // Smooth 200ms slide-in/out lifecycle when desktop auto-hide overlay is active
  React.useEffect(() => {
    clearLeaveTimer();
    const shouldShowOverlay = autoHideDesktop && desktopOpen;
    if (!shouldShowOverlay) {
      pointerEnteredRef.current = false;
      setOverlayVisible(false);
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reduced || !autoHideDesktop) {
        setOverlayRendered(false);
        return;
      }
      const timer = window.setTimeout(() => setOverlayRendered(false), 200);
      return () => window.clearTimeout(timer);
    }

    setOverlayRendered(true);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setOverlayVisible(true);
      return;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setOverlayVisible(true));
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [autoHideDesktop, desktopOpen, clearLeaveTimer]);

  // Escape closes mobile drawer or auto-hide desktop overlay when not editing / using a menu
  React.useEffect(() => {
    const canCloseMobile = mobileOpen && !editingCourseId && !openMenuCourseId;
    const canCloseDesktop =
      desktopOpen && autoHideDesktop && !editingCourseId && !openMenuCourseId;
    if (!canCloseMobile && !canCloseDesktop) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (canCloseMobile) {
        onCloseMobile();
      } else if (canCloseDesktop) {
        clearLeaveTimer();
        onAutoHideDesktop();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [
    mobileOpen,
    desktopOpen,
    autoHideDesktop,
    editingCourseId,
    openMenuCourseId,
    onCloseMobile,
    onAutoHideDesktop,
    clearLeaveTimer,
  ]);

  const dismissAfterSelection = React.useCallback(
    (isMobile: boolean) => {
      if (isMobile) {
        onCloseMobile();
        return;
      }
      if (
        shouldAutoHideSidebarOnInteraction({
          autoHideEnabled: autoHideDesktop,
          isEditingCourse: Boolean(editingCourseId),
          isCourseMenuOpen: Boolean(openMenuCourseId),
        })
      ) {
        clearLeaveTimer();
        onAutoHideDesktop();
      }
    },
    [
      autoHideDesktop,
      editingCourseId,
      openMenuCourseId,
      onCloseMobile,
      onAutoHideDesktop,
      clearLeaveTimer,
    ]
  );

  const updateCategoryScrollEdges = React.useCallback(() => {
    const el = categoryTabsRef.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setCatScrollEdges((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right }
    );
  }, []);

  const categoryChips = React.useMemo(
    () => getSidebarCategoryChips(courses, categories),
    [courses, categories]
  );

  React.useEffect(() => {
    if (
      selectedCategory !== 'ALL' &&
      !categoryChips.some((chip) => chip.category === selectedCategory)
    ) {
      setSelectedCategory('ALL');
    }
  }, [categoryChips, selectedCategory]);

  React.useEffect(() => {
    const rafId = window.requestAnimationFrame(updateCategoryScrollEdges);
    const el = categoryTabsRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(rafId);
    }
    const ro = new ResizeObserver(updateCategoryScrollEdges);
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [categoryChips, updateCategoryScrollEdges]);

  const filteredCourses = React.useMemo(() => {
    if (selectedCategory === 'ALL') return courses;
    return courses.filter(
      (course) => normalizeCourseCategory(course.category) === selectedCategory
    );
  }, [courses, selectedCategory]);

  const { inProgress: inProgressCourses, completed: completedCourses } = React.useMemo(
    () => partitionCoursesByCompletion(filteredCourses),
    [filteredCourses]
  );

  React.useEffect(() => {
    if (editingCourseId && !courses.some((c) => c.id === editingCourseId)) {
      setEditingCourseId(null);
      setEditingTitle('');
    }
  }, [courses, editingCourseId]);

  React.useEffect(() => {
    if (openMenuCourseId && !filteredCourses.some((c) => c.id === openMenuCourseId)) {
      setOpenMenuCourseId(null);
    }
  }, [filteredCourses, openMenuCourseId]);

  React.useEffect(() => {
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

  const startEditing = (course: CoursePlaylist) => {
    setEditingCourseId(course.id);
    setEditingTitle(course.title);
  };

  const cancelEditing = () => {
    setEditingCourseId(null);
    setEditingTitle('');
  };

  const submitEditing = (e: React.FormEvent, courseId: string) => {
    e.preventDefault();
    const cleaned = editingTitle.trim();
    if (!cleaned) return;
    onRenameCourse(courseId, cleaned);
    setEditingCourseId(null);
    setEditingTitle('');
  };

  const renderCourseList = (
    list: CoursePlaylist[],
    isCompletedGroup: boolean,
    isMobile: boolean
  ) => {
    const scopeIds = list.map((c) => c.id);

    return (
      <ul className="divide-y divide-line">
        {list.map((course, idx) => {
          const isSelected = course.id === activeCourseId;
          const isEditing = editingCourseId === course.id;
          const isMenuOpen = openMenuCourseId === course.id;
          const pct = getCourseCompletionPercent(course);
          const isFirst = idx === 0;
          const isLast = idx === list.length - 1;

          if (isEditing) {
            return (
              <li key={course.id} className="py-1">
                <form
                  onSubmit={(e) => submitEditing(e, course.id)}
                  className="flex items-center gap-1 rounded-md bg-surface-hover px-2 py-1"
                >
                  <input
                    type="text"
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') cancelEditing();
                    }}
                    maxLength={120}
                    autoFocus
                    aria-label="Yeni oynatma listesi adı"
                    className="flex-1 min-w-0 rounded-md border border-primary bg-surface px-2 py-1 text-xs font-medium text-ink focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!editingTitle.trim()}
                    aria-label="Yeni adı kaydet"
                    title="Kaydet"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary hover:bg-primary-hover text-on-primary disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={cancelEditing}
                    aria-label="Düzenlemeyi iptal et"
                    title="İptal"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-surface/70 transition-colors"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </form>
              </li>
            );
          }

          return (
            <li
              key={course.id}
              data-testid={`sidebar-course-${course.id}`}
              className={`relative flex items-center gap-1 rounded-md transition-colors ${
                isMenuOpen ? 'z-20' : ''
              } ${
                isSelected
                  ? 'bg-primary/10 dark:bg-primary/15'
                  : 'hover:bg-surface-hover/70'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setOpenMenuCourseId(null);
                  onSelectCourse(course.id);
                  dismissAfterSelection(isMobile);
                }}
                className={`flex min-h-[38px] flex-1 min-w-0 items-center justify-between gap-2 pl-2.5 pr-1 py-2 text-left text-sm transition-colors ${
                  isSelected
                    ? 'font-semibold text-primary dark:text-ink'
                    : 'text-ink-body hover:text-ink'
                }`}
              >
                <span className="truncate" title={course.title}>
                  {course.title}
                </span>
                <span
                  className={`font-mono text-xs tabular-nums shrink-0 ${
                    isCompletedGroup
                      ? 'text-success-ink font-semibold'
                      : isSelected
                        ? 'text-primary dark:text-accent'
                        : 'text-ink-muted'
                  }`}
                >
                  %{pct}
                </span>
              </button>

              <div
                ref={(el) => {
                  if (isMenuOpen) activeMenuRef.current = el;
                }}
                className="relative shrink-0 pr-1"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isMenuOpen) {
                      setOpenMenuCourseId(null);
                      return;
                    }
                    const rect = e.currentTarget.getBoundingClientRect();
                    const containerRect = scrollContainerRef.current?.getBoundingClientRect();
                    const bottomLimit = containerRect?.bottom ?? window.innerHeight;
                    const topLimit = containerRect?.top ?? 0;
                    const spaceBelow = bottomLimit - rect.bottom;
                    const spaceAbove = rect.top - topLimit;
                    setOpenMenuUpward(spaceBelow < 175 && spaceAbove > spaceBelow);
                    setOpenMenuCourseId(course.id);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={isMenuOpen}
                  aria-label={`"${course.title}" listesi işlemleri`}
                  title="İşlemler"
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                    isMenuOpen
                      ? 'bg-surface-hover text-ink opacity-100'
                      : 'text-ink-muted opacity-70 hover:bg-surface-hover hover:text-ink hover:opacity-100'
                  }`}
                >
                  <MoreVertical className="h-4 w-4" aria-hidden="true" />
                </button>

                {isMenuOpen && (
                  <div
                    role="menu"
                    aria-label={`"${course.title}" işlemleri`}
                    className={`absolute right-1 z-30 w-44 rounded-lg border border-line-strong bg-surface p-1 shadow-lg ${
                      openMenuUpward ? 'bottom-full mb-1' : 'top-full mt-1'
                    }`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={isFirst}
                      onClick={() => {
                        setOpenMenuCourseId(null);
                        onMoveCourse(course.id, 'up', scopeIds);
                      }}
                      className="flex min-h-[34px] w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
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
                        onMoveCourse(course.id, 'down', scopeIds);
                      }}
                      className="flex min-h-[34px] w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                    >
                      <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Aşağı taşı</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuCourseId(null);
                        startEditing(course);
                      }}
                      className="flex min-h-[34px] w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-primary transition-colors whitespace-nowrap"
                    >
                      <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Adını düzenle</span>
                    </button>
                    <div className="my-1 border-t border-line" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuCourseId(null);
                        onDeleteCourse(course.id);
                      }}
                      className="flex min-h-[34px] w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-danger-ink hover:bg-danger-soft transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Çöp kutusuna taşı</span>
                    </button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  };

  const renderSidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-surface border-r border-line">
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between gap-2 px-5 border-b border-line shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/favicon.svg" alt="DersRotası" className="h-7 w-7 rounded-lg shrink-0 object-cover shadow-xs" />
          <span className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap">
            DersRotası
          </span>
        </div>
        {!isMobile ? (
          <button
            type="button"
            onClick={() => {
              clearLeaveTimer();
              if (!autoHideDesktop) {
                pointerEnteredRef.current = true;
              }
              onToggleAutoHideDesktop();
            }}
            aria-pressed={autoHideDesktop}
            aria-label={
              autoHideDesktop ? 'Yan paneli sabitle' : 'Yan paneli otomatik gizle'
            }
            title={
              autoHideDesktop
                ? 'Otomatik gizleme açık · Sabitlemek için tıkla'
                : 'Yan panel sabit · Otomatik gizlemek için tıkla'
            }
            data-testid="sidebar-autohide-toggle"
            className={`hidden lg:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
              autoHideDesktop
                ? 'bg-primary-soft text-primary dark:text-accent hover:bg-primary-soft/80'
                : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
            }`}
          >
            {autoHideDesktop ? (
              <PinOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Pin className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        ) : (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Menüyü kapat"
            className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Primary Views */}
      <nav aria-label="Ana menü" className="px-3 py-2.5 space-y-0.5 border-b border-line">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectView(item.id);
                dismissAfterSelection(isMobile);
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-primary text-on-primary'
                  : 'text-ink-body hover:bg-surface-hover hover:text-ink'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Saved Playlists */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-3 pt-2.5 pb-3">
        <div className="flex items-center justify-between gap-2 px-1.5 mb-2">
          <h2 className="text-xs font-semibold text-ink-muted truncate">
            Oynatma Listelerim
          </h2>
          <button
            type="button"
            onClick={() => {
              onOpenAddModal();
              dismissAfterSelection(isMobile);
            }}
            aria-label="Yeni oynatma listesi ekle"
            className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-primary/25 bg-primary-soft/60 dark:bg-primary/15 px-2 py-1 text-xs font-semibold text-primary dark:text-accent hover:bg-primary-soft dark:hover:bg-primary/25 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Ekle</span>
          </button>
        </div>

        {/* Single-row Horizontally Scrollable Category Tabs (click active tab again to show all) */}
        {courses.length > 0 && categoryChips.length > 0 && (
          <div className="relative rounded-lg bg-surface-tint mb-2.5 overflow-hidden">
            <div
              ref={categoryTabsRef}
              role="group"
              aria-label="Kategori filtresi"
              onScroll={updateCategoryScrollEdges}
              onWheel={(e) => {
                const el = e.currentTarget;
                if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  el.scrollLeft += e.deltaY;
                }
              }}
              className="flex items-center gap-1 overflow-x-auto no-scrollbar p-1 scroll-smooth"
            >
              {categoryChips.map((chip) => {
                const isChipActive = selectedCategory === chip.category;
                return (
                  <button
                    key={chip.category}
                    type="button"
                    onClick={(e) => {
                      setSelectedCategory((prev) =>
                        prev === chip.category ? 'ALL' : chip.category
                      );
                      e.currentTarget.scrollIntoView({
                        behavior: 'smooth',
                        inline: 'nearest',
                        block: 'nearest',
                      });
                    }}
                    aria-pressed={isChipActive}
                    title={
                      isChipActive
                        ? 'Filtreyi kaldırmak için tekrar tıkla'
                        : `${chip.category} listelerini filtrele`
                    }
                    className={`min-h-[28px] shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium tabular-nums transition-colors ${
                      isChipActive
                        ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                        : 'text-ink-body dark:text-ink-muted hover:text-ink'
                    }`}
                  >
                    {chip.category} ({chip.count})
                  </button>
                );
              })}
            </div>
            {catScrollEdges.left && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-surface-tint to-transparent"
              />
            )}
            {catScrollEdges.right && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-surface-tint to-transparent"
              />
            )}
          </div>
        )}

        {courses.length === 0 ? (
          <p className="px-3 py-4 text-xs sm:text-sm text-ink-muted">
            Henüz kayıtlı oynatma listen yok.
          </p>
        ) : (
          <div className="space-y-3">
            {inProgressCourses.length > 0 && renderCourseList(inProgressCourses, false, isMobile)}

            {completedCourses.length > 0 && (
              <div
                data-testid="sidebar-completed-group"
                className={inProgressCourses.length > 0 ? 'pt-3 border-t border-line' : ''}
              >
                <button
                  type="button"
                  onClick={() => setCompletedExpanded((prev) => !prev)}
                  aria-expanded={completedExpanded}
                  className="flex min-h-[36px] w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs font-semibold text-success-ink hover:bg-surface-hover transition-colors"
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    {completedExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">Tamamlananlar</span>
                  </span>
                  <span className="font-mono text-xs tabular-nums shrink-0">
                    {completedCourses.length}
                  </span>
                </button>
                {completedExpanded && (
                  <div className="mt-1.5">{renderCourseList(completedCourses, true, isMobile)}</div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Playlist Trash Can Trigger */}
        <div className="mt-4 pt-3 border-t border-line">
          <button
            type="button"
            onClick={() => {
              onOpenTrash();
              dismissAfterSelection(isMobile);
            }}
            className="flex min-h-[36px] w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Çöp Kutusu</span>
            </span>
            {trashedCount > 0 && (
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                {trashedCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Bottom settings gear & quick theme toggle */}
      <div className="border-t border-line p-3 shrink-0 flex items-center gap-1.5">
        <button
          ref={!isMobile ? settingsTriggerRef : undefined}
          type="button"
          onClick={(e) => {
            clearLeaveTimer();
            onOpenSettings(e.currentTarget);
            if (!isMobile && autoHideDesktop) {
              onAutoHideDesktop();
            }
          }}
          aria-haspopup="dialog"
          aria-expanded={settingsOpen}
          data-testid={isMobile ? 'mobile-sidebar-settings-trigger' : 'sidebar-settings-trigger'}
          className={`flex min-h-[36px] flex-1 items-center gap-2.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            settingsOpen
              ? 'bg-primary-soft text-primary dark:text-accent font-semibold'
              : 'text-ink-body hover:bg-surface-hover hover:text-ink'
          }`}
        >
          <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Ayarlar</span>
        </button>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}
          title={theme === 'dark' ? 'Açık Tema' : 'Koyu Tema'}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-body hover:bg-surface-hover transition-colors"
        >
          {theme === 'dark' ? (
            <Sun className="h-4 w-4 text-accent" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4 text-primary" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar: docked when pinned, smooth slide-over overlay when auto-hide is enabled */}
      {!autoHideDesktop && desktopOpen && (
        <aside
          data-testid="desktop-sidebar-docked"
          className="hidden lg:block w-[280px] shrink-0 h-screen sticky top-0"
        >
          {renderSidebarContent(false)}
        </aside>
      )}

      {autoHideDesktop && overlayRendered && (
        <div
          data-testid="desktop-sidebar-overlay-root"
          className="hidden lg:flex fixed inset-0 z-40"
        >
          <div
            data-testid="desktop-sidebar-backdrop"
            aria-hidden="true"
            onClick={() => {
              clearLeaveTimer();
              onAutoHideDesktop();
            }}
            className={`fixed inset-0 bg-black/10 transition-opacity duration-200 motion-reduce:transition-none ${
              overlayVisible ? 'opacity-100' : 'opacity-0'
            }`}
          />
          <aside
            data-testid="desktop-sidebar-overlay"
            onMouseEnter={() => {
              pointerEnteredRef.current = true;
              clearLeaveTimer();
            }}
            onMouseLeave={() => {
              if (
                shouldScheduleAutoHideOnPointerLeave({
                  autoHideEnabled: autoHideDesktop,
                  pointerHasEntered: pointerEnteredRef.current,
                  isEditingCourse: Boolean(editingCourseId),
                  isCourseMenuOpen: Boolean(openMenuCourseId),
                })
              ) {
                clearLeaveTimer();
                leaveTimerRef.current = window.setTimeout(() => {
                  leaveTimerRef.current = null;
                  onAutoHideDesktop();
                }, SIDEBAR_AUTO_HIDE_LEAVE_DELAY_MS);
              }
            }}
            className={`relative z-10 w-[280px] h-full shadow-2xl will-change-transform transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
              overlayVisible ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Mobile drawer overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-ink/50 dark:bg-page/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-[296px] max-w-[85vw] h-full">
            {renderSidebarContent(true)}
          </div>
        </div>
      )}
    </>
  );
});
