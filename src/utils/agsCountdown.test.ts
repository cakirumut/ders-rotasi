import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGS_2027_MILESTONES,
  AGS_EXAM_SESSIONS,
  computeCountdownParts,
  formatRemainingSummaryTurkish,
  getMilestoneStatus,
  padCountdownValue,
} from './agsCountdown';

test('computes accurate days, hours, minutes, and seconds before MEB-AGS 2027', () => {
  // 2026-12-06T10:15:00+03:00 -> exactly 153 days before 2027-05-08T10:15:00+03:00
  const nowMs = Date.parse('2026-12-06T10:15:00+03:00');
  const parts = computeCountdownParts(
    AGS_EXAM_SESSIONS.ags.targetIso,
    nowMs,
    AGS_EXAM_SESSIONS.ags.cycleStartIso
  );

  assert.equal(parts.isPassed, false);
  assert.equal(parts.isExamDay, false);
  assert.equal(parts.days, 153);
  assert.equal(parts.hours, 0);
  assert.equal(parts.minutes, 0);
  assert.equal(parts.seconds, 0);
  assert.equal(parts.approxWeeks, 22);
  assert.ok(parts.progressPercent > 40 && parts.progressPercent < 55);
});

test('computes ÖABT 2027 exactly 1 day after MEB-AGS 2027', () => {
  const nowMs = Date.parse('2026-12-06T10:15:00+03:00');
  const ags = computeCountdownParts(AGS_EXAM_SESSIONS.ags.targetIso, nowMs);
  const oabt = computeCountdownParts(AGS_EXAM_SESSIONS.oabt.targetIso, nowMs);

  assert.equal(oabt.days - ags.days, 1);
  assert.equal(oabt.hours, ags.hours);
});

test('handles sub-day countdown and same exam day detection in Turkey timezone', () => {
  const nowMs = Date.parse('2027-05-08T08:10:45+03:00');
  const parts = computeCountdownParts(AGS_EXAM_SESSIONS.ags.targetIso, nowMs);

  assert.equal(parts.isPassed, false);
  assert.equal(parts.isExamDay, true);
  assert.equal(parts.days, 0);
  assert.equal(parts.hours, 2);
  assert.equal(parts.minutes, 4);
  assert.equal(parts.seconds, 15);
  assert.match(formatRemainingSummaryTurkish(AGS_EXAM_SESSIONS.ags, parts), /2 saat 4 dakika/);
});

test('clamps countdown to zero when exam timestamp has passed', () => {
  const nowMs = Date.parse('2027-05-08T12:00:00+03:00');
  const parts = computeCountdownParts(
    AGS_EXAM_SESSIONS.ags.targetIso,
    nowMs,
    AGS_EXAM_SESSIONS.ags.cycleStartIso
  );

  assert.equal(parts.isPassed, true);
  assert.equal(parts.isExamDay, true);
  assert.equal(parts.days, 0);
  assert.equal(parts.hours, 0);
  assert.equal(parts.minutes, 0);
  assert.equal(parts.seconds, 0);
  assert.equal(parts.progressPercent, 100);
});

test('formats digits with zero padding and tracks milestone statuses', () => {
  assert.equal(padCountdownValue(3), '03');
  assert.equal(padCountdownValue(153), '153');

  const appMilestone = AGS_2027_MILESTONES[0];
  assert.equal(getMilestoneStatus(appMilestone, Date.parse('2027-03-01T12:00:00+03:00')), 'upcoming');
  assert.equal(getMilestoneStatus(appMilestone, Date.parse('2027-03-22T12:00:00+03:00')), 'active');
  assert.equal(getMilestoneStatus(appMilestone, Date.parse('2027-04-01T12:00:00+03:00')), 'completed');
});
