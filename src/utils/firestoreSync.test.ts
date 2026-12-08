import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedState } from '../data/seedData';
import {
  FIRESTORE_DEBOUNCE_MS,
  FIRESTORE_MAX_WAIT_MS,
  MAX_COURSE_DOC_BYTES,
  areStatesContentEqual,
  buildCourseDocData,
  buildUserProfileDocData,
  computeDirtyChanges,
  computeSyncFingerprint,
  parseCloudSnapshot,
} from './firestoreSyncHelpers';
import {
  FirestoreSyncCoordinator,
  type SyncCoordinatorStatus,
  type SyncTimerApi,
} from './firestoreSyncCoordinator';
import type { StudyAppState } from '../types/study';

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

function createFakeTimers() {
  let now = 0;
  let nextId = 1;
  const tasks = new Map<number, { runAt: number; fn: () => void }>();

  const api: SyncTimerApi = {
    setTimeout(fn: () => void, delayMs: number) {
      const id = nextId++;
      tasks.set(id, { runAt: now + delayMs, fn });
      return id as unknown as ReturnType<typeof globalThis.setTimeout>;
    },
    clearTimeout(id: ReturnType<typeof globalThis.setTimeout>) {
      tasks.delete(id as unknown as number);
    },
  };

  function advanceBy(ms: number) {
    const target = now + ms;
    while (true) {
      let earliestId: number | null = null;
      let earliestRunAt = Infinity;
      for (const [id, task] of tasks.entries()) {
        if (task.runAt <= target && task.runAt < earliestRunAt) {
          earliestRunAt = task.runAt;
          earliestId = id;
        }
      }
      if (earliestId === null) break;
      const task = tasks.get(earliestId)!;
      tasks.delete(earliestId);
      now = task.runAt;
      task.fn();
    }
    now = target;
  }

  return { api, advanceBy };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flushAsyncTurns(): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, 0));
}

test('flushNow snapshots state before await, prevents concurrent writes, and syncs in-flight edits in next round', async () => {
  const initial = createSeedState('2026-12-02');
  const TARGET_VIDEO_IDX = 4; // tm-5: incomplete video with empty notes
  let currentState: StudyAppState = {
    ...initial,
    courses: initial.courses.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            videos: c.videos.map((v, vi) =>
              vi === TARGET_VIDEO_IDX ? { ...v, watchedSeconds: 120 } : v
            ),
          }
        : c
    ),
  };

  const fakeTimers = createFakeTimers();
  const statuses: SyncCoordinatorStatus[] = [];
  const writtenWatchedSeconds: number[] = [];
  const writtenNotes: string[] = [];
  let activeWrites = 0;
  let maxConcurrentWrites = 0;

  const firstWriteDeferred = createDeferred<void>();
  const secondWriteDeferred = createDeferred<void>();
  let writeCallIndex = 0;

  const coordinator = new FirestoreSyncCoordinator({
    getState: () => currentState,
    canSync: () => ({ uid: 'uid-1', ready: true }),
    isOnline: () => true,
    timers: fakeTimers.api,
    onStatusChange: (s) => statuses.push(s),
    writeToCloud: async (_uid, snapshot) => {
      activeWrites += 1;
      maxConcurrentWrites = Math.max(maxConcurrentWrites, activeWrites);
      const callNum = ++writeCallIndex;
      writtenWatchedSeconds.push(snapshot.courses[0].videos[TARGET_VIDEO_IDX].watchedSeconds);
      writtenNotes.push(snapshot.courses[0].videos[TARGET_VIDEO_IDX].notes);

      try {
        if (callNum === 1) {
          await firstWriteDeferred.promise;
        } else if (callNum === 2) {
          await secondWriteDeferred.promise;
        }
        return {
          wroteCount: 1,
          syncedAtIso: `2026-12-02T12:00:0${callNum}.000Z`,
          hasProfileDoc: true,
          knownCourseIds: new Set(snapshot.courses.map((c) => c.id)),
        };
      } finally {
        activeWrites -= 1;
      }
    },
  });

  coordinator.setBaseline(initial, {
    hasProfileDoc: true,
    knownCourseIds: new Set(initial.courses.map((c) => c.id)),
  });

  // Start first flush with watchedSeconds = 120
  const p1 = coordinator.flushNow(false);
  assert.equal(writeCallIndex, 1);
  assert.equal(activeWrites, 1);

  // While first write is still in flight (awaiting), user updates video progress & notes
  currentState = {
    ...currentState,
    courses: currentState.courses.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            videos: c.videos.map((v, vi) =>
              vi === TARGET_VIDEO_IDX
                ? { ...v, watchedSeconds: 245, notes: 'Kayıt sırasındaki not' }
                : v
            ),
          }
        : c
    ),
  };
  coordinator.onStateChanged(currentState);

  // Triggering a concurrent flushNow must NOT start a second parallel write
  const p2 = coordinator.flushNow(true);
  assert.equal(writeCallIndex, 1);
  assert.equal(maxConcurrentWrites, 1);

  // Complete first write; coordinator must immediately sequence round 2 for the updated snapshot
  firstWriteDeferred.resolve();
  await flushAsyncTurns();

  assert.equal(writeCallIndex, 2);
  assert.equal(maxConcurrentWrites, 1);

  // Complete second write
  secondWriteDeferred.resolve();
  const [res1, res2] = await Promise.all([p1, p2]);
  assert.equal(res1, true);
  assert.equal(res2, true);

  assert.deepEqual(writtenWatchedSeconds, [120, 245]);
  assert.deepEqual(writtenNotes, ['', 'Kayıt sırasındaki not']);
  assert.deepEqual(coordinator.getLastSyncedFingerprint(), computeSyncFingerprint(currentState));
  assert.equal(statuses[statuses.length - 1], 'synced');
});

