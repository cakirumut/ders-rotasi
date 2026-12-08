import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_VIDEOS_PER_COURSE, sanitizeCourse, sanitizeCourseId } from './storage';

test('sanitizeCourseId produces deterministic IDs without timestamp drift on invalid inputs', () => {
  const first = sanitizeCourseId(undefined, 'course-0');
  const second = sanitizeCourseId(null, 'course-0');
  const third = sanitizeCourseId('', 'course-0');
  assert.equal(first, 'course-0');
  assert.equal(second, 'course-0');
  assert.equal(third, 'course-0');

  assert.equal(sanitizeCourseId('  tyt mat/1  '), 'tyt-mat-1');
  assert.equal(sanitizeCourseId(123, 'bad prefix!'), 'bad-prefix-');
});

test('sanitizeCourse clamps videos to MAX_VIDEOS_PER_COURSE (250) and assigns deterministic fallback id', () => {
  const videos = Array.from({ length: 265 }, (_, idx) => ({
    id: `v-${idx}`,
    title: `Video ${idx + 1}`,
    durationSeconds: 300,
    watchedSeconds: 0,
    completed: false,
    notes: '',
  }));

  const a = sanitizeCourse({ title: 'Büyük Kurs', videos }, 2);
  const b = sanitizeCourse({ title: 'Büyük Kurs', videos }, 2);

  assert.ok(a && b);
  assert.equal(a.id, 'course-2');
  assert.equal(b.id, 'course-2');
  assert.equal(a.videos.length, MAX_VIDEOS_PER_COURSE);
  assert.equal(MAX_VIDEOS_PER_COURSE, 250);
  assert.equal(a.videos[249].id, 'v-249');
});
