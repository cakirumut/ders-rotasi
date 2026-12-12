import React, { useMemo } from 'react';
import { ChevronRight, FileSpreadsheet, GraduationCap, Timer } from 'lucide-react';
import type { ExamTarget } from '../types/study';
import {
  getNearestUpcomingTarget,
  resolveExamTargetSession,
  resolveExamTargets,
} from '../utils/agsCountdown';
import { useTodayIso } from '../hooks/useTodayIso';

interface ToolsPomodoroSummary {
  phase: 'idle' | 'focus' | 'break';
  running: boolean;
  focusMinutes: number;
  shortBreakMinutes: number;
}

interface ToolsPracticeExamSummary {
  attemptsCount: number;
  lastSubject?: string;
  lastNetLabel?: string;
  activeDraftLabel?: string;
}

interface ToolsViewProps {
  examTargets?: ExamTarget[];
  pomodoroSummary?: ToolsPomodoroSummary;
  practiceExamSummary?: ToolsPracticeExamSummary;
  onOpenPomodoro: () => void;
  onOpenExamCounter: () => void;
  onOpenPracticeExam: () => void;
}

export const ToolsView = React.memo(function ToolsView({
  examTargets,
  pomodoroSummary,
  practiceExamSummary,
  onOpenPomodoro,
  onOpenExamCounter,
  onOpenPracticeExam,
}: ToolsViewProps) {
  const todayIso = useTodayIso();
  const resolvedTargets = useMemo(() => resolveExamTargets(examTargets), [examTargets]);

  const nearestMeta = useMemo(() => {
    const nearest = getNearestUpcomingTarget(resolvedTargets, Date.now());
    const session = resolveExamTargetSession(nearest.target).session;
    if (resolvedTargets.length === 1) {
      return nearest.daysLeft !== null
        ? `${nearest.target.title} · ${nearest.daysLeft} gün kaldı`
        : `${nearest.target.title} · ${session.dateLabel}`;
    }
    return nearest.daysLeft !== null
      ? `${resolvedTargets.length} hedef · En yakın: ${nearest.target.title} (${nearest.daysLeft} gün)`
      : `${resolvedTargets.length} hedef · ${nearest.target.title}`;
  }, [resolvedTargets, todayIso]);

  const pomodoroMeta =
    pomodoroSummary && pomodoroSummary.phase !== 'idle'
      ? pomodoroSummary.running
        ? pomodoroSummary.phase === 'focus'
          ? 'Odak oturumu sürüyor'
          : 'Mola sürüyor'
        : 'Oturum duraklatıldı'
      : `${pomodoroSummary?.focusMinutes ?? 25} dk odak · ${pomodoroSummary?.shortBreakMinutes ?? 5} dk mola`;

  const practiceExamMeta = practiceExamSummary?.activeDraftLabel
    ? practiceExamSummary.activeDraftLabel
    : practiceExamSummary && practiceExamSummary.attemptsCount > 0
      ? practiceExamSummary.lastSubject && practiceExamSummary.lastNetLabel
        ? `${practiceExamSummary.attemptsCount} deneme · ${practiceExamSummary.lastSubject}: ${practiceExamSummary.lastNetLabel} Net`
        : `${practiceExamSummary.attemptsCount} tamamlanan deneme`
      : 'Bağımsız optik form · Süreli net analizi';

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
      name: 'Sınav ve Hedef Sayaçları',
      description: 'MEB-AGS 2027 yetişme analizi ve özel sınav veya hedef geri sayımları.',
      meta: nearestMeta,
      highlightMeta: false,
      icon: GraduationCap,
      onOpen: onOpenExamCounter,
    },
    {
      id: 'practice-exam',
      name: 'Deneme Optiği',
      description: 'Cevap anahtarıyla bağımsız optik oluştur, süreli çöz ve detaylı net özeti al.',
      meta: practiceExamMeta,
      highlightMeta: Boolean(practiceExamSummary?.activeDraftLabel),
      icon: FileSpreadsheet,
      onOpen: onOpenPracticeExam,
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
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {tools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={tool.onOpen}
                data-testid={`tool-tile-${tool.id}`}
                className="group flex items-start gap-4 rounded-xl border border-line bg-surface p-5 text-left hover:bg-surface-hover/65 hover:border-line-strong transition-colors"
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
                    className={`font-mono text-xs tabular-nums pt-0.5 truncate ${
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