test('flushNow computes lastSyncedFingerprint strictly from pre-await snapshot so unqueued in-flight edits stay dirty for next round', async () => {
  const initial = createSeedState('2026-12-02');
  const TARGET_VIDEO_IDX = 4; // tm-5: incomplete video
  const stateS1: StudyAppState = {
    ...initial,
    courses: initial.courses.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            videos: c.videos.map((v, vi) =>
              vi === TARGET_VIDEO_IDX ? { ...v, watchedSeconds: 90 } : v
            ),
          }
        : c
    ),
  };
  let currentState = stateS1;
  const fakeTimers = createFakeTimers();
  const deferred1 = createDeferred<void>();
  const statuses: SyncCoordinatorStatus[] = [];
  const writes: number[] = [];

  const coordinator = new FirestoreSyncCoordinator({
    getState: () => currentState,
    canSync: () => ({ uid: 'uid-1', ready: true }),
    isOnline: () => true,
    timers: fakeTimers.api,
    onStatusChange: (s) => statuses.push(s),
    writeToCloud: async (_uid, snapshot) => {
      writes.push(snapshot.courses[0].videos[TARGET_VIDEO_IDX].watchedSeconds);
      if (writes.length === 1) {
        await deferred1.promise;
      }
      return {
        wroteCount: 1,
        syncedAtIso: '2026-12-02T12:00:00.000Z',
        hasProfileDoc: true,
        knownCourseIds: new Set(snapshot.courses.map((c) => c.id)),
      };
    },
  });

  coordinator.setBaseline(initial, {
    hasProfileDoc: true,
    knownCourseIds: new Set(initial.courses.map((c) => c.id)),
  });

  const flushPromise = coordinator.flushNow(false);

  // Mutate state to S2 during await without calling flushNow a second time
  const stateS2: StudyAppState = {
    ...stateS1,
    courses: stateS1.courses.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            videos: c.videos.map((v, vi) =>
              vi === TARGET_VIDEO_IDX ? { ...v, watchedSeconds: 180 } : v
            ),
          }
        : c
    ),
  };
  currentState = stateS2;
  coordinator.onStateChanged(currentState);

  deferred1.resolve();
  await flushPromise;

  // Fingerprint MUST equal S1 (written snapshot), NOT S2!
  assert.deepEqual(coordinator.getLastSyncedFingerprint(), computeSyncFingerprint(stateS1));
  const remainingDiff = computeDirtyChanges(coordinator.getLastSyncedFingerprint(), stateS2);
  assert.deepEqual(remainingDiff.dirtyCourseIds, ['course-tyt-mat']);
  assert.equal(statuses[statuses.length - 1], 'pending');

  // Advancing debounce timer flushes S2 in the next round
  fakeTimers.advanceBy(FIRESTORE_DEBOUNCE_MS);
  await flushAsyncTurns();

  assert.deepEqual(writes, [90, 180]);
  assert.deepEqual(coordinator.getLastSyncedFingerprint(), computeSyncFingerprint(stateS2));
});

