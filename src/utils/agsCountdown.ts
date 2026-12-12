import type { CoursePlaylist, ExamTarget } from '../types/study';
import {
  addDaysIso,
  computeCourseMetrics,
  computeSchedulePaceSummary,
  generateStudySchedule,
  getTodayIso,
  parseIsoDate,
} from './scheduler';

type AgsExamId = 'ags';

interface AgsExamSession {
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

interface AgsCalendarMilestone {
  id: string;
  label: string;
  dateText: string;
  detail: string;
  isoDate: string;
  endIsoDate?: string;
}

interface CountdownParts {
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

interface MilestoneCountdownInfo {
  status: 'upcoming' | 'active' | 'completed';
  daysRemaining: number | null;
  labelText: string;
}

type CourseExamReadinessStatus =
  | 'completed'
  | 'on-track'
  | 'tight'
  | 'late'
  | 'unscheduled';

interface AgsCourseReadinessItem {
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

interface AgsCourseReadinessSummary {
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

// ============================================================================
// Customizable Exam & Goal Targets
// ============================================================================

export const MAX_EXAM_TARGETS = 12;

export const DEFAULT_AGS_EXAM_TARGET: ExamTarget = {
  id: 'meb-ags-2027',
  title: 'MEB-AGS 2027',
  subtitle: 'Millî Eğitim Bakanlığı Akademi Giriş Sınavı',
  targetDate: AGS_EXAM_DATE_ISO,
  targetTime: '10:15',
  startDate: '2026-07-26',
  presetKey: 'ags-2027',
};

export interface ExamTargetPreset {
  key: string;
  label: string;
  title: string;
  subtitle: string;
  defaultTime: string;
  suggestedOffsetDays: number;
  fixedDate?: string;
  fixedStartDate?: string;
  presetKey?: 'ags-2027';
}

export const EXAM_TARGET_PRESETS: ExamTargetPreset[] = [
  {
    key: 'yks',
    label: 'YKS',
    title: 'YKS (TYT / AYT)',
    subtitle: 'Yükseköğretim Kurumları Sınavı',
    defaultTime: '10:15',
    suggestedOffsetDays: 180,
  },
  {
    key: 'kpss',
    label: 'KPSS',
    title: 'KPSS Lisans',
    subtitle: 'Genel Yetenek · Genel Kültür',
    defaultTime: '10:15',
    suggestedOffsetDays: 150,
  },
  {
    key: 'ales',
    label: 'ALES / DGS',
    title: 'ALES',
    subtitle: 'Akademik Personel ve Lisansüstü Eğitimi Giriş Sınavı',
    defaultTime: '10:15',
    suggestedOffsetDays: 90,
  },
  {
    key: 'vize',
    label: 'Vize / Final',
    title: 'Vize Haftası',
    subtitle: 'Dönem içi sınav haftası hazırlığı',
    defaultTime: '09:00',
    suggestedOffsetDays: 30,
  },
  {
    key: 'deneme',
    label: 'Deneme Sınavı',
    title: 'Türkiye Geneli Deneme',
    subtitle: 'Konu eksiği ve tempo kontrol hedefi',
    defaultTime: '10:00',
    suggestedOffsetDays: 14,
  },
  {
    key: 'ags-2027',
    label: 'MEB-AGS 2027',
    title: 'MEB-AGS 2027',
    subtitle: 'Millî Eğitim Bakanlığı Akademi Giriş Sınavı',
    defaultTime: '10:15',
    suggestedOffsetDays: 150,
    fixedDate: AGS_EXAM_DATE_ISO,
    fixedStartDate: '2026-07-26',
    presetKey: 'ags-2027',
  },
];

const ISO_YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const HH_MM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const TARGET_ID_RE = /^[a-zA-Z0-9_\-]+$/;

const TURKISH_WEEKDAY_NAMES = [
  'Pazar',
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
] as const;

const TURKISH_MONTH_FULL_NAMES = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
] as const;

function formatTurkishDayMonthYear(iso: string): string {
  const dt = parseIsoDate(iso);
  return `${dt.getDate()} ${TURKISH_MONTH_FULL_NAMES[dt.getMonth()]} ${dt.getFullYear()}`;
}

export function sanitizeExamTargetId(raw: unknown, fallback = 'target-1'): string {
  if (typeof raw === 'string') {
    const cleaned = raw
      .trim()
      .replace(/[^a-zA-Z0-9_\-]/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 64);
    if (cleaned.length >= 1 && TARGET_ID_RE.test(cleaned)) {
      return cleaned;
    }
  }
  return fallback;
}

export function sanitizeExamTarget(raw: unknown, idx: number): ExamTarget | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 80) : '';
  const targetDate = typeof obj.targetDate === 'string' ? obj.targetDate.trim() : '';
  if (!title || !ISO_YMD_RE.test(targetDate)) return null;

  const subtitle =
    typeof obj.subtitle === 'string' && obj.subtitle.trim()
      ? obj.subtitle.trim().slice(0, 140)
      : undefined;

  const targetTime =
    typeof obj.targetTime === 'string' && HH_MM_RE.test(obj.targetTime.trim())
      ? obj.targetTime.trim()
      : '10:00';

  const startDate =
    typeof obj.startDate === 'string' && ISO_YMD_RE.test(obj.startDate.trim())
      ? obj.startDate.trim()
      : undefined;

  const presetKey = obj.presetKey === 'ags-2027' ? 'ags-2027' : undefined;

