export interface PomodoroSettings {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  longBreakEvery: number;
  pauseWithVideo: boolean;
}

export type PomodoroPhase = 'idle' | 'focus' | 'break';
export type PomodoroMode = 'video' | 'free';
export type PomodoroPauseReason = 'manual' | 'video' | null;

export interface PomodoroTarget {
  courseId: string;
  videoId: string;
}

export interface PomodoroPersistedState {
  phase: PomodoroPhase;
  running: boolean;
  endsAt: number | null;
  remainingMs: number | null;
  pauseReason: PomodoroPauseReason;
  blockMinutes: number[];
  blockIndex: number;
  completedBlocks: number;
  mode: PomodoroMode;
  target: PomodoroTarget | null;
  settings: PomodoroSettings;
  loggedCurrentBlock: boolean;
}

export const POMODORO_STORAGE_KEY = 'dersrotasi.pomodoro.v1';
export const STALE_EXPIRATION_THRESHOLD_MS = 2 * 60 * 1000;
export const VIDEO_PAUSE_SYNC_DELAY_MS = 5000;

export const POMODORO_SETTING_LIMITS = {
  focusMinutes: { min: 10, max: 90, defaultValue: 25 },
  shortBreakMinutes: { min: 1, max: 30, defaultValue: 5 },
  longBreakMinutes: { min: 5, max: 60, defaultValue: 15 },
  longBreakEvery: { min: 2, max: 8, defaultValue: 4 },
} as const;

export const DEFAULT_POMODORO_SETTINGS: PomodoroSettings = {
  focusMinutes: POMODORO_SETTING_LIMITS.focusMinutes.defaultValue,
  shortBreakMinutes: POMODORO_SETTING_LIMITS.shortBreakMinutes.defaultValue,
  longBreakMinutes: POMODORO_SETTING_LIMITS.longBreakMinutes.defaultValue,
  longBreakEvery: POMODORO_SETTING_LIMITS.longBreakEvery.defaultValue,
  pauseWithVideo: true,
};

function clampIntField(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.round(value);
  return Math.max(min, Math.min(max, rounded));
}

export function clampSettings(raw: unknown): PomodoroSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_POMODORO_SETTINGS };
  }
  const record = raw as Record<string, unknown>;
  return {
    focusMinutes: clampIntField(
      record.focusMinutes,
      POMODORO_SETTING_LIMITS.focusMinutes.min,
      POMODORO_SETTING_LIMITS.focusMinutes.max,
      DEFAULT_POMODORO_SETTINGS.focusMinutes
    ),
    shortBreakMinutes: clampIntField(
      record.shortBreakMinutes,
      POMODORO_SETTING_LIMITS.shortBreakMinutes.min,
      POMODORO_SETTING_LIMITS.shortBreakMinutes.max,
      DEFAULT_POMODORO_SETTINGS.shortBreakMinutes
    ),
    longBreakMinutes: clampIntField(
      record.longBreakMinutes,
      POMODORO_SETTING_LIMITS.longBreakMinutes.min,
      POMODORO_SETTING_LIMITS.longBreakMinutes.max,
      DEFAULT_POMODORO_SETTINGS.longBreakMinutes
    ),
    longBreakEvery: clampIntField(
      record.longBreakEvery,
      POMODORO_SETTING_LIMITS.longBreakEvery.min,
      POMODORO_SETTING_LIMITS.longBreakEvery.max,
      DEFAULT_POMODORO_SETTINGS.longBreakEvery
    ),
    pauseWithVideo:
      typeof record.pauseWithVideo === 'boolean'
        ? record.pauseWithVideo
        : DEFAULT_POMODORO_SETTINGS.pauseWithVideo,
  };
}

export function planFocusBlocks(totalSeconds: number, targetFocusMinutes: number): number[] {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return [];
  }
  const total = Math.ceil(totalSeconds / 60);
  if (total <= 0) {
    return [];
  }

  const focus =
    typeof targetFocusMinutes === 'number' && Number.isFinite(targetFocusMinutes) && targetFocusMinutes > 0
      ? targetFocusMinutes
      : DEFAULT_POMODORO_SETTINGS.focusMinutes;

  let n = Math.max(1, Math.round(total / focus));
  const maxBlock = Math.max(5, Math.round(focus * 1.4));

  while (Math.ceil(total / n) > maxBlock && n < total) {
    n++;
  }
  while (n > 1 && Math.floor(total / n) < 5) {
    n--;
  }

  const base = Math.floor(total / n);
  const extra = total % n;
  const blocks: number[] = [];
  for (let i = 0; i < n; i++) {
    blocks.push(i < extra ? base + 1 : base);
  }
  return blocks;
}

export function countRemainingPomodoros(totalSeconds: number, focusMinutes: number): number {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return 0;
  }
  const focus =
    typeof focusMinutes === 'number' && Number.isFinite(focusMinutes) && focusMinutes > 0
      ? focusMinutes
      : DEFAULT_POMODORO_SETTINGS.focusMinutes;
  return Math.ceil(totalSeconds / (focus * 60));
}

