import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ListVideo,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { CoursePlaylist, ScheduledDay, StudyGoalMode, StudyPlanSettings } from '../types/study';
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
  isScheduledSegmentCompleted,
  type CheckedSegmentOverride,
  type ScheduleDailyLog,
} from '../utils/scheduler';
import type { VideoToggleSegment } from '../utils/videoProgress';
import { useTodayIso } from '../hooks/useTodayIso';

interface ScheduleViewProps {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  dailyLog?: ScheduleDailyLog;
  checkedSegmentsToday?: CheckedSegmentOverride[];
  onUpdatePlan: (patch: Partial<StudyPlanSettings>, notifyMessage?: string) => void;
  onMoveVideoToDate: (videoId: string, newDateIso: string) => void;
  onClearManualOverrides: () => void;
  onReplanOverdue?: () => void;
  onToggleComplete: (videoId: string, segment?: VideoToggleSegment) => void;
  onOpenInStudio: (videoId: string, startSeconds?: number) => void;
  onOpenVideos: () => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2];
const DAILY_MINUTE_PRESETS = [45, 60, 90, 120, 180];
// Display week starting Monday (1..6, 0)
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_WORKDAYS = [1, 2, 3, 4, 5];
const WEEKDAY_ALL = [0, 1, 2, 3, 4, 5, 6];

function clonePlan(plan: StudyPlanSettings): StudyPlanSettings {
  return {
    ...plan,
    studyDays: [...plan.studyDays].sort((a, b) => a - b),
  };
}

function areStudyDaysEqual(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  for (let i = 0; i < sa.length; i++) {
    if (sa[i] !== sb[i]) return false;
  }
  return true;
}

function arePlansEqual(a: StudyPlanSettings, b: StudyPlanSettings): boolean {
  const modeA = a.goalMode ?? 'minutes';
  const modeB = b.goalMode ?? 'minutes';
  return (
    modeA === modeB &&
    a.dailyMinutes === b.dailyMinutes &&
    (a.targetDays ?? null) === (b.targetDays ?? null) &&
    (a.targetEndDate ?? null) === (b.targetEndDate ?? null) &&
    a.playbackSpeed === b.playbackSpeed &&
    a.startDate === b.startDate &&
    a.bufferMinutesPerVideo === b.bufferMinutesPerVideo &&
    areStudyDaysEqual(a.studyDays, b.studyDays)
  );
}

function computeScheduleSummary(
  videos: CoursePlaylist['videos'],
  targetPlan: StudyPlanSettings,
  targetSchedule: ScheduledDay[]
) {
  const incompleteDays = targetSchedule.filter((d) => !d.isCompletedDay);
  const finishDate =
    incompleteDays.length > 0
      ? incompleteDays[incompleteDays.length - 1].date
      : targetSchedule.length > 0
        ? targetSchedule[targetSchedule.length - 1].date
        : null;

  let remainingEffectiveSeconds = 0;
  let totalEffectiveSeconds = 0;
  let remainingVideoCount = 0;
  for (const v of videos) {
    totalEffectiveSeconds += getEffectiveVideoSeconds(v.durationSeconds, targetPlan);
    if (!v.completed) {
      remainingVideoCount += 1;
      const clampedWatched = Math.min(v.durationSeconds, Math.max(0, v.watchedSeconds || 0));
      const remRaw = Math.max(0, v.durationSeconds - clampedWatched);
      remainingEffectiveSeconds +=
        remRaw > 0 ? getEffectiveVideoSeconds(remRaw, targetPlan) : 0;
    }
  }

  return {
    finishDate,
    remainingStudyDays: incompleteDays.length,
    totalStudyDays: targetSchedule.length,
    remainingEffectiveSeconds,
    totalEffectiveSeconds,
    remainingVideoCount,
  };
}

