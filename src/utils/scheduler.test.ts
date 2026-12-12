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
  getSegmentProgress,
  getSegmentResumeStartSeconds,
  hasOverdueScheduleVideos,
  partitionVideosBalanced,
  replanOverdueCourse,
  scopeScheduleOptionsForCourse,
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

test('generateStudySchedule deducts today dailyLog minutes, blocks extra videos/parts once today quota is exhausted, and prevents false overdue for compliant users', () => {
  const course = makeSampleCourse({
    videos: [
      { id: 'u1', title: 'Uzun 1', durationSeconds: 7200, watchedSeconds: 3600, completed: false, notes: '' }, // 60m left
      { id: 'u2', title: 'Uzun 2', durationSeconds: 3600, watchedSeconds: 0, completed: false, notes: '' }, // 60m
    ],
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-08', // yesterday
      bufferMinutesPerVideo: 0,
    },
  });

  // User already studied 60m yesterday (completing half of u1) and 60m today (e.g. Pomodoro/other lesson)
  const schedule = generateStudySchedule(course, '2026-12-09', {
    dailyLog: {
      '2026-12-08': { minutes: 60, completedVideos: 0 },
      '2026-12-09': { minutes: 60, completedVideos: 0 },
    },
  });

  // Compliant user must NOT look overdue on yesterday, and nothing new is added to today (2026-12-09)
  assert.equal(hasOverdueScheduleVideos(schedule), false);
  assert.equal(schedule.some((d) => d.date === '2026-12-08'), false);
  assert.equal(schedule.some((d) => d.date === '2026-12-09'), false);
  assert.equal(schedule[0].date, '2026-12-10');
  assert.deepEqual(schedule[0].videos.map((v) => v.id), ['u1']);

  // Partial watch today (40m logged of 60m budget) leaves only 20m for today; 30m whole video moves to tomorrow
  const partialCourse = makeSampleCourse({
    videos: [
      { id: 'p1', title: 'Video 1', durationSeconds: 1800, watchedSeconds: 0, completed: false, notes: '' }, // 30m
    ],
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-09',
      bufferMinutesPerVideo: 0,
    },
  });
  const partialSchedule = generateStudySchedule(partialCourse, '2026-12-09', {
    dailyLog: { '2026-12-09': { minutes: 40, completedVideos: 0 } },
  });
  assert.equal(partialSchedule[0].date, '2026-12-10');

  // Checked split segment stays visible & checked on today while remaining part moves to next day
  const splitCourse = makeSampleCourse({
    videos: [
      { id: 's1', title: 'Split Ders', durationSeconds: 7200, watchedSeconds: 3600, completed: false, notes: '' },
    ],
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-09',
      bufferMinutesPerVideo: 0,
    },
  });
  const checkedSchedule = generateStudySchedule(splitCourse, '2026-12-09', {
    dailyLog: { '2026-12-09': { minutes: 60, completedVideos: 0 } },
    checkedSegmentsToday: [
      { courseId: splitCourse.id, videoId: 's1', dateIso: '2026-12-09', startSeconds: 0, endSeconds: 3600 },
    ],
  });
  assert.equal(checkedSchedule.length, 2);
  assert.equal(checkedSchedule[0].date, '2026-12-09');
  assert.equal(checkedSchedule[0].isCompletedDay, true);
  assert.equal(checkedSchedule[0].segments[0].partIndex, 1);
  assert.equal(checkedSchedule[0].segments[0].totalParts, 2);
  assert.equal(checkedSchedule[1].date, '2026-12-10');
  assert.equal(checkedSchedule[1].segments[0].startSeconds, 3600);
  assert.equal(checkedSchedule[1].segments[0].partIndex, 2);
  assert.equal(checkedSchedule[1].segments[0].totalParts, 2);
});

