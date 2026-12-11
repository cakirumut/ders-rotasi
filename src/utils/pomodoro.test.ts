import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_POMODORO_SETTINGS,
  STALE_EXPIRATION_THRESHOLD_MS,
  clampSettings,
  computeEarlyFinishFreeMinutes,
  computePomodoroClockSnapshot,
  countRemainingPomodoros,
  createDefaultPomodoroState,
  formatClock,
  isLongBreakDue,
  planFocusBlocks,
  resolveExpiredTimerState,
  sanitizePomodoroState,
  shouldSyncPauseWithVideo,
} from './pomodoro';

test('planFocusBlocks distributes video durations evenly without tiny trailing blocks (focus=25)', () => {
  assert.deepEqual(planFocusBlocks(52 * 60, 25), [26, 26]);
  assert.deepEqual(planFocusBlocks(70 * 60, 25), [24, 23, 23]);
  assert.deepEqual(planFocusBlocks(100 * 60, 25), [25, 25, 25, 25]);
  assert.deepEqual(planFocusBlocks(30 * 60, 25), [30]);
  assert.deepEqual(planFocusBlocks(10 * 60, 25), [10]);
  assert.deepEqual(planFocusBlocks(3 * 60, 25), [3]);
  assert.deepEqual(planFocusBlocks(0, 25), []);
});

test('planFocusBlocks handles negative, NaN, and partial-minute seconds cleanly', () => {
  assert.deepEqual(planFocusBlocks(-120, 25), []);
  assert.deepEqual(planFocusBlocks(Number.NaN, 25), []);
  // 51 min 1 sec rounds up via ceil to 52 min -> [26, 26]
  assert.deepEqual(planFocusBlocks(51 * 60 + 1, 25), [26, 26]);
  // 1 sec rounds up to 1 min -> [1]
  assert.deepEqual(planFocusBlocks(1, 25), [1]);
});

test('countRemainingPomodoros calculates ceil blocks cleanly', () => {
  assert.equal(countRemainingPomodoros(0, 25), 0);
  assert.equal(countRemainingPomodoros(-50, 25), 0);
  assert.equal(countRemainingPomodoros(1, 25), 1);
  assert.equal(countRemainingPomodoros(25 * 60, 25), 1);
  assert.equal(countRemainingPomodoros(25 * 60 + 1, 25), 2);
  assert.equal(countRemainingPomodoros(100 * 60, 25), 4);
});

test('clampSettings validates ranges and falls back cleanly on corrupted inputs', () => {
  assert.deepEqual(clampSettings(null), DEFAULT_POMODORO_SETTINGS);
  assert.deepEqual(clampSettings(undefined), DEFAULT_POMODORO_SETTINGS);
  assert.deepEqual(clampSettings('corrupted'), DEFAULT_POMODORO_SETTINGS);
  assert.deepEqual(clampSettings([]), DEFAULT_POMODORO_SETTINGS);

  assert.deepEqual(
    clampSettings({
      focusMinutes: 200,
      shortBreakMinutes: -5,
      longBreakMinutes: 2.6,
      longBreakEvery: 99,
      pauseWithVideo: false,
    }),
    {
      focusMinutes: 90,
      shortBreakMinutes: 1,
      longBreakMinutes: 5,
      longBreakEvery: 8,
      pauseWithVideo: false,
    }
  );

  assert.deepEqual(
    clampSettings({
      focusMinutes: 5,
      shortBreakMinutes: 45,
      longBreakMinutes: 120,
      longBreakEvery: 1,
    }),
    {
      focusMinutes: 10,
      shortBreakMinutes: 30,
      longBreakMinutes: 60,
      longBreakEvery: 2,
      pauseWithVideo: true,
    }
  );

  assert.deepEqual(
    clampSettings({
      focusMinutes: Number.NaN,
      shortBreakMinutes: '10',
      longBreakMinutes: 20,
      longBreakEvery: 3,
      pauseWithVideo: 'yes',
    }),
    {
      focusMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 20,
      longBreakEvery: 3,
      pauseWithVideo: true,
    }
  );
});

test('formatClock formats remaining milliseconds as mm:ss', () => {
  assert.equal(formatClock(24 * 60_000 + 13_000), '24:13');
  assert.equal(formatClock(25 * 60_000), '25:00');
  assert.equal(formatClock(90 * 60_000), '90:00');
  assert.equal(formatClock(4 * 60_000 + 10_000), '04:10');
  assert.equal(formatClock(500), '00:01');
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(-5000), '00:00');
  assert.equal(formatClock(Number.NaN), '00:00');
});

