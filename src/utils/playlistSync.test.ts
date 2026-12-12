import assert from 'node:assert/strict';
import test from 'node:test';
import type { CoursePlaylist } from '../types/study';
import {
  filterPlaylists,
  getCourseResumeVideo,
  getSyncableYouTubePlaylistId,
  mergeFetchedPlaylistVideos,
} from './playlistSync';

function makeCourse(overrides: Partial<CoursePlaylist> = {}): CoursePlaylist {
  return {
    id: overrides.id ?? 'c-1',
    title: overrides.title ?? 'TYT Matematik Kampı',
    channel: overrides.channel ?? 'Matematik Akademi',
    sourceUrl:
      overrides.sourceUrl ?? 'https://www.youtube.com/playlist?list=PL5-da3qGB5ICCsgW1MxlZ0Hq8LL5U3u9y',
    category: overrides.category ?? 'Matematik',
    createdAt: '2026-01-01',
    plan: {
      goalMode: 'minutes',
      dailyMinutes: 60,
      studyDays: [1, 2, 3, 4, 5],
      playbackSpeed: 1.25,
      startDate: '2026-01-01',
      bufferMinutesPerVideo: 0,
    },
    manualDayOverrides: {},
    videos: overrides.videos ?? [
      {
        id: 'v-1',
        youtubeId: 'dQw4w9WgXcQ',
        title: 'Temel Kavramlar',
        durationSeconds: 1200,
        watchedSeconds: 1200,
        completed: true,
        completedAt: '2026-01-02',
        notes: 'Önemli not',
        bookmarked: true,
        bookmarks: [{ id: 'bm-1', timeSeconds: 120, note: 'Formül' }],
      },
      {
        id: 'v-2',
        youtubeId: '9bZkp7q19f0',
        title: 'Sayı Basamakları',
        durationSeconds: 1500,
        watchedSeconds: 450,
        completed: false,
        notes: '',
      },
    ],
    ...overrides,
  };
}

test('filterPlaylists supports Turkish search, category filter, and completion status counts', () => {
  const inProgressMath = makeCourse({
    id: 'c-math',
    title: 'İntegral ve Türev Kampı',
    channel: 'Hoca Kanalı',
    category: 'Matematik',
  });
  const completedHistory = makeCourse({
    id: 'c-hist',
    title: 'AGS İnkılap Tarihi',
    channel: 'Tarih TV',
    category: 'AGS',
    videos: [
      {
        id: 'hv-1',
        youtubeId: 'aaaaaaaaaaa',
        title: 'Ders 1',
        durationSeconds: 900,
        watchedSeconds: 900,
        completed: true,
        notes: '',
      },
    ],
  });

  const all = filterPlaylists([inProgressMath, completedHistory], {
    query: '',
    category: 'ALL',
    status: 'all',
  });
  assert.equal(all.filtered.length, 2);
  assert.deepEqual(all.statusCounts, { all: 2, inProgress: 1, completed: 1 });

  // Turkish case-insensitive İ/i search
  const turkishSearch = filterPlaylists([inProgressMath, completedHistory], {
    query: 'inkılap',
    category: 'ALL',
    status: 'all',
  });
  assert.deepEqual(
    turkishSearch.filtered.map((c) => c.id),
    ['c-hist']
  );
  assert.deepEqual(turkishSearch.statusCounts, { all: 1, inProgress: 0, completed: 1 });

  // Status filter keeps accurate category counts
  const onlyCompleted = filterPlaylists([inProgressMath, completedHistory], {
    query: '',
    category: 'ALL',
    status: 'completed',
  });
  assert.deepEqual(
    onlyCompleted.filtered.map((c) => c.id),
    ['c-hist']
  );
  assert.deepEqual(onlyCompleted.statusCounts, { all: 2, inProgress: 1, completed: 1 });

  // Category filter
  const agsOnly = filterPlaylists([inProgressMath, completedHistory], {
    query: '',
    category: 'AGS',
    status: 'in-progress',
  });
  assert.equal(agsOnly.filtered.length, 0);
  assert.deepEqual(agsOnly.statusCounts, { all: 1, inProgress: 0, completed: 1 });
});

