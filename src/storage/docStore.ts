import * as Y from 'yjs';
import { type Clock, monotonicNow, scheduleClockTimer, type TimerCancel } from '@/lib/clock';
import { createEmitter, type Unsubscribe } from '@/lib/emitter';
import { createFrameSource, type FrameSource, type Scheduler } from '@/lib/scheduler';
import {
  compareHlc,
  CURRENT_SCHEMA,
  type DocId,
  type DocProvider,
  type Hlc,
  type HlcTimestamp,
  isDocId,
  isHlc,
  isReservedClientId,
  LOAD_ORIGIN,
  maxHlc,
  type MigrationsMap,
  notebookDocId,
  observeDocHlcFields,
  originPolicy,
  type OriginRegistry,
  parseDocId,
  REMOTE_ORIGIN,
  runMigrations,
  sweepDeletedItems,
  SYSTEM_ORIGIN,
  TAB_ORIGIN,
} from '@/model';
import type { DocBroadcast } from './broadcast';
import { deleteOpsAndDocsInTx, raiseMetaHlcInTx } from './deleteHelpers';
import { computeRetryBackoffMs } from './localStore';
import {
  DocNotOpenError,
  type DocRecord,
  emptySyncRecord,
  type LocalStore,
  type PurgedDocWatermark,
  StoreClosedError,
  type StoredOpRecord,
  type StorageProblem,
  type SyncRecord,
  UnknownDocKindError,
} from './types';

/**
 * Yjs document store: load, frame-batched strict `ops` commits, text coalescing,
 * three-step background compaction, `applyRemote`, text guard, and multi-tab sync
 * (ADR-0003 §4 & §11, ADR-0004 §7.3 & §7.8, ARCHITECTURE §6.3 & §7.1–§7.4, B2 §5).
 */

export const TEXT_COALESCE_MAX_MS = 250;
export const ERROR_STATUS_DELAY_MS = 2_000;
export const TEXT_GUARD_MAX_WAIT_MS = 2_000;
export const COMPACTION_OP_THRESHOLD = 50;
export const COMPACTION_IDLE_MS = 10_000;

/**
 * Unload-stash `localStorage` key prefix; a random id per page load follows it
 * (ADR-0003 §11 invariant 11, B1b-fix ruling 15).
 */
export const UNLOAD_STASH_PREFIX = 'nen.unloadStash.v1.';
/** The stash copies ops in queue order and stops before its update bytes pass about 1 MB. */
export const UNLOAD_STASH_MAX_BYTES = 1_000_000;
/**
 * `open()` waits at most this long for the boot recovery transaction, then applies the stashed ops
 * from memory and goes on: `LocalStore` retries a full disk forever, and boot must never hang on it.
 * Compaction, the purge sweep, blob GC and `lastLocalAt` wait for the real commit.
 */
export const UNLOAD_STASH_RECOVERY_WAIT_MS = 2_000;

/** The `Storage` subset the unload stash uses (`window.localStorage` in the app). */
export interface UnloadStashStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface UnloadStashOptions {
  /** `null` turns the stash off (no `localStorage`, or reading it threw). */
  readonly storage: UnloadStashStorage | null;
  /** Key suffix for this page load; a random id when absent. */
  readonly pageId?: string;
  /** Update-byte cap; `UNLOAD_STASH_MAX_BYTES` when absent. */
  readonly maxBytes?: number;
}

export type SaveStatus = 'saved' | 'saving' | 'error';

export interface CommittedEvent {
  readonly docIds: DocId[];
  readonly local: boolean;
}

export interface DocStore extends DocProvider {
  flush(): Promise<void>;
  onBeforeFlush(cb: () => void): Unsubscribe;
  status(): SaveStatus;
  subscribe(cb: () => void): Unsubscribe;
  subscribeCommitted(cb: (e: CommittedEvent) => void): Unsubscribe;
  /**
   * Commits `updateV2` and `mutate(syncRec)` in one `strict` `['ops', 'sync']` transaction,
   * posts `update` and `committed`, emits `committed`, schedules compaction, and resolves.
   * In-memory application to a loaded doc follows FIFO per doc behind `gateRemoteApply` (B2-fix Ruling 1).
   */
  applyRemote(
    docId: DocId | (string & {}),
    updateV2: Uint8Array,
    mutate: (rec: SyncRecord) => SyncRecord,
  ): Promise<void>;
  lastLocalAt(docId: DocId): Promise<HlcTimestamp | null>;
  exportState(docId: DocId | (string & {})): Promise<Uint8Array>;
  gateRemoteApply(gate: (docId: DocId) => boolean): Unsubscribe;
  isOpen(docId: DocId): boolean;
  /**
   * Resolves once no holder has `docId` open: at once when `isOpen(docId)` is `false`, otherwise on
   * the `release()` that drops the last reference (or when the pending `open()` fails). One-shot:
   * a later `open()` needs a new call. Rejects with `StoreClosedError` when the store is destroyed
   * first or already. Lets a purge that met `DocInUseError` retry without polling.
   */
  whenReleased(docId: DocId): Promise<void>;
  compactNow(docId: DocId): Promise<boolean>;
  /**
   * `destroy()` commits what is queued but does not wait for it; `await flush()` first when you
   * need to know it is saved (B2-fix Ruling 7).
   */
  destroy(): void;
  /**
   * Synchronously copies every op not yet committed (the in-flight batch, then the pending queue)
   * into the unload stash (ADR-0003 §11 invariant 11, B1b-fix ruling 15). Call it right after
   * `flush()` on `pagehide` and on hidden: the synchronous part of `flush()` runs the
   * `onBeforeFlush` callbacks and drains the text buffers. It never throws and never changes the
   * save status: a stashed change still counts as unsaved until its `ops` transaction commits.
   */
  stashUncommitted(): void;
  /**
   * Settles after the boot recovery of the unload-stash keys: `true` once every decodable key's ops
   * are committed (or there was nothing to recover), `false` when the recovery transaction failed
   * and the keys stay for the next start. Never rejects. It stays pending while `LocalStore` retries
   * a full disk. Purge, blob GC and sync must not run before it settles with `true`.
   */
  recovered(): Promise<boolean>;
}

export interface CreateDocStoreOptions {
  readonly store: LocalStore;
  readonly scheduler: Scheduler;
  readonly hlc: Hlc;
  readonly clock: Clock;
  readonly broadcast: DocBroadcast;
  readonly origins: OriginRegistry;
  readonly frames?: FrameSource;
  readonly random?: () => number;
  readonly migrations?: MigrationsMap;
  readonly onProblem?: (problem: StorageProblem) => void;
  readonly onCallbackError?: (error: unknown) => void;
  readonly reservedClientIds?: ReadonlySet<number>;
  /** Unload stash and its boot recovery (ADR-0003 §11 invariant 11). Absent: both off. */
  readonly unloadStash?: UnloadStashOptions;
}

interface LoadedDocEntry {
  readonly docId: DocId;
  readonly doc: Y.Doc;
  refCount: number;
  readonly detachUpdateListener: () => void;
}

interface OpeningDocEntry {
  readonly docId: DocId;
  refCount: number;
  readonly queuedTabUpdates: Uint8Array[];
  promise: Promise<Y.Doc>;
}

interface QueuedOp {
  readonly seq: number;
  readonly docId: DocId;
  readonly u: Uint8Array;
  readonly local: boolean;
  readonly userEdit: boolean;
  readonly at: HlcTimestamp;
  readonly queuedAtMono: number;
}

interface TextCoalesceBuffer {
  readonly docId: DocId;
  readonly updates: Uint8Array[];
  at: HlcTimestamp;
  readonly firstQueuedAtMono: number;
  cancelTimer: TimerCancel;
}

interface DeferredDocQueue {
  readonly items: {
    readonly updateV2: Uint8Array;
    readonly origin: typeof REMOTE_ORIGIN | typeof TAB_ORIGIN;
  }[];
  readonly firstQueuedAtMono: number;
  cancelForceTimer: TimerCancel | null;
}

function randomPositiveClientId(avoid: ReadonlySet<number> | undefined): number {
  const buf = new Uint32Array(1);
  for (let i = 0; i < 64; i++) {
    globalThis.crypto.getRandomValues(buf);
    // Yjs clientIDs are positive 31-bit unsigned integers (`1 .. 0x7fff_ffff`).
    const candidate = (buf[0] ?? 1) & 0x7fff_ffff || 1;
    if (!isReservedClientId(candidate, avoid)) {
      return candidate;
    }
  }
  return 1;
}

/** One op read back from an unload-stash value. */
interface StashedOp {
  readonly docId: DocId;
  readonly u: Uint8Array;
  readonly local: boolean;
  readonly userEdit: boolean;
  readonly at: HlcTimestamp;
}

/** A decodable stash key found at boot; `raw` is kept for compare and remove. */
interface FoundStash {
  readonly key: string;
  readonly raw: string;
  readonly ops: readonly StashedOp[];
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x2000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
  }
  return btoa(binary);
}

