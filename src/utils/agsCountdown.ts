import type { CoursePlaylist } from '../types/study';
import {
  computeCourseMetrics,
  computeSchedulePaceSummary,
  generateStudySchedule,
  getTodayIso,
} from './scheduler';

export type AgsExamId = 'ags';

export interface AgsExamSession {
  id: AgsExamId;
  shortTitle: string;
  title: string;
  subtitle: string;
  targetIso: string;
  cycleStartIso: string;
  examDateIso: string;
  dateLabel: string;
  dayTimeLabel: string;
  examDurationNote: string;
  scopeSummary: string;
}

export interface AgsCalendarMilestone {
  id: string;
  label: string;
  dateText: string;
  detail: string;
  isoDate: string;
  endIsoDate?: string;
}

export interface CountdownParts {
  totalMs: number;
  isPassed: boolean;
  isExamDay: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalHours: number;
  approxWeeks: number;
  progressPercent: number;
}

export interface MilestoneCountdownInfo {
  status: 'upcoming' | 'active' | 'completed';
  daysRemaining: number | null;
  labelText: string;
}

export type CourseExamReadinessStatus =
  | 'completed'
  | 'on-track'
  | 'tight'
  | 'late'
  | 'unscheduled';

export interface AgsCourseReadinessItem {
  course: CoursePlaylist;
  totalVideos: number;
  completedVideos: number;
  remainingVideos: number;
  completionPercent: number;
  remainingEffectiveSeconds: number;
  estimatedFinishDate: string | null;
  paceLabel: string;
  daysBeforeExam: number | null;
  status: CourseExamReadinessStatus;
}

export interface AgsCourseReadinessSummary {
  examDateIso: string;
  daysUntilExam: number;
  totalPlannedCount: number;
  completedPlannedCount: number;
  onTrackCount: number;
  tightCount: number;
  lateCount: number;
  freeCourseCount: number;
  totalRemainingEffectiveSeconds: number;
  requiredDailyMinutes: number;
  items: AgsCourseReadinessItem[];
}

export const AGS_EXAM_DATE_ISO = '2027-05-08';

export const AGS_EXAM_SESSIONS: Record<AgsExamId, AgsExamSession> = {
  ags: {
    id: 'ags',
    shortTitle: 'MEB-AGS',
    title: 'MEB-AGS 2027',
    subtitle: 'Millî Eğitim Bakanlığı Akademi Giriş Sınavı',
    targetIso: '2027-05-08T10:15:00+03:00',
    cycleStartIso: '2026-07-26T10:15:00+03:00',
    examDateIso: AGS_EXAM_DATE_ISO,
    dateLabel: '8 Mayıs 2027',
    dayTimeLabel: 'Cumartesi · Saat 10:15',
    examDurationNote: 'Tüm öğretmen adayları için temel oturum',
    scopeSummary:
      'Türkçe, Matematik, Tarih, Coğrafya, Eğitimin Temelleri ve Türk Millî Eğitim Sistemi ile mevzuat alanlarından oluşur.',
  },
};

export const AGS_EXAM_SESSION = AGS_EXAM_SESSIONS.ags;