export function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return '00:00';
  }
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function isLongBreakDue(completedBlocks: number, longBreakEvery: number): boolean {
  if (!Number.isFinite(completedBlocks) || completedBlocks <= 0) return false;
  const every = clampIntField(
    longBreakEvery,
    POMODORO_SETTING_LIMITS.longBreakEvery.min,
    POMODORO_SETTING_LIMITS.longBreakEvery.max,
    DEFAULT_POMODORO_SETTINGS.longBreakEvery
  );
  return completedBlocks % every === 0;
}

export function createDefaultPomodoroState(
  settings: PomodoroSettings = DEFAULT_POMODORO_SETTINGS
): PomodoroPersistedState {
  const safeSettings = clampSettings(settings);
  return {
    phase: 'idle',
    running: false,
    endsAt: null,
    remainingMs: null,
    pauseReason: null,
    blockMinutes: [safeSettings.focusMinutes],
    blockIndex: 0,
    completedBlocks: 0,
    mode: 'free',
    target: null,
    settings: safeSettings,
    loggedCurrentBlock: false,
  };
}

export function sanitizePomodoroState(raw: unknown): PomodoroPersistedState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultPomodoroState();
  }
  const record = raw as Record<string, unknown>;
  const settings = clampSettings(record.settings);

  const phase: PomodoroPhase | null =
    record.phase === 'idle' || record.phase === 'focus' || record.phase === 'break'
      ? record.phase
      : null;
  const mode: PomodoroMode | null =
    record.mode === 'video' || record.mode === 'free' ? record.mode : null;

  if (!phase || !mode || typeof record.running !== 'boolean') {
    return createDefaultPomodoroState(settings);
  }

  let target: PomodoroTarget | null = null;
  if (record.target !== null && record.target !== undefined) {
    if (typeof record.target !== 'object' || Array.isArray(record.target)) {
      return createDefaultPomodoroState(settings);
    }
    const t = record.target as Record<string, unknown>;
    if (
      typeof t.courseId !== 'string' ||
      t.courseId.trim().length === 0 ||
      typeof t.videoId !== 'string' ||
      t.videoId.trim().length === 0
    ) {
      return createDefaultPomodoroState(settings);
    }
    target = { courseId: t.courseId, videoId: t.videoId };
  }

  if (mode === 'video' && phase !== 'idle' && !target) {
    return createDefaultPomodoroState(settings);
  }

  const rawBlocks = Array.isArray(record.blockMinutes) ? record.blockMinutes : [];
  const validBlocks = rawBlocks
    .filter((b): b is number => typeof b === 'number' && Number.isFinite(b) && b >= 1 && b <= 180)
    .slice(0, 200)
    .map((b) => Math.round(b));
  const blockMinutes = validBlocks.length > 0 ? validBlocks : [settings.focusMinutes];

  const rawBlockIndex =
    typeof record.blockIndex === 'number' && Number.isFinite(record.blockIndex)
      ? Math.floor(record.blockIndex)
      : 0;
  const blockIndex = Math.max(0, Math.min(blockMinutes.length - 1, rawBlockIndex));

  const completedBlocks =
    typeof record.completedBlocks === 'number' &&
    Number.isFinite(record.completedBlocks) &&
    record.completedBlocks >= 0
      ? Math.floor(record.completedBlocks)
      : 0;

  const loggedCurrentBlock = Boolean(record.loggedCurrentBlock);

  if (phase === 'idle') {
    return {
      phase: 'idle',
      running: false,
      endsAt: null,
      remainingMs: null,
      pauseReason: null,
      blockMinutes: mode === 'free' ? [settings.focusMinutes] : blockMinutes,
      blockIndex: 0,
      completedBlocks,
      mode,
      target: mode === 'video' ? target : null,
      settings,
      loggedCurrentBlock: false,
    };
  }

  const running = record.running;
  if (running) {
    if (typeof record.endsAt !== 'number' || !Number.isFinite(record.endsAt) || record.endsAt <= 0) {
      return createDefaultPomodoroState(settings);
    }
    return {
      phase,
      running: true,
      endsAt: record.endsAt,
      remainingMs: null,
      pauseReason: null,
      blockMinutes,
      blockIndex,
      completedBlocks,
      mode,
      target: mode === 'video' ? target : null,
      settings,
      loggedCurrentBlock,
    };
  }

  if (
    typeof record.remainingMs !== 'number' ||
    !Number.isFinite(record.remainingMs) ||
    record.remainingMs < 0
  ) {
    return createDefaultPomodoroState(settings);
  }

  const roundedRemaining = Math.round(record.remainingMs);
  const pauseReason: PomodoroPauseReason =
    roundedRemaining === 0
      ? null
      : record.pauseReason === 'video'
        ? 'video'
        : 'manual';

  return {
    phase,
    running: false,
    endsAt: null,
    remainingMs: roundedRemaining,
    pauseReason,
    blockMinutes,
    blockIndex,
    completedBlocks,
    mode,
    target: mode === 'video' ? target : null,
    settings,
    loggedCurrentBlock,
  };
}

