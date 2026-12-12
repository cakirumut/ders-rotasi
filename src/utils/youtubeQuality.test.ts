import test from 'node:test';
import assert from 'node:assert/strict';
import {
  YOUTUBE_TARGET_QUALITY,
  applyYouTube1080pQuality,
  resolvePreferredYouTubeQuality,
} from './youtubeQuality';

test('resolvePreferredYouTubeQuality always selects hd1080 when available or before levels load', () => {
  assert.equal(resolvePreferredYouTubeQuality(), YOUTUBE_TARGET_QUALITY);
  assert.equal(resolvePreferredYouTubeQuality([]), YOUTUBE_TARGET_QUALITY);
  assert.equal(
    resolvePreferredYouTubeQuality(['highres', 'hd2160', 'hd1440', 'hd1080', 'hd720', 'large']),
    'hd1080'
  );
  assert.equal(resolvePreferredYouTubeQuality(['hd1080', 'hd720', 'medium']), 'hd1080');
});

test('resolvePreferredYouTubeQuality falls back cleanly when a video has no 1080p stream', () => {
  assert.equal(resolvePreferredYouTubeQuality(['hd720', 'large', 'medium']), 'hd720');
  assert.equal(resolvePreferredYouTubeQuality(['large', 'medium', 'small']), 'large');
  assert.equal(resolvePreferredYouTubeQuality(['auto']), 'hd1080');
});

test('applyYouTube1080pQuality calls both setPlaybackQualityRange and setPlaybackQuality', () => {
  const rangeCalls: Array<[string, string | undefined]> = [];
  const qualityCalls: string[] = [];

  const desired = applyYouTube1080pQuality({
    getAvailableQualityLevels: () => ['hd1080', 'hd720', 'large'],
    getPlaybackQuality: () => 'large',
    setPlaybackQualityRange: (min, max) => rangeCalls.push([min, max]),
    setPlaybackQuality: (q) => qualityCalls.push(q),
  });

  assert.equal(desired, 'hd1080');
  assert.deepEqual(rangeCalls, [['hd1080', 'hd1080']]);
  assert.deepEqual(qualityCalls, ['hd1080']);
});

test('applyYouTube1080pQuality still pins quality range even when current quality already reports hd1080', () => {
  const rangeCalls: Array<[string, string | undefined]> = [];
  const qualityCalls: string[] = [];

  applyYouTube1080pQuality({
    getAvailableQualityLevels: () => ['hd1080', 'hd720'],
    getPlaybackQuality: () => 'hd1080',
    setPlaybackQualityRange: (min, max) => rangeCalls.push([min, max]),
    setPlaybackQuality: (q) => qualityCalls.push(q),
  });

  assert.deepEqual(rangeCalls, [['hd1080', 'hd1080']]);
  assert.deepEqual(qualityCalls, []);
});
