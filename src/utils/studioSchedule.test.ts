import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScheduledDay, VideoItem } from '../types/study';
import { buildStudioVideoScheduleMap } from './studioSchedule';

function makeVideo(id: string): VideoItem {
  return {
    id,
    title: `Video ${id}`,
    durationSeconds: 1200,
    completed: false,
    watchedSeconds: 0,
    notes: '',
    bookmarked: false,
  };
}

function makeDay(date: string, videos: VideoItem[], todayIso: string): ScheduledDay {
  return {
    date,
    dayOfWeek: new Date(`${date}T12:00:00`).getDay(),
    isToday: date === todayIso,
    isPast: date < todayIso,
    videos,
    segments: videos.map((video) => ({
      video,
      startSeconds: 0,
      endSeconds: video.durationSeconds,
      rawSeconds: video.durationSeconds,
      effectiveSeconds: video.durationSeconds,
      partIndex: 1,
      totalParts: 1,
    })),
    rawTotalSeconds: videos.length * 1200,
    effectiveTotalSeconds: videos.length * 1200,
    completedCount: 0,
    isCompletedDay: false,
  };
}

test('buildStudioVideoScheduleMap formats today, tomorrow, upcoming, overdue, and multi-day spans', () => {
  const todayIso = '2026-12-10';
  const schedule: ScheduledDay[] = [
    makeDay('2026-12-09', [makeVideo('v-overdue')], todayIso),
    makeDay('2026-12-10', [makeVideo('v-today'), makeVideo('v-split')], todayIso),
    makeDay('2026-12-11', [makeVideo('v-tomorrow'), makeVideo('v-split')], todayIso),
    makeDay('2026-12-14', [makeVideo('v-future')], todayIso),
  ];

  const map = buildStudioVideoScheduleMap(schedule, todayIso, new Set());

  assert.equal(map.get('v-overdue')?.tone, 'overdue');
  assert.match(map.get('v-overdue')?.label ?? '', /9 Ara, Çar · Geciken/);

  assert.equal(map.get('v-today')?.tone, 'today');
  assert.equal(map.get('v-today')?.label, 'Bugün · 10 Ara, Per');

  assert.equal(map.get('v-tomorrow')?.tone, 'upcoming');
  assert.equal(map.get('v-tomorrow')?.label, 'Yarın · 11 Ara, Cum');

  assert.equal(map.get('v-future')?.tone, 'upcoming');
  assert.equal(map.get('v-future')?.label, '14 Ara, Pzt');

  assert.equal(map.get('v-split')?.tone, 'today');
  assert.equal(map.get('v-split')?.label, 'Bugün – Yarın');
});

test('buildStudioVideoScheduleMap marks completed scheduled videos with completed tone instead of overdue', () => {
  const todayIso = '2026-12-10';
  const schedule: ScheduledDay[] = [makeDay('2026-12-10', [makeVideo('v-done')], todayIso)];

  const map = buildStudioVideoScheduleMap(schedule, todayIso, new Set(['v-done']));
  assert.equal(map.get('v-done')?.tone, 'completed');
  assert.equal(map.get('v-done')?.label, 'Bugün · 10 Ara, Per');
});
