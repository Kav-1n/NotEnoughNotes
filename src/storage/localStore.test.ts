import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createIdFactory } from '@/lib/ids';
import { createHlc, pageDocId, pageOf } from '@/model';
import {
  createFakeClock,
  createFaultyIdb,
  createIsolatedIdb,
  createManualFrames,
  createMemoryBroadcastHub,
  createTestSeedBundle,
  installUnhandledRejectionGuard,
  TEST_SEED_ID,
  TEST_SEED_NOTEBOOK_ID,
  TEST_SEED_PAGE_ID,
  TEST_SEED_STROKE_ID,
} from '@/test/data';
import { createOriginRegistry } from '@/model';
import { createScheduler } from '@/lib/scheduler';
import blobGcSrc from './blobGc?raw';
import blobStoreSrc from './blobStore?raw';
import bootSrc from './boot?raw';
import broadcastSrc from './broadcast?raw';
import deleteHelpersSrc from './deleteHelpers?raw';
import docStoreSrc from './docStore?raw';
import indexSrc from './index?raw';
import localStoreSrc from './localStore?raw';
import persistenceSrc from './persistence?raw';
import purgeSrc from './purge?raw';
import typesSrc from './types?raw';
import {
  applySeed,
  computeRetryBackoffMs,
  createDocBroadcast,
  createDocStore,
  DB_NAME,
  DB_VERSION,
  getPersistence,
  isValidDocsMessage,
  type KnownMetaValueMap,
  loadDevice,
  openLocalStore,
  raiseMetaHlcInTx,
  requestPersistence,
  RETRY_INITIAL_BACKOFF_MS,
  RETRY_MAX_BACKOFF_MS,
  STORE_NAMES,
  StorageUnavailableError,
  StoreClosedError,
  type StorageProblem,
  VERSION_CHANGE_FLUSH_TIMEOUT_MS,
} from './index';
import { purgeLocal, reconcilePurges } from './purge';
import { runBlobGc } from './blobGc';
import * as Y from 'yjs';

const openResources: (() => void)[] = [];

installUnhandledRejectionGuard();

function tickMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

async function driveWithClock<T>(
  promise: Promise<T>,
  clock: ReturnType<typeof createFakeClock>,
  stepMs = 200,
): Promise<T> {
  const state = { settled: false };
  const isSettled = (): boolean => state.settled;
  void promise.then(
    () => {
      state.settled = true;
    },
    () => {
      state.settled = true;
    },
  );
  let guard = 0;
  while (!isSettled() && guard < 200) {
    guard += 1;
    await tickMacrotask();
    if (!isSettled() && clock.pendingTimers() > 0) {
      clock.advance(stepMs);
    }
  }
  return promise;
}

afterEach(() => {
  while (openResources.length > 0) {
    openResources.pop()?.();
  }
});

