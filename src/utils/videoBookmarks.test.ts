import assert from 'node:assert/strict';
import test from 'node:test';
import type { VideoItem } from '../types/study';
import {
  MAX_BOOKMARK_NOTE_LENGTH,
  MAX_BOOKMARKS_PER_VIDEO,
  addVideoBookmark,
  deleteVideoBookmark,
  getPrimaryBookmarkSeconds,
  isVideoBookmarked,
  sanitizeVideoBookmarks,
  updateVideoBookmarkNote,
} from './videoBookmarks';

function makeVideo(overrides: Partial<VideoItem> = {}): VideoItem {
  return {
    id: 'vid-1',
    title: 'Örnek Video',
    durationSeconds: 1200,
    watchedSeconds: 0,
    completed: false,
    notes: '',
    ...overrides,
  };
}

test('addVideoBookmark adds sorted timestamped bookmarks and sets bookmarked true', () => {
  let video = makeVideo();
  video = addVideoBookmark(video, 420, '  İkinci bölüm başlangıcı  ', 'bm-late');
  video = addVideoBookmark(video, 95, 'Önemli formül', 'bm-early');

  assert.equal(video.bookmarked, true);
  assert.equal(video.bookmarks?.length, 2);
  assert.deepEqual(
    video.bookmarks?.map((b) => ({ id: b.id, timeSeconds: b.timeSeconds, note: b.note })),
    [
      { id: 'bm-early', timeSeconds: 95, note: 'Önemli formül' },
      { id: 'bm-late', timeSeconds: 420, note: 'İkinci bölüm başlangıcı' },
    ]
  );
  assert.equal(getPrimaryBookmarkSeconds(video), 95);
});

test('addVideoBookmark updates existing bookmark when marking the same second again', () => {
  let video = makeVideo();
  video = addVideoBookmark(video, 180, 'İlk açıklama', 'bm-1');
  video = addVideoBookmark(video, 180.4, 'Güncel açıklama', 'bm-2');

  assert.equal(video.bookmarks?.length, 1);
  assert.equal(video.bookmarks?.[0].id, 'bm-1');
  assert.equal(video.bookmarks?.[0].note, 'Güncel açıklama');
});

test('addVideoBookmark clamps seconds to video duration and enforces MAX_BOOKMARKS_PER_VIDEO', () => {
  let video = makeVideo({ durationSeconds: 600 });
  for (let i = 0; i < MAX_BOOKMARKS_PER_VIDEO + 3; i += 1) {
    video = addVideoBookmark(video, i * 10 + 5, `Not ${i}`, `bm-${i}`);
  }
  assert.equal(video.bookmarks?.length, MAX_BOOKMARKS_PER_VIDEO);

  const clamped = addVideoBookmark(makeVideo({ durationSeconds: 300 }), 9999, 'Sınır dışı', 'bm-clamp');
  assert.equal(clamped.bookmarks?.[0].timeSeconds, 300);

  const negative = addVideoBookmark(makeVideo({ durationSeconds: 300 }), -42, 'Negatif', 'bm-neg');
  assert.equal(negative.bookmarks?.[0].timeSeconds, 0);
});

test('updateVideoBookmarkNote edits note and truncates to MAX_BOOKMARK_NOTE_LENGTH', () => {
  let video = addVideoBookmark(makeVideo(), 65, 'Eski not', 'bm-1');
  video = updateVideoBookmarkNote(video, 'bm-1', '  ' + 'X'.repeat(MAX_BOOKMARK_NOTE_LENGTH + 25) + '  ');

  assert.equal(video.bookmarks?.[0].note.length, MAX_BOOKMARK_NOTE_LENGTH);
  assert.equal(video.bookmarked, true);
});

test('deleteVideoBookmark removes bookmark and clears bookmarked when last bookmark is removed', () => {
  let video = makeVideo();
  video = addVideoBookmark(video, 60, 'İlk an', 'bm-1');
  video = addVideoBookmark(video, 200, 'İkinci an', 'bm-2');

  video = deleteVideoBookmark(video, 'bm-1');
  assert.equal(video.bookmarks?.length, 1);
  assert.equal(video.bookmarked, true);
  assert.equal(getPrimaryBookmarkSeconds(video), 200);

  video = deleteVideoBookmark(video, 'bm-2');
  assert.equal(video.bookmarks, undefined);
  assert.equal(video.bookmarked, false);
  assert.equal(getPrimaryBookmarkSeconds(video), undefined);
});

test('sanitizeVideoBookmarks drops invalid items, deduplicates ids, and sorts ascending', () => {
  const sanitized = sanitizeVideoBookmarks(
    [
      null,
      { id: 'bad/id', timeSeconds: 'not-a-number', note: 'skip' },
      { id: 'a', timeSeconds: 500, note: 'Geç' },
      { id: 'a', timeSeconds: 45, note: 'Erken' },
    ],
    600
  );

  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].timeSeconds, 45);
  assert.equal(sanitized[1].timeSeconds, 500);
  assert.notEqual(sanitized[0].id, sanitized[1].id);
});

test('isVideoBookmarked detects either legacy boolean flag or timestamped bookmarks', () => {
  assert.equal(isVideoBookmarked(makeVideo()), false);
  assert.equal(isVideoBookmarked(makeVideo({ bookmarked: true })), true);
  assert.equal(
    isVideoBookmarked(
      makeVideo({
        bookmarked: false,
        bookmarks: [{ id: 'bm-1', timeSeconds: 42, note: 'Not' }],
      })
    ),
    true
  );
  assert.equal(isVideoBookmarked(makeVideo({ bookmarked: false, bookmarks: [] })), false);
});

