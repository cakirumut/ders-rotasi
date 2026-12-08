import type { StudyAppState } from '../types/study';
import type { RemoteCloudMeta } from './firestoreSync';
import {
  FIRESTORE_DEBOUNCE_MS,
  FIRESTORE_MAX_WAIT_MS,
  computeDirtyChanges,
  computeSyncFingerprint,
  mergeStudyAppStates,
  type DirtyCloudChanges,
  type ParsedCloudSnapshot,
  type SyncFingerprint,
} from './firestoreSyncHelpers';

export type SyncCoordinatorStatus = 'syncing' | 'synced' | 'pending' | 'offline' | 'error';

interface CloudWriteResult {
  wroteCount: number;
  syncedAtIso: string;
  hasProfileDoc: boolean;
  knownCourseIds: Set<string>;
}

export interface SyncTimerApi {
  setTimeout: (fn: () => void, delayMs: number) => ReturnType<typeof globalThis.setTimeout>;
  clearTimeout: (id: ReturnType<typeof globalThis.setTimeout>) => void;
}

export interface RemoteStateAppliedInfo {
  mode: 'remote' | 'merged';
  updatedAtIso: string | null;
}

interface FirestoreSyncCoordinatorDeps {
  getState: () => StudyAppState;
  canSync: () => { uid: string | null; ready: boolean };
  isOnline: () => boolean;
  writeToCloud: (
    uid: string,
    snapshot: StudyAppState,
    diff: DirtyCloudChanges,
    remoteMeta: RemoteCloudMeta
  ) => Promise<CloudWriteResult>;
  readFromCloud?: (uid: string) => Promise<ParsedCloudSnapshot>;
  onRemoteStateApplied?: (state: StudyAppState, info: RemoteStateAppliedInfo) => void;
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

function areFingerprintsEqual(a: SyncFingerprint | null, b: SyncFingerprint | null): boolean {
  if (!a || !b) return false;
  if (a.profileHash !== b.profileHash) return false;
  const keysA = Object.keys(a.courseHashes);
  const keysB = Object.keys(b.courseHashes);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => a.courseHashes[k] === b.courseHashes[k]);
}

export class FirestoreSyncCoordinator {
  private readonly deps: FirestoreSyncCoordinatorDeps;
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;
  private readonly timers: SyncTimerApi;

  private lastSyncedState: StudyAppState | null = null;
  private lastSyncedFingerprint: SyncFingerprint | null = null;
  private lastServerUpdatedAtIso: string | null = null;
  private remoteMeta: RemoteCloudMeta = {
    hasProfileDoc: false,
    knownCourseIds: new Set<string>(),
  };
  private sessionGen = 0;

  private debounceTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  private inFlightPromise: Promise<boolean> | null = null;

  private needsRemoteCheckBeforeWrite = false;
  private queuedFlush = false;
  private queuedManual = false;
  private queuedRemoteCheck = false;
  private queuedFlushAfterCheck = false;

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

  markNeedsRemoteCheck(): void {
    this.needsRemoteCheckBeforeWrite = true;
  }

  reset(): void {
    this.sessionGen += 1;
    this.clearTimers();
    this.lastSyncedState = null;
    this.lastSyncedFingerprint = null;
    this.lastServerUpdatedAtIso = null;
    this.remoteMeta = {
      hasProfileDoc: false,
      knownCourseIds: new Set<string>(),
    };
    this.needsRemoteCheckBeforeWrite = false;
    this.queuedFlush = false;
    this.queuedManual = false;
    this.queuedRemoteCheck = false;
    this.queuedFlushAfterCheck = false;
  }