test('isLongBreakDue returns true after every N completed blocks', () => {
  assert.equal(isLongBreakDue(0, 4), false);
  assert.equal(isLongBreakDue(1, 4), false);
  assert.equal(isLongBreakDue(3, 4), false);
  assert.equal(isLongBreakDue(4, 4), true);
  assert.equal(isLongBreakDue(8, 4), true);
});

test('sanitizePomodoroState resets corrupted payloads and preserves valid persisted state', () => {
  assert.deepEqual(sanitizePomodoroState(null), createDefaultPomodoroState());
  assert.deepEqual(sanitizePomodoroState({ phase: 'invalid', running: true }), createDefaultPomodoroState());
  assert.deepEqual(
    sanitizePomodoroState({
      phase: 'focus',
      running: true,
      endsAt: null,
      remainingMs: null,
      mode: 'free',
    }),
    createDefaultPomodoroState()
  );
  assert.deepEqual(
    sanitizePomodoroState({
      phase: 'focus',
      running: true,
      endsAt: 1_700_000_000_000,
      remainingMs: null,
      mode: 'video',
      target: null,
    }),
    createDefaultPomodoroState()
  );

  const valid = {
    phase: 'focus' as const,
    running: true,
    endsAt: 1_700_000_000_000,
    remainingMs: null,
    pauseReason: null,
    blockMinutes: [26, 26],
    blockIndex: 1,
    completedBlocks: 3,
    mode: 'video' as const,
    target: { courseId: 'c1', videoId: 'v2' },
    settings: {
      focusMinutes: 30,
      shortBreakMinutes: 5,
      longBreakMinutes: 20,
      longBreakEvery: 4,
      pauseWithVideo: false,
    },
    loggedCurrentBlock: false,
  };
  assert.deepEqual(sanitizePomodoroState(valid), valid);

  const pausedByVideo = sanitizePomodoroState({
    ...valid,
    running: false,
    endsAt: null,
    remainingMs: 600_000,
    pauseReason: 'video',
  });
  assert.equal(pausedByVideo.pauseReason, 'video');

  // Legacy paused state without pauseReason defaults to 'manual'
  const legacyPaused = sanitizePomodoroState({
    ...valid,
    running: false,
    endsAt: null,
    remainingMs: 600_000,
    pauseReason: undefined,
  });
  assert.equal(legacyPaused.pauseReason, 'manual');
});

test('resolveExpiredTimerState handles <2m natural finish vs >=2m stale expiration and never logs video mode', () => {
  const endsAt = 1_700_000_000_000;
  const freeFocus = {
    ...createDefaultPomodoroState(),
    phase: 'focus' as const,
    running: true,
    endsAt,
    mode: 'free' as const,
    blockMinutes: [25],
    blockIndex: 0,
    completedBlocks: 1,
    loggedCurrentBlock: false,
  };

  // 30s overdue -> natural finish, logs 25m, increments completedBlocks
  const natural = resolveExpiredTimerState(freeFocus, endsAt + 30_000);
  assert.ok(natural);
  assert.equal(natural.endedReason, 'natural');
  assert.equal(natural.minutesToLog, 25);
  assert.equal(natural.nextState.completedBlocks, 2);
  assert.equal(natural.nextState.loggedCurrentBlock, true);
  assert.equal(natural.nextState.remainingMs, 0);

  // >= 2m overdue -> stale finish, 0 minutes logged
  const stale = resolveExpiredTimerState(freeFocus, endsAt + STALE_EXPIRATION_THRESHOLD_MS);
  assert.ok(stale);
  assert.equal(stale.endedReason, 'stale');
  assert.equal(stale.minutesToLog, 0);
  assert.equal(stale.nextState.completedBlocks, 1);
  assert.equal(stale.nextState.loggedCurrentBlock, true);

  // Video mode NEVER logs minutes even on natural finish
  const videoFocus = {
    ...freeFocus,
    mode: 'video' as const,
    target: { courseId: 'c1', videoId: 'v1' },
  };
  const videoNatural = resolveExpiredTimerState(videoFocus, endsAt + 5_000);
  assert.ok(videoNatural);
  assert.equal(videoNatural.endedReason, 'natural');
  assert.equal(videoNatural.minutesToLog, 0);
  assert.equal(videoNatural.nextState.completedBlocks, 2);
});

