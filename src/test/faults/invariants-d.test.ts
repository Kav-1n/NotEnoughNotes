import 'fake-indexeddb/auto';
import * as fc from 'fast-check';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { NenManifest } from '@/features/export';
import { createOutlineBuilder, decodeStroke, encodeStroke, loadDashKit } from '@/ink';
import { styledOutline } from '@/ink/dash';
import { createIdFactory } from '@/lib/ids';
import { createScheduler } from '@/lib/scheduler';
import { sha256Hex } from '@/lib/sha256';
import {
  AUDIO_ORIGIN,
  compareHlc,
  createHlc,
  createNotebookHistory,
  createOriginRegistry,
  type DocId,
  libraryOf,
  LOAD_ORIGIN,
  LOCAL_ORIGIN,
  type ModelContext,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  ReadOnlyDocError,
  SEED_ORIGIN,
  SYSTEM_ORIGIN,
  TAB_ORIGIN,
} from '@/model';
import {
  createDocBroadcast,
  createDocStore,
  type DocStore,
  emptySyncRecord,
  type LocalStore,
  openLocalStore,
  type StoredOpRecord,
} from '@/storage';
import { BLOB_TOUCHED_GRACE_MS, BLOB_UNREF_RETENTION_MS, runBlobGc } from '@/storage/blobGc';
import {
  UNLOAD_STASH_PREFIX,
  type UnloadStashOptions,
  type UnloadStashStorage,
} from '@/storage/docStore';
import { reconcilePurges } from '@/storage/purge';
import { deleteLocalVersions, putLocalVersion } from '@/storage/versions';
import {
  createFakeClock,
  createFaultyIdb,
  createIsolatedIdb,
  createManualFrames,
  createMemoryBroadcastHub,
  type FakeClock,
  type FaultyIdbController,
  type ManualFrames,
  type MemoryBroadcastHub,
  installUnhandledRejectionGuard,
  type RecordedTransaction,
} from '@/test/data';
import { createFakeBridge } from '@/platform/testing';
import { HLC, readingsArb, styleArb, toolArb } from '@/test/ink/fixtures';
import { createTestServices, unzipNenForTest } from '@/test/services';
import { assertFaultProperty, getFcPath, getFcRuns, newFaultTally } from './fcConfig';

const FILE = 'src/test/faults/invariants-d.test.ts';
const PROP_TIMEOUT = getFcRuns() > 25 ? 1_800_000 : 60_000;

/**
 * Seeds of cases that once failed (R4), for every property in this file (D6 and E1). Every run replays them after the
 * main run, also when `NEN_FC_SEED` is set. Empty: no case of either property has failed since the suite landed.
 */
export const REGRESSION_SEEDS_D: readonly number[] = [];

/**
 * Q3 Invariant Attack Suite: Storage, Compaction, GC, Purge & Unload Stash (`D1`–`D11`).
 * `ARCHITECTURE.md` §9, `ADR-0003` §11, `Q3.md` §2.
 */

installUnhandledRejectionGuard();

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

function createMemoryStashStorage(options?: {
  quotaOnSet?: boolean;
}): UnloadStashStorage & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key(index: number): string | null {
      return [...map.keys()][index] ?? null;
    },
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      if (options?.quotaOnSet) {
        throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      }
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

interface BootedRig {
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly model: ModelContext;
  readonly scheduler: ReturnType<typeof createScheduler>;
  readonly frames: ManualFrames;
  readonly clock: FakeClock;
  close(): void;
  /**
   * A killed tab: the connection closes before `destroy()`, so nothing still queued commits (`destroy()` keeps it in
   * memory only, as `stashOpsOnClosedStore`), and only what the unload stash holds can come back. `close()` instead
   * commits the queue (B2-fix ruling 7), so a test that closes a "crashed" tab proves nothing about the stash.
   */
  crash(): void;
}

async function bootRig(options: {
  indexedDB: IDBFactory;
  dbName?: string;
  clock?: FakeClock;
  frames?: ManualFrames;
  hub?: MemoryBroadcastHub;
  channelName?: string;
  deviceId?: string;
  unloadStash?: UnloadStashOptions;
  registerCleanup?: boolean;
}): Promise<BootedRig> {
  const clock = options.clock ?? createFakeClock(10_000_000, 0);
  const frames = options.frames ?? createManualFrames();
  const scheduler = createScheduler({ frames, clock });
  const hub = options.hub ?? createMemoryBroadcastHub();
  const store = await openLocalStore({
    indexedDB: options.indexedDB,
    ...(options.dbName !== undefined ? { name: options.dbName } : {}),
    clock,
  });
  const broadcast = createDocBroadcast(options.channelName ?? 'nen-q3-d', {
    BroadcastChannel: hub.BroadcastChannel,
  });
  const origins = createOriginRegistry();
  const hlc = createHlc({ clock });
  const docStore = createDocStore({
    store,
    scheduler,
    hlc,
    clock,
    frames,
    broadcast,
    origins,
    random: () => 0.5,
    ...(options.unloadStash !== undefined ? { unloadStash: options.unloadStash } : {}),
  });
  const model: ModelContext = {
    origins,
    hlc,
    clock,
    ids: createIdFactory(),
    deviceId: options.deviceId ?? 'q3-dev-1',
    isReadOnly: (id) => docStore.isReadOnly(id),
  };
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    docStore.destroy();
    broadcast.close();
    store.close();
  };
  const crash = (): void => {
    if (closed) return;
    closed = true;
    store.close();
    docStore.destroy();
    broadcast.close();
  };
  if (options.registerCleanup !== false) {
    cleanups.push(close);
  }
  return { store, docStore, model, scheduler, frames, clock, close, crash };
}

/** Every stored op of `docId`, oldest first. */
async function readOps(store: LocalStore, docId: DocId): Promise<StoredOpRecord[]> {
  const rows = await store.tx(['ops'], 'readonly', (tx) => tx.objectStore('ops').getAll());
  const stored: StoredOpRecord[] = [];
  for (const row of rows) {
    // Every stored row has its auto-increment key.
    if (row.docId === docId && row.id !== undefined) {
      stored.push({ ...row, id: row.id });
    }
  }
  return stored.sort((a, b) => a.id - b.id);
}

/** The stored ops of `docId` in a database no rig has open (a fresh connection, closed again). */
async function storedOps(
  idb: { readonly indexedDB: IDBFactory; readonly name: string },
  docId: DocId,
): Promise<StoredOpRecord[]> {
  const store = await openLocalStore({
    indexedDB: idb.indexedDB,
    name: idb.name,
    clock: createFakeClock(0, 0),
  });
  try {
    return await readOps(store, docId);
  } finally {
    store.close();
  }
}

async function readSync(
  store: LocalStore,
  docId: DocId,
): Promise<ReturnType<typeof emptySyncRecord>> {
  return (
    (await store.tx(['sync'], 'readonly', (tx) => tx.objectStore('sync').get(docId))) ??
    emptySyncRecord(docId)
  );
}

/** Awaits `work` while the fake clock runs: `LocalStore.tx` sleeps on the clock before each retry. */
async function pump<T>(clock: FakeClock, work: Promise<T>): Promise<T> {
  const state = { done: false };
  const settle = (): void => {
    state.done = true;
  };
  work.then(settle, settle);
  while (!state.done) {
    clock.advance(50);
    await tick();
  }
  return work;
}

