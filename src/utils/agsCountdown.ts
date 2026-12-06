export type AgsExamId = 'ags' | 'oabt';

export interface AgsExamSession {
  id: AgsExamId;
  shortTitle: string;
  title: string;
  subtitle: string;
  targetIso: string;
  cycleStartIso: string;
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

export const AGS_EXAM_SESSIONS: Record<AgsExamId, AgsExamSession> = {
  ags: {
    id: 'ags',
    shortTitle: 'MEB-AGS',
    title: 'MEB-AGS 2027',
    subtitle: 'Millî Eğitim Bakanlığı Akademi Giriş Sınavı',
    targetIso: '2027-05-08T10:15:00+03:00',
    cycleStartIso: '2026-07-26T10:15:00+03:00',
    dateLabel: '8 Mayıs 2027',
    dayTimeLabel: 'Cumartesi · Saat 10:15',
    examDurationNote: 'Tüm öğretmen adayları için zorunlu temel oturum',
    scopeSummary:
      'Türkçe, Matematik, Tarih, Coğrafya, Eğitimin Temelleri ve Türk Millî Eğitim Sistemi ile mevzuat alanlarından oluşur.',
  },
  oabt: {
    id: 'oabt',
    shortTitle: 'ÖABT',
    title: 'ÖABT 2027',
    subtitle: 'Öğretmenlik Alan Bilgisi Testi',
    targetIso: '2027-05-09T10:15:00+03:00',
    cycleStartIso: '2026-07-26T10:15:00+03:00',
    dateLabel: '9 Mayıs 2027',
    dayTimeLabel: 'Pazar · Saat 10:15',
    examDurationNote: 'Branş bazlı öğretmenlik alan bilgisi oturumu',
    scopeSummary:
      'Adayın mezun olduğu öğretmenlik branşına özgü alan bilgisi ve alan eğitimi sorularını kapsar.',
  },
};

export const AGS_EXAM_ORDER: AgsExamId[] = ['ags', 'oabt'];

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
    label: 'MEB-AGS Oturumu',
    dateText: '8 Mayıs 2027 · 10:15',
    detail: 'Cumartesi sabah oturumu',
    isoDate: '2027-05-08T10:15:00+03:00',
  },
  {
    id: 'oabt-exam',
    label: 'ÖABT Oturumu',
    dateText: '9 Mayıs 2027 · 10:15',
    detail: 'Pazar alan bilgisi oturumu',
    isoDate: '2027-05-09T10:15:00+03:00',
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