test('continuous edits resetting 3s debounce still flush within 15s max-wait guarantee', async () => {
  const initial = createSeedState('2026-12-02');
  const TARGET_VIDEO_IDX = 4; // tm-5: incomplete video
  let currentState = initial;
  const fakeTimers = createFakeTimers();
  const flushedWatchedSeconds: number[] = [];

  const coordinator = new FirestoreSyncCoordinator({
    getState: () => currentState,
    canSync: () => ({ uid: 'uid-1', ready: true }),
    isOnline: () => true,
    timers: fakeTimers.api,
    onStatusChange: () => {},
    writeToCloud: async (_uid, snapshot) => {
      flushedWatchedSeconds.push(snapshot.courses[0].videos[TARGET_VIDEO_IDX].watchedSeconds);
      return {
        wroteCount: 1,
        syncedAtIso: '2026-12-02T12:00:15.000Z',
        hasProfileDoc: true,
        knownCourseIds: new Set(snapshot.courses.map((c) => c.id)),
      };
    },
  });

  coordinator.setBaseline(initial, {
    hasProfileDoc: true,
    knownCourseIds: new Set(initial.courses.map((c) => c.id)),
  });

  // Simulate continuous video playback ticking every 1 second (repeatedly resetting the 3s debounce)
  for (let sec = 1; sec <= 14; sec += 1) {
    currentState = {
      ...currentState,
      courses: currentState.courses.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              videos: c.videos.map((v, vi) =>
                vi === TARGET_VIDEO_IDX ? { ...v, watchedSeconds: sec * 10 } : v
              ),
            }
          : c
      ),
    };
    coordinator.onStateChanged(currentState);
    if (sec < 14) {
      fakeTimers.advanceBy(1_000);
    }
  }

  // At t = 13s, debounce was reset every second so no flush has run yet
  assert.deepEqual(flushedWatchedSeconds, []);

  // Advance another 1s (t = 14s, 14s since first dirty change at t=0s) -> still < 15s
  fakeTimers.advanceBy(1_000);
  await flushAsyncTurns();
  assert.deepEqual(flushedWatchedSeconds, []);

  // Advance final 1s to hit t = 15s (FIRESTORE_MAX_WAIT_MS) -> guaranteed flush fires!
  fakeTimers.advanceBy(FIRESTORE_MAX_WAIT_MS - 14_000);
  await flushAsyncTurns();

  assert.deepEqual(flushedWatchedSeconds, [140]);
  assert.deepEqual(coordinator.getLastSyncedFingerprint(), computeSyncFingerprint(currentState));

  // Verify normal 3s quiet debounce still works after max-wait flush
  currentState = {
    ...currentState,
    courses: currentState.courses.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            videos: c.videos.map((v, vi) =>
              vi === TARGET_VIDEO_IDX ? { ...v, watchedSeconds: 200 } : v
            ),
          }
        : c
    ),
  };
  coordinator.onStateChanged(currentState);
  fakeTimers.advanceBy(FIRESTORE_DEBOUNCE_MS);
  await flushAsyncTurns();

  assert.deepEqual(flushedWatchedSeconds, [140, 200]);
});

