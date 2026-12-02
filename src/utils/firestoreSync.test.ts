import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedState } from '../data/seedData';
import {
  MAX_COURSE_DOC_BYTES,
  areStatesContentEqual,
  buildCourseDocData,
  buildUserProfileDocData,
  computeDirtyChanges,
  computeSyncFingerprint,
  parseCloudSnapshot,
} from './firestoreSyncHelpers';

test('computeDirtyChanges marks only the modified course dirty and skips unchanged docs', () => {
  const initial = createSeedState('2026-12-02');
  const prevFp = computeSyncFingerprint(initial);

  // Modify only a video note in the first course (course-tyt-mat)
  const updated = {
    ...initial,
    courses: initial.courses.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            videos: c.videos.map((v, vIdx) =>
              vIdx === 0 ? { ...v, notes: 'Güncellenmiş çalışma notu' } : v
            ),
          }
        : c
    ),
  };

  const diff = computeDirtyChanges(prevFp, updated);
  assert.equal(diff.profileDirty, false);
  assert.deepEqual(diff.dirtyCourseIds, ['course-tyt-mat']);
  assert.deepEqual(diff.deletedCourseIds, []);
});

test('computeDirtyChanges marks only profile dirty when theme or categories change', () => {
  const initial = createSeedState('2026-12-02');
  const prevFp = computeSyncFingerprint(initial);

  const updated = {
    ...initial,
    theme: 'dark' as const,
    categories: [...initial.categories, 'KPSS'],
  };

  const diff = computeDirtyChanges(prevFp, updated);
  assert.equal(diff.profileDirty, true);
  assert.deepEqual(diff.dirtyCourseIds, []);
  assert.deepEqual(diff.deletedCourseIds, []);
});

test('computeDirtyChanges detects deleted courses cleanly', () => {
  const initial = createSeedState('2026-12-02');
  const prevFp = computeSyncFingerprint(initial);

  const updated = {
    ...initial,
    courses: initial.courses.filter((c) => c.id !== 'course-react-ts'),
  };

  const diff = computeDirtyChanges(prevFp, updated);
  assert.equal(diff.profileDirty, true); // courseOrder changed
  assert.deepEqual(diff.dirtyCourseIds, []);
  assert.deepEqual(diff.deletedCourseIds, ['course-react-ts']);
});

test('buildCourseDocData omits undefined fields and enforces 1 MB document size guard', () => {
  const initial = createSeedState('2026-12-02');
  const course = initial.courses[0];
  const { courseId, data, byteSize } = buildCourseDocData('uid-123', course, '__TS__', true);

  assert.equal(courseId, 'course-tyt-mat');
  assert.equal(data.ownerUid, 'uid-123');
  assert.equal(data.serverCreatedAt, '__TS__');
  assert.equal(data.updatedAt, '__TS__');
  assert.ok(byteSize < MAX_COURSE_DOC_BYTES);

  // Oversized course with 250 max-length notes (~1 MB) should throw a clear Turkish error
  const oversizedCourse = {
    ...course,
    videos: Array.from({ length: 250 }, (_, i) => ({
      id: `v-${i}`,
      title: `Video ${i}`,
      durationSeconds: 1800,
      watchedSeconds: 0,
      completed: false,
      notes: 'A'.repeat(4000),
    })),
  };
  assert.throws(
    () => buildCourseDocData('uid-123', oversizedCourse, '__TS__', true),
    /1 MB/
  );
});

test('parseCloudSnapshot returns empty, ok, or corrupted without falling back to seed data', () => {
  assert.deepEqual(parseCloudSnapshot('uid-1', null, []), { status: 'empty' });

  // Corrupted profile document (wrong uid / missing categories)
  const badProfile = parseCloudSnapshot('uid-1', { uid: 'wrong-uid', version: 1 }, []);
  assert.equal(badProfile.status, 'corrupted');

  // Corrupted course document (missing title)
  const badCourse = parseCloudSnapshot(
    'uid-1',
    {
      uid: 'uid-1',
      version: 1,
      activeCourseId: 'c1',
      categories: ['Genel'],
      dailyLog: {},
      theme: 'light',
      courseOrder: ['c1'],
    },
    [{ id: 'c1', data: { ownerUid: 'uid-1', title: '' } }]
  );
  assert.equal(badCourse.status, 'corrupted');

  // Round-trip valid cloud snapshot
  const seed = createSeedState('2026-12-02');
  const profileDoc = buildUserProfileDocData('uid-1', seed, '2026-12-02T12:00:00.000Z', true);
  const courseDocs = seed.courses.map((c) => {
    const built = buildCourseDocData('uid-1', c, '2026-12-02T12:00:00.000Z', true);
    return { id: built.courseId, data: built.data };
  });

  const parsed = parseCloudSnapshot('uid-1', profileDoc, courseDocs);
  assert.equal(parsed.status, 'ok');
  if (parsed.status === 'ok') {
    assert.equal(areStatesContentEqual(seed, parsed.state), true);
  }
});

test('soft-deleting and restoring a playlist syncs deletedAt cleanly and keeps activeCourseId valid', () => {
  const seed = createSeedState('2026-12-02');
  const trashedAt = '2026-12-02T14:15:00.000Z';
  const withTrashed = {
    ...seed,
    courses: seed.courses.map((c, i) => (i === 0 ? { ...c, deletedAt: trashedAt } : c)),
  };

  // Trashing marks only that course + profile (activeCourseId) dirty
  const prevFp = computeSyncFingerprint(seed);
  const diff = computeDirtyChanges(prevFp, withTrashed);
  assert.equal(diff.profileDirty, true);
  assert.deepEqual(diff.dirtyCourseIds, ['course-tyt-mat']);
  assert.deepEqual(diff.deletedCourseIds, []);

  // Build payloads for update: trashed course writes deletedAt; restored course clears deletedAt to null
  const trashedPayload = buildCourseDocData('uid-1', withTrashed.courses[0], '__TS__', false);
  assert.equal(trashedPayload.data.deletedAt, trashedAt);

  const restoredPayload = buildCourseDocData('uid-1', seed.courses[0], '__TS__', false);
  assert.equal(restoredPayload.data.deletedAt, null);

  // Cloud snapshot parser picks active non-trashed course as activeCourseId
  const profileDoc = buildUserProfileDocData('uid-1', withTrashed, trashedAt, true);
  assert.equal(profileDoc.activeCourseId, 'course-react-ts');
  const courseDocs = withTrashed.courses.map((c) => {
    const built = buildCourseDocData('uid-1', c, trashedAt, true);
    return { id: built.courseId, data: built.data };
  });
  const parsed = parseCloudSnapshot('uid-1', profileDoc, courseDocs);
  assert.equal(parsed.status, 'ok');
  if (parsed.status === 'ok') {
    assert.equal(parsed.state.activeCourseId, 'course-react-ts');
    assert.equal(parsed.state.courses[0].deletedAt, trashedAt);
    assert.equal(parsed.state.courses[1].deletedAt, undefined);
  }
});
