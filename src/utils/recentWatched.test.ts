import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_RECENT_WATCHED_ENTRIES,
  readRecentWatchedHistory,
  recordRecentWatchedEntry,
  sanitizeRecentWatchedHistory,
  writeRecentWatchedHistory,
} from './recentWatched';

test('recordRecentWatchedEntry prepends most recent video, deduplicates, and respects cooldown', () => {
  let history = recordRecentWatchedEntry([], 'c1', 'v1', 10_000);
  assert.deepEqual(history, [{ courseId: 'c1', videoId: 'v1', watchedAt: 10_000 }]);

  // Within 2s cooldown for the exact same head video -> returns same reference
  const same = recordRecentWatchedEntry(history, 'c1', 'v1', 11_000);
  assert.equal(same, history);

  // Different video moves to index 0 immediately
  history = recordRecentWatchedEntry(history, 'c2', 'v2', 11_500);
  assert.deepEqual(
    history.map((e) => `${e.courseId}:${e.videoId}`),
    ['c2:v2', 'c1:v1']
  );

  // Re-watching earlier video bumps it back to index 0 without duplicate
  history = recordRecentWatchedEntry(history, 'c1', 'v1', 15_000);
  assert.deepEqual(
    history.map((e) => `${e.courseId}:${e.videoId}`),
    ['c1:v1', 'c2:v2']
  );
  assert.equal(history[0].watchedAt, 15_000);
});

test('recordRecentWatchedEntry enforces MAX_RECENT_WATCHED_ENTRIES cap', () => {
  let history: ReturnType<typeof recordRecentWatchedEntry> = [];
  for (let i = 0; i < MAX_RECENT_WATCHED_ENTRIES + 5; i += 1) {
    history = recordRecentWatchedEntry(history, 'c1', `v-${i}`, 10_000 + i * 5_000);
  }
  assert.equal(history.length, MAX_RECENT_WATCHED_ENTRIES);
  assert.equal(history[0].videoId, `v-${MAX_RECENT_WATCHED_ENTRIES + 4}`);
});

test('sanitizeRecentWatchedHistory and storage helpers filter invalid entries and sort newest first', () => {
  const sanitized = sanitizeRecentWatchedHistory([
    null,
    { courseId: '', videoId: 'v0', watchedAt: 100 },
    { courseId: 'c1', videoId: 'v1', watchedAt: 1000 },
    { courseId: 'c2', videoId: 'v2', watchedAt: 5000 },
    { courseId: 'c1', videoId: 'v1', watchedAt: 2000 }, // duplicate skipped
  ]);
  assert.deepEqual(sanitized, [
    { courseId: 'c2', videoId: 'v2', watchedAt: 5000 },
    { courseId: 'c1', videoId: 'v1', watchedAt: 1000 },
  ]);

  const map = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };

  writeRecentWatchedHistory(sanitized, mockStorage);
  assert.deepEqual(readRecentWatchedHistory(mockStorage), sanitized);

  writeRecentWatchedHistory([], mockStorage);
  assert.deepEqual(readRecentWatchedHistory(mockStorage), []);
});
