import assert from 'node:assert/strict';
import test from 'node:test';
import type { CoursePlaylist, VideoItem } from '../types/study';
import {
  getCourseCompletionPercent,
  getSidebarCategoryChips,
  isCourseCompleted,
  moveCourseInList,
  normalizeCourseCategory,
  partitionCoursesByCompletion,
} from './courseOrganization';

function makeVideo(id: string, durationSeconds: number, completed: boolean, watchedSeconds = 0): VideoItem {
  return {
    id,
    title: `Video ${id}`,
    durationSeconds,
    watchedSeconds,
    completed,
    notes: '',
  };
}

function makeCourse(
  id: string,
  category: string,
  videos: VideoItem[],
  deletedAt?: string
): CoursePlaylist {
  return {
    id,
    title: `Course ${id}`,
    category,
    videos,
    plan: {
      dailyMinutes: 60,
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1,
      bufferMinutesPerVideo: 0,
      startDate: '2026-01-01',
      goalMode: 'minutes',
    },
    manualDayOverrides: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    ...(deletedAt ? { deletedAt } : {}),
  };
}

test('normalizeCourseCategory trims, caps at 40 chars, and defaults empty to Genel', () => {
  assert.equal(normalizeCourseCategory(''), 'Genel');
  assert.equal(normalizeCourseCategory('   '), 'Genel');
  assert.equal(normalizeCourseCategory(undefined), 'Genel');
  assert.equal(normalizeCourseCategory('  Matematik  '), 'Matematik');
  assert.equal(normalizeCourseCategory('a'.repeat(50)).length, 40);
});

test('getCourseCompletionPercent & isCourseCompleted handle empty, partial, near-100%, and 100%', () => {
  const emptyCourse = makeCourse('empty', 'Genel', []);
  assert.equal(getCourseCompletionPercent(emptyCourse), 0);
  assert.equal(isCourseCompleted(emptyCourse), false);

  const partialCourse = makeCourse('partial', 'Genel', [
    makeVideo('v1', 600, true),
    makeVideo('v2', 600, false, 300),
  ]);
  assert.equal(getCourseCompletionPercent(partialCourse), 75);
  assert.equal(isCourseCompleted(partialCourse), false);

  // Near-100% (99.9%) should NOT round up to 100% while an uncompleted video remains
  const nearDoneCourse = makeCourse('near', 'Genel', [
    makeVideo('v1', 1000, true),
    makeVideo('v2', 1, false, 0),
  ]);
  assert.equal(getCourseCompletionPercent(nearDoneCourse), 99);
  assert.equal(isCourseCompleted(nearDoneCourse), false);

  const doneCourse = makeCourse('done', 'Genel', [
    makeVideo('v1', 600, true),
    makeVideo('v2', 600, true),
  ]);
  assert.equal(getCourseCompletionPercent(doneCourse), 100);
  assert.equal(isCourseCompleted(doneCourse), true);
});

test('partitionCoursesByCompletion separates active and 100% completed courses preserving order', () => {
  const c1 = makeCourse('1', 'Matematik', [makeVideo('v1', 100, false)]);
  const c2 = makeCourse('2', 'Tarih', [makeVideo('v1', 100, true)]);
  const c3 = makeCourse('3', 'Matematik', [makeVideo('v1', 100, true), makeVideo('v2', 100, false)]);
  const c4 = makeCourse('4', 'Türkçe', [makeVideo('v1', 100, true)]);

  const { inProgress, completed } = partitionCoursesByCompletion([c1, c2, c3, c4]);
  assert.deepEqual(
    inProgress.map((c) => c.id),
    ['1', '3']
  );
  assert.deepEqual(
    completed.map((c) => c.id),
    ['2', '4']
  );
});

test('getSidebarCategoryChips counts used categories in configured order plus custom ones', () => {
  const courses = [
    makeCourse('1', 'Özel Ders', [makeVideo('v1', 100, false)]),
    makeCourse('2', 'Matematik', [makeVideo('v1', 100, false)]),
    makeCourse('3', 'Matematik', [makeVideo('v1', 100, true)]),
    makeCourse('4', '', [makeVideo('v1', 100, false)]),
  ];

  const chips = getSidebarCategoryChips(courses, ['Genel', 'Matematik', 'Tarih']);
  assert.deepEqual(chips, [
    { category: 'Genel', count: 1 },
    { category: 'Matematik', count: 2 },
    { category: 'Özel Ders', count: 1 },
  ]);
});

test('moveCourseInList swaps neighbors within scopeIds skipping trashed or other-group items', () => {
  const trashed = makeCourse('trashed', 'Genel', [makeVideo('v1', 100, false)], '2026-01-02');
  const active1 = makeCourse('a1', 'Matematik', [makeVideo('v1', 100, false)]);
  const completed1 = makeCourse('comp1', 'Matematik', [makeVideo('v1', 100, true)]);
  const active2 = makeCourse('a2', 'Tarih', [makeVideo('v1', 100, false)]);

  const list = [trashed, active1, completed1, active2];

  // Move a1 down within in-progress scope ['a1', 'a2'] -> skips comp1 and swaps a1 with a2
  const movedDown = moveCourseInList(list, 'a1', 'down', ['a1', 'a2']);
  assert.deepEqual(
    movedDown.map((c) => c.id),
    ['trashed', 'a2', 'comp1', 'a1']
  );

  // Move a1 up within updated in-progress scope ['a2', 'a1'] -> swaps back
  const movedUp = moveCourseInList(movedDown, 'a1', 'up', ['a2', 'a1']);
  assert.deepEqual(
    movedUp.map((c) => c.id),
    ['trashed', 'a1', 'comp1', 'a2']
  );

  // Boundary no-ops return exact same reference
  assert.equal(moveCourseInList(list, 'a1', 'up', ['a1', 'a2']), list);
  assert.equal(moveCourseInList(list, 'a2', 'down', ['a1', 'a2']), list);
  assert.equal(moveCourseInList(list, 'missing', 'down', ['a1', 'a2']), list);
});