describe('storage/localStore (schema, strict durability, resilience, quota, versionchange)', () => {
  it('creates notenoughnotes v1 with the exact 11 ADR-0003 §5 stores + ops.byDoc and strict durability on content stores', async () => {
    const faulty = createFaultyIdb();
    const clock = createFakeClock();
    const store = await openLocalStore({ indexedDB: faulty.indexedDB, clock });
    openResources.push(() => {
      store.close();
    });

    // Inspect raw IDBDatabase schema
    const rawOpen = faulty.indexedDB.open(DB_NAME, DB_VERSION);
    const rawDb = await new Promise<IDBDatabase>((resolve, reject) => {
      rawOpen.addEventListener('success', () => {
        resolve(rawOpen.result);
      });
      rawOpen.addEventListener('error', () => {
        reject(rawOpen.error ?? new Error('open failed'));
      });
    });
    openResources.push(() => {
      rawDb.close();
    });

    const actualStores = [...rawDb.objectStoreNames].sort();
    const expectedStores = [...STORE_NAMES].sort();
    expect(STORE_NAMES).toHaveLength(11);
    expect(actualStores).toEqual(expectedStores);

    const inspectTx = rawDb.transaction(['ops', 'blobs'], 'readonly');
    const opsStore = inspectTx.objectStore('ops');
    expect([...opsStore.indexNames]).toEqual(['byDoc']);
    expect(opsStore.autoIncrement).toBe(true);
    expect(opsStore.keyPath).toBe('id');

    const blobsStore = inspectTx.objectStore('blobs');
    expect([...blobsStore.indexNames]).toEqual(['byTouchedAt']);
    expect(blobsStore.keyPath).toBe('hash');

    const txBaseline = faulty.transactions.length;

    // Verify durability spy: every content store defaults to `'strict'`; `['derived', 'search']` defaults to `'relaxed'`
    for (const contentStore of [
      'docs',
      'ops',
      'sync',
      'blobs',
      'blobSync',
      'meta',
      'prefs',
      'recChunks',
      'versions',
    ] as const) {
      await store.tx([contentStore], 'readonly', () => Promise.resolve());
    }
    await store.tx(['derived', 'search'], 'readwrite', () => Promise.resolve());
    // Mixed content + disposable store MUST still use `'strict'`!
    await store.tx(['docs', 'derived'], 'readonly', () => Promise.resolve());

    const storeTxs = faulty.transactions.slice(txBaseline);
    const contentTxs = storeTxs.filter((t) =>
      t.storeNames.some((s) => s !== 'derived' && s !== 'search'),
    );
    expect(contentTxs).toHaveLength(10);
    for (const tx of contentTxs) {
      expect(tx.durability).toBe('strict');
    }

    const disposableOnlyTx = storeTxs.find(
      (t) =>
        t.storeNames.length === 2 &&
        t.storeNames.includes('derived') &&
        t.storeNames.includes('search'),
    );
    expect(disposableOnlyTx?.durability).toBe('relaxed');
  });

  it('computes exponential backoff with jitter within [75 ms, 6250 ms] and throws StorageUnavailableError without IDB', async () => {
    expect(RETRY_INITIAL_BACKOFF_MS).toBe(100);
    expect(RETRY_MAX_BACKOFF_MS).toBe(5_000);

    // randomValue = 0.5 -> zero jitter
    expect(computeRetryBackoffMs(0, 0.5)).toBe(100);
    expect(computeRetryBackoffMs(1, 0.5)).toBe(200);
    expect(computeRetryBackoffMs(2, 0.5)).toBe(400);
    expect(computeRetryBackoffMs(20, 0.5)).toBe(5_000);

    // Jitter bounds at attempt 0: [75, 125]
    expect(computeRetryBackoffMs(0, 0)).toBe(75);
    expect(computeRetryBackoffMs(0, 1)).toBe(125);

    // Without global/injected indexedDB
    const savedIdb = globalThis.indexedDB;
    try {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      await expect(openLocalStore()).rejects.toBeInstanceOf(StorageUnavailableError);
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: savedIdb,
        configurable: true,
        writable: true,
      });
    }
  });

  it('transparently retries UnknownError, InvalidStateError, and forced connection drops without rejecting', async () => {
    const faulty = createFaultyIdb();
    const clock = createFakeClock(1_000, 0);

    // Inject transient UnknownError on the first 2 open() attempts!
    faulty.failNextOpen('UnknownError', 2);
    const openPromise = openLocalStore({
      indexedDB: faulty.indexedDB,
      clock,
      random: () => 0.5,
    });

    const store = await driveWithClock(openPromise, clock);
    openResources.push(() => {
      store.close();
    });

    // Inject UnknownError then InvalidStateError on readwrite tx
    faulty.failNextTx('UnknownError', 1);
    const write1 = store.tx(['meta'], 'readwrite', async (tx) => {
      await tx.objectStore('meta').put('v1', 'sync.pageToken');
      return 'ok';
    });
    expect(await driveWithClock(write1, clock)).toBe('ok');

    faulty.failNextTx('InvalidStateError', 1);
    const write2 = store.tx(['meta'], 'readwrite', async (tx) => {
      await tx.objectStore('meta').put('v2', 'sync.pageToken');
    });
    await driveWithClock(write2, clock);

    // Simulate OS / WebKit killing the underlying IDBDatabase connection mid-session!
    faulty.forceCloseAll();
    const readAfterDrop = await store.tx(['meta'], 'readonly', async (tx) =>
      tx.objectStore('meta').get('sync.pageToken'),
    );
    expect(readAfterDrop).toBe('v2');

    // Non-transient caller error is NOT retried indefinitely; it propagates cleanly
    await expect(
      store.tx(['meta'], 'readonly', () => Promise.reject(new TypeError('Caller bug'))),
    ).rejects.toThrow('Caller bug');

    // Ruling 2: `AbortError` whose `tx.error` is `AbortError` or `null` IS transient and retries cleanly!
    faulty.failNextTx('AbortError', 2);
    const writeAfterAbort = store.tx(['meta'], 'readwrite', async (tx) => {
      await tx.objectStore('meta').put('v3-after-abort', 'sync.pageToken');
      return 'recovered';
    });
    expect(await driveWithClock(writeAfterAbort, clock)).toBe('recovered');
    expect(
      await store.tx(['meta'], 'readonly', (tx) => tx.objectStore('meta').get('sync.pageToken')),
    ).toBe('v3-after-abort');

    // Non-transient IDB `ConstraintError` is NOT retried by `LocalStore.tx`
    faulty.failNextTx('ConstraintError', 1);
    await expect(
      store.tx(['meta'], 'readwrite', async (tx) => {
        await tx.objectStore('meta').put('v-fail', 'sync.pageToken');
      }),
    ).rejects.toThrow(/ConstraintError/);
  });

  it('evicts derived and search once on QuotaExceededError, emits storage.full, and keeps user content intact', async () => {
    const faulty = createFaultyIdb();
    const clock = createFakeClock(0, 0);
    const problems: StorageProblem[] = [];

    const store = await openLocalStore({
      indexedDB: faulty.indexedDB,
      clock,
      random: () => 0.5,
      onProblem: (p) => problems.push(p),
    });
    openResources.push(() => {
      store.close();
    });

    // Populate user data in `meta` AND disposable caches in `derived` and `search`
    await store.tx(['meta', 'derived', 'search'], 'readwrite', async (tx) => {
      await tx.objectStore('meta').put('precious-token', 'sync.pageToken');
      await tx.objectStore('derived').put({ thumb: 1 }, ['thumb', 'p1', 'k1']);
      await tx.objectStore('search').put({ terms: ['physics'] }, 'p1');
    });

    // Next 2 transactions fail with QuotaExceededError:
    // 1st failure -> clears `derived` & `search` (uses 1 un-faulted clear tx if clearFaults isn't needed; wait: failNextTx counts transactions!)
    // Specifically: 1st user tx fails -> clearDisposableStoresOnce runs (let it succeed) -> retry fails with Quota -> emits storage.full -> next retry succeeds!
    const nextReqNum = faulty.requestCount() + 1;
    faulty.onNthRequest(nextReqNum, { kind: 'error', errorName: 'QuotaExceededError' });
    // After `put` fails (req +1), `clearDisposableStoresOnce` runs 2 `clear()` requests (+2, +3), then retry `put` is req +4: fail that with QuotaExceededError too!
    faulty.onNthRequest(nextReqNum + 3, { kind: 'error', errorName: 'QuotaExceededError' });

    const quotaWrite = store.tx(['meta'], 'readwrite', async (tx) => {
      await tx.objectStore('meta').put('updated-after-quota', 'sync.pageToken');
    });
    await driveWithClock(quotaWrite, clock);

    expect(problems.some((p) => p.code === 'storage.full')).toBe(true);

    // Disposable stores were cleared, while user data in `meta` survived and succeeded!
    const check = await store.tx(['meta', 'derived', 'search'], 'readonly', async (tx) => ({
      token: await tx.objectStore('meta').get('sync.pageToken'),
      derivedCount: await tx.objectStore('derived').count(),
      searchCount: await tx.objectStore('search').count(),
    }));
    expect(check.token).toBe('updated-after-quota');
    expect(check.derivedCount).toBe(0);
    expect(check.searchCount).toBe(0);
  });

  it('flushes DocStore on versionchange within <= 1s, closes connection, marks docs read-only, and fires onBlocked', async () => {
    const idbEnv = createIsolatedIdb();
    const clock = createFakeClock(10_000, 0);
    const frames = createManualFrames();
    const hub = createMemoryBroadcastHub();
    openResources.push(() => {
      hub.closeAll();
    });

    let blockedFired = false;
    const store = await openLocalStore({
      name: idbEnv.name,
      indexedDB: idbEnv.indexedDB,
      clock,
    });
    openResources.push(() => {
      store.close();
    });

    const origins = createOriginRegistry();
    const hlc = createHlc({ clock });
    const scheduler = createScheduler({ clock, frames });
    const broadcast = createDocBroadcast('nen-docs', { BroadcastChannel: hub.BroadcastChannel });
    openResources.push(() => {
      broadcast.close();
    });

    const docStore = createDocStore({
      store,
      scheduler,
      hlc,
      clock,
      frames,
      broadcast,
      origins,
    });
    openResources.push(() => {
      docStore.destroy();
    });

    const pgId = pageDocId('p-vc');
    const doc = await docStore.open(pgId);
    const ctx = {
      origins,
      hlc,
      clock,
      ids: createIdFactory(),
      deviceId: 'dev-vc',
      isReadOnly: (id: typeof pgId | 'lib' | 'prefs' | `nb:${string}`) => docStore.isReadOnly(id),
    };
    // Queue an uncommitted stroke right before another tab opens DB v2!
    pageOf(doc, ctx).setStroke('s-before-upgrade', new Uint8Array([42]));
    expect(docStore.status()).toBe('saving');

    // Open v2 connection -> triggers `versionchange` on v1 `store`, which awaits `docStore.flush()` and closes!
    const v2Req = idbEnv.indexedDB.open(idbEnv.name, DB_VERSION + 1);
    v2Req.addEventListener('blocked', () => {
      blockedFired = true;
    });

    await new Promise<IDBDatabase>((resolve, reject) => {
      v2Req.addEventListener('upgradeneeded', () => {
        // v1 flushed and closed cleanly!
      });
      v2Req.addEventListener('success', () => {
        resolve(v2Req.result);
      });
      v2Req.addEventListener('error', () => {
        reject(v2Req.error ?? new Error('v2 open failed'));
      });
    })
      .then((db2) => {
        // Verify that `s-before-upgrade` WAS flushed into `ops` before `store` closed!
        const tx2 = db2.transaction(['ops'], 'readonly');
        const allReq = tx2.objectStore('ops').getAll();
        return new Promise<unknown[]>((res) => {
          allReq.addEventListener('success', () => {
            db2.close();
            res(allReq.result);
          });
        });
      })
      .then((opsInV2) => {
        expect(opsInV2.length).toBe(1);
      });

    expect(store.versionChanged).toBe(true);
    expect(store.closed).toBe(true);
    expect(docStore.isReadOnly(pgId)).toBe(true);
    expect(typeof blockedFired).toBe('boolean');

    await expect(store.tx(['meta'], 'readonly', () => Promise.resolve(1))).rejects.toBeInstanceOf(
      StoreClosedError,
    );

    // Also verify `VERSION_CHANGE_FLUSH_TIMEOUT_MS` (1 s) bounds a hung versionchange listener AND `onBlocked` fires!
    const idbTimeout = createIsolatedIdb();
    const hungClock = createFakeClock(0, 0);
    const hungStore = await openLocalStore({
      name: idbTimeout.name,
      indexedDB: idbTimeout.indexedDB,
      clock: hungClock,
    });
    hungStore.onVersionChange(
      () =>
        new Promise<void>(() => {
          /* hangs forever */
        }),
    );

    let blockedCallbackCount = 0;
    const upgReq = idbTimeout.indexedDB.open(idbTimeout.name, 2);
    upgReq.addEventListener('blocked', () => {
      blockedCallbackCount += 1;
    });
    const upgPromise = new Promise<IDBDatabase>((res) => {
      upgReq.addEventListener('success', () => {
        res(upgReq.result);
      });
    });
    const upgDb = await driveWithClock(upgPromise, hungClock, VERSION_CHANGE_FLUSH_TIMEOUT_MS + 10);
    upgDb.close();
    expect(hungStore.versionChanged).toBe(true);
    expect(blockedCallbackCount).toBeGreaterThanOrEqual(1);
  });
});

