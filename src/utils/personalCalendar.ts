import type { ExamTarget } from '../types/study';
import { addDaysIso, parseIsoDate } from './scheduler';

export type CalendarEventCategory =
  | 'exam'
  | 'mock'
  | 'study'
  | 'personal'
  | 'reminder';

export type CalendarEventRecurrence = 'none' | 'weekly';

export interface PersonalCalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  endDate?: string; // Optional YYYY-MM-DD >= date
  time?: string; // Optional HH:MM (omitted = Tüm gün)
  category: CalendarEventCategory;
  note?: string;
  recurrence: CalendarEventRecurrence;
  completed: boolean;
  completedDates?: string[];
  createdAt: string; // ISO timestamp
}

export interface CalendarCategoryMeta {
  id: CalendarEventCategory;
  label: string;
  dotClass: string;
  textClass: string;
  surfaceClass: string;
}

export const MAX_CALENDAR_EVENTS = 250;
export const MAX_COMPLETED_DATES = 120;

export const CALENDAR_CATEGORIES: readonly CalendarCategoryMeta[] = [
  {
    id: 'exam',
    label: 'Sınav',
    dotClass: 'bg-danger',
    textClass: 'text-danger-ink',
    surfaceClass: 'bg-danger-soft text-danger-ink border-danger-line',
  },
  {
    id: 'mock',
    label: 'Deneme',
    dotClass: 'bg-primary',
    textClass: 'text-primary dark:text-accent',
    surfaceClass: 'bg-primary-soft text-primary dark:text-accent border-primary/35',
  },
  {
    id: 'study',
    label: 'Tekrar / Etüt',
    dotClass: 'bg-success',
    textClass: 'text-success-ink',
    surfaceClass: 'bg-success-soft text-success-ink border-success-line',
  },
  {
    id: 'personal',
    label: 'Kişisel',
    dotClass: 'bg-brand-sky',
    textClass: 'text-ink-body',
    surfaceClass: 'bg-surface-tint/70 text-ink border-line-strong',
  },
  {
    id: 'reminder',
    label: 'Hatırlatma',
    dotClass: 'bg-warning',
    textClass: 'text-warning-ink',
    surfaceClass: 'bg-warning-soft text-warning-ink border-warning-line',
  },
];

export const CALENDAR_CATEGORY_MAP: Record<CalendarEventCategory, CalendarCategoryMeta> = {
  exam: CALENDAR_CATEGORIES[0],
  mock: CALENDAR_CATEGORIES[1],
  study: CALENDAR_CATEGORIES[2],
  personal: CALENDAR_CATEGORIES[3],
  reminder: CALENDAR_CATEGORIES[4],
};

export const TURKISH_WEEKDAY_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] as const;

const TURKISH_MONTHS = [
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

const TURKISH_WEEKDAYS_SUNDAY_FIRST = [
  'Pazar',
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
] as const;

const ISO_YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const HH_MM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;

function toIsoDate(year: number, monthIndex0: number, day: number): string {
  const dt = new Date(year, monthIndex0, day);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatMonthYearTurkish(year: number, monthIndex0: number): string {
  const safeMonth = ((monthIndex0 % 12) + 12) % 12;
  return `${TURKISH_MONTHS[safeMonth]} ${year}`;
}

export function formatFullDateTurkish(dateIso: string): string {
  if (!ISO_YMD_RE.test(dateIso)) return dateIso;
  const dt = parseIsoDate(dateIso);
  const weekday = TURKISH_WEEKDAYS_SUNDAY_FIRST[dt.getDay()] ?? '';
  return `${dt.getDate()} ${TURKISH_MONTHS[dt.getMonth()]} ${dt.getFullYear()}, ${weekday}`;
}

export function formatCompactRangeTurkish(startIso: string, endIso?: string): string {
  if (!endIso || endIso <= startIso) {
    const dt = parseIsoDate(startIso);
    return `${dt.getDate()} ${TURKISH_MONTHS[dt.getMonth()]}`;
  }
  const s = parseIsoDate(startIso);
  const e = parseIsoDate(endIso);
  if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
    return `${s.getDate()} – ${e.getDate()} ${TURKISH_MONTHS[s.getMonth()]}`;
  }
  return `${s.getDate()} ${TURKISH_MONTHS[s.getMonth()]} – ${e.getDate()} ${TURKISH_MONTHS[e.getMonth()]}`;
}

export interface CalendarGridCell {
  dateIso: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isWeekend: boolean;
}

/**
 * Builds a Monday-first calendar grid (35 or 42 cells) for the given year and 0-based month.
 */
export function buildMonthGridDays(year: number, monthIndex0: number): CalendarGridCell[] {
  const firstOfMonth = new Date(year, monthIndex0, 1);
  // Convert JS Sun=0..Sat=6 to Mon=0..Sun=6
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex0 + 1, 0).getDate();
  const totalCells = startOffset + daysInMonth > 35 ? 42 : 35;

  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dayOffset = i - startOffset + 1;
    const dt = new Date(year, monthIndex0, dayOffset);
    const dateIso = toIsoDate(dt.getFullYear(), dt.getMonth(), dt.getDate());
    const dow = dt.getDay();
    cells.push({
      dateIso,
      dayNumber: dt.getDate(),
      inCurrentMonth: dt.getMonth() === monthIndex0 && dt.getFullYear() === year,
      isWeekend: dow === 0 || dow === 6,
    });
  }
  return cells;
}

