import React from 'react';
import { GraduationCap, Timer } from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import { AgsCounterView } from './AgsCounterView';

export type ToolsSubView = 'menu' | 'ags-counter';

interface ToolsViewProps {
  subView: ToolsSubView;
  courses: CoursePlaylist[];
  onChangeSubView: (subView: ToolsSubView) => void;
  onOpenPomodoro: () => void;
  onSelectCourseView: (
    courseId: string,
    view: 'schedule' | 'videos' | 'studio',
    videoId?: string
  ) => void;
  onOpenAddPlaylist?: () => void;
}

export const ToolsView = React.memo(function ToolsView({
  subView,
  courses,
  onChangeSubView,
  onOpenPomodoro,
  onSelectCourseView,
  onOpenAddPlaylist,
}: ToolsViewProps) {
  if (subView === 'ags-counter') {
    return (
      <AgsCounterView
        courses={courses}
        onBack={() => onChangeSubView('menu')}
        onSelectCourseView={onSelectCourseView}
        onOpenAddPlaylist={onOpenAddPlaylist}
      />
    );
  }

  const tools = [
    {
      id: 'pomodoro',
      name: 'Odak Sayacı',
      icon: Timer,
      onOpen: onOpenPomodoro,
    },
    {
      id: 'ags-counter',
      name: 'AGS Sayacı',
      icon: GraduationCap,
      onOpen: () => onChangeSubView('ags-counter'),
    },
  ];

  return (
    <div className="space-y-7" data-testid="tools-view">
      {/* Page Header matching other tabs */}
      <section className="pb-4 border-b border-line space-y-1">
        <p className="text-xs font-medium text-ink-muted">Çalışma Araçları</p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
          Araçlar
        </h1>
      </section>

      {/* Clean icon launcher grid */}
      <section aria-label="Çalışma araçları">
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {tools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={tool.onOpen}
                data-testid={`tool-tile-${tool.id}`}
                className="group flex min-h-[132px] flex-col items-center justify-center gap-3 rounded-xl border border-line bg-surface p-5 text-center hover:bg-surface-hover hover:border-line-strong transition-colors"
              >
                <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-tint text-primary dark:text-accent group-hover:scale-105 transition-transform motion-reduce:transition-none">
                  <Icon className="h-7 w-7" aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold text-ink leading-snug">
                  {tool.name}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
});
