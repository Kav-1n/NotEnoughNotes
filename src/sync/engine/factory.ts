import { sha256Hex } from '@/lib/sha256';
import { CURRENT_SCHEMA, parseDocId } from '@/model';
import type { CommittedEvent } from '@/storage';
import {
  COMPACTION_INTERVAL_MS,
  DEVICE_FILE_INTERVAL_MS,
  EDITOR_ACTIVE_WINDOW_MS,
  FAILING_AFTER_MS,
  FOLLOWER_FALLBACK_POLL_INTERVALS,
  HIDDEN_PUSH_TIMEOUT_MS,
  POLL_ACTIVE_MS,
  POLL_IDLE_MS,
  PUSH_DEBOUNCE_MS,
  PUSH_IMMEDIATE_BYTES,
  PUSH_MAX_DELAY_MS,
  RECONCILE_INTERVAL_MS,
  STATUS_REFRESH_MS,
  STORAGE_FULL_RETRY_MS,
  SYNC_LOCK_NAME,
} from '../config';
import { backoffDelayMs } from '../drive/backoff';
import { createDriveClient } from '../drive/client';
import {
  AuthError,
  ConflictError,
  DriveError,
  isAbort,
  NotFoundError,
  RetryableError,
  StorageFullError,
} from '../drive/errors';
import { Q } from '../drive/query';
import { buildAppProperties, parseAppProperties } from '../format/appProperties';
import { CONTAINER_VERSION } from '../format/container';
import { encodeDeviceFile } from '../format/deviceFile';
import { deviceFileName, exportName } from '../format/names';
import { bindAccount, checkBinding } from './binding';
import { downloadBlob, downloadBlobs, ensureNotebookBlobs, scanAssets, uploadBlobs } from './blobs';
import { compact } from './compactor';
import {
  checkAlive,
  createCtxState,
  type Ctx,
  type EngineHooks,
  ensureIdPool,
  takeId,
} from './context';
import {
  byCreated,
  discoverRoot,
  loadFolders,
  resetSyncState,
  restoreFolder,
  updateFolders,
  useNewFolder,
} from './folders';
import { blobWaitsFor } from './peers';
import { pullChanges } from './pull';
import { runPurges } from './purge';
import { listDirtyDocs, pendingLocalBytes, pushDocs, settleMarksAtStart } from './push';
import { reconcile } from './reconcile';
import {
  BLOB_GC_WAKE_KEY,
  type FolderIds,
  type FoldersRecord,
  metaGet,
  metaPut,
  readFolders,
  readNumber,
} from './records';
import {
  computeState,
  decodeStatusMessage,
  decodeSyncNowMessage,
  EMPTY_COUNTS,
  encodeStatusMessage,
  IDLE_ACTIVITY,
  type LocalCounts,
  makeProblem,
  readLocalCounts,
  type StatusMessage,
  statusKey,
  type SyncNowAction,
  syncNowMessage,
} from './status';
import {
  BlobUnavailableError,
  type BlobPriority,
  type SyncActivity,
  type SyncDiagnosticDetail,
  type SyncEngine,
  type SyncEngineDeps,
  type SyncHandle,
  type SyncProblem,
  type SyncProblemCode,
  type SyncResolveAction,
  type SyncStatus,
} from './types';
import { memorySessions, uploadConfirmed } from './upload';

/**
 * The engine factory (B11 Deliverable 4; ADR-0004 §12 and §14 as amended 2026-12-07). One instance
 * per tab. It owns leadership through the `nen-sync` Web Lock (only a visible tab holds it; a hidden
 * leader releases it after `HIDDEN_PUSH_TIMEOUT_MS`), the triggers (visible, online, local commit,
 * token renewed, *Sync now*), the serialized sync cycle with failure handling and backoff, the status
 * store and the `nen-sync-status` channel, `pushOnHide`, the problem actions, on-demand blobs and PDF
 * exports. Every Drive and IndexedDB write happens inside `exclusive()`, one task at a time.
 */

export const JSON_MIME = 'application/json';
export const PDF_MIME = 'application/pdf';
export const BLOB_RANK: Readonly<Record<BlobPriority, number>> = {
  visible: 0,
  soon: 1,
  background: 2,
};
/** `idle()` gives up after this many rounds (a test bug, not an engine state). */
export const IDLE_SPIN_LIMIT = 10_000;
/** Microtask turns `idle()` waits for follow-up work after the tracked promises settle. */
export const IDLE_SETTLE_TURNS = 10;
/** In-place export writes per export: one retry after a checksum mismatch (B11-fix ruling 14). */
const EXPORT_UPDATE_ATTEMPTS = 2;

type HideResult = 'pushed' | 'nothing' | 'timedOut' | 'notLeader';

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  const out: { resolve?: (value: T) => void; reject?: (error: unknown) => void } = {};
  const promise = new Promise<T>((resolve, reject) => {
    out.resolve = resolve;
    out.reject = reject;
  });
  return {
    promise,
    resolve: (value) => {
      out.resolve?.(value);
    },
    reject: (error) => {
      out.reject?.(error);
    },
  };
}

const noop = (): void => undefined;

/** A request that never reached Drive or never came back (§12 offline). */
function isOfflineError(error: unknown): boolean {
  return (
    error instanceof RetryableError &&
    error.status === null &&
    (error.reason === 'network' || error.reason === 'timeout')
  );
}

const OFF_STATUS: SyncStatus = {
  state: 'off',
  account: null,
  lastSyncAt: null,
  leader: false,
  pendingChanges: 0,
  pendingFiles: 0,
  activity: IDLE_ACTIVITY,
  problem: null,
  problems: [],
};

interface BlobJob {
  readonly sha: string;
  rank: number;
  readonly seq: number;
  started: boolean;
  readonly done: Deferred<Blob>;
}

export interface EngineInternals {
  readonly handle: SyncHandle;
  readonly ctx: Ctx;
  /** Resolves once no task, evaluation, hidden push, blob job or tracked promise is pending. */
  idle(): Promise<void>;
  isLeader(): boolean;
}

export interface EngineOptions {
  readonly hooks?: EngineHooks;
}