export const AGS_2027_MILESTONES: AgsCalendarMilestone[] = [
  {
    id: 'applications',
    label: 'Sınav Başvuruları',
    dateText: '19 – 29 Mart 2027',
    detail: 'ÖSYM AİS üzerinden resmî başvuru dönemi',
    isoDate: '2027-03-19T00:00:00+03:00',
    endIsoDate: '2027-03-29T23:59:59+03:00',
  },
  {
    id: 'late-application',
    label: 'Geç Başvuru Günü',
    dateText: '6 Nisan 2027',
    detail: 'Tek günlük geç başvuru hakkı',
    isoDate: '2027-04-06T00:00:00+03:00',
    endIsoDate: '2027-04-06T23:59:59+03:00',
  },
  {
    id: 'ags-exam',
    label: 'MEB-AGS Sınav Günü',
    dateText: '8 Mayıs 2027 · 10:15',
    detail: 'Cumartesi sabah oturumu',
    isoDate: '2027-05-08T10:15:00+03:00',
  },
  {
    id: 'results',
    label: 'Sonuçların Açıklanması',
    dateText: '11 Haziran 2027',
    detail: 'ÖSYM sonuç açıklama tarihi',
    isoDate: '2027-06-11T10:00:00+03:00',
  },
];

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function getIstanbulYmd(ms: number): string {
  // Format in fixed UTC+3 (Turkey does not observe DST)
  const trDate = new Date(ms + 3 * MS_PER_HOUR);
  const year = trDate.getUTCFullYear();
  const month = String(trDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(trDate.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function diffYmdCalendarDays(fromYmd: string, toYmd: string): number {
  const [fy, fm, fd] = fromYmd.split('-').map(Number);
  const [ty, tm, td] = toYmd.split('-').map(Number);
  const fromUtc = Date.UTC(fy, (fm || 1) - 1, fd || 1);
  const toUtc = Date.UTC(ty, (tm || 1) - 1, td || 1);
  return Math.round((toUtc - fromUtc) / MS_PER_DAY);
}

export function computeCountdownParts(
  targetIso: string,
  nowMs: number = Date.now(),
  cycleStartIso?: string
): CountdownParts {
  const targetMs = Date.parse(targetIso);
  if (!Number.isFinite(targetMs)) {
    return {
      totalMs: 0,
      isPassed: true,
      isExamDay: false,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalHours: 0,
      approxWeeks: 0,
      progressPercent: 100,
    };
  }

  const diffMs = targetMs - nowMs;
  const isExamDay = getIstanbulYmd(targetMs) === getIstanbulYmd(nowMs);

  let progressPercent = 0;
  if (cycleStartIso) {
    const startMs = Date.parse(cycleStartIso);
    if (Number.isFinite(startMs) && targetMs > startMs) {
      const ratio = ((nowMs - startMs) / (targetMs - startMs)) * 100;
      progressPercent = Math.min(100, Math.max(0, Math.round(ratio)));
    }
  }

  if (diffMs <= 0) {
    return {
      totalMs: 0,
      isPassed: true,
      isExamDay,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalHours: 0,
      approxWeeks: 0,
      progressPercent: 100,
    };
  }

  const days = Math.floor(diffMs / MS_PER_DAY);
  const hours = Math.floor((diffMs % MS_PER_DAY) / MS_PER_HOUR);
  const minutes = Math.floor((diffMs % MS_PER_HOUR) / MS_PER_MINUTE);
  const seconds = Math.floor((diffMs % MS_PER_MINUTE) / MS_PER_SECOND);
  const totalHours = Math.floor(diffMs / MS_PER_HOUR);
  const approxWeeks = Math.max(0, Math.round(diffMs / (7 * MS_PER_DAY)));

  return {
    totalMs: diffMs,
    isPassed: false,
    isExamDay,
    days,
    hours,
    minutes,
    seconds,
    totalHours,
    approxWeeks,
    progressPercent,
  };
}

export function padCountdownValue(value: number, minDigits = 2): string {
  return String(Math.max(0, Math.floor(value))).padStart(minDigits, '0');
}

export function formatRemainingSummaryTurkish(
  session: AgsExamSession,
  parts: CountdownParts
): string {
  if (parts.isPassed) {
    return parts.isExamDay
      ? `${session.shortTitle} sınav saati geldi. Başarılar dileriz.`
      : `${session.title} oturumu tamamlandı.`;
  }
  if (parts.days === 0) {
    return `${session.shortTitle} sınavına ${parts.hours} saat ${parts.minutes} dakika kaldı.`;
  }
  const weekPart = parts.approxWeeks >= 1 ? ` (yaklaşık ${parts.approxWeeks} hafta)` : '';
  return `${session.shortTitle} sınavına ${parts.days} gün ${parts.hours} saat${weekPart} kaldı.`;
}

export function getMilestoneStatus(
  milestone: AgsCalendarMilestone,
  nowMs: number = Date.now()
): 'upcoming' | 'active' | 'completed' {
  const startMs = Date.parse(milestone.isoDate);
  const endMs = milestone.endIsoDate ? Date.parse(milestone.endIsoDate) : startMs;
  if (!Number.isFinite(startMs)) return 'upcoming';
  if (nowMs < startMs) return 'upcoming';
  if (Number.isFinite(endMs) && nowMs <= endMs) return 'active';
  return 'completed';
}

export function getMilestoneCountdownInfo(
  milestone: AgsCalendarMilestone,
  nowMs: number = Date.now()
): MilestoneCountdownInfo {
  const status = getMilestoneStatus(milestone, nowMs);
  const nowYmd = getIstanbulYmd(nowMs);

  if (status === 'completed') {
    return {
      status,
      daysRemaining: null,
      labelText: 'Tamamlandı',
    };
  }

  if (status === 'active') {
    const endMs = milestone.endIsoDate ? Date.parse(milestone.endIsoDate) : Date.parse(milestone.isoDate);
    const daysLeft = Number.isFinite(endMs) ? Math.max(0, diffYmdCalendarDays(nowYmd, getIstanbulYmd(endMs))) : 0;
    return {
      status,
      daysRemaining: daysLeft,
      labelText: daysLeft === 0 ? 'Bugün son gün' : `Devam ediyor · son ${daysLeft} gün`,
    };
  }

  const startMs = Date.parse(milestone.isoDate);
  const daysUntil = Number.isFinite(startMs)
    ? Math.max(0, diffYmdCalendarDays(nowYmd, getIstanbulYmd(startMs)))
    : 0;
  return {
    status,
    daysRemaining: daysUntil,
    labelText: daysUntil === 0 ? 'Bugün' : `${daysUntil} gün kaldı`,
  };
}

const READINESS_SORT_ORDER: Record<CourseExamReadinessStatus, number> = {
  late: 0,
  tight: 1,
  unscheduled: 2,
  'on-track': 3,
  completed: 4,
};

export function buildAgsCourseReadinessSummary(
  courses: CoursePlaylist[],
  examDateIso: string = AGS_EXAM_DATE_ISO,
  todayIso: string = getTodayIso()
): AgsCourseReadinessSummary {
  const activeCourses = courses.filter((c) => !c.deletedAt);
  const freeCourseCount = activeCourses.filter(
    (c) => (c.plan.goalMode ?? 'minutes') === 'free'
  ).length;
  const plannedCourses = activeCourses.filter(
    (c) => (c.plan.goalMode ?? 'minutes') !== 'free'
  );

  const items: AgsCourseReadinessItem[] = plannedCourses.map((course) => {
    const schedule = generateStudySchedule(course, todayIso);
    const metrics = computeCourseMetrics(course, schedule, todayIso);
    const pace = computeSchedulePaceSummary(course, schedule);

    const isCompleted = metrics.totalVideos > 0 && metrics.remainingVideos === 0;
    const daysBeforeExam = metrics.estimatedFinishDate
      ? diffYmdCalendarDays(metrics.estimatedFinishDate, examDateIso)
      : null;

    let status: CourseExamReadinessStatus;
    if (isCompleted) {
      status = 'completed';
    } else if (daysBeforeExam === null) {
      status = 'unscheduled';
    } else if (daysBeforeExam < 0) {
      status = 'late';
    } else if (daysBeforeExam <= 7) {
      status = 'tight';
    } else {
      status = 'on-track';
    }

    return {
      course,
      totalVideos: metrics.totalVideos,
      completedVideos: metrics.completedVideos,
      remainingVideos: metrics.remainingVideos,
      completionPercent: metrics.completionPercent,
      remainingEffectiveSeconds: metrics.effectiveRemainingSeconds,
      estimatedFinishDate: metrics.estimatedFinishDate,
      paceLabel: pace.paceLabel,
      daysBeforeExam,
      status,
    };
  });

  items.sort((a, b) => {
    const orderDiff = READINESS_SORT_ORDER[a.status] - READINESS_SORT_ORDER[b.status];
    if (orderDiff !== 0) return orderDiff;
    if (a.estimatedFinishDate && b.estimatedFinishDate) {
      return a.estimatedFinishDate.localeCompare(b.estimatedFinishDate);
    }
    return 0;
  });

  const daysUntilExam = Math.max(0, diffYmdCalendarDays(todayIso, examDateIso));
  let completedPlannedCount = 0;
  let onTrackCount = 0;
  let tightCount = 0;
  let lateCount = 0;
  let totalRemainingEffectiveSeconds = 0;

  for (const item of items) {
    totalRemainingEffectiveSeconds += item.remainingEffectiveSeconds;
    if (item.status === 'completed') completedPlannedCount++;
    else if (item.status === 'on-track') onTrackCount++;
    else if (item.status === 'tight') tightCount++;
    else if (item.status === 'late') lateCount++;
  }

  const requiredDailyMinutes =
    daysUntilExam > 0 && totalRemainingEffectiveSeconds > 0
      ? Math.max(1, Math.ceil(totalRemainingEffectiveSeconds / 60 / daysUntilExam))
      : 0;

  return {
    examDateIso,
    daysUntilExam,
    totalPlannedCount: items.length,
    completedPlannedCount,
    onTrackCount,
    tightCount,
    lateCount,
    freeCourseCount,
    totalRemainingEffectiveSeconds,
    requiredDailyMinutes,
    items,
  };
}
