import assert from 'node:assert/strict';
import test from 'node:test';
import type { CoursePlaylist } from '../types/study';
import { collectExamPaceAlerts, evaluateCourseExamPace } from './examPace';

function makeCourse(overrides: Partial<CoursePlaylist> = {}): CoursePlaylist {
  return {
    id: 'c-1',
    title: 'AYT Matematik',
    category: 'Matematik',
    createdAt: '2026-12-01',
    plan: {
      dailyMinutes: 30,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-03',
      bufferMinutesPerVideo: 0,
    },
    manualDayOverrides: {},
    videos: [
      { id: 'v1', title: 'Limit', durationSeconds: 3600, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'v2', title: 'Türev', durationSeconds: 3600, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'v3', title: 'İntegral', durationSeconds: 3600, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'v4', title: 'Analitik', durationSeconds: 3600, watchedSeconds: 0, completed: false, notes: '' },
    ],
    ...overrides,
  };
}

test('evaluateCourseExamPace detects at_risk when schedule finishes after examDate and calculates required pace', () => {
  // 4 x 60 min videos = 240 min at 30 min/day -> finishes in 4 days (Dec 3..Dec 6)
  // Exam on Dec 4 -> finishes 2 days late -> at_risk!
  const course = makeCourse({
    plan: {
      dailyMinutes: 30,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-03',
      bufferMinutesPerVideo: 0,
      examDate: '2026-12-04',
    },
  });

  const evalRes = evaluateCourseExamPace(course, '2026-12-03');
  assert.ok(evalRes);
  assert.equal(evalRes.status, 'at_risk');
  assert.equal(evalRes.calendarDaysLeft, 1);
  assert.equal(evalRes.studyDaysUntilExam, 2); // Dec 3 & Dec 4
  assert.equal(evalRes.daysBehind, 2);
  assert.equal(evalRes.requiredDailyMinutes, 120); // 240 min / 2 study days
  assert.equal(evalRes.canAdjustPlanToExam, true);
});

test('evaluateCourseExamPace returns on_track when schedule completes on or before examDate', () => {
  const course = makeCourse({
    plan: {
      dailyMinutes: 120,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-03',
      bufferMinutesPerVideo: 0,
      examDate: '2026-12-08',
    },
  });

  const evalRes = evaluateCourseExamPace(course, '2026-12-03');
  assert.ok(evalRes);
  assert.equal(evalRes.status, 'on_track');
  assert.equal(evalRes.daysBehind, 0);
});

test('evaluateCourseExamPace handles past, today, completed, and missing examDate cleanly', () => {
  const noExam = makeCourse();
  assert.equal(evaluateCourseExamPace(noExam, '2026-12-03'), null);

  const pastExam = makeCourse({
    plan: { ...noExam.plan, examDate: '2026-12-01' },
  });
  assert.equal(evaluateCourseExamPace(pastExam, '2026-12-03')?.status, 'past');

  const todayExam = makeCourse({
    plan: { ...noExam.plan, examDate: '2026-12-03' },
  });
  assert.equal(evaluateCourseExamPace(todayExam, '2026-12-03')?.status, 'today');

  const completedExam = makeCourse({
    plan: { ...noExam.plan, examDate: '2026-12-01' },
    videos: noExam.videos.map((v) => ({ ...v, completed: true })),
  });
  assert.equal(evaluateCourseExamPace(completedExam, '2026-12-03')?.status, 'completed');
});

test('collectExamPaceAlerts ignores trashed courses and sorts urgent exams first', () => {
  const today = '2026-12-03';
  const onTrack = makeCourse({
    id: 'c-ok',
    plan: { dailyMinutes: 120, studyDays: [0, 1, 2, 3, 4, 5, 6], playbackSpeed: 1, startDate: today, bufferMinutesPerVideo: 0, examDate: '2026-12-20' },
  });
  const atRisk = makeCourse({
    id: 'c-risk',
    plan: { dailyMinutes: 30, studyDays: [0, 1, 2, 3, 4, 5, 6], playbackSpeed: 1, startDate: today, bufferMinutesPerVideo: 0, examDate: '2026-12-04' },
  });
  const trashed = makeCourse({
    id: 'c-trash',
    deletedAt: '2026-12-03T01:00:00.000Z',
    plan: { dailyMinutes: 30, studyDays: [0, 1, 2, 3, 4, 5, 6], playbackSpeed: 1, startDate: today, bufferMinutesPerVideo: 0, examDate: '2026-12-03' },
  });

  const alerts = collectExamPaceAlerts([onTrack, trashed, atRisk], today);
  assert.deepEqual(
    alerts.map((a) => a.course.id),
    ['c-risk', 'c-ok']
  );
});
