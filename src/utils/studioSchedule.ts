import type { ScheduledDay } from '../types/study';
import { addDaysIso, formatTurkishDate, formatTurkishShortDate } from './scheduler';

export type StudioScheduleTone = 'today' | 'overdue' | 'upcoming' | 'completed';

export interface StudioVideoScheduleInfo {
  firstDate: string;
  lastDate: string;
  label: string;
  tooltip: string;
  tone: StudioScheduleTone;
}

interface RawVideoScheduleSpan {
  firstDate: string;
  lastDate: string;
  hasOverdue: boolean;
}

/**
 * Maps each videoId present in a course's study schedule to its first/last
 * scheduled ISO date so the Studio "Ders Akışı" list can show which day the
 * learner is planned to watch each video.
 */
export function buildStudioVideoScheduleMap(
  schedule: ScheduledDay[],
  todayIso: string,
  completedVideoIds: ReadonlySet<string>
): Map<string, StudioVideoScheduleInfo> {
  const spans = new Map<string, RawVideoScheduleSpan>();

  for (const day of schedule) {
    for (const v of day.videos) {
      const existing = spans.get(v.id);
      if (!existing) {
        spans.set(v.id, {
          firstDate: day.date,
          lastDate: day.date,
          hasOverdue: day.isPast,
        });
      } else {
        if (day.date < existing.firstDate) existing.firstDate = day.date;
        if (day.date > existing.lastDate) existing.lastDate = day.date;
        if (day.isPast) existing.hasOverdue = true;
      }
    }
  }

  const tomorrowIso = addDaysIso(todayIso, 1);
  const result = new Map<string, StudioVideoScheduleInfo>();

  for (const [videoId, span] of spans) {
    const isCompleted = completedVideoIds.has(videoId);
    const isOverdue = !isCompleted && (span.hasOverdue || span.firstDate < todayIso);
    const isSingleDay = span.firstDate === span.lastDate;

    let label: string;
    let tooltip: string;
    let tone: StudioScheduleTone;

    if (isSingleDay) {
      const formatted = formatTurkishDate(span.firstDate);
      if (span.firstDate === todayIso) {
        label = `Bugün · ${formatted}`;
        tooltip = `Planlanan gün: ${formatted} (Bugün)`;
        tone = isCompleted ? 'completed' : 'today';
      } else if (span.firstDate === tomorrowIso) {
        label = `Yarın · ${formatted}`;
        tooltip = `Planlanan gün: ${formatted} (Yarın)`;
        tone = isCompleted ? 'completed' : 'upcoming';
      } else if (isOverdue) {
        label = `${formatted} · Geciken`;
        tooltip = `Planlanan gün: ${formatted} (Geciken)`;
        tone = 'overdue';
      } else {
        label = formatted;
        tooltip = `Planlanan gün: ${formatted}`;
        tone = isCompleted ? 'completed' : 'upcoming';
      }
    } else {
      const firstLabel =
        span.firstDate === todayIso
          ? 'Bugün'
          : span.firstDate === tomorrowIso
            ? 'Yarın'
            : formatTurkishShortDate(span.firstDate);
      const lastLabel =
        span.lastDate === tomorrowIso ? 'Yarın' : formatTurkishShortDate(span.lastDate);
      label = isOverdue ? `${firstLabel} – ${lastLabel} · Geciken` : `${firstLabel} – ${lastLabel}`;
      tooltip = `Planlanan günler: ${formatTurkishDate(span.firstDate)} – ${formatTurkishDate(span.lastDate)}`;
      tone = isCompleted
        ? 'completed'
        : isOverdue
          ? 'overdue'
          : span.firstDate === todayIso
            ? 'today'
            : 'upcoming';
    }

    result.set(videoId, {
      firstDate: span.firstDate,
      lastDate: span.lastDate,
      label,
      tooltip,
      tone,
    });
  }

  return result;
}
