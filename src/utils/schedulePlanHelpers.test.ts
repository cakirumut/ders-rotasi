import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoursePlaylist, ScheduledDay, StudyPlanSettings } from '../types/study';
import {
  areStudyDaysEqual,
  areStudyPlansEqual,
  buildFirstUncompletedPartMap,
  cloneStudyPlan,
  computeScheduleSummary,
  filterScheduleDays,
} from './schedulePlanHelpers';

function makePlan(overrides: Partial<StudyPlanSettings> = {}): StudyPlanSettings {
  return {
    dailyMinutes: 60,
    goalMode: 'minutes',
    studyDays: [5, 1, 3],
    playbackSpeed: 1,
    startDate: '2026-12-07',
    bufferMinutesPerVideo: 0,
    ...overrides,
  };
}

test('cloneStudyPlan sorts studyDays and creates an independent copy', () => {
  const original = makePlan({ studyDays: [5, 1, 3] });
  const cloned = cloneStudyPlan(original);
  assert.deepEqual(cloned.studyDays, [1, 3, 5]);
  cloned.studyDays.push(6);
  assert.deepEqual(original.studyDays, [5, 1, 3]);
});

test('areStudyDaysEqual and areStudyPlansEqual ignore weekday ordering and normalize default goalMode', () => {
  assert.equal(areStudyDaysEqual([1, 2, 3], [3, 1, 2]), true);
  assert.equal(areStudyDaysEqual([1, 2], [1, 2, 3]), false);

  const p1 = makePlan({ goalMode: undefined, studyDays: [1, 3, 5] });
  const p2 = makePlan({ goalMode: 'minutes', studyDays: [5, 3, 1] });
  assert.equal(areStudyPlansEqual(p1, p2), true);

  const p3 = makePlan({ goalMode: 'days', targetDays: 14 });
  assert.equal(areStudyPlansEqual(p2, p3), false);
});

test('computeScheduleSummary aggregates remaining effective time, counts, and finish date', () => {
  const plan = makePlan({ playbackSpeed: 2 });
  const videos: CoursePlaylist['videos'] = [
    {
      id: 'v1',
      title: 'Done',
      durationSeconds: 1200,
      watchedSeconds: 1200,
      completed: true,
      notes: '',
    },
    {
      id: 'v2',
      title: 'Half',
      durationSeconds: 1200,
      watchedSeconds: 600,
      completed: false,
      notes: '',
    },
  ];
  const schedule: ScheduledDay[] = [
    {
      date: '2026-12-07',
      dayOfWeek: 1,
      videos: [],
      segments: [],
      rawTotalSeconds: 1200,
      effectiveTotalSeconds: 600,
      completedCount: 1,
      isCompletedDay: true,
      isToday: false,
      isPast: true,
    },
    {
      date: '2026-12-09',
      dayOfWeek: 3,
      videos: [],
      segments: [],
      rawTotalSeconds: 600,
      effectiveTotalSeconds: 300,
      completedCount: 0,
      isCompletedDay: false,
      isToday: true,
      isPast: false,
    },
  ];

  const summary = computeScheduleSummary(videos, plan, schedule);
  assert.equal(summary.finishDate, '2026-12-09');
  assert.equal(summary.remainingStudyDays, 1);
  assert.equal(summary.totalStudyDays, 2);
  assert.equal(summary.remainingVideoCount, 1);
  assert.equal(summary.totalEffectiveSeconds, 1200);
  assert.equal(summary.remainingEffectiveSeconds, 300);
  assert.equal(summary.watchedEffectiveSeconds, 900);
  assert.equal(summary.watchedPercent, 75);

  assert.equal(filterScheduleDays(schedule, 'all').length, 2);
  assert.deepEqual(
    filterScheduleDays(schedule, 'completed').map((d) => d.date),
    ['2026-12-07']
  );
  assert.deepEqual(
    filterScheduleDays(schedule, 'remaining').map((d) => d.date),
    ['2026-12-09']
  );
});

test('buildFirstUncompletedPartMap tracks earliest incomplete split segment index per video', () => {
  const video: CoursePlaylist['videos'][number] = {
    id: 'v1',
    title: 'Long',
    durationSeconds: 3600,
    watchedSeconds: 1200,
    completed: false,
    notes: '',
  };
  const schedule: ScheduledDay[] = [
    {
      date: '2026-12-07',
      dayOfWeek: 1,
      videos: [video],
      segments: [
        {
          video,
          partIndex: 1,
          totalParts: 3,
          startSeconds: 0,
          endSeconds: 1200,
          rawSeconds: 1200,
          effectiveSeconds: 1200,
        },
        {
          video,
          partIndex: 2,
          totalParts: 3,
          startSeconds: 1200,
          endSeconds: 2400,
          rawSeconds: 1200,
          effectiveSeconds: 1200,
        },
      ],
      rawTotalSeconds: 2400,
      effectiveTotalSeconds: 2400,
      completedCount: 1,
      isCompletedDay: false,
      isToday: true,
      isPast: false,
    },
    {
      date: '2026-12-08',
      dayOfWeek: 2,
      videos: [video],
      segments: [
        {
          video,
          partIndex: 3,
          totalParts: 3,
          startSeconds: 2400,
          endSeconds: 3600,
          rawSeconds: 1200,
          effectiveSeconds: 1200,
        },
      ],
      rawTotalSeconds: 1200,
      effectiveTotalSeconds: 1200,
      completedCount: 0,
      isCompletedDay: false,
      isToday: false,
      isPast: false,
    },
  ];

  const map = buildFirstUncompletedPartMap(schedule);
  assert.equal(map.get('v1'), 2);
});
