import React, { useMemo, useState } from 'react';
import { CalendarClock, RotateCcw } from 'lucide-react';
import type { CoursePlaylist, ScheduledDay, StudyPlanSettings } from '../types/study';
import {
  hasOverdueScheduleVideos,
  type CheckedSegmentOverride,
  type ScheduleDailyLog,
} from '../utils/scheduler';
import { buildFirstUncompletedPartMap } from '../utils/schedulePlanHelpers';
import type { VideoToggleSegment } from '../utils/videoProgress';
import { useTodayIso } from '../hooks/useTodayIso';
import { useSchedulePlanDraft } from '../hooks/useSchedulePlanDraft';
import { ScheduleFreeModePanel } from './schedule/ScheduleFreeModePanel';
import { SchedulePlannerControls } from './schedule/SchedulePlannerControls';
import { ScheduleDaysList } from './schedule/ScheduleDaysList';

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
  const todayIso = useTodayIso();

  const {
    draftPlan,
    justApplied,
    committedGoalMode,
    draftGoalMode,
    hasDirtyDraft,
    committedPaceSummary,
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

  if (committedGoalMode === 'free') {
    return (
      <ScheduleFreeModePanel
        course={course}
        remainingEffectiveSeconds={committedSummary.remainingEffectiveSeconds}
        onOpenVideos={onOpenVideos}
        onSelectPlannedMode={handleDirectGoalModeFromFree}
      />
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
            Ayarlarını düzenleyip önizlemeyi gör; hazır olduğunda{' '}
            <strong className="font-semibold text-ink-body">Programı Uygula</strong> ile çizelgeyi güncelle.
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

      <ScheduleDaysList
        course={course}
        schedule={schedule}
        layoutMode={layoutMode}
        avgMinutesPerDay={committedPaceSummary.avgMinutesPerDay}
        firstUncompletedPartByVideo={firstUncompletedPartByVideo}
        onMoveVideoToDate={onMoveVideoToDate}
        onToggleComplete={onToggleComplete}
        onOpenInStudio={onOpenInStudio}
      />
    </div>
  );
});