test('getSyncableYouTubePlaylistId extracts valid playlist IDs only', () => {
  const valid = makeCourse();
  assert.equal(getSyncableYouTubePlaylistId(valid), 'PL5-da3qGB5ICCsgW1MxlZ0Hq8LL5U3u9y');

  const noUrl = makeCourse({ sourceUrl: undefined });
  assert.equal(getSyncableYouTubePlaylistId(noUrl), null);

  const badUrl = makeCourse({ sourceUrl: 'https://example.com/playlist?list=PL1234567890' });
  assert.equal(getSyncableYouTubePlaylistId(badUrl), null);
});

test('mergeFetchedPlaylistVideos appends only new videos and preserves existing progress and notes', () => {
  const course = makeCourse();
  const result = mergeFetchedPlaylistVideos(
    course,
    [
      {
        youtubeId: 'dQw4w9WgXcQ', // already exists
        title: 'Temel Kavramlar (Güncel)',
        durationSeconds: 1200,
      },
      {
        youtubeId: '9bZkp7q19f0', // already exists
        title: 'Sayı Basamakları',
        durationSeconds: 1500,
      },
      {
        youtubeId: 'M7lc1UVf-VE', // NEW
        title: 'Bölme ve Bölünebilme',
        durationSeconds: 1840,
        channel: 'Matematik Akademi',
      },
      {
        youtubeId: 'M7lc1UVf-VE', // duplicate inside fetched batch
        title: 'Bölme ve Bölünebilme',
        durationSeconds: 1840,
      },
      {
        youtubeId: 'bad-id', // invalid YouTube ID
        title: 'Geçersiz',
        durationSeconds: 600,
      },
    ],
    {
      cleanTitles: false,
      idFactory: (idx, ytId) => `new-${idx}-${ytId}`,
    }
  );

  assert.equal(result.addedCount, 1);
  assert.equal(result.skippedDueToCap, 0);
  assert.equal(result.nextCourse.videos.length, 3);
  // Existing videos completely untouched
  assert.deepEqual(result.nextCourse.videos[0], course.videos[0]);
  assert.deepEqual(result.nextCourse.videos[1], course.videos[1]);
  assert.equal(result.nextCourse.videos[2].id, 'new-0-M7lc1UVf-VE');
  assert.equal(result.nextCourse.videos[2].youtubeId, 'M7lc1UVf-VE');
  assert.equal(result.nextCourse.videos[2].completed, false);
  assert.equal(result.nextCourse.videos[2].watchedSeconds, 0);
});

test('mergeFetchedPlaylistVideos returns original course reference when no new videos exist', () => {
  const course = makeCourse();
  const result = mergeFetchedPlaylistVideos(course, [
    { youtubeId: 'dQw4w9WgXcQ', title: 'Temel Kavramlar', durationSeconds: 1200 },
  ]);
  assert.equal(result.addedCount, 0);
  assert.equal(result.nextCourse, course);
});

test('mergeFetchedPlaylistVideos enforces MAX_VIDEOS_PER_COURSE cap cleanly', () => {
  const existing = Array.from({ length: 249 }, (_, i) => ({
    id: `v-${i}`,
    youtubeId: `yt${String(i).padStart(9, '0')}`,
    title: `Ders ${i + 1}`,
    durationSeconds: 600,
    watchedSeconds: 0,
    completed: false,
    notes: '',
  }));
  const course = makeCourse({ videos: existing });
  const result = mergeFetchedPlaylistVideos(
    course,
    [
      { youtubeId: 'newVideo001', title: 'Yeni 1', durationSeconds: 600 },
      { youtubeId: 'newVideo002', title: 'Yeni 2', durationSeconds: 600 },
    ],
    { cleanTitles: false }
  );

  assert.equal(result.addedCount, 1);
  assert.equal(result.skippedDueToCap, 1);
  assert.equal(result.nextCourse.videos.length, 250);
});

test('getCourseResumeVideo prefers lastWatched incomplete, then in-progress, then first pending', () => {
  const course = makeCourse({ lastWatchedVideoId: 'v-2' });
  assert.equal(getCourseResumeVideo(course)?.id, 'v-2');

  const noLastWatched = makeCourse({ lastWatchedVideoId: 'v-1' }); // v-1 is completed
  assert.equal(getCourseResumeVideo(noLastWatched)?.id, 'v-2');
});
