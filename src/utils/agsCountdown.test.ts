import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoursePlaylist } from '../types/study';
import {
  AGS_2027_MILESTONES,
  AGS_EXAM_DATE_ISO,
  AGS_EXAM_SESSIONS,
  DEFAULT_AGS_EXAM_TARGET,
  buildAgsCourseReadinessSummary,
  computeCountdownParts,
  createCustomExamTargetId,
  diffYmdCalendarDays,
  formatRemainingSummaryTurkish,
  formatTargetRemainingSummaryTurkish,
  getMilestoneCountdownInfo,
  getMilestoneStatus,
  getNearestUpcomingTarget,
  padCountdownValue,
  resolveExamTargetSession,
  resolveExamTargets,
  sanitizeExamTargets,
} from './agsCountdown';

function makeCourse(overrides: Partial<CoursePlaylist>): CoursePlaylist {
  return {
    id: 'c1',
    title: 'Örnek Ders',
    category: 'Genel',
    createdAt: '2026-12-01',
    videos: [
      {
        id: 'v1',
        title: 'Ders 1',
        durationSeconds: 1800,
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
    ],
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-07',
      bufferMinutesPerVideo: 0,
    },
    manualDayOverrides: {},
    ...overrides,
  };
}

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

test('AGS_2027_MILESTONES excludes ÖABT and keeps MEB-AGS milestones only', () => {
  assert.equal(Object.keys(AGS_EXAM_SESSIONS).length, 1);
  assert.equal(AGS_2027_MILESTONES.some((m) => /oabt|öabt/i.test(m.id + m.label)), false);
  assert.equal(AGS_2027_MILESTONES.some((m) => m.id === 'ags-exam'), true);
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

test('formats digits with zero padding and computes live milestone countdown labels', () => {
  assert.equal(padCountdownValue(3), '03');
  assert.equal(padCountdownValue(153), '153');
  assert.equal(diffYmdCalendarDays('2027-05-01', '2027-05-08'), 7);

  const appMilestone = AGS_2027_MILESTONES[0]; // 19 – 29 Mart 2027
  assert.equal(getMilestoneStatus(appMilestone, Date.parse('2027-03-01T12:00:00+03:00')), 'upcoming');
  assert.equal(getMilestoneStatus(appMilestone, Date.parse('2027-03-22T12:00:00+03:00')), 'active');
  assert.equal(getMilestoneStatus(appMilestone, Date.parse('2027-04-01T12:00:00+03:00')), 'completed');

  const upcomingInfo = getMilestoneCountdownInfo(
    appMilestone,
    Date.parse('2027-03-09T12:00:00+03:00')
  );
  assert.equal(upcomingInfo.status, 'upcoming');
  assert.equal(upcomingInfo.daysRemaining, 10);
  assert.equal(upcomingInfo.labelText, '10 gün kaldı');

  const activeInfo = getMilestoneCountdownInfo(
    appMilestone,
    Date.parse('2027-03-25T12:00:00+03:00')
  );
  assert.equal(activeInfo.status, 'active');
  assert.equal(activeInfo.daysRemaining, 4);
  assert.equal(activeInfo.labelText, 'Devam ediyor · son 4 gün');

  const doneInfo = getMilestoneCountdownInfo(
    appMilestone,
    Date.parse('2027-04-02T12:00:00+03:00')
  );
  assert.equal(doneInfo.status, 'completed');
  assert.equal(doneInfo.labelText, 'Tamamlandı');
});

test('buildAgsCourseReadinessSummary classifies on-track, tight, late, completed, and excludes trashed/free courses', () => {
  const onTrack = makeCourse({
    id: 'c-ontrack',
    title: 'Matematik',
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-08',
      bufferMinutesPerVideo: 0,
    },
  });

  const tight = makeCourse({
    id: 'c-tight',
    title: 'Coğrafya',
    plan: {
      dailyMinutes: 60,
      goalMode: 'date',
      targetEndDate: '2027-05-05', // 3 days before May 8
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2027-05-05',
      bufferMinutesPerVideo: 0,
    },
  });

  const late = makeCourse({
    id: 'c-late',
    title: 'Tarih',
    plan: {
      dailyMinutes: 60,
      goalMode: 'date',
      targetEndDate: '2027-05-14', // 6 days after May 8
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2027-05-14',
      bufferMinutesPerVideo: 0,
    },
  });

  const completed = makeCourse({
    id: 'c-done',
    title: 'Türkçe',
    videos: [
      {
        id: 'vd1',
        title: 'Bitti',
        durationSeconds: 1200,
        watchedSeconds: 1200,
        completed: true,
        completedAt: '2026-12-05',
        notes: '',
      },
    ],
  });

  const freeCourse = makeCourse({
    id: 'c-free',
    title: 'Serbest Notlar',
    plan: {
      dailyMinutes: 60,
      goalMode: 'free',
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-08',
      bufferMinutesPerVideo: 0,
    },
  });

  const trashed = makeCourse({
    id: 'c-trash',
    title: 'Silinen',
    deletedAt: '2026-12-02T10:00:00Z',
  });

  const summary = buildAgsCourseReadinessSummary(
    [onTrack, tight, late, completed, freeCourse, trashed],
    AGS_EXAM_DATE_ISO,
    '2026-12-08'
  );

  assert.equal(summary.totalPlannedCount, 4);
  assert.equal(summary.freeCourseCount, 1);
  assert.equal(summary.completedPlannedCount, 1);
  assert.equal(summary.onTrackCount, 1);
  assert.equal(summary.tightCount, 1);
  assert.equal(summary.lateCount, 1);

  // Ordered by attention priority: late -> tight -> on-track -> completed
  assert.deepEqual(
    summary.items.map((i) => i.course.id),
    ['c-late', 'c-tight', 'c-ontrack', 'c-done']
  );
  assert.equal(summary.items[0].daysBeforeExam, -6);
  assert.equal(summary.items[1].daysBeforeExam, 3);
  assert.ok((summary.items[2].daysBeforeExam ?? 0) > 100);
  assert.ok(summary.requiredDailyMinutes >= 1);
});

test('sanitizeExamTargets and resolveExamTargets handle defaults, deduplication, bounds, and custom targets', () => {
  // Missing/empty falls back to default MEB-AGS 2027 target
  const fallback = resolveExamTargets(undefined);
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].id, DEFAULT_AGS_EXAM_TARGET.id);
  assert.equal(fallback[0].targetDate, AGS_EXAM_DATE_ISO);

  // Makes duplicate IDs unique, strips invalid entries, and preserves valid custom targets
  const sanitized = sanitizeExamTargets([
    { id: 'vize-1', title: 'Vize Haftası', targetDate: '2027-04-10', targetTime: '09:30' },
    { id: 'vize-1', title: 'Final Haftası', targetDate: '2027-05-12' },
    { id: 'bad', title: '', targetDate: '2027-04-12' },
    { id: 'bad-date', title: 'Invalid', targetDate: '10/04/2027' },
  ]);
  assert.ok(sanitized);
  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].id, 'vize-1');
  assert.equal(sanitized[0].targetTime, '09:30');
  assert.equal(sanitized[1].id, 'vize-1-2');

  const customId = createCustomExamTargetId(['target-abc']);
  assert.ok(customId.startsWith('target-'));
  assert.notEqual(customId, 'target-abc');
});

