import { useCallback, useEffect, useRef, useState } from 'react';
import {
  POMODORO_STORAGE_KEY,
  clampSettings,
  computeEarlyFinishFreeMinutes,
  computePomodoroClockSnapshot,
  createDefaultPomodoroState,
  formatClock,
  getPhaseTotalMs,
  isLongBreakDue,
  planFocusBlocks,
  resolveExpiredTimerState,
  sanitizePomodoroState,
  shouldSyncPauseWithVideo,
  type PomodoroEndedReason,
  type PomodoroMode,
  type PomodoroPauseReason,
  type PomodoroPersistedState,
  type PomodoroPhase,
  type PomodoroSettings,
  type PomodoroTarget,
} from '../utils/pomodoro';

interface UsePomodoroTimerOptions {
  onLogStudyMinutes: (minutes: number) => void;
}

export interface UsePomodoroTimerResult {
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
  totalPhaseMs: number;
  phaseEnded: boolean;
  endedReason: PomodoroEndedReason;
  breakKind: 'short' | 'long';
  startFree: () => void;
  startVideo: (target: PomodoroTarget, totalEffectiveSeconds: number) => void;
  pause: () => void;
  pauseByVideo: (courseId: string, videoId: string) => void;
  resume: () => void;
  resumeByVideo: (courseId: string, videoId: string) => void;
  startNextPhase: () => void;
  skip: () => void;
  reset: () => void;
  updateSettings: (partial: Partial<PomodoroSettings>) => void;
}

export interface PomodoroClockInput {
  phase: PomodoroPhase;
  running: boolean;
  endsAt: number | null;
  remainingMs: number | null;
  focusMinutes: number;
  totalPhaseMs: number;
}

export function usePomodoroClock({
  phase,
  running,
  endsAt,
  remainingMs,
  focusMinutes,
  totalPhaseMs,
}: PomodoroClockInput): { displayMs: number; progressRatio: number } {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!running || endsAt === null) {
      return;
    }
    const targetEndsAt = endsAt;
    const syncNow = () => {
      const now = Date.now();
      setNowMs((prevNow) => {
        const prevSec = Math.ceil(Math.max(0, targetEndsAt - prevNow) / 1000);
        const nextSec = Math.ceil(Math.max(0, targetEndsAt - now) / 1000);
        return prevSec === nextSec ? prevNow : now;
      });
    };
    setNowMs(Date.now());
    const intervalId = window.setInterval(syncNow, 500);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [running, endsAt]);

  const effectiveNowMs = running && endsAt !== null ? Math.max(nowMs, Date.now()) : nowMs;
  return computePomodoroClockSnapshot({
    phase,
    running,
    endsAt,
    remainingMs,
    focusMinutes,
    totalPhaseMs,
    nowMs: effectiveNowMs,
  });
}

function readPersistedState(): PomodoroPersistedState {
  if (typeof window === 'undefined') {
    return createDefaultPomodoroState();
  }
  try {
    const raw = window.localStorage.getItem(POMODORO_STORAGE_KEY);
    if (!raw) return createDefaultPomodoroState();
    const parsed: unknown = JSON.parse(raw);
    return sanitizePomodoroState(parsed);
  } catch {
    return createDefaultPomodoroState();
  }
}

