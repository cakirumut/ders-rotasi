import React, { useCallback, useMemo, useState } from 'react';
import { CalendarClock, LocateFixed, RotateCcw } from 'lucide-react';
import type { CoursePlaylist, ScheduledDay, StudyPlanSettings } from '../types/study';
import { formatDurationTurkish } from '../utils/playlistParser';
import {
  hasOverdueScheduleVideos,
  type CheckedSegmentOverride,
  type ScheduleDailyLog,
} from '../utils/scheduler';
import {
  buildFirstUncompletedPartMap,
  filterScheduleDays,
  type ScheduleDayFilter,
} from '../utils/schedulePlanHelpers';
import type { VideoToggleSegment } from '../utils/videoProgress';
import { useTodayIso } from '../hooks/useTodayIso';
import { useSchedulePlanDraft } from '../hooks/useSchedulePlanDraft';
import { HeaderCourseSwitcher } from './HeaderCourseSwitcher';
import { ScheduleFreeModePanel } from './schedule/ScheduleFreeModePanel';
import { SchedulePlannerControls } from './schedule/SchedulePlannerControls';
import { ScheduleDaysList } from './schedule/ScheduleDaysList';

interface ScheduleViewProps {
  course: CoursePlaylist;
  courses: CoursePlaylist[];
  schedule: ScheduledDay[];
  dailyLog?: ScheduleDailyLog;
  checkedSegmentsToday?: CheckedSegmentOverride[];
  onSelectCourse: (courseId: string) => void;
  onUpdatePlan: (patch: Partial<StudyPlanSettings>, notifyMessage?: string) => void;
  onMoveVideoToDate: (videoId: string, newDateIso: string) => void;
  onClearVideoOverride?: (videoId: string) => void;
  onClearManualOverrides: () => void;
  onReplanOverdue?: () => void;
  onToggleComplete: (videoId: string, segment?: VideoToggleSegment) => void;
  onOpenInStudio: (videoId: string, startSeconds?: number) => void;
  onOpenVideos: () => void;
}

