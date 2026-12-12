import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedState } from '../data/seedData';
import {
  buildStudyBreakdown,
  buildStudySummary,
  computeManualCompletionMinutes,
  rebuildDailyLogFromCourses,
  reconcileDailyLogWithCourses,
} from './studyStats';
import { applyStudyMinutesLog, applyToggleVideoComplete, createToggleUndoStore } from './videoProgress';

test('buildStudySummary builds continuous 7-day and 30-day windows with totals, averages, and streak', () => {
  const today = '2026-12-10';
  const dailyLog = {
    '2026-12-01': { minutes: 20, completedVideos: 1 }, // outside 7d window, inside 30d
    '2026-12-08': { minutes: 45, completedVideos: 2 },
    '2026-12-09': { minutes: 30, completedVideos: 1 },
    '2026-12-10': { minutes: 60, completedVideos: 2 },
  };

  const weekly = buildStudySummary(dailyLog, 7, today);
  assert.equal(weekly.days.length, 7);
  assert.equal(weekly.days[0].date, '2026-12-04');
  assert.equal(weekly.days[6].date, '2026-12-10');
  assert.equal(weekly.days[6].isToday, true);
  assert.equal(weekly.totalMinutes, 135);
  assert.equal(weekly.totalCompletedVideos, 5);
  assert.equal(weekly.activeDays, 3);
  assert.equal(weekly.avgMinutesPerDay, 19); // Math.round(135 / 7)
  assert.equal(weekly.avgActiveDayMinutes, 45);
  assert.equal(weekly.maxMinutes, 60);
  assert.equal(weekly.peakDay?.date, '2026-12-10');
  assert.equal(weekly.streakDays, 3);

  const monthly = buildStudySummary(dailyLog, 30, today);
  assert.equal(monthly.days.length, 30);
  assert.equal(monthly.days[0].date, '2026-11-11');
  assert.equal(monthly.totalMinutes, 155);
  assert.equal(monthly.totalCompletedVideos, 6);
  assert.equal(monthly.activeDays, 4);
});

test('buildStudySummary picks peakDay from completedVideos when minutes are 0', () => {
  const today = '2026-12-10';
  const summary = buildStudySummary({ '2026-12-09': { minutes: 0, completedVideos: 3 } }, 7, today);
  assert.equal(summary.peakDay?.date, '2026-12-09');
  assert.equal(summary.peakDay?.completedVideos, 3);
});

test('computeManualCompletionMinutes respects playback speed and avoids double-counting already watched videos', () => {
  // 1800s video, 0 watched, 1.5x speed -> 1200s effective = 20 min
  assert.equal(computeManualCompletionMinutes(1800, 0, 1.5), 20);
  // Already watched 90% via player -> 0 extra minutes added on manual toggle
  assert.equal(computeManualCompletionMinutes(1800, 1650, 1), 0);
});

test('rebuildDailyLogFromCourses calculates effective minutes per completedAt and excludes trashed courses', () => {
  const state = createSeedState('2026-12-10');
  // Put second course in trash so its completed video on 2026-12-09 is excluded
  const courses = state.courses.map((c, idx) =>
    idx === 1 ? { ...c, deletedAt: '2026-12-10T10:00:00.000Z' } : c
  );

  const rebuilt = rebuildDailyLogFromCourses(courses, '2026-12-10');
  // course 0: 1.25x speed; tm-1 (1840s -> 25m) on 2026-12-08; tm-2 & tm-3 (2115s + 1520s -> 28m + 20m = 48m) on 2026-12-09
  assert.deepEqual(rebuilt['2026-12-08'], {
    minutes: 25,
    completedVideos: 1,
    byCourse: { [courses[0].id]: 25 },
  });
  assert.deepEqual(rebuilt['2026-12-09'], {
    minutes: 48,
    completedVideos: 2,
    byCourse: { [courses[0].id]: 48 },
  });
  assert.equal(rebuilt['2026-12-10'], undefined);
});

test('reconcileDailyLogWithCourses preserves Pomodoro-only days while healing orphaned or zero-minute video logs', () => {
  const state = createSeedState('2026-12-10');
  const courses = state.courses;

  const corruptedLog = {
    '2026-12-08': { minutes: 0, completedVideos: 1 }, // missing minutes
    '2026-12-09': { minutes: 300, completedVideos: 9 }, // orphaned/inflated from deleted test list
    '2026-12-10': { minutes: 25, completedVideos: 0 }, // pure Pomodoro day
    '2026-12-05': { minutes: 40, completedVideos: 2 }, // deleted course left ghost entry
  };

  const result = reconcileDailyLogWithCourses(corruptedLog, courses, '2026-12-10');
  assert.equal(result.changed, true);
  assert.deepEqual(result.dailyLog['2026-12-08'], {
    minutes: 25,
    completedVideos: 1,
    byCourse: { [courses[0].id]: 25 },
  });
  assert.deepEqual(result.dailyLog['2026-12-09'], {
    minutes: 75,
    completedVideos: 3,
    byCourse: { [courses[0].id]: 48, [courses[1].id]: 27 },
  });
  assert.deepEqual(result.dailyLog['2026-12-10'], { minutes: 25, completedVideos: 0 });
  assert.equal(result.dailyLog['2026-12-05'], undefined);

  // Re-running on reconciled output is a strict no-op
  const second = reconcileDailyLogWithCourses(result.dailyLog, courses, '2026-12-10');
  assert.equal(second.changed, false);
  assert.equal(second.dailyLog, result.dailyLog);
});

