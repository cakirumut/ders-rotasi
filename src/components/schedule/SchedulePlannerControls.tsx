import React from 'react';
import { Calendar, Check, Clock } from 'lucide-react';
import type { StudyGoalMode, StudyPlanSettings } from '../../types/study';
import { formatDurationTurkish } from '../../utils/playlistParser';
import {
  DAILY_MINUTES_STEP,
  MAX_DAILY_MINUTES,
  MIN_DAILY_MINUTES,
  TURKISH_DAY_SHORT,
  addDaysIso,
  formatTurkishDate,
} from '../../utils/scheduler';
import {
  SCHEDULE_DAILY_MINUTE_PRESETS,
  SCHEDULE_SPEED_OPTIONS,
  SCHEDULE_WEEKDAY_ALL,
  SCHEDULE_WEEKDAY_ORDER,
  SCHEDULE_WEEKDAY_WORKDAYS,
  areStudyDaysEqual,
  type ScheduleSummaryStats,
} from '../../utils/schedulePlanHelpers';

interface SchedulePlannerControlsProps {
  todayIso: string;
  draftPlan: StudyPlanSettings;
  draftGoalMode: StudyGoalMode;
  hasDirtyDraft: boolean;
  justApplied: boolean;
  remainingVideoCount: number;
  draftTargetDays: number;
  minTargetEndDate: string;
  draftTargetEndDate: string;
  clampedDraftDaily: number;
  previewSummary: ScheduleSummaryStats;
  previewPaceLabel: string;
  onPatchDraft: (patch: Partial<StudyPlanSettings>) => void;
  onSelectGoalMode: (mode: StudyGoalMode) => void;
  onToggleStudyDay: (dayIndex: number) => void;
  onApplyDraft: () => void;
  onDiscardDraft: () => void;
}

