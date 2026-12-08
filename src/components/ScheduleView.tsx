import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ListVideo,
  Play,
  Plus,
  RotateCcw,
  Tag,
} from 'lucide-react';
import type { CoursePlaylist, ScheduledDay, StudyGoalMode, StudyPlanSettings } from '../types/study';
import { normalizeCourseCategory } from '../utils/courseOrganization';
import { CategorySelect } from './CategorySelect';
import { formatDurationClock, formatDurationTurkish } from '../utils/playlistParser';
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
  hasOverdueScheduleVideos,
} from '../utils/scheduler';
import { useTodayIso } from '../hooks/useTodayIso';

interface ScheduleViewProps {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  categories: string[];
  onUpdatePlan: (patch: Partial<StudyPlanSettings>) => void;
  onUpdateCategory: (category: string) => void;
  onAddCategory?: (name: string) => string | null;
  onMoveVideoToDate: (videoId: string, newDateIso: string) => void;
  onClearManualOverrides: () => void;
  onReplanOverdue?: () => void;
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
  categories,
  onUpdatePlan,
  onUpdateCategory,
  onAddCategory,
  onMoveVideoToDate,
  onClearManualOverrides,
  onReplanOverdue,
  onToggleComplete,
  onOpenInStudio,
  onOpenVideos,
}: ScheduleViewProps) {
  const [layoutMode, setLayoutMode] = useState<'list' | 'grid'>('list');
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  const currentCategory = normalizeCourseCategory(course.category);
  const categoryOptions = useMemo(() => {
    const merged = [currentCategory, ...categories.map((c) => normalizeCourseCategory(c))];
    return Array.from(new Set(merged));
  }, [categories, currentCategory]);

  const handleCreateInlineCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddCategory) return;
    const created = onAddCategory(newCategoryName);
    if (created) {
      onUpdateCategory(created);
      setNewCategoryName('');
      setAddingCategory(false);
    }
  };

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
  const hasOverdue = useMemo(() => hasOverdueScheduleVideos(schedule), [schedule]);
  const currentGoalMode: StudyGoalMode = course.plan.goalMode ?? 'minutes';
  const remainingVideoCount = summary.remainingVideoCount;
  const currentTargetDays = Math.max(
    1,
    Math.min(
      365,
      course.plan.targetDays ?? computeSuggestedTargetDays(course.videos, course.plan)
    )
  );
  const todayIso = useTodayIso();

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
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
            Çalışma Çizelgesi
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Bu oynatma listesi şu anda Serbest Çalışma modunda takip ediliyor.
          </p>
        </div>

        <section
          data-testid="schedule-free-mode-panel"
          className="rounded-xl border border-line bg-surface p-6 sm:p-8 space-y-6"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <h2 className="font-display text-lg font-bold text-ink">
                Serbest Çalışma Modu Aktif
              </h2>
              <p className="text-sm text-ink-body leading-relaxed">
                Bu derste günlük çalışma takvimi, tahmini bitiş tarihi veya gecikme uyarısı uygulanmaz. İlerlemeni doğrudan video listesi üzerinden dilediğin tempoda takip edebilirsin.
              </p>
              <p className="font-mono text-xs tabular-nums text-ink-muted">
                {completedCount}/{course.videos.length} video tamamlandı · Kalan{' '}
                {formatDurationTurkish(summary.remainingEffectiveSeconds)} ({course.plan.playbackSpeed}x)
              </p>
            </div>

            <button
              type="button"
              onClick={onOpenVideos}
              className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-primary hover:bg-primary-hover text-on-primary px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <ListVideo className="h-4 w-4" aria-hidden="true" />
              <span>Video Listesine Git</span>
            </button>
          </div>

          <div className="pt-5 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="free-course-category-select"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-body"
              >
                <Tag className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                <span>Kategori:</span>
              </label>
              <CategorySelect
                id="free-course-category-select"
                ariaLabel="Kategori"
                value={currentCategory}
                options={categoryOptions}
                onChange={onUpdateCategory}
              />
              {onAddCategory && !addingCategory && (
                <button
                  type="button"
                  onClick={() => setAddingCategory(true)}
                  className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-line-strong px-2.5 py-1.5 text-xs font-medium text-ink-body hover:border-primary hover:text-ink transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Yeni</span>
                </button>
              )}
              {onAddCategory && addingCategory && (
                <form onSubmit={handleCreateInlineCategory} className="inline-flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Kategori adı"
                    maxLength={40}
                    autoFocus
                    aria-label="Yeni kategori adı"
                    className="min-h-[34px] w-36 rounded-lg border border-primary bg-surface px-2.5 py-1.5 text-xs text-ink focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!newCategoryName.trim()}
                    className="min-h-[34px] rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary disabled:opacity-40"
                  >
                    Ekle
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingCategory(false);
                      setNewCategoryName('');
                    }}
                    className="min-h-[34px] rounded-lg border border-line-strong px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
                  >
                    İptal
                  </button>
                </form>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-ink-muted mr-1">
                Takvimli programa çevir:
              </span>
              <button
                type="button"
                onClick={() => handleSelectGoalMode('days')}
                className="min-h-[34px] rounded-lg border border-line-strong bg-surface-hover/55 dark:bg-surface-hover hover:border-primary px-3 py-1.5 text-xs font-semibold text-ink transition-colors whitespace-nowrap"
              >
                Gün Sayısına Bağla
              </button>
              <button
                type="button"
                onClick={() => handleSelectGoalMode('date')}
                className="min-h-[34px] rounded-lg border border-line-strong bg-surface-hover/55 dark:bg-surface-hover hover:border-primary px-3 py-1.5 text-xs font-semibold text-ink transition-colors whitespace-nowrap"
              >
                Hedef Tarih Belirle
              </button>
              <button
                type="button"
                onClick={() => handleSelectGoalMode('minutes')}
                className="min-h-[34px] rounded-lg border border-line-strong bg-surface-hover/55 dark:bg-surface-hover hover:border-primary px-3 py-1.5 text-xs font-semibold text-ink transition-colors whitespace-nowrap"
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
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
            Çalışma Çizelgesi
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Bitirme hedefini, çalışma günlerini veya izleme hızını seç; videolar sırası bozulmadan günlere dengeli dağıtılır.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasOverdue && onReplanOverdue && (
            <button
              type="button"
              onClick={onReplanOverdue}
              data-testid="schedule-replan-overdue-btn"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-warning-line bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning-ink hover:bg-warning-soft/80 transition-colors whitespace-nowrap"
            >
              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Gecikmişleri Bugüne Planla</span>
            </button>
          )}
          {hasOverrides && (
            <button
              type="button"
              onClick={onClearManualOverrides}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-body hover:bg-surface-hover transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Otomatik Sırala</span>
            </button>
          )}
          <div
            role="group"
            aria-label="Çizelge görünümü"
            className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-surface-tint p-1"
          >
            <button
              type="button"
              onClick={() => setLayoutMode('list')}
              aria-pressed={layoutMode === 'list'}
              className={`min-h-[32px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                layoutMode === 'list'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-body dark:text-ink-muted hover:text-ink'
              }`}
            >
              Günlük Liste
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('grid')}
              aria-pressed={layoutMode === 'grid'}
              className={`min-h-[32px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                layoutMode === 'grid'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-body dark:text-ink-muted hover:text-ink'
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
        className="rounded-xl border border-line bg-surface p-5 space-y-5"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-5">
          {/* Smart Finish Goal / Daily Budget */}
          <div className="md:col-span-2 xl:col-span-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink dark:text-ink-body">
                Bitirme Hedefi
              </span>
                <div
                  role="group"
                  aria-label="Bitirme hedefi türü"
                  className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-surface-tint p-1"
                >
                  <button
                    type="button"
                    onClick={() => handleSelectGoalMode('days')}
                    aria-pressed={currentGoalMode === 'days'}
                    className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      currentGoalMode === 'days'
                        ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                        : 'text-ink-body dark:text-ink-muted hover:text-ink'
                    }`}
                  >
                    Gün Sayısı
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectGoalMode('date')}
                    aria-pressed={currentGoalMode === 'date'}
                    className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      currentGoalMode === 'date'
                        ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                        : 'text-ink-body dark:text-ink-muted hover:text-ink'
                    }`}
                  >
                    Hedef Tarih
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectGoalMode('minutes')}
                    aria-pressed={currentGoalMode === 'minutes'}
                    className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      currentGoalMode === 'minutes'
                        ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                        : 'text-ink-body dark:text-ink-muted hover:text-ink'
                    }`}
                  >
                    Günlük Süre
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectGoalMode('free')}
                    aria-pressed={false}
                    className="min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap text-ink-body dark:text-ink-muted hover:text-ink"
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
                    className="text-xs text-ink-body"
                  >
                    Kalanı şu günde bitir
                  </label>
                  <span
                    data-testid="target-days-value"
                    className="font-mono text-xs font-semibold tabular-nums text-primary dark:text-accent"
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
                  className="w-full accent-primary cursor-pointer"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  {[7, 14, 21, 30].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        updatePlanWithSyncedPace({ goalMode: 'days', targetDays: preset })
                      }
                      className={`min-h-[30px] min-w-[36px] rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                        currentTargetDays === preset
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

            {currentGoalMode === 'date' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="target-end-date-input"
                    className="text-xs text-ink-body"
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
                    className="min-h-[34px] rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-2.5 py-1.5 text-xs font-mono tabular-nums text-ink focus:border-primary focus:outline-none"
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
                        className={`min-h-[30px] min-w-[36px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          currentTargetEndDate === nextDate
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

            {currentGoalMode === 'minutes' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="daily-minutes-slider"
                    className="text-xs text-ink-body"
                  >
                    Günlük Çalışma Süresi
                  </label>
                  <span
                    data-testid="daily-minutes-value"
                    className="font-mono text-xs font-semibold tabular-nums text-primary dark:text-accent"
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
                  className="w-full accent-primary cursor-pointer"
                />
                <div className="flex justify-between text-xs font-mono tabular-nums text-ink-muted">
                  <span>{MIN_DAILY_MINUTES} dk</span>
                  <span>240 dk</span>
                  <span>{MAX_DAILY_MINUTES} dk</span>
                </div>
              </div>
            )}
          </div>

          {/* Playback Speed */}
          <div className="md:col-span-2 xl:col-span-2 space-y-2">
            <span className="block text-xs font-semibold text-ink dark:text-ink-body">
              İzleme Hızı
            </span>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-surface-tint p-1">
              {SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => updatePlanWithSyncedPace({ playbackSpeed: spd })}
                  aria-pressed={course.plan.playbackSpeed === spd}
                  className={`min-h-[32px] min-w-[36px] flex-1 rounded-md px-1.5 py-1 font-mono text-xs font-medium tabular-nums transition-colors ${
                    course.plan.playbackSpeed === spd
                      ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                      : 'text-ink-body dark:text-ink-muted hover:text-ink'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {/* Study Days */}
          <div className="md:col-span-2 xl:col-span-3 space-y-2">
            <span className="block text-xs font-semibold text-ink dark:text-ink-body">
              Çalışma Günleri
            </span>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAY_ORDER.map((dayIdx) => {
                const active = course.plan.studyDays.includes(dayIdx);
                return (
                  <button
                    key={dayIdx}
                    type="button"
                    onClick={() => toggleStudyDay(dayIdx)}
                    aria-pressed={active}
                    className={`min-h-[34px] min-w-[36px] flex-1 rounded-md py-1.5 text-xs font-medium transition-colors ${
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

          {/* Start Date */}
          <div className="md:col-span-2 xl:col-span-2 space-y-2">
            <label
              htmlFor="plan-start-date"
              className="block text-xs font-semibold text-ink dark:text-ink-body"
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
              className="min-h-[34px] w-full rounded-lg border border-line-strong bg-surface dark:bg-surface-hover px-2.5 py-1.5 text-xs font-mono tabular-nums text-ink focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        {/* Bottom row: Category, Live Finish Date & Smart Pace Summary */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-4 border-t border-line">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="flex items-center gap-2.5">
              <Calendar className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
              <div className="text-xs text-ink-body">
                <span>Tahmini Bitiş Tarihi: </span>
                <span
                  data-testid="schedule-finish-date"
                  className="font-mono font-semibold tabular-nums text-ink"
                >
                  {summary.finishDate ? formatTurkishDate(summary.finishDate) : 'Tamamlandı'}
                </span>
                {summary.remainingStudyDays > 0 && (
                  <span className="text-ink-muted">
                    {' '}
                    · {summary.remainingStudyDays} çalışma günü
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <Clock className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
              <div className="text-xs text-ink-body">
                <span>Günlük Tempo: </span>
                <span
                  data-testid="schedule-study-duration"
                  className="font-mono font-semibold tabular-nums text-ink"
                >
                  {paceSummary.paceLabel}
                </span>
                <span className="text-ink-muted font-mono tabular-nums">
                  {' '}
                  ·{' '}
                  {summary.remainingEffectiveSeconds > 0
                    ? `Kalan ${formatDurationTurkish(summary.remainingEffectiveSeconds)}`
                    : `Toplam ${formatDurationTurkish(summary.totalEffectiveSeconds)}`}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label
              htmlFor="course-category-select"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-body"
            >
              <Tag className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
              <span>Kategori:</span>
            </label>
            <CategorySelect
              id="course-category-select"
              ariaLabel="Kategori"
              align="right"
              value={currentCategory}
              options={categoryOptions}
              onChange={onUpdateCategory}
            />
            {onAddCategory && !addingCategory && (
              <button
                type="button"
                onClick={() => setAddingCategory(true)}
                className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-line-strong px-2.5 py-1.5 text-xs font-medium text-ink-body hover:border-primary hover:text-ink transition-colors"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Yeni</span>
              </button>
            )}
            {onAddCategory && addingCategory && (
              <form onSubmit={handleCreateInlineCategory} className="inline-flex flex-wrap items-center gap-1.5">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Kategori adı"
                  maxLength={40}
                  autoFocus
                  aria-label="Yeni kategori adı"
                  className="min-h-[34px] w-36 rounded-lg border border-primary bg-surface px-2.5 py-1.5 text-xs text-ink focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newCategoryName.trim()}
                  className="min-h-[34px] rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary disabled:opacity-40"
                >
                  Ekle
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingCategory(false);
                    setNewCategoryName('');
                  }}
                  className="min-h-[34px] rounded-lg border border-line-strong px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
                >
                  İptal
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* Schedule Days Output */}
      {schedule.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-10 text-center">
          <p className="text-sm text-ink-body">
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
              ? 'text-success-ink'
              : day.isToday
                ? 'text-primary dark:text-accent font-semibold'
                : day.isPast
                  ? 'text-warning-ink'
                  : 'text-ink-muted';

            return (
              <article
                key={day.date}
                data-testid={`schedule-day-${day.date}`}
                className={`rounded-xl border bg-surface overflow-hidden ${
                  day.isToday
                    ? 'border-primary'
                    : 'border-line'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-surface-hover/55 dark:bg-page/45 border-b border-line">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-mono text-xs tabular-nums text-ink-muted">
                      {String(dayIndex + 1).padStart(2, '0')}. Gün
                    </span>
                    <h3 className="font-display text-sm font-semibold text-ink">
                      {formatTurkishDate(day.date)}
                    </h3>
                    <span aria-hidden="true" className="text-line-strong">
                      ·
                    </span>
                    <span className={`text-xs font-medium ${statusColor}`}>{statusText}</span>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-ink-muted font-mono tabular-nums">
                    <span>
                      {day.completedCount}/{day.videos.length} video
                    </span>
                    <span>
                      {formatDurationTurkish(day.effectiveTotalSeconds)}
                      {course.plan.playbackSpeed !== 1 && (
                        <span className="text-ink-muted/80">
                          {' '}
                          (ham {formatDurationTurkish(day.rawTotalSeconds)})
                        </span>
                      )}
                    </span>
                    <div className="hidden sm:flex items-center gap-1.5">
                      <div className="h-1.5 w-16 rounded-full bg-line overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            day.isCompletedDay ? 'bg-success' : 'bg-primary'
                          }`}
                          style={{ width: `${loadPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <ul className="divide-y divide-line">
                  {day.videos.map((video) => {
                    const effSec = getEffectiveVideoSeconds(video.durationSeconds, course.plan);
                    return (
                      <li
                        key={video.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 hover:bg-surface-hover/55 dark:hover:bg-surface-hover/60 transition-colors"
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onToggleComplete(video.id)}
                            aria-pressed={video.completed}
                            aria-label={
                              video.completed
                                ? `"${video.title}" tamamlandı işaretini kaldır`
                                : `"${video.title}" videosunu tamamlandı işaretle`
                            }
                            className="inline-flex h-8 w-8 -ml-1.5 shrink-0 items-center justify-center rounded-lg group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <span
                              className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors ${
                                video.completed
                                  ? 'border-success bg-success text-white'
                                  : 'border-line-strong bg-surface dark:bg-surface-hover group-hover:border-primary'
                              }`}
                            >
                              {video.completed && <Check className="h-3 w-3 stroke-[2.5]" />}
                            </span>
                          </button>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-medium truncate ${
                                video.completed
                                  ? 'line-through text-ink-muted dark:text-ink-muted/70'
                                  : 'text-ink'
                              }`}
                            >
                              {video.title}
                            </p>
                            <div className="text-xs text-ink-muted font-mono tabular-nums flex flex-wrap items-center gap-2 mt-0.5">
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
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-line-strong text-ink-body hover:bg-surface-hover transition-colors"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onMoveVideoToDate(video.id, addDaysIso(day.date, 1))}
                            aria-label={`"${video.title}" videosunu bir gün ertele`}
                            title="Bir gün ertele"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-line-strong text-ink-body hover:bg-surface-hover transition-colors"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInStudio(video.id)}
                            aria-label={`"${video.title}" videosunu çalışma ortamında aç`}
                            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-line-strong px-2.5 text-xs font-medium text-ink hover:border-primary hover:text-primary transition-colors whitespace-nowrap"
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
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
              className={`rounded-xl border bg-surface p-4 flex flex-col justify-between gap-3 ${
                day.isToday
                  ? 'border-primary'
                  : 'border-line'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-line">
                  <div>
                    <span className={`font-mono text-xs tabular-nums ${day.isToday ? 'text-primary dark:text-accent font-semibold' : 'text-ink-muted'}`}>
                      {idx + 1}. Gün {day.isToday ? '· Bugün' : ''}
                    </span>
                    <h3 className="font-display text-sm font-semibold text-ink">
                      {formatTurkishDate(day.date)}
                    </h3>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-ink-muted">
                    {formatDurationTurkish(day.effectiveTotalSeconds)}
                  </span>
                </div>

                <ul className="space-y-1">
                  {day.videos.map((video) => (
                    <li key={video.id} className="flex items-start gap-1 text-xs">
                      <button
                        type="button"
                        onClick={() => onToggleComplete(video.id)}
                        aria-pressed={video.completed}
                        aria-label={`"${video.title}" durumunu değiştir`}
                        className="-ml-1.5 -mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span
                          className={`inline-flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                            video.completed
                              ? 'border-success bg-success text-white'
                              : 'border-line-strong group-hover:border-primary'
                          }`}
                        >
                          {video.completed && <Check className="h-2.5 w-2.5 stroke-[2.5]" />}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenInStudio(video.id)}
                        className={`flex-1 py-1 text-left leading-snug hover:text-primary transition-colors ${
                          video.completed
                            ? 'line-through text-ink-muted dark:text-ink-muted/70'
                            : 'text-ink'
                        }`}
                      >
                        {video.title}{' '}
                        <span className="font-mono text-xs text-ink-muted tabular-nums">
                          ({formatDurationClock(video.durationSeconds)})
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-2 border-t border-line flex items-center justify-between text-xs text-ink-muted font-mono tabular-nums">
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