/** First index where two outlines differ bit for bit (`null` when identical). */
function bitDiff(a: Float64Array, b: Float64Array): string | null {
  if (a.length !== b.length) {
    return `length ${String(a.length)} vs ${String(b.length)}`;
  }
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) {
      return `index ${String(i)}: ${String(a[i])} vs ${String(b[i])}`;
    }
  }
  return null;
}

function tick(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

async function driveCompact(rig: BootedRig, docId: DocId): Promise<boolean> {
  const state = { done: false };
  const p = rig.docStore.compactNow(docId).catch(() => false);
  void p.finally(() => {
    state.done = true;
  });
  while (!state.done) {
    rig.clock.advance(50);
    rig.frames.step();
    await tick();
  }
  return p;
}

describe('Q3 Invariants D1-D11 (composed fault-injection attacks)', () => {
  // The live builder streams dashes once the dash kit is in (C6 split): install it, as the editor does.
  beforeAll(async () => {
    expect(await loadDashKit()).not.toBeNull();
  });
  it('D1: status() is never "saved" while ops tx hangs, unload stash captures ops, and B14 flushBeforeReload aborts on hung flush', async () => {
    const faulty = createFaultyIdb();
    const storage = createMemoryStashStorage();
    const rig = await bootRig({
      indexedDB: faulty.indexedDB,
      unloadStash: { storage, pageId: 'tab-d1' },
    });

    const pgId = pageDocId('pg-d1');
    const pgDoc = await rig.docStore.open(pgId);
    pageOf(pgDoc, rig.model).ensureMeta({ notebookId: 'nb-d1', pageId: 'pg-d1' });
    await rig.docStore.flush();
    expect(rig.docStore.status()).toBe('saved');

    // Hang the next `ops` write request.
    faulty.hangOnNthRequest(faulty.requestCount() + 1);
    pageOf(pgDoc, rig.model).setStroke('s-d1', new Uint8Array([1, 2, 3, 4]));
    expect(rig.docStore.status()).toBe('saving');

    // Stash to localStorage (`D11`) while the `ops` tx is in flight / hung.
    rig.docStore.stashUncommitted();
    expect(storage.map.size).toBe(1);
    expect(rig.docStore.status()).toBe('saving');

    // B14 SW reload guard: racing flush() against a reload timeout must resolve `false` when flush hangs.
    const reloadOk = await Promise.race([
      rig.docStore.flush().then(
        () => true,
        () => false,
      ),
      new Promise<boolean>((resolve) => {
        globalThis.setTimeout(() => {
          resolve(false);
        }, 30);
      }),
    ]);
    expect(reloadOk).toBe(false);
    expect(rig.docStore.status()).toBe('saving');

    // Release the hung tx -> commits cleanly -> status reaches 'saved'.
    faulty.releaseHungRequests('complete');
    await rig.docStore.flush();
    expect(rig.docStore.status()).toBe('saved');
    rig.docStore.release(pgId);
  }, 20_000);

  /**
   * D2 rig: tab A (on the faulty factory) wrote six strokes; tab B shares the database through the raw factory, so
   * faults armed on A never touch B. A's compaction is held between Step 1 and Step 3: Step 2 merges in A's
   * `compaction` lane, which runs only when A's frames step, so the test pumps macrotasks alone until Step 1 has read
   * the six ops and the merge waits for a frame.
   */
  async function bootD2(name: string): Promise<{
    readonly idb: ReturnType<typeof createIsolatedIdb>;
    readonly faulty: FaultyIdbController;
    readonly clock: FakeClock;
    readonly rigA: BootedRig;
    readonly rigB: BootedRig;
    readonly pgId: DocId;
    /** Tab B's open copy of the page. */
    readonly docB: Y.Doc;
  }> {
    const idb = createIsolatedIdb(name);
    const faulty = createFaultyIdb(idb.indexedDB);
    const hub = createMemoryBroadcastHub();
    const clock = createFakeClock(20_000_000, 0);
    const shared = { dbName: idb.name, clock, hub, channelName: 'nen-d2', registerCleanup: false };
    const rigA = await bootRig({ ...shared, indexedDB: faulty.indexedDB, deviceId: 'dev-d2-a' });
    const rigB = await bootRig({ ...shared, indexedDB: idb.indexedDB, deviceId: 'dev-d2-b' });
    const pgId = pageDocId('pg-d2');
    const pgA = pageOf(await rigA.docStore.open(pgId), rigA.model);
    pgA.ensureMeta({ notebookId: 'nb-d2', pageId: 'pg-d2' });
    for (let i = 0; i < 6; i++) {
      pgA.setStroke(`s-a-${String(i)}`, new Uint8Array([i + 1]));
    }
    await rigA.docStore.flush();
    const docB = await rigB.docStore.open(pgId);
    return { idb, faulty, clock, rigA, rigB, pgId, docB };
  }

  const isScope = (tx: RecordedTransaction, mode: IDBTransactionMode, scope: string): boolean =>
    tx.mode === mode && [...tx.storeNames].sort().join('+') === scope;

  /** Starts A's compaction and returns once Step 1 has run and Step 2 waits for one of A's frames. */
  async function holdCompaction(
    rig: BootedRig,
    faulty: FaultyIdbController,
    docId: DocId,
  ): Promise<{ readonly done: () => boolean; resume(): Promise<boolean> }> {
    const txStart = faulty.transactions.length;
    const state = { done: false };
    const promise = rig.docStore.compactNow(docId).catch(() => false);
    void promise.finally(() => {
      state.done = true;
    });
    const since = (mode: IDBTransactionMode, scope: string): number =>
      faulty.transactions.slice(txStart).filter((tx) => isScope(tx, mode, scope)).length;
    for (let i = 0; i < 500 && since('readonly', 'docs+ops') === 0; i++) {
      await tick();
    }
    // Step 1's transaction exists, so a later write by tab B is ordered after it and stays out of A's batch. More
    // macrotasks let Step 1 finish; without a frame, Step 2 and so Step 3 never run.
    for (let i = 0; i < 25; i++) {
      await tick();
    }
    expect(since('readonly', 'docs+ops')).toBeGreaterThan(0);
    expect(since('readwrite', 'docs+ops+sync')).toBe(0);
    expect(state.done).toBe(false);
    expect(rig.frames.pendingCount()).toBeGreaterThan(0);
    return {
      done: () => state.done,
      async resume(): Promise<boolean> {
        while (!state.done) {
          rig.clock.advance(50);
          rig.frames.step();
          await tick();
        }
        return promise;
      },
    };
  }

  async function reopenStrokes(
    d2: Awaited<ReturnType<typeof bootD2>>,
  ): Promise<Map<string, unknown>> {
    d2.rigA.close();
    d2.rigB.close();
    const rigV = await bootRig({
      indexedDB: d2.idb.indexedDB,
      dbName: d2.idb.name,
      clock: d2.clock,
      deviceId: 'dev-d2-v',
    });
    const verified = await rigV.docStore.open(d2.pgId);
    const strokes = new Map(verified.getMap('strokes').entries());
    rigV.docStore.release(d2.pgId);
    return strokes;
  }

  it(
    'D2: a sibling tab that writes and compacts while compaction is held between Step 1 and Step 3 makes Step 3 ' +
      'conflict; all 7 strokes survive',
    async () => {
      const d2 = await bootD2('q3-d2-sibling');
      const held = await holdCompaction(d2.rigA, d2.faulty, d2.pgId);
      const txHeld = d2.faulty.transactions.length;

      // Tab B writes a stroke and compacts the doc (all 7 ops) while A still holds its six-op Step 1 batch.
      pageOf(d2.docB, d2.rigB.model).setStroke('s-b-concurrent', new Uint8Array([99]));
      await d2.rigB.docStore.flush();
      expect(await driveCompact(d2.rigB, d2.pgId)).toBe(true);
      expect(held.done()).toBe(false);

      // A's Step 3 sees B's doc record (throughOpId moved), so it writes nothing; the rerun finds no ops left.
      expect(await held.resume()).toBe(false);
      const step3s = d2.faulty.transactions
        .slice(txHeld)
        .filter((tx) => isScope(tx, 'readwrite', 'docs+ops+sync'));
      expect(step3s).toHaveLength(1);

      const strokes = await reopenStrokes(d2);
      expect(strokes.size).toBe(7);
      expect(strokes.get('s-b-concurrent')).toEqual(new Uint8Array([99]));
    },
    30_000,
  );

  it.each([
    { fault: 'AbortError', retried: true },
    { fault: 'QuotaExceededError', retried: true },
    { fault: 'forceClose', retried: true },
    { fault: 'ConstraintError', retried: false },
  ] as const)(
    'D2: a sibling tab writes while compaction is held, then Step 3 fails with $fault; no op is lost, and Step 3 ' +
      'deletes only ops it merged',
    async ({ fault, retried }) => {
      const d2 = await bootD2(`q3-d2-${fault}`);
      const held = await holdCompaction(d2.rigA, d2.faulty, d2.pgId);
      const txHeld = d2.faulty.transactions.length;

      // Tab B's op is newer than every op in A's batch: A's Step 3 must keep it.
      pageOf(d2.docB, d2.rigB.model).setStroke('s-b-concurrent', new Uint8Array([99]));
      await d2.rigB.docStore.flush();
      expect(held.done()).toBe(false);

      if (fault === 'forceClose') {
        d2.faulty.forceCloseOnNextTxOn(['docs', 'ops', 'sync'], 'readwrite');
      } else {
        d2.faulty.failNextTxOn(['docs', 'ops', 'sync'], 'readwrite', fault, 1);
      }
      // Abort, quota and a dropped connection are retried by `LocalStore.tx`, so the retry commits; a ConstraintError
      // is not, so Step 3 commits nothing.
      expect(await held.resume()).toBe(retried);
      expect(d2.faulty.pendingTxFaultCount()).toBe(0);
      const step3s = d2.faulty.transactions
        .slice(txHeld)
        .filter((tx) => isScope(tx, 'readwrite', 'docs+ops+sync'));
      expect(step3s.length).toBeGreaterThanOrEqual(retried ? 2 : 1);

      // A later compaction (a clean one) folds B's op in too.
      expect(await driveCompact(d2.rigA, d2.pgId)).toBe(true);

      const strokes = await reopenStrokes(d2);
      expect(strokes.size).toBe(7);
      expect(strokes.get('s-b-concurrent')).toEqual(new Uint8Array([99]));
      for (let i = 0; i < 6; i++) {
        expect(strokes.get(`s-a-${String(i)}`)).toEqual(new Uint8Array([i + 1]));
      }
    },
    30_000,
  );

  it('D3: preserves future stroke codec v2, unknown fields, and ignores corrupt localStorage stash JSON', async () => {
    const idb = createIsolatedIdb('q3-d3-future');
    const clock = createFakeClock(30_000_000, 0);
    const storage = createMemoryStashStorage();
    // Corrupt JSON in unload stash must not crash boot or be deleted blindly.
    storage.setItem(`${UNLOAD_STASH_PREFIX}corrupt-1`, '{not-valid-json');

    const rig = await bootRig({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      unloadStash: { storage, pageId: 'tab-d3' },
      registerCleanup: false,
    });

    expect(await rig.docStore.recovered()).toBe(true);
    // Corrupt stash key left untouched per D3 / invariant 3.
    expect(storage.getItem(`${UNLOAD_STASH_PREFIX}corrupt-1`)).toBe('{not-valid-json');

    const pgId = pageDocId('pg-d3');
    const pgDoc = await rig.docStore.open(pgId);
    const futureBytes = new Uint8Array([2, 0xff, 0x10, 0x20, 0x30]);
    pgDoc.transact(() => {
      pageOf(pgDoc, rig.model).ensureMeta({ notebookId: 'nb-d3', pageId: 'pg-d3' });
      pgDoc.getMap('strokes').set('future-v2', futureBytes);
      pgDoc.getMap('meta').set('futureFlag', { nested: 'keep-me' });
    }, LOCAL_ORIGIN);
    await rig.docStore.flush();
    await driveCompact(rig, pgId);
    rig.docStore.release(pgId);
    rig.close();

    // Reopen and verify future stroke bytes and unknown metadata survive compaction verbatim.
    const rig2 = await bootRig({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
    });
    const reopened = await rig2.docStore.open(pgId);
    expect(reopened.getMap('strokes').get('future-v2')).toEqual(futureBytes);
    expect(reopened.getMap('meta').get('futureFlag')).toEqual({ nested: 'keep-me' });
    rig2.docStore.release(pgId);
  }, 20_000);

  it('D4: remote schema=2 update locks doc read-only and rejects local writes', async () => {
    const idb = createIsolatedIdb('q3-d4-schema');
    const rig = await bootRig({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
    });

    const pgId = pageDocId('pg-d4');
    const pgDoc = await rig.docStore.open(pgId);
    pageOf(pgDoc, rig.model).ensureMeta({ notebookId: 'nb-d4', pageId: 'pg-d4' });
    pageOf(pgDoc, rig.model).setStroke('s-before', new Uint8Array([7, 8]));
    await rig.docStore.flush();

    // Remote client writes schema: 2.
    const remote = new Y.Doc({ guid: pgId, gc: true });
    Y.applyUpdateV2(remote, Y.encodeStateAsUpdateV2(pgDoc));
    remote.transact(() => {
      remote.getMap('meta').set('schema', 2);
    });
    await rig.docStore.applyRemote(pgId, Y.encodeStateAsUpdateV2(remote), (rec) => rec);
    remote.destroy();

    expect(rig.docStore.isReadOnly(pgId)).toBe(true);
    expect(() => {
      pageOf(pgDoc, rig.model).setStroke('s-after', new Uint8Array([9]));
    }).toThrow(ReadOnlyDocError);
    expect(pgDoc.getMap('strokes').has('s-after')).toBe(false);
    expect(pgDoc.getMap('strokes').has('s-before')).toBe(true);
    rig.docStore.release(pgId);
  }, 20_000);

  it('D5: runBlobGc never deletes blobs pinned by versions, open docs, or grace window', async () => {
    const idb = createIsolatedIdb('q3-d5-gc');
    const clock = createFakeClock(50_000_000, 0);
    const rig = await bootRig({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
    });

    const blobPin = new Uint8Array([10, 20, 30, 40]);
    const shaPin = await sha256Hex(blobPin);
    const blobLive = new Uint8Array([50, 60, 70, 80]);
    const shaLive = await sha256Hex(blobLive);

    await rig.store.tx(['blobs'], 'readwrite', async (tx) => {
      await tx.objectStore('blobs').put({
        hash: shaPin,
        data: blobPin,
        mime: 'image/png',
        bytes: blobPin.byteLength,
        createdAt: clock.now(),
        touchedAt: clock.now(),
      });
      await tx.objectStore('blobs').put({
        hash: shaLive,
        data: blobLive,
        mime: 'image/png',
        bytes: blobLive.byteLength,
        createdAt: clock.now(),
        touchedAt: clock.now(),
      });
    });

    // Pin `shaPin` via a local version manifest (`B11v`).
    const verBytes = new Uint8Array([1, 2, 3]);
    const verSha = await sha256Hex(verBytes);
    await putLocalVersion(rig.store, {
      versionId: 'v-pin-1',
      notebookId: 'nb-d5',
      createdAt: clock.now(),
      deviceId: 'dev-d5',
      deviceName: 'iPad Pro',
      title: 'D5 Pin',
      docIndex: [
        {
          docId: notebookDocId('nb-d5'),
          offset: 0,
          length: verBytes.byteLength,
          sha256: verSha,
        },
      ],
      docs: verBytes,
      blobs: [shaPin],
      editedAt: null,
    });

    // Advance past both grace & unref retention windows.
    clock.advance(BLOB_TOUCHED_GRACE_MS + BLOB_UNREF_RETENTION_MS + 10_000);

    const gcPromise = runBlobGc({
      store: rig.store,
      docs: rig.docStore,
      scheduler: rig.scheduler,
      clock,
      canCollect: (sha) => sha !== shaLive,
    });
    const gcState = { done: false };
    void gcPromise.finally(() => {
      gcState.done = true;
    });
    while (!gcState.done) {
      rig.frames.step();
      await tick();
    }
    const gcRes = await gcPromise;

    expect(gcRes.deletedHashes).not.toContain(shaPin);
    expect(gcRes.deletedHashes).not.toContain(shaLive);
    await deleteLocalVersions(rig.store, [['nb-d5', 'v-pin-1']]);
  }, 20_000);

  it(
    'D6: fast-check permutation & crash-interleaving across 3 tabs loses 0 committed or stashed strokes',
    async () => {
      const tally = newFaultTally(false);
      const result = await assertFaultProperty(
        fc.asyncProperty(
          fc.array(
            fc.record({
              tab: fc.integer({ min: 0, max: 2 }),
              strokeNum: fc.integer({ min: 1, max: 1000 }),
              stash: fc.boolean(),
            }),
            { minLength: 3, maxLength: 10 },
          ),
          // Tabs that crash are killed (`crash()`): nothing they queued commits, so only what they stashed survives.
          fc.tuple(fc.boolean(), fc.boolean(), fc.boolean()),
          async (ops, crashed) => {
            const idb = createIsolatedIdb('q3-d6-prop');
            const hub = createMemoryBroadcastHub();
            const clock = createFakeClock(60_000_000, 0);
            const storage = createMemoryStashStorage();
            const pgId = pageDocId('pg-d6');

            const tabs = await Promise.all(
              [0, 1, 2].map(async (idx) => {
                const r = await bootRig({
                  indexedDB: idb.indexedDB,
                  dbName: idb.name,
                  clock,
                  hub,
                  channelName: 'nen-d6',
                  deviceId: `d6-${String(idx)}`,
                  unloadStash: { storage, pageId: `tab-${String(idx)}` },
                  registerCleanup: false,
                });
                const doc = await r.docStore.open(pgId);
                if (idx === 0) {
                  pageOf(doc, r.model).ensureMeta({ notebookId: 'nb-d6', pageId: 'pg-d6' });
                }
                return { rig: r, doc };
              }),
            );

            // Strokes that must survive: every stroke of a tab that flushes, and every stroke a crashing tab wrote
            // before one of its stashes (the stash holds all its uncommitted ops).
            const required = new Map<string, number>();
            const sinceStash = [
              new Map<string, number>(),
              new Map<string, number>(),
              new Map<string, number>(),
            ];
            for (let i = 0; i < ops.length; i++) {
              const op = ops[i];
              const t = op ? tabs[op.tab] : undefined;
              const pending = op ? sinceStash[op.tab] : undefined;
              if (!op || !t || !pending) continue;
              const strokeId = `s-${String(i)}-${String(op.strokeNum)}`;
              pageOf(t.doc, t.rig.model).setStroke(strokeId, new Uint8Array([op.strokeNum & 0xff]));
              pending.set(strokeId, op.strokeNum & 0xff);
              if (op.stash) {
                t.rig.docStore.stashUncommitted();
                for (const [id, byte] of pending) required.set(id, byte);
                pending.clear();
              }
            }
            for (let tab = 0; tab < 3; tab++) {
              if (crashed[tab] !== true) {
                for (const [id, byte] of sinceStash[tab] ?? []) required.set(id, byte);
              }
            }

            await Promise.all(
              tabs.filter((_, idx) => crashed[idx] !== true).map((t) => t.rig.docStore.flush()),
            );
            tabs.forEach((t, idx) => {
              if (crashed[idx] === true) {
                t.rig.crash();
              } else {
                t.rig.close();
              }
            });

            // Reopen fresh: boot recovery replays the crashed tabs' stashes; every required stroke is there.
            const verify = await bootRig({
              indexedDB: idb.indexedDB,
              dbName: idb.name,
              clock,
              unloadStash: { storage, pageId: 'tab-verify' },
              registerCleanup: false,
            });
            try {
              expect(await verify.docStore.recovered()).toBe(true);
              const verifiedDoc = await verify.docStore.open(pgId);
              const strokes = pageOf(verifiedDoc, verify.model);
              const lost = [...required].filter(([id, byte]) => {
                const bytes = strokes.stroke(id);
                return bytes?.length !== 1 || bytes[0] !== byte;
              });
              tally.checkedStrokes += required.size;
              tally.lostStrokes += lost.length;
              expect(lost.map(([id]) => id)).toEqual([]);
            } finally {
              verify.close();
            }
          },
        ),
        { block: 'D6', file: FILE, regressionSeeds: REGRESSION_SEEDS_D, tally },
      );
      expect(result.runs).toBeGreaterThanOrEqual(
        getFcPath() !== undefined ? 1 : getFcRuns() + REGRESSION_SEEDS_D.length,
      );
      expect(tally.checkedStrokes).toBeGreaterThan(0);
    },
    PROP_TIMEOUT,
  );

  it('D7: persistent IDB failure drives status() to "error", in-memory .nen export preserves unsaved strokes with omitted blobs, and recovery flushes', async () => {
    const idb = createIsolatedIdb('q3-d7-error');
    const clock = createFakeClock(70_000_000, 0);
    const frames = createManualFrames();
    const bridge = createFakeBridge();
    const handle = await createTestServices({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      frames,
      bridge,
    });
    cleanups.push(() => {
      void handle.dispose();
    });
    const { services } = handle;
    const faulty = handle.faultyIdb;

    const nbEntry = services.library.accessor.notebooks.create({ title: 'Unsaved Notes' });
    const nbId = nbEntry.id;
    const nbDoc = await services.docStore.open(notebookDocId(nbId));
    const nbAcc = notebookOf(nbDoc, services.model);
    nbAcc.ensureMeta({ notebookId: nbId });
    const pgEntry = nbAcc.pages.create();
    const pgId = pgEntry.id;
    const pgDoc = await services.docStore.open(pageDocId(pgId));
    pageOf(pgDoc, services.model).ensureMeta({ notebookId: nbId, pageId: pgId });
    frames.flushAll();
    await services.docStore.flush();

    // Persistent QuotaExceededError on writes.
    faulty.failNextTx('QuotaExceededError', 50_000);
    pageOf(pgDoc, services.model).setStroke('unsaved-stroke', new Uint8Array([11, 22, 33]));
    nbAcc.registerAsset(
      { sha256: 'deadbeef'.repeat(8), kind: 'image', mime: 'image/png', bytes: 128 },
      LOCAL_ORIGIN,
    );

    frames.step();
    clock.advance(2_500);
    await tick();
    expect(services.docStore.status()).toBe('error');

    // In-memory `.nen` export must still include the unsaved stroke and list the missing blob in `omitted`.
    const exportPromise = services.exportNotebook(nbId);
    await tick();
    clock.advance(2_500);
    await exportPromise;
    expect(bridge.savedFiles).toHaveLength(1);
    const saved = bridge.savedFiles[0];
    expect(saved).toBeDefined();
    if (!saved) return;
    const files = await unzipNenForTest(saved.blob);
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json'])) as NenManifest;
    expect(manifest.omitted).toEqual([
      { kind: 'blob', sha256: 'deadbeef'.repeat(8), reason: 'timeout' },
    ]);
    const exportedPg = new Y.Doc();
    const pgBin = files[`docs/${pageDocId(pgId)}.ybin`];
    expect(pgBin).toBeDefined();
    if (pgBin) {
      Y.applyUpdateV2(exportedPg, pgBin);
    }
    expect(exportedPg.getMap('strokes').get('unsaved-stroke')).toEqual(
      new Uint8Array([11, 22, 33]),
    );
    exportedPg.destroy();

    // Clear faults and flush -> queued ops persist and status returns to 'saved'.
    faulty.clearFaults();
    for (let step = 0; step < 10 && services.docStore.status() !== 'saved'; step++) {
      clock.advance(31_000);
      frames.flushAll();
      await tick();
    }
    frames.flushAll();
    await services.docStore.flush();
    expect(services.docStore.status()).toBe('saved');
    services.docStore.release(notebookDocId(nbId));
    services.docStore.release(pageDocId(pgId));
  }, 20_000);

  it(
    'D8: a restore or a re-trash that lands after markPurged leaves a void marker; the sweep purges neither notebook ' +
      'and every page keeps its strokes',
    async () => {
      const idb = createIsolatedIdb('q3-d8-purge');
      const clock = createFakeClock(80_000_000, 0);
      const rig = await bootRig({ indexedDB: idb.indexedDB, dbName: idb.name, clock });

      const libDoc = await rig.docStore.open('lib');
      const lib = libraryOf(libDoc, rig.model);
      const notebooks = ['nb-void', 'nb-retrash'] as const;
      const pageIds = new Map<string, DocId>();
      for (const nbId of notebooks) {
        lib.notebooks.create({ id: nbId, title: `D8 ${nbId}` });
        const nbDoc = await rig.docStore.open(notebookDocId(nbId));
        const nb = notebookOf(nbDoc, rig.model);
        nb.ensureMeta({ notebookId: nbId });
        const pageId = nb.pages.create().id;
        const pgId = pageDocId(pageId);
        const page = pageOf(await rig.docStore.open(pgId), rig.model);
        page.ensureMeta({ notebookId: nbId, pageId });
        page.setStroke(`s-${nbId}`, new Uint8Array([7, nbId.length]));
        await rig.docStore.flush();
        rig.docStore.release(pgId);
        rig.docStore.release(notebookDocId(nbId));
        pageIds.set(nbId, pgId);
      }

      // `restore` clears only `deletedAt`; a re-trash stamps a new one. Either way `purgeOf` no longer matches.
      for (const nbId of notebooks) {
        lib.trash(nbId);
        clock.advance(10);
        lib.markPurged(nbId);
        clock.advance(10);
        lib.restore(nbId);
      }
      clock.advance(10);
      lib.trash('nb-retrash');
      rig.docStore.release('lib');
      await rig.docStore.flush();

      const sweep = await reconcilePurges(
        { store: rig.store, docStore: rig.docStore, model: rig.model },
        { recoveredTitle: (t) => `Recovered ${t}` },
      );
      expect(sweep.purged).toEqual([]);
      expect(sweep.recovered).toEqual([]);
      expect(sweep.voidMarkers).toHaveLength(2);
      expect(sweep.voidMarkers).toEqual(
        expect.arrayContaining([
          { kind: 'notebook', notebookId: 'nb-void' },
          { kind: 'notebook', notebookId: 'nb-retrash' },
        ]),
      );
      for (const nbId of notebooks) {
        const pgId = pageIds.get(nbId);
        expect(pgId).toBeDefined();
        if (pgId === undefined) continue;
        const page = pageOf(await rig.docStore.open(pgId), rig.model);
        expect(page.stroke(`s-${nbId}`)).toEqual(new Uint8Array([7, nbId.length]));
        rig.docStore.release(pgId);
      }
    },
    20_000,
  );

  it(
    'D9: under retried abort and quota faults every persisted origin writes one op with its flags, unknown origins ' +
      'persist as local user edits, tab and load write none, and a stashed text burst survives a kill',
    async () => {
      const idb = createIsolatedIdb('q3-d9-origins');
      const faulty = createFaultyIdb(idb.indexedDB);
      const clock = createFakeClock(90_000_000, 0);
      const storage = createMemoryStashStorage();
      const rig = await bootRig({
        indexedDB: faulty.indexedDB,
        dbName: idb.name,
        clock,
        unloadStash: { storage, pageId: 'tab-d9' },
      });
      const pgId = pageDocId('pg-d9');
      const pgDoc = await rig.docStore.open(pgId);
      pageOf(pgDoc, rig.model).ensureMeta({ notebookId: 'nb-d9', pageId: 'pg-d9' });
      await rig.docStore.flush();

      const textOrigin = { name: 'q3-d9-text' };
      rig.model.origins.registerText(textOrigin);
      const cases: readonly {
        readonly label: string;
        readonly origin: unknown;
        /** Flags of the one op row, or `null` when the origin is never persisted. */
        readonly flags: { readonly local: boolean; readonly userEdit: boolean } | null;
        readonly burst?: number;
        /**
         * Another client wrote the edit: a sibling tab's broadcast or stored state applied to this doc. Its structs
         * stay out of this client's clock sequence, as in the app, so later local edits never wait on them.
         */
        readonly foreign?: true;
      }[] = [
        { label: 'seed', origin: SEED_ORIGIN, flags: { local: false, userEdit: false } },
        { label: 'system', origin: SYSTEM_ORIGIN, flags: { local: true, userEdit: false } },
        { label: 'audio', origin: AUDIO_ORIGIN, flags: { local: true, userEdit: true } },
        { label: 'local', origin: LOCAL_ORIGIN, flags: { local: true, userEdit: true } },
        // A text burst coalesces into one op (B5); the flush drains it.
        { label: 'text', origin: textOrigin, flags: { local: true, userEdit: true }, burst: 3 },
        {
          label: 'unregistered',
          origin: 'unregistered-origin-x',
          flags: { local: true, userEdit: true },
        },
        { label: 'tab', origin: TAB_ORIGIN, flags: null, foreign: true },
        { label: 'load', origin: LOAD_ORIGIN, flags: null, foreign: true },
      ];
      const persisted: string[] = [];
      const notPersisted: string[] = [];
      for (const [index, c] of cases.entries()) {
        const rowsBefore = (await readOps(rig.store, pgId)).length;
        const lastBefore = await rig.docStore.lastLocalAt(pgId);
        clock.advance(10);
        if (c.flags !== null) {
          faulty.failNextTxOn(
            ['ops'],
            'readwrite',
            index % 2 === 0 ? 'AbortError' : 'QuotaExceededError',
            1,
          );
        }
        for (let b = 0; b < (c.burst ?? 1); b++) {
          const strokeId = `s-${c.label}-${String(b)}`;
          if (c.foreign === true) {
            const other = new Y.Doc();
            Y.applyUpdateV2(other, Y.encodeStateAsUpdateV2(pgDoc));
            other.getMap('strokes').set(strokeId, new Uint8Array([index, b]));
            Y.applyUpdateV2(
              pgDoc,
              Y.encodeStateAsUpdateV2(other, Y.encodeStateVector(pgDoc)),
              c.origin,
            );
            other.destroy();
            expect(pgDoc.getMap('strokes').get(strokeId)).toEqual(new Uint8Array([index, b]));
          } else {
            pgDoc.transact(() => {
              pgDoc.getMap('strokes').set(strokeId, new Uint8Array([index, b]));
            }, c.origin);
          }
          (c.flags === null ? notPersisted : persisted).push(strokeId);
        }
        await pump(clock, rig.docStore.flush());
        expect(faulty.pendingTxFaultCount()).toBe(0);

        const rows = (await readOps(rig.store, pgId)).slice(rowsBefore);
        expect(rows.map((row) => ({ local: row.local, userEdit: row.userEdit }))).toEqual(
          c.flags === null ? [] : [c.flags],
        );
        const lastAfter = await rig.docStore.lastLocalAt(pgId);
        if (c.flags?.userEdit === true) {
          expect(lastAfter).not.toBeNull();
          if (lastAfter !== null && lastBefore !== null) {
            expect(compareHlc(lastAfter, lastBefore)).toBe(1);
          }
        } else {
          expect(lastAfter).toEqual(lastBefore);
        }
      }

      // Pagehide during a text burst: the synchronous part of `flush()` drains the buffer, the stash copies the
      // in-flight batch, and the tab dies before its transaction commits.
      clock.advance(10);
      pgDoc.transact(() => {
        pgDoc.getMap('strokes').set('s-text-killed-0', new Uint8Array([40]));
      }, textOrigin);
      pgDoc.transact(() => {
        pgDoc.getMap('strokes').set('s-text-killed-1', new Uint8Array([41]));
      }, textOrigin);
      faulty.failNextTxOn(['ops'], 'readwrite', 'ConstraintError', 1);
      void rig.docStore.flush().catch(() => undefined);
      rig.docStore.stashUncommitted();
      rig.crash();
      expect(storage.map.size).toBe(1);

      const reopened = await bootRig({
        indexedDB: idb.indexedDB,
        dbName: idb.name,
        clock,
        unloadStash: { storage, pageId: 'tab-d9-v' },
      });
      expect(await reopened.docStore.recovered()).toBe(true);
      expect(storage.map.size).toBe(0);
      const recoveredRows = await readOps(reopened.store, pgId);
      expect(recoveredRows.at(-1)).toMatchObject({ local: true, userEdit: true });
      const page = pageOf(await reopened.docStore.open(pgId), reopened.model);
      for (const strokeId of [...persisted, 's-text-killed-0', 's-text-killed-1']) {
        expect(page.stroke(strokeId), strokeId).not.toBeNull();
      }
      for (const strokeId of notPersisted) {
        expect(page.stroke(strokeId), strokeId).toBeNull();
      }
      reopened.docStore.release(pgId);
    },
    30_000,
  );

  it('D10: compacting system ops after userEdit ops never regresses compactedLocalThrough or lastLocalAt', async () => {
    const idb = createIsolatedIdb('q3-d10-monotonic');
    const clock = createFakeClock(100_000_000, 0);
    const rig = await bootRig({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
    });

    const pgId = pageDocId('pg-d10');
    const pgDoc = await rig.docStore.open(pgId);
    pageOf(pgDoc, rig.model).ensureMeta({ notebookId: 'nb-d10', pageId: 'pg-d10' });
    pageOf(pgDoc, rig.model).setStroke('s-user', new Uint8Array([5]));
    await rig.docStore.flush();

    expect(await driveCompact(rig, pgId)).toBe(true);
    const beforeSync = await readSync(rig.store, pgId);
    expect(beforeSync.lastLocalAt).not.toBeNull();

    // Apply a `SYSTEM_ORIGIN` op and compact again.
    clock.advance(50);
    pgDoc.transact(() => {
      pgDoc.getMap('meta').set('sysNote', 'ok');
    }, SYSTEM_ORIGIN);
    await rig.docStore.flush();
    expect(await driveCompact(rig, pgId)).toBe(true);

    const afterSync = await readSync(rig.store, pgId);
    expect(afterSync.lastLocalAt).toEqual(beforeSync.lastLocalAt);
    expect(afterSync.compactedLocalThrough).toBeGreaterThanOrEqual(
      beforeSync.compactedLocalThrough,
    );
    rig.docStore.release(pgId);
  }, 20_000);

  it(
    'D10: an older op from a killed tab, recovered after a newer compaction, and a crash in the next compaction ' +
      'never lower compactedLocalThrough or lastLocalAt',
    async () => {
      const idb = createIsolatedIdb('q3-d10-crash');
      const faulty = createFaultyIdb(idb.indexedDB);
      const clock = createFakeClock(101_000_000, 0);
      const storage = createMemoryStashStorage();
      const pgId = pageDocId('pg-d10-crash');
      const base = { dbName: idb.name, clock, registerCleanup: false } as const;

      // Tab Y is open; tab X writes a stroke, stashes it on pagehide and is killed before it commits.
      const tabY = await bootRig({ ...base, indexedDB: idb.indexedDB, deviceId: 'd10-y' });
      const pageY = pageOf(await tabY.docStore.open(pgId), tabY.model);
      pageY.ensureMeta({ notebookId: 'nb-d10', pageId: 'pg-d10-crash' });
      await tabY.docStore.flush();
      const tabX = await bootRig({
        ...base,
        indexedDB: idb.indexedDB,
        deviceId: 'd10-x',
        unloadStash: { storage, pageId: 'tab-x' },
      });
      pageOf(await tabX.docStore.open(pgId), tabX.model).setStroke('s-x-old', new Uint8Array([1]));
      tabX.docStore.stashUncommitted();
      tabX.crash();

      // Y writes later and compacts: lastLocalAt is Y's newer stamp.
      clock.advance(5_000);
      pageY.setStroke('s-y-new', new Uint8Array([2]));
      await tabY.docStore.flush();
      expect(await driveCompact(tabY, pgId)).toBe(true);
      const before = await readSync(tabY.store, pgId);
      tabY.docStore.release(pgId);
      tabY.close();
      const newest = before.lastLocalAt;
      expect(newest).not.toBeNull();
      if (newest === null) return;

      // Tab Z recovers X's op, stamped before Y's; its first compaction fails in Step 3 and Z is killed.
      const tabZ = await bootRig({
        ...base,
        indexedDB: faulty.indexedDB,
        deviceId: 'd10-z',
        unloadStash: { storage, pageId: 'tab-z' },
      });
      expect(await tabZ.docStore.recovered()).toBe(true);
      expect(storage.map.size).toBe(0);
      const opsBeforeCrash = await readOps(tabZ.store, pgId);
      expect(opsBeforeCrash.some((op) => op.userEdit && compareHlc(op.at, newest) < 0)).toBe(true);
      faulty.failNextTxOn(['docs', 'ops', 'sync'], 'readwrite', 'ConstraintError', 1);
      expect(await driveCompact(tabZ, pgId)).toBe(false);
      expect(faulty.pendingTxFaultCount()).toBe(0);
      tabZ.crash();

      const tabW = await bootRig({ ...base, indexedDB: idb.indexedDB, deviceId: 'd10-w' });
      cleanups.push(() => {
        tabW.close();
      });
      expect(await readSync(tabW.store, pgId)).toEqual(before);
      expect((await readOps(tabW.store, pgId)).map((op) => op.id)).toEqual(
        opsBeforeCrash.map((op) => op.id),
      );
      // The next compaction folds the older op in and keeps Y's stamp.
      expect(await driveCompact(tabW, pgId)).toBe(true);
      const after = await readSync(tabW.store, pgId);
      expect(after.lastLocalAt).toEqual(newest);
      expect(after.compactedLocalThrough).toBeGreaterThanOrEqual(before.compactedLocalThrough);
      expect(await tabW.docStore.lastLocalAt(pgId)).toEqual(newest);
      const pageW = pageOf(await tabW.docStore.open(pgId), tabW.model);
      expect(pageW.stroke('s-x-old')).toEqual(new Uint8Array([1]));
      expect(pageW.stroke('s-y-new')).toEqual(new Uint8Array([2]));
      tabW.docStore.release(pgId);
    },
    30_000,
  );

  it(
    'D11: a stash that meets QuotaExceededError neither throws nor changes the save status, and the next flush ' +
      'saves the stroke',
    async () => {
      const idb = createIsolatedIdb('q3-d11-quota');
      const storage = createMemoryStashStorage({ quotaOnSet: true });
      const rig = await bootRig({
        indexedDB: idb.indexedDB,
        dbName: idb.name,
        unloadStash: { storage, pageId: 'tab-quota' },
      });
      const pgId = pageDocId('pg-d11-quota');
      const page = pageOf(await rig.docStore.open(pgId), rig.model);
      page.ensureMeta({ notebookId: 'nb-d11', pageId: 'pg-d11-quota' });
      page.setStroke('s-quota', new Uint8Array([1]));
      expect(rig.docStore.status()).toBe('saving');
      expect(() => {
        rig.docStore.stashUncommitted();
      }).not.toThrow();
      expect(storage.map.size).toBe(0);
      expect(rig.docStore.status()).toBe('saving');
      await rig.docStore.flush();
      expect(rig.docStore.status()).toBe('saved');
      rig.docStore.release(pgId);
      expect(pageOf(await rig.docStore.open(pgId), rig.model).stroke('s-quota')).toEqual(
        new Uint8Array([1]),
      );
      rig.docStore.release(pgId);
    },
    20_000,
  );

  it('D11: two tabs killed after stashing into one storage both come back in one recovery, and both keys go', async () => {
    const idb = createIsolatedIdb('q3-d11-overlap');
    const clock = createFakeClock(110_000_000, 0);
    const storage = createMemoryStashStorage();
    const pgId = pageDocId('pg-d11');
    const base = { indexedDB: idb.indexedDB, dbName: idb.name, clock } as const;

    const seed = await bootRig({ ...base, registerCleanup: false });
    pageOf(await seed.docStore.open(pgId), seed.model).ensureMeta({
      notebookId: 'nb-d11',
      pageId: 'pg-d11',
    });
    await seed.docStore.flush();
    seed.close();
    const opsBefore = (await storedOps(idb, pgId)).length;

    // Both tabs boot before either stashes: a booting tab recovers every key in the storage, a live tab's too.
    const tabs: { readonly name: string; readonly rig: BootedRig; readonly doc: Y.Doc }[] = [];
    for (const name of ['a', 'b'] as const) {
      const rig = await bootRig({ ...base, unloadStash: { storage, pageId: `tab-${name}` } });
      expect(await rig.docStore.recovered()).toBe(true);
      tabs.push({ name, rig, doc: await rig.docStore.open(pgId) });
    }
    for (const { name, rig, doc } of tabs) {
      const page = pageOf(doc, rig.model);
      page.setStroke(`s-stash-${name}-1`, new Uint8Array([1]));
      page.setStroke(`s-stash-${name}-2`, new Uint8Array([2]));
      rig.docStore.stashUncommitted();
    }
    expect([...storage.map.keys()].sort()).toEqual([
      `${UNLOAD_STASH_PREFIX}tab-a`,
      `${UNLOAD_STASH_PREFIX}tab-b`,
    ]);
    for (const { rig } of tabs) {
      rig.crash();
    }
    // Nothing either tab queued reached `ops`: only the stash holds their strokes.
    expect(await storedOps(idb, pgId)).toHaveLength(opsBefore);

    const rigRecover = await bootRig({ ...base, unloadStash: { storage, pageId: 'tab-r' } });
    expect(await rigRecover.docStore.recovered()).toBe(true);
    expect(storage.map.size).toBe(0);
    const page = pageOf(await rigRecover.docStore.open(pgId), rigRecover.model);
    for (const name of ['a', 'b']) {
      expect(page.stroke(`s-stash-${name}-1`)).toEqual(new Uint8Array([1]));
      expect(page.stroke(`s-stash-${name}-2`)).toEqual(new Uint8Array([2]));
    }
    rigRecover.docStore.release(pgId);
  }, 20_000);

  it(
    'D11: a key that changes between the boot scan and the compare stays, and the next boot recovers the newer ' +
      'stash',
    async () => {
      const idb = createIsolatedIdb('q3-d11-race');
      const clock = createFakeClock(111_000_000, 0);
      const storage = createMemoryStashStorage();
      const pgId = pageDocId('pg-d11-race');
      const key = `${UNLOAD_STASH_PREFIX}tab-c`;
      const base = { indexedDB: idb.indexedDB, dbName: idb.name, clock } as const;

      const tabC = await bootRig({ ...base, unloadStash: { storage, pageId: 'tab-c' } });
      const pageC = pageOf(await tabC.docStore.open(pgId), tabC.model);
      pageC.ensureMeta({ notebookId: 'nb-d11', pageId: 'pg-d11-race' });
      pageC.setStroke('s-race-1', new Uint8Array([1]));
      tabC.docStore.stashUncommitted();
      const firstRaw = storage.map.get(key);
      pageC.setStroke('s-race-2', new Uint8Array([2]));
      tabC.docStore.stashUncommitted();
      const secondRaw = storage.map.get(key);
      tabC.crash();
      expect(firstRaw).toBeDefined();
      expect(secondRaw).toBeDefined();
      expect(secondRaw).not.toBe(firstRaw);
      if (firstRaw === undefined || secondRaw === undefined) return;

      // A new tab's boot scan reads the first value; tab C, still alive, stashes again before the recovery's
      // compare-and-remove reads the key a second time.
      storage.map.set(key, firstRaw);
      const reads = { count: 0 };
      const racing: UnloadStashStorage = {
        get length() {
          return storage.length;
        },
        key: (index) => storage.key(index),
        getItem(k) {
          if (k === key) {
            reads.count += 1;
            if (reads.count === 2) {
              storage.map.set(key, secondRaw);
            }
          }
          return storage.getItem(k);
        },
        setItem: (k, value) => {
          storage.setItem(k, value);
        },
        removeItem: (k) => {
          storage.removeItem(k);
        },
      };
      const rigR = await bootRig({
        ...base,
        unloadStash: { storage: racing, pageId: 'tab-r' },
        registerCleanup: false,
      });
      expect(await rigR.docStore.recovered()).toBe(true);
      expect(reads.count).toBe(2);
      expect(storage.map.get(key)).toBe(secondRaw);
      const pageR = pageOf(await rigR.docStore.open(pgId), rigR.model);
      expect(pageR.stroke('s-race-1')).toEqual(new Uint8Array([1]));
      expect(pageR.stroke('s-race-2')).toBeNull();
      rigR.docStore.release(pgId);
      rigR.close();

      const rigV = await bootRig({ ...base, unloadStash: { storage, pageId: 'tab-v' } });
      expect(await rigV.docStore.recovered()).toBe(true);
      expect(storage.map.size).toBe(0);
      const pageV = pageOf(await rigV.docStore.open(pgId), rigV.model);
      expect(pageV.stroke('s-race-1')).toEqual(new Uint8Array([1]));
      expect(pageV.stroke('s-race-2')).toEqual(new Uint8Array([2]));
      rigV.docStore.release(pgId);
    },
    20_000,
  );

  it(
    'E1: a stroke written through a retried abort or quota fault, or stashed by a killed tab, reloads to its wet ' +
      'preview outline bit for bit',
    async () => {
      const result = await assertFaultProperty(
        fc.asyncProperty(
          toolArb,
          styleArb,
          readingsArb({ angles: true, twist: true, minLength: 2, maxLength: 60 }),
          fc.integer({ min: 1, max: 8 }),
          fc.constantFrom('none', 'AbortError', 'QuotaExceededError', 'crash'),
          async (tool, st, readings, chunk, fault) => {
            // Wet ink: the readings arrive in pointer-event batches; `finish` returns the last wet outline.
            const builder = createOutlineBuilder({
              tool,
              style: st,
              pointerType: 'pen',
              twistSeen: true,
            });
            for (let i = 0; i < readings.length; i += chunk) {
              builder.push(readings.slice(i, i + chunk));
            }
            const { stroke, outline } = builder.finish({ createdAt: HLC });
            const wet = outline.points.slice();

            const idb = createIsolatedIdb('q3-e1');
            const faulty = createFaultyIdb(idb.indexedDB);
            const clock = createFakeClock(120_000_000, 0);
            const storage = createMemoryStashStorage();
            const pgId = pageDocId('pg-e1');
            const rig = await bootRig({
              indexedDB: faulty.indexedDB,
              dbName: idb.name,
              clock,
              unloadStash: { storage, pageId: 'tab-e1' },
              registerCleanup: false,
            });
            const page = pageOf(await rig.docStore.open(pgId), rig.model);
            page.ensureMeta({ notebookId: 'nb-e1', pageId: 'pg-e1' });
            await rig.docStore.flush();
            if (fault === 'AbortError' || fault === 'QuotaExceededError') {
              faulty.failNextTxOn(['ops'], 'readwrite', fault, 1);
            }
            page.setStroke('s-e1', encodeStroke(stroke));
            if (fault === 'crash') {
              rig.docStore.stashUncommitted();
              rig.crash();
            } else {
              await pump(clock, rig.docStore.flush());
              expect(faulty.pendingTxFaultCount()).toBe(0);
              rig.close();
            }

            const verify = await bootRig({
              indexedDB: idb.indexedDB,
              dbName: idb.name,
              clock,
              unloadStash: { storage, pageId: 'tab-e1-v' },
              registerCleanup: false,
            });
            try {
              expect(await verify.docStore.recovered()).toBe(true);
              const bytes = pageOf(await verify.docStore.open(pgId), verify.model).stroke('s-e1');
              expect(bytes).not.toBeNull();
              if (bytes === null) return;
              const back = decodeStroke(bytes);
              expect(back.ok).toBe(true);
              if (!back.ok) return;
              expect(bitDiff(styledOutline(back.stroke).points, wet)).toBeNull();
            } finally {
              verify.close();
            }
          },
        ),
        { block: 'E1', file: FILE, runs: 25, regressionSeeds: REGRESSION_SEEDS_D },
      );
      expect(result.runs).toBeGreaterThanOrEqual(
        getFcPath() !== undefined ? 1 : 25 + REGRESSION_SEEDS_D.length,
      );
    },
    PROP_TIMEOUT,
  );

  it.each(['AbortError', 'crash'] as const)(
    'E3: a palm contact cancelled under %s rolls back everything it erased or added, after reload',
    async (fault) => {
      const idb = createIsolatedIdb(`q3-e3-${fault}`);
      const faulty = createFaultyIdb(idb.indexedDB);
      const clock = createFakeClock(130_000_000, 0);
      const storage = createMemoryStashStorage();
      const pgId = pageDocId('pg-e3');
      const keep = new Uint8Array([1, 1]);
      const keep2 = new Uint8Array([2, 2]);
      const rig = await bootRig({
        indexedDB: faulty.indexedDB,
        dbName: idb.name,
        clock,
        unloadStash: { storage, pageId: 'tab-e3' },
      });
      const pgDoc = await rig.docStore.open(pgId);
      const page = pageOf(pgDoc, rig.model);
      page.ensureMeta({ notebookId: 'nb-e3', pageId: 'pg-e3' });
      page.setStroke('s-keep', keep);
      page.setStroke('s-keep-2', keep2);
      await rig.docStore.flush();
      const history = createNotebookHistory({ docs: rig.docStore, origins: rig.model.origins });
      history.attach(pgId, pgDoc);

      // The eraser's contact: one `run` per move batch. A precise erase splits s-keep, then it crosses s-keep-2.
      const group = history.group('Erase');
      group.run(() => {
        page.deleteStroke('s-keep');
        page.setStroke('s-keep-piece', new Uint8Array([3]));
      });
      let firstBatch: Promise<void>;
      if (fault === 'AbortError') {
        // The first batch's transaction aborts once and is retried while the contact goes on.
        faulty.failNextTxOn(['ops'], 'readwrite', 'AbortError', 1);
        firstBatch = rig.docStore.flush();
      } else {
        // The erase is durable before the palm is known.
        await rig.docStore.flush();
        firstBatch = Promise.resolve();
      }
      group.run(() => {
        page.deleteStroke('s-keep-2');
      });
      // The contact turns out to be a palm.
      group.cancel();
      expect(page.stroke('s-keep')).toEqual(keep);
      expect(page.stroke('s-keep-2')).toEqual(keep2);
      expect(page.stroke('s-keep-piece')).toBeNull();
      history.destroy();

      if (fault === 'crash') {
        // Pagehide: only the stash holds the rollback when the tab dies.
        rig.docStore.stashUncommitted();
        rig.crash();
      } else {
        await pump(clock, firstBatch);
        await pump(clock, rig.docStore.flush());
        expect(faulty.pendingTxFaultCount()).toBe(0);
        rig.docStore.release(pgId);
        rig.close();
      }

      const reopened = await bootRig({
        indexedDB: idb.indexedDB,
        dbName: idb.name,
        clock,
        unloadStash: { storage, pageId: 'tab-e3-v' },
      });
      expect(await reopened.docStore.recovered()).toBe(true);
      const after = pageOf(await reopened.docStore.open(pgId), reopened.model);
      expect(after.stroke('s-keep')).toEqual(keep);
      expect(after.stroke('s-keep-2')).toEqual(keep2);
      expect(after.stroke('s-keep-piece')).toBeNull();
      reopened.docStore.release(pgId);
    },
    20_000,
  );
});
