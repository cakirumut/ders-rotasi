import assert from 'node:assert/strict';
import test from 'node:test';
import type { CoursePlaylist } from '../types/study';
import {
  applyCourseTitleCleanup,
  buildCourseTitleCleanupPreview,
  restoreCourseTitlesFromSnapshot,
} from './courseTitleCleanup';

function makeFixtureCourses(): CoursePlaylist[] {
  return [
    {
      id: 'course-ags',
      title: 'MEB - AGS Sözel Yetenek',
      channel: 'Hoca Kafası',
      sourceUrl: 'https://www.youtube.com/playlist?list=PLTestAgs12345',
      category: 'AGS',
      createdAt: '2026-10-01',
      lastWatchedVideoId: 'v-2',
      plan: {
        goalMode: 'days',
        targetDays: 14,
        dailyMinutes: 60,
        studyDays: [1, 2, 3, 4, 5],
        playbackSpeed: 1.25,
        startDate: '2026-10-01',
        bufferMinutesPerVideo: 0,
      },
      manualDayOverrides: { 'v-2': '2026-10-05' },
      videos: [
        {
          id: 'v-1',
          youtubeId: 'abc12345678',
          title: '1) MEB - AGS Sözel Yetenek - Sözcüğün Anlam Özellikleri I - Öznur SAAT YILDIRIM',
          durationSeconds: 1800,
          watchedSeconds: 1800,
          completed: true,
          completedAt: '2026-10-02',
          notes: 'Önemli not',
          bookmarked: true,
          bookmarks: [{ id: 'bm-1', timeSeconds: 420, note: 'Kritik kural' }],
        },
        {
          id: 'v-2',
          youtubeId: 'def12345678',
          title: '2) MEB - AGS Sözel Yetenek - Cümlede Anlam I - Öznur SAAT YILDIRIM',
          durationSeconds: 2100,
          watchedSeconds: 950,
          completed: false,
          notes: 'Yarıda kaldı',
        },
      ],
    },
    {
      id: 'course-clean',
      title: 'Temiz Liste',
      category: 'Genel',
      createdAt: '2026-10-01',
      plan: {
        goalMode: 'free',
        dailyMinutes: 60,
        studyDays: [1, 2, 3, 4, 5],
        playbackSpeed: 1,
        startDate: '2026-10-01',
        bufferMinutesPerVideo: 0,
      },
      manualDayOverrides: {},
      videos: [
        {
          id: 'c-1',
          title: 'Temel Kavramlar',
          durationSeconds: 1200,
          watchedSeconds: 0,
          completed: false,
          notes: '',
        },
      ],
    },
    {
      id: 'course-trashed',
      title: 'Silinmiş Liste',
      category: 'Genel',
      createdAt: '2026-10-01',
      deletedAt: '2026-10-03T10:00:00.000Z',
      plan: {
        goalMode: 'free',
        dailyMinutes: 60,
        studyDays: [1, 2, 3, 4, 5],
        playbackSpeed: 1,
        startDate: '2026-10-01',
        bufferMinutesPerVideo: 0,
      },
      manualDayOverrides: {},
      videos: [
        {
          id: 't-1',
          title: '01. Silinmiş Video Başlığı',
          durationSeconds: 900,
          watchedSeconds: 0,
          completed: false,
          notes: '',
        },
      ],
    },
  ];
}

test('buildCourseTitleCleanupPreview detects cleanable active courses and skips trashed or already-clean ones', () => {
  const courses = makeFixtureCourses();
  const preview = buildCourseTitleCleanupPreview(courses);

  assert.equal(preview.affectedCoursesCount, 1);
  assert.equal(preview.totalChangedVideos, 2);
  assert.equal(preview.plans[0].courseId, 'course-ags');
  assert.deepEqual(
    preview.plans[0].changes.map((c) => c.after),
    ['Sözcüğün Anlam Özellikleri I', 'Cümlede Anlam I']
  );
});

test('applyCourseTitleCleanup modifies ONLY video.title and preserves all progress, bookmarks, notes, and schedule overrides', () => {
  const originalCourses = makeFixtureCourses();
  const result = applyCourseTitleCleanup(originalCourses);

  assert.equal(result.affectedCoursesCount, 1);
  assert.equal(result.changedVideosCount, 2);

  // Unchanged courses keep exact object reference
  assert.equal(result.courses[1], originalCourses[1]);
  assert.equal(result.courses[2], originalCourses[2]);

  const cleanedCourse = result.courses[0];
  const origCourse = originalCourses[0];

  assert.equal(cleanedCourse.id, origCourse.id);
  assert.equal(cleanedCourse.title, origCourse.title);
  assert.equal(cleanedCourse.category, origCourse.category);
  assert.equal(cleanedCourse.lastWatchedVideoId, origCourse.lastWatchedVideoId);
  assert.deepEqual(cleanedCourse.plan, origCourse.plan);
  assert.deepEqual(cleanedCourse.manualDayOverrides, origCourse.manualDayOverrides);

  // Video 1: title cleaned, every progress/bookmark/note field preserved verbatim
  assert.equal(cleanedCourse.videos[0].title, 'Sözcüğün Anlam Özellikleri I');
  assert.equal(cleanedCourse.videos[0].id, 'v-1');
  assert.equal(cleanedCourse.videos[0].youtubeId, 'abc12345678');
  assert.equal(cleanedCourse.videos[0].durationSeconds, 1800);
  assert.equal(cleanedCourse.videos[0].watchedSeconds, 1800);
  assert.equal(cleanedCourse.videos[0].completed, true);
  assert.equal(cleanedCourse.videos[0].completedAt, '2026-10-02');
  assert.equal(cleanedCourse.videos[0].notes, 'Önemli not');
  assert.equal(cleanedCourse.videos[0].bookmarked, true);
  assert.deepEqual(cleanedCourse.videos[0].bookmarks, origCourse.videos[0].bookmarks);

  // Video 2: partial watch progress preserved verbatim
  assert.equal(cleanedCourse.videos[1].title, 'Cümlede Anlam I');
  assert.equal(cleanedCourse.videos[1].watchedSeconds, 950);
  assert.equal(cleanedCourse.videos[1].completed, false);
  assert.equal(cleanedCourse.videos[1].notes, 'Yarıda kaldı');
});

test('restoreCourseTitlesFromSnapshot reverts titles while keeping watch progress updated after cleanup', () => {
  const originalCourses = makeFixtureCourses();
  const applied = applyCourseTitleCleanup(originalCourses);

  // Simulate user watching more of video 2 after cleanup
  const progressedCourses = applied.courses.map((c) =>
    c.id === 'course-ags'
      ? {
          ...c,
          videos: c.videos.map((v) =>
            v.id === 'v-2' ? { ...v, watchedSeconds: 2100, completed: true, completedAt: '2026-10-06' } : v
          ),
        }
      : c
  );

  const restored = restoreCourseTitlesFromSnapshot(progressedCourses, applied.undoSnapshot);
  assert.equal(restored.affectedCoursesCount, 1);
  assert.equal(restored.restoredVideosCount, 2);
  assert.equal(
    restored.courses[0].videos[0].title,
    originalCourses[0].videos[0].title
  );
  assert.equal(
    restored.courses[0].videos[1].title,
    originalCourses[0].videos[1].title
  );
  // New progress made after cleanup must NOT be lost on undo!
  assert.equal(restored.courses[0].videos[1].watchedSeconds, 2100);
  assert.equal(restored.courses[0].videos[1].completed, true);
  assert.equal(restored.courses[0].videos[1].completedAt, '2026-10-06');
});