export const SchedulePlannerControls = React.memo(function SchedulePlannerControls({
  todayIso,
  draftPlan,
  draftGoalMode,
  hasDirtyDraft,
  justApplied,
  remainingVideoCount,
  draftTargetDays,
  minTargetEndDate,
  draftTargetEndDate,
  clampedDraftDaily,
  previewSummary,
  previewPaceLabel,
  onPatchDraft,
  onSelectGoalMode,
  onToggleStudyDay,
  onApplyDraft,
  onDiscardDraft,
}: SchedulePlannerControlsProps) {
  const isWorkdaysActive = areStudyDaysEqual(draftPlan.studyDays, SCHEDULE_WEEKDAY_WORKDAYS);
  const isAllDaysActive = areStudyDaysEqual(draftPlan.studyDays, SCHEDULE_WEEKDAY_ALL);

  return (
    <section
      aria-label="Program ayarları"
      className={`rounded-xl border bg-surface p-5 space-y-5 transition-colors ${
        hasDirtyDraft ? 'border-primary/60' : 'border-line'
      }`}
    >
      {/* Row 1: Goal Mode + Playback Speed & Start Date */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Smart Finish Goal / Daily Budget */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink dark:text-ink-body">
              Bitirme Hedefi
            </span>
            <div
              role="group"
              aria-label="Bitirme hedefi türü"
              className="grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-lg bg-surface-tint p-1 w-full sm:w-auto"
            >
              {(
                [
                  { id: 'days', label: 'Gün Sayısı' },
                  { id: 'date', label: 'Hedef Tarih' },
                  { id: 'minutes', label: 'Günlük Süre' },
                  { id: 'free', label: 'Serbest' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectGoalMode(tab.id)}
                  aria-pressed={draftGoalMode === tab.id}
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    draftGoalMode === tab.id
                      ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                      : 'text-ink-body dark:text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {draftGoalMode === 'days' && (
            <div className="space-y-2.5 pt-0.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="target-days-slider" className="text-xs text-ink-body">
                  Kalanı şu günde bitir
                </label>
                <span
                  data-testid="target-days-value"
                  className="font-mono text-xs font-semibold tabular-nums text-primary dark:text-accent"
                >
                  {draftTargetDays} gün
                </span>
              </div>
              <input
                id="target-days-slider"
                type="range"
                min={1}
                max={Math.max(30, draftTargetDays, Math.min(90, remainingVideoCount || 60))}
                step={1}
                value={draftTargetDays}
                onChange={(e) =>
                  onPatchDraft({
                    goalMode: 'days',
                    targetDays: Number(e.target.value),
                  })
                }
                className="w-full accent-primary cursor-pointer"
              />
              <div className="grid grid-cols-4 gap-1.5 max-w-xs">
                {[7, 14, 21, 30].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onPatchDraft({ goalMode: 'days', targetDays: preset })}
                    className={`min-h-[32px] rounded-md px-2 py-1 font-mono text-xs font-medium transition-colors ${
                      draftTargetDays === preset
                        ? 'bg-primary text-on-primary font-semibold'
                        : 'border border-line-strong bg-surface-hover/55 dark:bg-surface-hover text-ink-body hover:bg-surface-tint dark:hover:bg-line'
                    }`}
                  >
                    {preset}g
                  </button>
                ))}
              </div>
            </div>
          )}

          {draftGoalMode === 'date' && (
            <div className="space-y-2.5 pt-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="target-end-date-input" className="text-xs text-ink-body">
                  Bitirme tarihi
                </label>
                <input
                  id="target-end-date-input"
                  type="date"
                  min={minTargetEndDate}
                  value={draftTargetEndDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      onPatchDraft({
                        goalMode: 'date',
                        targetEndDate: e.target.value,
                      });
                    }
                  }}
                  className="min-h-[36px] rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-2.5 py-1.5 text-xs font-mono tabular-nums text-ink focus:border-primary focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-3 gap-1.5 max-w-xs">
                {[
                  { label: '+1 hafta', days: 7 },
                  { label: '+2 hafta', days: 14 },
                  { label: '+1 ay', days: 30 },
                ].map((opt) => {
                  const nextDate = addDaysIso(minTargetEndDate, opt.days);
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() =>
                        onPatchDraft({
                          goalMode: 'date',
                          targetEndDate: nextDate,
                        })
                      }
                      className={`min-h-[32px] rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        draftTargetEndDate === nextDate
                          ? 'bg-primary text-on-primary font-semibold'
                          : 'border border-line-strong bg-surface-hover/55 dark:bg-surface-hover text-ink-body hover:bg-surface-tint dark:hover:bg-line'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {draftGoalMode === 'minutes' && (
            <div className="space-y-2.5 pt-0.5">
              <div className="flex items-center justify-between">
                <label htmlFor="daily-minutes-slider" className="text-xs text-ink-body">
                  Günlük Çalışma Süresi
                </label>
                <span
                  data-testid="daily-minutes-value"
                  className="font-mono text-xs font-semibold tabular-nums text-primary dark:text-accent"
                >
                  {clampedDraftDaily} dk/gün
                </span>
              </div>
              <input
                id="daily-minutes-slider"
                type="range"
                min={MIN_DAILY_MINUTES}
                max={MAX_DAILY_MINUTES}
                step={DAILY_MINUTES_STEP}
                value={clampedDraftDaily}
                onChange={(e) =>
                  onPatchDraft({
                    goalMode: 'minutes',
                    dailyMinutes: Number(e.target.value),
                  })
                }
                className="w-full accent-primary cursor-pointer"
              />
              <div className="grid grid-cols-5 gap-1.5">
                {SCHEDULE_DAILY_MINUTE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      onPatchDraft({
                        goalMode: 'minutes',
                        dailyMinutes: preset,
                      })
                    }
                    aria-pressed={clampedDraftDaily === preset}
                    className={`min-h-[32px] rounded-md px-1.5 py-1 font-mono text-xs font-medium tabular-nums transition-colors whitespace-nowrap ${
                      clampedDraftDaily === preset
                        ? 'bg-primary text-on-primary font-semibold'
                        : 'border border-line-strong bg-surface-hover/55 dark:bg-surface-hover text-ink-body hover:bg-surface-tint dark:hover:bg-line'
                    }`}
                  >
                    {preset} dk
                  </button>
                ))}
              </div>
            </div>
          )}

          {draftGoalMode === 'free' && (
            <p className="rounded-lg border border-line bg-surface-hover/55 px-3.5 py-2.5 text-xs text-ink-body leading-relaxed">
              Serbest Çalışma modunda günlük takvim ve bitiş tarihi uygulanmaz. Geçiş yapmak için{' '}
              <strong className="font-semibold text-ink">Programı Uygula</strong> düğmesine bas.
            </p>
          )}
        </div>

        {/* Playback Speed (1 clean 5-col row) & Start Date */}
        <div className="lg:col-span-5 space-y-4">
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-ink dark:text-ink-body">
              İzleme Hızı
            </span>
            <div
              role="group"
              aria-label="İzleme hızı"
              className="grid grid-cols-5 gap-1 rounded-lg bg-surface-tint p-1"
            >
              {SCHEDULE_SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onPatchDraft({ playbackSpeed: spd })}
                  aria-pressed={draftPlan.playbackSpeed === spd}
                  className={`min-h-[32px] rounded-md px-1 py-1 font-mono text-xs font-medium tabular-nums transition-colors whitespace-nowrap ${
                    draftPlan.playbackSpeed === spd
                      ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                      : 'text-ink-body dark:text-ink-muted hover:text-ink'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="plan-start-date"
                className="text-xs font-semibold text-ink dark:text-ink-body"
              >
                Başlangıç Tarihi
              </label>
              {draftPlan.startDate !== todayIso && (
                <button
                  type="button"
                  onClick={() => onPatchDraft({ startDate: todayIso })}
                  className="text-xs font-medium text-primary dark:text-accent hover:underline"
                >
                  Bugüne çek
                </button>
              )}
            </div>
            <input
              id="plan-start-date"
              type="date"
              value={draftPlan.startDate}
              onChange={(e) => {
                if (e.target.value) onPatchDraft({ startDate: e.target.value });
              }}
              className="min-h-[36px] w-full rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-3 py-1.5 text-xs font-mono tabular-nums text-ink focus:border-primary focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Row 2: Study Days (single symmetrical 7-col row) */}
      <div className="space-y-2 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-ink dark:text-ink-body">
            Çalışma Günleri
          </span>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onPatchDraft({ studyDays: SCHEDULE_WEEKDAY_WORKDAYS })}
              aria-pressed={isWorkdaysActive}
              className={`min-h-[26px] rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                isWorkdaysActive
                  ? 'bg-primary-soft text-primary dark:text-accent font-semibold'
                  : 'text-ink-muted hover:text-ink hover:bg-surface-tint'
              }`}
            >
              Hafta içi
            </button>
            <button
              type="button"
              onClick={() => onPatchDraft({ studyDays: SCHEDULE_WEEKDAY_ALL })}
              aria-pressed={isAllDaysActive}
              className={`min-h-[26px] rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                isAllDaysActive
                  ? 'bg-primary-soft text-primary dark:text-accent font-semibold'
                  : 'text-ink-muted hover:text-ink hover:bg-surface-tint'
              }`}
            >
              Her gün
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {SCHEDULE_WEEKDAY_ORDER.map((dayIdx) => {
            const active = draftPlan.studyDays.includes(dayIdx);
            return (
              <button
                key={dayIdx}
                type="button"
                onClick={() => onToggleStudyDay(dayIdx)}
                aria-pressed={active}
                className={`min-h-[36px] rounded-lg py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-primary text-on-primary font-semibold'
                    : 'bg-surface-tint text-ink-body dark:text-ink-muted hover:bg-line'
                }`}
              >
                {TURKISH_DAY_SHORT[dayIdx]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Footer: Live Preview Summary & Explicit Apply Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-4 border-t border-line">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
            <div className="text-xs text-ink-body">
              <span>Tahmini Bitiş Tarihi: </span>
              <span
                data-testid="schedule-finish-date"
                className="font-mono font-semibold tabular-nums text-ink"
              >
                {draftGoalMode === 'free'
                  ? 'Serbest çalışma'
                  : previewSummary.finishDate
                    ? formatTurkishDate(previewSummary.finishDate)
                    : 'Tamamlandı'}
              </span>
              {draftGoalMode !== 'free' && previewSummary.remainingStudyDays > 0 && (
                <span className="text-ink-muted">
                  {' '}
                  · {previewSummary.remainingStudyDays} çalışma günü
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
            <div className="text-xs text-ink-body">
              <span>Günlük Tempo: </span>
              <span
                data-testid="schedule-study-duration"
                className="font-mono font-semibold tabular-nums text-ink"
              >
                {previewPaceLabel}
              </span>
              <span className="text-ink-muted font-mono tabular-nums">
                {' '}
                ·{' '}
                {previewSummary.remainingEffectiveSeconds > 0
                  ? `Kalan ${formatDurationTurkish(previewSummary.remainingEffectiveSeconds)}`
                  : `Toplam ${formatDurationTurkish(previewSummary.totalEffectiveSeconds)}`}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          {hasDirtyDraft ? (
            <span
              role="status"
              aria-live="polite"
              data-testid="schedule-draft-status"
              className="text-xs font-medium text-primary dark:text-accent mr-1"
            >
              Önizleme · Uygulanmadı
            </span>
          ) : justApplied ? (
            <span
              role="status"
              aria-live="polite"
              data-testid="schedule-draft-status"
              className="inline-flex items-center gap-1.5 rounded-lg border border-success/35 bg-success/10 px-2.5 py-1 text-xs font-semibold text-success-ink"
            >
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Programınız uygulandı</span>
            </span>
          ) : null}

          {hasDirtyDraft && (
            <button
              type="button"
              onClick={onDiscardDraft}
              data-testid="discard-schedule-btn"
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-xs font-medium text-ink-body hover:bg-surface-hover transition-colors whitespace-nowrap"
            >
              Vazgeç
            </button>
          )}

          <button
            type="button"
            onClick={onApplyDraft}
            data-testid="apply-schedule-btn"
            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              hasDirtyDraft
                ? 'bg-primary hover:bg-primary-hover text-on-primary shadow-xs'
                : justApplied
                  ? 'bg-success text-white shadow-xs'
                  : 'border border-primary/40 bg-primary-soft/60 hover:bg-primary-soft text-primary dark:text-accent'
            }`}
          >
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {!hasDirtyDraft && justApplied ? 'Program Uygulandı' : 'Programı Uygula'}
            </span>
          </button>
        </div>
      </div>
    </section>
  );
});