test('buildStudyBreakdown computes category and course shares with 100% sum, legacy fallback, and imbalance notice', () => {
  const state = createSeedState('2026-12-10');
  const [mathCourse, historyCourse] = state.courses;

  // Legacy log without byCourse: falls back to completed videos + unattributed remainder
  const legacyBreakdown = buildStudyBreakdown(
    state.courses,
    {
      '2026-12-08': { minutes: 25, completedVideos: 1 },
      '2026-12-09': { minutes: 75, completedVideos: 3 },
    },
    7,
    '2026-12-10'
  );
  assert.equal(legacyBreakdown.totalMinutes, 100);
  assert.equal(legacyBreakdown.byCourse[0].courseId, mathCourse.id);
  assert.equal(legacyBreakdown.byCourse[0].minutes, 73);
  assert.equal(legacyBreakdown.byCourse[0].percent, 73);
  assert.equal(legacyBreakdown.byCourse[1].courseId, historyCourse.id);
  assert.equal(legacyBreakdown.byCourse[1].minutes, 27);
  assert.equal(legacyBreakdown.byCourse[1].percent, 27);
  assert.equal(
    legacyBreakdown.byCategory.reduce((sum, item) => sum + item.percent, 0),
    100
  );
  assert.ok(legacyBreakdown.dominantCategoryNotice?.includes('%73'));

  // Explicit byCourse log takes precedence and respects rangeDays (7d vs 30d)
  const explicitLog = {
    '2026-11-20': {
      minutes: 100,
      completedVideos: 2,
      byCourse: { [historyCourse.id]: 100 },
    },
    '2026-12-10': {
      minutes: 60,
      completedVideos: 1,
      byCourse: { [mathCourse.id]: 30, [historyCourse.id]: 30 },
    },
  };
  const weekly = buildStudyBreakdown(state.courses, explicitLog, 7, '2026-12-10');
  assert.equal(weekly.totalMinutes, 60);
  assert.equal(weekly.byCategory[0].percent, 50);
  assert.equal(weekly.byCategory[1].percent, 50);
  assert.equal(weekly.dominantCategoryNotice, null);

  const monthly = buildStudyBreakdown(state.courses, explicitLog, 30, '2026-12-10');
  assert.equal(monthly.totalMinutes, 160);
  assert.equal(monthly.byCourse[0].courseId, historyCourse.id);
  assert.equal(monthly.byCourse[0].minutes, 130);
  assert.equal(monthly.byCourse[0].percent, 81);
  assert.equal(monthly.byCourse[1].percent, 19);
});

test('applyStudyMinutesLog and applyToggleVideoComplete maintain dailyLog.byCourse accurately on log and undo', () => {
  const base = createSeedState('2026-12-10');
  const course = base.courses[0];
  const uncompletedVideo = course.videos.find((v) => !v.completed)!;
  const initialTodayMins = base.dailyLog['2026-12-10']?.minutes ?? 0;

  const afterLog = applyStudyMinutesLog(base, 15, '2026-12-10', course.id);
  assert.equal(afterLog.dailyLog['2026-12-10']?.minutes, initialTodayMins + 15);
  assert.equal(afterLog.dailyLog['2026-12-10']?.byCourse?.[course.id], 15);

  const undoStore = createToggleUndoStore();
  const afterComplete = applyToggleVideoComplete(
    afterLog,
    course.id,
    uncompletedVideo.id,
    '2026-12-10',
    undefined,
    undoStore
  );
  assert.ok((afterComplete.dailyLog['2026-12-10']?.byCourse?.[course.id] ?? 0) > 15);

  const afterUndo = applyToggleVideoComplete(
    afterComplete,
    course.id,
    uncompletedVideo.id,
    '2026-12-10',
    undefined,
    undoStore
  );
  assert.equal(afterUndo.dailyLog['2026-12-10']?.minutes, initialTodayMins + 15);
  assert.equal(afterUndo.dailyLog['2026-12-10']?.byCourse?.[course.id], 15);
});
