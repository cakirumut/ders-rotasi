import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeYouTubeEmbedUrl,
  extractYouTubePlaylistId,
  formatDurationClock,
  formatDurationTurkish,
  isValidYouTubeVideoId,
  parseBulkVideoText,
  parseDurationText,
} from './playlistParser';

test('extractYouTubePlaylistId accepts valid YouTube playlist and watch URLs', () => {
  assert.equal(
    extractYouTubePlaylistId('https://www.youtube.com/playlist?list=PL5-da3qGB5ICCsgW1MxlZ0Hq8LL5U3u9y'),
    'PL5-da3qGB5ICCsgW1MxlZ0Hq8LL5U3u9y'
  );
  assert.equal(
    extractYouTubePlaylistId('https://youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abcdef'),
    'PL1234567890abcdef'
  );
  assert.equal(
    extractYouTubePlaylistId('PL1234567890abcdef'),
    'PL1234567890abcdef'
  );
});

test('extractYouTubePlaylistId rejects non-YouTube hosts and malicious schemes', () => {
  assert.equal(extractYouTubePlaylistId('http://127.0.0.1:8080/playlist?list=PL1234567890'), null);
  assert.equal(extractYouTubePlaylistId('http://169.254.169.254/latest?list=PL1234567890'), null);
  assert.equal(extractYouTubePlaylistId('https://evil.com/playlist?list=PL1234567890'), null);
  assert.equal(extractYouTubePlaylistId('javascript:alert(1)'), null);
  assert.equal(extractYouTubePlaylistId('https://www.youtube.com/watch?v=abc'), null);
});

test('isValidYouTubeVideoId and buildSafeYouTubeEmbedUrl validate 11-char IDs', () => {
  assert.equal(isValidYouTubeVideoId('dQw4w9WgXcQ'), true);
  assert.equal(isValidYouTubeVideoId('bad<script>'), false);
  assert.equal(
    buildSafeYouTubeEmbedUrl('dQw4w9WgXcQ'),
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0'
  );
  assert.equal(buildSafeYouTubeEmbedUrl('invalid'), null);
});

test('parseDurationText parses clock and Turkish human durations', () => {
  assert.equal(parseDurationText('14:30'), 870);
  assert.equal(parseDurationText('1:05:20'), 3920);
  assert.equal(parseDurationText('45 dk'), 2700);
  assert.equal(parseDurationText('1 sa 30 dk'), 5400);
  assert.equal(parseDurationText('25'), 1500);
  assert.equal(parseDurationText('invalid'), 0);
});

test('formatDurationClock and formatDurationTurkish format seconds accurately', () => {
  assert.equal(formatDurationClock(870), '14:30');
  assert.equal(formatDurationClock(3920), '1:05:20');
  assert.equal(formatDurationTurkish(5400), '1 sa 30 dk');
  assert.equal(formatDurationTurkish(1800), '30 dk');
});

test('parseBulkVideoText extracts titles and durations from multiple formats', () => {
  const sample = [
    '01. Temel Kavramlar - 24:15',
    '2) Üslü Sayılar | 1:05:00',
    'Köklü İfadeler (30 dk)',
    'Logaritma 18:40',
    'Sadece Başlık',
  ].join('\n');

  const parsed = parseBulkVideoText(sample, 15);
  assert.equal(parsed.length, 5);
  assert.deepEqual(parsed[0], { title: 'Temel Kavramlar', durationSeconds: 1455 });
  assert.deepEqual(parsed[1], { title: 'Üslü Sayılar', durationSeconds: 3900 });
  assert.deepEqual(parsed[2], { title: 'Köklü İfadeler', durationSeconds: 1800 });
  assert.deepEqual(parsed[3], { title: 'Logaritma', durationSeconds: 1120 });
  assert.deepEqual(parsed[4], { title: 'Sadece Başlık', durationSeconds: 900 });
});
