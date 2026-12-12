import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CoursePlaylist, ScheduledDay, StudyGoalMode, StudyPlanSettings } from '../types/study';
import {
  DEFAULT_TARGET_DAYS,
  MAX_DAILY_MINUTES,
  MIN_DAILY_MINUTES,
  addDaysIso,
  computeSchedulePaceSummary,
  computeSuggestedTargetDays,
  generateStudySchedule,
  type CheckedSegmentOverride,
  type ScheduleDailyLog,
} from '../utils/scheduler';
import {
  areStudyPlansEqual,
  cloneStudyPlan,
  computeScheduleSummary,
} from '../utils/schedulePlanHelpers';

interface UseSchedulePlanDraftParams {
  course: CoursePlaylist;
  schedule: ScheduledDay[];
  todayIso: string;
  dailyLog?: ScheduleDailyLog;
  checkedSegmentsToday?: CheckedSegmentOverride[];
  onUpdatePlan: (patch: Partial<StudyPlanSettings>, notifyMessage?: string) => void;
}

export function useSchedulePlanDraft({
  course,
  schedule,
  todayIso,
  dailyLog,
  checkedSegmentsToday,
  onUpdatePlan,
}: UseSchedulePlanDraftParams) {
  const [draftPlan, setDraftPlan] = useState<StudyPlanSettings>(() => cloneStudyPlan(course.plan));
  const [justApplied, setJustApplied] = useState(false);

  const prevCourseIdRef = useRef(course.id);
  const prevCommittedPlanRef = useRef<StudyPlanSettings>(course.plan);
  const applyTimerRef = useRef<number | null>(null);

  const clearApplyTimer = useCallback(() => {
    if (applyTimerRef.current !== null) {
      window.clearTimeout(applyTimerRef.current);
      applyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const courseChanged = prevCourseIdRef.current !== course.id;
    const planChanged = !areStudyPlansEqual(prevCommittedPlanRef.current, course.plan);
    if (courseChanged || planChanged) {
      prevCourseIdRef.current = course.id;
      prevCommittedPlanRef.current = course.plan;
      setDraftPlan(cloneStudyPlan(course.plan));
      if (courseChanged) {
        clearApplyTimer();
        setJustApplied(false);
      }
    }
  }, [course.id, course.plan, clearApplyTimer]);

  useEffect(() => {
    return () => {
      clearApplyTimer();
    };
  }, [clearApplyTimer]);

  const committedGoalMode: StudyGoalMode = course.plan.goalMode ?? 'minutes';
  const hasDirtyDraft = useMemo(
    () => !areStudyPlansEqual(draftPlan, course.plan),
    [draftPlan, course.plan]
  );

  const committedPaceSummary = useMemo(
    () => computeSchedulePaceSummary(course, schedule),
    [course, schedule]
  );

  const previewCourse = useMemo(() => ({ ...course, plan: draftPlan }), [course, draftPlan]);

  const scheduleOptions = useMemo(
    () => (dailyLog || checkedSegmentsToday ? { dailyLog, checkedSegmentsToday } : undefined),
    [dailyLog, checkedSegmentsToday]
  );

  const previewSchedule = useMemo(
    () =>
      hasDirtyDraft ? generateStudySchedule(previewCourse, todayIso, scheduleOptions) : schedule,
    [hasDirtyDraft, previewCourse, schedule, todayIso, scheduleOptions]
  );

  const previewPaceSummary = useMemo(
    () =>
      hasDirtyDraft
        ? computeSchedulePaceSummary(previewCourse, previewSchedule)
        : committedPaceSummary,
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

  const draftGoalMode: StudyGoalMode = draftPlan.goalMode ?? 'minutes';
  const remainingVideoCount = previewSummary.remainingVideoCount;

  const draftTargetDays = Math.max(
    1,
    Math.min(365, draftPlan.targetDays ?? computeSuggestedTargetDays(course.videos, draftPlan))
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

  const patchDraftWithSyncedPace = useCallback(
    (patch: Partial<StudyPlanSettings>) => {
      clearApplyTimer();
      setJustApplied(false);
      setDraftPlan((prev) => {
        const nextPlan: StudyPlanSettings = { ...prev, ...patch };
        if (patch.studyDays) {
          nextPlan.studyDays = [...patch.studyDays].sort((a, b) => a - b);
        }
        return nextPlan;
      });
    },
    [clearApplyTimer]
  );

  const handleSelectDraftGoalMode = useCallback(
    (nextMode: StudyGoalMode) => {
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
    },
    [
      draftGoalMode,
      draftTargetDays,
      draftTargetEndDate,
      previewPaceSummary.avgMinutesPerDay,
      clampedDraftDaily,
      patchDraftWithSyncedPace,
    ]
  );

  const handleDirectGoalModeFromFree = useCallback(
    (nextMode: Exclude<StudyGoalMode, 'free'>) => {
      const patch: Partial<StudyPlanSettings> =
        nextMode === 'days'
          ? { goalMode: 'days', targetDays: draftTargetDays }
          : nextMode === 'date'
            ? { goalMode: 'date', targetEndDate: draftTargetEndDate }
            : {
                goalMode: 'minutes',
                dailyMinutes: Math.max(
                  MIN_DAILY_MINUTES,
                  Math.min(
                    MAX_DAILY_MINUTES,
                    committedPaceSummary.avgMinutesPerDay || clampedDraftDaily
                  )
                ),
              };
      const nextPlan: StudyPlanSettings = { ...course.plan, ...patch };
      if (nextMode === 'days' || nextMode === 'date') {
        const nextSchedule = generateStudySchedule(
          { ...course, plan: nextPlan },
          todayIso,
          scheduleOptions
        );
        const nextPace = computeSchedulePaceSummary({ ...course, plan: nextPlan }, nextSchedule);
        if (nextPace.avgMinutesPerDay > 0) {
          patch.dailyMinutes = Math.max(15, Math.min(600, nextPace.avgMinutesPerDay));
        }
      }
      onUpdatePlan(patch, 'Programınız uygulandı.');
    },
    [
      course,
      todayIso,
      scheduleOptions,
      draftTargetDays,
      draftTargetEndDate,
      committedPaceSummary.avgMinutesPerDay,
      clampedDraftDaily,
      onUpdatePlan,
    ]
  );

  const toggleDraftStudyDay = useCallback(
    (dayIndex: number) => {
      const exists = draftPlan.studyDays.includes(dayIndex);
      if (exists && draftPlan.studyDays.length === 1) {
        return; // Always keep at least 1 study day active
      }
      const next = exists
        ? draftPlan.studyDays.filter((d) => d !== dayIndex)
        : [...draftPlan.studyDays, dayIndex].sort((a, b) => a - b);
      patchDraftWithSyncedPace({ studyDays: next });
    },
    [draftPlan.studyDays, patchDraftWithSyncedPace]
  );

  const handleApplyDraftPlan = useCallback(() => {
    if (hasDirtyDraft) {
      const syncedDailyMinutes =
        (draftGoalMode === 'days' || draftGoalMode === 'date') &&
        previewPaceSummary.avgMinutesPerDay > 0
          ? Math.max(15, Math.min(600, previewPaceSummary.avgMinutesPerDay))
          : draftPlan.dailyMinutes;
      onUpdatePlan(
        {
          ...draftPlan,
          dailyMinutes: syncedDailyMinutes,
          studyDays: [...draftPlan.studyDays],
        },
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
  }, [
    hasDirtyDraft,
    draftGoalMode,
    previewPaceSummary.avgMinutesPerDay,
    draftPlan,
    course.plan,
    onUpdatePlan,
    clearApplyTimer,
  ]);

  const handleDiscardDraftPlan = useCallback(() => {
    clearApplyTimer();
    setDraftPlan(cloneStudyPlan(course.plan));
    setJustApplied(false);
  }, [clearApplyTimer, course.plan]);

  return {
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
  };
}
