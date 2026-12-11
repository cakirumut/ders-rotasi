import assert from 'node:assert/strict';
import test from 'node:test';
import type { CoursePlaylist } from '../types/study';
import { addDaysIso } from './scheduler';
import {
  buildTodayDashboardData,
  formatStripDateRange,
  formatTurkishFullDate,
  getScheduledItemStartSeconds,
  getScheduledItemWatchedPercent,
} from './todaySummary';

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

  // Resume targets prioritize the last 3 partially watched videos (activeCourse's lastWatchedVideoId first)
  assert.deepEqual(
    summary.resumeTargets.map((t) => `${t.course.id}:${t.video.id}`),
    ['phys:p-2', 'free-1:f-2', 'math:m-1']
  );
  assert.equal(summary.resumeTarget?.course.id, 'phys');
  assert.equal(summary.resumeTarget?.video.id, 'p-2');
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

test('buildTodayDashboardData orders up to 3 partially watched videos by most recent watch time and falls back when none are partial', () => {
  const today = '2026-12-10';
  const courseA = makeCourse({
    id: 'c-a',
    title: 'Ders A',
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: today,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      { id: 'a-done', title: 'Biten Video', durationSeconds: 1200, watchedSeconds: 1200, completed: true, completedAt: today, notes: '' },
      { id: 'a-p1', title: 'Yarım A1', durationSeconds: 1200, watchedSeconds: 200, completed: false, notes: '' },
      { id: 'a-p2', title: 'Yarım A2', durationSeconds: 1200, watchedSeconds: 400, completed: false, notes: '' },
      { id: 'a-new', title: 'Başlanmamış', durationSeconds: 1200, watchedSeconds: 0, completed: false, notes: '' },
    ],
  });
  const courseB = makeCourse({
    id: 'c-b',
    title: 'Ders B',
    plan: {
      dailyMinutes: 60,
      goalMode: 'free',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: today,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      { id: 'b-p1', title: 'Yarım B1', durationSeconds: 1200, watchedSeconds: 300, completed: false, notes: '' },
      { id: 'b-p2', title: 'Yarım B2', durationSeconds: 1200, watchedSeconds: 500, completed: false, notes: '' },
    ],
  });

  // 4 partially watched videos exist -> only the 3 most recently watched appear, newest first,
  // skipping completed ('a-done') and unwatched ('a-new') entries even if present in history
  const summary = buildTodayDashboardData([courseA, courseB], 'c-a', today, {
    recentWatched: [
      { courseId: 'c-a', videoId: 'a-done', watchedAt: 9000 }, // completed -> skipped
      { courseId: 'c-a', videoId: 'a-new', watchedAt: 8500 },  // 0s unwatched -> skipped
      { courseId: 'c-b', videoId: 'b-p2', watchedAt: 8000 },   // #1 most recent partial
      { courseId: 'c-a', videoId: 'a-p1', watchedAt: 7000 },   // #2
      { courseId: 'c-b', videoId: 'b-p1', watchedAt: 6000 },   // #3
      { courseId: 'c-a', videoId: 'a-p2', watchedAt: 5000 },   // 4th -> excluded (max 3)
    ],
  });

  assert.deepEqual(
    summary.resumeTargets.map((t) => `${t.course.id}:${t.video.id}`),
    ['c-b:b-p2', 'c-a:a-p1', 'c-b:b-p1']
  );
  assert.equal(summary.resumeTarget?.video.id, 'b-p2');

  // When only 1 partial video exists, resumeTargets has length 1 (not padded with unwatched videos)
  const singlePartialCourse = makeCourse({
    id: 'c-one',
    videos: [
      { id: 'o-1', title: 'Tek Yarım', durationSeconds: 1200, watchedSeconds: 250, completed: false, notes: '' },
      { id: 'o-2', title: 'Sıradaki', durationSeconds: 1200, watchedSeconds: 0, completed: false, notes: '' },
    ],
  });
  const singleSummary = buildTodayDashboardData([singlePartialCourse], 'c-one', today);
  assert.deepEqual(
    singleSummary.resumeTargets.map((t) => t.video.id),
    ['o-1']
  );

  // When ZERO partial videos exist anywhere, falls back to 1 next video from today's plan
  const unstartedCourse = makeCourse({
    id: 'c-fresh',
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: today,
      bufferMinutesPerVideo: 0,
    },
    videos: [
      { id: 'u-1', title: 'İlk Video', durationSeconds: 1200, watchedSeconds: 0, completed: false, notes: '' },
      { id: 'u-2', title: 'İkinci Video', durationSeconds: 1200, watchedSeconds: 0, completed: false, notes: '' },
    ],
  });
  const fallbackSummary = buildTodayDashboardData([unstartedCourse], 'c-fresh', today);
  assert.deepEqual(
    fallbackSummary.resumeTargets.map((t) => t.video.id),
    ['u-1']
  );
});