test('goalMode, targetDays, and targetEndDate round-trip cleanly through buildCourseDocData and parseCloudSnapshot', () => {
  const seed = createSeedState('2026-12-02');
  const updatedSeed: StudyAppState = {
    ...seed,
    courses: seed.courses.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            plan: {
              ...c.plan,
              goalMode: 'days',
              targetDays: 14,
            },
          }
        : {
            ...c,
            plan: {
              ...c.plan,
              goalMode: 'date',
              targetEndDate: '2026-12-20',
            },
          }
    ),
  };

  // Changing goalMode triggers dirty course sync without marking profile dirty
  const diff = computeDirtyChanges(computeSyncFingerprint(seed), updatedSeed);
  assert.equal(diff.profileDirty, false);
  assert.deepEqual(diff.dirtyCourseIds, ['course-tyt-mat', 'course-react-ts']);

  const profileDoc = buildUserProfileDocData('uid-1', updatedSeed, '2026-12-02T12:00:00.000Z', true);
  const courseDocs = updatedSeed.courses.map((c) => {
    const built = buildCourseDocData('uid-1', c, '2026-12-02T12:00:00.000Z', true);
    const planObj = built.data.plan as Record<string, unknown>;
    assert.equal(Object.values(planObj).includes(undefined), false);
    return { id: built.courseId, data: built.data };
  });

  const parsed = parseCloudSnapshot('uid-1', profileDoc, courseDocs);
  assert.equal(parsed.status, 'ok');
  if (parsed.status === 'ok') {
    assert.equal(areStatesContentEqual(updatedSeed, parsed.state), true);
    assert.equal(parsed.state.courses[0].plan.goalMode, 'days');
    assert.equal(parsed.state.courses[0].plan.targetDays, 14);
    assert.equal(parsed.state.courses[1].plan.goalMode, 'date');
    assert.equal(parsed.state.courses[1].plan.targetEndDate, '2026-12-20');
  }
});

test('short videos (<30s) and custom playbackSpeed values round-trip cleanly without dirty diffs', () => {
  const seed = createSeedState('2026-12-02');
  const customState: StudyAppState = {
    ...seed,
    courses: seed.courses.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            plan: { ...c.plan, playbackSpeed: 0.75 },
            videos: c.videos.map((v, vIdx) => (vIdx === 0 ? { ...v, durationSeconds: 15, watchedSeconds: 15 } : v)),
          }
        : c
    ),
  };

  const profileDoc = buildUserProfileDocData('uid-1', customState, '2026-12-02T12:00:00.000Z', true);
  const courseDocs = customState.courses.map((c) => {
    const built = buildCourseDocData('uid-1', c, '2026-12-02T12:00:00.000Z', true);
    return { id: built.courseId, data: built.data };
  });

  const parsed = parseCloudSnapshot('uid-1', profileDoc, courseDocs);
  assert.equal(parsed.status, 'ok');
  if (parsed.status === 'ok') {
    assert.equal(parsed.state.courses[0].videos[0].durationSeconds, 15);
    assert.equal(parsed.state.courses[0].plan.playbackSpeed, 0.75);
    assert.equal(areStatesContentEqual(customState, parsed.state), true);
  }
});

test('goalMode free round-trips cleanly through buildCourseDocData and parseCloudSnapshot', () => {
  const seed = createSeedState('2026-12-02');
  const freeState: StudyAppState = {
    ...seed,
    courses: seed.courses.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            plan: {
              ...c.plan,
              goalMode: 'free',
            },
          }
        : c
    ),
  };

  const profileDoc = buildUserProfileDocData('uid-1', freeState, '2026-12-02T12:00:00.000Z', true);
  const courseDocs = freeState.courses.map((c) => {
    const built = buildCourseDocData('uid-1', c, '2026-12-02T12:00:00.000Z', true);
    return { id: built.courseId, data: built.data };
  });

  const parsed = parseCloudSnapshot('uid-1', profileDoc, courseDocs);
  assert.equal(parsed.status, 'ok');
  if (parsed.status === 'ok') {
    assert.equal(parsed.state.courses[0].plan.goalMode, 'free');
    assert.equal(areStatesContentEqual(freeState, parsed.state), true);
  }
});