test('days mode keeps finish date anchored to plan.startDate across days and accounts for watchedSeconds in days & date modes', () => {
  const videos = Array.from({ length: 6 }, (_, i) => ({
    id: `d${i + 1}`,
    title: `Ders ${i + 1}`,
    durationSeconds: 1800,
    watchedSeconds: 0,
    completed: false,
    notes: '',
  }));

  const daysCourse = makeSampleCourse({
    videos,
    plan: {
      dailyMinutes: 60,
      goalMode: 'days',
      targetDays: 5, // Mon..Fri from Dec 1 (Tue) => Tue Dec 1, Wed Dec 2, Thu Dec 3, Fri Dec 4, Mon Dec 7
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-01',
      bufferMinutesPerVideo: 0,
    },
  });

  const day1Schedule = generateStudySchedule(daysCourse, '2026-12-01');
  assert.equal(day1Schedule[day1Schedule.length - 1].date, '2026-12-07');

  // Advance today to Thursday Dec 3 (user completed d1..d2 earlier); finish date must remain Monday Dec 7 (not slide to Dec 9!)
  const progressedDaysCourse: CoursePlaylist = {
    ...daysCourse,
    videos: daysCourse.videos.map((v, idx) =>
      idx < 2 ? { ...v, completed: true, watchedSeconds: v.durationSeconds, completedAt: '2026-12-02' } : v
    ),
  };
  const day3Schedule = generateStudySchedule(progressedDaysCourse, '2026-12-03', {
    dailyLog: { '2026-12-02': { minutes: 60, completedVideos: 2 } },
  });
  assert.equal(day3Schedule[day3Schedule.length - 1].date, '2026-12-07');
  assert.equal(hasOverdueScheduleVideos(day3Schedule), false);

  // Half-watched video in days & date modes uses remaining duration, startSeconds, and balance
  const halfWatchedCourse = makeSampleCourse({
    videos: [
      { id: 'hw1', title: 'Yarım 1', durationSeconds: 3600, watchedSeconds: 2700, completed: false, notes: '' }, // 15m left
      { id: 'hw2', title: 'Video 2', durationSeconds: 900, watchedSeconds: 0, completed: false, notes: '' }, // 15m
      { id: 'hw3', title: 'Video 3', durationSeconds: 1800, watchedSeconds: 0, completed: false, notes: '' }, // 30m
    ],
    plan: {
      dailyMinutes: 30,
      goalMode: 'date',
      targetEndDate: '2026-12-02', // 2 days: Dec 1 and Dec 2
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: '2026-12-01',
      bufferMinutesPerVideo: 0,
    },
  });
  const halfSchedule = generateStudySchedule(halfWatchedCourse, '2026-12-01');
  assert.equal(halfSchedule.length, 2);
  // Optimal balance groups [hw1(15m) + hw2(15m) = 30m] on day 1 and [hw3(30m)] on day 2
  assert.deepEqual(halfSchedule[0].videos.map((v) => v.id), ['hw1', 'hw2']);
  assert.equal(halfSchedule[0].segments[0].startSeconds, 2700);
  assert.equal(halfSchedule[0].segments[0].effectiveSeconds, 900);
  assert.deepEqual(halfSchedule[1].videos.map((v) => v.id), ['hw3']);

  const suggested = computeSuggestedTargetDays(halfWatchedCourse.videos, halfWatchedCourse.plan);
  assert.ok(suggested >= 1 && suggested <= 3);
});