test('formatStripDateRange formats same-month, cross-month, and cross-year Turkish date ranges', () => {
  assert.equal(formatStripDateRange('2026-12-10', '2026-12-16'), '10 – 16 Aralık');
  assert.equal(formatStripDateRange('2026-11-28', '2026-12-04'), '28 Kas – 4 Ara');
  assert.equal(formatStripDateRange('2026-12-28', '2027-01-03'), '28 Ara 2026 – 3 Oca 2027');
});

test('buildTodayDashboardData starts the 7-day strip on today by default and supports navigating to older days with accurate selectedDay', () => {
  // 2026-12-10 is Thursday -> default strip is Thu 2026-12-10 .. Wed 2026-12-16
  const today = '2026-12-10';
  const mon = '2026-12-07';
  const tue = '2026-12-08';
  const wed = '2026-12-09';
  const fri = '2026-12-11';
  const sat = '2026-12-12';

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

  const dailyLog = {
    [mon]: { minutes: 30, completedVideos: 1 },
    [wed]: { minutes: 15, completedVideos: 0 },
    [today]: { minutes: 10, completedVideos: 0 },
  };

  // 1. Default strip begins with today at index 0
  const summary = buildTodayDashboardData([course], course.id, today, { dailyLog });

  assert.equal(summary.weekDays.length, 7);
  assert.equal(summary.weekDays[0].dateIso, today);
  assert.equal(summary.weekDays[0].isToday, true);
  assert.deepEqual(
    summary.weekDays.map((d) => d.dateIso),
    ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']
  );
  assert.deepEqual(
    summary.weekDays.map((d) => d.dayShort),
    ['Per', 'Cum', 'Cmt', 'Paz', 'Pzt', 'Sal', 'Çar']
  );
  assert.equal(summary.stripRangeLabel, '10 – 16 Aralık');
  assert.equal(summary.selectedDay.dateIso, today);
  assert.equal(summary.selectedDay.isToday, true);

  const defaultByDate = new Map(summary.weekDays.map((d) => [d.dateIso, d]));
  assert.equal(defaultByDate.get(today)?.status, 'partial');
  assert.equal(defaultByDate.get(fri)?.status, 'planned');
  assert.equal(defaultByDate.get(sat)?.status, 'empty');
  assert.equal(defaultByDate.get(fri)?.items.length, 1);
  assert.equal(defaultByDate.get(fri)?.items[0].video.id, 'v-fri');

  // Streak covers Wed + Thu = 2 consecutive days
  assert.equal(summary.streakDays, 2);

  // 2. Navigating backward by 7 days shows older days (Dec 3 .. Dec 9) while keeping selectedDay accurate
  const prevStripStart = addDaysIso(today, -7); // 2026-12-03
  const prevWindowSummary = buildTodayDashboardData([course], course.id, today, {
    dailyLog,
    stripStartIso: prevStripStart,
    selectedDateIso: today, // outside the visible older strip
  });

  assert.equal(prevWindowSummary.weekDays[0].dateIso, '2026-12-03');
  assert.equal(prevWindowSummary.weekDays[6].dateIso, '2026-12-09');
  assert.equal(prevWindowSummary.stripRangeLabel, '3 – 9 Aralık');
  // Even though today is off-window, selectedDay still resolves to today with today's items
  assert.equal(prevWindowSummary.selectedDay.dateIso, today);
  assert.equal(prevWindowSummary.selectedDay.isToday, true);
  assert.equal(prevWindowSummary.selectedDay.items[0].video.id, 'v-thu');

  const prevByDate = new Map(prevWindowSummary.weekDays.map((d) => [d.dateIso, d]));
  assert.equal(prevByDate.get(mon)?.status, 'completed');
  assert.equal(prevByDate.get(mon)?.items[0].video.id, 'v-mon');
  assert.equal(prevByDate.get(tue)?.status, 'overdue');
  assert.equal(prevByDate.get(tue)?.items[0].video.id, 'v-tue');
  assert.equal(prevByDate.get(wed)?.status, 'partial');

  // 3. Selecting a past day (Tue) and navigating strip back to today still resolves selectedDay to Tue
  const selectedPastOffWindow = buildTodayDashboardData([course], course.id, today, {
    dailyLog,
    stripStartIso: today,
    selectedDateIso: tue,
  });
  assert.equal(selectedPastOffWindow.selectedDay.dateIso, tue);
  assert.equal(selectedPastOffWindow.selectedDay.isToday, false);
  assert.equal(selectedPastOffWindow.selectedDay.status, 'overdue');
  assert.equal(selectedPastOffWindow.selectedDay.items[0].video.id, 'v-tue');

  // 4. Fresh today (unstarted) gets 'today' status at index 0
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
  assert.equal(freshSummary.weekDays[0].isToday, true);
  assert.equal(freshSummary.weekDays[0].status, 'today');
});

