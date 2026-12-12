import React, { useMemo } from 'react';
import { ChevronLeft, ChevronRight, Repeat, Target } from 'lucide-react';
import type { ExamTarget } from '../../types/study';
import {
  CALENDAR_CATEGORIES,
  CALENDAR_CATEGORY_MAP,
  TURKISH_WEEKDAY_SHORT,
  buildMonthGridDays,
  doesEventOccurOnDate,
  formatMonthYearTurkish,
  isEventCompletedOnDate,
  sortEventsForDay,
  type CalendarEventCategory,
  type PersonalCalendarEvent,
} from '../../utils/personalCalendar';

interface PersonalCalendarGridProps {
  viewYear: number;
  viewMonth0: number;
  todayIso: string;
  selectedDateIso: string;
  events: PersonalCalendarEvent[];
  targets: ExamTarget[];
  categoryFilter: CalendarEventCategory | 'ALL';
  onChangeCategoryFilter: (cat: CalendarEventCategory | 'ALL') => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onJumpToday: () => void;
  onSelectDate: (dateIso: string) => void;
}

export const PersonalCalendarGrid = React.memo(function PersonalCalendarGrid({
  viewYear,
  viewMonth0,
  todayIso,
  selectedDateIso,
  events,
  targets,
  categoryFilter,
  onChangeCategoryFilter,
  onPrevMonth,
  onNextMonth,
  onJumpToday,
  onSelectDate,
}: PersonalCalendarGridProps) {
  const cells = useMemo(
    () => buildMonthGridDays(viewYear, viewMonth0),
    [viewYear, viewMonth0]
  );

  const visibleEvents = useMemo(
    () =>
      categoryFilter === 'ALL'
        ? events
        : events.filter((e) => e.category === categoryFilter),
    [events, categoryFilter]
  );

  const cellItemsMap = useMemo(() => {
    const map = new Map<
      string,
      { dayTargets: ExamTarget[]; dayEvents: PersonalCalendarEvent[] }
    >();
    for (const cell of cells) {
      const dayTargets =
        categoryFilter === 'ALL' || categoryFilter === 'exam'
          ? targets.filter((t) => t.targetDate === cell.dateIso)
          : [];
      const dayEvents = sortEventsForDay(
        visibleEvents.filter((ev) => doesEventOccurOnDate(ev, cell.dateIso))
      );
      map.set(cell.dateIso, { dayTargets, dayEvents });
    }
    return map;
  }, [cells, targets, visibleEvents, categoryFilter]);

  return (
    <section
      aria-label="Aylık kişisel takvim"
      data-testid="personal-calendar-grid"
      className="rounded-xl border border-line bg-surface p-4 sm:p-5 space-y-4"
    >
      {/* Month Header + Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onPrevMonth}
            aria-label="Önceki ay"
            data-testid="calendar-prev-month"
            className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink hover:bg-surface-hover transition-colors"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <h2
            data-testid="calendar-month-label"
            className="font-display text-base sm:text-xl font-bold text-ink min-w-[122px] sm:min-w-[155px] text-center"
          >
            {formatMonthYearTurkish(viewYear, viewMonth0)}
          </h2>
          <button
            type="button"
            onClick={onNextMonth}
            aria-label="Sonraki ay"
            data-testid="calendar-next-month"
            className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-lg border border-line-strong bg-surface text-ink hover:bg-surface-hover transition-colors"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={onJumpToday}
          data-testid="calendar-today-btn"
          className="inline-flex min-h-[34px] sm:min-h-[36px] items-center rounded-lg border border-line-strong bg-page/60 dark:bg-page px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-ink hover:border-primary hover:text-primary transition-colors whitespace-nowrap"
        >
          Bugüne Dön
        </button>
      </div>

      {/* Interactive Category Filter Bar */}
      <div
        role="tablist"
        aria-label="Etkinlik kategorisi filtresi"
        className="flex flex-wrap items-center gap-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={categoryFilter === 'ALL'}
          onClick={() => onChangeCategoryFilter('ALL')}
          className={`rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
            categoryFilter === 'ALL'
              ? 'border-primary bg-primary-soft text-primary dark:text-accent'
              : 'border-line bg-page/40 text-ink-body hover:border-line-strong hover:text-ink'
          }`}
        >
          Tümü
        </button>
        {CALENDAR_CATEGORIES.map((cat) => {
          const active = categoryFilter === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeCategoryFilter(cat.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'border-primary bg-primary-soft text-primary dark:text-accent font-semibold'
                  : 'border-line bg-page/40 text-ink-body hover:border-line-strong hover:text-ink'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${cat.dotClass}`}
                aria-hidden="true"
              />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>

      {/* Weekday Header */}
      <div className="grid grid-cols-7 gap-1.5">
        {TURKISH_WEEKDAY_SHORT.map((dayName, idx) => (
          <div
            key={dayName}
            className={`text-center py-1.5 text-[11px] font-semibold ${
              idx >= 5 ? 'text-primary/80 dark:text-accent/80' : 'text-ink-muted'
            }`}
          >
            {dayName}
          </div>
        ))}
      </div>

      {/* Calendar Cells */}
      <div className="grid grid-cols-7 gap-1.5">
        {cells.map((cell) => {
          const isToday = cell.dateIso === todayIso;
          const isSelected = cell.dateIso === selectedDateIso;
          const bucket = cellItemsMap.get(cell.dateIso);
          const dayTargets = bucket?.dayTargets ?? [];
          const dayEvents = bucket?.dayEvents ?? [];
          const totalCount = dayTargets.length + dayEvents.length;

          // Combine up to 3 compact rows inside the cell
          const maxVisible = 3;
          const shownTargets = dayTargets.slice(0, maxVisible);
          const remainingSlots = Math.max(0, maxVisible - shownTargets.length);
          const shownEvents = dayEvents.slice(0, remainingSlots);
          const overflowCount = Math.max(0, totalCount - (shownTargets.length + shownEvents.length));

          return (
            <button
              key={cell.dateIso}
              type="button"
              data-testid={`calendar-day-${cell.dateIso}`}
              onClick={() => onSelectDate(cell.dateIso)}
              className={`group flex flex-col items-stretch text-left rounded-lg border p-1.5 sm:p-2 min-h-[78px] sm:min-h-[104px] transition-colors ${
                isSelected
                  ? 'border-primary bg-primary-soft/45 dark:bg-primary-soft/60 ring-1 ring-primary/35'
                  : cell.inCurrentMonth
                    ? cell.isWeekend
                      ? 'border-line bg-page/45 dark:bg-page/55 hover:border-line-strong'
                      : 'border-line bg-surface hover:border-line-strong hover:bg-page/30'
                    : 'border-line/50 bg-page/25 dark:bg-page/30 opacity-55 hover:opacity-85'
              }`}
            >
              <div className="flex items-center justify-between gap-1 mb-1">
                <span
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-xs font-bold tabular-nums ${
                    isToday
                      ? 'bg-primary text-on-primary'
                      : isSelected
                        ? 'text-primary dark:text-accent'
                        : 'text-ink'
                  }`}
                >
                  {cell.dayNumber}
                </span>
              </div>

              {/* Mobile dots */}
              <div className="flex flex-wrap gap-1 sm:hidden mt-auto">
                {dayTargets.slice(0, 2).map((t) => (
                  <span
                    key={t.id}
                    className="h-1.5 w-1.5 rounded-full bg-primary"
                    aria-hidden="true"
                  />
                ))}
                {dayEvents.slice(0, 3).map((ev) => (
                  <span
                    key={ev.id}
                    className={`h-1.5 w-1.5 rounded-full ${CALENDAR_CATEGORY_MAP[ev.category].dotClass}`}
                    aria-hidden="true"
                  />
                ))}
              </div>

              {/* Desktop / Tablet compact event lines */}
              <div className="hidden sm:flex flex-col gap-1 min-w-0 flex-1">
                {shownTargets.map((target) => (
                  <div
                    key={target.id}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 bg-primary/15 dark:bg-primary/25 text-primary dark:text-accent text-[10px] font-semibold truncate"
                    title={`Geri Sayım: ${target.title}`}
                  >
                    <Target className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{target.title}</span>
                  </div>
                ))}

                {shownEvents.map((ev) => {
                  const cat = CALENDAR_CATEGORY_MAP[ev.category];
                  const done = isEventCompletedOnDate(ev, cell.dateIso);
                  return (
                    <div
                      key={ev.id}
                      className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium truncate ${
                        done
                          ? 'bg-page text-ink-muted line-through'
                          : 'bg-page/80 dark:bg-surface-hover text-ink'
                      }`}
                      title={ev.time ? `${ev.time} ${ev.title}` : ev.title}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${cat.dotClass}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{ev.title}</span>
                      {ev.recurrence === 'weekly' && (
                        <Repeat className="h-2.5 w-2.5 shrink-0 opacity-70 ml-auto" aria-hidden="true" />
                      )}
                    </div>
                  );
                })}

                {overflowCount > 0 && (
                  <span className="px-1 font-mono text-[10px] font-medium text-ink-muted tabular-nums">
                    +{overflowCount} daha
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
});