test('manualDayOverrides keeps long videos split from the override date and respects watchedSeconds', () => {
  // 192m video at 1.25x = 154m effective, dailyMinutes = 90 -> normally splits into Part 1/2 (90m) + Part 2/2 (64m)
  const course = makeSampleCourse({
    videos: [
      { id: 'v1', title: 'Tarih 1', durationSeconds: 11520, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'v2', title: 'Tarih 2', durationSeconds: 3600, watchedSeconds: 0, completed: false, notes: '' },
    ],
    plan: {
      dailyMinutes: 90,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1.25,
      startDate: '2026-12-10',
      bufferMinutesPerVideo: 0,
    },
    manualDayOverrides: {
      v1: '2026-12-11', // shifted 1 day forward
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-10');
  const v1Segments = schedule.flatMap((d) =>
    d.segments.filter((s) => s.video.id === 'v1').map((s) => ({ date: d.date, ...s }))
  );

  // Must remain split across Dec 11 and Dec 12 rather than collapsing into 1 giant unsplit video on Dec 11
  assert.equal(v1Segments.length, 2);
  assert.equal(v1Segments[0].date, '2026-12-11');
  assert.equal(v1Segments[0].partIndex, 1);
  assert.equal(v1Segments[0].totalParts, 2);
  assert.equal(v1Segments[0].startSeconds, 0);
  assert.equal(v1Segments[1].date, '2026-12-12');
  assert.equal(v1Segments[1].partIndex, 2);
  assert.equal(v1Segments[1].totalParts, 2);
  assert.equal(v1Segments[1].endSeconds, 11520);

  // Partial watch (already watched 1h = 3600s) must also be respected on override date
  const partialCourse: CoursePlaylist = {
    ...course,
    videos: [
      { ...course.videos[0], watchedSeconds: 3600 },
      course.videos[1],
    ],
  };
  const partialSchedule = generateStudySchedule(partialCourse, '2026-12-10');
  const firstV1 = partialSchedule
    .flatMap((d) => d.segments)
    .find((s) => s.video.id === 'v1');
  assert.ok(firstV1);
  assert.equal(firstV1.startSeconds, 3600);
});

test('days and date modes dynamically split multi-hour videos across target days and suggest realistic targetDays', () => {
  // 3 long videos (192m, 180m, 198m) at 1.25x -> ~456m total effective
  const longVideos = [
    { id: 't1', title: 'GÜN 1', durationSeconds: 11520, watchedSeconds: 0, completed: false, notes: '' },
    { id: 't2', title: 'GÜN 2', durationSeconds: 10800, watchedSeconds: 0, completed: false, notes: '' },
    { id: 't3', title: 'GÜN 3', durationSeconds: 11880, watchedSeconds: 0, completed: false, notes: '' },
  ];

  const daysCourse = makeSampleCourse({
    videos: longVideos,
    plan: {
      dailyMinutes: 90,
      goalMode: 'days',
      targetDays: 6,
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1.25,
      startDate: '2026-12-10',
      bufferMinutesPerVideo: 0,
    },
  });

  // Suggested target days should NOT cap at 3 (video count) when total duration is ~456m
  const suggested = computeSuggestedTargetDays(longVideos, daysCourse.plan);
  assert.ok(suggested >= 5, `Expected suggested targetDays >= 5, got ${suggested}`);

  const daysSchedule = generateStudySchedule(daysCourse, '2026-12-10');
  assert.equal(daysSchedule.length, 6);
  assert.equal(daysSchedule[0].date, '2026-12-10');
  assert.equal(daysSchedule[5].date, '2026-12-15');
  assert.ok(
    daysSchedule.some((d) => d.segments.some((s) => s.totalParts > 1)),
    'Expected long videos to be split across the 6 target days'
  );
  // Every video's segments must cover 0..durationSeconds contiguously
  for (const v of longVideos) {
    const segs = daysSchedule.flatMap((d) => d.segments.filter((s) => s.video.id === v.id));
    assert.ok(segs.length >= 2, `Expected ${v.id} to split into >=2 parts`);
    assert.equal(segs[0].startSeconds, 0);
    assert.equal(segs[segs.length - 1].endSeconds, v.durationSeconds);
    for (let i = 1; i < segs.length; i++) {
      assert.equal(segs[i].startSeconds, segs[i - 1].endSeconds);
    }
  }

  // Date mode with 6 days targetEndDate behaves identically
  const dateCourse: CoursePlaylist = {
    ...daysCourse,
    plan: {
      ...daysCourse.plan,
      goalMode: 'date',
      targetEndDate: '2026-12-15',
    },
  };
  const dateSchedule = generateStudySchedule(dateCourse, '2026-12-10');
  assert.equal(dateSchedule.length, 6);
  assert.equal(dateSchedule[5].date, '2026-12-15');

  // Pace label uses 'bölüm' when split segments exist
  const pace = computeSchedulePaceSummary(daysCourse, daysSchedule);
  assert.match(pace.paceLabel, /bölüm/);
});

test('completing final split part today does not charge full video duration onto today or kick out remaining today segments', () => {
  // Video 1: 192m at 1.25x (154m eff). Part 1/2 (0..6750 raw = 90m eff) finished yesterday; Part 2/2 (6750..11520 raw = 64m eff) completed today.
  // Video 2: 180m at 1.25x (144m eff). Today still has ~26m remaining budget, so Video 2 Part 1 should stay on today!
  const course = makeSampleCourse({
    id: 'ags-tarih',
    videos: [
      {
        id: 't1',
        title: 'GÜN 1',
        durationSeconds: 11520,
        watchedSeconds: 11520,
        completed: true,
        completedAt: '2026-12-10',
        notes: '',
      },
      {
        id: 't2',
        title: 'GÜN 2',
        durationSeconds: 10800,
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
    ],
    plan: {
      dailyMinutes: 90,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1.25,
      startDate: '2026-12-09',
      bufferMinutesPerVideo: 0,
    },
  });

  // Case A: Same session with checkedSegmentsToday containing Part 2/2
  const scheduleWithChecked = generateStudySchedule(course, '2026-12-10', {
    dailyLog: {
      '2026-12-09': { minutes: 90, completedVideos: 0 },
      '2026-12-10': { minutes: 64, completedVideos: 1 },
    },
    checkedSegmentsToday: [
      {
        courseId: 'ags-tarih',
        videoId: 't1',
        dateIso: '2026-12-10',
        startSeconds: 6750,
        endSeconds: 11520,
        partIndex: 2,
        totalParts: 2,
      },
    ],
  });

  const todayDayA = scheduleWithChecked.find((d) => d.date === '2026-12-10');
  assert.ok(todayDayA, 'Today should exist');
  assert.equal(todayDayA.segments[0].video.id, 't1');
  assert.equal(todayDayA.segments[0].startSeconds, 6750);
  assert.equal(todayDayA.segments[0].partIndex, 2);
  assert.equal(todayDayA.segments[0].totalParts, 2);
  assert.ok(
    todayDayA.segments.some((s) => s.video.id === 't2'),
    'Remaining ~26m of today budget should still include t2 Part 1 instead of being kicked off today'
  );

  // Case B: After reload (no checkedSegmentsToday, only dailyLog=64m on today)
  const scheduleAfterReload = generateStudySchedule(course, '2026-12-10', {
    dailyLog: {
      '2026-12-09': { minutes: 90, completedVideos: 0 },
      '2026-12-10': { minutes: 64, completedVideos: 1 },
    },
  });
  const todayDayB = scheduleAfterReload.find((d) => d.date === '2026-12-10');
  assert.ok(todayDayB);
  assert.ok(
    todayDayB.segments.some((s) => s.video.id === 't2'),
    'After reload, t2 Part 1 should still fit into today remaining budget'
  );

  // Case C: scopeScheduleOptionsForCourse must not double-count a completed video that also has checkedSegmentsToday
  const otherCourse = makeSampleCourse({
    id: 'other-course',
    videos: [{ id: 'o1', title: 'Other', durationSeconds: 1800, watchedSeconds: 0, completed: false, notes: '' }],
  });
  const scopedForOther = scopeScheduleOptionsForCourse(
    [course, otherCourse],
    'other-course',
    '2026-12-10',
    {
      dailyLog: { '2026-12-10': { minutes: 64, completedVideos: 1 } },
      checkedSegmentsToday: [
        {
          courseId: 'ags-tarih',
          videoId: 't1',
          dateIso: '2026-12-10',
          startSeconds: 6750,
          endSeconds: 11520,
          partIndex: 2,
          totalParts: 2,
        },
      ],
    }
  );
  assert.equal(scopedForOther?.dailyLog?.['2026-12-10']?.minutes, 0);
});

test('split scheduler respects bufferMinutesPerVideo when checking day fullness and avoids tiny trailing slivers', () => {
  const course = makeSampleCourse({
    videos: [
      { id: 'b1', title: 'Kısa', durationSeconds: 2700, watchedSeconds: 0, completed: false, notes: '' }, // 45m
      { id: 'b2', title: 'Uzun', durationSeconds: 7200, watchedSeconds: 0, completed: false, notes: '' }, // 120m
    ],
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-10',
      bufferMinutesPerVideo: 10, // b1 takes 55m, leaving only 5m on Day 1 (not enough for 10m buffer + part)
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-10');
  // Day 1 should contain only b1; b2 should start cleanly on Day 2 instead of putting a 5m sliver on Day 1
  assert.deepEqual(schedule[0].videos.map((v) => v.id), ['b1']);
  assert.equal(schedule[1].segments[0].video.id, 'b2');
  assert.equal(schedule[1].segments[0].startSeconds, 0);
  // Every segment of b2 must have meaningful duration (no < 3m sliver)
  const b2Segs = schedule.flatMap((d) => d.segments.filter((s) => s.video.id === 'b2'));
  assert.equal(b2Segs[b2Segs.length - 1].endSeconds, 7200);
  for (const s of b2Segs) {
    assert.ok(s.rawSeconds >= 180, `Segment rawSeconds too tiny: ${s.rawSeconds}`);
  }
});

test('partial watch on same day merges watched + remaining into 1 unified segment with accurate progress and pace', () => {
  const course = makeSampleCourse({
    videos: [
      {
        id: 'p1',
        title: 'Ders 1',
        durationSeconds: 3600, // 60m
        watchedSeconds: 1800, // 30m watched today, not finished
        lastWatchedAt: '2026-12-10',
        completed: false,
        notes: '',
      },
      {
        id: 'p2',
        title: 'Ders 2',
        durationSeconds: 3600, // 60m
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
    ],
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-10',
      bufferMinutesPerVideo: 0,
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-10', {
    dailyLog: { '2026-12-10': { minutes: 30, completedVideos: 0 } },
  });

  assert.equal(schedule.length, 2);
  const today = schedule[0];
  assert.equal(today.date, '2026-12-10');
  assert.equal(today.segments.length, 1);
  assert.equal(today.segments[0].video.id, 'p1');
  assert.equal(today.segments[0].startSeconds, 0);
  assert.equal(today.segments[0].endSeconds, 3600);
  assert.equal(today.segments[0].totalParts, 1);
  assert.equal(today.watchedEffectiveSeconds, 1800);
  assert.equal(today.remainingEffectiveSeconds, 1800);
  assert.equal(today.progressPercent, 50);
  assert.equal(today.isCompletedDay, false);

  const segProg = getSegmentProgress(today.segments[0], course.plan);
  assert.equal(segProg.isPartiallyWatched, true);
  assert.equal(segProg.isCompleted, false);
  assert.equal(segProg.percent, 50);
  assert.equal(segProg.watchedEffectiveSeconds, 1800);
  assert.equal(segProg.remainingEffectiveSeconds, 1800);
  assert.equal(getSegmentResumeStartSeconds(today.segments[0]), 1800);

  // Pace summary must reflect remaining time (30m + 60m = 90m over 2 days = 45m/day), not double-count watched 30m
  const pace = computeSchedulePaceSummary(course, schedule);
  assert.equal(pace.avgMinutesPerDay, 45);
});

test('partial watch filling today quota keeps today visible and completed while remainder moves to next study day', () => {
  const course = makeSampleCourse({
    videos: [
      {
        id: 'long1',
        title: 'Uzun Ders',
        durationSeconds: 7200, // 120m
        watchedSeconds: 3600, // 60m watched today = fills 60m daily goal!
        lastWatchedAt: '2026-12-10',
        completed: false,
        notes: '',
      },
    ],
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-10',
      bufferMinutesPerVideo: 0,
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-10', {
    dailyLog: { '2026-12-10': { minutes: 60, completedVideos: 0 } },
  });

  assert.equal(schedule.length, 2);
  const today = schedule[0];
  const tomorrow = schedule[1];
  assert.equal(today.date, '2026-12-10');
  assert.equal(today.isCompletedDay, true);
  assert.equal(today.progressPercent, 100);
  assert.equal(today.segments[0].startSeconds, 0);
  assert.equal(today.segments[0].endSeconds, 3600);
  assert.equal(today.segments[0].partIndex, 1);
  assert.equal(today.segments[0].totalParts, 2);

  assert.equal(tomorrow.date, '2026-12-11');
  assert.equal(tomorrow.isCompletedDay, false);
  assert.equal(tomorrow.segments[0].startSeconds, 3600);
  assert.equal(tomorrow.segments[0].endSeconds, 7200);
  assert.equal(tomorrow.segments[0].partIndex, 2);
  assert.equal(tomorrow.segments[0].totalParts, 2);
  assert.equal(getSegmentResumeStartSeconds(tomorrow.segments[0]), 3600);
});

test('partial watch across two videos filling quota shows both watched slices on today and splits remainders cleanly', () => {
  const course = makeSampleCourse({
    videos: [
      {
        id: 'a',
        title: 'Video A',
        durationSeconds: 3600, // 60m
        watchedSeconds: 2100, // 35m watched
        lastWatchedAt: '2026-12-10',
        completed: false,
        notes: '',
      },
      {
        id: 'b',
        title: 'Video B',
        durationSeconds: 3600, // 60m
        watchedSeconds: 1500, // 25m watched -> 35+25 = 60m quota reached!
        lastWatchedAt: '2026-12-10',
        completed: false,
        notes: '',
      },
    ],
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-10',
      bufferMinutesPerVideo: 0,
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-10', {
    dailyLog: { '2026-12-10': { minutes: 60, completedVideos: 0 } },
  });

  const today = schedule.find((d) => d.date === '2026-12-10');
  const tomorrow = schedule.find((d) => d.date === '2026-12-11');
  assert.ok(today && tomorrow);
  assert.equal(today.isCompletedDay, true);
  assert.deepEqual(
    today.segments.map((s) => [s.video.id, s.startSeconds, s.endSeconds]),
    [
      ['a', 0, 2100],
      ['b', 0, 1500],
    ]
  );
  assert.deepEqual(
    tomorrow.segments.map((s) => [s.video.id, s.startSeconds, s.endSeconds]),
    [
      ['a', 2100, 3600],
      ['b', 1500, 3600],
    ]
  );
});

test('partial watch leaving partial daily budget splits remainder so today reaches target and tomorrow gets tail', () => {
  // 90m video, 60m daily goal, 40m watched today -> 50m remains (<= softBudget 69m, but 40+50=90m > 69m)
  // Today should merge 0..40m (watched) + 40..60m (remaining) into 0..60m (Part 1/2), Tomorrow gets 60..90m (Part 2/2).
  const course = makeSampleCourse({
    videos: [
      {
        id: 'm1',
        title: 'Orta Uzun Video',
        durationSeconds: 5400, // 90m
        watchedSeconds: 2400, // 40m
        lastWatchedAt: '2026-12-10',
        completed: false,
        notes: '',
      },
    ],
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-10',
      bufferMinutesPerVideo: 0,
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-10', {
    dailyLog: { '2026-12-10': { minutes: 40, completedVideos: 0 } },
  });

  assert.equal(schedule.length, 2);
  assert.equal(schedule[0].date, '2026-12-10');
  assert.equal(schedule[0].segments.length, 1);
  assert.equal(schedule[0].segments[0].startSeconds, 0);
  assert.equal(schedule[0].segments[0].endSeconds, 3600);
  assert.equal(schedule[0].segments[0].partIndex, 1);
  assert.equal(schedule[0].segments[0].totalParts, 2);
  assert.equal(schedule[0].watchedEffectiveSeconds, 2400);
  assert.equal(schedule[0].remainingEffectiveSeconds, 1200);

  assert.equal(schedule[1].date, '2026-12-11');
  assert.equal(schedule[1].segments[0].startSeconds, 3600);
  assert.equal(schedule[1].segments[0].endSeconds, 5400);
  assert.equal(schedule[1].segments[0].partIndex, 2);
  assert.equal(schedule[1].segments[0].totalParts, 2);
});

test('partial watch in days goalMode credits watched portion on today and schedules remainder cleanly', () => {
  const course = makeSampleCourse({
    videos: [
      {
        id: 'd1',
        title: 'Ders 1',
        durationSeconds: 3600,
        watchedSeconds: 2400, // 40m watched today
        lastWatchedAt: '2026-12-10',
        completed: false,
        notes: '',
      },
      {
        id: 'd2',
        title: 'Ders 2',
        durationSeconds: 3600,
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
    ],
    plan: {
      dailyMinutes: 60,
      goalMode: 'days',
      targetDays: 2,
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-10',
      bufferMinutesPerVideo: 0,
    },
  });

  const schedule = generateStudySchedule(course, '2026-12-10', {
    dailyLog: { '2026-12-10': { minutes: 40, completedVideos: 0 } },
  });

  assert.equal(schedule.length, 2);
  assert.equal(schedule[0].date, '2026-12-10');
  assert.equal(schedule[0].segments.length, 1);
  assert.equal(schedule[0].segments[0].startSeconds, 0);
  assert.equal(schedule[0].segments[0].endSeconds, 3600);
  assert.equal(schedule[0].watchedEffectiveSeconds, 2400);
  assert.equal(schedule[0].remainingEffectiveSeconds, 1200);
  assert.equal(schedule[1].date, '2026-12-11');
  assert.equal(schedule[1].segments[0].video.id, 'd2');
});

test('scopeScheduleOptionsForCourse prefers persisted dailyLog.byCourse for multi-course isolation', () => {
  const c1 = makeSampleCourse({ id: 'c1' });
  const c2 = makeSampleCourse({ id: 'c2' });
  const scoped = scopeScheduleOptionsForCourse([c1, c2], 'c2', '2026-12-10', {
    dailyLog: {
      '2026-12-10': {
        minutes: 75,
        completedVideos: 1,
        byCourse: { c1: 60, c2: 15 },
      },
    },
  });
  assert.equal(scoped?.dailyLog?.['2026-12-10']?.minutes, 15);
});