export type PomodoroEndedReason = 'natural' | 'stale' | null;

interface ExpiredPhaseResolution {
  nextState: PomodoroPersistedState;
  endedReason: Exclude<PomodoroEndedReason, null>;
  minutesToLog: number;
}

export function resolveExpiredTimerState(
  state: PomodoroPersistedState,
  nowMs: number
): ExpiredPhaseResolution | null {
  if (
    !state.running ||
    state.endsAt === null ||
    (state.phase !== 'focus' && state.phase !== 'break') ||
    nowMs < state.endsAt
  ) {
    return null;
  }

  const overdueMs = nowMs - state.endsAt;
  const isStale = overdueMs >= STALE_EXPIRATION_THRESHOLD_MS;

  if (isStale) {
    return {
      nextState: {
        ...state,
        running: false,
        endsAt: null,
        remainingMs: 0,
        pauseReason: null,
        loggedCurrentBlock: true,
      },
      endedReason: 'stale',
      minutesToLog: 0,
    };
  }

  const isFocus = state.phase === 'focus';
  const blockMins = state.blockMinutes[state.blockIndex] ?? state.settings.focusMinutes;
  const minutesToLog =
    isFocus && state.mode === 'free' && !state.loggedCurrentBlock ? blockMins : 0;

  return {
    nextState: {
      ...state,
      running: false,
      endsAt: null,
      remainingMs: 0,
      pauseReason: null,
      completedBlocks: isFocus ? state.completedBlocks + 1 : state.completedBlocks,
      loggedCurrentBlock: true,
    },
    endedReason: 'natural',
    minutesToLog,
  };
}

export function computeEarlyFinishFreeMinutes(
  state: PomodoroPersistedState,
  nowMs: number
): number {
  if (state.phase !== 'focus' || state.mode !== 'free' || state.loggedCurrentBlock) {
    return 0;
  }
  const blockMins = state.blockMinutes[state.blockIndex] ?? state.settings.focusMinutes;
  const totalBlockMs = blockMins * 60_000;
  const remainingMs =
    state.running && state.endsAt !== null
      ? Math.max(0, state.endsAt - nowMs)
      : Math.max(0, state.remainingMs ?? 0);
  const elapsedMs = Math.max(0, totalBlockMs - remainingMs);
  const fullMinutes = Math.floor(elapsedMs / 60_000);
  return fullMinutes >= 1 ? fullMinutes : 0;
}

export function getPhaseTotalMs(state: PomodoroPersistedState): number {
  if (state.phase === 'break') {
    const breakMins = isLongBreakDue(state.completedBlocks, state.settings.longBreakEvery)
      ? state.settings.longBreakMinutes
      : state.settings.shortBreakMinutes;
    return breakMins * 60_000;
  }
  const focusMins =
    state.phase === 'focus'
      ? (state.blockMinutes[state.blockIndex] ?? state.settings.focusMinutes)
      : state.settings.focusMinutes;
  return focusMins * 60_000;
}

export function shouldSyncPauseWithVideo(
  state: Pick<
    PomodoroPersistedState,
    'phase' | 'mode' | 'target' | 'settings' | 'running' | 'remainingMs'
  >,
  courseId: string | null | undefined,
  videoId: string | null | undefined
): boolean {
  if (!state.settings.pauseWithVideo) return false;
  if (state.mode !== 'video' || state.phase !== 'focus' || !state.target) return false;
  if (!courseId || !videoId) return false;
  if (state.target.courseId !== courseId || state.target.videoId !== videoId) return false;
  // Do not sync if the phase has already naturally ended (remainingMs === 0 while stopped)
  if (!state.running && state.remainingMs === 0) return false;
  return true;
}

export function computePomodoroClockSnapshot(input: {
  phase: PomodoroPhase;
  running: boolean;
  endsAt: number | null;
  remainingMs: number | null;
  focusMinutes: number;
  totalPhaseMs: number;
  nowMs: number;
}): { displayMs: number; progressRatio: number } {
  let displayMs: number;
  if (input.phase === 'idle') {
    displayMs = Math.max(0, input.focusMinutes * 60_000);
  } else if (input.running && input.endsAt !== null) {
    displayMs = Math.max(0, input.endsAt - input.nowMs);
  } else {
    displayMs = Math.max(0, input.remainingMs ?? 0);
  }

  const progressRatio =
    input.phase === 'idle' || input.totalPhaseMs <= 0
      ? 0
      : Math.max(0, Math.min(1, 1 - displayMs / input.totalPhaseMs));

  return { displayMs, progressRatio };
}
