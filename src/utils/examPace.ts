import type { CoursePlaylist, ScheduledDay } from '../types/study';
import {
  calculateRequiredDailyMinutes,
  countStudyDaysBetween,
  formatTurkishShortDate,
  generateStudySchedule,
  getEffectiveVideoSeconds,
  getTodayIso,
  parseIsoDate,
} from './scheduler';

export type ExamPaceStatus = 'completed' | 'past' | 'today' | 'at_risk' | 'on_track';

export interface ExamPaceEvaluation {
  examDate: string;
  calendarDaysLeft: number;
  studyDaysUntilExam: number;
  remainingVideos: number;
  remainingEffectiveSeconds: number;
  estimatedFinishDate: string | null;
  daysBehind: number;
  requiredDailyMinutes: number;
  recommendedPlanDailyMinutes: number;
  canAdjustPlanToExam: boolean;
  status: ExamPaceStatus;
  headline: string;
  message: string;
}

export interface CourseExamPaceAlert {
  course: CoursePlaylist;
  evaluation: ExamPaceEvaluation;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function diffCalendarDaysIso(fromIso: string, toIso: string): number {
  const fromDt = parseIsoDate(fromIso);
  const toDt = parseIsoDate(toIso);
  return Math.round((toDt.getTime() - fromDt.getTime()) / 86_400_000);
}

export function evaluateCourseExamPace(
  course: CoursePlaylist,
  todayIso: string = getTodayIso(),
  precomputedSchedule?: ScheduledDay[]
): ExamPaceEvaluation | null {
  const examDate = course.plan.examDate;
  if (!examDate || !ISO_DATE_RE.test(examDate)) {
    return null;
  }

  const calendarDaysLeft = diffCalendarDaysIso(todayIso, examDate);
  const remaining = course.videos.filter((v) => !v.completed);
  const remainingVideos = remaining.length;
  const remainingEffectiveSeconds = remaining.reduce(
    (sum, v) => sum + getEffectiveVideoSeconds(v.durationSeconds, course.plan),
    0
  );

  const effectiveStart =
    course.plan.startDate && ISO_DATE_RE.test(course.plan.startDate) && course.plan.startDate > todayIso
      ? course.plan.startDate
      : todayIso;

  let studyDaysUntilExam = 0;
  if (examDate >= effectiveStart) {
    // Check whether at least one allowed study day exists in [effectiveStart, examDate]
    const allowed =
      course.plan.studyDays.length > 0
        ? new Set(course.plan.studyDays)
        : new Set([0, 1, 2, 3, 4, 5, 6]);
    let hasStudyDay = false;
    const maxSpan = Math.min(1460, Math.max(0, diffCalendarDaysIso(effectiveStart, examDate)) + 1);
    for (let i = 0; i < maxSpan; i += 1) {
      const d = new Date(parseIsoDate(effectiveStart).getTime() + i * 86_400_000);
      if (allowed.has(d.getDay())) {
        hasStudyDay = true;
        break;
      }
    }
    studyDaysUntilExam = hasStudyDay
      ? countStudyDaysBetween(effectiveStart, examDate, course.plan.studyDays)
      : 0;
  }

  if (remainingVideos === 0) {
    return {
      examDate,
      calendarDaysLeft,
      studyDaysUntilExam,
      remainingVideos: 0,
      remainingEffectiveSeconds: 0,
      estimatedFinishDate: null,
      daysBehind: 0,
      requiredDailyMinutes: 0,
      recommendedPlanDailyMinutes: course.plan.dailyMinutes,
      canAdjustPlanToExam: false,
      status: 'completed',
      headline: 'Sınava hazır',
      message: `${formatTurkishShortDate(examDate)} sınavı öncesi tüm videolar tamamlandı.`,
    };
  }

  const requiredDailyMinutes =
    studyDaysUntilExam > 0
      ? Math.max(1, Math.ceil(remainingEffectiveSeconds / 60 / studyDaysUntilExam))
      : Math.max(1, Math.ceil(remainingEffectiveSeconds / 60));

  const recommendedPlanDailyMinutes = calculateRequiredDailyMinutes(course, examDate, todayIso);
  const goalMode = course.plan.goalMode ?? 'minutes';

  let estimatedFinishDate: string | null = null;
  if (goalMode !== 'free') {
    const schedule = precomputedSchedule ?? generateStudySchedule(course, todayIso);
    const incompleteDays = schedule.filter((d) => !d.isCompletedDay);
    estimatedFinishDate =
      incompleteDays.length > 0
        ? incompleteDays[incompleteDays.length - 1].date
        : schedule.length > 0
          ? schedule[schedule.length - 1].date
          : null;
  }

  const daysBehind =
    estimatedFinishDate && estimatedFinishDate > examDate
      ? diffCalendarDaysIso(examDate, estimatedFinishDate)
      : 0;

  if (calendarDaysLeft < 0) {
    return {
      examDate,
      calendarDaysLeft,
      studyDaysUntilExam: 0,
      remainingVideos,
      remainingEffectiveSeconds,
      estimatedFinishDate,
      daysBehind: Math.abs(calendarDaysLeft),
      requiredDailyMinutes,
      recommendedPlanDailyMinutes,
      canAdjustPlanToExam: false,
      status: 'past',
      headline: 'Sınav tarihi geçti',
      message: `${formatTurkishShortDate(examDate)} tarihi geçti; hâlâ ${remainingVideos} tamamlanmamış video var.`,
    };
  }

  if (calendarDaysLeft === 0) {
    return {
      examDate,
      calendarDaysLeft: 0,
      studyDaysUntilExam,
      remainingVideos,
      remainingEffectiveSeconds,
      estimatedFinishDate,
      daysBehind,
      requiredDailyMinutes,
      recommendedPlanDailyMinutes,
      canAdjustPlanToExam: goalMode !== 'date' || course.plan.targetEndDate !== examDate,
      status: 'today',
      headline: 'Sınav bugün',
      message: `Sınav günü bugün; kalan ${remainingVideos} video (~${requiredDailyMinutes} dk) bulunuyor.`,
    };
  }

  if (studyDaysUntilExam === 0) {
    return {
      examDate,
      calendarDaysLeft,
      studyDaysUntilExam: 0,
      remainingVideos,
      remainingEffectiveSeconds,
      estimatedFinishDate,
      daysBehind: Math.max(1, daysBehind),
      requiredDailyMinutes,
      recommendedPlanDailyMinutes,
      canAdjustPlanToExam: false,
      status: 'at_risk',
      headline: `Sınava ${calendarDaysLeft} gün · Çalışma günü yok`,
      message: `Sınava ${calendarDaysLeft} gün kaldı ancak seçili çalışma günlerinizde uygun gün yok. Çalışma günlerini genişletin.`,
    };
  }

  if (goalMode === 'free') {
    const isHeavy = requiredDailyMinutes > 120;
    return {
      examDate,
      calendarDaysLeft,
      studyDaysUntilExam,
      remainingVideos,
      remainingEffectiveSeconds,
      estimatedFinishDate: null,
      daysBehind: 0,
      requiredDailyMinutes,
      recommendedPlanDailyMinutes,
      canAdjustPlanToExam: true,
      status: isHeavy ? 'at_risk' : 'on_track',
      headline: `Sınava ${calendarDaysLeft} gün kaldı`,
      message: `Serbest moddasınız; yetişmek için günde ~${requiredDailyMinutes} dk çalışma gerekir.`,
    };
  }

  if (daysBehind > 0) {
    return {
      examDate,
      calendarDaysLeft,
      studyDaysUntilExam,
      remainingVideos,
      remainingEffectiveSeconds,
      estimatedFinishDate,
      daysBehind,
      requiredDailyMinutes,
      recommendedPlanDailyMinutes,
      canAdjustPlanToExam: true,
      status: 'at_risk',
      headline: `Tempo uyarısı · ${daysBehind} gün geç`,
      message: `Sınava ${calendarDaysLeft} gün kaldı. Mevcut tempoyla bitiş ${formatTurkishShortDate(estimatedFinishDate!)} (${daysBehind} gün geç). Yetişmek için günde ~${requiredDailyMinutes} dk önerilir.`,
    };
  }

  return {
    examDate,
    calendarDaysLeft,
    studyDaysUntilExam,
    remainingVideos,
    remainingEffectiveSeconds,
    estimatedFinishDate,
    daysBehind: 0,
    requiredDailyMinutes,
    recommendedPlanDailyMinutes,
    canAdjustPlanToExam: false,
    status: 'on_track',
    headline: `Sınava ${calendarDaysLeft} gün · Tempo yeterli`,
    message: `${formatTurkishShortDate(examDate)} sınavı öncesi mevcut programla yetişiyor.`,
  };
}

const STATUS_PRIORITY: Record<ExamPaceStatus, number> = {
  today: 0,
  past: 1,
  at_risk: 2,
  on_track: 3,
  completed: 4,
};

export function collectExamPaceAlerts(
  courses: CoursePlaylist[],
  todayIso: string = getTodayIso()
): CourseExamPaceAlert[] {
  const alerts: CourseExamPaceAlert[] = [];
  for (const course of courses) {
    if (course.deletedAt) continue;
    const evaluation = evaluateCourseExamPace(course, todayIso);
    if (!evaluation) continue;
    alerts.push({ course, evaluation });
  }

  alerts.sort((a, b) => {
    const prio = STATUS_PRIORITY[a.evaluation.status] - STATUS_PRIORITY[b.evaluation.status];
    if (prio !== 0) return prio;
    return a.evaluation.examDate.localeCompare(b.evaluation.examDate);
  });

  return alerts;
}