export const ScheduleView = React.memo(function ScheduleView({
  course,
  courses,
  schedule,
  dailyLog,
  checkedSegmentsToday,
  onSelectCourse,
  onUpdatePlan,
  onMoveVideoToDate,
  onClearVideoOverride,
  onClearManualOverrides,
  onReplanOverdue,
  onToggleComplete,
  onOpenInStudio,
  onOpenVideos,
}: ScheduleViewProps) {
  const [layoutMode, setLayoutMode] = useState<'list' | 'grid'>('list');
  const [dayFilter, setDayFilter] = useState<ScheduleDayFilter>('all');
  const todayIso = useTodayIso();

  const {
    draftPlan,
    justApplied,
    committedGoalMode,
    draftGoalMode,
    hasDirtyDraft,
    previewPaceSummary,
    committedSummary,
    previewSummary,
    remainingVideoCount,
    draftTargetDays,
    minTargetEndDate,
    draftTargetEndDate,
    clampedDraftDaily,
    patchDraftWithSyncedPace,
    handleSelectDraftGoalMode,
    handleDirectGoalModeFromFree,
    toggleDraftStudyDay,
    handleApplyDraftPlan,
    handleDiscardDraftPlan,
  } = useSchedulePlanDraft({
    course,
    schedule,
    todayIso,
    dailyLog,
    checkedSegmentsToday,
    onUpdatePlan,
  });

  const hasOverrides = Object.keys(course.manualDayOverrides || {}).length > 0;
  const hasOverdue = useMemo(() => hasOverdueScheduleVideos(schedule), [schedule]);
  const firstUncompletedPartByVideo = useMemo(
    () => buildFirstUncompletedPartMap(schedule),
    [schedule]
  );

  const dayNumberByDate = useMemo(() => {
    const map = new Map<string, number>();
    schedule.forEach((day, index) => {
      map.set(day.date, index + 1);
    });
    return map;
  }, [schedule]);

  const completedDaysCount = useMemo(
    () => schedule.filter((d) => d.isCompletedDay).length,
    [schedule]
  );
  const remainingDaysCount = schedule.length - completedDaysCount;
  const hasTodayInSchedule = useMemo(() => schedule.some((d) => d.isToday), [schedule]);

  const filteredSchedule = useMemo(
    () => filterScheduleDays(schedule, dayFilter),
    [schedule, dayFilter]
  );

  const handleJumpToToday = useCallback(() => {
    if (!hasTodayInSchedule) return;
    const todayCard = schedule.find((d) => d.isToday);
    if (!todayCard) return;
    const todayVisibleUnderFilter =
      dayFilter === 'all' ||
      (dayFilter === 'completed' ? todayCard.isCompletedDay : !todayCard.isCompletedDay);
    if (!todayVisibleUnderFilter) {
      setDayFilter('all');
    }
    window.requestAnimationFrame(() => {
      const el = document.querySelector(`[data-testid="schedule-day-${todayCard.date}"]`);
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }, [dayFilter, hasTodayInSchedule, schedule]);

  if (committedGoalMode === 'free') {
    return (
      <ScheduleFreeModePanel
        course={course}
        courses={courses}
        remainingEffectiveSeconds={committedSummary.remainingEffectiveSeconds}
        onSelectCourse={onSelectCourse}
        onOpenVideos={onOpenVideos}
        onSelectPlannedMode={handleDirectGoalModeFromFree}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
              Çalışma Çizelgesi
            </h1>
            <HeaderCourseSwitcher
              courses={courses}
              activeCourse={course}
              onSelectCourse={onSelectCourse}
            />
          </div>
          <p className="text-sm text-ink-muted mt-1">
            Yarım bıraktığın videoların izlediğin kısmı çizelgeye otomatik işlenir; ayarlarını düzenleyip{' '}
            <strong className="font-semibold text-ink-body">Programı Uygula</strong> ile güncelleyebilirsin.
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
              data-testid="schedule-layout-list"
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
              data-testid="schedule-layout-grid"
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

      <SchedulePlannerControls
        todayIso={todayIso}
        draftPlan={draftPlan}
        draftGoalMode={draftGoalMode}
        hasDirtyDraft={hasDirtyDraft}
        justApplied={justApplied}
        remainingVideoCount={remainingVideoCount}
        draftTargetDays={draftTargetDays}
        minTargetEndDate={minTargetEndDate}
        draftTargetEndDate={draftTargetEndDate}
        clampedDraftDaily={clampedDraftDaily}
        previewSummary={previewSummary}
        previewPaceLabel={previewPaceSummary.paceLabel}
        onPatchDraft={patchDraftWithSyncedPace}
        onSelectGoalMode={handleSelectDraftGoalMode}
        onToggleStudyDay={toggleDraftStudyDay}
        onApplyDraft={handleApplyDraftPlan}
        onDiscardDraft={handleDiscardDraftPlan}
      />

      {schedule.length > 0 && (
        <div
          data-testid="schedule-progress-bar-strip"
          className="rounded-xl border border-line bg-surface px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
        >
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-semibold text-ink">Genel İlerleme</span>
                <span className="font-mono font-semibold tabular-nums text-primary dark:text-accent">
                  %{committedSummary.watchedPercent}
                </span>
              </div>
              <div className="font-mono tabular-nums text-ink-muted flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>
                  {formatDurationTurkish(committedSummary.watchedEffectiveSeconds)} izlendi
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {committedSummary.remainingEffectiveSeconds > 0
                    ? `${formatDurationTurkish(committedSummary.remainingEffectiveSeconds)} kaldı`
                    : 'Tamamlandı'}
                </span>
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-line overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  committedSummary.watchedPercent === 100 ? 'bg-success' : 'bg-primary'
                }`}
                style={{ width: `${committedSummary.watchedPercent}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Gün filtresi"
              className="inline-flex items-center gap-1 rounded-lg bg-surface-tint p-1"
            >
              {(
                [
                  { id: 'all', label: 'Tümü', count: schedule.length },
                  { id: 'remaining', label: 'Kalan', count: remainingDaysCount },
                  { id: 'completed', label: 'Tamamlanan', count: completedDaysCount },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setDayFilter(item.id)}
                  aria-pressed={dayFilter === item.id}
                  data-testid={`schedule-filter-${item.id}`}
                  className={`min-h-[30px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                    dayFilter === item.id
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-body dark:text-ink-muted hover:text-ink'
                  }`}
                >
                  <span>{item.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                    {item.count}
                  </span>
                </button>
              ))}
            </div>

            {hasTodayInSchedule && (
              <button
                type="button"
                onClick={handleJumpToToday}
                data-testid="schedule-jump-today-btn"
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1 text-xs font-medium text-ink-body hover:border-primary hover:text-primary transition-colors whitespace-nowrap"
              >
                <LocateFixed className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Bugüne Git</span>
              </button>
            )}
          </div>
        </div>
      )}

      <ScheduleDaysList
        course={course}
        schedule={filteredSchedule}
        totalScheduleCount={schedule.length}
        dayFilter={dayFilter}
        dayNumberByDate={dayNumberByDate}
        layoutMode={layoutMode}
        firstUncompletedPartByVideo={firstUncompletedPartByVideo}
        onResetFilter={() => setDayFilter('all')}
        onMoveVideoToDate={onMoveVideoToDate}
        onClearVideoOverride={onClearVideoOverride}
        onToggleComplete={onToggleComplete}
        onOpenInStudio={onOpenInStudio}
      />
    </div>
  );
});
