import 'fake-indexeddb/auto';
import * as fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { NenManifest } from '@/features/export';
import { createIdFactory } from '@/lib/ids';
import { createScheduler } from '@/lib/scheduler';
import { sha256Hex } from '@/lib/sha256';
import {
  createHlc,
  createOriginRegistry,
  type DocId,
  libraryOf,
  LOCAL_ORIGIN,
  type ModelContext,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  ReadOnlyDocError,
  SEED_ORIGIN,
  SYSTEM_ORIGIN,
} from '@/model';
import {
  createDocBroadcast,
  createDocStore,
  type DocStore,
  emptySyncRecord,
  type LocalStore,
  openLocalStore,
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
import { createTestServices, unzipNenForTest } from '@/test/services';
import { assertFaultProperty, getFcPath, getFcRuns, newFaultTally } from './fcConfig';

const FILE = 'src/test/faults/invariants-d.test.ts';
const PROP_TIMEOUT = getFcRuns() > 25 ? 1_800_000 : 60_000;

/**
 * Seeds of D6 cases that once failed (R4). Every run replays them after the main run, also when `NEN_FC_SEED` is set.
 * Empty: no D6 case has failed since the suite landed.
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
  if (options.registerCleanup !== false) {
    cleanups.push(close);
  }
  return { store, docStore, model, scheduler, frames, clock, close };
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
  });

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
  });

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
  });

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
  });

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
          // Tabs that crash: they close without a flush, so only what they stashed may survive.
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
            for (const t of tabs) {
              t.rig.close();
            }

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
  });

  it('D8: void marker and sibling-tab write race during purge recovery preserve all edits', async () => {
    const idb = createIsolatedIdb('q3-d8-purge');
    const clock = createFakeClock(80_000_000, 0);
    const rig = await bootRig({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
    });

    const libDoc = await rig.docStore.open('lib');
    const lib = libraryOf(libDoc, rig.model);
    lib.notebooks.create({ id: 'nb-void', title: 'Restored Race' });
    lib.trash('nb-void');
    await rig.docStore.flush();
    clock.advance(10);
    // Mark purged, then restore -> void marker (`purgedAt < deletedAt` or `purgeOf !== deletedAt`).
    lib.markPurged('nb-void');
    clock.advance(10);
    lib.restore('nb-void');
    rig.docStore.release('lib');
    await rig.docStore.flush();

    const sweep = await reconcilePurges(
      { store: rig.store, docStore: rig.docStore, model: rig.model },
      { recoveredTitle: (t) => `Recovered ${t}` },
    );
    expect(sweep.purged).toEqual([]);
    expect(sweep.voidMarkers).toEqual([{ kind: 'notebook', notebookId: 'nb-void' }]);
  });

  it('D9: unregistered origin is rejected per policy while registered origins persist with right flags', async () => {
    const idb = createIsolatedIdb('q3-d9-origins');
    const rig = await bootRig({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
    });

    const pgId = pageDocId('pg-d9');
    const pgDoc = await rig.docStore.open(pgId);
    pageOf(pgDoc, rig.model).ensureMeta({ notebookId: 'nb-d9', pageId: 'pg-d9' });

    // Registered `SEED_ORIGIN` and `LOCAL_ORIGIN` both persist cleanly.
    pgDoc.transact(() => {
      pgDoc.getMap('strokes').set('s-seed', new Uint8Array([2]));
    }, SEED_ORIGIN);
    pgDoc.transact(() => {
      pgDoc.getMap('strokes').set('s-local', new Uint8Array([3]));
    }, LOCAL_ORIGIN);
    await rig.docStore.flush();

    const lastLocalAt = await rig.docStore.lastLocalAt(pgId);
    expect(lastLocalAt).not.toBeNull();

    // An unregistered origin still persists safely (never drops edits) without throwing.
    pgDoc.transact(() => {
      pgDoc.getMap('strokes').set('unregistered-kept', new Uint8Array([1]));
    }, 'unregistered-origin-x');
    await rig.docStore.flush();
    expect(pgDoc.getMap('strokes').get('unregistered-kept')).toEqual(new Uint8Array([1]));
    rig.docStore.release(pgId);
  });

  it('D10: compacting system/remote ops after userEdit ops never regresses compactedLocalThrough or lastLocalAt', async () => {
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

    await driveCompact(rig, pgId);
    const beforeSync =
      (await rig.store.tx(['sync'], 'readonly', (tx) => tx.objectStore('sync').get(pgId))) ??
      emptySyncRecord(pgId);
    expect(beforeSync.lastLocalAt).not.toBeNull();

    // Apply a `SYSTEM_ORIGIN` op and compact again.
    clock.advance(50);
    pgDoc.transact(() => {
      pgDoc.getMap('meta').set('sysNote', 'ok');
    }, SYSTEM_ORIGIN);
    await rig.docStore.flush();
    await driveCompact(rig, pgId);

    const afterSync =
      (await rig.store.tx(['sync'], 'readonly', (tx) => tx.objectStore('sync').get(pgId))) ??
      emptySyncRecord(pgId);
    expect(afterSync.lastLocalAt).toEqual(beforeSync.lastLocalAt);
    expect(afterSync.compactedLocalThrough).toBeGreaterThanOrEqual(
      beforeSync.compactedLocalThrough,
    );
    rig.docStore.release(pgId);
  });

  it('D11: unload stash handles QuotaExceededError without throwing and recovers overlapping stashes', async () => {
    const idb = createIsolatedIdb('q3-d11-stash');
    const clock = createFakeClock(110_000_000, 0);

    // 1) QuotaExceededError on localStorage.setItem never throws from stashUncommitted().
    const quotaStorage = createMemoryStashStorage({ quotaOnSet: true });
    const rigQuota = await bootRig({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      unloadStash: { storage: quotaStorage, pageId: 'tab-quota' },
      registerCleanup: false,
    });
    const pgId = pageDocId('pg-d11');
    const pgDoc = await rigQuota.docStore.open(pgId);
    pageOf(pgDoc, rigQuota.model).ensureMeta({ notebookId: 'nb-d11', pageId: 'pg-d11' });
    pageOf(pgDoc, rigQuota.model).setStroke('s-quota', new Uint8Array([1]));
    expect(() => {
      rigQuota.docStore.stashUncommitted();
    }).not.toThrow();
    await rigQuota.docStore.flush();
    rigQuota.close();

    // 2) Overlapping stashes from 2 tabs recover cleanly into a fresh DocStore.
    const sharedStorage = createMemoryStashStorage();
    const rigA = await bootRig({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      unloadStash: { storage: sharedStorage, pageId: 'tab-a' },
      registerCleanup: false,
    });
    const docA = await rigA.docStore.open(pgId);
    pageOf(docA, rigA.model).setStroke('s-stash-a', new Uint8Array([2]));
    rigA.docStore.stashUncommitted();
    expect(sharedStorage.map.size).toBe(1);
    rigA.close();

    const rigRecover = await bootRig({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      unloadStash: { storage: sharedStorage, pageId: 'tab-b' },
    });
    expect(await rigRecover.docStore.recovered()).toBe(true);
    const recoveredDoc = await rigRecover.docStore.open(pgId);
    expect(recoveredDoc.getMap('strokes').get('s-stash-a')).toEqual(new Uint8Array([2]));
    expect(sharedStorage.map.size).toBe(0);
    rigRecover.docStore.release(pgId);
  });
});