function base64ToBytes(text: string): Uint8Array | null {
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomPageId(): string {
  const buf = new Uint8Array(8);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Decodes one stash value, all or nothing; `null` leaves the key untouched (invariant 3). */
function decodeUnloadStash(raw: string): StashedOp[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const rec = parsed as { readonly v?: unknown; readonly ops?: unknown };
  if (rec.v !== 1 || !Array.isArray(rec.ops)) {
    return null;
  }
  const out: StashedOp[] = [];
  for (const item of rec.ops as readonly unknown[]) {
    if (typeof item !== 'object' || item === null) {
      return null;
    }
    const op = item as {
      readonly docId?: unknown;
      readonly u?: unknown;
      readonly local?: unknown;
      readonly userEdit?: unknown;
      readonly at?: unknown;
    };
    if (
      !isDocId(op.docId) ||
      typeof op.u !== 'string' ||
      typeof op.local !== 'boolean' ||
      typeof op.userEdit !== 'boolean' ||
      !isHlc(op.at)
    ) {
      return null;
    }
    const u = base64ToBytes(op.u);
    if (u === null) {
      return null;
    }
    try {
      Y.decodeUpdateV2(u);
    } catch {
      return null;
    }
    out.push({
      docId: op.docId,
      u,
      local: op.local,
      userEdit: op.userEdit,
      at: { ms: op.at.ms, counter: op.at.counter },
    });
  }
  return out;
}

/** Every decodable key with the prefix, from any page load. A storage that throws stops the scan. */
function scanUnloadStash(storage: UnloadStashStorage | null): FoundStash[] {
  const found: FoundStash[] = [];
  if (storage === null) {
    return found;
  }
  const keys: string[] = [];
  try {
    const count = storage.length;
    for (let i = 0; i < count; i++) {
      const key = storage.key(i);
      if (key?.startsWith(UNLOAD_STASH_PREFIX) === true) {
        keys.push(key);
      }
    }
  } catch {
    // Security errors or a missing storage: keep the keys listed so far.
  }
  for (const key of keys) {
    let raw: string | null;
    try {
      raw = storage.getItem(key);
    } catch {
      continue;
    }
    if (raw === null) {
      continue;
    }
    const ops = decodeUnloadStash(raw);
    if (ops !== null) {
      found.push({ key, raw, ops });
    }
  }
  return found;
}

/**
 * `meta` key of the local purge watermarks (`PurgedDocsMetaMap`): `purgeLocal` writes them in its
 * purge transaction and the unload-stash recovery reads them (ADR-0003 §11 invariant 11, ruling 16).
 */
export const PURGED_DOCS_META_KEY = 'purge.purgedDocs';

/** Reads a stored `meta['purge.purgedDocs']` value, keeping only well-formed entries. */
export function parsePurgedDocs(raw: unknown): Partial<Record<DocId, PurgedDocWatermark>> {
  const out: Partial<Record<DocId, PurgedDocWatermark>> = {};
  if (typeof raw !== 'object' || raw === null) {
    return out;
  }
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isDocId(key) || typeof value !== 'object' || value === null) {
      continue;
    }
    const entry = value as {
      readonly at?: unknown;
      readonly notebookId?: unknown;
      readonly pageId?: unknown;
    };
    if (!isHlc(entry.at) || typeof entry.notebookId !== 'string' || entry.notebookId.length === 0) {
      continue;
    }
    if (
      entry.pageId !== undefined &&
      (typeof entry.pageId !== 'string' || entry.pageId.length === 0)
    ) {
      continue;
    }
    out[key] = {
      at: { ms: entry.at.ms, counter: entry.at.counter },
      notebookId: entry.notebookId,
      ...(entry.pageId !== undefined ? { pageId: entry.pageId } : {}),
    };
  }
  return out;
}

/** The `meta.notebookId` that a page's stashed updates name, or `null` (as `ensureOrphanPagesByNb`). */
function stashedPageNotebookId(ops: readonly StashedOp[], docId: DocId): string | null {
  const scratch = new Y.Doc({ guid: docId, gc: true });
  try {
    for (const op of ops) {
      if (op.docId === docId) {
        Y.applyUpdateV2(scratch, op.u, LOAD_ORIGIN);
      }
    }
    const raw = scratch.getMap('meta').get('notebookId');
    return typeof raw === 'string' && raw.length > 0 ? raw : null;
  } catch {
    return null;
  } finally {
    scratch.destroy();
  }
}

/**
 * Drops each stashed op whose doc a local purge deleted at or after the op's stamp (ruling 16): a
 * headless pre-purge delta would otherwise resurrect the doc. A `pg:` doc without a watermark of
 * its own (a page created in the stash) takes the `nb:` watermark of the notebook its stashed
 * updates name; those updates are decoded only when the record has an `nb:` entry.
 */
function keepUnpurgedStashOps(
  ops: readonly StashedOp[],
  watermarks: Partial<Record<DocId, PurgedDocWatermark>>,
): StashedOp[] {
  const keys = Object.keys(watermarks);
  if (keys.length === 0) {
    return [...ops];
  }
  const anyNotebook = keys.some((key) => key.startsWith('nb:'));
  const inherited = new Map<DocId, PurgedDocWatermark | null>();
  const watermarkOf = (docId: DocId): PurgedDocWatermark | null => {
    const own = watermarks[docId];
    if (own !== undefined) {
      return own;
    }
    if (!anyNotebook || !docId.startsWith('pg:')) {
      return null;
    }
    const cached = inherited.get(docId);
    if (cached !== undefined) {
      return cached;
    }
    const notebookId = stashedPageNotebookId(ops, docId);
    const fromNotebook =
      notebookId === null ? null : (watermarks[notebookDocId(notebookId)] ?? null);
    inherited.set(docId, fromNotebook);
    return fromNotebook;
  };
  return ops.filter((op) => {
    const w = watermarkOf(op.docId);
    return w === null || compareHlc(op.at, w.at) > 0;
  });
}

