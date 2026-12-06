import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  GraduationCap,
  ListVideo,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import type { CoursePlaylist, ScheduledDay, StudyGoalMode, StudyPlanSettings } from '../types/study';
import { formatDurationClock, formatDurationTurkish } from '../utils/playlistParser';
import { evaluateCourseExamPace } from '../utils/examPace';
import {
  DAILY_MINUTES_STEP,
  DEFAULT_TARGET_DAYS,
  MAX_DAILY_MINUTES,
  MIN_DAILY_MINUTES,
  TURKISH_DAY_SHORT,
  addDaysIso,
  computeSchedulePaceSummary,
  computeSuggestedTargetDays,
  formatTurkishDate,
  generateStudySchedule,
  getEffectiveVideoSeconds,
  getTodayIso,
} from '../utils/scheduler';

interface ScheduleViewProps {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  onUpdatePlan: (patch: Partial<StudyPlanSettings>) => void;
  onMoveVideoToDate: (videoId: string, newDateIso: string) => void;
  onClearManualOverrides: () => void;
  onToggleComplete: (videoId: string) => void;
  onOpenInStudio: (videoId: string) => void;
  onOpenVideos: () => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2];
// Display week starting Monday (1..6, 0)
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export const ScheduleView = React.memo(function ScheduleView({
  course,
  schedule,
  onUpdatePlan,
  onMoveVideoToDate,
  onClearManualOverrides,
  onToggleComplete,
  onOpenInStudio,
  onOpenVideos,
}: ScheduleViewProps) {
  const [layoutMode, setLayoutMode] = useState<'list' | 'grid'>('list');

  const summary = useMemo(() => {
    const incompleteDays = schedule.filter((d) => !d.isCompletedDay);
    const finishDate =
      incompleteDays.length > 0
        ? incompleteDays[incompleteDays.length - 1].date
        : schedule.length > 0
          ? schedule[schedule.length - 1].date
          : null;

    let remainingEffectiveSeconds = 0;
    let totalEffectiveSeconds = 0;
    let remainingVideoCount = 0;
    for (const v of course.videos) {
      const eff = getEffectiveVideoSeconds(v.durationSeconds, course.plan);
      totalEffectiveSeconds += eff;
      if (!v.completed) {
        remainingVideoCount += 1;
        remainingEffectiveSeconds += eff;
      }
    }

    return {
      finishDate,
      remainingStudyDays: incompleteDays.length,
      totalStudyDays: schedule.length,
      remainingEffectiveSeconds,
      totalEffectiveSeconds,
      remainingVideoCount,
    };
  }, [course.videos, course.plan, schedule]);

  const paceSummary = useMemo(
    () => computeSchedulePaceSummary(course, schedule),
    [course, schedule]
  );

  const hasOverrides = Object.keys(course.manualDayOverrides || {}).length > 0;
  const currentGoalMode: StudyGoalMode = course.plan.goalMode ?? 'minutes';
  const remainingVideoCount = summary.remainingVideoCount;
  const currentTargetDays = Math.max(
    1,
    Math.min(
      365,
      course.plan.targetDays ?? computeSuggestedTargetDays(course.videos, course.plan)
    )
  );
  const todayIso = getTodayIso();
  const examPace = useMemo(
    () => evaluateCourseExamPace(course, todayIso, schedule),
    [course, todayIso, schedule]
  );

  const minTargetEndDate =
    course.plan.startDate > todayIso ? course.plan.startDate : todayIso;
  const currentTargetEndDate =
    course.plan.targetEndDate && course.plan.targetEndDate >= minTargetEndDate
      ? course.plan.targetEndDate
      : summary.finishDate && summary.finishDate >= minTargetEndDate
        ? summary.finishDate
        : addDaysIso(minTargetEndDate, DEFAULT_TARGET_DAYS - 1);

  const clampedCurrentDaily = Math.min(
    MAX_DAILY_MINUTES,
    Math.max(MIN_DAILY_MINUTES, course.plan.dailyMinutes)
  );

  const updatePlanWithSyncedPace = (patch: Partial<StudyPlanSettings>) => {
    const nextPlan: StudyPlanSettings = { ...course.plan, ...patch };
    if (nextPlan.goalMode === 'days' || nextPlan.goalMode === 'date') {
      const nextSchedule = generateStudySchedule({ ...course, plan: nextPlan });
      const nextPace = computeSchedulePaceSummary({ ...course, plan: nextPlan }, nextSchedule);
      if (nextPace.avgMinutesPerDay > 0) {
        patch = {
          ...patch,
          dailyMinutes: Math.max(15, Math.min(600, nextPace.avgMinutesPerDay)),
        };
      }
    }
    onUpdatePlan(patch);
  };

  const handleAdjustPlanToExamDate = () => {
    if (!examPace) return;
    updatePlanWithSyncedPace({
      goalMode: 'date',
      targetEndDate: examPace.examDate,
    });
  };

  const handleSelectGoalMode = (nextMode: StudyGoalMode) => {
    if (nextMode === currentGoalMode) return;
    if (nextMode === 'free') {
      onUpdatePlan({ goalMode: 'free' });
    } else if (nextMode === 'days') {
      updatePlanWithSyncedPace({
        goalMode: 'days',
        targetDays: currentTargetDays,
      });
    } else if (nextMode === 'date') {
      updatePlanWithSyncedPace({
        goalMode: 'date',
        targetEndDate: currentTargetEndDate,
      });
    } else {
      onUpdatePlan({
        goalMode: 'minutes',
        dailyMinutes: Math.max(
          MIN_DAILY_MINUTES,
          Math.min(MAX_DAILY_MINUTES, paceSummary.avgMinutesPerDay || clampedCurrentDaily)
        ),
      });
    }
  };

  const toggleStudyDay = (dayIndex: number) => {
    const exists = course.plan.studyDays.includes(dayIndex);
    if (exists && course.plan.studyDays.length === 1) {
      return; // Always keep at least 1 study day active
    }
    const next = exists
      ? course.plan.studyDays.filter((d) => d !== dayIndex)
      : [...course.plan.studyDays, dayIndex].sort((a, b) => a - b);
    updatePlanWithSyncedPace({ studyDays: next });
  };

  if (currentGoalMode === 'free') {
    const completedCount = course.videos.filter((v) => v.completed).length;
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#162342] dark:text-[#FBFDD8]">
            Çalışma Çizelgesi
          </h1>
          <p className="text-sm text-[#5A6B91] dark:text-[#96A9CA] mt-1">
            Bu oynatma listesi şu anda Serbest Çalışma modunda takip ediliyor.
          </p>
        </div>

        <section
          data-testid="schedule-free-mode-panel"
          className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-6 sm:p-8 space-y-6"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <h2 className="font-display text-lg font-bold text-[#162342] dark:text-[#FBFDD8]">
                Serbest Çalışma Modu Aktif
              </h2>
              <p className="text-sm text-[#3B4C75] dark:text-[#CBD5EB] leading-relaxed">
                Bu derste günlük çalışma takvimi, tahmini bitiş tarihi veya gecikme uyarısı uygulanmaz. İlerlemenizi doğrudan video listesi üzerinden dilediğiniz tempoda takip edebilirsiniz.
              </p>
              <p className="font-mono text-xs tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
                {completedCount}/{course.videos.length} video tamamlandı · Kalan{' '}
                {formatDurationTurkish(summary.remainingEffectiveSeconds)} ({course.plan.playbackSpeed}x)
              </p>
            </div>

            <button
              type="button"
              onClick={onOpenVideos}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-4 py-2.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <ListVideo className="h-4 w-4" aria-hidden="true" />
              <span>Video Listesine Git</span>
            </button>
          </div>

          <div className="pt-5 border-t border-[#E2E6B8] dark:border-[#243766] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label
                htmlFor="free-exam-date-input"
                className="text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]"
              >
                Sınav Tarihi (İsteğe bağlı):
              </label>
              <div className="inline-flex items-center gap-1.5">
                <input
                  id="free-exam-date-input"
                  type="date"
                  value={course.plan.examDate ?? ''}
                  onChange={(e) =>
                    onUpdatePlan({ examDate: e.target.value || undefined })
                  }
                  className="rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-2.5 py-1 text-xs font-mono tabular-nums text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
                />
                {course.plan.examDate && (
                  <button
                    type="button"
                    onClick={() => onUpdatePlan({ examDate: undefined })}
                    aria-label="Sınav tarihini temizle"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#DCE0AC] dark:border-[#2A3F73] text-[#5A6B91] hover:text-red-600 dark:text-[#96A9CA] dark:hover:text-red-400 transition-colors"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {examPace && (
              <p className="text-xs text-[#3B4C75] dark:text-[#CBD5EB]">
                <strong className="font-semibold text-[#162342] dark:text-[#FBFDD8]">
                  {examPace.headline}:
                </strong>{' '}
                {examPace.message}
              </p>
            )}
          </div>

          <div className="pt-5 border-t border-[#E2E6B8] dark:border-[#243766] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#5A6B91] dark:text-[#96A9CA]">
              Bu dersi takvimli çalışma programına dönüştürmek ister misiniz?
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleSelectGoalMode('days')}
                className="rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-[#F9FAD8] dark:bg-[#1A284C] hover:border-[#324E90] dark:hover:border-[#53A2C7] px-3 py-1.5 text-xs font-semibold text-[#162342] dark:text-[#FBFDD8] transition-colors whitespace-nowrap"
              >
                Gün Sayısına Bağla
              </button>
              <button
                type="button"
                onClick={() => handleSelectGoalMode('date')}
                className="rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-[#F9FAD8] dark:bg-[#1A284C] hover:border-[#324E90] dark:hover:border-[#53A2C7] px-3 py-1.5 text-xs font-semibold text-[#162342] dark:text-[#FBFDD8] transition-colors whitespace-nowrap"
              >
                Hedef Tarih Belirle
              </button>
              <button
                type="button"
                onClick={() => handleSelectGoalMode('minutes')}
                className="rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-[#F9FAD8] dark:bg-[#1A284C] hover:border-[#324E90] dark:hover:border-[#53A2C7] px-3 py-1.5 text-xs font-semibold text-[#162342] dark:text-[#FBFDD8] transition-colors whitespace-nowrap"
              >
                Günlük Süre Seç
              </button>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#162342] dark:text-[#FBFDD8]">
            Çalışma Çizelgesi
          </h1>
          <p className="text-sm text-[#5A6B91] dark:text-[#96A9CA] mt-1">
            Bitirme hedefinizi, çalışma günlerinizi veya izleme hızınızı seçin; videolar sırası bozulmadan günlere dengeli dağıtılır.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasOverrides && (
            <button
              type="button"
              onClick={onClearManualOverrides}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#131E3A] px-3 py-2 text-xs font-medium text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Otomatik Sırala</span>
            </button>
          )}
          <div
            role="group"
            aria-label="Çizelge görünümü"
            className="inline-flex items-center gap-1 rounded-lg bg-[#EFF2C8] dark:bg-[#1A284C] p-1"
          >
            <button
              type="button"
              onClick={() => setLayoutMode('list')}
              aria-pressed={layoutMode === 'list'}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                layoutMode === 'list'
                  ? 'bg-white dark:bg-[#131E3A] text-[#162342] dark:text-[#FBFDD8] shadow-xs'
                  : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
              }`}
            >
              Günlük Liste
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('grid')}
              aria-pressed={layoutMode === 'grid'}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                layoutMode === 'grid'
                  ? 'bg-white dark:bg-[#131E3A] text-[#162342] dark:text-[#FBFDD8] shadow-xs'
                  : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
              }`}
            >
              Kompakt Izgara
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Planner Controls Surface */}
      <section
        aria-label="Program ayarları"
        className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-5 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-5">
          {/* Smart Finish Goal / Daily Budget */}
          <div className="xl:col-span-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]">
                Bitirme Hedefi
              </span>
                <div
                  role="group"
                  aria-label="Bitirme hedefi türü"
                  className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-[#EFF2C8] dark:bg-[#1A284C] p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => handleSelectGoalMode('days')}
                    aria-pressed={currentGoalMode === 'days'}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      currentGoalMode === 'days'
                        ? 'bg-white dark:bg-[#131E3A] text-[#324E90] dark:text-[#CFD661] shadow-xs font-semibold'
                        : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
                    }`}
                  >
                    Gün Sayısı
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectGoalMode('date')}
                    aria-pressed={currentGoalMode === 'date'}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      currentGoalMode === 'date'
                        ? 'bg-white dark:bg-[#131E3A] text-[#324E90] dark:text-[#CFD661] shadow-xs font-semibold'
                        : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
                    }`}
                  >
                    Hedef Tarih
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectGoalMode('minutes')}
                    aria-pressed={currentGoalMode === 'minutes'}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      currentGoalMode === 'minutes'
                        ? 'bg-white dark:bg-[#131E3A] text-[#324E90] dark:text-[#CFD661] shadow-xs font-semibold'
                        : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
                    }`}
                  >
                    Günlük Süre
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectGoalMode('free')}
                    aria-pressed={false}
                    className="rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]"
                  >
                    Serbest
                  </button>
                </div>
            </div>

            {currentGoalMode === 'days' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="target-days-slider"
                    className="text-xs text-[#3B4C75] dark:text-[#CBD5EB]"
                  >
                    Kalanı şu günde bitir
                  </label>
                  <span
                    data-testid="target-days-value"
                    className="font-mono text-xs font-semibold tabular-nums text-[#324E90] dark:text-[#CFD661]"
                  >
                    {currentTargetDays} gün
                  </span>
                </div>
                <input
                  id="target-days-slider"
                  type="range"
                  min={1}
                  max={Math.max(30, currentTargetDays, Math.min(90, remainingVideoCount || 60))}
                  step={1}
                  value={currentTargetDays}
                  onChange={(e) =>
                    updatePlanWithSyncedPace({
                      goalMode: 'days',
                      targetDays: Number(e.target.value),
                    })
                  }
                  className="w-full accent-[#324E90] dark:accent-[#53A2C7] cursor-pointer"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  {[7, 14, 21, 30].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        updatePlanWithSyncedPace({ goalMode: 'days', targetDays: preset })
                      }
                      className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                        currentTargetDays === preset
                          ? 'bg-[#324E90] text-[#FBFDD8] dark:bg-[#53A2C7] dark:text-[#0D1529] font-semibold'
                          : 'border border-[#DCE0AC] dark:border-[#2A3F73] bg-[#F9FAD8] dark:bg-[#1A284C] text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#EFF2C8] dark:hover:bg-[#223361]'
                      }`}
                    >
                      {preset}g
                    </button>
                  ))}
                </div>
              </div>
            )}

            {currentGoalMode === 'date' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="target-end-date-input"
                    className="text-xs text-[#3B4C75] dark:text-[#CBD5EB]"
                  >
                    Bitirme tarihi
                  </label>
                  <input
                    id="target-end-date-input"
                    type="date"
                    min={minTargetEndDate}
                    value={currentTargetEndDate}
                    onChange={(e) => {
                      if (e.target.value) {
                        updatePlanWithSyncedPace({
                          goalMode: 'date',
                          targetEndDate: e.target.value,
                        });
                      }
                    }}
                    className="rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-2.5 py-1 text-xs font-mono tabular-nums text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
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
                          updatePlanWithSyncedPace({
                            goalMode: 'date',
                            targetEndDate: nextDate,
                          })
                        }
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          currentTargetEndDate === nextDate
                            ? 'bg-[#324E90] text-[#FBFDD8] dark:bg-[#53A2C7] dark:text-[#0D1529] font-semibold'
                            : 'border border-[#DCE0AC] dark:border-[#2A3F73] bg-[#F9FAD8] dark:bg-[#1A284C] text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#EFF2C8] dark:hover:bg-[#223361]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {currentGoalMode === 'minutes' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="daily-minutes-slider"
                    className="text-xs text-[#3B4C75] dark:text-[#CBD5EB]"
                  >
                    Günlük Çalışma Süresi
                  </label>
                  <span
                    data-testid="daily-minutes-value"
                    className="font-mono text-xs font-semibold tabular-nums text-[#324E90] dark:text-[#CFD661]"
                  >
                    {clampedCurrentDaily} dk/gün
                  </span>
                </div>
                <input
                  id="daily-minutes-slider"
                  type="range"
                  min={MIN_DAILY_MINUTES}
                  max={MAX_DAILY_MINUTES}
                  step={DAILY_MINUTES_STEP}
                  value={clampedCurrentDaily}
                  onChange={(e) =>
                    onUpdatePlan({
                      goalMode: 'minutes',
                      dailyMinutes: Number(e.target.value),
                    })
                  }
                  className="w-full accent-[#324E90] dark:accent-[#53A2C7] cursor-pointer"
                />
                <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
                  <span>{MIN_DAILY_MINUTES} dk</span>
                  <span>240 dk</span>
                  <span>{MAX_DAILY_MINUTES} dk</span>
                </div>
              </div>
            )}
          </div>

          {/* Playback Speed */}
          <div className="xl:col-span-2 space-y-2">
            <span className="block text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]">
              İzleme Hızı
            </span>
            <div className="flex items-center gap-1 rounded-lg bg-[#EFF2C8] dark:bg-[#1A284C] p-1">
              {SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => updatePlanWithSyncedPace({ playbackSpeed: spd })}
                  aria-pressed={course.plan.playbackSpeed === spd}
                  className={`flex-1 rounded-md py-1.5 font-mono text-xs font-medium tabular-nums transition-colors ${
                    course.plan.playbackSpeed === spd
                      ? 'bg-white dark:bg-[#131E3A] text-[#324E90] dark:text-[#CFD661] shadow-xs font-semibold'
                      : 'text-[#3B4C75] dark:text-[#96A9CA] hover:text-[#162342] dark:hover:text-[#FBFDD8]'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {/* Study Days */}
          <div className="xl:col-span-3 space-y-2">
            <span className="block text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]">
              Çalışma Günleri
            </span>
            <div className="grid grid-cols-7 gap-1">
              {WEEKDAY_ORDER.map((dayIdx) => {
                const active = course.plan.studyDays.includes(dayIdx);
                return (
                  <button
                    key={dayIdx}
                    type="button"
                    onClick={() => toggleStudyDay(dayIdx)}
                    aria-pressed={active}
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#324E90] text-[#FBFDD8] dark:bg-[#53A2C7] dark:text-[#0D1529] font-semibold'
                        : 'bg-[#EFF2C8] text-[#3B4C75] hover:bg-[#E2E6B8] dark:bg-[#1A284C] dark:text-[#96A9CA] dark:hover:bg-[#223361]'
                    }`}
                  >
                    {TURKISH_DAY_SHORT[dayIdx]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Start Date & Exam Date */}
          <div className="xl:col-span-2 space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="plan-start-date"
                className="block text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]"
              >
                Başlangıç Tarihi
              </label>
              <input
                id="plan-start-date"
                type="date"
                value={course.plan.startDate}
                onChange={(e) => {
                  if (e.target.value) updatePlanWithSyncedPace({ startDate: e.target.value });
                }}
                className="w-full rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="plan-exam-date"
                  className="block text-xs font-semibold text-[#162342] dark:text-[#CBD5EB]"
                >
                  Sınav Tarihi
                </label>
                {course.plan.examDate && (
                  <button
                    type="button"
                    onClick={() => onUpdatePlan({ examDate: undefined })}
                    className="text-[11px] font-medium text-[#5A6B91] hover:text-red-600 dark:text-[#96A9CA] dark:hover:text-red-400"
                  >
                    Temizle
                  </button>
                )}
              </div>
              <input
                id="plan-exam-date"
                type="date"
                value={course.plan.examDate ?? ''}
                onChange={(e) =>
                  onUpdatePlan({ examDate: e.target.value || undefined })
                }
                className="w-full rounded-lg border border-[#DCE0AC] dark:border-[#2A3F73] bg-white dark:bg-[#1A284C] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#162342] dark:text-[#FBFDD8] focus:border-[#324E90] dark:focus:border-[#53A2C7] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Bottom row: Live Finish Date & Smart Pace Summary */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-[#E2E6B8] dark:border-[#243766]">
          <div className="flex items-center gap-2.5">
            <Calendar className="h-4 w-4 text-[#324E90] dark:text-[#53A2C7] shrink-0" aria-hidden="true" />
            <div className="text-xs text-[#3B4C75] dark:text-[#CBD5EB]">
              <span>Tahmini Bitiş Tarihi: </span>
              <span
                data-testid="schedule-finish-date"
                className="font-mono font-semibold tabular-nums text-[#162342] dark:text-[#FBFDD8]"
              >
                {summary.finishDate ? formatTurkishDate(summary.finishDate) : 'Tamamlandı'}
              </span>
              {summary.remainingStudyDays > 0 && (
                <span className="text-[#5A6B91] dark:text-[#96A9CA]">
                  {' '}
                  · {summary.remainingStudyDays} çalışma günü
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Clock className="h-4 w-4 text-[#324E90] dark:text-[#53A2C7] shrink-0" aria-hidden="true" />
            <div className="text-xs text-[#3B4C75] dark:text-[#CBD5EB]">
              <span>Günlük Tempo: </span>
              <span
                data-testid="schedule-study-duration"
                className="font-mono font-semibold tabular-nums text-[#162342] dark:text-[#FBFDD8]"
              >
                {paceSummary.paceLabel}
              </span>
              <span className="text-[#5A6B91] dark:text-[#96A9CA] font-mono tabular-nums">
                {' '}
                ·{' '}
                {summary.remainingEffectiveSeconds > 0
                  ? `Kalan ${formatDurationTurkish(summary.remainingEffectiveSeconds)}`
                  : `Toplam ${formatDurationTurkish(summary.totalEffectiveSeconds)}`}
              </span>
            </div>
          </div>
        </div>

        {/* Exam Date Countdown & Tempo Warning */}
        {examPace && (
          <div
            data-testid="schedule-exam-pace-banner"
            role={examPace.status === 'at_risk' || examPace.status === 'today' || examPace.status === 'past' ? 'alert' : 'status'}
            className={`rounded-lg border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              examPace.status === 'past' || examPace.status === 'today'
                ? 'border-red-200 dark:border-red-900/60 bg-red-50/75 dark:bg-red-950/30 text-red-900 dark:text-red-200'
                : examPace.status === 'at_risk'
                  ? 'border-amber-300 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                  : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {examPace.status === 'on_track' || examPace.status === 'completed' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              ) : examPace.status === 'at_risk' ? (
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              ) : (
                <GraduationCap className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
              )}
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-semibold">
                  {examPace.headline} · Sınav: {formatTurkishDate(examPace.examDate)}
                </p>
                <p className="text-xs opacity-90 leading-relaxed">
                  {examPace.message}
                </p>
              </div>
            </div>

            {examPace.canAdjustPlanToExam && (
              <button
                type="button"
                onClick={handleAdjustPlanToExamDate}
                className="inline-flex items-center justify-center rounded-lg bg-[#324E90] hover:bg-[#273E75] text-[#FBFDD8] dark:bg-[#53A2C7] dark:hover:bg-[#66B2D5] dark:text-[#0D1529] px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Sınav Tarihine Göre Ayarla
              </button>
            )}
          </div>
        )}
      </section>

      {/* Schedule Days Output */}
      {schedule.length === 0 ? (
        <div className="rounded-xl border border-[#E2E6B8] dark:border-[#243766] bg-white dark:bg-[#131E3A] p-10 text-center">
          <p className="text-sm text-[#3B4C75] dark:text-[#CBD5EB]">
            Bu listede planlanacak video bulunmuyor.
          </p>
        </div>
      ) : layoutMode === 'list' ? (
        <div className="space-y-4">
          {schedule.map((day, dayIndex) => {
            const plannedMins = Math.round(day.effectiveTotalSeconds / 60);
            const targetRefMins = Math.max(1, paceSummary.avgMinutesPerDay || course.plan.dailyMinutes);
            const loadPct = Math.min(100, Math.round((plannedMins / targetRefMins) * 100));
            const statusText = day.isCompletedDay
              ? 'Tamamlandı'
              : day.isToday
                ? 'Bugün'
                : day.isPast
                  ? 'Gecikmiş'
                  : 'Planlandı';
            const statusColor = day.isCompletedDay
              ? 'text-emerald-700 dark:text-emerald-400'
              : day.isToday
                ? 'text-[#324E90] dark:text-[#CFD661] font-semibold'
                : day.isPast
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-[#5A6B91] dark:text-[#96A9CA]';

            return (
              <article
                key={day.date}
                data-testid={`schedule-day-${day.date}`}
                className={`rounded-xl border bg-white dark:bg-[#131E3A] overflow-hidden ${
                  day.isToday
                    ? 'border-[#324E90] dark:border-[#53A2C7]'
                    : 'border-[#E2E6B8] dark:border-[#243766]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#F9FAD8] dark:bg-[#0F1830] border-b border-[#E2E6B8] dark:border-[#243766]">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-mono text-xs tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
                      {String(dayIndex + 1).padStart(2, '0')}. Gün
                    </span>
                    <h3 className="font-display text-sm font-semibold text-[#162342] dark:text-[#FBFDD8]">
                      {formatTurkishDate(day.date)}
                    </h3>
                    <span aria-hidden="true" className="text-[#DCE0AC] dark:text-[#2A3F73]">
                      ·
                    </span>
                    <span className={`text-xs font-medium ${statusColor}`}>{statusText}</span>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-[#5A6B91] dark:text-[#96A9CA] font-mono tabular-nums">
                    <span>
                      {day.completedCount}/{day.videos.length} video
                    </span>
                    <span>
                      {formatDurationTurkish(day.effectiveTotalSeconds)}
                      {course.plan.playbackSpeed !== 1 && (
                        <span className="text-[#5A6B91]/80 dark:text-[#96A9CA]/80">
                          {' '}
                          (ham {formatDurationTurkish(day.rawTotalSeconds)})
                        </span>
                      )}
                    </span>
                    <div className="hidden sm:flex items-center gap-1.5">
                      <div className="h-1.5 w-16 rounded-full bg-[#E6E9BE] dark:bg-[#1E2E54] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            day.isCompletedDay ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-[#324E90] dark:bg-[#53A2C7]'
                          }`}
                          style={{ width: `${loadPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <ul className="divide-y divide-[#E2E6B8] dark:divide-[#243766]">
                  {day.videos.map((video) => {
                    const effSec = getEffectiveVideoSeconds(video.durationSeconds, course.plan);
                    return (
                      <li
                        key={video.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 hover:bg-[#F9FAD8] dark:hover:bg-[#1A284C]/60 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onToggleComplete(video.id)}
                            aria-pressed={video.completed}
                            aria-label={
                              video.completed
                                ? `"${video.title}" tamamlandı işaretini kaldır`
                                : `"${video.title}" videosunu tamamlandı işaretle`
                            }
                            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                              video.completed
                                ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500'
                                : 'border-[#C8CD8F] dark:border-[#3A5699] bg-white dark:bg-[#1A284C] hover:border-[#324E90] dark:hover:border-[#53A2C7]'
                            }`}
                          >
                            {video.completed && <Check className="h-3 w-3 stroke-[2.5]" />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-medium truncate ${
                                video.completed
                                  ? 'line-through text-[#5A6B91] dark:text-[#96A9CA]/70'
                                  : 'text-[#162342] dark:text-[#FBFDD8]'
                              }`}
                            >
                              {video.title}
                            </p>
                            <div className="text-xs text-[#5A6B91] dark:text-[#96A9CA] font-mono tabular-nums flex items-center gap-2 mt-0.5">
                              <span>{formatDurationClock(video.durationSeconds)}</span>
                              {(course.plan.playbackSpeed !== 1 || course.plan.bufferMinutesPerVideo > 0) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Plan: {formatDurationTurkish(effSec)}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Interactive Rescheduling Controls */}
                        <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                          <button
                            type="button"
                            onClick={() => onMoveVideoToDate(video.id, addDaysIso(day.date, -1))}
                            aria-label={`"${video.title}" videosunu bir gün öne al`}
                            title="Bir gün öne al"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#DCE0AC] dark:border-[#2A3F73] text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onMoveVideoToDate(video.id, addDaysIso(day.date, 1))}
                            aria-label={`"${video.title}" videosunu bir gün ertele`}
                            title="Bir gün ertele"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#DCE0AC] dark:border-[#2A3F73] text-[#3B4C75] dark:text-[#CBD5EB] hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInStudio(video.id)}
                            aria-label={`"${video.title}" videosunu çalışma ortamında aç`}
                            className="inline-flex items-center gap-1 rounded-md border border-[#DCE0AC] dark:border-[#2A3F73] px-2.5 py-1.5 text-xs font-medium text-[#162342] dark:text-[#FBFDD8] hover:border-[#324E90] hover:text-[#324E90] dark:hover:border-[#53A2C7] dark:hover:text-[#53A2C7] transition-colors whitespace-nowrap"
                          >
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>Aç</span>
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </article>
            );
          })}
        </div>
      ) : (
        /* Compact Grid Timetable */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {schedule.map((day, idx) => (
            <article
              key={day.date}
              className={`rounded-xl border bg-white dark:bg-[#131E3A] p-4 flex flex-col justify-between gap-3 ${
                day.isToday
                  ? 'border-[#324E90] dark:border-[#53A2C7]'
                  : 'border-[#E2E6B8] dark:border-[#243766]'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-[#E2E6B8] dark:border-[#243766]">
                  <div>
                    <span className={`font-mono text-[11px] tabular-nums ${day.isToday ? 'text-[#324E90] dark:text-[#CFD661] font-semibold' : 'text-[#5A6B91] dark:text-[#96A9CA]'}`}>
                      {idx + 1}. Gün {day.isToday ? '· Bugün' : ''}
                    </span>
                    <h3 className="font-display text-sm font-semibold text-[#162342] dark:text-[#FBFDD8]">
                      {formatTurkishDate(day.date)}
                    </h3>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-[#5A6B91] dark:text-[#96A9CA]">
                    {formatDurationTurkish(day.effectiveTotalSeconds)}
                  </span>
                </div>

                <ul className="space-y-2">
                  {day.videos.map((video) => (
                    <li key={video.id} className="flex items-start gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onToggleComplete(video.id)}
                        aria-pressed={video.completed}
                        aria-label={`"${video.title}" durumunu değiştir`}
                        className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                          video.completed
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-[#C8CD8F] dark:border-[#3A5699]'
                        }`}
                      >
                        {video.completed && <Check className="h-2.5 w-2.5 stroke-[2.5]" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenInStudio(video.id)}
                        className={`text-left leading-snug hover:text-[#324E90] dark:hover:text-[#53A2C7] transition-colors ${
                          video.completed
                            ? 'line-through text-[#5A6B91] dark:text-[#96A9CA]/70'
                            : 'text-[#162342] dark:text-[#FBFDD8]'
                        }`}
                      >
                        {video.title}{' '}
                        <span className="font-mono text-[11px] text-[#5A6B91] dark:text-[#96A9CA] tabular-nums">
                          ({formatDurationClock(video.durationSeconds)})
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-2 border-t border-[#E2E6B8] dark:border-[#243766] flex items-center justify-between text-[11px] text-[#5A6B91] dark:text-[#96A9CA] font-mono tabular-nums">
                <span>
                  {day.completedCount}/{day.videos.length} tamamlandı
                </span>
                <span>{day.isCompletedDay ? 'Bitti' : 'Devam ediyor'}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
});