  return {
    id: sanitizeExamTargetId(obj.id, `target-${idx + 1}`),
    title,
    ...(subtitle ? { subtitle } : {}),
    targetDate,
    targetTime,
    ...(startDate ? { startDate } : {}),
    ...(presetKey ? { presetKey } : {}),
  };
}

export function sanitizeExamTargets(raw: unknown): ExamTarget[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seenIds = new Set<string>();
  const out: ExamTarget[] = [];

  for (let i = 0; i < raw.length; i += 1) {
    if (out.length >= MAX_EXAM_TARGETS) break;
    const item = sanitizeExamTarget(raw[i], i);
    if (!item) continue;
    let uniqueId = item.id;
    let suffix = 2;
    while (seenIds.has(uniqueId)) {
      uniqueId = `${item.id.slice(0, 56)}-${suffix}`;
      suffix += 1;
    }
    seenIds.add(uniqueId);
    out.push(uniqueId === item.id ? item : { ...item, id: uniqueId });
  }

  return out.length > 0 ? out : undefined;
}

/**
 * Resolves the active exam target list, falling back to the default MEB-AGS 2027 target
 * whenever the user has not customized targets yet.
 */
export function resolveExamTargets(targets?: ExamTarget[] | null): ExamTarget[] {
  const sanitized = sanitizeExamTargets(targets);
  if (sanitized && sanitized.length > 0) return sanitized;
  return [{ ...DEFAULT_AGS_EXAM_TARGET }];
}

export interface ResolvedExamTargetSession {
  target: ExamTarget;
  session: AgsExamSession;
  cycleStartLabel: string;
  daysDialMax: number;
  showOfficialAgsMilestones: boolean;
}

export function resolveExamTargetSession(target: ExamTarget): ResolvedExamTargetSession {
  const isOfficialAgs =
    target.presetKey === 'ags-2027' && target.targetDate === AGS_EXAM_DATE_ISO;

  if (isOfficialAgs) {
    return {
      target,
      session: {
        ...AGS_EXAM_SESSION,
        title: target.title,
        shortTitle: target.title,
        subtitle: target.subtitle || AGS_EXAM_SESSION.subtitle,
      },
      cycleStartLabel: '26 Temmuz 2026 (Önceki AGS)',
      daysDialMax: 290,
      showOfficialAgsMilestones: true,
    };
  }

  const time = target.targetTime && HH_MM_RE.test(target.targetTime) ? target.targetTime : '10:00';
  const targetIso = `${target.targetDate}T${time}:00+03:00`;
  const effectiveStartDate =
    target.startDate && ISO_YMD_RE.test(target.startDate) && target.startDate < target.targetDate
      ? target.startDate
      : addDaysIso(target.targetDate, -180);
  const cycleStartIso = `${effectiveStartDate}T00:00:00+03:00`;

  const parsedTarget = parseIsoDate(target.targetDate);
  const weekday = TURKISH_WEEKDAY_NAMES[parsedTarget.getDay()] ?? '';
  const dateLabel = formatTurkishDayMonthYear(target.targetDate);
  const dayTimeLabel = weekday ? `${weekday} · Saat ${time}` : `Saat ${time}`;
  const totalCycleDays = Math.max(14, diffYmdCalendarDays(effectiveStartDate, target.targetDate));

  return {
    target,
    session: {
      id: 'ags',
      shortTitle: target.title,
      title: target.title,
      subtitle: target.subtitle || 'Kişisel sınav ve çalışma hedefi',
      targetIso,
      cycleStartIso,
      examDateIso: target.targetDate,
      dateLabel,
      dayTimeLabel,
      examDurationNote: 'Kişisel sınav ve hedef tarih geri sayımı.',
      scopeSummary: target.subtitle || 'Kişisel sınav ve çalışma hedefi takibi.',
    },
    cycleStartLabel: `${formatTurkishDayMonthYear(effectiveStartDate)} (Başlangıç)`,
    daysDialMax: Math.min(365, Math.max(30, totalCycleDays)),
    showOfficialAgsMilestones: false,
  };
}

export function formatTargetRemainingSummaryTurkish(
  title: string,
  parts: CountdownParts
): string {
  if (parts.isPassed) {
    return parts.isExamDay
      ? `${title} zamanı geldi. Başarılar dileriz.`
      : `${title} hedef tarihi geçti.`;
  }
  if (parts.days === 0) {
    return `${title} için ${parts.hours} saat ${parts.minutes} dakika kaldı.`;
  }
  const weekPart = parts.approxWeeks >= 1 ? ` (yaklaşık ${parts.approxWeeks} hafta)` : '';
  return `${title} için ${parts.days} gün ${parts.hours} saat${weekPart} kaldı.`;
}

export function getNearestUpcomingTarget(
  targets: ExamTarget[],
  nowMs: number = Date.now()
): { target: ExamTarget; daysLeft: number | null } {
  const list = resolveExamTargets(targets);
  let nearestUpcoming: { target: ExamTarget; daysLeft: number; totalMs: number } | null = null;

  for (const target of list) {
    const resolved = resolveExamTargetSession(target);
    const parts = computeCountdownParts(
      resolved.session.targetIso,
      nowMs,
      resolved.session.cycleStartIso
    );
    if (!parts.isPassed) {
      if (!nearestUpcoming || parts.totalMs < nearestUpcoming.totalMs) {
        nearestUpcoming = { target, daysLeft: parts.days, totalMs: parts.totalMs };
      }
    }
  }

  if (nearestUpcoming) {
    return { target: nearestUpcoming.target, daysLeft: nearestUpcoming.daysLeft };
  }
  return { target: list[0], daysLeft: null };
}

export function createCustomExamTargetId(existingIds: string[]): string {
  const used = new Set(existingIds);
  const stamp = Date.now().toString(36);
  let candidate = `target-${stamp}`;
  let idx = 2;
  while (used.has(candidate)) {
    candidate = `target-${stamp}-${idx}`;
    idx += 1;
  }
  return candidate;
}

