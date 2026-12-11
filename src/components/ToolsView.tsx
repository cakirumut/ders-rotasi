import React, { useMemo } from 'react';
import { ChevronRight, GraduationCap, Timer } from 'lucide-react';
import type { CoursePlaylist } from '../types/study';
import {
  AGS_EXAM_SESSION,
  computeCountdownParts,
} from '../utils/agsCountdown';
import { AgsCounterView } from './AgsCounterView';
import { useTodayIso } from '../hooks/useTodayIso';

export type ToolsSubView = 'menu' | 'ags-counter';

interface ToolsPomodoroSummary {
  phase: 'idle' | 'focus' | 'break';
  running: boolean;
  focusMinutes: number;
  shortBreakMinutes: number;
}

interface ToolsViewProps {
  subView: ToolsSubView;
  courses: CoursePlaylist[];
  pomodoroSummary?: ToolsPomodoroSummary;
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
  pomodoroSummary,
  onChangeSubView,
  onOpenPomodoro,
  onSelectCourseView,
  onOpenAddPlaylist,
}: ToolsViewProps) {
  const todayIso = useTodayIso();
  const agsDaysLeft = useMemo(() => {
    const parts = computeCountdownParts(
      AGS_EXAM_SESSION.targetIso,
      Date.now(),
      AGS_EXAM_SESSION.cycleStartIso
    );
    return parts.isPassed ? null : parts.days;
  }, [todayIso]);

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

  const pomodoroMeta =
    pomodoroSummary && pomodoroSummary.phase !== 'idle'
      ? pomodoroSummary.running
        ? pomodoroSummary.phase === 'focus'
          ? 'Odak oturumu sürüyor'
          : 'Mola sürüyor'
        : 'Oturum duraklatıldı'
      : `${pomodoroSummary?.focusMinutes ?? 25} dk odak · ${pomodoroSummary?.shortBreakMinutes ?? 5} dk mola`;

  const agsMeta =
    agsDaysLeft !== null
      ? `${agsDaysLeft} gün kaldı · ${AGS_EXAM_SESSION.dateLabel}`
      : AGS_EXAM_SESSION.dateLabel;

  const tools = [
    {
      id: 'pomodoro',
      name: 'Odak Sayacı',
      description: 'Pomodoro veya seçtiğin video süresine göre otomatik odak blokları yönet.',
      meta: pomodoroMeta,
      highlightMeta: Boolean(pomodoroSummary && pomodoroSummary.phase !== 'idle'),
      icon: Timer,
      onOpen: onOpenPomodoro,
    },
    {
      id: 'ags-counter',
      name: 'AGS Sayacı',
      description: 'MEB-AGS 2027 canlı geri sayımı ve derslerinin sınava yetişme analizi.',
      meta: agsMeta,
      highlightMeta: false,
      icon: GraduationCap,
      onOpen: () => onChangeSubView('ags-counter'),
    },
  ];

  return (
    <div className="space-y-6" data-testid="tools-view">
      {/* Page Header matching other tabs */}
      <section className="pb-3.5 border-b border-line space-y-1">
        <p className="text-xs font-medium text-ink-muted">Çalışma Araçları</p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
          Araçlar
        </h1>
      </section>

      {/* Clean informative tool cards */}
      <section aria-label="Çalışma araçları">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-4xl">
          {tools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={tool.onOpen}
                data-testid={`tool-tile-${tool.id}`}
                className="group flex items-center gap-4 rounded-xl border border-line bg-surface p-5 text-left hover:bg-surface-hover/65 hover:border-line-strong transition-colors"
              >
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-surface-tint text-primary dark:text-accent group-hover:scale-105 transition-transform motion-reduce:transition-none">
                  <Icon className="h-6 w-6" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-base font-bold text-ink leading-snug">
                      {tool.name}
                    </span>
                    <ChevronRight
                      className="h-4 w-4 text-ink-muted group-hover:text-primary group-hover:translate-x-0.5 transition-transform shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="text-xs sm:text-sm text-ink-body leading-relaxed">
                    {tool.description}
                  </p>
                  <p
                    className={`font-mono text-xs tabular-nums pt-0.5 ${
                      tool.highlightMeta
                        ? 'font-semibold text-primary dark:text-accent'
                        : 'text-ink-muted'
                    }`}
                  >
                    {tool.meta}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
});