/** The engine plus its internals (tests and the simulator). B11w uses `createSyncEngine`. */
export function createSyncEngineInternal(
  deps: SyncEngineDeps,
  options: EngineOptions = {},
): EngineInternals {
  const hooks = options.hooks ?? {};
  const aborted = new AbortController();
  aborted.abort();
  /** Aborted by `dispose`: ends every wait for `Scheduler.quiet` (ruling 17). */
  const lifetime = new AbortController();

  // --- Gate and leadership ---
  let wanted = false;
  let disposed = false;
  let bindingState: 'unknown' | 'ok' | 'mismatch' = 'unknown';
  let boundSub: string | null = null;
  let leader = false;
  let lockRequest: AbortController | null = null;
  let releaseLock: (() => void) | null = null;
  /**
   * B11-fix ruling 16: the doc store's boot recovery of the unload stash (`DocStore.recovered()`).
   * The gate stays shut until it settles `true`; after `false` nothing that reads or writes Drive
   * state runs this session (the status shows `sync.failing`; a reload runs the recovery again).
   */
  let recovery: 'pending' | 'ok' | 'failed' = 'pending';
  /** Settles with the recovery's outcome (`false` too once the engine is disposed). */
  const recoverySettled = deferred<boolean>();

  // --- Timers ---
  let wakeTimer: unknown = null;
  let hideTimer: unknown = null;
  let countsTimer: unknown = null;
  let followerTimer: unknown = null;
  const pushTimers = new Map<string, { readonly timer: unknown; readonly firstAt: number }>();
  /** Docs with a local commit since the last 256 KB check (leader only, B11-fix ruling 9). */
  const bytesCheckDocs = new Set<string>();

  // --- Cycle ---
  let cycleState: 'none' | 'queued' | 'running' = 'none';
  let rerun = false;
  let waiters: Deferred<undefined>[] = [];
  let bootstrapped = false;
  /** The start pass of ruling 9 ran in this leadership (`settleMarksAtStart`). */
  let marksSettled = false;
  let repairPending = false;
  let nextDelay: number | null = null;
  let hidePushPending = false;
  /**
   * A trigger that came during Pencil contact, waiting for `Scheduler.quiet` (ruling 17). `idle()`
   * counts it only once the contact has ended (the cooldown), so it settles while one is held.
   */
  let quietTrigger: Promise<void> | null = null;
  /** A local `lib`/`nb:` change (where purge markers live) awaits upload; sweep once it is up. */
  let purgeAfterPush = false;
  /**
   * B11-fix ruling 3: the first cycle after start, and after `offline`, a blocked state or an auth
   * error, pulls (and sweeps purges) before it pushes, so work done while this tab could not pull
   * meets every purge while it is still unuploaded. `pushOnHide` pushes nothing until that pull
   * has completed.
   */
  let pullFirst = true;

  // --- Failures ---
  let failures = 0;
  let offlineAttempts = 0;
  let failingSince: number | null = null;
  let offline = false;
  let authFailed = false;
  let renewTried = false;
  let missingPermissionSince: number | null = null;
  let driveFullSince: number | null = null;
  let driveFullUntil: number | null = null;
  const problemSince = new Map<SyncProblemCode, number>();

  // --- Status ---
  let activity: SyncActivity = IDLE_ACTIVITY;
  let counts: LocalCounts = EMPTY_COUNTS;
  /**
   * Docs with a local commit that no counts read has seen yet, with the commit's sequence number.
   * The read waits up to `STATUS_REFRESH_MS`, and for a whole Pencil contact (ruling 9), so the
   * status counts these docs as pending until a read that started after the commit (E4): it never
   * shows 0 pending, or `synced`, while ink is only on this device.
   */
  const uncounted = new Map<string, number>();
  let commitSeq = 0;
  let leaderMessage: { readonly msg: StatusMessage; readonly receivedAt: number } | null = null;
  let lastCompactAt = Number.NEGATIVE_INFINITY;
  const listeners = new Set<() => void>();
  let snapshot: SyncStatus = OFF_STATUS;
  let snapshotKey = '';
  let postedKey: string | null = null;
  let notifyQueued = false;

  // --- Serialization ---
  let chain: Promise<void> = Promise.resolve();
  let evalChain: Promise<void> = Promise.resolve();
  let current: AbortController | null = null;
  let hidePush: Promise<HideResult> | null = null;

  // --- Blobs on demand ---
  let blobAbort = new AbortController();
  const blobJobs = new Map<string, BlobJob>();
  let blobSeq = 0;
  let blobRunning: Promise<void> | null = null;
  /** Shas visible pages asked for that no download serves yet (the eager order's "visible"). */
  let visibleWanted: ReadonlySet<string> = new Set();
  /** Peer device names read from their device files this session (ruling 10). */
  const deviceNames = new Map<string, string>();

  // --- Lifecycle ---
  const background = new Set<Promise<void>>();
  let disposing: Promise<void> | null = null;
  const unsubscribers: (() => void)[] = [];

  const ctx: Ctx = {
    deps,
    drive: createDriveClient({
      fetch: deps.fetch,
      getAccessToken: () => deps.auth.getAccessToken(),
      clock: deps.clock,
      timers: deps.timers,
      random: deps.random,
      // B11-fix ruling 17 (E4): no Drive request starts during Pencil contact, and the work after
      // one in flight waits for the contact to end (plus the scheduler's cooldown). The hide push
      // never waits: hiding ends every contact first (E2), and its bound is short.
      gate: (signal) =>
        hidePushPending
          ? Promise.resolve()
          : deps.scheduler.quiet(undefined, signal ?? lifetime.signal),
    }),
    hooks,
    get signal(): AbortSignal {
      return current?.signal ?? aborted.signal;
    },
    ...createCtxState(),
    setActivity(kind, done = 0, total = 0) {
      activity = { kind, done, total };
      publish(false);
    },
    diag(code, detail) {
      try {
        deps.onDiagnostic?.(code, detail);
      } catch {
        // A failing diagnostics sink never affects sync.
      }
    },
    step(name) {
      hooks.step?.(name);
    },
    alive() {
      checkAlive(ctx.signal);
    },
  };

  /** The same context with another abort signal (on-demand blob downloads run beside the cycle). */
  function withSignal(signal: AbortSignal): Ctx {
    return new Proxy(ctx, {
      get(target, prop, receiver) {
        if (prop === 'signal') {
          return signal;
        }
        if (prop === 'alive') {
          return (): void => {
            checkAlive(signal);
          };
        }
        const value: unknown = Reflect.get(target, prop, receiver);
        return value;
      },
    });
  }

  // --- Small helpers ---

  /** Codes only: never an error message (it may contain a title or an email). */
  function diagError(code: string, error: unknown, extra: SyncDiagnosticDetail = {}): void {
    const name =
      error instanceof DriveError ? error.code : error instanceof Error ? error.name : 'unknown';
    ctx.diag(code, { ...extra, error: name });
  }

  function track(promise: Promise<unknown>): void {
    const tracked = promise.then(noop, (error: unknown) => {
      diagError('sync.backgroundFailed', error);
    });
    background.add(tracked);
    void tracked.finally(() => {
      background.delete(tracked);
    });
  }

  function clearTimer(handle: unknown): null {
    if (handle !== null) {
      deps.timers.clearTimeout(handle);
    }
    return null;
  }

  function cancelWake(): void {
    wakeTimer = clearTimer(wakeTimer);
  }

  function clearPushTimers(): void {
    for (const { timer } of pushTimers.values()) {
      clearTimer(timer);
    }
    pushTimers.clear();
  }

  function flushWaiters(): void {
    const batch = waiters;
    waiters = [];
    for (const waiter of batch) {
      waiter.resolve(undefined);
    }
  }

  function pollInterval(): number {
    const last = deps.editorActivity();
    return last !== null && deps.clock.now() - last < EDITOR_ACTIVE_WINDOW_MS
      ? POLL_ACTIVE_MS
      : POLL_IDLE_MS;
  }

  function markDriveFull(): void {
    const now = deps.clock.now();
    driveFullSince ??= now;
    driveFullUntil = now + STORAGE_FULL_RETRY_MS;
    pullFirst = true;
  }

  function clearDriveFull(): void {
    driveFullSince = null;
    driveFullUntil = null;
  }

  function resetFailures(): void {
    failures = 0;
    offlineAttempts = 0;
    failingSince = null;
    offline = false;
    nextDelay = null;
  }

  /** Pushes, compaction and the device file stop on a newer format and for 30 min on a full Drive. */
  function canWrite(): boolean {
    return !ctx.updateRequired && (driveFullUntil === null || deps.clock.now() >= driveFullUntil);
  }

  /**
   * Serializes every task that touches Drive or the sync records. Each task gets a fresh controller
   * (`ctx.signal`) that hiding, `pushOnHide`, losing leadership and `dispose` abort.
   */
  function exclusive<T>(task: (ctrl: AbortController) => Promise<T>): Promise<T> {
    const run = chain.then(async () => {
      const ctrl = new AbortController();
      if (disposed) {
        ctrl.abort();
      }
      current = ctrl;
      try {
        return await task(ctrl);
      } finally {
        if (current === ctrl) {
          current = null;
        }
      }
    });
    chain = run.then(noop, noop);
    return run;
  }

  // --- Status store ---

  function signedIn(): boolean {
    const auth = deps.auth.state();
    return (
      wanted &&
      !disposed &&
      auth.account !== null &&
      (auth.status === 'verified' || auth.status === 'reconnect') &&
      bindingState !== 'mismatch'
    );
  }

  function problemCode(now: number): SyncProblemCode | null {
    if (recovery === 'failed') {
      // Ruling 16: the closest existing problem; nothing runs this session, never `synced`.
      return 'sync.failing';
    }
    if (ctx.folderProblem !== null) {
      return ctx.folderProblem;
    }
    if (missingPermissionSince !== null) {
      return 'sync.missingPermission';
    }
    if (driveFullSince !== null) {
      return 'sync.driveFull';
    }
    if (ctx.updateRequired) {
      return 'sync.updateRequired';
    }
    if (failingSince !== null && now - failingSince >= FAILING_AFTER_MS) {
      return 'sync.failing';
    }
    return null;
  }

  /** The highest-precedence global problem, with the time it was first seen. */
  function activeProblem(now: number): SyncProblem | null {
    const code = problemCode(now);
    for (const key of [...problemSince.keys()]) {
      if (key !== code) {
        problemSince.delete(key);
      }
    }
    if (code === null) {
      return null;
    }
    const known =
      code === 'sync.driveFull'
        ? driveFullSince
        : code === 'sync.missingPermission'
          ? missingPermissionSince
          : code === 'sync.failing'
            ? failingSince
            : null;
    const since = known ?? problemSince.get(code) ?? now;
    problemSince.set(code, since);
    return makeProblem(code, since);
  }

  function computeStatus(): SyncStatus {
    const now = deps.clock.now();
    const auth = deps.auth.state();
    const isSignedIn = signedIn();
    const account = isSignedIn && auth.account !== null ? { email: auth.account.email } : null;
    // Ruling 16: before the stash recovery succeeds this tab shows its own state, never a leader's.
    const fresh =
      recovery === 'ok' &&
      !leader &&
      leaderMessage !== null &&
      Math.abs(now - leaderMessage.receivedAt) <= FOLLOWER_FALLBACK_POLL_INTERVALS * POLL_IDLE_MS
        ? leaderMessage.msg
        : null;
    if (fresh !== null) {
      return isSignedIn
        ? {
            state: fresh.state,
            account,
            lastSyncAt: fresh.lastSyncAt,
            leader: false,
            pendingChanges: fresh.pendingChanges,
            pendingFiles: fresh.pendingFiles,
            activity: fresh.activity,
            problem: fresh.problem,
            problems: fresh.problems,
          }
        : {
            ...OFF_STATUS,
            lastSyncAt: fresh.lastSyncAt,
            pendingChanges: fresh.pendingChanges,
            pendingFiles: fresh.pendingFiles,
            problems: fresh.problems,
          };
    }
    const problem = isSignedIn ? activeProblem(now) : null;
    const pendingChanges = pendingChangeCount();
    const state = computeState({
      signedIn: isSignedIn,
      problem,
      reconnect: auth.status === 'reconnect' || authFailed,
      offline: offline || !deps.online.online(),
      // A pending stash recovery reads as `syncing` (ruling 16).
      busy: activity.kind !== 'idle' || recovery === 'pending',
      pendingChanges,
      pendingFiles: counts.pendingFiles,
      lastPullAt: counts.lastPullAt,
      now,
      pollMs: pollInterval(),
    });
    return {
      state,
      account,
      lastSyncAt: counts.lastPullAt,
      leader,
      pendingChanges,
      pendingFiles: counts.pendingFiles,
      activity: isSignedIn ? activity : IDLE_ACTIVITY,
      problem,
      problems: counts.problems,
    };
  }

  /** Docs pending in the last counts read plus the docs committed locally since (`uncounted`). */
  function pendingChangeCount(): number {
    if (uncounted.size === 0) {
      return counts.pendingChanges;
    }
    const docs = new Set(counts.pendingDocs);
    for (const docId of uncounted.keys()) {
      docs.add(docId);
    }
    return docs.size;
  }

  function queueNotify(): void {
    if (notifyQueued) {
      return;
    }
    notifyQueued = true;
    queueMicrotask(() => {
      notifyQueued = false;
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch (error) {
          diagError('sync.listenerFailed', error);
        }
      }
    });
  }

  /** The current status; the same object until something visible changes (for `useSyncExternalStore`). */
  function status(): SyncStatus {
    let next: SyncStatus;
    try {
      next = computeStatus();
    } catch (error) {
      diagError('sync.statusFailed', error);
      return snapshot;
    }
    const key = statusKey(next);
    if (key !== snapshotKey) {
      snapshot = next;
      snapshotKey = key;
      queueNotify();
    }
    return snapshot;
  }

  /** Recomputes the status; the leader posts it on a change (or always when `force`). */
  function publish(force: boolean): void {
    const value = status();
    if (!leader || disposed || (!force && snapshotKey === postedKey)) {
      return;
    }
    postedKey = snapshotKey;
    try {
      deps.statusChannel.postMessage(encodeStatusMessage(value, deps.clock.now()));
    } catch (error) {
      diagError('sync.channelFailed', error);
    }
  }

  async function loadCounts(): Promise<void> {
    // A `committed` event comes after its transaction, so this read sees every commit up to here.
    const seenUpTo = commitSeq;
    try {
      counts = await readLocalCounts(ctx);
      for (const [docId, seq] of uncounted) {
        if (seq <= seenUpTo) {
          uncounted.delete(docId);
        }
      }
    } catch (error) {
      diagError('sync.countsFailed', error);
    }
  }

  async function refreshCounts(): Promise<void> {
    await loadCounts();
    publish(false);
  }

  /**
   * The status refresh with the 256 KB check after it, never started during Pencil contact
   * (B11-fix ruling 9): then it waits another `STATUS_REFRESH_MS`.
   */
  function refreshWhenQuiet(): void {
    if (deps.scheduler.inContact) {
      scheduleCountsRefresh();
      return;
    }
    track(refreshCounts().then(checkPendingBytes));
  }

  /** Counts follow local commits at most once per `STATUS_REFRESH_MS`. */
  function scheduleCountsRefresh(): void {
    if (countsTimer !== null || disposed) {
      return;
    }
    countsTimer = deps.timers.setTimeout(() => {
      countsTimer = null;
      refreshWhenQuiet();
    }, STATUS_REFRESH_MS);
  }

  /**
   * §6.2 "as soon as 256 KB are pending", per doc (B11-fix ruling 9): only docs with a local commit
   * since the last check, reading only their local ops above the mark; on the leader, only when it
   * can push, and never during contact (the rest waits for the next refresh).
   */
  async function checkPendingBytes(): Promise<void> {
    if (!canCycle() || !deps.online.online() || !canWrite()) {
      bytesCheckDocs.clear();
      return;
    }
    for (const docId of [...bytesCheckDocs]) {
      if (deps.scheduler.inContact) {
        scheduleCountsRefresh();
        return;
      }
      bytesCheckDocs.delete(docId);
      if ((await pendingLocalBytes(ctx, docId)) >= PUSH_IMMEDIATE_BYTES) {
        // The cycle pushes every dirty doc, so the docs not checked yet need no check.
        bytesCheckDocs.clear();
        trigger();
        return;
      }
    }
  }

  function armFollowerTimer(): void {
    followerTimer = clearTimer(followerTimer);
    followerTimer = deps.timers.setTimeout(
      () => {
        followerTimer = null;
        refreshWhenQuiet();
      },
      FOLLOWER_FALLBACK_POLL_INTERVALS * POLL_IDLE_MS + 1,
    );
  }

  // --- Gate, binding and leadership ---

  /** Sync may touch Drive: started, signed in to the bound account, stash recovered (ruling 16). */
  function gateOpen(): boolean {
    const auth = deps.auth.state();
    return (
      wanted &&
      !disposed &&
      recovery === 'ok' &&
      bindingState === 'ok' &&
      auth.status === 'verified' &&
      auth.account !== null &&
      auth.account.sub === boundSub
    );
  }

  function canCycle(): boolean {
    return (
      leader &&
      !disposed &&
      !hidePushPending &&
      deps.visibility.visible() &&
      gateOpen() &&
      !authFailed &&
      missingPermissionSince === null
    );
  }

  /** Serialized re-evaluation of auth, binding and leadership; never rejects. */
  function evaluate(): Promise<void> {
    const run = evalChain.then(evaluateNow).catch((error: unknown) => {
      diagError('sync.evaluateFailed', error);
    });
    evalChain = run;
    return run;
  }

  /**
   * B11-fix ruling 16: waits for `DocStore.recovered()`. `true` opens the gate (leadership, then
   * the first cycle, which uploads the recovered ops); `false` keeps it shut for this session. A
   * rejection, which the contract rules out, counts as `false`.
   */
  async function awaitRecovery(): Promise<void> {
    let ok = false;
    try {
      ok = await deps.docStore.recovered();
      if (!ok) {
        ctx.diag('sync.recoveryFailed');
      }
    } catch (error) {
      diagError('sync.recoveryFailed', error);
    }
    recovery = ok ? 'ok' : 'failed';
    recoverySettled.resolve(ok);
    if (disposed) {
      return;
    }
    if (ok) {
      void evaluate();
    } else {
      publish(false);
    }
  }

  async function evaluateNow(): Promise<void> {
    const auth = deps.auth.state();
    const account = auth.account;
    if (!wanted || disposed || auth.status !== 'verified' || account === null) {
      if (auth.status === 'signedOut' || auth.status === 'unverified' || account === null) {
        // `reconnect` keeps the binding: the same account comes back.
        bindingState = 'unknown';
        boundSub = null;
      }
      await releaseLeadership();
      publish(false);
      return;
    }
    authFailed = false;
    missingPermissionSince = null;
    if (bindingState !== 'ok' || boundSub !== account.sub) {
      const check = await checkBinding(deps.store, account);
      if (check === 'unbound') {
        // Deviation (B11 note): `start()` binds a never-bound install to the signed-in account.
        await bindAccount(deps.store, account);
      }
      bindingState = check === 'mismatch' ? 'mismatch' : 'ok';
      boundSub = account.sub;
    }
    if (!gateOpen()) {
      await releaseLeadership();
    } else if (leader) {
      trigger();
    } else {
      requestLeadership();
    }
    publish(false);
  }

  function ensureBinding(): Promise<void> {
    const auth = deps.auth.state();
    return bindingState === 'unknown' && wanted && !disposed && auth.status === 'verified'
      ? evaluate()
      : Promise.resolve();
  }

  function requestLeadership(): void {
    if (leader || lockRequest !== null || disposed || !deps.visibility.visible() || !gateOpen()) {
      return;
    }
    const request = new AbortController();
    lockRequest = request;
    deps.locks
      .request(SYNC_LOCK_NAME, { signal: request.signal }, async (lock) => {
        if (lockRequest !== request) {
          return;
        }
        lockRequest = null;
        if (lock === null || disposed || !deps.visibility.visible() || !gateOpen()) {
          return;
        }
        leader = true;
        bootstrapped = false;
        marksSettled = false;
        pullFirst = true;
        leaderMessage = null;
        followerTimer = clearTimer(followerTimer);
        const held = deferred<undefined>();
        releaseLock = () => {
          held.resolve(undefined);
        };
        publish(true);
        trigger();
        await held.promise;
      })
      .catch((error: unknown) => {
        if (lockRequest === request) {
          lockRequest = null;
        }
        if (!isAbort(error)) {
          diagError('sync.lockFailed', error);
        }
      });
  }

  async function releaseLeadership(): Promise<void> {
    if (lockRequest !== null) {
      lockRequest.abort();
      lockRequest = null;
    }
    cancelWake();
    clearPushTimers();
    bytesCheckDocs.clear();
    hideTimer = clearTimer(hideTimer);
    if (!leader) {
      flushWaiters();
      return;
    }
    leader = false;
    postedKey = null;
    current?.abort();
    await chain;
    const release = releaseLock;
    releaseLock = null;
    release?.();
    resetFailures();
    flushWaiters();
    publish(false);
  }

  // --- Triggers and the cycle loop ---

  function trigger(): void {
    if (!canCycle()) {
      flushWaiters();
      return;
    }
    if (!deps.online.online()) {
      pullFirst = true;
      flushWaiters();
      publish(false);
      return;
    }
    if (cycleState === 'queued') {
      return;
    }
    if (cycleState === 'running') {
      rerun = true;
      return;
    }
    if (deps.scheduler.inContact) {
      // Ruling 17: no cycle starts during contact (a push timer, a poll, `syncNow`).
      triggerWhenQuiet();
      return;
    }
    cycleState = 'queued';
    cancelWake();
    exclusive(runCycleTask).catch((error: unknown) => {
      diagError('sync.cycleTaskFailed', error);
    });
  }

  /**
   * Ruling 17: everything that asks for a cycle during contact becomes one trigger once
   * `Scheduler.quiet` resolves (coalesced, never dropped; the `syncNow` waiters stay queued for
   * that cycle). Not tracked while the contact is held, so `idle()` settles then.
   */
  function triggerWhenQuiet(): void {
    if (quietTrigger !== null) {
      return;
    }
    quietTrigger = deps.scheduler.quiet(undefined, lifetime.signal).then(
      () => {
        quietTrigger = null;
        trigger();
      },
      () => {
        // Disposed.
        quietTrigger = null;
      },
    );
  }

  function scheduleWake(): void {
    cancelWake();
    if (nextDelay === null || !canCycle()) {
      return;
    }
    wakeTimer = deps.timers.setTimeout(() => {
      wakeTimer = null;
      trigger();
    }, nextDelay);
  }

  /** Reads and clears the request for another cycle (set while one was running). */
  function takeRerun(): boolean {
    const value = rerun;
    rerun = false;
    return value;
  }

  async function runCycleTask(): Promise<void> {
    if (deps.scheduler.inContact && canCycle()) {
      // Ruling 17: a contact began after the trigger; start the cycle once it ends.
      cycleState = 'none';
      triggerWhenQuiet();
      return;
    }
    const batch = waiters;
    waiters = [];
    cycleState = 'running';
    rerun = false;
    try {
      if (canCycle()) {
        await runCycleGuarded();
      }
    } finally {
      cycleState = 'none';
      for (const waiter of batch) {
        waiter.resolve(undefined);
      }
      if (takeRerun()) {
        trigger();
      } else {
        scheduleWake();
        flushWaiters();
      }
    }
  }

  async function runCycleGuarded(): Promise<void> {
    nextDelay = null;
    try {
      if (offline) {
        // A cheap probe without retries before a whole cycle (§12).
        await ctx.drive.getStartPageToken({ signal: ctx.signal, retry: false });
        offline = false;
        offlineAttempts = 0;
        publish(false);
      }
      await cycle();
      failures = 0;
      offlineAttempts = 0;
      failingSince = null;
      renewTried = false;
      authFailed = false;
      nextDelay = pollInterval();
      if (ctx.needsDiscovery) {
        // The root went away during this cycle: rediscover at once.
        rerun = true;
      }
    } catch (error) {
      nextDelay = handleFailure(error);
    } finally {
      activity = IDLE_ACTIVITY;
      await loadCounts();
      // Always posted: followers use it as the leader's heartbeat.
      publish(true);
    }
  }

  /** §12 failure handling; returns the delay before the next cycle (`null`: wait for an event). */
  function handleFailure(error: unknown): number | null {
    const now = deps.clock.now();
    if (isAbort(error)) {
      return pollInterval();
    }
    if (error instanceof AuthError) {
      pullFirst = true;
      if (error.insufficientScope) {
        missingPermissionSince ??= now;
        return null;
      }
      if (!renewTried) {
        renewTried = true;
        track(renew());
        return null;
      }
      authFailed = true;
      return null;
    }
    if (error instanceof StorageFullError) {
      markDriveFull();
      return pollInterval();
    }
    if (isOfflineError(error)) {
      offline = true;
      pullFirst = true;
      offlineAttempts++;
      return backoffDelayMs(offlineAttempts - 1, deps.random);
    }
    if (error instanceof NotFoundError) {
      // A folder or file this cycle relied on is gone (a create 404s when its parent was deleted
      // in Drive): rediscover the tree first next time, which reports `folderDeleted` if the root
      // itself went away (§10).
      ctx.needsDiscovery = true;
    }
    failures++;
    failingSince ??= now;
    diagError('sync.cycleFailed', error, { failures });
    const retryAfter = error instanceof RetryableError ? (error.retryAfterMs ?? 0) : 0;
    return Math.max(backoffDelayMs(failures - 1, deps.random), retryAfter);
  }

  /** One silent renewal after a 401 (§13); `reconnect` when it is unavailable. */
  async function renew(): Promise<void> {
    let result: 'renewed' | 'navigating' | 'unavailable';
    try {
      result = await deps.auth.renewSilently();
    } catch (error) {
      diagError('sync.renewFailed', error);
      result = 'unavailable';
    }
    if (disposed) {
      return;
    }
    if (result === 'renewed') {
      trigger();
    } else if (result === 'unavailable') {
      authFailed = true;
      publish(false);
    }
  }

  async function reconcileDue(): Promise<boolean> {
    const [last, wake] = await deps.store.tx(
      ['meta'],
      'readonly',
      async (t) =>
        [
          readNumber(await metaGet(t, 'sync.lastReconcileAt')),
          readNumber(await metaGet(t, BLOB_GC_WAKE_KEY)),
        ] as const,
    );
    return (
      last === null ||
      Math.abs(deps.clock.now() - last) >= RECONCILE_INTERVAL_MS ||
      // A purge record of the remote blob GC falls due (B11-fix ruling 6).
      (wake !== null && ctx.drive.serverNow() >= wake)
    );
  }

  /** One sync cycle (ADR-0004 §6, §7, §9, §10). Every step is idempotent (S10). */
  async function cycle(): Promise<void> {
    ctx.forceRetry = repairPending;
    if (!marksSettled) {
      // Ruling 9: remote ops an older version or a stop left above the marks stop counting.
      await settleMarksAtStart(ctx);
      marksSettled = true;
    }
    if (
      !bootstrapped ||
      ctx.folders.ids === null ||
      ctx.needsDiscovery ||
      ctx.folderProblem !== null
    ) {
      await discoverRoot(ctx);
      ctx.needsDiscovery = false;
      bootstrapped = true;
      publish(false);
    }
    if (ctx.folderProblem !== null) {
      pullFirst = true;
      return;
    }
    // Ruling 3: after start, `offline`, a blocked state or an auth error, pull and sweep first.
    const pullFirstNow = pullFirst;
    let reconciled = false;
    if (pullFirstNow) {
      reconciled = await pullPhase();
      if (!reconciled) {
        // A reconciliation sweeps itself; otherwise sweep now, before anything is pushed.
        ctx.purgeDue = true;
      }
    }
    if (ctx.purgeDue) {
      await runPurges(ctx, { orphans: false });
    }
    if (pullFirstNow) {
      pullFirst = false;
    }
    if (canWrite()) {
      await pushPhase();
    }
    if (!pullFirstNow) {
      reconciled = await pullPhase();
    }
    if (reconciled && canWrite()) {
      await compactPhase();
    }
    if (ctx.purgeDue) {
      await runPurges(ctx, { orphans: false });
    }
    await downloadBlobs(ctx, () => visibleWanted);
    ctx.setActivity('idle');
    if (canWrite() && deps.clock.now() - lastCompactAt >= COMPACTION_INTERVAL_MS) {
      await compactPhase();
    }
    if (canWrite()) {
      await writeDeviceFile();
    }
    if (repairPending && !discoveryPending()) {
      // A reconciliation deferred to a rediscovery keeps the Repair for the next cycle.
      repairPending = false;
      ctx.forceRetry = false;
    }
  }

  /** Whether a step of this cycle asked for a rediscovery (read through a call on purpose). */
  function discoveryPending(): boolean {
    return ctx.needsDiscovery;
  }

  /** The pull, then a full reconciliation when one is due; `true` when it ran. */
  async function pullPhase(): Promise<boolean> {
    const pulled = await pullChanges(ctx);
    if (pulled === 'needsReconcile' || repairPending || (await reconcileDue())) {
      await reconcile(ctx);
      return true;
    }
    return false;
  }

  async function compactPhase(): Promise<void> {
    if (await compact(ctx)) {
      lastCompactAt = deps.clock.now();
    }
  }

  /**
   * Owned blobs first, then lib, prefs, nb:*, pg:* (§6.6). `false` when Drive is full: the push
   * stops for `STORAGE_FULL_RETRY_MS` while pulls continue.
   */
  async function pushPhase(): Promise<boolean> {
    clearPushTimers();
    try {
      const dirty = await listDirtyDocs(ctx);
      const reseed = ctx.folders.reseed ?? [];
      const notebooks = new Set<string>();
      for (const docId of [...dirty, ...reseed]) {
        const parsed = parseDocId(docId);
        if (parsed?.kind === 'nb') {
          notebooks.add(parsed.id);
        }
      }
      if (dirty.some((docId) => docId === 'lib' || parseDocId(docId)?.kind === 'nb')) {
        purgeAfterPush = true;
      }
      if (notebooks.size > 0) {
        await scanAssets(ctx, [...notebooks].sort());
      }
      const deferredNotebooks = await uploadBlobs(ctx);
      const total = dirty.length + reseed.length;
      if (total > 0) {
        ctx.setActivity('uploading', 0, total);
      }
      await pushDocs(ctx, deferredNotebooks, {
        beforeNotebook: (notebookId) => ensureNotebookBlobs(ctx, notebookId),
      });
      if (purgeAfterPush) {
        // "Delete forever" here marks lib/nb locally: once that marker is on Drive, the sweep
        // after this cycle's pull trashes the purged files (§10) instead of waiting for a pull
        // that applies something or the daily reconcile.
        purgeAfterPush = false;
        ctx.purgeDue = true;
      }
      ctx.setActivity('idle');
      clearDriveFull();
      return true;
    } catch (error) {
      if (error instanceof StorageFullError) {
        markDriveFull();
        ctx.setActivity('idle');
        return false;
      }
      throw error;
    }
  }

  /** Creates the device file under a reserved pool id (a crash or retry re-uses it). */
  async function createDeviceFile(
    ids: FolderIds,
    body: Uint8Array,
    reserved: string | null,
  ): Promise<string> {
    let fileId = reserved;
    if (fileId === null) {
      await ensureIdPool(ctx, 1);
      ctx.alive();
      const now = deps.clock.now();
      const next = await deps.store.tx(['meta'], 'readwrite', async (t) => {
        const id = await takeId(t);
        const folders = readFolders(await metaGet(t, 'sync.folders'));
        const value: FoldersRecord = {
          ...folders,
          device: { fileId: id, at: 0, app: '', createdAt: now },
        };
        await metaPut(t, 'sync.folders', value);
        return value;
      });
      ctx.folders = next;
      fileId = next.device?.fileId ?? null;
      if (fileId === null) {
        throw new Error('device file id was not reserved');
      }
    }
    try {
      await ctx.drive.createMultipart(
        {
          id: fileId,
          name: deviceFileName(deps.deviceId),
          parents: [ids.devices],
          mimeType: JSON_MIME,
          appProperties: buildAppProperties({ k: 'dev', dev: deps.deviceId }),
        },
        body,
        { signal: ctx.signal },
      );
    } catch (error) {
      if (!(error instanceof ConflictError)) {
        throw error;
      }
      try {
        await ctx.drive.updateMedia(fileId, body, JSON_MIME, { signal: ctx.signal });
      } catch (updateError) {
        if (reserved === null || !(updateError instanceof NotFoundError)) {
          throw updateError;
        }
        // A `409` and then no file: the reserved id named a device file deleted since, and Drive
        // never takes an id twice (B11-fix ruling 14). Reserve a fresh one.
        return createDeviceFile(ids, body, null);
      }
    }
    return fileId;
  }

  /** `sync/v1/devices/<deviceId>.json`, rewritten at most hourly and on an app-version change. */
  async function writeDeviceFile(): Promise<void> {
    const ids = ctx.folders.ids;
    if (ids === null) {
      return;
    }
    const now = deps.clock.now();
    const known = ctx.folders.device;
    const app = deps.device.appVersion;
    if (
      known !== null &&
      known.at > 0 &&
      known.app === app &&
      now >= known.at &&
      now - known.at < DEVICE_FILE_INTERVAL_MS
    ) {
      return;
    }
    const createdAt = known?.createdAt ?? now;
    const body = encodeDeviceFile({
      deviceId: deps.deviceId,
      name: deps.device.name,
      platform: deps.device.platform,
      appVersion: app,
      schemas: { ...CURRENT_SCHEMA },
      container: CONTAINER_VERSION,
      createdAt,
      lastSeen: now,
    });
    let fileId: string;
    if (known !== null && known.at > 0) {
      fileId = known.fileId;
      try {
        await ctx.drive.updateMedia(fileId, body, JSON_MIME, { signal: ctx.signal });
      } catch (error) {
        if (!(error instanceof NotFoundError)) {
          throw error;
        }
        fileId = await createDeviceFile(ids, body, null);
      }
    } else {
      fileId = await createDeviceFile(ids, body, known?.at === 0 ? known.fileId : null);
    }
    await updateFolders(ctx, (folders) => ({
      ...folders,
      device: { fileId, at: now, app, createdAt },
    }));
  }

  // --- Local commits, online, visibility and the channel ---

  function onCommitted(event: CommittedEvent): void {
    if (disposed || !event.local) {
      return;
    }
    // E4: pending at once, also during contact (in memory only; the counts read waits for quiet).
    for (const docId of event.docIds) {
      uncounted.set(docId, ++commitSeq);
    }
    publish(false);
    scheduleCountsRefresh();
    if (!leader) {
      return;
    }
    const now = deps.clock.now();
    for (const docId of event.docIds) {
      bytesCheckDocs.add(docId);
      const entry = pushTimers.get(docId);
      const firstAt = entry?.firstAt ?? now;
      if (entry !== undefined) {
        clearTimer(entry.timer);
      }
      const due = Math.min(now + PUSH_DEBOUNCE_MS, firstAt + PUSH_MAX_DELAY_MS);
      const timer = deps.timers.setTimeout(
        () => {
          pushTimers.delete(docId);
          trigger();
        },
        Math.max(0, due - now),
      );
      pushTimers.set(docId, { timer, firstAt });
    }
  }

  function onOnline(): void {
    if (disposed) {
      return;
    }
    if (deps.online.online()) {
      trigger();
    } else {
      pullFirst = true;
    }
    publish(false);
  }

  function onVisibility(): void {
    if (disposed) {
      return;
    }
    if (deps.visibility.visible()) {
      hideTimer = clearTimer(hideTimer);
      if (leader) {
        trigger();
      } else {
        requestLeadership();
      }
    } else {
      cancelWake();
      if (lockRequest !== null) {
        lockRequest.abort();
        lockRequest = null;
      }
      if (leader && hideTimer === null) {
        // A hidden tab keeps the lock only long enough for its last push (§12, A4 F5).
        hideTimer = deps.timers.setTimeout(() => {
          hideTimer = null;
          if (!deps.visibility.visible()) {
            track(releaseLeadership());
          }
        }, HIDDEN_PUSH_TIMEOUT_MS);
      }
    }
    publish(false);
  }

  function onChannelMessage(event: { readonly data: unknown }): void {
    if (disposed) {
      return;
    }
    const request = decodeSyncNowMessage(event.data);
    if (request !== null) {
      if (leader) {
        track(
          runAction(request.action).then(() => {
            trigger();
          }),
        );
      }
      return;
    }
    const message = decodeStatusMessage(event.data);
    if (message === null || leader) {
      return;
    }
    leaderMessage = { msg: message, receivedAt: deps.clock.now() };
    if (bindingState === 'mismatch') {
      // Another tab may have adopted this account.
      void evaluate();
    }
    armFollowerTimer();
    publish(false);
  }

  // --- Actions (Sync now, problem actions, adoptAccount) ---

  function postRequest(action: SyncNowAction): void {
    try {
      deps.statusChannel.postMessage(syncNowMessage(action));
    } catch (error) {
      diagError('sync.channelFailed', error);
    }
  }

  /** Resolves after the next cycle (or at once when no cycle can run). */
  function waitCycle(): Promise<void> {
    const waiter = deferred<undefined>();
    waiters.push(waiter);
    trigger();
    return waiter.promise;
  }

  function clearRetryState(): void {
    clearDriveFull();
    failures = 0;
    failingSince = null;
    offlineAttempts = 0;
  }

  async function folderAction(action: 'restoreFolder' | 'useNewFolder'): Promise<void> {
    try {
      await exclusive(async () => {
        if (!leader) {
          return;
        }
        await (action === 'restoreFolder' ? restoreFolder(ctx) : useNewFolder(ctx));
        bootstrapped = false;
      });
    } catch (error) {
      if (!isAbort(error)) {
        diagError('sync.folderActionFailed', error);
      }
    }
    publish(false);
  }

  /** Runs an action in the leader (its own or one a follower posted). */
  async function runAction(action: SyncNowAction): Promise<void> {
    switch (action) {
      case 'sync':
        return;
      case 'repair':
        repairPending = true;
        return;
      case 'retryNow':
        clearRetryState();
        publish(false);
        return;
      case 'restoreFolder':
      case 'useNewFolder':
        await folderAction(action);
        return;
    }
  }

  /** The leader runs the action and a cycle; a follower forwards it and resolves at once. */
  async function requestAction(action: SyncNowAction): Promise<void> {
    if (disposed) {
      return;
    }
    // Ruling 16: wait for the stash recovery; after `false` nothing runs this session. A dispose
    // during the wait settles it `false`; gateOpen() below re-checks it after the binding read.
    if (!(await recoverySettled.promise)) {
      return;
    }
    await ensureBinding();
    if (!gateOpen()) {
      return;
    }
    if (!leader) {
      postRequest(action);
      requestLeadership();
      return;
    }
    await runAction(action);
    await waitCycle();
  }

  /**
   * The only rebinding path (§10): forget the old account's Drive state (local data is kept), bind
   * the signed-in account and re-seed: an existing root is merged (forceApply snapshots plus only
   * the blobs it lacks), otherwise a new root is created.
   */
  async function adoptAccount(): Promise<void> {
    const auth = deps.auth.state();
    const account = auth.account;
    if (auth.status !== 'verified' || account === null) {
      throw new Error('adoptAccount needs a verified account');
    }
    // Ruling 16: the re-seed resets sync records; never before the stash recovery succeeds.
    if (!(await recoverySettled.promise) || disposed) {
      return;
    }
    if ((await checkBinding(deps.store, account)) !== 'match') {
      const reset = (): Promise<void> =>
        exclusive(async () => {
          await loadFolders(ctx);
          await resetSyncState(ctx, { rootId: null, adopt: account });
          ctx.sessions.clear();
        });
      if (leader) {
        await reset();
      } else {
        await deps.locks.request(SYNC_LOCK_NAME, {}, async () => {
          await reset();
        });
      }
    }
    bindingState = 'ok';
    boundSub = account.sub;
    bootstrapped = false;
    pullFirst = true;
    ctx.folderProblem = null;
    ctx.updateRequired = false;
    ctx.needsDiscovery = true;
    ctx.purgeDue = true;
    await evaluate();
    await waitCycle();
  }

  async function resolve(action: SyncResolveAction): Promise<void> {
    if (disposed) {
      return;
    }
    if (action === 'adoptAccount') {
      await adoptAccount();
      return;
    }
    await requestAction(action);
  }

  // --- pushOnHide ---

  async function hiddenPush(ctrl: AbortController, expired: AbortSignal): Promise<HideResult> {
    if (expired.aborted) {
      return 'timedOut';
    }
    const onExpire = (): void => {
      ctrl.abort();
    };
    expired.addEventListener('abort', onExpire, { once: true });
    try {
      await loadFolders(ctx);
      await loadCounts();
      if (counts.pendingChanges === 0 && counts.pendingFiles === 0) {
        return 'nothing';
      }
      if (
        pullFirst ||
        ctx.folders.ids === null ||
        ctx.folderProblem !== null ||
        missingPermissionSince !== null ||
        authFailed ||
        !canWrite()
      ) {
        // Ruling 3: nothing is pushed before the first pull after start or a reconnect; the
        // changes are durable in IndexedDB and the next foreground cycle pulls first.
        return 'nothing';
      }
      return (await pushPhase()) ? 'pushed' : 'timedOut';
    } catch (error) {
      if (isOfflineError(error) || error instanceof AuthError) {
        pullFirst = true;
      }
      if (!isAbort(error)) {
        diagError('sync.hiddenPushFailed', error);
      }
      return 'timedOut';
    } finally {
      expired.removeEventListener('abort', onExpire);
      await loadCounts();
      publish(false);
    }
  }

  async function attemptHiddenPush(expired: AbortSignal): Promise<HideResult> {
    try {
      if (leader) {
        current?.abort();
        return await exclusive((ctrl) => hiddenPush(ctrl, expired));
      }
      return await deps.locks.request(SYNC_LOCK_NAME, { ifAvailable: true }, async (lock) =>
        lock === null ? 'notLeader' : exclusive((ctrl) => hiddenPush(ctrl, expired)),
      );
    } catch (error) {
      if (!isAbort(error)) {
        diagError('sync.hiddenPushFailed', error);
      }
      return 'timedOut';
    }
  }

  /**
   * §12: flush, then push once within `HIDDEN_PUSH_TIMEOUT_MS` (the bound starts after the flush).
   * The leader preempts its own cycle; another tab pushes only when the lock is free
   * (`ifAvailable`), else `'notLeader'`. A hidden leader then releases the lock.
   */
  async function runHidePush(): Promise<HideResult> {
    hidePushPending = true;
    cancelWake();
    try {
      try {
        await deps.docStore.flush();
      } catch (error) {
        diagError('sync.flushFailed', error);
      }
      if (disposed || !gateOpen()) {
        return 'nothing';
      }
      const expired = new AbortController();
      const timeout = deferred<HideResult>();
      const timer = deps.timers.setTimeout(() => {
        expired.abort();
        timeout.resolve('timedOut');
      }, HIDDEN_PUSH_TIMEOUT_MS);
      const work = attemptHiddenPush(expired.signal);
      track(work);
      try {
        return await Promise.race([work, timeout.promise]);
      } finally {
        clearTimer(timer);
      }
    } finally {
      hidePushPending = false;
      if (leader && !disposed) {
        if (deps.visibility.visible()) {
          trigger();
        } else {
          track(releaseLeadership());
        }
      }
    }
  }

  function pushOnHide(): Promise<HideResult> {
    if (hidePush !== null) {
      return hidePush;
    }
    const run = runHidePush().finally(() => {
      if (hidePush === run) {
        hidePush = null;
      }
    });
    hidePush = run;
    return run;
  }

  // --- Blobs on demand (§8) ---

  async function fetchBlob(sha: string, signal: AbortSignal): Promise<Blob> {
    const local = await deps.blobStore.get(sha);
    if (local !== null) {
      return local;
    }
    let blob: Blob | null;
    try {
      blob = await downloadBlob(withSignal(signal), sha);
    } catch (error) {
      if (signal.aborted || error instanceof AuthError) {
        throw new BlobUnavailableError('signedOut');
      }
      if (error instanceof RetryableError || isAbort(error)) {
        throw new BlobUnavailableError('offline');
      }
      diagError('sync.blobRequestFailed', error);
      throw new BlobUnavailableError('notUploadedYet');
    }
    if (blob === null) {
      const device = await blobWaitsFor(withSignal(signal), sha, deviceNames);
      if (signal.aborted) {
        throw new BlobUnavailableError('signedOut');
      }
      throw new BlobUnavailableError('notUploadedYet', device);
    }
    return blob;
  }

  /** Keeps `visibleWanted` (a new set only when it changes, so the eager pass re-sorts once). */
  function refreshVisibleWanted(): void {
    const next = new Set<string>();
    for (const job of blobJobs.values()) {
      if (!job.started && job.rank === BLOB_RANK.visible) {
        next.add(job.sha);
      }
    }
    if (next.size !== visibleWanted.size || [...next].some((sha) => !visibleWanted.has(sha))) {
      visibleWanted = next;
    }
  }

  function pickBlobJob(): BlobJob | undefined {
    let best: BlobJob | undefined;
    for (const job of blobJobs.values()) {
      if (
        !job.started &&
        (best === undefined ||
          job.rank < best.rank ||
          (job.rank === best.rank && job.seq < best.seq))
      ) {
        best = job;
      }
    }
    return best;
  }

  /** One download at a time, `visible` before `soon` before `background`, then request order. */
  function pumpBlobs(): void {
    if (blobRunning !== null) {
      return;
    }
    const job = pickBlobJob();
    if (job === undefined) {
      return;
    }
    job.started = true;
    refreshVisibleWanted();
    blobRunning = fetchBlob(job.sha, blobAbort.signal)
      .then(
        (blob) => {
          job.done.resolve(blob);
        },
        (error: unknown) => {
          job.done.reject(error);
        },
      )
      .finally(() => {
        if (blobJobs.get(job.sha) === job) {
          blobJobs.delete(job.sha);
        }
        blobRunning = null;
        refreshVisibleWanted();
        pumpBlobs();
      });
  }

  function abortBlobs(): void {
    blobAbort.abort();
    blobAbort = new AbortController();
    for (const [sha, job] of [...blobJobs]) {
      if (!job.started) {
        blobJobs.delete(sha);
        job.done.reject(new BlobUnavailableError('signedOut'));
      }
    }
    refreshVisibleWanted();
  }

  async function requestBlob(sha: string, priority: BlobPriority): Promise<Blob> {
    const local = await deps.blobStore.get(sha);
    if (local !== null) {
      return local;
    }
    // Ruling 16: no download before the stash recovery settles; after `false` the gate stays shut.
    await recoverySettled.promise;
    await ensureBinding();
    if (!gateOpen() || authFailed) {
      throw new BlobUnavailableError('signedOut');
    }
    if (!deps.online.online()) {
      throw new BlobUnavailableError('offline');
    }
    const rank = BLOB_RANK[priority];
    const existing = blobJobs.get(sha);
    if (existing !== undefined) {
      existing.rank = Math.min(existing.rank, rank);
      refreshVisibleWanted();
      return existing.done.promise;
    }
    const job: BlobJob = { sha, rank, seq: blobSeq++, started: false, done: deferred<Blob>() };
    blobJobs.set(sha, job);
    refreshVisibleWanted();
    pumpBlobs();
    return job.done.promise;
  }

  // --- PDF exports (§11) ---

  async function writeExport(notebookId: string, title: string, pdf: Blob): Promise<void> {
    // Ruling 16: no Drive write before the stash recovery settles; after `false` sync is off.
    await recoverySettled.promise;
    await ensureBinding();
    if (!gateOpen()) {
      throw new Error('Sync is off');
    }
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    try {
      await exclusive(async () => {
        const { ids } = await loadFolders(ctx);
        if (ids === null || ctx.folderProblem !== null) {
          throw new Error('Sync folder unavailable');
        }
        const name = exportName(title);
        const { value: files } = await ctx.drive.list(
          Q.and(Q.appProp('k', 'export'), Q.appProp('nb', notebookId), Q.trashed(false)),
          { signal: ctx.signal },
        );
        const [existing] = files
          .filter((file) => {
            const props = parseAppProperties(file.appProperties);
            return props?.k === 'export' && props.nb === notebookId && file.trashed !== true;
          })
          .sort(byCreated);
        if (existing !== undefined) {
          // Exports are derived: updated in place, last writer wins (§11). Drive's checksum must
          // match the bytes sent; one mismatch is retried, a second fails the export (B11-fix
          // ruling 14).
          const sha = await sha256Hex(bytes);
          for (let attempt = 1; ; attempt++) {
            ctx.alive();
            const { value } = await ctx.drive.updateMedia(existing.id, bytes, PDF_MIME, {
              signal: ctx.signal,
            });
            if (value.sha256Checksum === sha) {
              break;
            }
            ctx.diag('sync.checksumMismatch', { fileId: existing.id });
            if (attempt >= EXPORT_UPDATE_ATTEMPTS) {
              throw new RetryableError(null, 'exportChecksum');
            }
          }
          if (existing.name !== name) {
            await ctx.drive.update(existing.id, { name }, { signal: ctx.signal });
          }
          return;
        }
        await ensureIdPool(ctx, 2);
        ctx.alive();
        const fileId = await deps.store.tx(['meta'], 'readwrite', (t) => takeId(t));
        await uploadConfirmed(
          ctx,
          fileId,
          {
            name,
            parents: [ids.exports],
            mimeType: PDF_MIME,
            appProperties: buildAppProperties({ k: 'export', nb: notebookId }),
            bytes,
            sha: await sha256Hex(bytes),
          },
          {
            replaceId: () => deps.store.tx(['meta'], 'readwrite', (t) => takeId(t)),
            ...memorySessions(ctx),
          },
          false,
        );
      });
    } catch (error) {
      if (error instanceof StorageFullError) {
        markDriveFull();
        publish(false);
      }
      throw error;
    }
  }

  // --- Public surface ---

  const engine: SyncEngine = {
    start() {
      if (disposed) {
        return;
      }
      wanted = true;
      void evaluate();
      refreshWhenQuiet();
    },
    async stop() {
      wanted = false;
      abortBlobs();
      await evaluate();
    },
    status,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    syncNow: () => requestAction('sync'),
    prioritize(notebookId) {
      ctx.prioritized = notebookId;
    },
    requestBlob,
    signIn: () => deps.auth.signIn(),
    async signOut() {
      abortBlobs();
      await releaseLeadership();
      await deps.auth.signOut();
      bindingState = 'unknown';
      boundSub = null;
      await evaluate();
    },
  };

  function dispose(): Promise<void> {
    disposing ??= (async () => {
      disposed = true;
      wanted = false;
      recoverySettled.resolve(false);
      lifetime.abort();
      for (const unsubscribe of unsubscribers.splice(0)) {
        try {
          unsubscribe();
        } catch (error) {
          diagError('sync.unsubscribeFailed', error);
        }
      }
      cancelWake();
      clearPushTimers();
      hideTimer = clearTimer(hideTimer);
      countsTimer = clearTimer(countsTimer);
      followerTimer = clearTimer(followerTimer);
      abortBlobs();
      await releaseLeadership();
      current?.abort();
      await chain;
      await evalChain;
      flushWaiters();
      listeners.clear();
    })();
    return disposing;
  }

  const handle: SyncHandle = { engine, pushOnHide, resolve, writeExport, dispose };

  function pendingWork(): Promise<unknown>[] {
    const list: Promise<unknown>[] = [chain, evalChain, ...background];
    if (hidePush !== null) {
      list.push(hidePush);
    }
    if (blobRunning !== null) {
      list.push(blobRunning);
    }
    if (quietTrigger !== null && !deps.scheduler.inContact) {
      // Ruling 17: the contact ended; the trigger it held back runs after the cooldown.
      list.push(quietTrigger);
    }
    return list;
  }

  async function idle(): Promise<void> {
    for (let round = 0; round < IDLE_SPIN_LIMIT; round++) {
      const before = pendingWork();
      await Promise.all(before.map((p) => p.then(noop, noop)));
      for (let turn = 0; turn < IDLE_SETTLE_TURNS; turn++) {
        await Promise.resolve();
      }
      const after = pendingWork();
      if (
        cycleState === 'none' &&
        after.length === before.length &&
        after.every((p, i) => p === before[i])
      ) {
        return;
      }
    }
    throw new Error('sync engine did not settle');
  }

  unsubscribers.push(
    deps.docStore.subscribeCommitted(onCommitted),
    deps.online.subscribe(onOnline),
    deps.visibility.subscribe(onVisibility),
    deps.auth.subscribe(() => {
      void evaluate();
    }),
  );
  deps.statusChannel.addEventListener('message', onChannelMessage);
  unsubscribers.push(() => {
    deps.statusChannel.removeEventListener('message', onChannelMessage);
  });
  // Untracked on purpose: `idle()` settles while the recovery is pending (full-disk retries).
  void awaitRecovery();

  return { handle, ctx, idle, isLeader: () => leader };
}

/** ADR-0004 §15 (amended 2026-12-07): the headless engine B11w wires into the app. */
export function createSyncEngine(deps: SyncEngineDeps): SyncHandle {
  return createSyncEngineInternal(deps).handle;
}
