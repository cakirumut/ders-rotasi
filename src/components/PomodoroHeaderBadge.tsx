import { memo } from 'react';
import { Timer } from 'lucide-react';
import {
  formatClock,
  type PomodoroEndedReason,
  type PomodoroPauseReason,
  type PomodoroPhase,
} from '../utils/pomodoro';
import { usePomodoroClock } from '../hooks/usePomodoroTimer';

interface PomodoroHeaderBadgeProps {
  phase: PomodoroPhase;
  running: boolean;
  endsAt: number | null;
  remainingMs: number | null;
  focusMinutes: number;
  totalPhaseMs: number;
  phaseEnded: boolean;
  endedReason: PomodoroEndedReason;
  pauseReason: PomodoroPauseReason;
  onOpen: () => void;
}

/**
 * Isolated header pill for the active Pomodoro session.
 * Subscribes to per-second countdown ticks locally so App.tsx does not re-render every second.
 */
export const PomodoroHeaderBadge = memo(function PomodoroHeaderBadge({
  phase,
  running,
  endsAt,
  remainingMs,
  focusMinutes,
  totalPhaseMs,
  phaseEnded,
  endedReason,
  pauseReason,
  onOpen,
}: PomodoroHeaderBadgeProps) {
  const { displayMs } = usePomodoroClock({
    phase,
    running,
    endsAt,
    remainingMs,
    focusMinutes,
    totalPhaseMs,
  });

  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="pomodoro-header-badge"
      aria-label="Odak sayacını aç"
      className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
        phaseEnded
          ? 'border-warning-line bg-warning-soft text-warning-ink hover:bg-warning-soft/80'
          : phase === 'break'
            ? 'border-success-line bg-success-soft text-success-ink hover:bg-success-soft/80'
            : 'border-line-strong bg-surface-tint text-ink hover:bg-surface-hover'
      }`}
    >
      <Timer className="h-4 w-4 shrink-0 text-primary dark:text-accent" aria-hidden="true" />
      <span className="font-mono tabular-nums">
        {phaseEnded
          ? endedReason === 'stale'
            ? 'Süre dolmuştu'
            : phase === 'focus'
              ? 'Odak bitti'
              : 'Mola bitti'
          : `${formatClock(displayMs)} · ${
              running
                ? phase === 'focus'
                  ? 'Odak'
                  : 'Mola'
                : pauseReason === 'video'
                  ? 'Video durdu'
                  : 'Duraklatıldı'
            }`}
      </span>
    </button>
  );
});