export function createDocStore(options: CreateDocStoreOptions): DocStore {
  const { store, scheduler, hlc, clock, broadcast, origins } = options;
  const frames = options.frames ?? createFrameSource();
  const migrations = options.migrations;
  const random = options.random ?? Math.random;

  const statusEmitter = createEmitter();
  const committedEmitter = createEmitter<CommittedEvent>();
  const beforeFlushListeners = new Set<() => void>();
  let runningBeforeFlushPromise: Promise<void> | null = null;

  const loaded = new Map<DocId, LoadedDocEntry>();
  const opening = new Map<DocId, OpeningDocEntry>();
  const readOnlyDocs = new Set<string>();
  const corruptDocs = new Set<string>();

  const textBuffers = new Map<DocId, TextCoalesceBuffer>();
  const pendingOps: QueuedOp[] = [];
  let inFlightBatch: QueuedOp[] | null = null;
  const unsavedAfterClose = new Map<DocId, Uint8Array[]>();

  let nextOpSeq = 1;
  let committedUpToSeq = 0;
  let cancelBatchFrame: Unsubscribe | null = null;
  let cancelCommitRetryTimer: TimerCancel | null = null;
  let commitFailureAttempt = 0;
  let commitFailureStreakReported = false;
  let commitLoopRunning = false;
  let flushRequestCount = 0;
  let cancelErrorWatchdog: TimerCancel | null = null;
  let currentStatus: SaveStatus = 'saved';
  let destroyed = false;
  const isDestroyed = (): boolean => destroyed;
  const isStoreClosed = (): boolean => store.closed;

  interface FlushWaiter {
    readonly targetSeq: number;
    readonly resolve: () => void;
  }
  const flushWaiters = new Set<FlushWaiter>();

  // `whenReleased` waiters per doc, settled when the doc's last holder lets go.
  interface ReleaseWaiter {
    readonly resolve: () => void;
    readonly reject: (error: StoreClosedError) => void;
  }
  const releaseWaiters = new Map<DocId, ReleaseWaiter[]>();

  // Remote serialization queues per docId
  const remoteChains = new Map<DocId, Promise<void>>();

  // Text guard (`gateRemoteApply`) state
  const remoteGates = new Set<(docId: DocId) => boolean>();
  const deferredByDoc = new Map<DocId, DeferredDocQueue>();
  let cancelDeferredFrame: Unsubscribe | null = null;

  // Compaction tracking per docId
  const uncompactedCountEstimate = new Map<DocId, number>();
  const compactionIdleTimers = new Map<DocId, TimerCancel>();
  const compactingDocs = new Set<DocId>();
  const needsRecompact = new Set<DocId>();

  // Unload stash (ADR-0003 §11 invariant 11, B1b-fix ruling 15). WebKit drops an `ops` transaction
  // still open at unload, so `pagehide` and hidden also copy uncommitted ops to `localStorage`.
  const stashStorage = options.unloadStash?.storage ?? null;
  const stashKey = UNLOAD_STASH_PREFIX + (options.unloadStash?.pageId ?? randomPageId());
  const stashMaxBytes = options.unloadStash?.maxBytes ?? UNLOAD_STASH_MAX_BYTES;
  // Highest `seq` in this page's key; the key goes once `committedUpToSeq` reaches it.
  let stashedMaxSeq: number | null = null;
  // Recovered ops not yet committed, per doc: `open()` and `exportState` apply them from memory.
  const pendingStashOps = new Map<DocId, Uint8Array[]>();
  let recoveryPending = false;
  let cancelRecoveryWaitTimer: TimerCancel | null = null;
  let settleRecoveryGate: (() => void) | null = null;

  /**
   * Adds every found op in one `strict` `['ops', 'meta']` transaction and raises the `meta` HLC,
   * then removes each key only if its value is unchanged. On failure the keys stay for the next
   * start (and their ops stay in `pendingStashOps`). Never rejects.
   *
   * The same transaction reads `meta['purge.purgedDocs']` and drops each op stamped no later than
   * its doc's local purge (ruling 16): a dropped op is never stored, broadcast or emitted, does not
   * raise the HLC, and its key is still compare-and-removed, so it is gone for good.
   */
  async function commitRecoveredStash(found: readonly FoundStash[]): Promise<boolean> {
    try {
      const ops = found.flatMap((f) => f.ops);
      let kept: readonly StashedOp[] = [];
      let maxAt: HlcTimestamp | null = null;
      if (ops.length > 0) {
        try {
          const committed = await store.tx(
            ['ops', 'meta'],
            'readwrite',
            async (tx) => {
              // Computed inside the callback: a retried transaction reads the record again.
              const watermarks = parsePurgedDocs(
                await tx.objectStore('meta').get(PURGED_DOCS_META_KEY),
              );
              const keep = keepUnpurgedStashOps(ops, watermarks);
              let keepMaxAt: HlcTimestamp | null = null;
              const opsStore = tx.objectStore('ops');
              for (const op of keep) {
                keepMaxAt = maxHlc(keepMaxAt, op.at);
                await opsStore.add({
                  docId: op.docId,
                  u: op.u,
                  local: op.local,
                  userEdit: op.userEdit,
                  at: op.at,
                });
              }
              await raiseMetaHlcInTx(tx, keepMaxAt);
              return { keep, keepMaxAt };
            },
            { durability: 'strict' },
          );
          kept = committed.keep;
          maxAt = committed.keepMaxAt;
        } catch (err: unknown) {
          const errName =
            typeof err === 'object' && err !== null && 'name' in err
              ? (err as { readonly name?: unknown }).name
              : undefined;
          if (
            !(err instanceof StoreClosedError) &&
            !isStoreClosed() &&
            errName !== 'QuotaExceededError'
          ) {
            try {
              options.onProblem?.({
                code: 'storage.writeFailed',
                docIds: [...new Set(ops.map((op) => op.docId))],
                error: err,
              });
            } catch {
              // Listener errors never block boot.
            }
          }
          return false;
        }
      }

      pendingStashOps.clear();
      if (maxAt !== null) {
        // Kept ops only (ruling 16).
        hlc.observe(maxAt);
      }
      if (stashStorage !== null) {
        for (const f of found) {
          try {
            if (stashStorage.getItem(f.key) === f.raw) {
              stashStorage.removeItem(f.key);
            }
          } catch {
            // A key that stays is recovered again at the next start; replay is idempotent (inv. 6).
          }
        }
      }

      if (!destroyed && kept.length > 0) {
        try {
          const updatesByDoc = new Map<DocId, Uint8Array[]>();
          let anyLocal = false;
          for (const op of kept) {
            anyLocal ||= op.local;
            const list = updatesByDoc.get(op.docId);
            if (list === undefined) {
              updatesByDoc.set(op.docId, [op.u]);
            } else {
              list.push(op.u);
            }
          }
          for (const [docId, updates] of updatesByDoc) {
            const single = updates[0];
            broadcast.post({
              type: 'update',
              docId,
              updateV2:
                updates.length === 1 && single !== undefined ? single : Y.mergeUpdatesV2(updates),
            });
          }
          const docIds = [...updatesByDoc.keys()];
          broadcast.post({ type: 'committed', docIds, local: anyLocal });
          committedEmitter.emit({ docIds, local: anyLocal });
        } catch {
          // Sibling tabs read the recovered ops from `ops` when they next open the doc.
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  // Recover every key with the prefix (any page load's) before any doc opens (ruling 15).
  const foundStashes = scanUnloadStash(stashStorage);
  let recovery: Promise<boolean> = Promise.resolve(true);
  let recoveryGate: Promise<void> = Promise.resolve();
  if (foundStashes.length > 0) {
    for (const found of foundStashes) {
      for (const op of found.ops) {
        // New local edits this session must stamp after every stashed op. An op that ruling 16
        // later drops is stamped no later than its purge, whose transaction raised `meta.hlc` to
        // at least that stamp; the app's clock starts at or above `meta.hlc` (`loadDevice`), so
        // observing such an op never moves it.
        hlc.observe(op.at);
        const list = pendingStashOps.get(op.docId);
        if (list === undefined) {
          pendingStashOps.set(op.docId, [op.u]);
        } else {
          list.push(op.u);
        }
      }
    }
    recoveryPending = true;
    recovery = commitRecoveredStash(foundStashes).finally(() => {
      recoveryPending = false;
    });
    recoveryGate = new Promise<void>((resolve) => {
      const settle = (): void => {
        if (settleRecoveryGate === null) {
          return;
        }
        settleRecoveryGate = null;
        if (cancelRecoveryWaitTimer !== null) {
          const cancel = cancelRecoveryWaitTimer;
          cancelRecoveryWaitTimer = null;
          cancel();
        }
        resolve();
      };
      settleRecoveryGate = settle;
      cancelRecoveryWaitTimer = scheduleClockTimer(clock, UNLOAD_STASH_RECOVERY_WAIT_MS, () => {
        cancelRecoveryWaitTimer = null;
        settle();
      });
      void recovery.then(settle);
    });
  }

  function clearCommittedStash(): void {
    if (stashStorage === null || stashedMaxSeq === null || committedUpToSeq < stashedMaxSeq) {
      return;
    }
    stashedMaxSeq = null;
    try {
      stashStorage.removeItem(stashKey);
    } catch {
      // A key that stays is recovered again at the next start; replay is idempotent (inv. 6).
    }
  }

  function isDocReadOnlyInternal(docId: string): boolean {
    return (
      store.closed || store.versionChanged || readOnlyDocs.has(docId) || corruptDocs.has(docId)
    );
  }

  function earliestWaitingMono(): number | null {
    let earliest: number | null = null;
    if (inFlightBatch !== null) {
      for (const op of inFlightBatch) {
        if (earliest === null || op.queuedAtMono < earliest) {
          earliest = op.queuedAtMono;
        }
      }
    }
    for (const op of pendingOps) {
      if (earliest === null || op.queuedAtMono < earliest) {
        earliest = op.queuedAtMono;
      }
    }
    for (const buf of textBuffers.values()) {
      if (earliest === null || buf.firstQueuedAtMono < earliest) {
        earliest = buf.firstQueuedAtMono;
      }
    }
    return earliest;
  }

  function updateStatusAndWatchdog(): void {
    if (cancelErrorWatchdog !== null) {
      const c = cancelErrorWatchdog;
      cancelErrorWatchdog = null;
      c();
    }

    const earliest = earliestWaitingMono();
    let next: SaveStatus;

    if (earliest === null) {
      next = unsavedAfterClose.size > 0 ? 'error' : 'saved';
    } else {
      const nowMono = monotonicNow(clock);
      const waited = nowMono - earliest;
      if (waited >= ERROR_STATUS_DELAY_MS) {
        next = 'error';
      } else {
        next = 'saving';
        const remaining = ERROR_STATUS_DELAY_MS - waited;
        cancelErrorWatchdog = scheduleClockTimer(clock, remaining, () => {
          cancelErrorWatchdog = null;
          updateStatusAndWatchdog();
        });
      }
    }

    if (next !== currentStatus) {
      currentStatus = next;
      statusEmitter.emit();
    }
  }

  function settleFlushWaiters(): void {
    for (const waiter of [...flushWaiters]) {
      if (
        committedUpToSeq >= waiter.targetSeq ||
        (pendingOps.length === 0 && inFlightBatch === null && textBuffers.size === 0)
      ) {
        flushWaiters.delete(waiter);
        waiter.resolve();
      }
    }
  }

  function docHasPendingLocalMemoryWork(docId: DocId): boolean {
    if (textBuffers.has(docId)) {
      return true;
    }
    if (pendingOps.some((op) => op.docId === docId)) {
      return true;
    }
    if (inFlightBatch?.some((op) => op.docId === docId)) {
      return true;
    }
    const deferred = deferredByDoc.get(docId);
    if (deferred !== undefined && deferred.items.length > 0) {
      return true;
    }
    return false;
  }

  function isDocOpenInternal(docId: DocId): boolean {
    const entry = loaded.get(docId);
    if (entry !== undefined && entry.refCount > 0) {
      return true;
    }
    const openEntry = opening.get(docId);
    return openEntry !== undefined && openEntry.refCount > 0;
  }

  function settleReleaseWaiters(docId: DocId): void {
    const waiters = releaseWaiters.get(docId);
    if (waiters === undefined || isDocOpenInternal(docId)) {
      return;
    }
    releaseWaiters.delete(docId);
    for (const waiter of waiters) {
      waiter.resolve();
    }
  }

  function maybeUnloadZeroRefDoc(docId: DocId): void {
    const entry = loaded.get(docId);
    if (entry === undefined || entry.refCount > 0) {
      return;
    }
    if (isStoreClosed() || docHasPendingLocalMemoryWork(docId)) {
      return;
    }
    loaded.delete(docId);
    entry.detachUpdateListener();
    entry.doc.destroy();
  }

  function checkSchemaReadOnlyAfterApply(docId: DocId, doc: Y.Doc): void {
    const parsed = parseDocId(docId);
    if (parsed === null) {
      return;
    }
    const meta = doc.getMap('meta');
    if (!meta.has('schema')) {
      return;
    }
    const rawSchema = meta.get('schema');
    const targetSchema = migrations?.[parsed.kind]?.targetSchema ?? CURRENT_SCHEMA[parsed.kind];
    if (
      typeof rawSchema !== 'number' ||
      !Number.isInteger(rawSchema) ||
      rawSchema < 1 ||
      rawSchema > targetSchema
    ) {
      readOnlyDocs.add(docId);
    }
  }

  function markDocCorruptAndReadOnly(docId: DocId, reason: string): void {
    corruptDocs.add(docId);
    readOnlyDocs.add(docId);
    const idleTimer = compactionIdleTimers.get(docId);
    if (idleTimer !== undefined) {
      idleTimer();
      compactionIdleTimers.delete(docId);
    }
    try {
      options.onProblem?.({
        code: 'storage.corruptDoc',
        docId,
        reason,
      });
    } catch {
      // Problem listener errors never interrupt apply queues.
    }
  }

  function applyExternalUpdateInMemory(
    docId: DocId,
    updateV2: Uint8Array,
    origin: typeof REMOTE_ORIGIN | typeof TAB_ORIGIN,
  ): void {
    const entry = loaded.get(docId);
    if (entry === undefined) {
      return;
    }
    try {
      Y.applyUpdateV2(entry.doc, updateV2, origin);
      observeDocHlcFields(entry.doc, hlc);
      checkSchemaReadOnlyAfterApply(docId, entry.doc);
    } catch (err: unknown) {
      markDocCorruptAndReadOnly(
        docId,
        err instanceof Error ? err.message : 'Failed to decode incoming Yjs V2 update.',
      );
    }
    maybeUnloadZeroRefDoc(docId);
  }

  function isDocGuarded(docId: DocId): boolean {
    if (remoteGates.size === 0 || !loaded.has(docId)) {
      return false;
    }
    for (const gate of remoteGates) {
      try {
        if (gate(docId)) {
          return true;
        }
      } catch (err: unknown) {
        options.onCallbackError?.(err);
      }
    }
    return false;
  }

  function drainDeferredQueueForDoc(docId: DocId): void {
    const queue = deferredByDoc.get(docId);
    if (queue === undefined) {
      return;
    }
    queue.cancelForceTimer?.();
    queue.cancelForceTimer = null;

    if (!loaded.has(docId)) {
      deferredByDoc.delete(docId);
      return;
    }

    while (queue.items.length > 0) {
      if (!loaded.has(docId)) {
        break;
      }
      const head = queue.items.shift();
      if (head === undefined) {
        break;
      }
      applyExternalUpdateInMemory(docId, head.updateV2, head.origin);
    }

    if (queue.items.length === 0 || !loaded.has(docId)) {
      deferredByDoc.delete(docId);
      maybeUnloadZeroRefDoc(docId);
    }
  }

  function flushReadyDeferredUpdates(): void {
    const nowMono = monotonicNow(clock);
    for (const [docId, queue] of [...deferredByDoc.entries()]) {
      if (!loaded.has(docId)) {
        queue.cancelForceTimer?.();
        queue.cancelForceTimer = null;
        deferredByDoc.delete(docId);
        continue;
      }

      const expired = nowMono - queue.firstQueuedAtMono >= TEXT_GUARD_MAX_WAIT_MS;
      if (!isDocGuarded(docId) || expired) {
        drainDeferredQueueForDoc(docId);
      }
    }

    if (deferredByDoc.size > 0 && cancelDeferredFrame === null && !destroyed) {
      cancelDeferredFrame = frames.request(() => {
        cancelDeferredFrame = null;
        flushReadyDeferredUpdates();
      });
    }
  }

  function enqueueOrApplyInMemory(
    docId: DocId,
    updateV2: Uint8Array,
    origin: typeof REMOTE_ORIGIN | typeof TAB_ORIGIN,
  ): void {
    if (destroyed || !loaded.has(docId)) {
      return;
    }

    // Drain ready queued items first so a new update NEVER applies ahead of already-queued items!
    const existingQueue = deferredByDoc.get(docId);
    if (existingQueue !== undefined) {
      const expired =
        monotonicNow(clock) - existingQueue.firstQueuedAtMono >= TEXT_GUARD_MAX_WAIT_MS;
      if (!isDocGuarded(docId) || expired) {
        drainDeferredQueueForDoc(docId);
      }
    }

    if (!loaded.has(docId)) {
      return;
    }

    const stillQueued = deferredByDoc.get(docId);
    if (stillQueued === undefined && !isDocGuarded(docId)) {
      applyExternalUpdateInMemory(docId, updateV2, origin);
      return;
    }

    const copy = new Uint8Array(updateV2);
    if (stillQueued !== undefined) {
      stillQueued.items.push({ updateV2: copy, origin });
    } else {
      const queue: DeferredDocQueue = {
        items: [{ updateV2: copy, origin }],
        firstQueuedAtMono: monotonicNow(clock),
        cancelForceTimer: null,
      };
      queue.cancelForceTimer = scheduleClockTimer(clock, TEXT_GUARD_MAX_WAIT_MS, () => {
        queue.cancelForceTimer = null;
        flushReadyDeferredUpdates();
      });
      deferredByDoc.set(docId, queue);
    }

    if (cancelDeferredFrame === null && !isDestroyed()) {
      cancelDeferredFrame = frames.request(() => {
        cancelDeferredFrame = null;
        flushReadyDeferredUpdates();
      });
    }
  }

  function scheduleCompactionCheck(docId: DocId, addedCount: number): void {
    if (destroyed || parseDocId(docId) === null || isDocReadOnlyInternal(docId)) {
      return;
    }

    const prevCount = uncompactedCountEstimate.get(docId) ?? 0;
    const nextCount = prevCount + addedCount;
    uncompactedCountEstimate.set(docId, nextCount);

    const existingIdle = compactionIdleTimers.get(docId);
    if (existingIdle !== undefined) {
      existingIdle();
      compactionIdleTimers.delete(docId);
    }

    if (nextCount >= COMPACTION_OP_THRESHOLD) {
      void triggerCompaction(docId);
      return;
    }

    const cancelIdle = scheduleClockTimer(clock, COMPACTION_IDLE_MS, () => {
      compactionIdleTimers.delete(docId);
      void triggerCompaction(docId);
    });
    compactionIdleTimers.set(docId, cancelIdle);
  }

  async function runSingleCompaction(docId: DocId): Promise<boolean> {
    if (recoveryPending) {
      // Never compact before the unload-stash recovery commits (ruling 15).
      await recovery;
    }
    const parsed = parseDocId(docId);
    if (destroyed || parsed === null || isDocReadOnlyInternal(docId) || corruptDocs.has(docId)) {
      return false;
    }

    // Step 1: one readonly transaction reading `docs[docId]` and all `ops` up to `maxOpId`.
    let step1: {
      readonly existingDoc: DocRecord | undefined;
      readonly ops: StoredOpRecord[];
    };
    try {
      step1 = await store.tx(['docs', 'ops'], 'readonly', async (tx) => {
        const existingDoc = await tx.objectStore('docs').get(docId);
        const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
        const rawOps = await tx.objectStore('ops').index('byDoc').getAll(range);
        return {
          existingDoc,
          ops: rawOps as StoredOpRecord[],
        };
      });
    } catch {
      return false;
    }

    if (step1.ops.length === 0) {
      uncompactedCountEstimate.set(docId, 0);
      return false;
    }

    const firstOp = step1.ops[0];
    const lastOp = step1.ops[step1.ops.length - 1];
    if (firstOp === undefined || lastOp === undefined) {
      return false;
    }
    const expectedThroughOpId = step1.existingDoc?.throughOpId;
    const minOpId = firstOp.id;
    const maxOpId = lastOp.id;

    let maxBatchAt: HlcTimestamp | null = null;
    let maxLocalOpIdInBatch: number | null = null;
    let maxUserEditAtInBatch: HlcTimestamp | null = null;

    for (const op of step1.ops) {
      if (isHlc(op.at)) {
        maxBatchAt = maxHlc(maxBatchAt, op.at);
      }
      if (op.local) {
        if (maxLocalOpIdInBatch === null || op.id > maxLocalOpIdInBatch) {
          maxLocalOpIdInBatch = op.id;
        }
      }
      if (op.userEdit && isHlc(op.at)) {
        maxUserEditAtInBatch = maxHlc(maxUserEditAtInBatch, op.at);
      }
    }

    // Step 2: yieldable merge on a scratch `Y.Doc({ gc: true })` in `compaction`-lane slices.
    const scratch = new Y.Doc({ guid: docId, gc: true });
    let appliedExisting = step1.existingDoc === undefined;
    let opCursor = 0;
    const mergeState: {
      encodedState: Uint8Array | null;
      encodedSv: Uint8Array | null;
      computedSchema: number;
      failedCorrupt: boolean;
      foundReadOnlySchema: boolean;
    } = {
      encodedState: null,
      encodedSv: null,
      computedSchema: CURRENT_SCHEMA[parsed.kind],
      failedCorrupt: false,
      foundReadOnlySchema: false,
    };

    try {
      await scheduler.enqueue({
        lane: 'compaction',
        label: 'docstore.compact',
        run(deadline): boolean {
          if (isDestroyed() || isDocReadOnlyInternal(docId) || corruptDocs.has(docId)) {
            return false;
          }

          if (!appliedExisting && step1.existingDoc !== undefined) {
            try {
              Y.applyUpdateV2(scratch, step1.existingDoc.state, LOAD_ORIGIN);
              appliedExisting = true;
            } catch (err: unknown) {
              mergeState.failedCorrupt = true;
              corruptDocs.add(docId);
              readOnlyDocs.add(docId);
              options.onProblem?.({
                code: 'storage.corruptDoc',
                docId,
                reason: err instanceof Error ? err.message : 'Corrupt stored docs state.',
              });
              return false;
            }
          }

          while (opCursor < step1.ops.length) {
            const op = step1.ops[opCursor];
            if (op === undefined) break;
            try {
              Y.applyUpdateV2(scratch, op.u, LOAD_ORIGIN);
            } catch (err: unknown) {
              mergeState.failedCorrupt = true;
              corruptDocs.add(docId);
              readOnlyDocs.add(docId);
              options.onProblem?.({
                code: 'storage.corruptDoc',
                docId,
                reason: err instanceof Error ? err.message : 'Corrupt stored op update.',
              });
              return false;
            }
            opCursor += 1;
            if (opCursor < step1.ops.length && deadline.timeRemaining() <= 0) {
              return true;
            }
          }

          const meta = scratch.getMap('meta');
          if (meta.has('schema')) {
            const rawSchema = meta.get('schema');
            const targetSchema =
              migrations?.[parsed.kind]?.targetSchema ?? CURRENT_SCHEMA[parsed.kind];
            if (
              typeof rawSchema !== 'number' ||
              !Number.isInteger(rawSchema) ||
              rawSchema < 1 ||
              rawSchema > targetSchema
            ) {
              mergeState.foundReadOnlySchema = true;
              readOnlyDocs.add(docId);
              return false;
            }
            mergeState.computedSchema = rawSchema;
          }

          mergeState.encodedState = Y.encodeStateAsUpdateV2(scratch);
          mergeState.encodedSv = Y.encodeStateVector(scratch);
          return false;
        },
      });
    } finally {
      scratch.destroy();
    }

    if (
      isDestroyed() ||
      mergeState.failedCorrupt ||
      mergeState.foundReadOnlySchema ||
      mergeState.encodedState === null ||
      mergeState.encodedSv === null ||
      isDocReadOnlyInternal(docId)
    ) {
      return false;
    }

    // Pre-Step 3: raise `meta.hlc` to the batch's newest `at` in a `strict` transaction before deleting ops.
    if (maxBatchAt !== null) {
      try {
        await store.tx(
          ['meta'],
          'readwrite',
          async (tx) => {
            await raiseMetaHlcInTx(tx, maxBatchAt);
          },
          { durability: 'strict' },
        );
      } catch {
        return false;
      }
    }

    const finalState: Uint8Array = mergeState.encodedState;
    const finalSv: Uint8Array = mergeState.encodedSv;
    const finalSchema: number = mergeState.computedSchema;

    // Step 3: short `strict` commit on `['docs', 'ops', 'sync']` with `throughOpId` + `minOpId` guards (D2, D10).
    const commitState = { committed: false, conflicted: false };

    try {
      await store.tx(
        ['docs', 'ops', 'sync'],
        'readwrite',
        async (tx) => {
          if (isDocReadOnlyInternal(docId) || corruptDocs.has(docId)) {
            return;
          }

          const currentDoc = await tx.objectStore('docs').get(docId);
          const lowestKey = await tx.objectStore('ops').getKey(minOpId);

          if (currentDoc?.throughOpId !== expectedThroughOpId || lowestKey === undefined) {
            // Concurrent sibling compaction or purge modified the range since Step 1; abort safely and reschedule.
            commitState.conflicted = true;
            return;
          }

          const nextDocRecord: DocRecord = {
            docId,
            kind: parsed.kind,
            state: finalState,
            sv: finalSv,
            schema: finalSchema,
            bytes: finalState.byteLength,
            compactedAt: clock.now(),
            throughOpId: maxOpId,
          };

          await deleteOpsAndDocsInTx(tx, {
            reason: 'compaction',
            docRecord: nextDocRecord,
            maxOpId,
          });

          if (maxLocalOpIdInBatch !== null || maxUserEditAtInBatch !== null) {
            const syncStore = tx.objectStore('sync');
            const existingSync = (await syncStore.get(docId)) ?? emptySyncRecord(docId);
            const nextCompactedLocalThrough =
              maxLocalOpIdInBatch !== null
                ? Math.max(existingSync.compactedLocalThrough, maxLocalOpIdInBatch)
                : existingSync.compactedLocalThrough;
            const nextLastLocalAt =
              maxUserEditAtInBatch !== null
                ? maxHlc(existingSync.lastLocalAt, maxUserEditAtInBatch)
                : existingSync.lastLocalAt;

            await syncStore.put({
              ...existingSync,
              compactedLocalThrough: nextCompactedLocalThrough,
              lastLocalAt: nextLastLocalAt,
            });
          }

          commitState.committed = true;
        },
        { durability: 'strict' },
      );
    } catch {
      return false;
    }

    if (commitState.conflicted) {
      needsRecompact.add(docId);
      return false;
    }

    if (commitState.committed) {
      const prevEst = uncompactedCountEstimate.get(docId) ?? 0;
      uncompactedCountEstimate.set(docId, Math.max(0, prevEst - step1.ops.length));
    }

    return commitState.committed;
  }

  async function triggerCompaction(docId: DocId): Promise<boolean> {
    if (compactingDocs.has(docId)) {
      needsRecompact.add(docId);
      return false;
    }
    compactingDocs.add(docId);
    let anyCommitted = false;
    try {
      for (;;) {
        needsRecompact.delete(docId);
        const didCompact = await runSingleCompaction(docId);
        if (didCompact) {
          anyCommitted = true;
        }
        if (!needsRecompact.has(docId) || destroyed) {
          break;
        }
      }
    } catch {
      // Background compaction never rejects (B2-fix Ruling 2).
      return false;
    } finally {
      compactingDocs.delete(docId);
    }
    return anyCommitted;
  }

  function stashOpsOnClosedStore(extraBatch?: readonly QueuedOp[]): void {
    if (extraBatch !== undefined) {
      for (const op of extraBatch) {
        let list = unsavedAfterClose.get(op.docId);
        if (list === undefined) {
          list = [];
          unsavedAfterClose.set(op.docId, list);
        }
        list.push(op.u);
      }
    }
    for (const op of pendingOps.splice(0, pendingOps.length)) {
      let list = unsavedAfterClose.get(op.docId);
      if (list === undefined) {
        list = [];
        unsavedAfterClose.set(op.docId, list);
      }
      list.push(op.u);
    }
  }

  function scheduleBatchCommit(): void {
    if (commitLoopRunning || cancelCommitRetryTimer !== null || pendingOps.length === 0) {
      return;
    }
    if (isStoreClosed()) {
      stashOpsOnClosedStore();
      updateStatusAndWatchdog();
      settleFlushWaiters();
      return;
    }
    if (destroyed) {
      void runCommitLoop();
      return;
    }
    cancelBatchFrame ??= frames.request(() => {
      cancelBatchFrame = null;
      void runCommitLoop();
    });
  }

  function drainSingleTextBuffer(docId: DocId): void {
    const buf = textBuffers.get(docId);
    if (buf === undefined) {
      return;
    }
    textBuffers.delete(docId);
    buf.cancelTimer();

    const firstUpdate = buf.updates[0];
    const merged =
      buf.updates.length === 1 && firstUpdate !== undefined
        ? firstUpdate
        : Y.mergeUpdatesV2(buf.updates);
    pendingOps.push({
      seq: nextOpSeq++,
      docId,
      u: merged,
      local: true,
      userEdit: true,
      at: buf.at,
      queuedAtMono: buf.firstQueuedAtMono,
    });
    updateStatusAndWatchdog();
    scheduleBatchCommit();
  }

  function drainAllTextBuffers(): void {
    for (const docId of [...textBuffers.keys()]) {
      drainSingleTextBuffer(docId);
    }
  }

  async function runCommitLoop(): Promise<void> {
    if (commitLoopRunning) {
      return;
    }
    if (cancelCommitRetryTimer !== null) {
      const cancelRetry = cancelCommitRetryTimer;
      cancelCommitRetryTimer = null;
      cancelRetry();
    }
    if (isStoreClosed()) {
      stashOpsOnClosedStore();
      updateStatusAndWatchdog();
      settleFlushWaiters();
      return;
    }
    commitLoopRunning = true;

    try {
      while (pendingOps.length > 0) {
        if (isStoreClosed()) {
          stashOpsOnClosedStore();
          break;
        }

        const flushRequestsAtAttemptStart = flushRequestCount;
        const batch = pendingOps.splice(0, pendingOps.length);
        inFlightBatch = batch;
        updateStatusAndWatchdog();

        try {
          await store.tx(
            ['ops'],
            'readwrite',
            async (tx) => {
              const opsStore = tx.objectStore('ops');
              for (const op of batch) {
                await opsStore.add({
                  docId: op.docId,
                  u: op.u,
                  local: op.local,
                  userEdit: op.userEdit,
                  at: op.at,
                });
              }
            },
            { durability: 'strict' },
          );
        } catch (err: unknown) {
          if (err instanceof StoreClosedError || isStoreClosed()) {
            // Preserve unsaved updates in memory so `exportState` (D7) keeps every stroke.
            stashOpsOnClosedStore(batch);
            inFlightBatch = null;
            updateStatusAndWatchdog();
            settleFlushWaiters();
            return;
          }

          // Non-transient error escaped `LocalStore.tx`: never rethrow or drop data (B2-fix Ruling 2).
          pendingOps.unshift(...batch);
          inFlightBatch = null;

          const errName =
            typeof err === 'object' && err !== null && 'name' in err
              ? (err as { readonly name?: unknown }).name
              : undefined;
          if (!commitFailureStreakReported && errName !== 'QuotaExceededError') {
            commitFailureStreakReported = true;
            const failedDocIds = [...new Set(batch.map((op) => op.docId))];
            try {
              options.onProblem?.({
                code: 'storage.writeFailed',
                docIds: failedDocIds,
                error: err,
              });
            } catch {
              // Listener errors never block commit recovery.
            }
          }

          // Honor a flush received during this attempt once. Existing waiters do not bypass backoff.
          if (flushRequestCount !== flushRequestsAtAttemptStart) {
            continue;
          }

          const delay = computeRetryBackoffMs(commitFailureAttempt++, random());
          cancelCommitRetryTimer = scheduleClockTimer(clock, delay, () => {
            cancelCommitRetryTimer = null;
            void runCommitLoop();
          });
          updateStatusAndWatchdog();
          return;
        }

        commitFailureAttempt = 0;
        commitFailureStreakReported = false;

        const maxSeqInBatch = batch[batch.length - 1]?.seq ?? committedUpToSeq;
        committedUpToSeq = Math.max(committedUpToSeq, maxSeqInBatch);
        inFlightBatch = null;
        clearCommittedStash();

        // Group updates per docId in order, post `update`, then `committed` (B2 §5).
        const updatesByDoc = new Map<DocId, Uint8Array[]>();
        const countByDoc = new Map<DocId, number>();
        let anyLocal = false;

        for (const op of batch) {
          if (op.local) {
            anyLocal = true;
          }
          countByDoc.set(op.docId, (countByDoc.get(op.docId) ?? 0) + 1);
          let arr = updatesByDoc.get(op.docId);
          if (arr === undefined) {
            arr = [];
            updatesByDoc.set(op.docId, arr);
          }
          arr.push(op.u);
        }

        const uniqueDocIds = [...updatesByDoc.keys()];
        for (const [docId, updates] of updatesByDoc) {
          const single = updates[0];
          const merged =
            updates.length === 1 && single !== undefined ? single : Y.mergeUpdatesV2(updates);
          broadcast.post({
            type: 'update',
            docId,
            updateV2: merged,
          });
        }
        broadcast.post({
          type: 'committed',
          docIds: uniqueDocIds,
          local: anyLocal,
        });

        committedEmitter.emit({
          docIds: uniqueDocIds,
          local: anyLocal,
        });

        for (const [docId, count] of countByDoc) {
          scheduleCompactionCheck(docId, count);
          maybeUnloadZeroRefDoc(docId);
        }

        updateStatusAndWatchdog();
        settleFlushWaiters();
      }
    } catch {
      // Defensive outer guard: `runCommitLoop` never ends in an unhandled rejection (B2-fix Ruling 2).
    } finally {
      commitLoopRunning = false;
      if (isStoreClosed() && pendingOps.length > 0) {
        stashOpsOnClosedStore();
      }
      updateStatusAndWatchdog();
      settleFlushWaiters();
    }
  }

  function attachPersistenceToDoc(docId: DocId, doc: Y.Doc): () => void {
    const onUpdateV2 = (update: Uint8Array, origin: unknown): void => {
      const kind = origins.classify(origin);
      const policy = originPolicy(kind);
      if (!policy.persist) {
        return;
      }

      if (isDocReadOnlyInternal(docId)) {
        options.onProblem?.({ code: 'storage.readOnlyWrite', docId });
        return;
      }

      const at = hlc.now();
      const nowMono = monotonicNow(clock);
      const copy = new Uint8Array(update);

      if (kind === 'text') {
        const existingBuf = textBuffers.get(docId);
        if (existingBuf !== undefined) {
          existingBuf.updates.push(copy);
          existingBuf.at = at;
        } else {
          const cancelTimer = scheduleClockTimer(clock, TEXT_COALESCE_MAX_MS, () => {
            drainSingleTextBuffer(docId);
          });
          textBuffers.set(docId, {
            docId,
            updates: [copy],
            at,
            firstQueuedAtMono: nowMono,
            cancelTimer,
          });
        }
        updateStatusAndWatchdog();
        return;
      }

      // Non-text edit on the same doc drains any earlier coalesced text first to preserve causal op order.
      if (textBuffers.has(docId)) {
        drainSingleTextBuffer(docId);
      }

      pendingOps.push({
        seq: nextOpSeq++,
        docId,
        u: copy,
        local: policy.local,
        userEdit: policy.userEdit,
        at,
        queuedAtMono: nowMono,
      });
      updateStatusAndWatchdog();
      scheduleBatchCommit();
    };

    doc.on('updateV2', onUpdateV2);
    return () => {
      doc.off('updateV2', onUpdateV2);
    };
  }

  function scheduleSweepDeletedItemsForPage(docId: `pg:${string}`, doc: Y.Doc): void {
    void scheduler
      .enqueue({
        lane: 'compaction',
        label: 'docstore.sweepDeletedItems',
        run(): boolean {
          if (
            isDestroyed() ||
            !loaded.has(docId) ||
            isDocReadOnlyInternal(docId) ||
            docHasPendingLocalMemoryWork(docId)
          ) {
            return false;
          }
          // Verify asynchronously that no unuploaded local ops exist before sweeping hard deletes.
          void (async () => {
            try {
              if (recoveryPending) {
                // Recovered ops must be in `ops` before the un-uploaded check (ruling 15).
                await recovery;
              }
              const hasUnuploaded = await store.tx(['ops', 'sync'], 'readonly', async (tx) => {
                const syncRec = await tx.objectStore('sync').get(docId);
                const uploadedOpId = syncRec?.uploadedOpId ?? 0;
                const compactedLocalThrough = syncRec?.compactedLocalThrough ?? 0;
                if (compactedLocalThrough > uploadedOpId) {
                  return true;
                }
                const range = IDBKeyRange.bound(
                  [docId, uploadedOpId + 1],
                  [docId, Number.MAX_SAFE_INTEGER],
                );
                const opsAfter = await tx.objectStore('ops').index('byDoc').getAll(range);
                return opsAfter.some((op) => op.local);
              });

              if (
                !hasUnuploaded &&
                !isDestroyed() &&
                loaded.get(docId)?.doc === doc &&
                !isDocReadOnlyInternal(docId) &&
                !docHasPendingLocalMemoryWork(docId)
              ) {
                sweepDeletedItems(doc, clock.now(), SYSTEM_ORIGIN);
              }
            } catch {
              // Best-effort background cleanup; never fails open.
            }
          })();
          return false;
        },
      })
      .catch(() => {
        /* aborted or closed */
      });
  }

  // Flush automatically on `LocalStore` `versionchange` before the connection closes (B2 §4).
  const unsubVersionChange = store.onVersionChange(async () => {
    await flushInternal();
  });

  // Subscribe to sibling-tab broadcast messages (`update` & `committed`).
  const unsubBroadcast = broadcast.subscribe((msg) => {
    if (destroyed) {
      return;
    }
    if (msg.type === 'committed') {
      committedEmitter.emit({
        docIds: [...msg.docIds],
        local: msg.local,
      });
      return;
    }

    const openingEntry = opening.get(msg.docId);
    if (openingEntry !== undefined) {
      openingEntry.queuedTabUpdates.push(new Uint8Array(msg.updateV2));
      return;
    }

    if (loaded.has(msg.docId)) {
      enqueueOrApplyInMemory(msg.docId, msg.updateV2, TAB_ORIGIN);
    }
  });

  // One `compaction`-lane task per session to check leftover stored ops on unloaded docs (B2 §5, B2-fix Ruling 5).
  let cancelBootScanTimer: TimerCancel | null = scheduleClockTimer(clock, 1, () => {
    cancelBootScanTimer = null;
    if (isDestroyed() || isStoreClosed()) {
      return;
    }
    void scheduler
      .enqueue({
        lane: 'compaction',
        label: 'docstore.bootCompactionScan',
        run(): boolean {
          if (isDestroyed() || isStoreClosed()) {
            return false;
          }
          void (async () => {
            try {
              if (recoveryPending) {
                // Count stored ops only after the unload-stash recovery commits (ruling 15).
                await recovery;
                if (isDestroyed() || isStoreClosed()) {
                  return;
                }
              }
              const candidateDocIds = await store.tx(['ops'], 'readonly', async (tx) => {
                const found: DocId[] = [];
                const byDoc = tx.objectStore('ops').index('byDoc');
                let cursor = await byDoc.openKeyCursor(null, 'nextunique');
                while (cursor !== null) {
                  const rawDocId = cursor.key[0];
                  const parsed = parseDocId(rawDocId);
                  if (parsed !== null) {
                    found.push(parsed.docId);
                  }
                  cursor = await cursor.continue([rawDocId, Number.MAX_VALUE]);
                }
                return found;
              });

              for (const docId of candidateDocIds) {
                if (isDestroyed() || isStoreClosed()) {
                  return;
                }
                await scheduler.enqueue({
                  lane: 'compaction',
                  label: 'docstore.bootCompactionCheck',
                  run(): boolean {
                    return false;
                  },
                });
                if (
                  isDestroyed() ||
                  isStoreClosed() ||
                  isDocReadOnlyInternal(docId) ||
                  corruptDocs.has(docId) ||
                  uncompactedCountEstimate.has(docId)
                ) {
                  continue;
                }
                const count = await store.tx(['ops'], 'readonly', async (tx) => {
                  const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
                  return tx.objectStore('ops').index('byDoc').count(range);
                });
                if (
                  count > 0 &&
                  !isDestroyed() &&
                  !isStoreClosed() &&
                  !uncompactedCountEstimate.has(docId)
                ) {
                  uncompactedCountEstimate.set(docId, count);
                  scheduleCompactionCheck(docId, 0);
                }
              }
            } catch {
              // Best-effort startup check; closed/aborted store never rejects.
            }
          })();
          return false;
        },
      })
      .catch(() => {
        /* aborted or closed */
      });
  });

  async function flushInternal(): Promise<void> {
    drainAllTextBuffers();
    if (cancelBatchFrame !== null) {
      const cancel = cancelBatchFrame;
      cancelBatchFrame = null;
      cancel();
    }
    if (cancelCommitRetryTimer !== null) {
      const cancelRetry = cancelCommitRetryTimer;
      cancelCommitRetryTimer = null;
      cancelRetry();
    }
    if (isStoreClosed()) {
      if (pendingOps.length > 0) {
        stashOpsOnClosedStore();
        updateStatusAndWatchdog();
      }
      settleFlushWaiters();
      return;
    }
    if (commitLoopRunning) {
      flushRequestCount += 1;
    } else if (pendingOps.length > 0) {
      void runCommitLoop();
    }
    if (pendingOps.length === 0 && inFlightBatch === null) {
      return;
    }
    const targetSeq = nextOpSeq - 1;
    if (committedUpToSeq >= targetSeq || store.closed) {
      return;
    }
    await new Promise<void>((resolve) => {
      flushWaiters.add({ targetSeq, resolve });
    });
  }

  return {
    async open(id: DocId): Promise<Y.Doc> {
      if (destroyed) {
        throw new StoreClosedError('DocStore has been destroyed.');
      }
      const parsed = parseDocId(id);
      if (parsed === null) {
        throw new UnknownDocKindError(id);
      }

      const existingLoaded = loaded.get(id);
      if (existingLoaded !== undefined) {
        existingLoaded.refCount += 1;
        return existingLoaded.doc;
      }

      const existingOpening = opening.get(id);
      if (existingOpening !== undefined) {
        existingOpening.refCount += 1;
        return existingOpening.promise;
      }

      const openState: OpeningDocEntry = {
        docId: id,
        refCount: 1,
        queuedTabUpdates: [],
        promise: Promise.resolve(null as unknown as Y.Doc),
      };

      openState.promise = (async () => {
        try {
          if (recoveryPending) {
            // Unload-stash recovery first (ruling 15), bounded so a full disk never blocks boot.
            await recoveryGate;
          }
          // Stashed ops still uncommitted after the bounded wait apply from memory below; a
          // duplicate of a stored op is harmless (invariant 6).
          const stashedForDoc = [...(pendingStashOps.get(id) ?? [])];
          const stored = await store.tx(['docs', 'ops'], 'readonly', async (tx) => {
            const docRec = await tx.objectStore('docs').get(id);
            const range = IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);
            const opRecs = await tx.objectStore('ops').index('byDoc').getAll(range);
            return { docRec, opRecs };
          });

          const doc = new Y.Doc({ guid: id, gc: true });
          if (isReservedClientId(doc.clientID, options.reservedClientIds)) {
            doc.clientID = randomPositiveClientId(options.reservedClientIds);
          }

          let failedDecode = false;
          if (stored.docRec !== undefined) {
            if (!(stored.docRec.state instanceof Uint8Array)) {
              failedDecode = true;
            } else {
              try {
                Y.applyUpdateV2(doc, stored.docRec.state, LOAD_ORIGIN);
              } catch {
                failedDecode = true;
              }
            }
          }

          for (const op of stored.opRecs) {
            if (isHlc(op.at)) {
              hlc.observe(op.at);
            }
            if (!(op.u instanceof Uint8Array)) {
              failedDecode = true;
              continue;
            }
            try {
              Y.applyUpdateV2(doc, op.u, LOAD_ORIGIN);
            } catch {
              failedDecode = true;
            }
          }

          for (const u of stashedForDoc) {
            try {
              Y.applyUpdateV2(doc, u, LOAD_ORIGIN);
            } catch {
              // Checked at boot; a stash part never marks the stored doc corrupt.
            }
          }

          if (failedDecode) {
            corruptDocs.add(id);
            readOnlyDocs.add(id);
            options.onProblem?.({
              code: 'storage.corruptDoc',
              docId: id,
              reason: 'Stored document record or op failed Yjs V2 decoding.',
            });
          }

          if (isDestroyed()) {
            opening.delete(id);
            doc.destroy();
            throw new StoreClosedError('DocStore has been destroyed.');
          }

          // Attach persistence listener BEFORE running migrations so `'system'` migration updates persist to `ops`.
          const detachUpdateListener = attachPersistenceToDoc(id, doc);

          if (!failedDecode) {
            const migResult = runMigrations(doc, parsed.kind, migrations);
            if (migResult.readOnly) {
              readOnlyDocs.add(id);
            }
          }

          observeDocHlcFields(doc, hlc);

          const loadedEntry: LoadedDocEntry = {
            docId: id,
            doc,
            refCount: openState.refCount,
            detachUpdateListener,
          };
          loaded.set(id, loadedEntry);
          opening.delete(id);

          // Apply any sibling-tab updates queued while `open(id)` was loading.
          for (const tabUpdate of openState.queuedTabUpdates) {
            enqueueOrApplyInMemory(id, tabUpdate, TAB_ORIGIN);
          }

          uncompactedCountEstimate.set(id, stored.opRecs.length);
          if (stored.opRecs.length > 0 && !isDocReadOnlyInternal(id) && !corruptDocs.has(id)) {
            scheduleCompactionCheck(id, 0);
          }

          if (parsed.kind === 'pg' && !isDocReadOnlyInternal(id) && !corruptDocs.has(id)) {
            scheduleSweepDeletedItemsForPage(parsed.docId, doc);
          }

          if (loadedEntry.refCount === 0) {
            maybeUnloadZeroRefDoc(id);
          }

          return doc;
        } catch (err: unknown) {
          opening.delete(id);
          settleReleaseWaiters(id);
          throw err;
        }
      })();

      opening.set(id, openState);
      return openState.promise;
    },

    retain(id: DocId): void {
      const entry = loaded.get(id);
      if (entry === undefined || entry.refCount <= 0) {
        throw new DocNotOpenError(id);
      }
      entry.refCount += 1;
    },

    release(id: DocId): void {
      const openEntry = opening.get(id);
      if (openEntry !== undefined && openEntry.refCount > 0) {
        openEntry.refCount -= 1;
        settleReleaseWaiters(id);
        return;
      }
      const entry = loaded.get(id);
      if (entry === undefined || entry.refCount <= 0) {
        return;
      }
      entry.refCount -= 1;
      if (entry.refCount === 0) {
        if (textBuffers.has(id)) {
          drainSingleTextBuffer(id);
        }
        maybeUnloadZeroRefDoc(id);
        settleReleaseWaiters(id);
      }
    },

    isOpen(id: DocId): boolean {
      return isDocOpenInternal(id);
    },

    whenReleased(id: DocId): Promise<void> {
      if (destroyed) {
        return Promise.reject(new StoreClosedError('DocStore has been destroyed.'));
      }
      if (!isDocOpenInternal(id)) {
        return Promise.resolve();
      }
      return new Promise<void>((resolve, reject) => {
        const waiter: ReleaseWaiter = { resolve, reject };
        const waiters = releaseWaiters.get(id);
        if (waiters === undefined) {
          releaseWaiters.set(id, [waiter]);
        } else {
          waiters.push(waiter);
        }
      });
    },

    isReadOnly(id: DocId): boolean {
      return isDocReadOnlyInternal(id);
    },

    flush(): Promise<void> {
      if (runningBeforeFlushPromise !== null) {
        return runningBeforeFlushPromise;
      }

      if (!destroyed && beforeFlushListeners.size > 0) {
        const deferredFlush: {
          resolve: (() => void) | null;
          reject: ((err: unknown) => void) | null;
        } = { resolve: null, reject: null };
        const joinedPromise = new Promise<void>((resolve, reject) => {
          deferredFlush.resolve = resolve;
          deferredFlush.reject = reject;
        });
        runningBeforeFlushPromise = joinedPromise;

        const snapshot = [...beforeFlushListeners];
        try {
          for (const cb of snapshot) {
            if (isDestroyed()) {
              break;
            }
            try {
              cb();
            } catch (err: unknown) {
              options.onCallbackError?.(err);
            }
          }
        } finally {
          runningBeforeFlushPromise = null;
        }

        flushInternal().then(
          () => {
            deferredFlush.resolve?.();
          },
          (err: unknown) => {
            deferredFlush.reject?.(err);
          },
        );
        return joinedPromise;
      }

      return flushInternal();
    },

    onBeforeFlush(cb: () => void): Unsubscribe {
      if (destroyed) {
        return () => {
          /* already destroyed */
        };
      }
      beforeFlushListeners.add(cb);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        beforeFlushListeners.delete(cb);
      };
    },

    status(): SaveStatus {
      return currentStatus;
    },

    subscribe(cb: () => void): Unsubscribe {
      return statusEmitter.subscribe(cb);
    },

    subscribeCommitted(cb: (e: CommittedEvent) => void): Unsubscribe {
      return committedEmitter.subscribe(cb);
    },

    async applyRemote(
      docId: DocId | (string & {}),
      updateV2: Uint8Array,
      mutate: (rec: SyncRecord) => SyncRecord,
    ): Promise<void> {
      const copy = new Uint8Array(updateV2);
      const prev = remoteChains.get(docId as DocId) ?? Promise.resolve();

      const currentOp = prev
        .catch(() => {
          /* keep per-doc queue alive after earlier error */
        })
        .then(async () => {
          // Wait for any in-flight `open(docId)` so remote ops never race between read and attach (A4 F15).
          const inFlightOpen = isDocId(docId) ? opening.get(docId) : undefined;
          if (inFlightOpen !== undefined) {
            await inFlightOpen.promise.catch(() => {
              /* open failure handled by open caller */
            });
          }

          const at = hlc.now();

          // One `strict` transaction on `['ops', 'sync']` — never waits on `gateRemoteApply` (ADR-0004 §7.8).
          await store.tx(
            ['ops', 'sync'],
            'readwrite',
            async (tx) => {
              await tx.objectStore('ops').add({
                docId,
                u: copy,
                local: false,
                userEdit: false,
                at,
              });

              const syncStore = tx.objectStore('sync');
              const existing = (await syncStore.get(docId)) ?? emptySyncRecord(docId);
              const mutated = mutate(existing);
              // Enforce D10 monotonicity even across custom `mutate` callbacks.
              const safeSync: SyncRecord = {
                ...mutated,
                docId,
                compactedLocalThrough: Math.max(
                  existing.compactedLocalThrough,
                  mutated.compactedLocalThrough,
                ),
                lastLocalAt: maxHlc(existing.lastLocalAt, mutated.lastLocalAt),
              };
              await syncStore.put(safeSync);
            },
            { durability: 'strict' },
          );

          // Queue or apply in memory (FIFO per doc behind `gateRemoteApply`, never awaited — B2-fix Ruling 1).
          if (isDocId(docId) && loaded.has(docId)) {
            enqueueOrApplyInMemory(docId, copy, REMOTE_ORIGIN);
          }

          if (isDocId(docId)) {
            broadcast.post({
              type: 'update',
              docId,
              updateV2: copy,
            });
            broadcast.post({
              type: 'committed',
              docIds: [docId],
              local: false,
            });
            committedEmitter.emit({
              docIds: [docId],
              local: false,
            });
            scheduleCompactionCheck(docId, 1);
          }
        });

      remoteChains.set(docId as DocId, currentOp);
      try {
        await currentOp;
      } finally {
        if (remoteChains.get(docId as DocId) === currentOp) {
          remoteChains.delete(docId as DocId);
        }
      }
    },

    async lastLocalAt(docId: DocId): Promise<HlcTimestamp | null> {
      if (recoveryPending) {
        await recovery;
      }
      return store.tx(['ops', 'sync'], 'readonly', async (tx) => {
        const syncRec = await tx.objectStore('sync').get(docId);
        let best: HlcTimestamp | null =
          syncRec !== undefined && isHlc(syncRec.lastLocalAt) ? syncRec.lastLocalAt : null;

        const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
        let cursor = await tx.objectStore('ops').index('byDoc').openCursor(range);
        while (cursor !== null) {
          const op = cursor.value;
          if (op.userEdit && isHlc(op.at)) {
            best = maxHlc(best, op.at);
          }
          cursor = await cursor.continue();
        }
        return best;
      });
    },

    async exportState(docId: DocId | (string & {})): Promise<Uint8Array> {
      // Loaded doc: build V2 state purely from memory (including unsaved & deferred updates) without touching IDB (D7).
      const loadedEntry = isDocId(docId) ? loaded.get(docId) : undefined;
      if (loadedEntry !== undefined && isDocId(docId)) {
        const inMemoryState = Y.encodeStateAsUpdateV2(loadedEntry.doc);
        const deferred = deferredByDoc.get(docId);
        if (deferred === undefined || deferred.items.length === 0) {
          return inMemoryState;
        }
        return Y.mergeUpdatesV2([inMemoryState, ...deferred.items.map((d) => d.updateV2)]);
      }

      const unsavedClosed = isDocId(docId) ? unsavedAfterClose.get(docId) : undefined;
      // Snapshot before the read: a recovery that commits meanwhile is then in the read instead.
      const stashedForDoc = isDocId(docId) ? [...(pendingStashOps.get(docId) ?? [])] : [];
      const queuedForDoc: Uint8Array[] = [];
      if (isDocId(docId)) {
        if (inFlightBatch !== null) {
          for (const op of inFlightBatch) {
            if (op.docId === docId) {
              queuedForDoc.push(op.u);
            }
          }
        }
        for (const op of pendingOps) {
          if (op.docId === docId) {
            queuedForDoc.push(op.u);
          }
        }
      }

      const parts: Uint8Array[] = [];
      if (!isStoreClosed()) {
        try {
          const stored = await store.tx(['docs', 'ops'], 'readonly', async (tx) => {
            const docRec = await tx.objectStore('docs').get(docId);
            const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
            const opRecs = await tx.objectStore('ops').index('byDoc').getAll(range);
            return { docRec, opRecs };
          });
          if (stored.docRec?.state instanceof Uint8Array) {
            parts.push(stored.docRec.state);
          }
          for (const op of stored.opRecs) {
            if (op.u instanceof Uint8Array) {
              parts.push(op.u);
            }
          }
        } catch (err: unknown) {
          if (!(err instanceof StoreClosedError) && !isStoreClosed()) {
            throw err;
          }
        }
      }
      if (queuedForDoc.length > 0) {
        parts.push(...queuedForDoc);
      }
      if (unsavedClosed !== undefined) {
        parts.push(...unsavedClosed);
      }
      if (stashedForDoc.length > 0) {
        parts.push(...stashedForDoc);
      }

      const firstPart = parts[0];
      if (firstPart === undefined) {
        const emptyDoc = new Y.Doc({ guid: docId, gc: true });
        const bytes = Y.encodeStateAsUpdateV2(emptyDoc);
        emptyDoc.destroy();
        return bytes;
      }

      if (parseDocId(docId) === null) {
        return parts.length === 1 ? new Uint8Array(firstPart) : Y.mergeUpdatesV2(parts);
      }

      const scratch = new Y.Doc({ guid: docId, gc: true });
      try {
        for (const p of parts) {
          Y.applyUpdateV2(scratch, p, LOAD_ORIGIN);
        }
        return Y.encodeStateAsUpdateV2(scratch);
      } catch {
        // D3 fallback: if a stored update is undecodable, return raw first/merged bytes without throwing.
        return new Uint8Array(firstPart);
      } finally {
        scratch.destroy();
      }
    },

    stashUncommitted(): void {
      if (stashStorage === null) {
        return;
      }
      try {
        const queue = inFlightBatch !== null ? [...inFlightBatch, ...pendingOps] : pendingOps;
        const entries: {
          readonly docId: DocId;
          readonly u: string;
          readonly local: boolean;
          readonly userEdit: boolean;
          readonly at: HlcTimestamp;
        }[] = [];
        let bytes = 0;
        let maxSeq: number | null = null;
        for (const op of queue) {
          bytes += op.u.byteLength;
          if (bytes > stashMaxBytes) {
            // Queue order: a later op without an earlier one would only wait for it (cap ~1 MB).
            break;
          }
          entries.push({
            docId: op.docId,
            u: bytesToBase64(op.u),
            local: op.local,
            userEdit: op.userEdit,
            at: { ms: op.at.ms, counter: op.at.counter },
          });
          maxSeq = Math.max(maxSeq ?? op.seq, op.seq);
        }
        if (maxSeq === null) {
          // Nothing to stash; an earlier key goes once its own ops commit.
          return;
        }
        stashStorage.setItem(stashKey, JSON.stringify({ v: 1, ops: entries }));
        stashedMaxSeq = maxSeq;
      } catch {
        // Quota, security or missing storage: a failed stash is never worse than no stash.
      }
    },

    recovered(): Promise<boolean> {
      return recovery;
    },

    gateRemoteApply(gate: (docId: DocId) => boolean): Unsubscribe {
      remoteGates.add(gate);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        remoteGates.delete(gate);
        flushReadyDeferredUpdates();
      };
    },

    async compactNow(docId: DocId): Promise<boolean> {
      return triggerCompaction(docId);
    },

    destroy(): void {
      if (destroyed) {
        return;
      }
      // Drain every coalescing text buffer into `pendingOps` BEFORE tearing down docs (B2-fix Ruling 7).
      drainAllTextBuffers();
      destroyed = true;
      unsubVersionChange();
      unsubBroadcast();

      if (cancelBatchFrame !== null) {
        cancelBatchFrame();
        cancelBatchFrame = null;
      }
      if (cancelBootScanTimer !== null) {
        cancelBootScanTimer();
        cancelBootScanTimer = null;
      }
      if (cancelCommitRetryTimer !== null) {
        cancelCommitRetryTimer();
        cancelCommitRetryTimer = null;
      }
      if (cancelErrorWatchdog !== null) {
        cancelErrorWatchdog();
        cancelErrorWatchdog = null;
      }
      if (cancelDeferredFrame !== null) {
        cancelDeferredFrame();
        cancelDeferredFrame = null;
      }
      for (const cancelIdle of compactionIdleTimers.values()) {
        cancelIdle();
      }
      compactionIdleTimers.clear();
      // Release `open()` calls waiting on the recovery; they fail as destroyed.
      settleRecoveryGate?.();

      for (const queue of deferredByDoc.values()) {
        queue.cancelForceTimer?.();
        queue.cancelForceTimer = null;
      }
      deferredByDoc.clear();

      for (const entry of loaded.values()) {
        entry.detachUpdateListener();
        entry.doc.destroy();
      }
      loaded.clear();

      // Nothing releases a doc after this; `whenReleased` waiters fail as destroyed.
      const waiters = [...releaseWaiters.values()].flat();
      releaseWaiters.clear();
      for (const waiter of waiters) {
        waiter.reject(new StoreClosedError('DocStore has been destroyed.'));
      }

      statusEmitter.clear();
      committedEmitter.clear();
      beforeFlushListeners.clear();

      if (isStoreClosed()) {
        stashOpsOnClosedStore();
        settleFlushWaiters();
        return;
      }
      if (pendingOps.length > 0 && !commitLoopRunning) {
        void runCommitLoop();
      }
      settleFlushWaiters();
    },
  };
}
