import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GUEST_ACTIVE_STORAGE_KEY,
  GUEST_STATE_STORAGE_KEY,
  createGuestSeedState,
  getGuestSamplePlaylist,
  loadGuestState,
  readGuestActiveFlag,
  resetGuestState,
  saveGuestState,
  shouldAutoStartGuestFromSearch,
  writeGuestActiveFlag,
} from './guestMode';

function createMemoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

test('shouldAutoStartGuestFromSearch recognizes autostart and guest query flags', () => {
  assert.equal(shouldAutoStartGuestFromSearch(''), false);
  assert.equal(shouldAutoStartGuestFromSearch('?foo=bar'), false);
  assert.equal(shouldAutoStartGuestFromSearch('?autostart=0'), false);
  assert.equal(shouldAutoStartGuestFromSearch('?autostart=1'), true);
  assert.equal(shouldAutoStartGuestFromSearch('?autostart=true'), true);
  assert.equal(shouldAutoStartGuestFromSearch('?guest=1'), true);
  assert.equal(shouldAutoStartGuestFromSearch('?tab=home&guest=true'), true);
});

test('guest active flag roundtrips cleanly via storage', () => {
  const storage = createMemoryStorage();
  assert.equal(readGuestActiveFlag(storage), false);
  writeGuestActiveFlag(true, storage);
  assert.equal(storage.getItem(GUEST_ACTIVE_STORAGE_KEY), '1');
  assert.equal(readGuestActiveFlag(storage), true);
  writeGuestActiveFlag(false, storage);
  assert.equal(readGuestActiveFlag(storage), false);
});

test('createGuestSeedState includes AGS split course, bookmarked math course, and free-mode course', () => {
  const state = createGuestSeedState('2026-12-08', 'dark');
  assert.equal(state.theme, 'dark');
  assert.equal(state.courses.length, 4);
  assert.ok(state.categories.includes('AGS'));
  assert.ok(state.courses.some((c) => c.plan.goalMode === 'free'));
  assert.ok(
    state.courses.some((c) =>
      c.videos.some((v) => v.bookmarks && v.bookmarks.length >= 2)
    )
  );
});

test('saveGuestState, loadGuestState, and resetGuestState persist and restore sanitized local state', () => {
  const storage = createMemoryStorage();
  const initial = loadGuestState('2026-12-08', 'light', storage);
  assert.equal(initial.courses.length, 4);

  const modified = {
    ...initial,
    courses: initial.courses.slice(0, 2),
    activeCourseId: initial.courses[1].id,
  };
  saveGuestState(modified, storage);
  assert.ok(storage.getItem(GUEST_STATE_STORAGE_KEY));

  const reloaded = loadGuestState('2026-12-08', 'dark', storage);
  assert.equal(reloaded.courses.length, 2);
  assert.equal(reloaded.activeCourseId, initial.courses[1].id);
  assert.equal(reloaded.theme, 'dark');

  const reset = resetGuestState('2026-12-08', 'light', storage);
  assert.equal(reset.courses.length, 4);
  const reloadedAfterReset = loadGuestState('2026-12-08', 'light', storage);
  assert.equal(reloadedAfterReset.courses.length, 4);
});

test('getGuestSamplePlaylist returns non-empty demo playlist for offline testing', () => {
  const sample = getGuestSamplePlaylist();
  assert.equal(sample.playlistId, 'PLDemoCografya2026');
  assert.ok(sample.videos.length >= 3);
  assert.ok(sample.videos.every((v) => v.durationSeconds > 60));
});
