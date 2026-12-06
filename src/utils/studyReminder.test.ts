import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildReminderNotificationPayload,
  isValidReminderTime,
  normalizeReminderSettings,
  shouldTriggerStudyReminder,
} from './studyReminder';
import { buildTodayDashboardData } from './todaySummary';

test('isValidReminderTime and normalizeReminderSettings validate 24h HH:MM strings', () => {
  assert.equal(isValidReminderTime('08:30'), true);
  assert.equal(isValidReminderTime('23:59'), true);
  assert.equal(isValidReminderTime('24:00'), false);
  assert.equal(isValidReminderTime('9:00'), false);

  assert.deepEqual(normalizeReminderSettings({ enabled: true, time: 'invalid' }), {
    enabled: true,
    time: '20:00',
  });
});

test('shouldTriggerStudyReminder enforces enabled flag, time threshold, same-day deduplication, and remaining work', () => {
  const base = {
    settings: { enabled: true, time: '20:00' },
    nowTimeHHMM: '20:05',
    todayIso: '2026-12-03',
    lastSentDate: null as string | null,
    totalTodayVideos: 2,
    remainingTodayVideos: 1,
    remainingActiveVideos: 3,
  };

  assert.equal(shouldTriggerStudyReminder(base), true);
  assert.equal(shouldTriggerStudyReminder({ ...base, settings: { enabled: false, time: '20:00' } }), false);
  assert.equal(shouldTriggerStudyReminder({ ...base, nowTimeHHMM: '19:59' }), false);
  assert.equal(shouldTriggerStudyReminder({ ...base, lastSentDate: '2026-12-03' }), false);
  // Do not remind if all today's planned videos are done
  assert.equal(shouldTriggerStudyReminder({ ...base, remainingTodayVideos: 0 }), false);
  // Still remind if no today plan exists (e.g. free mode) and active videos remain
  assert.equal(
    shouldTriggerStudyReminder({ ...base, totalTodayVideos: 0, remainingTodayVideos: 0, remainingActiveVideos: 2 }),
    true
  );
});

test('buildReminderNotificationPayload formats Turkish remaining study summary cleanly', () => {
  const emptySummary = buildTodayDashboardData([], null, '2026-12-03');
  const payload = buildReminderNotificationPayload(emptySummary);
  assert.match(payload.title, /DersRotası/);
  assert.ok(payload.body.length > 10);
});