function writePersistedState(state: PomodoroPersistedState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(POMODORO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function playCompletionBeep(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;

    const ctx = new AudioContextCtor();
    const now = ctx.currentTime;

    const notes = [
      { freq: 587.33, start: 0, duration: 0.16 },
      { freq: 880, start: 0.18, duration: 0.24 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.14, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 700);
  } catch {
    // Ignore Web Audio failures on restricted browsers
  }
}

export function usePomodoroTimer({
  onLogStudyMinutes,
}: UsePomodoroTimerOptions): UsePomodoroTimerResult {
  const initialRef = useRef<PomodoroPersistedState | null>(null);
  if (initialRef.current === null) {
    initialRef.current = readPersistedState();
  }

  const [state, setState] = useState<PomodoroPersistedState>(() => initialRef.current!);
  const [endedReason, setEndedReason] = useState<PomodoroEndedReason>(() => {
    const initial = initialRef.current!;
    if (!initial.running && (initial.phase === 'focus' || initial.phase === 'break') && initial.remainingMs === 0) {
      return 'natural';
    }
    return null;
  });

  const stateRef = useRef<PomodoroPersistedState>(state);
  stateRef.current = state;

  const logMinutesRef = useRef(onLogStudyMinutes);
  logMinutesRef.current = onLogStudyMinutes;

  const originalTitleRef = useRef<string>(
    typeof document !== 'undefined' ? document.title : 'DersRotası'
  );
  const titleOverriddenRef = useRef<boolean>(false);
  const lastRenderedTitleRef = useRef<string>('');

  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const commitState = useCallback((nextState: PomodoroPersistedState) => {
    stateRef.current = nextState;
    setState(nextState);
    writePersistedState(nextState);
  }, []);

  const releaseWakeLock = useCallback(() => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    if (sentinel) {
      void sentinel.release().catch(() => {});
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (wakeLockRef.current && !wakeLockRef.current.released) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!stateRef.current.running) {
        void sentinel.release().catch(() => {});
        return;
      }
      wakeLockRef.current = sentinel;
      sentinel.addEventListener(
        'release',
        () => {
          if (wakeLockRef.current === sentinel) {
            wakeLockRef.current = null;
          }
        },
        { once: true }
      );
    } catch {
      // Ignore unsupported or denied wake lock requests
    }
  }, []);

  const restoreDocumentTitle = useCallback(() => {
    if (typeof document !== 'undefined' && titleOverriddenRef.current) {
      document.title = originalTitleRef.current;
      titleOverriddenRef.current = false;
      lastRenderedTitleRef.current = '';
    }
  }, []);

  const syncRunningDocumentTitle = useCallback(
    (phase: PomodoroPhase, endsAt: number, now: number) => {
      if (typeof document === 'undefined') return;
      if (phase !== 'focus' && phase !== 'break') return;
      if (!titleOverriddenRef.current) {
        originalTitleRef.current = document.title;
        titleOverriddenRef.current = true;
      }
      const remaining = Math.max(0, endsAt - now);
      const label = phase === 'focus' ? 'Odak' : 'Mola';
      const nextTitle = `${formatClock(remaining)} · ${label}`;
      if (lastRenderedTitleRef.current !== nextTitle) {
        document.title = nextTitle;
        lastRenderedTitleRef.current = nextTitle;
      }
    },
    []
  );

  const reconcileClock = useCallback(
    (timestampMs: number, allowBeep: boolean): boolean => {
      const current = stateRef.current;
      const resolution = resolveExpiredTimerState(current, timestampMs);
      if (!resolution) return false;

      commitState(resolution.nextState);
      setEndedReason(resolution.endedReason);
      releaseWakeLock();
      restoreDocumentTitle();

      if (resolution.minutesToLog > 0) {
        logMinutesRef.current(resolution.minutesToLog);
      }
      if (allowBeep && resolution.endedReason === 'natural') {
        playCompletionBeep();
      }
      return true;
    },
    [commitState, releaseWakeLock, restoreDocumentTitle]
  );

  // Check expiration immediately on mount (handles page reload while expired)
  useEffect(() => {
    reconcileClock(Date.now(), false);
  }, [reconcileClock]);

  // 500ms interval strictly while running: checks expiration & updates document.title without re-rendering App
  useEffect(() => {
    if (!state.running || state.endsAt === null || (state.phase !== 'focus' && state.phase !== 'break')) {
      restoreDocumentTitle();
      return;
    }
    const targetEndsAt = state.endsAt;
    const activePhase = state.phase;
    const tick = () => {
      const now = Date.now();
      const expired = reconcileClock(now, true);
      if (!expired) {
        syncRunningDocumentTitle(activePhase, targetEndsAt, now);
      }
    };
    tick();
    const intervalId = window.setInterval(tick, 500);
    return () => window.clearInterval(intervalId);
  }, [state.running, state.endsAt, state.phase, reconcileClock, restoreDocumentTitle, syncRunningDocumentTitle]);

  // Wake Lock lifecycle + visibilitychange recovery
  useEffect(() => {
    if (state.running && (state.phase === 'focus' || state.phase === 'break')) {
      void acquireWakeLock();
    } else {
      releaseWakeLock();
    }
  }, [state.running, state.phase, acquireWakeLock, releaseWakeLock]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      const expired = reconcileClock(now, true);
      const current = stateRef.current;
      if (!expired && current.running && current.endsAt !== null) {
        syncRunningDocumentTitle(current.phase, current.endsAt, now);
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [reconcileClock, acquireWakeLock, syncRunningDocumentTitle]);

  // Release Wake Lock & restore document.title on unmount
  useEffect(() => {
    return () => {
      releaseWakeLock();
      restoreDocumentTitle();
    };
  }, [releaseWakeLock, restoreDocumentTitle]);

  const startFree = useCallback(() => {
    const current = stateRef.current;
    const focusMins = current.settings.focusMinutes;
    const now = Date.now();
    setEndedReason(null);
    commitState({
      ...current,
      phase: 'focus',
      running: true,
      endsAt: now + focusMins * 60_000,
      remainingMs: null,
      pauseReason: null,
      blockMinutes: [focusMins],
      blockIndex: 0,
      mode: 'free',
      target: null,
      loggedCurrentBlock: false,
    });
  }, [commitState]);

  const startVideo = useCallback(
    (target: PomodoroTarget, totalEffectiveSeconds: number) => {
      const current = stateRef.current;
      const planned = planFocusBlocks(totalEffectiveSeconds, current.settings.focusMinutes);
      const blockMinutes = planned.length > 0 ? planned : [current.settings.focusMinutes];
      const firstBlockMins = blockMinutes[0];
      const now = Date.now();
      setEndedReason(null);
      commitState({
        ...current,
        phase: 'focus',
        running: true,
        endsAt: now + firstBlockMins * 60_000,
        remainingMs: null,
        pauseReason: null,
        blockMinutes,
        blockIndex: 0,
        mode: 'video',
        target,
        loggedCurrentBlock: false,
      });
    },
    [commitState]
  );

  const pauseWithReason = useCallback(
    (reason: Exclude<PomodoroPauseReason, null>) => {
      const current = stateRef.current;
      if (!current.running || current.endsAt === null || current.phase === 'idle') return;
      const now = Date.now();
      const remaining = Math.max(0, current.endsAt - now);
      if (remaining === 0) {
        reconcileClock(now, true);
        return;
      }
      commitState({
        ...current,
        running: false,
        endsAt: null,
        remainingMs: remaining,
        pauseReason: reason,
      });
    },
    [commitState, reconcileClock]
  );

  const pause = useCallback(() => {
    pauseWithReason('manual');
  }, [pauseWithReason]);

  const pauseByVideo = useCallback(
    (courseId: string, videoId: string) => {
      const current = stateRef.current;
      if (!current.running) return;
      if (!shouldSyncPauseWithVideo(current, courseId, videoId)) return;
      pauseWithReason('video');
    },
    [pauseWithReason]
  );

  const resume = useCallback(() => {
    const current = stateRef.current;
    if (current.running || current.phase === 'idle') return;
    const remaining = current.remainingMs ?? 0;
    if (remaining <= 0) return;
    const now = Date.now();
    setEndedReason(null);
    commitState({
      ...current,
      running: true,
      endsAt: now + remaining,
      remainingMs: null,
      pauseReason: null,
    });
  }, [commitState]);

  const resumeByVideo = useCallback(
    (courseId: string, videoId: string) => {
      const current = stateRef.current;
      if (current.running || current.phase === 'idle') return;
      if (current.pauseReason !== 'video') return;
      if (!shouldSyncPauseWithVideo(current, courseId, videoId)) return;
      const remaining = current.remainingMs ?? 0;
      if (remaining <= 0) return;
      const now = Date.now();
      setEndedReason(null);
      commitState({
        ...current,
        running: true,
        endsAt: now + remaining,
        remainingMs: null,
        pauseReason: null,
      });
    },
    [commitState]
  );

  const advanceToNextPhase = useCallback(
    (current: PomodoroPersistedState, now: number) => {
      setEndedReason(null);
      if (current.phase === 'focus') {
        const useLong = isLongBreakDue(current.completedBlocks, current.settings.longBreakEvery);
        const breakMins = useLong
          ? current.settings.longBreakMinutes
          : current.settings.shortBreakMinutes;
        commitState({
          ...current,
          phase: 'break',
          running: true,
          endsAt: now + breakMins * 60_000,
          remainingMs: null,
          pauseReason: null,
          loggedCurrentBlock: false,
        });
        return;
      }

      if (current.phase === 'break') {
        if (current.mode === 'video') {
          const nextBlockIndex = current.blockIndex + 1;
          if (nextBlockIndex >= current.blockMinutes.length) {
            commitState({
              ...current,
              phase: 'idle',
              running: false,
              endsAt: null,
              remainingMs: null,
              pauseReason: null,
              blockIndex: 0,
              loggedCurrentBlock: false,
            });
            return;
          }
          const nextMins = current.blockMinutes[nextBlockIndex];
          commitState({
            ...current,
            phase: 'focus',
            running: true,
            endsAt: now + nextMins * 60_000,
            remainingMs: null,
            pauseReason: null,
            blockIndex: nextBlockIndex,
            loggedCurrentBlock: false,
          });
          return;
        }

        const focusMins = current.settings.focusMinutes;
        commitState({
          ...current,
          phase: 'focus',
          running: true,
          endsAt: now + focusMins * 60_000,
          remainingMs: null,
          pauseReason: null,
          blockMinutes: [focusMins],
          blockIndex: 0,
          loggedCurrentBlock: false,
        });
      }
    },
    [commitState]
  );

  const startNextPhase = useCallback(() => {
    const current = stateRef.current;
    if (current.phase === 'idle') return;
    advanceToNextPhase(current, Date.now());
  }, [advanceToNextPhase]);

  const skip = useCallback(() => {
    const current = stateRef.current;
    if (current.phase === 'idle') return;
    const now = Date.now();

    // If phase has already ended naturally/stale, "skip" behaves like advancing to next phase
    if (!current.running && current.remainingMs === 0) {
      advanceToNextPhase(current, now);
      return;
    }

    // In free mode focus only, log full elapsed minutes >= 1 when ending early
    const earlyMinutes = computeEarlyFinishFreeMinutes(current, now);
    if (earlyMinutes > 0) {
      logMinutesRef.current(earlyMinutes);
    }

    advanceToNextPhase(
      {
        ...current,
        loggedCurrentBlock: true,
      },
      now
    );
  }, [advanceToNextPhase]);

  const reset = useCallback(() => {
    const current = stateRef.current;
    setEndedReason(null);
    commitState({
      ...createDefaultPomodoroState(current.settings),
      mode: current.mode,
    });
  }, [commitState]);

  const updateSettings = useCallback(
    (partial: Partial<PomodoroSettings>) => {
      const current = stateRef.current;
      const nextSettings = clampSettings({ ...current.settings, ...partial });
      const nextPauseReason =
        !nextSettings.pauseWithVideo && !current.running && current.pauseReason === 'video'
          ? 'manual'
          : current.pauseReason;
      commitState({
        ...current,
        pauseReason: nextPauseReason,
        settings: nextSettings,
        blockMinutes:
          current.phase === 'idle' && current.mode === 'free'
            ? [nextSettings.focusMinutes]
            : current.blockMinutes,
      });
    },
    [commitState]
  );

  const totalPhaseMs = getPhaseTotalMs(state);

  const phaseEnded =
    !state.running &&
    (state.phase === 'focus' || state.phase === 'break') &&
    state.remainingMs === 0;

  const breakKind = isLongBreakDue(state.completedBlocks, state.settings.longBreakEvery)
    ? 'long'
    : 'short';

  return {
    phase: state.phase,
    running: state.running,
    endsAt: state.endsAt,
    remainingMs: state.remainingMs,
    pauseReason: state.pauseReason,
    blockMinutes: state.blockMinutes,
    blockIndex: state.blockIndex,
    completedBlocks: state.completedBlocks,
    mode: state.mode,
    target: state.target,
    settings: state.settings,
    loggedCurrentBlock: state.loggedCurrentBlock,
    totalPhaseMs,
    phaseEnded,
    endedReason,
    breakKind,
    startFree,
    startVideo,
    pause,
    pauseByVideo,
    resume,
    resumeByVideo,
    startNextPhase,
    skip,
    reset,
    updateSettings,
  };
}
