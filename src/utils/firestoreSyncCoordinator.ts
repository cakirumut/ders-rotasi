import type { StudyAppState } from '../types/study';
import type { RemoteCloudMeta } from './firestoreSync';
import {
  FIRESTORE_DEBOUNCE_MS,
  FIRESTORE_MAX_WAIT_MS,
  computeDirtyChanges,
  computeSyncFingerprint,
  type DirtyCloudChanges,
  type SyncFingerprint,
} from './firestoreSyncHelpers';

export type SyncCoordinatorStatus = 'syncing' | 'synced' | 'pending' | 'offline' | 'error';

export interface CloudWriteResult {
  wroteCount: number;
  syncedAtIso: string;
  hasProfileDoc: boolean;
  knownCourseIds: Set<string>;
}

export interface SyncTimerApi {
  setTimeout: (fn: () => void, delayMs: number) => ReturnType<typeof globalThis.setTimeout>;
  clearTimeout: (id: ReturnType<typeof globalThis.setTimeout>) => void;
}

export interface FirestoreSyncCoordinatorDeps {
  getState: () => StudyAppState;
  canSync: () => { uid: string | null; ready: boolean };
  isOnline: () => boolean;
  writeToCloud: (
    uid: string,
    snapshot: StudyAppState,
    diff: DirtyCloudChanges,
    remoteMeta: RemoteCloudMeta
  ) => Promise<CloudWriteResult>;
  onStatusChange: (status: SyncCoordinatorStatus) => void;
  onSynced?: (syncedAtIso: string) => void;
  onError?: (err: unknown) => void;
  onFeedback?: (msg: string) => void;
  debounceMs?: number;
  maxWaitMs?: number;
  timers?: SyncTimerApi;
}

function hasAnyDirtyChanges(diff: DirtyCloudChanges): boolean {
  return diff.profileDirty || diff.dirtyCourseIds.length > 0 || diff.deletedCourseIds.length > 0;
}

export class FirestoreSyncCoordinator {
  private readonly deps: FirestoreSyncCoordinatorDeps;
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;
  private readonly timers: SyncTimerApi;

  private lastSyncedFingerprint: SyncFingerprint | null = null;
  private remoteMeta: RemoteCloudMeta = {
    hasProfileDoc: false,
    knownCourseIds: new Set<string>(),
  };
  private sessionGen = 0;

  private debounceTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  private inFlightPromise: Promise<boolean> | null = null;
  private queuedFlush = false;
  private queuedManual = false;

  constructor(deps: FirestoreSyncCoordinatorDeps) {
    this.deps = deps;
    this.debounceMs = deps.debounceMs ?? FIRESTORE_DEBOUNCE_MS;
    this.maxWaitMs = deps.maxWaitMs ?? FIRESTORE_MAX_WAIT_MS;
    this.timers = deps.timers ?? {
      setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
      clearTimeout: (id) => globalThis.clearTimeout(id),
    };
  }

  getLastSyncedFingerprint(): SyncFingerprint | null {
    return this.lastSyncedFingerprint;
  }

  getRemoteMeta(): RemoteCloudMeta {
    return this.remoteMeta;
  }

  isFlushing(): boolean {
    return this.inFlightPromise !== null;
  }

  hasPendingTimers(): boolean {
    return this.debounceTimer !== null || this.maxWaitTimer !== null;
  }

