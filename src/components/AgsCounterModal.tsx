import React, { memo, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Clock, GraduationCap, Timer, X } from 'lucide-react';
import {
  AGS_2027_MILESTONES,
  AGS_EXAM_ORDER,
  AGS_EXAM_SESSIONS,
  computeCountdownParts,
  formatRemainingSummaryTurkish,
  getMilestoneStatus,
  padCountdownValue,
  type AgsExamId,
} from '../utils/agsCountdown';

interface AgsCounterModalProps {
  open: boolean;
  onClose: () => void;
}

interface CountdownDialProps {
  value: string;
  label: string;
  ratio: number;
  strokeClass: string;
}

const DIAL_RADIUS = 44;
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS;

const CountdownDial = memo(function CountdownDial({
  value,
  label,
  ratio,
  strokeClass,
}: CountdownDialProps) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const dashOffset = DIAL_CIRCUMFERENCE * (1 - clamped);

  return (
    <div className="flex flex-col items-center justify-center py-0.5">
      <div className="relative h-24 w-24 sm:h-28 sm:w-28">
        <svg
          viewBox="0 0 104 104"
          className="h-full w-full -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="52"
            cy="52"
            r={DIAL_RADIUS}
            fill="none"
            strokeWidth="6.5"
            className="stroke-[#E2E6B8] dark:stroke-[#243766]"
          />
          <circle
            cx="52"
            cy="52"
            r={DIAL_RADIUS}
            fill="none"
            strokeWidth="6.5"
            strokeLinecap="round"
            strokeDasharray={DIAL_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
            className={`${strokeClass} transition-[stroke-dashoffset] duration-300 ease-out`}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-2xl sm:text-3xl font-bold tracking-tight text-[#162342] dark:text-[#FBFDD8] tabular-nums leading-none">
            {value}
          </span>
          <span className="mt-1.5 text-xs font-medium text-[#5A6B91] dark:text-[#96A9CA]">
            {label}
          </span>
        </div>
      </div>
    </div>
  );
});

export const AgsCounterModal = memo(function AgsCounterModal({
  open,
  onClose,
}: AgsCounterModalProps) {
  const [selectedExam, setSelectedExam] = useState<AgsExamId>('ags');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const activeSession = AGS_EXAM_SESSIONS[selectedExam];
  const companionExamId: AgsExamId = selectedExam === 'ags' ? 'oabt' : 'ags';
  const companionSession = AGS_EXAM_SESSIONS[companionExamId];

  const activeParts = useMemo(
    () => computeCountdownParts(activeSession.targetIso, nowMs, activeSession.cycleStartIso),
    [activeSession.targetIso, activeSession.cycleStartIso, nowMs]
  );

  const companionParts = useMemo(
    () => computeCountdownParts(companionSession.targetIso, nowMs, companionSession.cycleStartIso),
    [companionSession.targetIso, companionSession.cycleStartIso, nowMs]
  );

  if (!open) return null;

  const summaryText = formatRemainingSummaryTurkish(activeSession, activeParts);
  const daysRatio = activeParts.isPassed
    ? 0
    : Math.max(0.03, Math.min(1, activeParts.days / 290));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1529]/60 backdrop-blur-[2px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ags-counter-title"
      data-testid="ags-counter-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl border border-[#DCE0AC] dark:border-[#243766] bg-white dark:bg-[#131E3A] shadow-2xl overflow-hidden">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E2E6B8] dark:border-[#243766] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EFF2C8] dark:bg-[#1A284C] text-[#324E90] dark:text-[#CFD661]">
              <Timer className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="ags-counter-title"
                className="font-display text-base sm:text-lg font-bold text-[#162342] dark:text-[#FBFDD8] truncate"
              >
                AGS & ÖABT Sınav Sayacı
              </h2>
              <p className="text-xs text-[#5A6B91] dark:text-[#96A9CA] truncate">
                ÖSYM 2027 Resmî Sınav Takvimi · Canlı Geri Sayım
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="AGS ve ÖABT sayacını kapat"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#5A6B91] dark:text-[#96A9CA] hover:bg-[#F4F6D2] hover:text-[#162342] dark:hover:bg-[#1A284C] dark:hover:text-[#FBFDD8] transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 space-y-5">
          {/* Exam Switcher + Companion Quick Status */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Sınav oturumu seçimi"
              className="inline-flex items-center gap-1 rounded-xl bg-[#F4F6D2] dark:bg-[#0D1529] p-1 border border-[#E2E6B8] dark:border-[#243766] self-start"
            >
              {AGS_EXAM_ORDER.map((examId) => {
                const session = AGS_EXAM_SESSIONS[examId];
                const isSelected = selectedExam === examId;
                return (
                  <button
                    key={examId}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedExam(examId)}
                    className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-[#324E90] text-[#FBFDD8] dark:bg-[#53A2C7] dark:text-[#0D1529] shadow-xs'
                        : 'text-[#3B4C75] hover:text-[#162342] dark:text-[#CBD5EB] dark:hover:text-[#FBFDD8]'
                    }`}
                  >
                    {session.shortTitle} · {session.dateLabel}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setSelectedExam(companionExamId)}
              className="text-left sm:text-right text-xs text-[#5A6B91] dark:text-[#96A9CA] hover:text-[#324E90] dark:hover:text-[#53A2C7] transition-colors whitespace-nowrap"
            >
              <span>{companionSession.shortTitle}: </span>
              <span className="font-mono font-semibold tabular-nums text-[#162342] dark:text-[#FBFDD8]">
                {companionParts.isPassed ? 'Tamamlandı' : `${companionParts.days} gün`}
              </span>
              <span className="ml-1 text-[11px] opacity-80">({companionSession.dateLabel})</span>
            </button>
          </div>

          {/* Primary Hero Countdown Area */}
          <section
            aria-label={`${activeSession.title} geri sayım sayacı`}
            className="space-y-4"
          >
            <div className="text-center space-y-1">
              <h3 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#162342] dark:text-[#FBFDD8] [text-wrap:balance]">
                {activeSession.title}
              </h3>
              <p className="text-sm text-[#3B4C75] dark:text-[#CBD5EB]">
                {activeSession.subtitle}
              </p>
              <div className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-0.5 text-xs sm:text-sm font-medium text-[#324E90] dark:text-[#CFD661]">
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{activeSession.dateLabel}</span>
                </span>
                <span aria-hidden="true" className="text-[#C9D092] dark:text-[#324E90]">
                  ·
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="tabular-nums">{activeSession.dayTimeLabel}</span>
                </span>
              </div>
            </div>

            {/* 4 Circular SVG Countdown Dials */}
            <div
              role="timer"
              aria-live="off"
              className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4 py-1"
            >
              <CountdownDial
                value={String(activeParts.days)}
                label="Gün"
                ratio={daysRatio}
                strokeClass="stroke-[#324E90] dark:stroke-[#53A2C7]"
              />
              <CountdownDial
                value={padCountdownValue(activeParts.hours)}
                label="Saat"
                ratio={activeParts.isPassed ? 0 : activeParts.hours / 24}
                strokeClass="stroke-[#53A2C7] dark:stroke-[#CFD661]"
              />
              <CountdownDial
                value={padCountdownValue(activeParts.minutes)}
                label="Dakika"
                ratio={activeParts.isPassed ? 0 : activeParts.minutes / 60}
                strokeClass="stroke-[#8E991F] dark:stroke-[#83B9D4]"
              />
              <CountdownDial
                value={padCountdownValue(activeParts.seconds)}
                label="Saniye"
                ratio={activeParts.isPassed ? 0 : activeParts.seconds / 60}
                strokeClass="stroke-[#162342] dark:stroke-[#FBFDD8]"
              />
            </div>

            {/* Summary & Cycle Timeline Progress */}
            <div className="space-y-2 pt-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="font-medium text-[#162342] dark:text-[#FBFDD8] tabular-nums">
                  {summaryText}
                </p>
                <span className="font-mono tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
                  Dönem ilerlemesi %{activeParts.progressPercent}
                </span>
              </div>
              <div
                className="h-2 w-full rounded-full bg-[#EFF2C8] dark:bg-[#0D1529] overflow-hidden"
                role="progressbar"
                aria-valuenow={activeParts.progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Sınav hazırlık dönemi ilerlemesi"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#324E90] via-[#53A2C7] to-[#CFD661] transition-[width] duration-300"
                  style={{ width: `${activeParts.progressPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#5A6B91] dark:text-[#96A9CA] tabular-nums">
                <span>26 Temmuz 2026 (Önceki AGS)</span>
                <span>{activeSession.dateLabel}</span>
              </div>
            </div>
          </section>

          {/* Hairline-Separated Reference Details (Zero nested cards) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pt-4 border-t border-[#E2E6B8] dark:border-[#243766]">
            {/* Left: Official 2027 ÖSYM Milestones */}
            <section className="md:col-span-7 space-y-2.5">
              <h4 className="font-display text-sm font-bold text-[#162342] dark:text-[#FBFDD8]">
                MEB-AGS & ÖABT 2027 Resmî Takvim
              </h4>
              <ul className="divide-y divide-[#E2E6B8] dark:divide-[#243766] border-y border-[#E2E6B8] dark:border-[#243766]">
                {AGS_2027_MILESTONES.map((milestone) => {
                  const status = getMilestoneStatus(milestone, nowMs);
                  const isFocusedSession =
                    (selectedExam === 'ags' && milestone.id === 'ags-exam') ||
                    (selectedExam === 'oabt' && milestone.id === 'oabt-exam');

                  return (
                    <li
                      key={milestone.id}
                      className={`py-2 flex items-baseline justify-between gap-3 ${
                        isFocusedSession
                          ? 'text-[#324E90] dark:text-[#CFD661] font-semibold'
                          : 'text-[#162342] dark:text-[#FBFDD8]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{milestone.label}</p>
                        <p className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA] truncate">
                          {milestone.detail}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-xs tabular-nums">{milestone.dateText}</p>
                        <p className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA]">
                          {status === 'completed'
                            ? 'Tamamlandı'
                            : status === 'active'
                              ? 'Devam Ediyor'
                              : 'Yaklaşıyor'}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Right: Session Info */}
            <section className="md:col-span-5 space-y-3">
              <div className="flex items-center gap-2">
                <GraduationCap
                  className="h-4 w-4 text-[#324E90] dark:text-[#53A2C7] shrink-0"
                  aria-hidden="true"
                />
                <h4 className="font-display text-sm font-bold text-[#162342] dark:text-[#FBFDD8]">
                  Oturum Bilgileri
                </h4>
              </div>

              <div className="space-y-3 text-xs leading-relaxed text-[#3B4C75] dark:text-[#CBD5EB]">
                <div>
                  <p className="font-semibold text-[#162342] dark:text-[#FBFDD8]">
                    {activeSession.shortTitle} · {activeSession.examDurationNote}
                  </p>
                  <p className="mt-1">{activeSession.scopeSummary}</p>
                </div>

                <div className="pt-2 border-t border-[#E2E6B8] dark:border-[#243766] space-y-1">
                  <p className="font-semibold text-[#162342] dark:text-[#FBFDD8]">
                    İki Oturum Arası
                  </p>
                  <p>
                    MEB-AGS 8 Mayıs Cumartesi, ÖABT ise 9 Mayıs Pazar günü saat 10:15&apos;te uygulanır.
                  </p>
                </div>

                <p className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA]">
                  Kaynak: ÖSYM 2027 Sınav Takvimi
                </p>
              </div>
            </section>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[#E2E6B8] dark:border-[#243766] bg-[#F9FAD8] dark:bg-[#0F1830] shrink-0">
          <p className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA] truncate">
            Saat dilimi: Türkiye (UTC+03:00)
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] px-4 py-1.5 text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors whitespace-nowrap"
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
});
