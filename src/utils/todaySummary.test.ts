import assert from 'node:assert/strict';
import test from 'node:test';
import type { CoursePlaylist } from '../types/study';
import { addDaysIso } from './scheduler';
import { buildTodayDashboardData, formatTurkishFullDate } from './todaySummary';

function makeCourse(overrides: Partial<CoursePlaylist> = {}): CoursePlaylist {
  return {
    id: 'c-1',
    title: 'TYT Matematik',
    category: 'Matematik',
    createdAt: '2026-12-01',
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: '2026-12-03',
      bufferMinutesPerVideo: 0,
    },
    manualDayOverrides: {},
    videos: [
      {
        id: 'v-1',
        title: 'Temel Kavramlar',
        durationSeconds: 1800,
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
      {
        id: 'v-2',
        title: 'Sayı Basamakları',
        durationSeconds: 1800,
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
    ],
    ...overrides,
  };
}

test('formatTurkishFullDate formats ISO date in Turkish with weekday', () => {
  assert.equal(formatTurkishFullDate('2026-12-03'), '3 Aralık 2026, Perşembe');
});

test('buildTodayDashboardData aggregates non-trashed planned courses, separates free-mode courses, and calculates playback-speed remaining duration', () => {
  const today = '2026-12-03';
  const yesterday = addDaysIso(today, -1);

  const plannedMath = makeCourse({
    id: 'math',
    title: 'TYT Matematik',
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 2, // 2x -> 1800s raw = 900s effective (15 dk)
      startDate: today,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      {
        id: 'm-1',
        title: 'Temel Kavramlar',
        durationSeconds: 1800,
        watchedSeconds: 600, // 1200s raw left -> 600s effective left at 2x
        completed: false,
        notes: '',
      },
    ],
  });

  const plannedWithOverdue = makeCourse({
    id: 'phys',
    title: 'TYT Fizik',
    lastWatchedVideoId: 'p-2',
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: yesterday,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      {
        id: 'p-1',
        title: 'Fizik Bilimine Giriş',
        durationSeconds: 1200,
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
      {
        id: 'p-2',
        title: 'Madde ve Özellikleri',
        durationSeconds: 1200,
        watchedSeconds: 300,
        completed: false,
        notes: '',
      },
    ],
    manualDayOverrides: {
      'p-1': yesterday,
      'p-2': today,
    },
  });

  const freeCourse = makeCourse({
    id: 'free-1',
    title: 'Genel Tekrar (Serbest)',
    plan: {
      dailyMinutes: 60,
      goalMode: 'free',
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1.5,
      startDate: today,
      bufferMinutesPerVideo: 0,
    },
    lastWatchedVideoId: 'f-2',
    videos: [
      { id: 'f-1', title: 'Giriş', durationSeconds: 600, watchedSeconds: 600, completed: true, notes: '' },
      { id: 'f-2', title: 'Önemli Soru', durationSeconds: 900, watchedSeconds: 150, completed: false, notes: '' },
    ],
  });

  const trashedCourse = makeCourse({
    id: 'trashed',
    title: 'Silinen Liste',
    deletedAt: '2026-12-03T01:00:00.000Z',
  });

  const summary = buildTodayDashboardData(
    [plannedMath, plannedWithOverdue, freeCourse, trashedCourse],
    'phys',
    today
  );

  // Trashed excluded: 3 active, 2 plannable, 1 free
  assert.equal(summary.activeCoursesCount, 3);
  assert.equal(summary.plannableCoursesCount, 2);
  assert.equal(summary.freeCourses.length, 1);
  assert.equal(summary.freeCourses[0].course.id, 'free-1');
  assert.equal(summary.freeCourses[0].nextVideo?.id, 'f-2');

  // Today list includes math (m-1) + phys (p-2), excludes free and trashed
  assert.deepEqual(
    summary.todayItems.map((i) => `${i.course.id}:${i.video.id}`),
    ['math:m-1', 'phys:p-2']
  );

  // Remaining effective seconds: m-1 = (1800-600)/2 = 600s, p-2 = (1200-300)/1 = 900s => 1500s
  assert.equal(summary.todayStats.totalVideos, 2);
  assert.equal(summary.todayStats.completedVideos, 0);
  assert.equal(summary.todayStats.remainingEffectiveSeconds, 1500);

  // Overdue items has p-1 from yesterday
  assert.equal(summary.overdueItems.length, 1);
  assert.equal(summary.overdueItems[0].video.id, 'p-1');
  assert.equal(summary.overdueItems[0].scheduledDate, yesterday);

  // Resume target prioritizes the FIRST unfinished video from today's plan ('math:m-1')
  // over activeCourseId ('phys')'s lastWatchedVideoId ('p-2')
  assert.equal(summary.resumeTarget?.course.id, 'math');
  assert.equal(summary.resumeTarget?.video.id, 'm-1');
});

