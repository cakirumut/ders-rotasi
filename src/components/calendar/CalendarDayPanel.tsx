import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  Circle,
  Clock,
  Pencil,
  Pin,
  Repeat,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type { ExamTarget } from '../../types/study';
import {
  CALENDAR_CATEGORIES,
  CALENDAR_CATEGORY_MAP,
  createCalendarEventId,
  formatCompactRangeTurkish,
  formatFullDateTurkish,
  getItemsForDate,
  getUpcomingCalendarItems,
  isEventCompletedOnDate,
  type CalendarEventCategory,
  type PersonalCalendarEvent,
} from '../../utils/personalCalendar';
import { addDaysIso } from '../../utils/scheduler';

type SpanMode = 'single' | 'range' | 'weekly';

interface CalendarDayPanelProps {
  todayIso: string;
  selectedDateIso: string;
  events: PersonalCalendarEvent[];
  targets: ExamTarget[];
  loading: boolean;
  canPinMoreTargets: boolean;
  onSelectDate: (dateIso: string) => void;
  onAddEvent: (event: PersonalCalendarEvent) => Promise<boolean>;
  onUpdateEvent: (event: PersonalCalendarEvent) => Promise<boolean>;
  onToggleComplete: (eventId: string, dateIso: string) => Promise<boolean>;
  onDeleteEvent: (eventId: string) => Promise<boolean>;
  onPinEventToCountdown: (event: PersonalCalendarEvent, dateIso: string) => void;
}

