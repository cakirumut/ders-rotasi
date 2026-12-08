import { useSyncExternalStore } from 'react';
import { getTodayIso } from '../utils/scheduler';

let cachedTodayIso = getTodayIso();
const listeners = new Set<() => void>();
let midnightTimerId: ReturnType<typeof setTimeout> | null = null;
let windowListenersAttached = false;

/**
 * Computes milliseconds until the next local midnight (+250ms buffer so local date cleanly rolls over).
 */
export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    250
  );
  return Math.max(1000, nextMidnight.getTime() - now.getTime());
}

function refreshTodayIso(): void {
  const current = getTodayIso();
  if (current !== cachedTodayIso) {
    cachedTodayIso = current;
    for (const listener of listeners) {
      listener();
    }
  }
}

function scheduleNextMidnightTick(): void {
  if (typeof window === 'undefined') return;
  if (midnightTimerId !== null) {
    clearTimeout(midnightTimerId);
  }
  midnightTimerId = setTimeout(() => {
    refreshTodayIso();
    if (listeners.size > 0) {
      scheduleNextMidnightTick();
    } else {
      midnightTimerId = null;
    }
  }, msUntilNextLocalMidnight());
}

function handleVisibilityOrFocus(): void {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  refreshTodayIso();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== 'undefined' && listeners.size === 1) {
    refreshTodayIso();
    scheduleNextMidnightTick();
    if (!windowListenersAttached) {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
      window.addEventListener('focus', handleVisibilityOrFocus);
      windowListenersAttached = true;
    }
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (midnightTimerId !== null) {
        clearTimeout(midnightTimerId);
        midnightTimerId = null;
      }
      if (windowListenersAttached && typeof window !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
        window.removeEventListener('focus', handleVisibilityOrFocus);
        windowListenersAttached = false;
      }
    }
  };
}

function getSnapshot(): string {
  return cachedTodayIso;
}

/**
 * Reactive YYYY-MM-DD local date string that updates automatically at local midnight
 * or when returning to the tab after a date change, sharing a single timer across all views.
 */
export function useTodayIso(): string {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