test('buildTodayDashboardData reports completion celebration when all today videos are done', () => {
  const today = '2026-12-03';
  const course = makeCourse({
    videos: [
      {
        id: 'v-1',
        title: 'Ders 1',
        durationSeconds: 1200,
        watchedSeconds: 1200,
        completed: true,
        completedAt: today,
        notes: '',
      },
    ],
  });

  const summary = buildTodayDashboardData([course], course.id, today);
  assert.equal(summary.todayStats.totalVideos, 1);
  assert.equal(summary.todayStats.completedVideos, 1);
  assert.equal(summary.todayStats.remainingVideos, 0);
  assert.equal(summary.todayStats.completionPercent, 100);
  assert.equal(summary.allPlannedFinished, true);
});

test('buildTodayDashboardData sorts overdueItems chronologically across multiple courses', () => {
  const today = '2026-12-03';
  const dayMinus1 = addDaysIso(today, -1);
  const dayMinus3 = addDaysIso(today, -3);

  const newerOverdueCourse = makeCourse({
    id: 'c-newer',
    title: 'Ders A',
    videos: [{ id: 'a-1', title: 'A1', durationSeconds: 600, watchedSeconds: 0, completed: false, notes: '' }],
    manualDayOverrides: { 'a-1': dayMinus1 },
  });
  const olderOverdueCourse = makeCourse({
    id: 'c-older',
    title: 'Ders B',
    videos: [{ id: 'b-1', title: 'B1', durationSeconds: 600, watchedSeconds: 0, completed: false, notes: '' }],
    manualDayOverrides: { 'b-1': dayMinus3 },
  });

  const summary = buildTodayDashboardData([newerOverdueCourse, olderOverdueCourse], null, today);
  assert.deepEqual(
    summary.overdueItems.map((item) => item.scheduledDate),
    [dayMinus3, dayMinus1]
  );
});

test('buildTodayDashboardData forwards dailyLog and checkedSegmentsToday for split progress and overdue prevention', () => {
  const today = '2026-12-09';
  const yesterday = addDaysIso(today, -1);

  const agsCourse = makeCourse({
    id: 'ags',
    title: 'AGS Tarih',
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: yesterday,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      {
        id: 'ags-1',
        title: 'GÜN 1',
        durationSeconds: 10800,
        watchedSeconds: 7200, // 60m yesterday + 60m today (Part 2 ticked)
        completed: false,
        notes: '',
      },
    ],
  });

  const summary = buildTodayDashboardData([agsCourse], 'ags', today, {
    dailyLog: {
      [yesterday]: { minutes: 60, completedVideos: 0 },
      [today]: { minutes: 60, completedVideos: 0 },
    },
    checkedSegmentsToday: [
      {
        courseId: 'ags',
        videoId: 'ags-1',
        dateIso: today,
        startSeconds: 3600,
        endSeconds: 7200,
      },
    ],
  });

  assert.equal(summary.overdueItems.length, 0);
  assert.equal(summary.todayItems.length, 1);
  assert.equal(summary.todayItems[0].completed, true);
  assert.equal(summary.todayItems[0].startSeconds, 3600);
  assert.equal(summary.todayItems[0].endSeconds, 7200);
  assert.equal(summary.todayStats.completedVideos, 1);
  assert.equal(summary.todayStats.remainingEffectiveSeconds, 0);
});

