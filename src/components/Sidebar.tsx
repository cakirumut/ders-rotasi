import React, { memo } from 'react';
import {
  CalendarDays,
  Headphones,
  LayoutDashboard,
  ListVideo,
  Moon,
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
  onCloseMobile: () => void;
  onSelectView: (view: ActiveView) => void;
  onSelectCourse: (courseId: string) => void;
  onDeleteCourse: (courseId: string) => void;
  onOpenTrash: () => void;
  onOpenAddModal: () => void;
  onToggleTheme: () => void;
}

const NAV_ITEMS: { id: ActiveView; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', label: 'Anasayfa', icon: LayoutDashboard },
  { id: 'schedule', label: 'Çalışma Çizelgesi', icon: CalendarDays },
  { id: 'videos', label: 'Video Listesi', icon: ListVideo },
  { id: 'studio', label: 'Odak Stüdyosu', icon: Headphones },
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
  onCloseMobile,
  onSelectView,
  onSelectCourse,
  onDeleteCourse,
  onOpenTrash,
  onOpenAddModal,
  onToggleTheme,
}: SidebarProps) {
  const sidebarContent = (
    <div className="flex h-full flex-col bg-white dark:bg-[#111827] border-r border-slate-200 dark:border-slate-800">
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between px-5 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/favicon.svg" alt="DersRotası" className="h-7 w-7 rounded-lg shrink-0 object-cover shadow-xs" />
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            DersRotası
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Menüyü kapat"
          className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary Views */}
      <nav aria-label="Ana menü" className="px-3 py-4 space-y-1 border-b border-slate-200 dark:border-slate-800">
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
                  ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Saved Playlists */}
      <div className="flex-1 overflow-y-auto px-3 py-4">
        <div className="flex items-center justify-between px-2 mb-2.5">
          <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Oynatma Listelerim
          </h2>
          <button
            type="button"
            onClick={() => {
              onOpenAddModal();
              onCloseMobile();
            }}
            className="inline-flex items-center gap-1 rounded-md bg-teal-50 dark:bg-teal-950/60 px-2 py-1 text-[11px] font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Liste Ekle</span>
          </button>
        </div>

        {courses.length === 0 ? (
          <p className="px-3 py-4 text-xs text-slate-500 dark:text-slate-400">
            Henüz kayıtlı oynatma listeniz yok.
          </p>
        ) : (
          <ul className="space-y-1">
            {courses.map((course) => {
              const isSelected = course.id === activeCourseId;
              const pct = getCoursePercent(course);
              return (
                <li key={course.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCourse(course.id);
                      onCloseMobile();
                    }}
                    className={`flex flex-1 min-w-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                      isSelected
                        ? 'bg-slate-100 font-semibold text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/40 dark:hover:text-slate-200'
                    }`}
                  >
                    <span className="truncate">{course.title}</span>
                    <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      %{pct}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCourse(course.id)}
                    aria-label={`"${course.title}" listesini çöp kutusuna taşı`}
                    title="Çöp kutusuna taşı"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 opacity-70 hover:bg-red-50 hover:text-red-600 hover:opacity-100 dark:hover:bg-red-950/50 dark:hover:text-red-400 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {/* Playlist Trash Can Trigger */}
        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80">
          <button
            type="button"
            onClick={() => {
              onOpenTrash();
              onCloseMobile();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800/70 dark:hover:text-slate-100 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Çöp Kutusu</span>
            </span>
            {trashedCount > 0 && (
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {trashedCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Bottom theme utility */}
      <div className="border-t border-slate-200 dark:border-slate-800 p-3 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <span>{theme === 'dark' ? 'Açık Tema' : 'Koyu Tema'}</span>
          {theme === 'dark' ? (
            <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
          ) : (
            <Moon className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-[264px] shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile drawer overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-[280px] max-w-[85vw] h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
});
