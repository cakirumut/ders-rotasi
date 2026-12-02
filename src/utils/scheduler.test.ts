import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoursePlaylist } from '../types/study';
import {
  calculateRequiredDailyMinutes,
  computeCourseMetrics,
  computeStudyStreak,
  generateStudySchedule,
  getEffectiveVideoSeconds,
} from './scheduler';

function makeSampleCourse(overrides?: Partial<CoursePlaylist>): CoursePlaylist {
  return {
    id: 'c1',
    title: 'Test Kursu',
    category: 'Matematik',
    createdAt: '2026-12-01',
    videos: [
      { id: 'v1', title: 'Ders 1', durationSeconds: 1800, watchedSeconds: 1800, completed: true, completedAt: '2026-12-01', notes: '' },
      { id: 'v2', title: 'Ders 2', durationSeconds: 1800, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'v3', title: 'Ders 3', durationSeconds: 2400, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'v4', title: 'Ders 4', durationSeconds: 3600, watchedSeconds: 0, completed: false, notes: '' },
    ],
    plan: {
      dailyMinutes: 60,
      studyDays: [1, 2, 3, 4, 5], // Mon-Fri
      playbackSpeed: 1,
      startDate: '2026-12-01', // Tuesday
      bufferMinutesPerVideo: 0,
    },
    manualDayOverrides: {},
    ...overrides,
  };
}

test('getEffectiveVideoSeconds adjusts for playback speed and buffer', () => {
  assert.equal(getEffectiveVideoSeconds(3600, { playbackSpeed: 1.5, bufferMinutesPerVideo: 5 }), 2700);
  assert.equal(getEffectiveVideoSeconds(1800, { playbackSpeed: 2, bufferMinutesPerVideo: 0 }), 900);
});

test('generateStudySchedule respects daily budget, weekdays, and skips weekends', () => {
  const course = makeSampleCourse();
  const schedule = generateStudySchedule(course, '2026-12-01');

  // v1 (30m) is completed on 2026-12-01.
  // v2 (30m) fits on 2026-12-01 (total 60m -> advances cursor to 2026-12-02).
  // v3 (40m) goes on 2026-12-02.
  // v4 (60m) cannot fit on 2026-12-02 (40+60 > 69m grace), goes on 2026-12-03.
  assert.equal(schedule.length, 3);
  assert.equal(schedule[0].date, '2026-12-01');
  assert.deepEqual(schedule[0].videos.map((v) => v.id), ['v1', 'v2']);
  assert.equal(schedule[1].date, '2026-12-02');
  assert.deepEqual(schedule[1].videos.map((v) => v.id), ['v3']);
  assert.equal(schedule[2].date, '2026-12-03');
  assert.deepEqual(schedule[2].videos.map((v) => v.id), ['v4']);
});

test('generateStudySchedule handles a video longer than daily budget without looping', () => {
  const course = makeSampleCourse({
    videos: [
      { id: 'big', title: 'Uzun Ders', durationSeconds: 7200, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'small', title: 'Kısa Ders', durationSeconds: 900, watchedSeconds: 0, completed: false, notes: '' },
    ],
    plan: {
      dailyMinutes: 30,
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-04', // Friday
      bufferMinutesPerVideo: 0,
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-04');
  assert.equal(schedule.length, 2);
  assert.equal(schedule[0].date, '2026-12-04'); // Friday
  assert.equal(schedule[1].date, '2026-12-07'); // Skips Sat/Sun to Monday
});

test('generateStudySchedule preserves manualDayOverrides', () => {
  const course = makeSampleCourse({
    manualDayOverrides: { v4: '2026-12-10' },
  });
  const schedule = generateStudySchedule(course, '2026-12-01');
  const dec10 = schedule.find((d) => d.date === '2026-12-10');
  assert.ok(dec10);
  assert.deepEqual(dec10.videos.map((v) => v.id), ['v4']);
});

test('computeCourseMetrics and computeStudyStreak calculate accurate progress', () => {
  const course = makeSampleCourse();
  const schedule = generateStudySchedule(course, '2026-12-01');
  const metrics = computeCourseMetrics(course, schedule, '2026-12-01');

  assert.equal(metrics.totalVideos, 4);
  assert.equal(metrics.completedVideos, 1);
  assert.equal(metrics.remainingVideos, 3);
  assert.equal(metrics.totalSeconds, 9600);
  assert.equal(metrics.completedSeconds, 1800);
  assert.equal(metrics.remainingSeconds, 7800);
  assert.equal(metrics.completionPercent, 19);
  assert.equal(metrics.estimatedFinishDate, '2026-12-03');
  assert.equal(metrics.streakDays, 1);

  assert.equal(
    computeStudyStreak(new Set(['2026-11-29', '2026-11-30', '2026-12-01']), '2026-12-01'),
    3
  );
});

test('calculateRequiredDailyMinutes estimates needed pace for target date', () => {
  const course = makeSampleCourse();
  // Remaining: 1800 + 2400 + 3600 = 7800s = 130 min over 2 study days (Dec 1, Dec 2) -> 65 min/day
  const needed = calculateRequiredDailyMinutes(course, '2026-12-02', '2026-12-01');
  assert.equal(needed, 65);

  // Very distant target clamps cleanly to slider minimum (20 min), never below slider range
  const relaxed = calculateRequiredDailyMinutes(course, '2027-06-01', '2026-12-01');
  assert.equal(relaxed, 20);
});
