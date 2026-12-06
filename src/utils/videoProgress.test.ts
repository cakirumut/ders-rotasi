import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedState } from '../data/seedData';
import { applyToggleVideoComplete, applyWatchedSecondsUpdate } from './videoProgress';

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

test('applyToggleVideoComplete prevents minute inflation on uncheck and reverts on original completedAt date', () => {
  const state = createSeedState('2026-12-10');
  const courseId = state.courses[0].id;
  const freshVideoId = state.courses[0].videos[4].id; // tm-5: 1980s @ 1.25x -> 26 min, watchedSeconds: 0
  const todayBefore = state.dailyLog['2026-12-10'];

  // Complete and then un-complete on the same day -> dailyLog['2026-12-10'] must return cleanly
  const completed = applyToggleVideoComplete(state, courseId, freshVideoId, '2026-12-10');
  assert.equal(completed.dailyLog['2026-12-10'].completedVideos, todayBefore.completedVideos + 1);
  assert.equal(completed.dailyLog['2026-12-10'].minutes, todayBefore.minutes + 26);

  const unchecked = applyToggleVideoComplete(completed, courseId, freshVideoId, '2026-12-10');
  assert.deepEqual(unchecked.dailyLog['2026-12-10'], todayBefore);

  // Un-complete a video originally completed on 2026-12-08 -> subtracts from 2026-12-08, NOT 2026-12-10
  const pastVideoId = state.courses[0].videos[0].id; // tm-1: completedAt '2026-12-08'
  const revertedPast = applyToggleVideoComplete(state, courseId, pastVideoId, '2026-12-10');
  assert.deepEqual(revertedPast.dailyLog['2026-12-10'], todayBefore);
  assert.equal(revertedPast.dailyLog['2026-12-08'].completedVideos, 0);
});