test('resolveExamTargetSession enables ÖSYM milestones only for official MEB-AGS 2027 target and formats custom targets', () => {
  const officialSession = resolveExamTargetSession(DEFAULT_AGS_EXAM_TARGET);
  assert.equal(officialSession.showOfficialAgsMilestones, true);
  assert.equal(officialSession.session.examDateIso, AGS_EXAM_DATE_ISO);

  const customTarget = {
    id: 'yks-2027',
    title: 'YKS 2027 (TYT)',
    subtitle: 'Üniversite Sınavı',
    targetDate: '2027-06-19',
    targetTime: '10:15',
  };
  const customSession = resolveExamTargetSession(customTarget);
  assert.equal(customSession.showOfficialAgsMilestones, false);
  assert.equal(customSession.session.targetIso, '2027-06-19T10:15:00+03:00');
  assert.equal(/planlı derslerin/i.test(customSession.session.examDurationNote), false);

  const parts = computeCountdownParts(
    customSession.session.targetIso,
    Date.parse('2027-06-09T10:15:00+03:00'),
    customSession.session.cycleStartIso
  );
  assert.equal(parts.days, 10);
  assert.match(formatTargetRemainingSummaryTurkish(customSession.session.title, parts), /10 gün/);
});

test('getNearestUpcomingTarget selects the closest future target and falls back cleanly when all passed', () => {
  const targets = [
    DEFAULT_AGS_EXAM_TARGET, // 2027-05-08
    { id: 'vize', title: 'Vize Haftası', targetDate: '2027-03-15', targetTime: '09:00' },
    { id: 'past', title: 'Eski Deneme', targetDate: '2026-11-01', targetTime: '10:00' },
  ];
  const nowMs = Date.parse('2027-01-10T10:00:00+03:00');
  const nearest = getNearestUpcomingTarget(targets, nowMs);
  assert.equal(nearest.target.id, 'vize');
  assert.ok(nearest.daysLeft !== null && nearest.daysLeft > 60 && nearest.daysLeft < 66);

  const afterAll = getNearestUpcomingTarget(targets, Date.parse('2028-01-01T10:00:00+03:00'));
  assert.equal(afterAll.target.id, DEFAULT_AGS_EXAM_TARGET.id);
  assert.equal(afterAll.daysLeft, null);
});