test('lastWatchedVideoId marks course dirty, round-trips cleanly, and clears to null when removed', () => {
  const seed = createSeedState('2026-12-02');
  const targetVideoId = seed.courses[0].videos[4].id;
  const withLastWatched: StudyAppState = {
    ...seed,
    courses: seed.courses.map((c, idx) =>
      idx === 0 ? { ...c, lastWatchedVideoId: targetVideoId } : c
    ),
  };

  // Selecting/watching a video marks only that course dirty without touching profile
  const diff = computeDirtyChanges(computeSyncFingerprint(seed), withLastWatched);
  assert.equal(diff.profileDirty, false);
  assert.deepEqual(diff.dirtyCourseIds, ['course-tyt-mat']);

  const profileDoc = buildUserProfileDocData('uid-1', withLastWatched, '2026-12-02T12:00:00.000Z', true);
  const courseDocs = withLastWatched.courses.map((c) => {
    const built = buildCourseDocData('uid-1', c, '2026-12-02T12:00:00.000Z', true);
    return { id: built.courseId, data: built.data };
  });

  const parsed = parseCloudSnapshot('uid-1', profileDoc, courseDocs);
  assert.equal(parsed.status, 'ok');
  if (parsed.status === 'ok') {
    assert.equal(parsed.state.courses[0].lastWatchedVideoId, targetVideoId);
    assert.equal(areStatesContentEqual(withLastWatched, parsed.state), true);
  }

  // Clearing lastWatchedVideoId on an update writes null so Firestore removes stale video IDs
  const clearedUpdate = buildCourseDocData('uid-1', seed.courses[0], '__TS__', false);
  assert.equal(clearedUpdate.data.lastWatchedVideoId, null);
});

test('timestamped video bookmarks mark course dirty and round-trip cleanly through Firestore snapshot', () => {
  const seed = createSeedState('2026-12-02');
  const withBookmarks: StudyAppState = {
    ...seed,
    courses: seed.courses.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            videos: c.videos.map((v, vIdx) =>
              vIdx === 0
                ? {
                    ...v,
                    bookmarked: true,
                    bookmarks: [
                      {
                        id: 'bm-1',
                        timeSeconds: 258,
                        note: 'Çarpanlara ayırma püf noktası',
                        createdAt: '2026-12-02T12:15:00.000Z',
                      },
                    ],
                  }
                : v
            ),
          }
        : c
    ),
  };

  const diff = computeDirtyChanges(computeSyncFingerprint(seed), withBookmarks);
  assert.equal(diff.profileDirty, false);
  assert.deepEqual(diff.dirtyCourseIds, ['course-tyt-mat']);

  const profileDoc = buildUserProfileDocData('uid-1', withBookmarks, '2026-12-02T12:00:00.000Z', true);
  const courseDocs = withBookmarks.courses.map((c) => {
    const built = buildCourseDocData('uid-1', c, '2026-12-02T12:00:00.000Z', true);
    return { id: built.courseId, data: built.data };
  });

  const parsed = parseCloudSnapshot('uid-1', profileDoc, courseDocs);
  assert.equal(parsed.status, 'ok');
  if (parsed.status === 'ok') {
    const parsedBookmarks = parsed.state.courses[0].videos[0].bookmarks;
    assert.equal(parsedBookmarks?.length, 1);
    assert.equal(parsedBookmarks?.[0].timeSeconds, 258);
    assert.equal(parsedBookmarks?.[0].note, 'Çarpanlara ayırma püf noktası');
    assert.equal(areStatesContentEqual(withBookmarks, parsed.state), true);
  }
});