export const CalendarDayPanel = React.memo(function CalendarDayPanel({
  todayIso,
  selectedDateIso,
  events,
  targets,
  loading,
  canPinMoreTargets,
  onSelectDate,
  onAddEvent,
  onUpdateEvent,
  onToggleComplete,
  onDeleteEvent,
  onPinEventToCountdown,
}: CalendarDayPanelProps) {
  const [panelTab, setPanelTab] = useState<'day' | 'upcoming'>('day');
  const [formOpen, setFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<PersonalCalendarEvent | null>(null);

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(selectedDateIso);
  const [endDate, setEndDate] = useState('');
  const [time, setTime] = useState('');
  const [category, setCategory] = useState<CalendarEventCategory>('study');
  const [spanMode, setSpanMode] = useState<SpanMode>('single');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Sync default form date and dismiss stale delete confirmation when switching days
  useEffect(() => {
    setConfirmDeleteId(null);
    if (!editingEvent) {
      setDate(selectedDateIso);
    }
  }, [selectedDateIso, editingEvent]);

  const dayItems = useMemo(
    () => getItemsForDate(events, targets, selectedDateIso),
    [events, targets, selectedDateIso]
  );

  const upcomingItems = useMemo(
    () => getUpcomingCalendarItems(events, targets, todayIso, 14),
    [events, targets, todayIso]
  );

  const openCreateForm = () => {
    setEditingEvent(null);
    setTitle('');
    setDate(selectedDateIso);
    setEndDate(addDaysIso(selectedDateIso, 2));
    setTime('');
    setCategory('study');
    setSpanMode('single');
    setNote('');
    setFormError(null);
    setPanelTab('day');
    setFormOpen(true);
  };

  const openEditForm = (ev: PersonalCalendarEvent) => {
    setEditingEvent(ev);
    setTitle(ev.title);
    setDate(ev.date);
    setEndDate(ev.endDate ?? addDaysIso(ev.date, 2));
    setTime(ev.time ?? '');
    setCategory(ev.category);
    setSpanMode(
      ev.recurrence === 'weekly'
        ? 'weekly'
        : ev.endDate && ev.endDate > ev.date
          ? 'range'
          : 'single'
    );
    setNote(ev.note ?? '');
    setFormError(null);
    setPanelTab('day');
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('Lütfen bir etkinlik başlığı gir.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError('Geçerli bir başlangıç tarihi seç.');
      return;
    }
    if (spanMode === 'range' && (!/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < date)) {
      setFormError('Bitiş tarihi başlangıç tarihinden önce olamaz.');
      return;
    }

    const payload: PersonalCalendarEvent = {
      id: editingEvent?.id ?? createCalendarEventId(),
      title: trimmedTitle.slice(0, 100),
      date,
      ...(spanMode === 'range' && endDate >= date ? { endDate } : {}),
      ...(time && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? { time } : {}),
      category,
      ...(note.trim() ? { note: note.trim().slice(0, 400) } : {}),
      recurrence: spanMode === 'weekly' ? 'weekly' : 'none',
      completed: editingEvent?.completed ?? false,
      ...(editingEvent?.completedDates ? { completedDates: editingEvent.completedDates } : {}),
      createdAt: editingEvent?.createdAt ?? new Date().toISOString(),
    };

    const ok = editingEvent ? await onUpdateEvent(payload) : await onAddEvent(payload);
    if (ok) {
      setFormOpen(false);
      setEditingEvent(null);
      onSelectDate(payload.date);
    }
  };

  const isEventAlreadyPinned = (ev: PersonalCalendarEvent, occDate: string) =>
    targets.some(
      (t) =>
        t.targetDate === occDate &&
        t.title.trim().toLocaleLowerCase('tr-TR') === ev.title.trim().toLocaleLowerCase('tr-TR')
    );

  return (
    <aside
      aria-label="Seçili gün ve etkinlik yönetimi"
      data-testid="calendar-day-panel"
      className="rounded-xl border border-line bg-surface p-4 sm:p-5 space-y-4"
    >
      {/* Top Panel Mode Switcher */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
        <div
          role="tablist"
          aria-label="Takvim panel görünümü"
          className="inline-flex rounded-lg border border-line bg-page/70 dark:bg-page p-0.5 text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === 'day'}
            data-testid="calendar-panel-tab-day"
            onClick={() => setPanelTab('day')}
            className={`rounded-md px-3 py-1.5 font-semibold whitespace-nowrap transition-colors ${
              panelTab === 'day'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Seçili Gün
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={panelTab === 'upcoming'}
            data-testid="calendar-panel-tab-upcoming"
            onClick={() => setPanelTab('upcoming')}
            className={`rounded-md px-3 py-1.5 font-semibold whitespace-nowrap transition-colors ${
              panelTab === 'upcoming'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Yaklaşanlar ({upcomingItems.length})
          </button>
        </div>

        <button
          type="button"
          onClick={formOpen && !editingEvent ? () => setFormOpen(false) : openCreateForm}
          data-testid="calendar-add-event-btn"
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors whitespace-nowrap shrink-0"
        >
          <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Etkinlik Ekle</span>
        </button>
      </div>

      {/* Inline Add / Edit Event Form */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          data-testid="calendar-event-form"
          className="rounded-lg border border-line-strong bg-page/50 dark:bg-page p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-ink">
              {editingEvent ? 'Etkinliği Düzenle' : 'Yeni Etkinlik'}
            </span>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditingEvent(null);
              }}
              aria-label="Formu kapat"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:text-ink"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-1">
            <label htmlFor="evt-title" className="block text-[11px] font-semibold text-ink">
              Başlık
            </label>
            <input
              id="evt-title"
              data-testid="calendar-event-title-input"
              type="text"
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Örn: Genel Deneme, Tekrar Kampı"
              className="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs text-ink focus:outline-none focus:border-primary"
            />
          </div>

          {/* Category Selector */}
          <div className="space-y-1">
            <span className="block text-[11px] font-semibold text-ink">Kategori</span>
            <div className="flex flex-wrap gap-1.5">
              {CALENDAR_CATEGORIES.map((cat) => {
                const active = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`calendar-event-cat-${cat.id}`}
                    onClick={() => setCategory(cat.id)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-primary bg-primary-soft text-primary dark:text-accent font-semibold'
                        : 'border-line bg-surface text-ink-body hover:border-line-strong'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${cat.dotClass}`} aria-hidden="true" />
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Span / Recurrence Mode */}
          <div className="space-y-1">
            <span className="block text-[11px] font-semibold text-ink">Zamanlama</span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'single', label: 'Tek Gün' },
                  { id: 'range', label: 'Çok Günlü' },
                  { id: 'weekly', label: 'Her Hafta' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`calendar-event-span-${opt.id}`}
                  onClick={() => {
                    setSpanMode(opt.id);
                    if (opt.id === 'range' && (!endDate || endDate < date)) {
                      setEndDate(addDaysIso(date, 2));
                    }
                  }}
                  className={`rounded-md border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                    spanMode === opt.id
                      ? 'border-primary bg-primary-soft text-primary dark:text-accent'
                      : 'border-line bg-surface text-ink-body hover:border-line-strong'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="evt-date" className="block text-[11px] font-semibold text-ink">
                {spanMode === 'range' ? 'Başlangıç' : 'Tarih'}
              </label>
              <input
                id="evt-date"
                data-testid="calendar-event-date-input"
                type="date"
                value={date}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setDate(nextDate);
                  if (spanMode === 'range' && nextDate && endDate && endDate < nextDate) {
                    setEndDate(nextDate);
                  }
                }}
                className="w-full rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:outline-none focus:border-primary"
              />
            </div>

            {spanMode === 'range' ? (
              <div className="space-y-1">
                <label htmlFor="evt-end-date" className="block text-[11px] font-semibold text-ink">
                  Bitiş
                </label>
                <input
                  id="evt-end-date"
                  data-testid="calendar-event-end-date-input"
                  type="date"
                  min={date}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:outline-none focus:border-primary"
                />
              </div>
            ) : (
              <div className="space-y-1">
                <label htmlFor="evt-time" className="block text-[11px] font-semibold text-ink">
                  Saat
                </label>
                <input
                  id="evt-time"
                  data-testid="calendar-event-time-input"
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="w-full rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:outline-none focus:border-primary"
                />
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor="evt-note" className="block text-[11px] font-semibold text-ink">
              Not
            </label>
            <textarea
              id="evt-note"
              data-testid="calendar-event-note-input"
              rows={2}
              maxLength={400}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Kısa not..."
              className="w-full rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs text-ink focus:outline-none focus:border-primary resize-none"
            />
          </div>

          {formError && (
            <p role="alert" className="text-xs font-medium text-danger-ink">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditingEvent(null);
              }}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              data-testid="calendar-event-save-btn"
              className="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-on-primary hover:bg-primary-hover transition-colors"
            >
              {editingEvent ? 'Güncelle' : 'Ekle'}
            </button>
          </div>
        </form>
      )}

      {/* Content Area */}
      {panelTab === 'day' ? (
        <div className="space-y-3">
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-ink-muted">
              {selectedDateIso === todayIso ? 'Bugün' : 'Seçili Gün'}
            </p>
            <h3
              data-testid="calendar-selected-date-heading"
              className="font-display text-base font-bold text-ink"
            >
              {formatFullDateTurkish(selectedDateIso)}
            </h3>
          </div>

          {loading ? (
            <p className="py-8 text-center text-xs text-ink-muted">Takvim yükleniyor...</p>
          ) : dayItems.targets.length === 0 && dayItems.events.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center">
              <p className="text-xs font-medium text-ink-muted">Bu gün için etkinlik yok</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {/* Countdown targets falling on this day */}
              {dayItems.targets.map((target) => (
                <div
                  key={target.id}
                  data-testid={`calendar-day-target-${target.id}`}
                  className="rounded-lg border border-primary/35 bg-primary-soft/45 dark:bg-primary-soft/60 p-3 space-y-1"
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-primary dark:text-accent">
                    <Target className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Geri Sayım Hedefi</span>
                    {target.targetTime && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{target.targetTime}</span>
                      </>
                    )}
                  </div>
                  <p className="text-sm font-bold text-ink">{target.title}</p>
                  {target.subtitle && (
                    <p className="text-xs text-ink-body">{target.subtitle}</p>
                  )}
                </div>
              ))}

              {/* Personal calendar events on this day */}
              {dayItems.events.map((ev) => {
                const cat = CALENDAR_CATEGORY_MAP[ev.category];
                const completed = isEventCompletedOnDate(ev, selectedDateIso);
                const pinned = isEventAlreadyPinned(ev, selectedDateIso);
                const isConfirmingDel = confirmDeleteId === ev.id;

                return (
                  <article
                    key={ev.id}
                    data-testid={`calendar-day-event-${ev.id}`}
                    className={`rounded-lg border p-3 space-y-2 transition-colors ${
                      completed
                        ? 'border-line bg-page/40 opacity-75'
                        : 'border-line bg-page/30 dark:bg-page/60 hover:border-line-strong'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => void onToggleComplete(ev.id, selectedDateIso)}
                        aria-label={completed ? 'Tamamlanmadı olarak işaretle' : 'Tamamlandı olarak işaretle'}
                        data-testid={`calendar-event-toggle-${ev.id}`}
                        className={`mt-0.5 shrink-0 transition-colors ${
                          completed ? 'text-success-ink' : 'text-ink-muted hover:text-primary'
                        }`}
                      >
                        {completed ? (
                          <CheckCircle2 className="h-4.5 w-4.5" aria-hidden="true" />
                        ) : (
                          <Circle className="h-4.5 w-4.5" aria-hidden="true" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        <p
                          className={`text-sm font-semibold leading-snug ${
                            completed ? 'line-through text-ink-muted' : 'text-ink'
                          }`}
                        >
                          {ev.title}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-muted">
                          <span className={`font-semibold ${cat.textClass}`}>{cat.label}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {ev.time ? ev.time : 'Tüm gün'}
                          </span>
                          {ev.recurrence === 'weekly' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1">
                                <Repeat className="h-3 w-3" aria-hidden="true" />
                                Her hafta
                              </span>
                            </>
                          )}
                          {ev.recurrence === 'none' && ev.endDate && ev.endDate > ev.date && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{formatCompactRangeTurkish(ev.date, ev.endDate)}</span>
                            </>
                          )}
                        </div>

                        {ev.note && (
                          <p className="text-xs text-ink-body leading-relaxed pt-0.5">{ev.note}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line/70">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {pinned ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary dark:text-accent">
                            <Pin className="h-3 w-3" aria-hidden="true" />
                            Geri sayımda
                          </span>
                        ) : (
                          canPinMoreTargets && (
                            <button
                              type="button"
                              onClick={() => onPinEventToCountdown(ev, selectedDateIso)}
                              data-testid={`calendar-event-pin-${ev.id}`}
                              className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink-body hover:border-primary hover:text-primary transition-colors"
                            >
                              <Pin className="h-3 w-3" aria-hidden="true" />
                              <span>Geri Sayıma Ekle</span>
                            </button>
                          )
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditForm(ev)}
                          aria-label="Etkinliği düzenle"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        {isConfirmingDel ? (
                          <div className="inline-flex items-center gap-1 text-[11px]">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                if (editingEvent?.id === ev.id) {
                                  setEditingEvent(null);
                                  setFormOpen(false);
                                }
                                void onDeleteEvent(ev.id);
                              }}
                              className="rounded bg-danger px-2 py-0.5 font-semibold text-white hover:bg-danger-hover"
                            >
                              Sil
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-0.5 text-ink-muted hover:text-ink"
                            >
                              İptal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(ev.id)}
                            aria-label="Etkinliği sil"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:text-danger-ink hover:bg-danger-soft transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Upcoming 14 days list */
        <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-0.5">
          {upcomingItems.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center">
              <p className="text-xs font-semibold text-ink">Önümüzdeki 14 günde etkinlik yok</p>
            </div>
          ) : (
            upcomingItems.map((item) => {
              const cat = CALENDAR_CATEGORY_MAP[item.category];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    onSelectDate(item.dateIso);
                    setPanelTab('day');
                  }}
                  className="w-full text-left rounded-lg border border-line bg-page/40 dark:bg-page/60 p-3 hover:border-line-strong transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono font-semibold text-ink-muted tabular-nums">
                      {item.dateIso === todayIso
                        ? 'Bugün'
                        : formatCompactRangeTurkish(
                            item.dateIso,
                            item.isMultiDay ? item.event?.endDate : undefined
                          )}
                      {item.time ? ` · ${item.time}` : ''}
                    </span>
                    <span
                      className={`font-semibold ${
                        item.kind === 'target' ? 'text-primary dark:text-accent' : cat.textClass
                      }`}
                    >
                      {item.kind === 'target' ? 'Geri Sayım' : cat.label}
                    </span>
                  </div>
                  <p
                    className={`text-xs font-bold leading-snug ${
                      item.completed ? 'line-through text-ink-muted' : 'text-ink'
                    }`}
                  >
                    {item.title}
                  </p>
                  {item.isRecurring && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-ink-muted">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      Her hafta tekrarlanır
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </aside>
  );
});
