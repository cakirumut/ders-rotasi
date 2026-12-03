import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedState } from '../data/seedData';
import { applyWatchedSecondsUpdate } from './videoProgress';

test('applyWatchedSecondsUpdate returns same state reference on no-op updates', () => {
  const state = createSeedState('2026-12-02');
  const video = state.courses[0].videos[3]; // tm-4, watchedSeconds: 820, durationSeconds: 2340

  const next = applyWatchedSecondsUpdate(
    state,
    state.courses[0].id,
    video.id,
    video.watchedSeconds,
    '2026-12-02'
  );

  assert.equal(next, state);
});

test('applyWatchedSecondsUpdate never un-completes an already completed video during seek/playback', () => {
  const state = createSeedState('2026-12-02');
  const completedVideo = state.courses[0].videos[0]; // tm-1, completed: true, completedAt: twoDaysAgo
  assert.equal(completedVideo.completed, true);

  const next = applyWatchedSecondsUpdate(
    state,
    state.courses[0].id,
    completedVideo.id,
    120, // user seeks back or player polls early timestamp
    '2026-12-02'
  );

  // Should remain completed with full watchedSeconds & original completedAt (and thus a no-op!)
  assert.equal(next, state);
  assert.equal(next.courses[0].videos[0].completed, true);
  assert.equal(next.courses[0].videos[0].completedAt, completedVideo.completedAt);
});

test('applyWatchedSecondsUpdate auto-completes near end and increments dailyLog.completedVideos once', () => {
  const state = createSeedState('2026-12-02');
  const pendingVideo = state.courses[0].videos[4]; // tm-5, duration: 1980, completed: false
  const prevCompletedToday = state.dailyLog['2026-12-02'].completedVideos;

  const next = applyWatchedSecondsUpdate(
    state,
    state.courses[0].id,
    pendingVideo.id,
    1978, // within last 3 seconds
    '2026-12-02'
  );

  assert.notEqual(next, state);
  const updatedVideo = next.courses[0].videos[4];
  assert.equal(updatedVideo.completed, true);
  assert.equal(updatedVideo.completedAt, '2026-12-02');
  assert.equal(updatedVideo.watchedSeconds, 1980);
  assert.equal(next.courses[0].lastWatchedVideoId, pendingVideo.id);
  assert.equal(next.dailyLog['2026-12-02'].completedVideos, prevCompletedToday + 1);
});

test('applyWatchedSecondsUpdate records lastWatchedVideoId on progress advance and preserves reference on repeat', () => {
  const state = createSeedState('2026-12-02');
  const pendingVideo = state.courses[0].videos[4]; // tm-5, watchedSeconds: 0

  const next = applyWatchedSecondsUpdate(
    state,
    state.courses[0].id,
    pendingVideo.id,
    45,
    '2026-12-02'
  );

  assert.notEqual(next, state);
  assert.equal(next.courses[0].lastWatchedVideoId, pendingVideo.id);
  assert.equal(next.courses[0].videos[4].watchedSeconds, 45);

  const repeated = applyWatchedSecondsUpdate(
    next,
    state.courses[0].id,
    pendingVideo.id,
    45,
    '2026-12-02'
  );
  assert.equal(repeated, next);
});