export function doesEventOccurOnDate(
  event: PersonalCalendarEvent,
  dateIso: string
): boolean {
  if (!ISO_YMD_RE.test(dateIso) || !ISO_YMD_RE.test(event.date)) return false;

  if (event.recurrence === 'weekly') {
    if (dateIso < event.date) return false;
    if (event.endDate && dateIso > event.endDate) return false;
    return parseIsoDate(dateIso).getDay() === parseIsoDate(event.date).getDay();
  }

  if (event.endDate && event.endDate >= event.date) {
    return dateIso >= event.date && dateIso <= event.endDate;
  }

  return dateIso === event.date;
}

export function isEventCompletedOnDate(
  event: PersonalCalendarEvent,
  dateIso: string
): boolean {
  if (event.recurrence === 'weekly') {
    return Boolean(event.completedDates?.includes(dateIso));
  }
  return Boolean(event.completed);
}

export function toggleEventCompletionForDate(
  event: PersonalCalendarEvent,
  dateIso: string
): PersonalCalendarEvent {
  if (event.recurrence === 'weekly') {
    const existing = event.completedDates ?? [];
    const hasDate = existing.includes(dateIso);
    const nextDates = hasDate
      ? existing.filter((d) => d !== dateIso)
      : [...existing, dateIso].sort().slice(-MAX_COMPLETED_DATES);
    return {
      ...event,
      completedDates: nextDates,
    };
  }
  return {
    ...event,
    completed: !event.completed,
  };
}

export function sortEventsForDay(events: PersonalCalendarEvent[]): PersonalCalendarEvent[] {
  return [...events].sort((a, b) => {
    const aTime = a.time || '99:99';
    const bTime = b.time || '99:99';
    if (aTime !== bTime) return aTime.localeCompare(bTime);
    return a.title.localeCompare(b.title, 'tr');
  });
}

export interface DayCalendarItems {
  events: PersonalCalendarEvent[];
  targets: ExamTarget[];
}

export function getItemsForDate(
  events: PersonalCalendarEvent[],
  targets: ExamTarget[],
  dateIso: string
): DayCalendarItems {
  const dayEvents = sortEventsForDay(
    events.filter((ev) => doesEventOccurOnDate(ev, dateIso))
  );
  const dayTargets = targets.filter((t) => t.targetDate === dateIso);
  return { events: dayEvents, targets: dayTargets };
}

export interface UpcomingCalendarItem {
  key: string;
  kind: 'event' | 'target';
  dateIso: string;
  time?: string;
  title: string;
  category: CalendarEventCategory;
  completed: boolean;
  isRecurring: boolean;
  isMultiDay: boolean;
  event?: PersonalCalendarEvent;
  target?: ExamTarget;
}

export function getUpcomingCalendarItems(
  events: PersonalCalendarEvent[],
  targets: ExamTarget[],
  fromDateIso: string,
  horizonDays = 14
): UpcomingCalendarItem[] {
  const items: UpcomingCalendarItem[] = [];
  const seenMultiDayIds = new Set<string>();

  for (let offset = 0; offset < horizonDays; offset++) {
    const dateIso = addDaysIso(fromDateIso, offset);
    const dayTargets = targets.filter((t) => t.targetDate === dateIso);
    for (const target of dayTargets) {
      items.push({
        key: `target-${target.id}-${dateIso}`,
        kind: 'target',
        dateIso,
        time: target.targetTime,
        title: target.title,
        category: 'exam',
        completed: false,
        isRecurring: false,
        isMultiDay: false,
        target,
      });
    }

    const dayEvents = sortEventsForDay(
      events.filter((ev) => doesEventOccurOnDate(ev, dateIso))
    );
    for (const ev of dayEvents) {
      const isMultiDay =
        ev.recurrence === 'none' && Boolean(ev.endDate && ev.endDate > ev.date);
      if (isMultiDay) {
        if (seenMultiDayIds.has(ev.id)) continue;
        seenMultiDayIds.add(ev.id);
      }
      items.push({
        key: `event-${ev.id}-${dateIso}`,
        kind: 'event',
        dateIso,
        time: ev.time,
        title: ev.title,
        category: ev.category,
        completed: isEventCompletedOnDate(ev, dateIso),
        isRecurring: ev.recurrence === 'weekly',
        isMultiDay,
        event: ev,
      });
    }
  }

  return items;
}

