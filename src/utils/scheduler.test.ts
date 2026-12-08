import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoursePlaylist } from '../types/study';
import {
  computeCourseMetrics,
  computeSchedulePaceSummary,
  computeStudyStreak,
  computeSuggestedTargetDays,
  countStudyDaysBetween,
  generateStudySchedule,
  getEffectiveVideoSeconds,
  hasOverdueScheduleVideos,
  partitionVideosBalanced,
  replanOverdueCourse,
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

test('generateStudySchedule splits a video longer than daily budget across study days cleanly', () => {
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
  // 120m @ 30m/day = 4 parts (Fri, Mon, Tue, Wed) + 15m small video (Thu)
  assert.equal(schedule.length, 5);
  assert.deepEqual(
    schedule.map((d) => d.date),
    ['2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']
  );

  const bigSegments = schedule.flatMap((d) => d.segments.filter((s) => s.video.id === 'big'));
  assert.equal(bigSegments.length, 4);
  assert.equal(bigSegments[0].startSeconds, 0);
  assert.equal(bigSegments[bigSegments.length - 1].endSeconds, 7200);
  assert.equal(
    bigSegments.reduce((sum, s) => sum + s.rawSeconds, 0),
    7200
  );
  for (let i = 0; i < bigSegments.length; i++) {
    assert.equal(bigSegments[i].partIndex, i + 1);
    assert.equal(bigSegments[i].totalParts, 4);
    if (i > 0) {
      assert.equal(bigSegments[i].startSeconds, bigSegments[i - 1].endSeconds);
    }
  }
  assert.deepEqual(
    schedule[4].segments.map((s) => s.video.id),
    ['small']
  );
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

test('partitionVideosBalanced preserves strict order and minimizes daily load variance', () => {
  // Variable durations [10m, 10m, 40m, 40m] over 3 days -> [10+10], [40], [40]
  const groups = partitionVideosBalanced([600, 600, 2400, 2400], 3);
  assert.deepEqual(groups, [[0, 1], [2], [3]]);

  // When targetDays > video count, distributes 1 video per day without empty gaps
  const sparse = partitionVideosBalanced([600, 1200, 900], 10);
  assert.deepEqual(sparse, [[0], [1], [2]]);

  // Single day puts all videos together in order
  const single = partitionVideosBalanced([600, 1200, 900], 1);
  assert.deepEqual(single, [[0, 1, 2]]);
});

test('generateStudySchedule in days mode balances variable video lengths across target study days', () => {
  const course = makeSampleCourse({
    videos: [
      { id: 'a1', title: 'Kısa 1', durationSeconds: 600, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'a2', title: 'Kısa 2', durationSeconds: 600, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'a3', title: 'Kısa 3', durationSeconds: 1200, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'a4', title: 'Uzun 4', durationSeconds: 2400, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'a5', title: 'Uzun 5', durationSeconds: 2400, watchedSeconds: 0, completed: false, notes: '' },
    ],
    plan: {
      dailyMinutes: 60,
      goalMode: 'days',
      targetDays: 3,
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-04', // Friday -> Mon Dec 7 -> Tue Dec 8
      bufferMinutesPerVideo: 0,
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-04');
  assert.equal(schedule.length, 3);
  assert.deepEqual(
    schedule.map((d) => d.date),
    ['2026-12-04', '2026-12-07', '2026-12-08']
  );
  // Total = 120m across 3 days -> [10+10+20=40m], [40m], [40m]
  assert.deepEqual(schedule[0].videos.map((v) => v.id), ['a1', 'a2', 'a3']);
  assert.deepEqual(schedule[1].videos.map((v) => v.id), ['a4']);
  assert.deepEqual(schedule[2].videos.map((v) => v.id), ['a5']);

  const pace = computeSchedulePaceSummary(course, schedule);
  assert.equal(pace.avgMinutesPerDay, 40);
  assert.equal(pace.minVideosPerDay, 1);
  assert.equal(pace.maxVideosPerDay, 3);
  assert.equal(pace.paceLabel, 'Ort. 40 dk/gün · Günde 1–3 video');
});

test('generateStudySchedule in date mode fits remaining videos within active days up to targetEndDate', () => {
  // Dec 1 (Tue) .. Dec 8 (Tue) with Mon-Fri = 6 active study days (Tue, Wed, Thu, Fri, Mon, Tue)
  assert.equal(countStudyDaysBetween('2026-12-01', '2026-12-08', [1, 2, 3, 4, 5]), 6);

  const videos = Array.from({ length: 12 }, (_, idx) => ({
    id: `v${idx + 1}`,
    title: `Ders ${idx + 1}`,
    durationSeconds: 1620, // 27 dk each -> 2 videos/day = 54 dk/day over 6 days
    watchedSeconds: 0,
    completed: false,
    notes: '',
  }));

  const course = makeSampleCourse({
    videos,
    plan: {
      dailyMinutes: 54,
      goalMode: 'date',
      targetEndDate: '2026-12-08',
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-01',
      bufferMinutesPerVideo: 0,
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-01');
  assert.equal(schedule.length, 6);
  assert.equal(schedule[schedule.length - 1].date, '2026-12-08');
  assert.equal(computeSchedulePaceSummary(course, schedule).paceLabel, 'Ort. 54 dk/gün · Günde 2 video');

  const suggested = computeSuggestedTargetDays(videos, course.plan);
  assert.ok(suggested >= 3 && suggested <= 12);
});

test('generateStudySchedule in free mode returns empty schedule and null finish date while preserving progress metrics', () => {
  const course = makeSampleCourse({
    plan: {
      dailyMinutes: 60,
      goalMode: 'free',
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1.5,
      startDate: '2026-12-01',
      bufferMinutesPerVideo: 0,
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-05');
  assert.deepEqual(schedule, []);

  const pace = computeSchedulePaceSummary(course, schedule);
  assert.equal(pace.goalMode, 'free');
  assert.equal(pace.estimatedFinishDate, null);
  assert.equal(pace.plannedStudyDays, 0);
  assert.equal(pace.paceLabel, 'Serbest çalışma');

  const metrics = computeCourseMetrics(course, schedule, '2026-12-05');
  assert.equal(metrics.totalVideos, 4);
  assert.equal(metrics.completedVideos, 1);
  assert.equal(metrics.remainingVideos, 3);
  assert.equal(metrics.estimatedFinishDate, null);
  assert.deepEqual(metrics.overdueVideos, []);
  assert.equal(metrics.completionPercent, 19);
});

test('replanOverdueCourse shifts incomplete minutes-mode schedule to today while preserving completedAt', () => {
  const course = makeSampleCourse({
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-01',
      bufferMinutesPerVideo: 0,
    },
  });

  // On 2026-12-08 (Tuesday), v2/v3/v4 scheduled in the past are overdue
  const before = generateStudySchedule(course, '2026-12-08');
  assert.equal(hasOverdueScheduleVideos(before), true);

  const replanned = replanOverdueCourse(course, '2026-12-08');
  assert.notEqual(replanned, course);
  assert.equal(replanned.plan.startDate, '2026-12-08');

  const after = generateStudySchedule(replanned, '2026-12-08');
  assert.equal(hasOverdueScheduleVideos(after), false);

  // Completed video v1 stays on 2026-12-01; incomplete videos start at 2026-12-08
  assert.equal(after[0].date, '2026-12-01');
  assert.deepEqual(after[0].videos.map((v) => v.id), ['v1']);
  assert.equal(after[0].isCompletedDay, true);
  assert.equal(after[1].date, '2026-12-08');
  assert.deepEqual(after[1].videos.map((v) => v.id), ['v2']);
  assert.equal(after[2].date, '2026-12-09');
  assert.deepEqual(after[2].videos.map((v) => v.id), ['v3']);
  assert.equal(after[3].date, '2026-12-10');
  assert.deepEqual(after[3].videos.map((v) => v.id), ['v4']);
});

test('replanOverdueCourse clears past manualDayOverrides on incomplete videos while keeping future & completed overrides', () => {
  const course = makeSampleCourse({
    plan: {
      dailyMinutes: 60,
      goalMode: 'days',
      targetDays: 3,
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-01',
      bufferMinutesPerVideo: 0,
    },
    manualDayOverrides: {
      v1: '2026-12-01', // completed -> preserved
      v2: '2026-12-03', // incomplete & past -> cleared
      v4: '2026-12-11', // incomplete & future -> preserved
    },
  });

  const before = generateStudySchedule(course, '2026-12-08');
  assert.equal(hasOverdueScheduleVideos(before), true);

  const replanned = replanOverdueCourse(course, '2026-12-08');
  assert.equal(replanned.manualDayOverrides.v1, '2026-12-01');
  assert.equal(replanned.manualDayOverrides.v2, undefined);
  assert.equal(replanned.manualDayOverrides.v4, '2026-12-11');

  const after = generateStudySchedule(replanned, '2026-12-08');
  assert.equal(hasOverdueScheduleVideos(after), false);
});

test('replanOverdueCourse returns same reference when course has no overdue videos or is in free mode', () => {
  const upToDate = makeSampleCourse({
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-08',
      bufferMinutesPerVideo: 0,
    },
  });
  assert.equal(replanOverdueCourse(upToDate, '2026-12-08'), upToDate);

  const freeCourse = makeSampleCourse({
    plan: {
      dailyMinutes: 60,
      goalMode: 'free',
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-01',
      bufferMinutesPerVideo: 0,
    },
  });
  assert.equal(replanOverdueCourse(freeCourse, '2026-12-08'), freeCourse);
});

test('generateStudySchedule splits multi-hour videos at 1.25x within daily 90m budget and respects watchedSeconds', () => {
  const course = makeSampleCourse({
    videos: [
      {
        id: 'ags1',
        title: 'GÜN 1 - İslamiyet Öncesi Türk Tarihi',
        durationSeconds: 11555, // 3:12:35
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
      {
        id: 'ags2',
        title: 'GÜN 2 - Türk İslam Devletleri',
        durationSeconds: 8558, // 2:22:38
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
    ],
    plan: {
      dailyMinutes: 90,
      goalMode: 'minutes',
      studyDays: [1, 3, 5], // Mon, Wed, Fri
      playbackSpeed: 1.25,
      startDate: '2026-12-09', // Wednesday
      bufferMinutesPerVideo: 0,
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-09');
  assert.ok(schedule.length >= 3);
  // First day should stay near 90 minutes (never dump the entire 154m effective video in day 1)
  assert.ok(schedule[0].effectiveTotalSeconds <= 90 * 60 + 60);
  assert.equal(schedule[0].segments[0].partIndex, 1);
  assert.ok(schedule[0].segments[0].totalParts >= 2);
  assert.equal(schedule[0].segments[0].startSeconds, 0);

  // Full contiguous coverage for both videos
  for (const vid of course.videos) {
    const segs = schedule.flatMap((d) => d.segments.filter((s) => s.video.id === vid.id));
    assert.ok(segs.length >= 2);
    assert.equal(segs[0].startSeconds, 0);
    assert.equal(segs[segs.length - 1].endSeconds, vid.durationSeconds);
    assert.equal(
      segs.reduce((sum, s) => sum + s.rawSeconds, 0),
      vid.durationSeconds
    );
  }

  // Pace summary counts daily minutes cleanly without exploding beyond daily budget
  const pace = computeSchedulePaceSummary(course, schedule);
  assert.ok(pace.avgMinutesPerDay <= 95);

  // Partially watched first video (e.g. watched 1h 45m = 6300s) only schedules remaining range
  const resumedCourse = makeSampleCourse({
    ...course,
    videos: [
      { ...course.videos[0], watchedSeconds: 6300 },
      course.videos[1],
    ],
  });
  const resumedSchedule = generateStudySchedule(resumedCourse, '2026-12-09');
  const firstVidSegments = resumedSchedule.flatMap((d) =>
    d.segments.filter((s) => s.video.id === 'ags1')
  );
  assert.equal(firstVidSegments[0].startSeconds, 6300);
  assert.equal(firstVidSegments[firstVidSegments.length - 1].endSeconds, 11555);
});