  clearTimers(): void {
    if (this.debounceTimer !== null) {
      this.timers.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.maxWaitTimer !== null) {
      this.timers.clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
  }

  private clearDebounceTimerOnly(): void {
    if (this.debounceTimer !== null) {
      this.timers.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  reset(): void {
    this.sessionGen += 1;
    this.clearTimers();
    this.lastSyncedFingerprint = null;
    this.remoteMeta = {
      hasProfileDoc: false,
      knownCourseIds: new Set<string>(),
    };
    this.queuedFlush = false;
    this.queuedManual = false;
  }

  setBaseline(state: StudyAppState, remoteMeta: RemoteCloudMeta): void {
    this.sessionGen += 1;
    this.clearTimers();
    this.lastSyncedFingerprint = computeSyncFingerprint(state);
    this.remoteMeta = {
      hasProfileDoc: remoteMeta.hasProfileDoc,
      knownCourseIds: new Set(remoteMeta.knownCourseIds),
    };
    this.queuedFlush = false;
    this.queuedManual = false;
  }

  private armTimersForDirtyState(): void {
    // Reset short quiet-period debounce on each edit
    this.clearDebounceTimerOnly();
    this.debounceTimer = this.timers.setTimeout(() => {
      this.debounceTimer = null;
      if (this.maxWaitTimer !== null) {
        this.timers.clearTimeout(this.maxWaitTimer);
        this.maxWaitTimer = null;
      }
      void this.flushNow(false);
    }, this.debounceMs);

    // Guarantee at least one flush within maxWaitMs even under continuous edits (e.g. video playback)
    if (this.maxWaitTimer === null) {
      this.maxWaitTimer = this.timers.setTimeout(() => {
        this.maxWaitTimer = null;
        this.clearDebounceTimerOnly();
        void this.flushNow(false);
      }, this.maxWaitMs);
    }
  }

  onStateChanged(state: StudyAppState): void {
    const { uid, ready } = this.deps.canSync();
    if (!uid || !ready) return;

    const diff = computeDirtyChanges(this.lastSyncedFingerprint, state);
    if (!hasAnyDirtyChanges(diff)) {
      this.clearTimers();
      return;
    }

    if (!this.inFlightPromise) {
      this.deps.onStatusChange(this.deps.isOnline() ? 'pending' : 'offline');
    }

    this.armTimersForDirtyState();
  }

  flushIfScheduled(): Promise<boolean> {
    if (!this.hasPendingTimers()) {
      return Promise.resolve(false);
    }
    this.clearTimers();
    return this.flushNow(false);
  }

  flushNow(manualTrigger = false): Promise<boolean> {
    const { uid, ready } = this.deps.canSync();
    if (!uid || !ready) return Promise.resolve(false);

    // Single-flight lock: never run two Firestore batch writes concurrently
    if (this.inFlightPromise) {
      this.queuedFlush = true;
      this.queuedManual = this.queuedManual || manualTrigger;
      return this.inFlightPromise;
    }

    const promise = this.runFlushLoop(manualTrigger).finally(() => {
      if (this.inFlightPromise === promise) {
        this.inFlightPromise = null;
      }
    });
    this.inFlightPromise = promise;
    return promise;
  }

  private async runFlushLoop(initialManual: boolean): Promise<boolean> {
    let manual = initialManual;
    let wroteAny = false;

    while (true) {
      const { uid, ready } = this.deps.canSync();
      if (!uid || !ready) {
        this.queuedFlush = false;
        this.queuedManual = false;
        return wroteAny;
      }

      // Capture exact state snapshot BEFORE await so edits made during await are preserved for the next round
      const snapshotToSync = this.deps.getState();
      const diff = computeDirtyChanges(this.lastSyncedFingerprint, snapshotToSync);

      if (!hasAnyDirtyChanges(diff)) {
        this.clearTimers();
        this.deps.onStatusChange(this.deps.isOnline() ? 'synced' : 'offline');
        if (manual) {
          this.deps.onFeedback?.(
            wroteAny
              ? 'Değişiklikler Firebase veritabanına kaydedildi.'
              : 'Verileriniz Firebase veritabanı ile güncel.'
          );
        }
        this.queuedFlush = false;
        this.queuedManual = false;
        return wroteAny;
      }

      this.clearTimers();
      this.deps.onStatusChange('syncing');
      this.deps.onError?.(null);
      const genAtStart = this.sessionGen;

      try {
        const result = await this.deps.writeToCloud(uid, snapshotToSync, diff, this.remoteMeta);
        if (this.sessionGen !== genAtStart) {
          this.queuedFlush = false;
          this.queuedManual = false;
          return false;
        }

        this.remoteMeta = {
          hasProfileDoc: result.hasProfileDoc,
          knownCourseIds: new Set(result.knownCourseIds),
        };
        // Compute fingerprint strictly from the snapshot that was actually written!
        this.lastSyncedFingerprint = computeSyncFingerprint(snapshotToSync);
        wroteAny = true;
        this.deps.onSynced?.(result.syncedAtIso);

        // If another flush was requested while writeToCloud was in flight, run next sequential round immediately
        if (this.queuedFlush) {
          this.queuedFlush = false;
          manual = manual || this.queuedManual;
          this.queuedManual = false;
          continue;
        }

        // Check if edits happened while writeToCloud was awaiting
        const latestState = this.deps.getState();
        const remainingDiff = computeDirtyChanges(this.lastSyncedFingerprint, latestState);
        if (hasAnyDirtyChanges(remainingDiff)) {
          if (!this.hasPendingTimers()) {
            this.armTimersForDirtyState();
          }
          this.deps.onStatusChange(this.deps.isOnline() ? 'pending' : 'offline');
          if (manual) {
            this.deps.onFeedback?.('Değişiklikler Firebase veritabanına kaydedildi.');
          }
          return true;
        }

        this.deps.onStatusChange(this.deps.isOnline() ? 'synced' : 'offline');
        if (manual) {
          this.deps.onFeedback?.('Değişiklikler Firebase veritabanına kaydedildi.');
        }
        return true;
      } catch (err) {
        this.queuedFlush = false;
        this.queuedManual = false;
        if (this.sessionGen !== genAtStart) {
          return false;
        }
        this.deps.onStatusChange('error');
        this.deps.onError?.(err);
        return false;
      }
    }
  }
}
