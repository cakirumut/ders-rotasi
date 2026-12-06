import test from 'node:test';
import assert from 'node:assert/strict';
import type { StudyAppState } from '../types/study';
import {
  buildBackupFilename,
  parseBackupJson,
  serializeBackupJson,
} from './backupJson';

function createSampleState(): StudyAppState {
  return {
    version: 1,
    activeCourseId: 'course-1',
    categories: ['KPSS', 'Yazılım'],
    dailyLog: {
      '2026-12-05': { minutes: 75, completedVideos: 2 },
      '2026-12-06': { minutes: 40, completedVideos: 1 },
    },
    theme: 'dark',
    courses: [
      {
        id: 'course-1',
        title: 'KPSS Tarih Kampı',
        channel: 'Akademi',
        sourceUrl: 'https://www.youtube.com/playlist?list=PL1234567890',
        category: 'KPSS',
        createdAt: '2026-12-01',
        lastWatchedVideoId: 'vid-1',
        manualDayOverrides: { 'vid-2': '2026-12-08' },
        plan: {
          dailyMinutes: 90,
          goalMode: 'minutes',
          studyDays: [1, 2, 3, 4, 5],
          playbackSpeed: 1.5,
          startDate: '2026-12-01',
          bufferMinutesPerVideo: 5,
        },
        videos: [
          {
            id: 'vid-1',
            youtubeId: 'dQw4w9WgXcQ',
            title: 'İslamiyet Öncesi Türk Tarihi',
            durationSeconds: 1800,
            watchedSeconds: 1800,
            completed: true,
            completedAt: '2026-12-05',
            notes: 'Önemli özet notlar',
            bookmarked: true,
          },
          {
            id: 'vid-2',
            title: 'İlk Türk İslam Devletleri',
            durationSeconds: 1200,
            watchedSeconds: 300,
            completed: false,
            notes: '',
          },
        ],
      },
      {
        id: 'course-trashed',
        title: 'Eski Deneme Listesi',
        category: 'Genel',
        createdAt: '2026-11-15',
        deletedAt: '2026-12-03T10:00:00.000Z',
        manualDayOverrides: {},
        plan: {
          dailyMinutes: 60,
          goalMode: 'free',
          studyDays: [1, 3, 5],
          playbackSpeed: 1,
          startDate: '2026-11-15',
          bufferMinutesPerVideo: 0,
        },
        videos: [],
      },
    ],
  };
}

test('round-trips StudyAppState through serializeBackupJson and parseBackupJson', () => {
  const original = createSampleState();
  const json = serializeBackupJson(original, '2026-12-06T12:00:00.000Z');
  const parsed = parseBackupJson(json);

  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  assert.equal(parsed.exportedAt, '2026-12-06T12:00:00.000Z');
  assert.equal(parsed.stats.totalCourses, 2);
  assert.equal(parsed.stats.activeCourses, 1);
  assert.equal(parsed.stats.trashedCourses, 1);
  assert.equal(parsed.stats.totalVideos, 2);
  assert.equal(parsed.stats.dailyLogDays, 2);
  assert.equal(parsed.stats.skippedCourses, 0);

  assert.equal(parsed.state.activeCourseId, 'course-1');
  assert.equal(parsed.state.theme, 'dark');
  assert.deepEqual(parsed.state.categories, ['KPSS', 'Yazılım']);
  assert.equal(parsed.state.courses[0].videos[0].notes, 'Önemli özet notlar');
  assert.equal(parsed.state.courses[0].plan.playbackSpeed, 1.5);
  assert.equal(parsed.state.courses[1].deletedAt, '2026-12-03T10:00:00.000Z');
});

test('sanitizes untrusted fields, invalid URLs, duplicate IDs, and supports raw state JSON', () => {
  const rawJson = JSON.stringify({
    courses: [
      {
        id: 'dup-id',
        title: 'Ders A',
        sourceUrl: 'javascript:alert(1)',
        videos: [{ id: 'v1', title: 'Bölüm 1', durationSeconds: 999999, watchedSeconds: 100 }],
        plan: { dailyMinutes: 5, playbackSpeed: 9, studyDays: [1, 9, 2] },
      },
      {
        id: 'dup-id',
        title: 'Ders B',
        videos: [],
      },
      { invalid: true },
    ],
    activeCourseId: 'non-existent',
    categories: ['  Matematik  ', 'matematik', 'Tarih'],
    dailyLog: {
      '2026-12-06': { minutes: 35.7, completedVideos: -3 },
      'not-a-date': { minutes: 100, completedVideos: 2 },
    },
  });

  const parsed = parseBackupJson(rawJson);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  assert.equal(parsed.stats.totalCourses, 2);
  assert.equal(parsed.stats.skippedCourses, 1);
  assert.equal(parsed.state.courses[0].sourceUrl, undefined);
  assert.equal(parsed.state.courses[0].videos[0].durationSeconds, 86400);
  assert.equal(parsed.state.courses[0].plan.dailyMinutes, 15);
  assert.equal(parsed.state.courses[0].plan.playbackSpeed, 1);
  assert.deepEqual(parsed.state.courses[0].plan.studyDays, [1, 2]);
  assert.equal(parsed.state.courses[0].id, 'dup-id');
  assert.equal(parsed.state.courses[1].id, 'dup-id-2');
  assert.equal(parsed.state.activeCourseId, 'dup-id');
  assert.deepEqual(parsed.state.categories, ['Matematik', 'Tarih']);
  assert.deepEqual(parsed.state.dailyLog, {
    '2026-12-06': { minutes: 36, completedVideos: 0 },
  });
});

test('rejects empty, malformed, unrelated, or fully invalid backup payloads', () => {
  assert.equal(parseBackupJson('').ok, false);
  assert.equal(parseBackupJson('{bad json').ok, false);
  assert.equal(parseBackupJson('[]').ok, false);
  assert.equal(parseBackupJson('{"hello":"world"}').ok, false);

  const allInvalid = JSON.stringify({
    app: 'DersRotası',
    version: 1,
    state: {
      courses: [{ id: 'broken', title: '   ' }],
    },
  });
  assert.equal(parseBackupJson(allInvalid).ok, false);
});

test('buildBackupFilename produces dated JSON filename', () => {
  assert.equal(buildBackupFilename('2026-12-06'), 'dersrotasi-yedek-2026-12-06.json');
});
