import { memo } from 'react';
import { CheckCircle2, Info, Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import type { CoursePlaylist, VideoItem } from '../../types/study';
import {
  usePomodoroClock,
  type UsePomodoroTimerResult,
} from '../../hooks/usePomodoroTimer';
import { formatClock, type PomodoroMode } from '../../utils/pomodoro';
import type { SelectedVideoSummary, VideoCandidate } from './types';

const TIMER_RING_RADIUS = 88;
const TIMER_RING_CIRCUMFERENCE = 2 * Math.PI * TIMER_RING_RADIUS;

interface PomodoroTimerCardProps {
  timer: UsePomodoroTimerResult;
  modeTab: PomodoroMode;
  selectedCandidate: VideoCandidate | null;
  selectedVideoSummary: SelectedVideoSummary | null;
  activeTimerTargetInfo: { course: CoursePlaylist; video: VideoItem } | null;
  onPrimaryStart: () => void;
  onRequestReset: () => void;
}

export const PomodoroTimerCard = memo(function PomodoroTimerCard({
  timer,
  modeTab,
  selectedCandidate,
  selectedVideoSummary,
  activeTimerTargetInfo,
  onPrimaryStart,
  onRequestReset,
}: PomodoroTimerCardProps) {
  const { displayMs, progressRatio } = usePomodoroClock({
    phase: timer.phase,
    running: timer.running,
    endsAt: timer.endsAt,
    remainingMs: timer.remainingMs,
    focusMinutes: timer.settings.focusMinutes,
    totalPhaseMs: timer.totalPhaseMs,
  });

  const phaseLabel =
    timer.phase === 'idle'
      ? 'Hazır'
      : timer.phase === 'focus'
        ? 'Odak'
        : timer.breakKind === 'long'
          ? 'Uzun mola'
          : 'Kısa mola';

  const blockStatusLabel =
    timer.phase === 'idle'
      ? modeTab === 'video' && selectedVideoSummary && selectedVideoSummary.blocks.length > 0
        ? `Plan: ${selectedVideoSummary.blocks.length} blok (${selectedVideoSummary.blocks.join(' + ')} dk)`
        : `Serbest odak · ${timer.settings.focusMinutes} dk`
      : timer.mode === 'video'
        ? `Blok ${timer.blockIndex + 1}/${timer.blockMinutes.length} · ${timer.blockMinutes[timer.blockIndex] ?? timer.settings.focusMinutes} dk`
        : `Serbest odak · ${timer.blockMinutes[0] ?? timer.settings.focusMinutes} dk`;

  const dashOffset =
    TIMER_RING_CIRCUMFERENCE * (1 - Math.max(0, Math.min(1, progressRatio)));

  const ringStrokeClass =
    timer.phase === 'break'
      ? 'stroke-success'
      : timer.phaseEnded && timer.endedReason === 'stale'
        ? 'stroke-warning'
        : 'stroke-primary';

  return (
    <section
      aria-label="Sayaç görünümü"
      className="lg:col-span-6 rounded-2xl border border-line bg-surface p-5 sm:p-6 space-y-6"
    >
      {/* Active Phase Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
            timer.phase === 'break'
              ? 'bg-success-soft text-success-ink border-success-line'
              : timer.phase === 'focus'
                ? 'bg-surface-tint text-primary dark:text-accent border-line-strong'
                : 'bg-surface-hover text-ink-body border-line'
          }`}
        >
          {phaseLabel}
        </span>

        <span className="font-mono text-xs font-medium text-ink-muted tabular-nums">
          {blockStatusLabel}
        </span>
      </div>

      {/* Active Target Info if running in Video Mode */}
      {timer.phase !== 'idle' && timer.mode === 'video' && activeTimerTargetInfo && (
        <div className="rounded-xl border border-line bg-surface-hover/60 px-3.5 py-2.5 space-y-0.5">
          <p className="text-xs font-medium text-ink-muted truncate">
            {activeTimerTargetInfo.course.title}
          </p>
          <p className="text-sm font-semibold text-ink truncate">
            {activeTimerTargetInfo.video.title}
          </p>
        </div>
      )}

      {/* Circular Clock Display */}
      <div className="flex flex-col items-center justify-center py-2">
        <div className="relative h-56 w-56 sm:h-60 sm:w-60">
          <svg
            viewBox="0 0 200 200"
            className="h-full w-full -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="100"
              cy="100"
              r={TIMER_RING_RADIUS}
              fill="none"
              strokeWidth="10"
              className="stroke-line"
            />
            <circle
              cx="100"
              cy="100"
              r={TIMER_RING_RADIUS}
              fill="none"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={TIMER_RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              className={`${ringStrokeClass} transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none`}
            />
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
            <span
              data-testid="pomodoro-clock-display"
              className="font-mono text-5xl sm:text-6xl font-bold tracking-tight text-ink tabular-nums leading-none"
            >
              {formatClock(displayMs)}
            </span>
            <span className="mt-2 text-xs font-medium text-ink-muted">
              {timer.phaseEnded
                ? timer.endedReason === 'stale'
                  ? 'Süre dolmuştu'
                  : timer.phase === 'focus'
                    ? 'Odak bitti'
                    : 'Mola bitti'
                : timer.running
                  ? 'Çalışıyor'
                  : timer.phase === 'idle'
                    ? 'Başlamaya hazır'
                    : timer.pauseReason === 'video'
                      ? 'Video durduğu için duraklatıldı'
                      : 'Duraklatıldı'}
            </span>
          </div>
        </div>
      </div>

      {/* Phase Ended Banner */}
      {timer.phaseEnded && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-center space-y-1 ${
            timer.endedReason === 'stale'
              ? 'border-warning-line bg-warning-soft text-warning-ink'
              : 'border-success-line bg-success-soft text-success-ink'
          }`}
        >
          <p className="text-sm font-bold flex items-center justify-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {timer.endedReason === 'stale'
                ? 'Süre dolmuştu'
                : timer.phase === 'focus'
                  ? 'Odak bitti'
                  : 'Mola bitti'}
            </span>
          </p>
          <p className="text-xs">
            {timer.endedReason === 'stale'
              ? 'Süre 2 dakikadan önce dolduğu için dakika kaydedilmedi. Hazır olduğunda Sonraki ile devam et.'
              : timer.phase === 'focus'
                ? `${timer.breakKind === 'long' ? 'Uzun' : 'Kısa'} molaya geçmek için Sonraki düğmesine dokun.`
                : 'Bir sonraki odak bloğu için Sonraki düğmesine dokun.'}
          </p>
        </div>
      )}

      {/* Primary Timer Controls */}
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        {timer.phase === 'idle' ? (
          <button
            type="button"
            disabled={modeTab === 'video' && !selectedCandidate}
            onClick={onPrimaryStart}
            className="h-11 flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors motion-reduce:transition-none"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>
              {modeTab === 'video' && !selectedCandidate ? 'Önce Ders ve Video Seç' : 'Başlat'}
            </span>
          </button>
        ) : timer.phaseEnded ? (
          <>
            <button
              type="button"
              onClick={timer.startNextPhase}
              className="h-11 flex-1 min-w-[150px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors motion-reduce:transition-none"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>Sonraki</span>
            </button>
            <button
              type="button"
              onClick={onRequestReset}
              className="min-h-[40px] min-w-[110px] inline-flex items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-ink-body hover:bg-surface-hover hover:text-ink transition-colors motion-reduce:transition-none"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Sıfırla</span>
            </button>
          </>
        ) : (
          <>
            {timer.running ? (
              <button
                type="button"
                onClick={timer.pause}
                className="h-11 flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors motion-reduce:transition-none"
              >
                <Pause className="h-4 w-4" aria-hidden="true" />
                <span>Duraklat</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={timer.resume}
                className="h-11 flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover transition-colors motion-reduce:transition-none"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Devam</span>
              </button>
            )}

            <button
              type="button"
              onClick={timer.skip}
              className="min-h-[40px] min-w-[100px] inline-flex items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-hover transition-colors motion-reduce:transition-none"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
              <span>Atla</span>
            </button>

            <button
              type="button"
              onClick={onRequestReset}
              className="min-h-[40px] min-w-[100px] inline-flex items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-sm font-semibold text-ink-body hover:bg-surface-hover hover:text-ink transition-colors motion-reduce:transition-none"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Sıfırla</span>
            </button>
          </>
        )}
      </div>

      {/* Mode-specific minute-logging note */}
      {modeTab === 'video' ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-tint/60 px-3.5 py-3 text-xs text-ink-body">
          <Info className="h-4 w-4 shrink-0 text-primary mt-0.5" aria-hidden="true" />
          <span>Video modunda süre, Çalışma Ortamı tarafından kaydedilir.</span>
        </div>
      ) : (
        <div className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-tint/60 px-3.5 py-3 text-xs text-ink-body">
          <Info className="h-4 w-4 shrink-0 text-primary mt-0.5" aria-hidden="true" />
          <span>
            Serbest odak modunda tamamlanan bloklar günlük çalışma sürene otomatik eklenir.
          </span>
        </div>
      )}
    </section>
  );
});
