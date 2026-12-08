import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeedState } from '../data/seedData';
import {
  applyStudyMinutesLog,
  applyToggleVideoComplete,
  applyWatchedSecondsUpdate,
  computeCappedWallClockDeltaSeconds,
  computeRemainingCompletionMinutes,
  consumePendingWatchMinutes,
  resolveBufferingPlaybackStatus,
  shouldAutoCompleteVideo,
} from './videoProgress';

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

test('computeCappedWallClockDeltaSeconds scales by speed and prevents fake seek inflation', () => {
  // Normal 2x playback: 2s video in 1000ms wall time -> 1s study time
  assert.equal(computeCappedWallClockDeltaSeconds(10, 12, 1000, 2), 1);
  // Normal 0.5x playback: 1s video after 2000ms wall time -> 2s study time
  assert.equal(computeCappedWallClockDeltaSeconds(10, 11, 2000, 0.5), 2);
  // Fast-forward seek (+10s in 400ms) -> capped at <= 1s wall time instead of 10s
  assert.equal(computeCappedWallClockDeltaSeconds(10, 20, 400, 1), 1);
  // Large jump (>15s) -> 0
  assert.equal(computeCappedWallClockDeltaSeconds(10, 40, 400, 1), 0);
});

test('shouldAutoCompleteVideo and computeRemainingCompletionMinutes settle short and 98%-completed videos', () => {
  assert.equal(shouldAutoCompleteVideo(597, 600), true);
  assert.equal(shouldAutoCompleteVideo(590, 600), false);
  assert.equal(shouldAutoCompleteVideo(98, 100), true);
  assert.equal(shouldAutoCompleteVideo(96, 100), false);
  // 45s short video reaching 98% before 60s tick still gets 1 minute
  assert.equal(computeRemainingCompletionMinutes(45, 0, 1, 0), 1);
  // 20-min (1200s) video at 2x speed (10m effective), 9m already logged via ticks -> 1m remaining
  assert.equal(computeRemainingCompletionMinutes(1200, 0, 2, 9), 1);
  // Already resumed from 600s of 1200s at 1x speed (10m remaining), 10m logged -> 0 remaining
  assert.equal(computeRemainingCompletionMinutes(1200, 600, 1, 10), 0);
});

test('resolveBufferingPlaybackStatus avoids falsely resuming paused playback on seek buffer', () => {
  assert.equal(resolveBufferingPlaybackStatus(true), 'playing');
  assert.equal(resolveBufferingPlaybackStatus(false), 'paused');
});

test('consumePendingWatchMinutes flushes >=30s partial study time and avoids double-counting', () => {
  assert.deepEqual(consumePendingWatchMinutes(29, false), {
    loggedMinutes: 0,
    nextPendingSeconds: 29,
  });
  assert.deepEqual(consumePendingWatchMinutes(32, false), {
    loggedMinutes: 1,
    nextPendingSeconds: 0,
  });
  assert.deepEqual(consumePendingWatchMinutes(55, true), {
    loggedMinutes: 0,
    nextPendingSeconds: 0,
  });
});

test('applyStudyMinutesLog increments dailyLog minutes cleanly for target date', () => {
  const state = createSeedState('2026-12-02');
  const next = applyStudyMinutesLog(state, 3, '2026-12-15');
  assert.equal(next.dailyLog['2026-12-15'].minutes, 3);
  assert.equal(next.dailyLog['2026-12-15'].completedVideos, 0);
  assert.equal(applyStudyMinutesLog(next, 0, '2026-12-15'), next);
});