test('split-segment remainingEffectiveSeconds never double-adds buffer and resume/percent helpers preserve in-segment progress', () => {
  const today = '2026-12-10';
  const longCourse = makeCourse({
    id: 'long-course',
    title: 'Uzun Ders',
    plan: {
      dailyMinutes: 60,
      goalMode: 'minutes',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
      playbackSpeed: 1,
      startDate: today,
      bufferMinutesPerVideo: 5, // 300s buffer applies only to Part 1 start
    },
    videos: [
      {
        id: 'long-1',
        title: '3 Saatlik Maraton',
        durationSeconds: 10800,
        watchedSeconds: 1800, // 30 min watched inside Part 1
        completed: false,
        notes: '',
      },
    ],
  });

  const summary = buildTodayDashboardData([longCourse], longCourse.id, today);
  const part1 = summary.weekDays[0].items[0];
  const part2 = summary.weekDays[1].items[0];

  assert.ok(part1 && part2);
  // Remaining effective time must never exceed segment effective time even with bufferMinutesPerVideo > 0
  assert.ok(part1.remainingEffectiveSeconds <= part1.effectiveSeconds);
  assert.ok(part2.remainingEffectiveSeconds <= part2.effectiveSeconds);

  // Partially watched split segment resumes at watchedSeconds instead of resetting to startSeconds
  const partialSplitItem = {
    video: {
      id: 'long-1',
      title: '3 Saatlik Maraton',
      durationSeconds: 10800,
      watchedSeconds: 5400, // halfway through 3600..7200
      completed: false,
      notes: '',
    },
    completed: false,
    startSeconds: 3600,
    endSeconds: 7200,
    totalParts: 3,
  };
  assert.equal(getScheduledItemStartSeconds(partialSplitItem), 5400);
  assert.equal(getScheduledItemWatchedPercent(partialSplitItem), 50);

  // Completed split segment replays from segment startSeconds
  assert.equal(
    getScheduledItemStartSeconds({ ...partialSplitItem, completed: true }),
    3600
  );
  assert.equal(
    getScheduledItemWatchedPercent({ ...partialSplitItem, completed: true }),
    100
  );

  // Non-split partially watched video resumes at watchedSeconds
  const partialWholeItem = {
    video: {
      id: 'v-1',
      title: 'Normal Video',
      durationSeconds: 1200,
      watchedSeconds: 300,
      completed: false,
      notes: '',
    },
    completed: false,
  };
  assert.equal(getScheduledItemStartSeconds(partialWholeItem), 300);
  assert.equal(getScheduledItemWatchedPercent(partialWholeItem), 25);
});


