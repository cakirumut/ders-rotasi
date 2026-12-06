import React, { memo } from 'react';
import {
  CalendarCheck,
  CalendarDays,
  Check,
  ChevronRight,
  LayoutGrid,
  ListVideo,
  MonitorPlay,
  Moon,
  Pencil,
  Plus,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { ActiveView, CoursePlaylist } from '../types/study';

interface SidebarProps {
  courses: CoursePlaylist[];
  trashedCount: number;
  activeCourseId: string | null;
  activeView: ActiveView;
  theme: 'light' | 'dark';
  mobileOpen: boolean;
  desktopOpen: boolean;
  toolsOpen: boolean;
  onCloseMobile: () => void;
  onSelectView: (view: ActiveView) => void;
  onToggleTools: () => void;
  onSelectCourse: (courseId: string) => void;
  onRenameCourse: (courseId: string, newTitle: string) => void;
  onDeleteCourse: (courseId: string) => void;
  onOpenTrash: () => void;
  onOpenAddModal: () => void;
  onToggleTheme: () => void;
}

const NAV_ITEMS: { id: ActiveView; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', label: 'Ana Sayfa', icon: CalendarCheck },
  { id: 'schedule', label: 'Çalışma Çizelgesi', icon: CalendarDays },
  { id: 'videos', label: 'Video Listesi', icon: ListVideo },
  { id: 'studio', label: 'Çalışma Ortamı', icon: MonitorPlay },
];

function getCoursePercent(course: CoursePlaylist): number {
  let total = 0;
  let done = 0;
  for (const v of course.videos) {
    total += v.durationSeconds;
    done += v.completed ? v.durationSeconds : Math.min(v.durationSeconds, v.watchedSeconds || 0);
  }
  return total === 0 ? 0 : Math.min(100, Math.round((done / total) * 100));
}

export const Sidebar = memo(function Sidebar({
  courses,
  trashedCount,
  activeCourseId,
  activeView,
  theme,
  mobileOpen,
  desktopOpen,
  toolsOpen,
  onCloseMobile,
  onSelectView,
  onToggleTools,
  onSelectCourse,
  onRenameCourse,
  onDeleteCourse,
  onOpenTrash,
  onOpenAddModal,
  onToggleTheme,
}: SidebarProps) {
  const [editingCourseId, setEditingCourseId] = React.useState<string | null>(null);
  const [editingTitle, setEditingTitle] = React.useState('');

  React.useEffect(() => {
    if (editingCourseId && !courses.some((c) => c.id === editingCourseId)) {
      setEditingCourseId(null);
      setEditingTitle('');
    }
  }, [courses, editingCourseId]);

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

  const sidebarContent = (
    <div className="flex h-full flex-col bg-surface border-r border-line">
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between px-5 border-b border-line shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/favicon.svg" alt="DersRotası" className="h-7 w-7 rounded-lg shrink-0 object-cover shadow-xs" />
          <span className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap">
            DersRotası
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Menüyü kapat"
          className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover hover:text-ink transition-colors"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary Views */}
      <nav aria-label="Ana menü" className="px-3 py-4 space-y-1 border-b border-line">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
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

        {/* Tools App-Folder Trigger */}
        <button
          type="button"
          onClick={() => {
            onToggleTools();
            onCloseMobile();
          }}
          aria-expanded={toolsOpen}
          aria-controls="tools-folder-drawer"
          className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
            toolsOpen
              ? 'bg-surface-tint text-primary dark:text-accent font-semibold'
              : 'text-ink-body hover:bg-surface-hover hover:text-ink'
          }`}
        >
          <span className="inline-flex items-center gap-3 min-w-0">
            <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Araçlar</span>
          </span>
          <ChevronRight
            className={`h-4 w-4 shrink-0 transition-transform duration-150 ${
              toolsOpen ? 'translate-x-0.5' : ''
            }`}
            aria-hidden="true"
          />
        </button>
      </nav>

      {/* Saved Playlists */}
      <div className="flex-1 overflow-y-auto px-3 py-4">
        <div className="flex items-center justify-between px-2 mb-2.5">
          <h2 className="text-xs font-semibold text-ink-muted">
            Oynatma Listelerim
          </h2>
          <button
            type="button"
            onClick={() => {
              onOpenAddModal();
              onCloseMobile();
            }}
            className="inline-flex items-center gap-1 rounded-md bg-accent/35 dark:bg-accent/15 px-2 py-1 text-[11px] font-semibold text-primary dark:text-accent hover:bg-accent/55 dark:hover:bg-accent/25 transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Liste Ekle</span>
          </button>
        </div>

        {courses.length === 0 ? (
          <p className="px-3 py-4 text-xs text-ink-muted">
            Henüz kayıtlı oynatma listeniz yok.
          </p>
        ) : (
          <ul className="space-y-1">
            {courses.map((course) => {
              const isSelected = course.id === activeCourseId;
              const isEditing = editingCourseId === course.id;
              const pct = getCoursePercent(course);

              if (isEditing) {
                return (
                  <li key={course.id}>
                    <form
                      onSubmit={(e) => submitEditing(e, course.id)}
                      className="flex items-center gap-1 rounded-lg bg-surface-hover px-2 py-1.5"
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
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary hover:bg-primary-hover text-on-primary disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={cancelEditing}
                        aria-label="Düzenlemeyi iptal et"
                        title="İptal"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-surface/70 transition-colors"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  </li>
                );
              }

              return (
                <li key={course.id} className="group flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCourse(course.id);
                      onCloseMobile();
                    }}
                    className={`flex flex-1 min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                      isSelected
                        ? 'bg-primary/10 dark:bg-primary/15 font-semibold text-primary dark:text-ink'
                        : 'text-ink-body hover:bg-surface-hover hover:text-ink'
                    }`}
                  >
                    <span className="truncate">{course.title}</span>
                    <span
                      className={`font-mono text-xs tabular-nums shrink-0 ${
                        isSelected
                          ? 'text-primary dark:text-accent'
                          : 'text-ink-muted'
                      }`}
                    >
                      %{pct}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => startEditing(course)}
                    aria-label={`"${course.title}" listesinin adını düzenle`}
                    title="İsmi düzenle"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted opacity-70 hover:bg-surface-hover hover:text-primary hover:opacity-100 transition-colors"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCourse(course.id)}
                    aria-label={`"${course.title}" listesini çöp kutusuna taşı`}
                    title="Çöp kutusuna taşı"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted opacity-70 hover:bg-danger-soft hover:text-danger-ink hover:opacity-100 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {/* Playlist Trash Can Trigger */}
        <div className="mt-4 pt-3 border-t border-line">
          <button
            type="button"
            onClick={() => {
              onOpenTrash();
              onCloseMobile();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium text-ink-body hover:bg-surface-hover hover:text-ink transition-colors"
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

      {/* Bottom theme utility */}
      <div className="border-t border-line p-3 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-ink-body hover:bg-surface-hover transition-colors"
        >
          <span>{theme === 'dark' ? 'Açık Tema' : 'Koyu Tema'}</span>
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
      {/* Desktop collapsible sidebar */}
      {desktopOpen && (
        <aside className="hidden lg:block w-[264px] shrink-0 h-screen sticky top-0">
          {sidebarContent}
        </aside>
      )}

      {/* Mobile drawer overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-ink/50 dark:bg-page/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-[280px] max-w-[85vw] h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
});