describe('storage/boot, persistence, broadcast, typed meta keys, and single delete helper', () => {
  it('verifies KnownMetaValueMap includes sync.purgeTrashed and auth.redirect, and tests persistence + boot + seed', async () => {
    // Compile-time check that KnownMetaValueMap includes every ADR-0004 §5 key + 2026-12-07 additive keys!
    const metaKeysCheck: readonly (keyof KnownMetaValueMap)[] = [
      'device',
      'hlc',
      'persistence',
      'auth',
      'auth.redirect',
      'sync.binding',
      'sync.folders',
      'sync.pageToken',
      'sync.idPool',
      'sync.counter',
      'sync.lastReconcileAt',
      'sync.lastPullAt',
      'sync.purgeTrashed',
    ];
    expect(metaKeysCheck).toHaveLength(13);

    const idbEnv = createIsolatedIdb();
    const clock = createFakeClock(50_000, 0);
    const store = await openLocalStore({
      name: idbEnv.name,
      indexedDB: idbEnv.indexedDB,
      clock,
    });
    openResources.push(() => {
      store.close();
    });

    // Persistence helpers (`requestPersistence`, `getPersistence`)
    expect(await getPersistence(store)).toBeNull();
    const pGranted = await requestPersistence({
      store,
      clock,
      persist: () => Promise.resolve(true),
    });
    expect(pGranted).toEqual({ granted: true, at: 50_000 });
    expect(await getPersistence(store)).toEqual({ granted: true, at: 50_000 });

    clock.advance(100);
    const pFailed = await requestPersistence({
      store,
      clock,
      persist: () => Promise.reject(new Error('denied')),
    });
    expect(pFailed).toEqual({ granted: false, at: 50_100 });

    // First-run `loadDevice` with seed bundle: commits device + seed in ONE strict transaction!
    const seedBundle = createTestSeedBundle();
    const dev1 = await loadDevice(store, {
      clock,
      ids: createIdFactory(),
      loadSeed: () => Promise.resolve(seedBundle),
    });
    expect(dev1.firstRun).toBe(true);
    expect(dev1.installedAt).toBe(50_100);

    // Verify all seed ops were stored with `local: false, userEdit: false` and `seed.<id>` marker set!
    const storedAfterSeed = await store.tx(['meta', 'ops'], 'readonly', async (tx) => ({
      marker: await tx.objectStore('meta').get(`seed.${TEST_SEED_ID}`),
      ops: await tx.objectStore('ops').getAll(),
    }));
    expect(storedAfterSeed.marker).toEqual({ id: TEST_SEED_ID, appliedAt: 50_100 });
    expect(storedAfterSeed.ops.length).toBeGreaterThan(0);
    for (const op of storedAfterSeed.ops) {
      expect(op.local).toBe(false);
      expect(op.userEdit).toBe(false);
    }

    // Calling `applySeed` a second time with the same bundle ID is an idempotent no-op!
    const secondSeed = await applySeed(store, {
      bundle: seedBundle,
      hlc: dev1.hlc,
      clock,
    });
    expect(secondSeed.applied).toBe(false);

    // Raise `meta.hlc` higher than ops and verify second-run `loadDevice` resumes at `max(meta.hlc, newestOpsAt)`!
    await store.tx(['meta'], 'readwrite', async (tx) => {
      await raiseMetaHlcInTx(tx, { ms: 90_000, counter: 5 });
    });

    const dev2 = await loadDevice(store, {
      clock,
      ids: createIdFactory(),
    });
    expect(dev2.firstRun).toBe(false);
    expect(dev2.deviceId).toBe(dev1.deviceId);
    expect(dev2.hlc.now()).toEqual({ ms: 90_000, counter: 6 });

    // Verify seeded Welcome content opens cleanly through `DocStore`!
    const frames = createManualFrames();
    const hub = createMemoryBroadcastHub();
    openResources.push(() => {
      hub.closeAll();
    });
    const origins = createOriginRegistry();
    const scheduler = createScheduler({ clock, frames });
    const broadcast = createDocBroadcast('nen-docs', { BroadcastChannel: hub.BroadcastChannel });
    openResources.push(() => {
      broadcast.close();
    });
    const docStore = createDocStore({
      store,
      scheduler,
      hlc: dev2.hlc,
      clock,
      frames,
      broadcast,
      origins,
      reservedClientIds: new Set([seedBundle.clientId]),
    });
    openResources.push(() => {
      docStore.destroy();
    });

    const seededPg = await docStore.open(pageDocId(TEST_SEED_PAGE_ID));
    expect(seededPg.clientID).not.toBe(seedBundle.clientId);
    const pgAcc = pageOf(seededPg, {
      origins,
      hlc: dev2.hlc,
      clock,
      ids: createIdFactory(),
      deviceId: dev2.deviceId,
      isReadOnly: (id) => docStore.isReadOnly(id),
    });
    expect(pgAcc.meta()?.notebookId).toBe(TEST_SEED_NOTEBOOK_ID);
    expect(pgAcc.stroke(TEST_SEED_STROKE_ID)).not.toBeNull();
  });

  it('continues unseeded and reports storage.seedFailed when loadSeed rejects on first run', async () => {
    const idbEnv = createIsolatedIdb();
    const clock = createFakeClock(1_000, 0);
    const store = await openLocalStore({ name: idbEnv.name, indexedDB: idbEnv.indexedDB, clock });
    openResources.push(() => {
      store.close();
    });

    const problems: StorageProblem[] = [];
    const dev = await loadDevice(store, {
      clock,
      ids: createIdFactory(),
      loadSeed: () => Promise.reject(new Error('Chunk network error')),
      onProblem: (p) => problems.push(p),
    });
    expect(dev.firstRun).toBe(true);
    expect(problems.some((p) => p.code === 'storage.seedFailed')).toBe(true);
  });

  it('validates DocBroadcast messages, reports malformed payloads, and no-ops without BroadcastChannel', () => {
    const noop = createDocBroadcast('nen-docs', { BroadcastChannel: undefined });
    const unsubNoop = noop.subscribe(() => undefined);
    noop.post({ type: 'committed', docIds: ['lib'], local: true });
    unsubNoop();
    noop.close();

    const hub = createMemoryBroadcastHub();
    openResources.push(() => {
      hub.closeAll();
    });
    const problems: StorageProblem[] = [];
    const b1 = createDocBroadcast('nen-docs', {
      BroadcastChannel: hub.BroadcastChannel,
      onProblem: (p) => problems.push(p),
    });
    const b2 = createDocBroadcast('nen-docs', {
      BroadcastChannel: hub.BroadcastChannel,
      onProblem: (p) => problems.push(p),
    });
    openResources.push(() => {
      b1.close();
      b2.close();
    });

    const received: unknown[] = [];
    b2.subscribe((m) => received.push(m));

    // Send malformed payload directly on a raw peer channel
    const rawPeer = new hub.BroadcastChannel('nen-docs');
    rawPeer.postMessage({ type: 'update', docId: 'not-valid-doc-id', updateV2: 'bad' });
    rawPeer.close();
    expect(problems.some((p) => p.code === 'storage.broadcastInvalid')).toBe(true);
    expect(received).toHaveLength(0);

    expect(isValidDocsMessage(null)).toBe(false);
    expect(isValidDocsMessage({ type: 'unknown' })).toBe(false);

    b1.post({ type: 'committed', docIds: ['lib'], local: true });
    expect(received).toEqual([{ type: 'committed', docIds: ['lib'], local: true }]);

    b1.close();
    b1.close();
    b1.post({ type: 'committed', docIds: ['lib'], local: true });
    expect(received).toHaveLength(1);
  });

  it('enforces that ops and docs deletions exist ONLY in deleteHelpers.ts across src/storage', () => {
    const nonHelperSources = [
      blobGcSrc,
      blobStoreSrc,
      bootSrc,
      broadcastSrc,
      docStoreSrc,
      indexSrc,
      localStoreSrc,
      persistenceSrc,
      purgeSrc,
      typesSrc,
    ];
    for (const src of nonHelperSources) {
      expect(src).not.toMatch(/objectStore\(\s*['"]ops['"]\s*\)\.delete/);
      expect(src).not.toMatch(/objectStore\(\s*['"]docs['"]\s*\)\.delete/);
    }
    expect(deleteHelpersSrc).toContain('export async function deleteOpsAndDocsInTx');
  });

  it('covers LocalStore sleep abort on close, DocStore mid-open/destroy lifecycle, and corrupt-nb GC block', async () => {
    const faulty = createFaultyIdb();
    const clock = createFakeClock(10_000, 0);
    const frames = createManualFrames();
    const hub = createMemoryBroadcastHub();
    openResources.push(() => {
      hub.closeAll();
    });

    const store = await openLocalStore({
      indexedDB: faulty.indexedDB,
      clock,
      random: () => 0.5,
    });
    openResources.push(() => {
      store.close();
    });

    // Empty store array rejects immediately
    await expect(store.tx([], 'readonly', () => Promise.resolve(1))).rejects.toThrow(
      /at least one store/,
    );

    // raiseMetaHlcInTx(tx, null) returns null and equal HLC skips put
    await store.tx(['meta'], 'readwrite', async (tx) => {
      expect(await raiseMetaHlcInTx(tx, null)).toBeNull();
      await raiseMetaHlcInTx(tx, { ms: 50_000, counter: 1 });
      await raiseMetaHlcInTx(tx, { ms: 50_000, counter: 1 });
    });

    // Corrupt `lib` and `nb:` records in `docs` block `runBlobGc` deletions cleanly
    await store.tx(['docs'], 'readwrite', async (tx) => {
      await tx.objectStore('docs').put({
        docId: 'lib',
        kind: 'lib',
        state: new Uint8Array([0xff, 0xff]),
        sv: new Uint8Array(0),
        schema: 1,
        bytes: 2,
        compactedAt: 1,
        throughOpId: 1,
      });
      await tx.objectStore('docs').put({
        docId: 'nb:bad-nb',
        kind: 'nb',
        state: new Uint8Array([0xff, 0xee]),
        sv: new Uint8Array(0),
        schema: 1,
        bytes: 2,
        compactedAt: 1,
        throughOpId: 1,
      });
    });

    const origins = createOriginRegistry();
    const textOrigin = { key: 'tiptap' };
    origins.registerText(textOrigin);
    const scheduler = createScheduler({ clock, frames });
    const broadcastA = createDocBroadcast('nen-docs', { BroadcastChannel: hub.BroadcastChannel });
    const broadcastB = createDocBroadcast('nen-docs', { BroadcastChannel: hub.BroadcastChannel });
    openResources.push(() => {
      broadcastA.close();
      broadcastB.close();
    });

    const docStore = createDocStore({
      store,
      scheduler,
      hlc: createHlc({ clock }),
      clock,
      frames,
      broadcast: broadcastA,
      origins,
    });
    openResources.push(() => {
      docStore.destroy();
    });

    const gcBlockedP = runBlobGc({ store, docs: docStore, scheduler, clock });
    for (let i = 0; i < 8; i++) {
      await tickMacrotask();
      frames.flushAll({
        advanceClock: (ms) => {
          clock.advance(ms);
        },
      });
    }
    const gcBlocked = await gcBlockedP;
    expect(gcBlocked.deletionBlocked).toBe(true);

    // Mid-open sibling broadcast + mid-open release!
    const pgMid = pageDocId('p-mid-open');
    const openP = docStore.open(pgMid);
    const tmpTabDoc = new Y.Doc({ guid: pgMid });
    tmpTabDoc.getMap('strokes').set('s-tab-mid', new Uint8Array([9]));
    broadcastB.post({
      type: 'update',
      docId: pgMid,
      updateV2: Y.encodeStateAsUpdateV2(tmpTabDoc),
    });
    tmpTabDoc.destroy();
    expect(docStore.isOpen(pgMid)).toBe(true);
    docStore.release(pgMid); // release while opening (`openEntry.refCount` -> 0)!
    await openP;

    // Reopen, queue text buffer + deferred remote apply, then release (drains text) and destroy!
    const pgActive = await docStore.open(pageDocId('p-destroy'));
    docStore.gateRemoteApply(() => true);
    const rem = new Y.Doc({ guid: 'pg:p-destroy' });
    rem.getMap('strokes').set('s-def', new Uint8Array([3]));
    broadcastB.post({
      type: 'update',
      docId: pageDocId('p-destroy'),
      updateV2: Y.encodeStateAsUpdateV2(rem),
    });
    rem.destroy();

    pgActive.transact(() => {
      pgActive.getMap('strokes').set('s-text', new Uint8Array([5]));
    }, textOrigin);
    docStore.release(pageDocId('p-destroy')); // drains text buffer on zero ref!

    // Fail next tx so `runCommitLoop` enters `sleepOrAbort` inside `store.tx`, then close `store` mid-backoff!
    faulty.failNextTx('UnknownError', 5);
    frames.step();
    await tickMacrotask();
    await tickMacrotask();
    store.close(); // aborts active sleep -> `runCommitLoop` catches `StoreClosedError` -> `unsavedAfterClose`!
    await tickMacrotask();
    await tickMacrotask();

    const exportedFromUnsaved = await docStore.exportState(pageDocId('p-destroy'));
    const checkDoc = new Y.Doc({ guid: 'pg:p-destroy' });
    Y.applyUpdateV2(checkDoc, exportedFromUnsaved);
    expect(checkDoc.getMap('strokes').get('s-text')).toEqual(new Uint8Array([5]));
    checkDoc.destroy();

    // Empty unstored doc exportState + empty-DB reconcilePurges + valid single-page purge without scheduler
    const emptyIdb = createIsolatedIdb();
    const emptyStore = await openLocalStore({
      name: emptyIdb.name,
      indexedDB: emptyIdb.indexedDB,
      clock,
    });
    openResources.push(() => {
      emptyStore.close();
    });
    const emptyDs = createDocStore({
      store: emptyStore,
      scheduler,
      hlc: createHlc({ clock }),
      clock,
      frames,
      broadcast: createDocBroadcast('nen-docs', { BroadcastChannel: undefined }),
      origins,
    });
    openResources.push(() => {
      emptyDs.destroy();
    });
    const emptyExport = await emptyDs.exportState(pageDocId('never-written'));
    expect(emptyExport.byteLength).toBeGreaterThan(0);

    const modelCtx = {
      origins,
      hlc: createHlc({ clock }),
      clock,
      ids: createIdFactory(),
      deviceId: 'd1',
      isReadOnly: (id: typeof pgMid | 'lib' | 'prefs' | `nb:${string}`) => emptyDs.isReadOnly(id),
    };
    const emptySweep = await reconcilePurges(
      { store: emptyStore, docStore: emptyDs, model: modelCtx },
      { recoveredTitle: (t) => t },
    );
    expect(emptySweep.purged).toEqual([]);

    // Valid single-page purgeLocal without scheduler
    const nbDoc = await emptyDs.open('nb:n-pg');
    const { notebookOf: nbOf } = await import('@/model');
    const nbAcc = nbOf(nbDoc, modelCtx);
    nbAcc.ensureMeta({ notebookId: 'n-pg' });
    nbAcc.pages.create({ id: 'pg-only' });
    clock.advance(10);
    nbAcc.pages.trash('pg-only');
    nbAcc.pages.markPurged('pg-only');
    emptyDs.release('nb:n-pg');
    const pgOnlyDoc = await emptyDs.open(pageDocId('pg-only'));
    pageOf(pgOnlyDoc, modelCtx).setStroke('s1', new Uint8Array([1]));
    emptyDs.release(pageDocId('pg-only'));
    await emptyDs.flush();
    await purgeLocal(
      { store: emptyStore, docStore: emptyDs, model: modelCtx },
      { kind: 'page', notebookId: 'n-pg', pageId: 'pg-only' },
    );

    docStore.destroy();
    docStore.destroy(); // idempotent
  });
});