  setBaseline(
    state: StudyAppState,
    remoteMeta: RemoteCloudMeta,
    serverUpdatedAtIso?: string | null
  ): void {
    this.sessionGen += 1;
    this.clearTimers();
    this.lastSyncedState = state;
    this.lastSyncedFingerprint = computeSyncFingerprint(state);
    this.lastServerUpdatedAtIso = serverUpdatedAtIso ?? null;
    this.remoteMeta = {
      hasProfileDoc: remoteMeta.hasProfileDoc,
      knownCourseIds: new Set(remoteMeta.knownCourseIds),
    };
    this.needsRemoteCheckBeforeWrite = false;
    this.queuedFlush = false;
    this.queuedManual = false;
    this.queuedRemoteCheck = false;
    this.queuedFlushAfterCheck = false;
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

  syncWithCloudCheck(options?: { flushAfter?: boolean }): Promise<boolean> {
    const { uid, ready } = this.deps.canSync();
    if (!uid || !ready) return Promise.resolve(false);

    const flushAfter = Boolean(options?.flushAfter);
    if (!this.deps.isOnline()) {
      this.needsRemoteCheckBeforeWrite = true;
      return Promise.resolve(false);
    }

    if (this.inFlightPromise) {
      this.queuedRemoteCheck = true;
      this.queuedFlushAfterCheck = this.queuedFlushAfterCheck || flushAfter;
      return this.inFlightPromise;
    }

    const promise = this.runCoordinatorLoop({
      shouldFlush: flushAfter,
      manual: false,
      forceRemoteCheck: true,
    }).finally(() => {
      if (this.inFlightPromise === promise) {
        this.inFlightPromise = null;
      }
    });
    this.inFlightPromise = promise;
    return promise;
  }

  flushNow(manualTrigger = false): Promise<boolean> {
    const { uid, ready } = this.deps.canSync();
    if (!uid || !ready) return Promise.resolve(false);

    // Single-flight lock: never run two Firestore batch operations concurrently
    if (this.inFlightPromise) {
      this.queuedFlush = true;
      this.queuedManual = this.queuedManual || manualTrigger;
      return this.inFlightPromise;
    }

    const promise = this.runCoordinatorLoop({
      shouldFlush: true,
      manual: manualTrigger,
      forceRemoteCheck: false,
    }).finally(() => {
      if (this.inFlightPromise === promise) {
        this.inFlightPromise = null;
      }
    });
    this.inFlightPromise = promise;
    return promise;
  }

  private async runCoordinatorLoop(initial: {
    shouldFlush: boolean;
    manual: boolean;
    forceRemoteCheck: boolean;
  }): Promise<boolean> {
    let shouldFlush = initial.shouldFlush;
    let manual = initial.manual;
    let forceRemoteCheck = initial.forceRemoteCheck;
    let wroteAny = false;

    while (true) {
      const { uid, ready } = this.deps.canSync();
      if (!uid || !ready) {
        this.queuedFlush = false;
        this.queuedManual = false;
        this.queuedRemoteCheck = false;
        this.queuedFlushAfterCheck = false;
        return wroteAny;
      }

      // 1. Always check/reconcile newer cloud snapshot BEFORE any write when requested or returning from background/offline
      if ((forceRemoteCheck || this.needsRemoteCheckBeforeWrite) && this.deps.readFromCloud && this.deps.isOnline()) {
        forceRemoteCheck = false;
        this.clearTimers();
        this.deps.onStatusChange('syncing');
        this.deps.onError?.(null);
        const genAtReadStart = this.sessionGen;

        try {
          const remoteSnap = await this.deps.readFromCloud(uid);
          if (this.sessionGen !== genAtReadStart) {
            this.queuedFlush = false;
            this.queuedManual = false;
            this.queuedRemoteCheck = false;
            this.queuedFlushAfterCheck = false;
            return false;
          }

          this.needsRemoteCheckBeforeWrite = false;

          if (remoteSnap.status === 'corrupted') {
            this.queuedFlush = false;
            this.queuedManual = false;
            this.queuedRemoteCheck = false;
            this.queuedFlushAfterCheck = false;
            this.deps.onStatusChange('error');
            this.deps.onError?.(new Error(remoteSnap.reason));
            return false;
          }

          if (remoteSnap.status === 'empty') {
            this.remoteMeta = {
              hasProfileDoc: false,
              knownCourseIds: new Set<string>(),
            };
          } else if (remoteSnap.status === 'ok') {
            const remoteFp = computeSyncFingerprint(remoteSnap.state);
            const remoteIsOlderThanKnown = Boolean(
              this.lastServerUpdatedAtIso &&
                remoteSnap.updatedAtIso &&
                remoteSnap.updatedAtIso < this.lastServerUpdatedAtIso
            );

            this.remoteMeta = {
              hasProfileDoc: remoteSnap.hasProfileDoc,
              knownCourseIds: new Set(remoteSnap.knownCourseIds),
            };
            if (!remoteIsOlderThanKnown && remoteSnap.updatedAtIso) {
              this.lastServerUpdatedAtIso = remoteSnap.updatedAtIso;
            }

            const remoteDiffersFromBaseline =
              !this.lastSyncedFingerprint ||
              !areFingerprintsEqual(remoteFp, this.lastSyncedFingerprint);

            if (!remoteIsOlderThanKnown && remoteDiffersFromBaseline) {
              const latestLocal = this.deps.getState();
              const localDiff = computeDirtyChanges(this.lastSyncedFingerprint, latestLocal);
              const hasLocalDirty =
                this.lastSyncedFingerprint !== null && hasAnyDirtyChanges(localDiff);

              if (!hasLocalDirty) {
                this.lastSyncedState = remoteSnap.state;
                this.lastSyncedFingerprint = remoteFp;
                this.deps.onRemoteStateApplied?.(remoteSnap.state, {
                  mode: 'remote',
                  updatedAtIso: remoteSnap.updatedAtIso,
                });
                if (remoteSnap.updatedAtIso) {
                  this.deps.onSynced?.(remoteSnap.updatedAtIso);
                }
              } else {
                const mergedState = mergeStudyAppStates(
                  this.lastSyncedState,
                  latestLocal,
                  remoteSnap.state
                );
                // Baseline becomes current Firestore content so subsequent flush writes only the merged delta
                this.lastSyncedState = remoteSnap.state;
                this.lastSyncedFingerprint = remoteFp;
                this.deps.onRemoteStateApplied?.(mergedState, {
                  mode: 'merged',
                  updatedAtIso: remoteSnap.updatedAtIso,
                });
              }
            }
          }
        } catch (err) {
          this.queuedFlush = false;
          this.queuedManual = false;
          this.queuedRemoteCheck = false;
          this.queuedFlushAfterCheck = false;
          if (this.sessionGen !== genAtReadStart) {
            return false;
          }
          this.deps.onStatusChange('error');
          this.deps.onError?.(err);
          return false;
        }
      }

      if (!shouldFlush) {
        const latestState = this.deps.getState();
        const remainingDiff = computeDirtyChanges(this.lastSyncedFingerprint, latestState);
        if (hasAnyDirtyChanges(remainingDiff)) {
          if (!this.hasPendingTimers()) {
            this.armTimersForDirtyState();
          }
          this.deps.onStatusChange(this.deps.isOnline() ? 'pending' : 'offline');
        } else {
          this.clearTimers();
          this.deps.onStatusChange(this.deps.isOnline() ? 'synced' : 'offline');
        }

        if (this.queuedRemoteCheck || this.queuedFlush) {
          forceRemoteCheck = this.queuedRemoteCheck;
          shouldFlush = this.queuedFlush || this.queuedFlushAfterCheck;
          manual = manual || this.queuedManual;
          this.queuedRemoteCheck = false;
          this.queuedFlush = false;
          this.queuedFlushAfterCheck = false;
          this.queuedManual = false;
          continue;
        }
        return wroteAny;
      }

      // 2. Capture exact state snapshot BEFORE await so edits made during await are preserved for the next round
      const snapshotToSync = this.deps.getState();
      const diff = computeDirtyChanges(this.lastSyncedFingerprint, snapshotToSync);

      if (!hasAnyDirtyChanges(diff)) {
        this.clearTimers();
        this.deps.onStatusChange(this.deps.isOnline() ? 'synced' : 'offline');
        if (manual) {
          this.deps.onFeedback?.(wroteAny ? 'Kaydedildi.' : 'Veriler güncel.');
        }
        if (this.queuedRemoteCheck || this.queuedFlush) {
          forceRemoteCheck = this.queuedRemoteCheck;
          shouldFlush = this.queuedFlush || this.queuedFlushAfterCheck;
          manual = this.queuedManual;
          this.queuedRemoteCheck = false;
          this.queuedFlush = false;
          this.queuedFlushAfterCheck = false;
          this.queuedManual = false;
          continue;
        }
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
          this.queuedRemoteCheck = false;
          this.queuedFlushAfterCheck = false;
          return false;
        }

        this.remoteMeta = {
          hasProfileDoc: result.hasProfileDoc,
          knownCourseIds: new Set(result.knownCourseIds),
        };
        // Compute fingerprint strictly from the snapshot that was actually written!
        this.lastSyncedState = snapshotToSync;
        this.lastSyncedFingerprint = computeSyncFingerprint(snapshotToSync);
        wroteAny = true;
        this.deps.onSynced?.(result.syncedAtIso);

        // If another check/flush was requested while writeToCloud was in flight, run next round immediately
        if (this.queuedRemoteCheck || this.queuedFlush) {
          forceRemoteCheck = this.queuedRemoteCheck;
          shouldFlush = this.queuedFlush || this.queuedFlushAfterCheck;
          manual = manual || this.queuedManual;
          this.queuedRemoteCheck = false;
          this.queuedFlush = false;
          this.queuedFlushAfterCheck = false;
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
            this.deps.onFeedback?.('Kaydedildi.');
          }
          return true;
        }

        this.deps.onStatusChange(this.deps.isOnline() ? 'synced' : 'offline');
        if (manual) {
          this.deps.onFeedback?.('Kaydedildi.');
        }
        return true;
      } catch (err) {
        this.queuedFlush = false;
        this.queuedManual = false;
        this.queuedRemoteCheck = false;
        this.queuedFlushAfterCheck = false;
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