test('buildTodayDashboardData scopes dailyLog[todayIso] per course so completing Course A does not drain Course B budget', () => {
  const today = '2026-12-08';

  const mathCourse = makeCourse({
    id: 'course-math',
    title: 'Matematik',
    plan: {
      dailyMinutes: 65,
      goalMode: 'minutes',
      studyDays: [1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: today,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      {
        id: 'm-1',
        title: 'M1',
        durationSeconds: 1800,
        watchedSeconds: 1800,
        completed: true,
        completedAt: today,
        notes: '',
      },
      {
        id: 'm-2',
        title: 'M2',
        durationSeconds: 1500,
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
    ],
  });

  const reactCourse = makeCourse({
    id: 'course-react',
    title: 'React',
    plan: {
      dailyMinutes: 50,
      goalMode: 'minutes',
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: today,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      {
        id: 'r-1',
        title: 'R1',
        durationSeconds: 1500,
        watchedSeconds: 0,
        completed: false,
        notes: '',
      },
    ],
  });

  const summary = buildTodayDashboardData([mathCourse, reactCourse], 'course-math', today, {
    dailyLog: {
      [today]: { minutes: 44, completedVideos: 1 }, // 14m partial + 30m completed in math
    },
    courseTodayMinutes: {
      'course-math': 30,
    },
  });

  const ids = summary.todayItems.map((i) => `${i.course.id}:${i.video.id}`);
  assert.deepEqual(ids, ['course-math:m-1', 'course-math:m-2', 'course-react:r-1']);
});

test('buildTodayDashboardData prioritizes first unfinished item in todayItems for resumeTarget and falls back when today is done', () => {
  const today = '2026-12-10';
  const courseToday = makeCourse({
    id: 'c-today',
    title: 'Bugün Dersi',
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: today,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      { id: 't-1', title: 'İlk Video', durationSeconds: 1200, watchedSeconds: 1200, completed: true, completedAt: today, notes: '' },
      { id: 't-2', title: 'İkinci Video', durationSeconds: 1200, watchedSeconds: 0, completed: false, notes: '' },
    ],
  });
  const freeWithProgress = makeCourse({
    id: 'c-free',
    title: 'Serbest Ders',
    lastWatchedVideoId: 'f-1',
    plan: {
      dailyMinutes: 60,
      goalMode: 'free',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: today,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      { id: 'f-1', title: 'Serbest Video', durationSeconds: 1200, watchedSeconds: 400, completed: false, notes: '' },
    ],
  });

  // Even when activeCourseId is the free course with an in-progress video, today's first unfinished video wins
  const withTodayPending = buildTodayDashboardData([courseToday, freeWithProgress], 'c-free', today);
  assert.equal(withTodayPending.resumeTarget?.course.id, 'c-today');
  assert.equal(withTodayPending.resumeTarget?.video.id, 't-2');

  // Once today's plan is completely finished, resumeTarget falls back to the active free course's in-progress video
  const allTodayDoneCourse: CoursePlaylist = {
    ...courseToday,
    videos: courseToday.videos.map((v) => ({ ...v, completed: true, watchedSeconds: v.durationSeconds, completedAt: today })),
  };
  const afterTodayDone = buildTodayDashboardData([allTodayDoneCourse, freeWithProgress], 'c-free', today);
  assert.equal(afterTodayDone.resumeTarget?.course.id, 'c-free');
  assert.equal(afterTodayDone.resumeTarget?.video.id, 'f-1');
});

test('buildTodayDashboardData builds a 7-day Monday-Sunday week strip with accurate statuses and streakDays', () => {
  // 2026-12-10 is Thursday -> week is Mon 2026-12-07 .. Sun 2026-12-13
  const today = '2026-12-10';
  const mon = '2026-12-07';
  const tue = '2026-12-08';
  const wed = '2026-12-09';
  const fri = '2026-12-11';
  const sat = '2026-12-12';
  const sun = '2026-12-13';

  const course = makeCourse({
    id: 'week-course',
    title: 'Haftalık Ders',
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      startDate: mon,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      { id: 'v-mon', title: 'Pazartesi Videosu', durationSeconds: 1800, watchedSeconds: 1800, completed: true, completedAt: mon, notes: '' },
      { id: 'v-tue', title: 'Salı Geciken Video', durationSeconds: 1800, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'v-thu', title: 'Perşembe Kısmi Video', durationSeconds: 1800, watchedSeconds: 600, completed: false, notes: '' },
      { id: 'v-fri', title: 'Cuma Planlı Video', durationSeconds: 1800, watchedSeconds: 0, completed: false, notes: '' },
    ],
    manualDayOverrides: {
      'v-mon': mon,
      'v-tue': tue,
      'v-thu': today,
      'v-fri': fri,
    },
  });

  const summary = buildTodayDashboardData([course], course.id, today, {
    dailyLog: {
      [mon]: { minutes: 30, completedVideos: 1 },
      [wed]: { minutes: 15, completedVideos: 0 },
      [today]: { minutes: 10, completedVideos: 0 },
    },
  });

  assert.equal(summary.weekDays.length, 7);
  assert.deepEqual(
    summary.weekDays.map((d) => d.dateIso),
    [mon, tue, wed, today, fri, sat, sun]
  );
  assert.deepEqual(
    summary.weekDays.map((d) => d.dayShort),
    ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']
  );

  const byDate = new Map(summary.weekDays.map((d) => [d.dateIso, d]));
  assert.equal(byDate.get(mon)?.status, 'completed');
  assert.equal(byDate.get(tue)?.status, 'overdue');
  assert.equal(byDate.get(wed)?.status, 'partial');
  assert.equal(byDate.get(today)?.status, 'partial');
  assert.equal(byDate.get(fri)?.status, 'planned');
  assert.equal(byDate.get(sat)?.status, 'empty');
  assert.equal(byDate.get(sun)?.status, 'empty');

  // Clicking Friday returns Friday's scheduled video
  assert.equal(byDate.get(fri)?.items.length, 1);
  assert.equal(byDate.get(fri)?.items[0].video.id, 'v-fri');

  // Streak covers Wed + Thu = 2 consecutive days
  assert.equal(summary.streakDays, 2);

  // Fresh today (unstarted) gets 'today' status
  const freshCourse = makeCourse({
    id: 'fresh-course',
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: today,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      { id: 'fresh-1', title: 'Yeni Ders', durationSeconds: 1800, watchedSeconds: 0, completed: false, notes: '' },
    ],
  });
  const freshSummary = buildTodayDashboardData([freshCourse], freshCourse.id, today);
  const freshToday = freshSummary.weekDays.find((d) => d.isToday);
  assert.equal(freshToday?.status, 'today');
});