test('computeEarlyFinishFreeMinutes floors full minutes >= 1 in free mode only and returns 0 in video mode', () => {
  const now = 1_700_000_000_000;
  const freeRunning = {
    ...createDefaultPomodoroState(),
    phase: 'focus' as const,
    running: true,
    endsAt: now + 23 * 60_000 + 20_000, // 1m 40s elapsed out of 25m
    mode: 'free' as const,
    blockMinutes: [25],
    blockIndex: 0,
  };
  assert.equal(computeEarlyFinishFreeMinutes(freeRunning, now), 1);

  const underOneMin = {
    ...freeRunning,
    endsAt: now + 24 * 60_000 + 5_000, // 55s elapsed
  };
  assert.equal(computeEarlyFinishFreeMinutes(underOneMin, now), 0);

  const videoRunning = {
    ...freeRunning,
    mode: 'video' as const,
    target: { courseId: 'c1', videoId: 'v1' },
  };
  assert.equal(computeEarlyFinishFreeMinutes(videoRunning, now), 0);
});

test('shouldSyncPauseWithVideo only returns true in video focus phase for matching target when enabled', () => {
  const baseVideoFocus = {
    ...createDefaultPomodoroState(),
    phase: 'focus' as const,
    running: true,
    endsAt: 1_700_000_000_000,
    mode: 'video' as const,
    target: { courseId: 'c1', videoId: 'v1' },
  };

  assert.equal(shouldSyncPauseWithVideo(baseVideoFocus, 'c1', 'v1'), true);
  assert.equal(shouldSyncPauseWithVideo(baseVideoFocus, 'c1', 'v2'), false);
  assert.equal(shouldSyncPauseWithVideo(baseVideoFocus, 'c2', 'v1'), false);
  assert.equal(shouldSyncPauseWithVideo(baseVideoFocus, null, 'v1'), false);

  // Disabled in settings
  assert.equal(
    shouldSyncPauseWithVideo(
      { ...baseVideoFocus, settings: { ...baseVideoFocus.settings, pauseWithVideo: false } },
      'c1',
      'v1'
    ),
    false
  );

  // Break phase or free mode or idle or naturally ended
  assert.equal(shouldSyncPauseWithVideo({ ...baseVideoFocus, phase: 'break' }, 'c1', 'v1'), false);
  assert.equal(shouldSyncPauseWithVideo({ ...baseVideoFocus, phase: 'idle' }, 'c1', 'v1'), false);
  assert.equal(shouldSyncPauseWithVideo({ ...baseVideoFocus, mode: 'free' }, 'c1', 'v1'), false);
  assert.equal(
    shouldSyncPauseWithVideo(
      { ...baseVideoFocus, running: false, remainingMs: 0 },
      'c1',
      'v1'
    ),
    false
  );
  // Paused with remaining time still allows auto-resume check
  assert.equal(
    shouldSyncPauseWithVideo(
      { ...baseVideoFocus, running: false, remainingMs: 42_000 },
      'c1',
      'v1'
    ),
    true
  );
});

test('computePomodoroClockSnapshot derives displayMs and clamped progressRatio cleanly', () => {
  const totalPhaseMs = 25 * 60_000;
  const idle = computePomodoroClockSnapshot({
    phase: 'idle',
    running: false,
    endsAt: null,
    remainingMs: null,
    focusMinutes: 25,
    totalPhaseMs,
    nowMs: 1_700_000_000_000,
  });
  assert.deepEqual(idle, { displayMs: totalPhaseMs, progressRatio: 0 });

  const runningHalf = computePomodoroClockSnapshot({
    phase: 'focus',
    running: true,
    endsAt: 1_700_000_000_000 + totalPhaseMs / 2,
    remainingMs: null,
    focusMinutes: 25,
    totalPhaseMs,
    nowMs: 1_700_000_000_000,
  });
  assert.equal(runningHalf.displayMs, totalPhaseMs / 2);
  assert.equal(runningHalf.progressRatio, 0.5);

  const paused = computePomodoroClockSnapshot({
    phase: 'focus',
    running: false,
    endsAt: null,
    remainingMs: 5 * 60_000,
    focusMinutes: 25,
    totalPhaseMs,
    nowMs: 1_700_000_000_000,
  });
  assert.equal(paused.displayMs, 5 * 60_000);
  assert.equal(paused.progressRatio, 0.8);

  const expired = computePomodoroClockSnapshot({
    phase: 'focus',
    running: true,
    endsAt: 1_700_000_000_000 - 5_000,
    remainingMs: null,
    focusMinutes: 25,
    totalPhaseMs,
    nowMs: 1_700_000_000_000,
  });
  assert.deepEqual(expired, { displayMs: 0, progressRatio: 1 });
});