export const ScheduleView = React.memo(function ScheduleView({
  course,
  schedule,
  dailyLog,
  checkedSegmentsToday,
  onUpdatePlan,
  onMoveVideoToDate,
  onClearManualOverrides,
  onReplanOverdue,
  onToggleComplete,
  onOpenInStudio,
  onOpenVideos,
}: ScheduleViewProps) {
  const [layoutMode, setLayoutMode] = useState<'list' | 'grid'>('list');
  const [draftPlan, setDraftPlan] = useState<StudyPlanSettings>(() => clonePlan(course.plan));
  const [justApplied, setJustApplied] = useState(false);

  const prevCourseIdRef = useRef(course.id);
  const prevCommittedPlanRef = useRef<StudyPlanSettings>(course.plan);
  const applyTimerRef = useRef<number | null>(null);

  const clearApplyTimer = () => {
    if (applyTimerRef.current !== null) {
      window.clearTimeout(applyTimerRef.current);
      applyTimerRef.current = null;
    }
  };

  useEffect(() => {
    const courseChanged = prevCourseIdRef.current !== course.id;
    const planChanged = !arePlansEqual(prevCommittedPlanRef.current, course.plan);
    if (courseChanged || planChanged) {
      prevCourseIdRef.current = course.id;
      prevCommittedPlanRef.current = course.plan;
      setDraftPlan(clonePlan(course.plan));
      if (courseChanged) {
        clearApplyTimer();
        setJustApplied(false);
      }
    }
  }, [course.id, course.plan]);

  useEffect(() => {
    return () => {
      clearApplyTimer();
    };
  }, []);

  const todayIso = useTodayIso();
  const committedGoalMode: StudyGoalMode = course.plan.goalMode ?? 'minutes';
  const hasDirtyDraft = useMemo(() => !arePlansEqual(draftPlan, course.plan), [draftPlan, course.plan]);

  const committedPaceSummary = useMemo(
    () => computeSchedulePaceSummary(course, schedule),
    [course, schedule]
  );

  const previewCourse = useMemo(
    () => ({ ...course, plan: draftPlan }),
    [course, draftPlan]
  );

  const scheduleOptions = useMemo(
    () => (dailyLog || checkedSegmentsToday ? { dailyLog, checkedSegmentsToday } : undefined),
    [dailyLog, checkedSegmentsToday]
  );

  const previewSchedule = useMemo(
    () => (hasDirtyDraft ? generateStudySchedule(previewCourse, todayIso, scheduleOptions) : schedule),
    [hasDirtyDraft, previewCourse, schedule, todayIso, scheduleOptions]
  );

  const previewPaceSummary = useMemo(
    () => (hasDirtyDraft ? computeSchedulePaceSummary(previewCourse, previewSchedule) : committedPaceSummary),
    [hasDirtyDraft, committedPaceSummary, previewCourse, previewSchedule]
  );

  const committedSummary = useMemo(
    () => computeScheduleSummary(course.videos, course.plan, schedule),
    [course.videos, course.plan, schedule]
  );

  const previewSummary = useMemo(
    () =>
      hasDirtyDraft
        ? computeScheduleSummary(course.videos, draftPlan, previewSchedule)
        : committedSummary,
    [hasDirtyDraft, draftPlan, previewSchedule, committedSummary, course.videos]
  );

  const hasOverrides = Object.keys(course.manualDayOverrides || {}).length > 0;
  const hasOverdue = useMemo(() => hasOverdueScheduleVideos(schedule), [schedule]);
  const firstUncompletedPartByVideo = useMemo(() => {
    const map = new Map<string, number>();
    for (const day of schedule) {
      for (const seg of day.segments) {
        if (isScheduledSegmentCompleted(seg)) continue;
        const prev = map.get(seg.video.id);
        if (prev === undefined || seg.partIndex < prev) {
          map.set(seg.video.id, seg.partIndex);
        }
      }
    }
    return map;
  }, [schedule]);
  const draftGoalMode: StudyGoalMode = draftPlan.goalMode ?? 'minutes';
  const remainingVideoCount = previewSummary.remainingVideoCount;

  const draftTargetDays = Math.max(
    1,
    Math.min(
      365,
      draftPlan.targetDays ?? computeSuggestedTargetDays(course.videos, draftPlan)
    )
  );

  const minTargetEndDate = draftPlan.startDate > todayIso ? draftPlan.startDate : todayIso;
  const draftTargetEndDate =
    draftPlan.targetEndDate && draftPlan.targetEndDate >= minTargetEndDate
      ? draftPlan.targetEndDate
      : previewSummary.finishDate && previewSummary.finishDate >= minTargetEndDate
        ? previewSummary.finishDate
        : addDaysIso(minTargetEndDate, DEFAULT_TARGET_DAYS - 1);

  const clampedDraftDaily = Math.min(
    MAX_DAILY_MINUTES,
    Math.max(MIN_DAILY_MINUTES, draftPlan.dailyMinutes)
  );

  const patchDraftWithSyncedPace = (patch: Partial<StudyPlanSettings>) => {
    clearApplyTimer();
    setJustApplied(false);
    setDraftPlan((prev) => {
      let nextPlan: StudyPlanSettings = { ...prev, ...patch };
      if (patch.studyDays) {
        nextPlan.studyDays = [...patch.studyDays].sort((a, b) => a - b);
      }
      if (nextPlan.goalMode === 'days' || nextPlan.goalMode === 'date') {
        const nextSchedule = generateStudySchedule({ ...course, plan: nextPlan }, todayIso, scheduleOptions);
        const nextPace = computeSchedulePaceSummary({ ...course, plan: nextPlan }, nextSchedule);
        if (nextPace.avgMinutesPerDay > 0) {
          nextPlan = {
            ...nextPlan,
            dailyMinutes: Math.max(15, Math.min(600, nextPace.avgMinutesPerDay)),
          };
        }
      }
      return nextPlan;
    });
  };

  const handleSelectDraftGoalMode = (nextMode: StudyGoalMode) => {
    if (nextMode === draftGoalMode) return;
    if (nextMode === 'free') {
      patchDraftWithSyncedPace({ goalMode: 'free' });
    } else if (nextMode === 'days') {
      patchDraftWithSyncedPace({
        goalMode: 'days',
        targetDays: draftTargetDays,
      });
    } else if (nextMode === 'date') {
      patchDraftWithSyncedPace({
        goalMode: 'date',
        targetEndDate: draftTargetEndDate,
      });
    } else {
      patchDraftWithSyncedPace({
        goalMode: 'minutes',
        dailyMinutes: Math.max(
          MIN_DAILY_MINUTES,
          Math.min(MAX_DAILY_MINUTES, previewPaceSummary.avgMinutesPerDay || clampedDraftDaily)
        ),
      });
    }
  };

  const handleDirectGoalModeFromFree = (nextMode: Exclude<StudyGoalMode, 'free'>) => {
    const patch: Partial<StudyPlanSettings> =
      nextMode === 'days'
        ? { goalMode: 'days', targetDays: draftTargetDays }
        : nextMode === 'date'
          ? { goalMode: 'date', targetEndDate: draftTargetEndDate }
          : {
              goalMode: 'minutes',
              dailyMinutes: Math.max(
                MIN_DAILY_MINUTES,
                Math.min(MAX_DAILY_MINUTES, committedPaceSummary.avgMinutesPerDay || clampedDraftDaily)
              ),
            };
    const nextPlan: StudyPlanSettings = { ...course.plan, ...patch };
    if (nextMode === 'days' || nextMode === 'date') {
      const nextSchedule = generateStudySchedule({ ...course, plan: nextPlan }, todayIso, scheduleOptions);
      const nextPace = computeSchedulePaceSummary({ ...course, plan: nextPlan }, nextSchedule);
      if (nextPace.avgMinutesPerDay > 0) {
        patch.dailyMinutes = Math.max(15, Math.min(600, nextPace.avgMinutesPerDay));
      }
    }
    onUpdatePlan(patch, 'Programınız uygulandı.');
  };

  const toggleDraftStudyDay = (dayIndex: number) => {
    const exists = draftPlan.studyDays.includes(dayIndex);
    if (exists && draftPlan.studyDays.length === 1) {
      return; // Always keep at least 1 study day active
    }
    const next = exists
      ? draftPlan.studyDays.filter((d) => d !== dayIndex)
      : [...draftPlan.studyDays, dayIndex].sort((a, b) => a - b);
    patchDraftWithSyncedPace({ studyDays: next });
  };

  const handleApplyDraftPlan = () => {
    if (hasDirtyDraft) {
      onUpdatePlan(
        { ...draftPlan, studyDays: [...draftPlan.studyDays] },
        'Programınız uygulandı.'
      );
    } else {
      onUpdatePlan(
        { ...course.plan, studyDays: [...course.plan.studyDays] },
        'Programınız uygulandı.'
      );
    }
    setJustApplied(true);
    clearApplyTimer();
    applyTimerRef.current = window.setTimeout(() => {
      applyTimerRef.current = null;
      setJustApplied(false);
    }, 3500);
  };

  const handleDiscardDraftPlan = () => {
    clearApplyTimer();
    setDraftPlan(clonePlan(course.plan));
    setJustApplied(false);
  };

  if (committedGoalMode === 'free') {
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
                {formatDurationTurkish(committedSummary.remainingEffectiveSeconds)} ({course.plan.playbackSpeed}x)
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

          <div className="pt-5 border-t border-line flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-xs font-medium text-ink-muted">
              Takvimli programa çevir:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleDirectGoalModeFromFree('days')}
                className="min-h-[34px] rounded-lg border border-line-strong bg-surface-hover/55 dark:bg-surface-hover hover:border-primary px-3 py-1.5 text-xs font-semibold text-ink transition-colors whitespace-nowrap"
              >
                Gün Sayısına Bağla
              </button>
              <button
                type="button"
                onClick={() => handleDirectGoalModeFromFree('date')}
                className="min-h-[34px] rounded-lg border border-line-strong bg-surface-hover/55 dark:bg-surface-hover hover:border-primary px-3 py-1.5 text-xs font-semibold text-ink transition-colors whitespace-nowrap"
              >
                Hedef Tarih Belirle
              </button>
              <button
                type="button"
                onClick={() => handleDirectGoalModeFromFree('minutes')}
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

  const isWorkdaysActive = areStudyDaysEqual(draftPlan.studyDays, WEEKDAY_WORKDAYS);
  const isAllDaysActive = areStudyDaysEqual(draftPlan.studyDays, WEEKDAY_ALL);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
            Çalışma Çizelgesi
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Ayarlarını düzenleyip önizlemeyi gör; hazır olduğunda <strong className="font-semibold text-ink-body">Programı Uygula</strong> ile çizelgeyi güncelle.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasOverdue && onReplanOverdue && (
            <button
              type="button"
              onClick={onReplanOverdue}
              data-testid="schedule-replan-overdue-btn"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-warning-line bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning-ink hover:bg-warning-soft/80 transition-colors whitespace-nowrap"
            >
              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Gecikmişleri Bugüne Planla</span>
            </button>
          )}
          {hasOverrides && (
            <button
              type="button"
              onClick={onClearManualOverrides}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-body hover:bg-surface-hover transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Otomatik Sırala</span>
            </button>
          )}
          <div
            role="group"
            aria-label="Çizelge görünümü"
            className="inline-flex items-center gap-1 rounded-lg bg-surface-tint p-1"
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
                <button
                  type="button"
                  onClick={() => handleSelectDraftGoalMode('days')}
                  aria-pressed={draftGoalMode === 'days'}
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    draftGoalMode === 'days'
                      ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                      : 'text-ink-body dark:text-ink-muted hover:text-ink'
                  }`}
                >
                  Gün Sayısı
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectDraftGoalMode('date')}
                  aria-pressed={draftGoalMode === 'date'}
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    draftGoalMode === 'date'
                      ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                      : 'text-ink-body dark:text-ink-muted hover:text-ink'
                  }`}
                >
                  Hedef Tarih
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectDraftGoalMode('minutes')}
                  aria-pressed={draftGoalMode === 'minutes'}
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    draftGoalMode === 'minutes'
                      ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                      : 'text-ink-body dark:text-ink-muted hover:text-ink'
                  }`}
                >
                  Günlük Süre
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectDraftGoalMode('free')}
                  aria-pressed={draftGoalMode === 'free'}
                  className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    draftGoalMode === 'free'
                      ? 'bg-surface text-primary dark:text-accent shadow-xs font-semibold'
                      : 'text-ink-body dark:text-ink-muted hover:text-ink'
                  }`}
                >
                  Serbest
                </button>
              </div>
            </div>

            {draftGoalMode === 'days' && (
              <div className="space-y-2.5 pt-0.5">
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
                    patchDraftWithSyncedPace({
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
                      onClick={() =>
                        patchDraftWithSyncedPace({ goalMode: 'days', targetDays: preset })
                      }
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
                    value={draftTargetEndDate}
                    onChange={(e) => {
                      if (e.target.value) {
                        patchDraftWithSyncedPace({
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
                          patchDraftWithSyncedPace({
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
                    patchDraftWithSyncedPace({
                      goalMode: 'minutes',
                      dailyMinutes: Number(e.target.value),
                    })
                  }
                  className="w-full accent-primary cursor-pointer"
                />
                <div className="grid grid-cols-5 gap-1.5">
                  {DAILY_MINUTE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        patchDraftWithSyncedPace({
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
                Serbest Çalışma modunda günlük takvim ve bitiş tarihi uygulanmaz. Geçiş yapmak için <strong className="font-semibold text-ink">Programı Uygula</strong> düğmesine bas.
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
                {SPEED_OPTIONS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => patchDraftWithSyncedPace({ playbackSpeed: spd })}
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
                    onClick={() => patchDraftWithSyncedPace({ startDate: todayIso })}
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
                  if (e.target.value) patchDraftWithSyncedPace({ startDate: e.target.value });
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
                onClick={() => patchDraftWithSyncedPace({ studyDays: WEEKDAY_WORKDAYS })}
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
                onClick={() => patchDraftWithSyncedPace({ studyDays: WEEKDAY_ALL })}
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
            {WEEKDAY_ORDER.map((dayIdx) => {
              const active = draftPlan.studyDays.includes(dayIdx);
              return (
                <button
                  key={dayIdx}
                  type="button"
                  onClick={() => toggleDraftStudyDay(dayIdx)}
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
                  {previewPaceSummary.paceLabel}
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
                onClick={handleDiscardDraftPlan}
                data-testid="discard-schedule-btn"
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-xs font-medium text-ink-body hover:bg-surface-hover transition-colors whitespace-nowrap"
              >
                Vazgeç
              </button>
            )}

            <button
              type="button"
              onClick={handleApplyDraftPlan}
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

      {/* Schedule Days Output (Committed Schedule) */}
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
            const targetRefMins = Math.max(
              1,
              committedPaceSummary.avgMinutesPerDay || course.plan.dailyMinutes
            );
            const loadPct = Math.min(100, Math.round((plannedMins / targetRefMins) * 100));
            const hasSplitSegments = day.segments.some((s) => s.totalParts > 1);
            const unitLabel = hasSplitSegments ? 'bölüm' : 'video';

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
                  day.isToday ? 'border-primary' : 'border-line'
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
                      {day.completedCount}/{day.segments.length} {unitLabel}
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
                  {day.segments.map((seg) => {
                    const video = seg.video;
                    const segCompleted = isScheduledSegmentCompleted(seg);
                    const isSplit = seg.totalParts > 1;
                    const isPartialSingle =
                      !isSplit && seg.startSeconds > 0 && seg.rawSeconds < video.durationSeconds;
                    const firstUncompletedPart = firstUncompletedPartByVideo.get(video.id);
                    const canMoveSegment = isSplit
                      ? !segCompleted && firstUncompletedPart === seg.partIndex
                      : !segCompleted;
                    const moveDisabledReason = segCompleted
                      ? 'Tamamlanan bölüm taşınamaz'
                      : 'Bölünmüş videoyu taşımak için sıradaki ilk bölümü kullan';

                    return (
                      <li
                        key={`${day.date}:${video.id}:${seg.partIndex}`}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 hover:bg-surface-hover/55 dark:hover:bg-surface-hover/60 transition-colors"
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() =>
                              onToggleComplete(video.id, {
                                startSeconds: seg.startSeconds,
                                endSeconds: seg.endSeconds,
                                partIndex: seg.partIndex,
                                totalParts: seg.totalParts,
                              })
                            }
                            aria-pressed={segCompleted}
                            aria-label={
                              segCompleted
                                ? `"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} tamamlandı işaretini kaldır`
                                : `"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} bölümünü tamamlandı işaretle`
                            }
                            className="inline-flex h-8 w-8 -ml-1.5 shrink-0 items-center justify-center rounded-lg group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <span
                              className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors ${
                                segCompleted
                                  ? 'border-success bg-success text-white'
                                  : 'border-line-strong bg-surface dark:bg-surface-hover group-hover:border-primary'
                              }`}
                            >
                              {segCompleted && <Check className="h-3 w-3 stroke-[2.5]" />}
                            </span>
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <p
                                className={`text-sm font-medium truncate ${
                                  segCompleted
                                    ? 'line-through text-ink-muted dark:text-ink-muted/70'
                                    : 'text-ink'
                                }`}
                              >
                                {video.title}
                              </p>
                              {isSplit && (
                                <span className="inline-flex items-center rounded border border-primary/25 bg-primary-soft/65 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-primary dark:text-accent shrink-0">
                                  Bölüm {seg.partIndex}/{seg.totalParts}
                                </span>
                              )}
                            </div>

                            <div className="text-xs text-ink-muted font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                              {isSplit || isPartialSingle ? (
                                <>
                                  <span>
                                    {formatDurationClock(seg.startSeconds)} – {formatDurationClock(seg.endSeconds)}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {isSplit ? 'Bölüm:' : 'Kalan:'}{' '}
                                    {formatDurationTurkish(seg.effectiveSeconds)}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>Toplam: {formatDurationClock(video.durationSeconds)}</span>
                                </>
                              ) : (
                                <>
                                  <span>{formatDurationClock(video.durationSeconds)}</span>
                                  {(course.plan.playbackSpeed !== 1 || course.plan.bufferMinutesPerVideo > 0) && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>Plan: {formatDurationTurkish(seg.effectiveSeconds)}</span>
                                    </>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Interactive Rescheduling & Launch Controls */}
                        <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                          <button
                            type="button"
                            disabled={!canMoveSegment}
                            onClick={() => onMoveVideoToDate(video.id, addDaysIso(day.date, -1))}
                            aria-label={`"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} videosunu bir gün öne al`}
                            title={canMoveSegment ? 'Bir gün öne al' : moveDisabledReason}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-md border border-line-strong transition-colors ${
                              canMoveSegment
                                ? 'text-ink-body hover:bg-surface-hover'
                                : 'text-ink-muted/45 opacity-45 cursor-not-allowed'
                            }`}
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={!canMoveSegment}
                            onClick={() => onMoveVideoToDate(video.id, addDaysIso(day.date, 1))}
                            aria-label={`"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} videosunu bir gün ertele`}
                            title={canMoveSegment ? 'Bir gün ertele' : moveDisabledReason}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-md border border-line-strong transition-colors ${
                              canMoveSegment
                                ? 'text-ink-body hover:bg-surface-hover'
                                : 'text-ink-muted/45 opacity-45 cursor-not-allowed'
                            }`}
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenInStudio(
                                video.id,
                                isSplit
                                  ? seg.startSeconds
                                  : seg.startSeconds > 0
                                    ? seg.startSeconds
                                    : undefined
                              )
                            }
                            aria-label={`"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} videosunu çalışma ortamında aç`}
                            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-line-strong px-3 text-xs font-medium text-ink hover:border-primary hover:text-primary transition-colors whitespace-nowrap"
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
                day.isToday ? 'border-primary' : 'border-line'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-line">
                  <div>
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        day.isToday ? 'text-primary dark:text-accent font-semibold' : 'text-ink-muted'
                      }`}
                    >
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
                  {day.segments.map((seg) => {
                    const video = seg.video;
                    const segCompleted = isScheduledSegmentCompleted(seg);
                    const isSplit = seg.totalParts > 1;
                    const isPartialSingle =
                      !isSplit && seg.startSeconds > 0 && seg.rawSeconds < video.durationSeconds;
                    return (
                      <li
                        key={`${day.date}:${video.id}:${seg.partIndex}`}
                        className="flex items-start gap-1 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onToggleComplete(video.id, {
                              startSeconds: seg.startSeconds,
                              endSeconds: seg.endSeconds,
                              partIndex: seg.partIndex,
                              totalParts: seg.totalParts,
                            })
                          }
                          aria-pressed={segCompleted}
                          aria-label={`"${video.title}"${isSplit ? ` (${seg.partIndex}. bölüm)` : ''} durumunu değiştir`}
                          className="-ml-1.5 -mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <span
                            className={`inline-flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                              segCompleted
                                ? 'border-success bg-success text-white'
                                : 'border-line-strong group-hover:border-primary'
                            }`}
                          >
                            {segCompleted && <Check className="h-2.5 w-2.5 stroke-[2.5]" />}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenInStudio(
                              video.id,
                              isSplit
                                ? seg.startSeconds
                                : seg.startSeconds > 0
                                  ? seg.startSeconds
                                  : undefined
                            )
                          }
                          className={`flex-1 py-1 text-left leading-snug hover:text-primary transition-colors ${
                            segCompleted
                              ? 'line-through text-ink-muted dark:text-ink-muted/70'
                              : 'text-ink'
                          }`}
                        >
                          {video.title}
                          {isSplit && (
                            <span className="font-mono text-[11px] font-semibold text-primary dark:text-accent">
                              {' '}
                              · {seg.partIndex}/{seg.totalParts}
                            </span>
                          )}{' '}
                          <span className="font-mono text-xs text-ink-muted tabular-nums">
                            (
                            {isSplit || isPartialSingle
                              ? `${formatDurationClock(seg.startSeconds)}–${formatDurationClock(seg.endSeconds)}`
                              : formatDurationClock(video.durationSeconds)}
                            )
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="pt-2 border-t border-line flex items-center justify-between text-xs text-ink-muted font-mono tabular-nums">
                <span>
                  {day.completedCount}/{day.segments.length} tamamlandı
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

