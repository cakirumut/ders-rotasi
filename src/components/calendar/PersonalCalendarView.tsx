import React, { useCallback, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, CalendarDays, Hourglass, X } from 'lucide-react';
import type { ExamTarget } from '../../types/study';
import type { UsePersonalCalendarResult } from '../../hooks/usePersonalCalendar';
import { useTodayIso } from '../../hooks/useTodayIso';
import {
  MAX_EXAM_TARGETS,
  createCustomExamTargetId,
  resolveExamTargets,
  sanitizeExamTarget,
} from '../../utils/agsCountdown';
import { parseIsoDate } from '../../utils/scheduler';
import type {
  CalendarEventCategory,
  PersonalCalendarEvent,
} from '../../utils/personalCalendar';
import { CalendarDayPanel } from './CalendarDayPanel';
import { CountdownStrip } from './CountdownStrip';
import { PersonalCalendarGrid } from './PersonalCalendarGrid';

type CalendarWorkspaceTab = 'calendar' | 'countdowns';

interface PersonalCalendarViewProps {
  calendar: UsePersonalCalendarResult;
  examTargets?: ExamTarget[];
  onUpdateExamTargets: (targets: ExamTarget[]) => void;
  onFeedback: (msg: string) => void;
  onBackToTools: () => void;
}

export const PersonalCalendarView = React.memo(function PersonalCalendarView({
  calendar,
  examTargets,
  onUpdateExamTargets,
  onFeedback,
  onBackToTools,
}: PersonalCalendarViewProps) {
  const todayIso = useTodayIso();
  const initialDate = useMemo(() => parseIsoDate(todayIso), [todayIso]);

  const [activeTab, setActiveTab] = useState<CalendarWorkspaceTab>('calendar');
  const [viewYear, setViewYear] = useState<number>(() => initialDate.getFullYear());
  const [viewMonth0, setViewMonth0] = useState<number>(() => initialDate.getMonth());
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);
  const [categoryFilter, setCategoryFilter] = useState<CalendarEventCategory | 'ALL'>('ALL');

  const resolvedTargets = useMemo(() => resolveExamTargets(examTargets), [examTargets]);

  const handleSelectDate = useCallback((dateIso: string) => {
    setSelectedDateIso(dateIso);
    const dt = parseIsoDate(dateIso);
    setViewYear(dt.getFullYear());
    setViewMonth0(dt.getMonth());
  }, []);

  const handleJumpToDateFromCountdown = useCallback(
    (dateIso: string) => {
      handleSelectDate(dateIso);
      setActiveTab('calendar');
    },
    [handleSelectDate]
  );

  const handlePrevMonth = useCallback(() => {
    setViewMonth0((prev) => {
      if (prev === 0) {
        setViewYear((y) => y - 1);
        return 11;
      }
      return prev - 1;
    });
  }, []);

  const handleNextMonth = useCallback(() => {
    setViewMonth0((prev) => {
      if (prev === 11) {
        setViewYear((y) => y + 1);
        return 0;
      }
      return prev + 1;
    });
  }, []);

  const handleJumpToday = useCallback(() => {
    handleSelectDate(todayIso);
  }, [handleSelectDate, todayIso]);

  const handlePinEventToCountdown = useCallback(
    (event: PersonalCalendarEvent, dateIso: string) => {
      if (resolvedTargets.length >= MAX_EXAM_TARGETS) {
        onFeedback(`En fazla ${MAX_EXAM_TARGETS} geri sayım hedefi ekleyebilirsin.`);
        return;
      }
      const newId = createCustomExamTargetId(resolvedTargets.map((t) => t.id));
      const candidate = sanitizeExamTarget(
        {
          id: newId,
          title: event.title.slice(0, 80),
          subtitle: event.note ? event.note.slice(0, 140) : undefined,
          targetDate: dateIso,
          targetTime: event.time ?? '10:00',
        },
        resolvedTargets.length
      );
      if (!candidate) return;
      onUpdateExamTargets([...resolvedTargets, candidate]);
      onFeedback(`"${candidate.title}" geri sayım sayaçlarına eklendi.`);
    },
    [resolvedTargets, onUpdateExamTargets, onFeedback]
  );

  return (
    <div className="space-y-6" data-testid="personal-calendar-view">
      {/* Full-page Header + Side-by-Side Tab Menu (Takvim | Sayaçlar) */}
      <section className="pb-4 border-b border-line space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2">
            <button
              type="button"
              onClick={onBackToTools}
              data-testid="calendar-back-to-tools"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary dark:text-accent hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Araçlara Dön</span>
            </button>

            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              Takvimim
            </h1>
          </div>

          {/* Side-by-side top menu switcher */}
          <div
            role="tablist"
            aria-label="Takvimim görünüm menüsü"
            className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-surface p-1.5 w-full sm:w-auto sm:min-w-[290px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'calendar'}
              data-testid="calendar-tab-calendar"
              onClick={() => setActiveTab('calendar')}
              className={`min-h-[38px] inline-flex items-center justify-center gap-2 rounded-lg px-4 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                activeTab === 'calendar'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-ink-body hover:bg-surface-hover hover:text-ink'
              }`}
            >
              <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Takvim</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'countdowns'}
              data-testid="calendar-tab-countdowns"
              onClick={() => setActiveTab('countdowns')}
              className={`min-h-[38px] inline-flex items-center justify-center gap-2 rounded-lg px-4 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                activeTab === 'countdowns'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'text-ink-body hover:bg-surface-hover hover:text-ink'
              }`}
            >
              <Hourglass className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Sayaçlar ({resolvedTargets.length})</span>
            </button>
          </div>
        </div>
      </section>

      {calendar.error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-xs text-danger-ink"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{calendar.error}</span>
          </div>
          <button
            type="button"
            onClick={calendar.clearError}
            aria-label="Hata mesajını kapat"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-danger-soft"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Tab Content */}
      {activeTab === 'calendar' ? (
        <div
          role="tabpanel"
          aria-label="Takvim"
          className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
        >
          <div className="lg:col-span-8">
            <PersonalCalendarGrid
              viewYear={viewYear}
              viewMonth0={viewMonth0}
              todayIso={todayIso}
              selectedDateIso={selectedDateIso}
              events={calendar.events}
              targets={resolvedTargets}
              categoryFilter={categoryFilter}
              onChangeCategoryFilter={setCategoryFilter}
              onPrevMonth={handlePrevMonth}
              onNextMonth={handleNextMonth}
              onJumpToday={handleJumpToday}
              onSelectDate={handleSelectDate}
            />
          </div>

          <div className="lg:col-span-4">
            <CalendarDayPanel
              todayIso={todayIso}
              selectedDateIso={selectedDateIso}
              events={calendar.events}
              targets={resolvedTargets}
              loading={calendar.loading}
              canPinMoreTargets={resolvedTargets.length < MAX_EXAM_TARGETS}
              onSelectDate={handleSelectDate}
              onAddEvent={calendar.addEvent}
              onUpdateEvent={calendar.updateEvent}
              onToggleComplete={calendar.toggleComplete}
              onDeleteEvent={calendar.deleteEvent}
              onPinEventToCountdown={handlePinEventToCountdown}
            />
          </div>
        </div>
      ) : (
        <div role="tabpanel" aria-label="Sayaçlar">
          <CountdownStrip
            examTargets={examTargets}
            onUpdateExamTargets={onUpdateExamTargets}
            onJumpToDate={handleJumpToDateFromCountdown}
          />
        </div>
      )}
    </div>
  );
});