export function createCalendarEventId(): string {
  return `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function sanitizePersonalCalendarEvent(raw: unknown): PersonalCalendarEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const id =
    typeof obj.id === 'string' && obj.id.trim().length >= 1 && obj.id.trim().length <= 80 && VALID_ID_RE.test(obj.id.trim())
      ? obj.id.trim()
      : '';
  if (!id) return null;

  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 100) : '';
  if (!title) return null;

  const date = typeof obj.date === 'string' ? obj.date.trim() : '';
  if (!ISO_YMD_RE.test(date)) return null;

  const rawEndDate = typeof obj.endDate === 'string' ? obj.endDate.trim() : '';
  const endDate =
    rawEndDate && ISO_YMD_RE.test(rawEndDate) && rawEndDate >= date ? rawEndDate : undefined;

  const rawTime = typeof obj.time === 'string' ? obj.time.trim() : '';
  const time = rawTime && HH_MM_RE.test(rawTime) ? rawTime : undefined;

  const category: CalendarEventCategory =
    obj.category === 'exam' ||
    obj.category === 'mock' ||
    obj.category === 'study' ||
    obj.category === 'personal' ||
    obj.category === 'reminder'
      ? obj.category
      : 'personal';

  const rawNote = typeof obj.note === 'string' ? obj.note.trim().slice(0, 400) : '';
  const note = rawNote || undefined;

  const recurrence: CalendarEventRecurrence =
    obj.recurrence === 'weekly' ? 'weekly' : 'none';

  const completed = Boolean(obj.completed);

  const completedDates = Array.isArray(obj.completedDates)
    ? Array.from(
        new Set(
          obj.completedDates.filter(
            (d): d is string => typeof d === 'string' && ISO_YMD_RE.test(d)
          )
        )
      )
        .sort()
        .slice(-MAX_COMPLETED_DATES)
    : undefined;

  const createdAt =
    typeof obj.createdAt === 'string' && !Number.isNaN(Date.parse(obj.createdAt))
      ? obj.createdAt.slice(0, 40)
      : new Date().toISOString();

  return {
    id,
    title,
    date,
    ...(endDate ? { endDate } : {}),
    ...(time ? { time } : {}),
    category,
    ...(note ? { note } : {}),
    recurrence,
    completed,
    ...(completedDates && completedDates.length > 0 ? { completedDates } : {}),
    createdAt,
  };
}

export function createGuestSeedCalendarEvents(todayIso: string): PersonalCalendarEvent[] {
  const nowIso = new Date().toISOString();
  const nextSundayOffset = (7 - parseIsoDate(todayIso).getDay()) % 7;
  const sundayIso = addDaysIso(todayIso, nextSundayOffset);
  const campStart = addDaysIso(todayIso, 3);
  const campEnd = addDaysIso(todayIso, 5);

  return [
    {
      id: 'evt-demo-weekly-mock',
      title: 'Haftalık Genel Deneme',
      date: sundayIso,
      time: '10:00',
      category: 'mock',
      note: 'Süre tutarak çözüp yanlışları analiz et.',
      recurrence: 'weekly',
      completed: false,
      createdAt: nowIso,
    },
    {
      id: 'evt-demo-review-today',
      title: 'Haftalık Yanlış Defteri Tekrarı',
      date: todayIso,
      time: '19:30',
      category: 'study',
      note: 'Son 2 denemedeki boş ve yanlış sorulara bak.',
      recurrence: 'none',
      completed: false,
      createdAt: nowIso,
    },
    {
      id: 'evt-demo-study-camp',
      title: 'Tarih & Coğrafya Tekrar Kampı',
      date: campStart,
      endDate: campEnd,
      category: 'study',
      note: '3 günlük hızlı özet ve soru çözümü.',
      recurrence: 'none',
      completed: false,
      createdAt: nowIso,
    },
  ];
}
