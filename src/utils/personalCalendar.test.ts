import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMonthGridDays,
  createGuestSeedCalendarEvents,
  doesEventOccurOnDate,
  getItemsForDate,
  getUpcomingCalendarItems,
  isEventCompletedOnDate,
  sanitizePersonalCalendarEvent,
  toggleEventCompletionForDate,
  type PersonalCalendarEvent,
} from './personalCalendar';

test('buildMonthGridDays produces Monday-first grid with valid dates and exact month bounds', () => {
  // December 2026 starts on Tuesday (offset 1) and has 31 days -> 35 cells
  const cells = buildMonthGridDays(2026, 11);
  assert.equal(cells.length, 35);
  assert.equal(cells[0].dateIso, '2026-11-30');
  assert.equal(cells[0].inCurrentMonth, false);
  assert.equal(cells[1].dateIso, '2026-12-01');
  assert.equal(cells[1].inCurrentMonth, true);
  assert.equal(cells[31].dateIso, '2026-12-31');
  assert.equal(cells[31].inCurrentMonth, true);
  assert.equal(cells[5].isWeekend, true); // Saturday
  assert.equal(cells[6].isWeekend, true); // Sunday
});

test('doesEventOccurOnDate supports single-day, multi-day spans, and weekly recurrence', () => {
  const single: PersonalCalendarEvent = {
    id: 'e1',
    title: 'Tek Gün',
    date: '2026-12-12',
    category: 'personal',
    recurrence: 'none',
    completed: false,
    createdAt: '2026-12-12T08:00:00.000Z',
  };
  assert.equal(doesEventOccurOnDate(single, '2026-12-12'), true);
  assert.equal(doesEventOccurOnDate(single, '2026-12-13'), false);

  const multiDay: PersonalCalendarEvent = {
    ...single,
    id: 'e2',
    date: '2026-12-14',
    endDate: '2026-12-16',
  };
  assert.equal(doesEventOccurOnDate(multiDay, '2026-12-13'), false);
  assert.equal(doesEventOccurOnDate(multiDay, '2026-12-14'), true);
  assert.equal(doesEventOccurOnDate(multiDay, '2026-12-15'), true);
  assert.equal(doesEventOccurOnDate(multiDay, '2026-12-16'), true);
  assert.equal(doesEventOccurOnDate(multiDay, '2026-12-17'), false);

  const weekly: PersonalCalendarEvent = {
    ...single,
    id: 'e3',
    date: '2026-12-13', // Sunday
    recurrence: 'weekly',
  };
  assert.equal(doesEventOccurOnDate(weekly, '2026-12-06'), false); // before start
  assert.equal(doesEventOccurOnDate(weekly, '2026-12-13'), true);
  assert.equal(doesEventOccurOnDate(weekly, '2026-12-20'), true);
  assert.equal(doesEventOccurOnDate(weekly, '2026-12-21'), false);
});

test('toggleEventCompletionForDate handles recurring occurrence dates independently from one-off completion', () => {
  const weekly: PersonalCalendarEvent = {
    id: 'w1',
    title: 'Pazar Denemesi',
    date: '2026-12-13',
    category: 'mock',
    recurrence: 'weekly',
    completed: false,
    createdAt: '2026-12-12T08:00:00.000Z',
  };
  const checkedFirst = toggleEventCompletionForDate(weekly, '2026-12-13');
  assert.equal(isEventCompletedOnDate(checkedFirst, '2026-12-13'), true);
  assert.equal(isEventCompletedOnDate(checkedFirst, '2026-12-20'), false);

  const uncheckedFirst = toggleEventCompletionForDate(checkedFirst, '2026-12-13');
  assert.equal(isEventCompletedOnDate(uncheckedFirst, '2026-12-13'), false);
});

test('getItemsForDate and getUpcomingCalendarItems combine calendar events and exam countdown targets cleanly', () => {
  const seed = createGuestSeedCalendarEvents('2026-12-12');
  const targets = [
    {
      id: 'target-vize',
      title: 'Vize Sınavı',
      targetDate: '2026-12-15',
      targetTime: '09:30',
    },
  ];
  const day15 = getItemsForDate(seed, targets, '2026-12-15');
  assert.equal(day15.targets.length, 1);
  assert.equal(day15.targets[0].title, 'Vize Sınavı');
  assert.equal(day15.events.some((e) => e.id === 'evt-demo-study-camp'), true);

  const upcoming = getUpcomingCalendarItems(seed, targets, '2026-12-12', 10);
  // Multi-day camp should appear once in upcoming summary, weekly Sunday should appear twice (Dec 13 & Dec 20)
  const campCount = upcoming.filter((u) => u.event?.id === 'evt-demo-study-camp').length;
  const mockCount = upcoming.filter((u) => u.event?.id === 'evt-demo-weekly-mock').length;
  assert.equal(campCount, 1);
  assert.equal(mockCount, 2);
  assert.equal(upcoming.some((u) => u.kind === 'target' && u.title === 'Vize Sınavı'), true);
});

test('sanitizePersonalCalendarEvent rejects invalid payloads and normalizes optional fields', () => {
  assert.equal(sanitizePersonalCalendarEvent(null), null);
  assert.equal(sanitizePersonalCalendarEvent({ id: 'bad id', title: 'X', date: '2026-12-12' }), null);
  assert.equal(sanitizePersonalCalendarEvent({ id: 'ok', title: '', date: '2026-12-12' }), null);
  assert.equal(sanitizePersonalCalendarEvent({ id: 'ok', title: 'X', date: '12-12-2026' }), null);

  const clean = sanitizePersonalCalendarEvent({
    id: 'evt-1',
    title: '  Matematik Etütü  ',
    date: '2026-12-12',
    endDate: '2026-12-10', // invalid because < date, should be stripped
    time: '14:30',
    category: 'study',
    note: '  Konu tekrarı  ',
    recurrence: 'none',
    completed: false,
    createdAt: '2026-12-12T08:00:00.000Z',
  });
  assert.ok(clean);
  assert.equal(clean.title, 'Matematik Etütü');
  assert.equal(clean.endDate, undefined);
  assert.equal(clean.time, '14:30');
  assert.equal(clean.note, 'Konu tekrarı');
});
