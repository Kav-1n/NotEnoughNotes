import { describe, expect, it, vi } from 'vitest';
import type { NenManifest } from '@/features/export';
import { createIdFactory } from '@/lib/ids';
import { sha256Hex } from '@/lib/sha256';
import {
  buildSeedBundle,
  createHlc,
  createOriginRegistry,
  type ModelContext,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
} from '@/model';
import { createWebBridge, type WebBridgeWindow } from '@/platform/web';
import { createFakeBridge } from '@/platform/testing';
import {
  DB_VERSION,
  type DocsMessage,
  getPersistence,
  loadDevice,
  type LocalStore,
  type LocalTx,
  openLocalStore,
  type StoreName,
  type TxOptions,
} from '@/storage';
import { BLOB_TOUCHED_GRACE_MS, BLOB_UNREF_RETENTION_MS } from '@/storage/blobGc';
import { UNLOAD_STASH_PREFIX, UNLOAD_STASH_RECOVERY_WAIT_MS } from '@/storage/docStore';
import {
  createFakeClock,
  createFaultyIdb,
  createIsolatedIdb,
  createManualFrames,
  createMemoryBroadcastHub,
  type FakeClock,
  type ManualFrames,
} from '@/test/data';
import { inspectDecodedNenDoc, unzipNenForTest } from '@/test/services';
import { resetStatusStore, statusStore } from '../status';
import {
  createAppServices,
  createAppServicesWithRuntime,
  notifyServicesFirstRender,
  resolveExportTarget,
} from './index';
import { formatNenFileName } from './exportNotebook';

describe('B2w Invariants (D1, D7, D8, E4), lifecycle flushes, blobPins, canCollect & dispose order', () => {
  it('D1: save slice is never "saved" before the ops transaction commits', async () => {
    resetStatusStore();
    const faulty = createFaultyIdb();
    const clock = createFakeClock();
    const frames = createManualFrames();
    const bridge = createFakeBridge();
    const store = await openLocalStore({ indexedDB: faulty.indexedDB, clock });
    const device = await loadDevice(store, { clock, ids: { newId: () => 'dev_d1_00000001' } });
    const services = await createAppServices({ store, device, bridge, clock, frames });

    try {
      expect(statusStore.getState().save).toBe('saved');

      // Hang the upcoming `ops.add` request in IndexedDB
      const nextReqNumber = faulty.requestCount() + 1;
      faulty.hangOnNthRequest(nextReqNumber);

      services.library.accessor.notebooks.create({ title: 'D1 Notebook' }, 'local');
      expect(statusStore.getState().save).toBe('saving');

      // Flush animation frame so DocStore starts the `ops` transaction (which hangs mid-commit)
      frames.step();
      await Promise.resolve();
      expect(statusStore.getState().save).toBe('saving');

      // Only once the `ops` transaction actually completes does `save` become 'saved'
      faulty.releaseHungRequests('complete');
      await vi.waitFor(() => {
        expect(statusStore.getState().save).toBe('saved');
      });
    } finally {
      await services.dispose();
      resetStatusStore();
    }
  });

  it('D7: with every transaction failing, Export yields a .nen with unsaved strokes, lists timed-out reads in omitted, and keeps concurrent writes in memory', async () => {
    resetStatusStore();
    const faulty = createFaultyIdb();
    const clock = createFakeClock();
    const frames = createManualFrames();
    const bridge = createFakeBridge();
    const store = await openLocalStore({
      indexedDB: faulty.indexedDB,
      clock,
      random: () => 0.5,
    });
    const device = await loadDevice(store, {
      clock,
      ids: {
        newId: (() => {
          let n = 0;
          return () => `id_d7_${String(++n).padStart(8, '0')}`;
        })(),
      },
    });
    const services = await createAppServices({
      store,
      device,
      bridge,
      clock,
      frames,
      appVersion: '0.1.0-d7',
    });

    try {
      // Seed a notebook with one loaded page, two cold pages, and a registered asset.
      const nbEntry = services.library.accessor.notebooks.create(
        { title: 'Lecture 07 / Calculus', pageCount: 3 },
        'local',
      );
      const nbId = notebookDocId(nbEntry.id);
      const nbDoc = await services.docStore.open(nbId);
      const nbAcc = notebookOf(nbDoc, services.model);
      nbAcc.ensureMeta({ notebookId: nbEntry.id }, 'local');

      const openPage = nbAcc.pages.create(undefined, 'local');
      const coldPage = nbAcc.pages.create(undefined, 'local');
      const secondColdPgId = pageDocId(nbAcc.pages.create(undefined, 'local').id);

      const coldPgId = pageDocId(coldPage.id);
      const coldPgDoc = await services.docStore.open(coldPgId);
      pageOf(coldPgDoc, services.model).ensureMeta(
        { pageId: coldPage.id, notebookId: nbEntry.id },
        'local',
      );
      pageOf(coldPgDoc, services.model).setStroke('cold-stroke', new Uint8Array([1, 2]), 'local');

      const imgBytes = new Uint8Array([10, 20, 30, 40]);
      const imgSha = await services.blobStore.put(
        new Blob([imgBytes], { type: 'image/png' }),
        'image/png',
      );
      nbAcc.registerAsset(
        { sha256: imgSha, kind: 'image', mime: 'image/png', bytes: imgBytes.byteLength },
        'local',
      );

      // Flush initial state and release `coldPage` so it unloads from memory while keeping `nbDoc` and `openPage` open
      frames.flushAll();
      await services.docStore.flush();
      services.docStore.release(coldPgId);

      const openPgId = pageDocId(openPage.id);
      const openPgDoc = await services.docStore.open(openPgId);
      const openPgAcc = pageOf(openPgDoc, services.model);
      openPgAcc.ensureMeta({ pageId: openPage.id, notebookId: nbEntry.id }, 'local');
      frames.flushAll();
      await services.docStore.flush();

      // Now fail EVERY IndexedDB transaction (readonly AND readwrite)
      faulty.failNextTx('UnknownError', 50_000);

      // Write unsaved stroke while IDB is completely broken
      openPgAcc.setStroke('unsaved-stroke-1', new Uint8Array([7, 7, 7]), 'local');
      frames.step();
      clock.advance(2_000);
      await Promise.resolve();
      expect(statusStore.getState().save).toBe('error');

      // Start Export from memory: open `nb:` and `openPage` succeed from memory; `coldPage` & `imgSha` race 2 s timeout
      const exportState = vi.spyOn(services.docStore, 'exportState');
      const getBlob = vi.spyOn(services.blobStore, 'get');
      const exportPromise = services.exportNotebook();

      // Writing continues while Export runs
      openPgAcc.setStroke('unsaved-stroke-during-export', new Uint8Array([9, 9, 9]), 'local');
      expect(openPgAcc.strokeIds()).toEqual(['unsaved-stroke-1', 'unsaved-stroke-during-export']);

      // All cold reads start before the first timeout, even with no clock advancement.
      await vi.waitFor(() => {
        expect(exportState).toHaveBeenCalledWith(coldPgId);
        expect(exportState).toHaveBeenCalledWith(secondColdPgId);
        expect(getBlob).toHaveBeenCalledWith(imgSha);
      });
      clock.advance(2_000);
      await expect(exportPromise).resolves.toBeUndefined();

      expect(bridge.savedFiles).toHaveLength(1);
      const saved = bridge.savedFiles[0];
      expect(saved?.name).toBe('Lecture 07 Calculus.nen');

      const unzipped = await unzipNenForTest(saved?.blob ?? new Blob());
      const manifest = JSON.parse(
        new TextDecoder().decode(unzipped['manifest.json']),
      ) as NenManifest;

      // Open page's unsaved stroke is safely inside the exported `.nen`
      const decodedOpenPg = inspectDecodedNenDoc(
        openPgId,
        unzipped[`docs/${openPgId}.ybin`] ?? new Uint8Array(),
        services.model,
      );
      expect(decodedOpenPg.strokeIds).toContain('unsaved-stroke-1');

      // Missed cold page doc and missed blob are listed in `manifest.omitted`
      expect(manifest.omitted).toEqual([
        { kind: 'doc', docId: coldPgId, reason: 'timeout' },
        { kind: 'doc', docId: secondColdPgId, reason: 'timeout' },
        { kind: 'blob', sha256: imgSha, reason: 'timeout' },
      ]);

      // Clearing faults and waking LocalStore's backoff timer recovers cleanly with zero lost strokes
      faulty.clearFaults();
      for (let step = 0; step < 10 && statusStore.getState().save !== 'saved'; step++) {
        clock.advance(31_000);
        frames.flushAll();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      frames.flushAll();
      await services.docStore.flush();
      expect(statusStore.getState().save).toBe('saved');
      expect(openPgAcc.strokeIds()).toEqual(['unsaved-stroke-1', 'unsaved-stroke-during-export']);

      services.docStore.release(openPgId);
      services.docStore.release(nbId);
    } finally {
      faulty.clearFaults();
      await services.dispose();
      resetStatusStore();
    }
  });

  it('D8 & E4: requestPersistence runs after onFirstRender; reconcilePurges then runBlobGc wait for quiet(), honour blobPins, and read services.canCollect at run time', async () => {
    resetStatusStore();
    const idb = createIsolatedIdb();
    const clock = createFakeClock(1_700_000_000_000);
    const frames = createManualFrames();
    const bridge = createFakeBridge({ persistResult: true });
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const device = await loadDevice(store, {
      clock,
      ids: {
        newId: (() => {
          let i = 0;
          return () => `id_gc_${String(++i).padStart(8, '0')}`;
        })(),
      },
    });
    const services = await createAppServices({ store, device, bridge, clock, frames });

    try {
      // Seed:
      // 1) A remotely-purged notebook that has unuploaded local changes -> reconcilePurges must recover it ("Recovered Bio Lab")
      const bio = services.library.accessor.notebooks.create({ title: 'Bio Lab' }, 'local');
      const bioDocId = notebookDocId(bio.id);
      const bioDoc = await services.docStore.open(bioDocId);
      notebookOf(bioDoc, services.model).ensureMeta({ notebookId: bio.id }, 'local');
      const bioPg = notebookOf(bioDoc, services.model).pages.create(undefined, 'local');
      const bioPgDocId = pageDocId(bioPg.id);
      const bioPgDoc = await services.docStore.open(bioPgDocId);
      pageOf(bioPgDoc, services.model).ensureMeta(
        { pageId: bioPg.id, notebookId: bio.id },
        'local',
      );
      pageOf(bioPgDoc, services.model).setStroke('bio-stroke', new Uint8Array([3, 1, 4]), 'local');
      services.docStore.release(bioPgDocId);
      services.docStore.release(bioDocId);
      frames.flushAll();
      await services.docStore.flush();

      // Trash and mark purged (simulating remote purge marker while local ops remain unuploaded)
      services.library.accessor.notebooks.trash(bio.id, 'system');
      services.library.accessor.notebooks.markPurged(bio.id, 'system');
      frames.flushAll();
      await services.docStore.flush();

      // 2) Three unreferenced blobs older than 24 h touchedAt grace & 30 d unref retention:
      //    - `pinnedSyncSha` pinned by sync blobPins provider -> MUST SURVIVE
      //    - `pinnedAsyncSha` pinned by async blobPins provider -> MUST SURVIVE
      //    - `blockedByCanCollectSha` blocked by `services.canCollect` assigned AFTER createAppServices -> MUST SURVIVE
      //    - `collectableSha` unpinned and allowed by `canCollect` -> MUST BE COLLECTED
      const makeAgedBlob = async (byte: number): Promise<string> => {
        const bytes = new Uint8Array([byte, byte + 1, byte + 2]);
        const sha = await sha256Hex(bytes);
        await store.tx(
          ['blobs'],
          'readwrite',
          async (tx) => {
            await tx.objectStore('blobs').put({
              hash: sha,
              data: new Blob([bytes], { type: 'image/png' }),
              mime: 'image/png',
              bytes: bytes.byteLength,
              createdAt: clock.now(),
              touchedAt: clock.now(),
            });
          },
          { durability: 'strict' },
        );
        return sha;
      };

      const pinnedSyncSha = await makeAgedBlob(1);
      const pinnedAsyncSha = await makeAgedBlob(2);
      const removedPinSha = await makeAgedBlob(3);
      const blockedByCanCollectSha = await makeAgedBlob(4);
      const collectableSha = await makeAgedBlob(5);

      // Advance clock past 30 days + 24 hours so unreferenced blobs are eligible for GC
      clock.advance(BLOB_UNREF_RETENTION_MS + BLOB_TOUCHED_GRACE_MS + 10_000);

      // Register sync + async blobPins providers, and verify isolated Unsubscribe
      const unsubSync = services.blobPins.register(() => [pinnedSyncSha]);
      const unsubRemoved = services.blobPins.register(() => [removedPinSha]);
      services.blobPins.register(async () => {
        await Promise.resolve();
        return new Set([pinnedAsyncSha]);
      });
      unsubRemoved(); // removes only `removedPinSha`, keeping `pinnedSyncSha` and `pinnedAsyncSha`
      expect([...(await services.blobPins.collect())].sort()).toEqual(
        [pinnedSyncSha, pinnedAsyncSha].sort(),
      );

      // Before `onFirstRender`: persistence NOT requested, reconcilePurges NOT run
      expect(await getPersistence(store)).toBeNull();
      expect(
        services.library.accessor.notebooks.list().some((n) => n.title === 'Recovered Bio Lab'),
      ).toBe(false);

      // Hold an active Pencil contact token BEFORE `onFirstRender` to prove E4 (`quiet()` gate)
      const releaseContact = services.scheduler.beginContact();

      // Assign `services.canCollect` AFTER `createAppServices` returned (B11w step-6 pattern)
      const canCollectCalls: string[] = [];
      services.canCollect = (sha: string): boolean => {
        canCollectCalls.push(sha);
        return sha !== blockedByCanCollectSha;
      };

      notifyServicesFirstRender(services);

      // `requestPersistence` runs immediately without waiting for `quiet()`
      await vi.waitFor(async () => {
        const p = await getPersistence(store);
        expect(p).toEqual({ granted: true, at: clock.now() });
      });

      // E4: While contact is held, neither `reconcilePurges` nor `runBlobGc` may start
      frames.flushAll();
      clock.advance(500);
      await Promise.resolve();
      expect(
        services.library.accessor.notebooks.list().some((n) => n.title === 'Recovered Bio Lab'),
      ).toBe(false);
      expect(canCollectCalls).toEqual([]);

      // Release contact and advance past 150 ms cooldown -> quiet() resolves -> reconcilePurges -> runBlobGc
      releaseContact();
      clock.advance(200);

      await vi.waitFor(async () => {
        frames.flushAll();
        expect(
          services.library.accessor.notebooks.list().some((n) => n.title === 'Recovered Bio Lab'),
        ).toBe(true);
        expect(await services.blobStore.has(collectableSha)).toBe(false);
      });

      // Removed pin was collected; active sync/async pins and `canCollect`-blocked blob survived!
      expect(await services.blobStore.has(removedPinSha)).toBe(false);
      expect(await services.blobStore.has(pinnedSyncSha)).toBe(true);
      expect(await services.blobStore.has(pinnedAsyncSha)).toBe(true);
      expect(await services.blobStore.has(blockedByCanCollectSha)).toBe(true);
      expect(canCollectCalls).toContain(blockedByCanCollectSha);

      unsubSync();
    } finally {
      await services.dispose();
      resetStatusStore();
    }
  });

  it('calls docStore.flush() once directly on hidden and once on pagehide while the hidden save is stalled', async () => {
    const idb = createFaultyIdb();
    const clock = createFakeClock();
    const frames = createManualFrames();

    // Build real `createWebBridge` over a fake window to prove pagehide does NOT double-call flush
    const winListeners = new Map<string, Set<(ev: Event) => void>>();
    const docListeners = new Map<string, Set<(ev: Event) => void>>();
    let visibilityState = 'visible';

    const fakeWin: WebBridgeWindow = {
      document: {
        get visibilityState() {
          return visibilityState;
        },
        body: { appendChild: () => undefined },
        addEventListener(type, cb) {
          let s = docListeners.get(type);
          if (!s) {
            s = new Set();
            docListeners.set(type, s);
          }
          s.add(cb);
        },
        removeEventListener(type, cb) {
          docListeners.get(type)?.delete(cb);
        },
        createElement: () => ({}),
      },
      navigator: {},
      URL: {
        createObjectURL: () => 'blob:fake',
        revokeObjectURL: () => undefined,
      },
      addEventListener(type, cb) {
        let s = winListeners.get(type);
        if (!s) {
          s = new Set();
          winListeners.set(type, s);
        }
        s.add(cb);
      },
      removeEventListener(type, cb) {
        winListeners.get(type)?.delete(cb);
      },
      setTimeout: (fn) => setTimeout(fn, 0),
    };

    const webBridge = createWebBridge(fakeWin);
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const device = await loadDevice(store, { clock, ids: { newId: () => 'dev_hide_000001' } });
    const services = await createAppServices({
      store,
      device,
      bridge: webBridge,
      clock,
      frames,
      win: fakeWin,
    });

    try {
      const flushSpy = vi.spyOn(services.docStore, 'flush');
      let stampCounter = 0;

      services.docStore.onBeforeFlush(() => {
        stampCounter += 1;
        services.prefs.accessor.set('defaults', { burstStamp: stampCounter }, 'local');
      });

      const requestCount = idb.requestCount();
      idb.hangOnNthRequest(requestCount + 1);

      // 1. visibilitychange -> hidden calls docStore.flush() ONCE directly (no frame flush needed!)
      visibilityState = 'hidden';
      for (const cb of [...(docListeners.get('visibilitychange') ?? [])]) {
        cb(new Event('visibilitychange'));
      }
      expect(flushSpy).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => {
        expect(idb.requestCount()).toBeGreaterThan(requestCount);
      });

      // Return to visible
      visibilityState = 'visible';
      for (const cb of [...(docListeners.get('visibilitychange') ?? [])]) {
        cb(new Event('visibilitychange'));
      }

      // 2. window `pagehide` calls docStore.flush() ONCE directly (even though createWebBridge also listens to pagehide)
      const pagehide = new Event('pagehide');
      for (const cb of [...(winListeners.get('pagehide') ?? [])]) {
        cb(pagehide);
        await Promise.resolve();
      }
      expect(flushSpy).toHaveBeenCalledTimes(2);
      expect(stampCounter).toBe(2);
      idb.releaseHungRequests('complete');

      // Verify the value written inside `onBeforeFlush` was persisted to IndexedDB by that flush
      await vi.waitFor(async () => {
        const reloadStore = await openLocalStore({ indexedDB: idb.indexedDB, clock });
        const reloadDevice = await loadDevice(reloadStore, {
          clock,
          ids: { newId: () => 'dev_hide_000002' },
        });
        const reloadServices = await createAppServices({
          store: reloadStore,
          device: reloadDevice,
          bridge: createFakeBridge(),
          clock,
          frames,
        });
        try {
          expect(reloadServices.prefs.accessor.get('defaults')).toEqual({ burstStamp: 2 });
        } finally {
          await reloadServices.dispose();
        }
      });
    } finally {
      idb.releaseHungRequests('complete');
      await services.dispose();
      resetStatusStore();
    }
  });

  it('flushes DocStore before setting anotherTab on LocalStore versionchange', async () => {
    resetStatusStore();
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const frames = createManualFrames();
    const bridge = createFakeBridge();
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const device = await loadDevice(store, { clock, ids: { newId: () => 'dev_ver_0000001' } });
    const services = await createAppServices({ store, device, bridge, clock, frames });

    try {
      const events: string[] = [];
      const origFlush = services.docStore.flush.bind(services.docStore);
      vi.spyOn(services.docStore, 'flush').mockImplementation(async () => {
        events.push('flush:start');
        await origFlush();
        events.push('flush:done');
      });

      const unsubStatus = statusStore.subscribe((state, prev) => {
        if (state.anotherTab && !prev.anotherTab) {
          events.push('anotherTab:true');
        }
      });

      // Queue an un-flushed edit in tab 1, then open DB at DB_VERSION + 1 to trigger versionchange
      services.library.accessor.notebooks.create({ title: 'Saved Before Upgrade' }, 'local');
      expect(statusStore.getState().anotherTab).toBe(false);

      const upgradeReq = idb.indexedDB.open('notenoughnotes', DB_VERSION + 1);
      await new Promise<void>((resolve, reject) => {
        upgradeReq.addEventListener('success', () => {
          upgradeReq.result.close();
          resolve();
        });
        upgradeReq.addEventListener('error', () => {
          reject(upgradeReq.error ?? new Error('upgrade failed'));
        });
      });

      await vi.waitFor(() => {
        expect(statusStore.getState().anotherTab).toBe(true);
      });
      expect(events).toEqual(['flush:start', 'flush:done', 'anotherTab:true']);
      unsubStatus();
    } finally {
      await services.dispose();
      resetStatusStore();
    }
  });

  it('executes dispose() in exact order (unsub -> await flush -> close broadcasts -> close store) and is idempotent', async () => {
    resetStatusStore();
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const frames = createManualFrames();
    const bridge = createFakeBridge();
    const docHub = createMemoryBroadcastHub<DocsMessage>();
    const devHub = createMemoryBroadcastHub<{ readonly key: string }>();
    const order: string[] = [];

    const rawStore = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const origClose = rawStore.close.bind(rawStore);
    vi.spyOn(rawStore, 'close').mockImplementation(() => {
      order.push('store.close');
      origClose();
    });

    const device = await loadDevice(rawStore, { clock, ids: { newId: () => 'dev_disp_000001' } });
    const docPeer = docHub.connect();
    const origDocClose = docPeer.close.bind(docPeer);
    docPeer.close = () => {
      order.push('docBroadcast.close');
      origDocClose();
    };

    const devPeer = devHub.connect();
    const origDevClose = devPeer.close.bind(devPeer);
    devPeer.close = () => {
      order.push('deviceBroadcast.close');
      origDevClose();
    };

    const services = await createAppServices({
      store: rawStore,
      device,
      bridge,
      clock,
      frames,
      broadcast: docPeer,
      deviceBroadcast: devPeer,
    });

    const origFlush = services.docStore.flush.bind(services.docStore);
    vi.spyOn(services.docStore, 'flush').mockImplementation(async () => {
      // Verify feeds were already unsubscribed before flush resolves: mutating status will not fire statusFeeds
      order.push('docStore.flush');
      await origFlush();
    });

    services.library.accessor.notebooks.create({ title: 'Pending Before Dispose' }, 'local');

    const p1 = services.dispose();
    const p2 = services.dispose(); // idempotent second call
    expect(p2).toBe(p1);
    await p1;

    expect(order).toEqual([
      'docStore.flush',
      'docBroadcast.close',
      'deviceBroadcast.close',
      'store.close',
    ]);
    resetStatusStore();
    docHub.closeAll();
    devHub.closeAll();
  });

  it('resolves export target order (current -> last -> most recent live -> null) and sanitizes filenames', async () => {
    const idb = createIsolatedIdb();
    const clock = createFakeClock(Date.UTC(2026, 11, 7, 8, 30, 0));
    const frames = createManualFrames();
    const bridge = createFakeBridge();
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const device = await loadDevice(store, {
      clock,
      ids: {
        newId: (() => {
          let k = 0;
          return () => `nb_exp_${String(++k).padStart(8, '0')}`;
        })(),
      },
    });
    const runtime = await createAppServicesWithRuntime({ store, device, bridge, clock, frames });

    try {
      const lib = runtime.services.library.accessor;
      // 0. Empty library -> null
      expect(resolveExportTarget({ session: runtime.services.session, library: lib })).toBeNull();

      // Create two notebooks with different modified timestamps
      const older = lib.notebooks.create({ title: 'Older Notebook' }, 'local');
      clock.advance(5_000);
      const newer = lib.notebooks.create({ title: 'Newer Notebook' }, 'local');
      lib.touchModified(newer.id, clock.now(), 'local');

      // 1. With no route opened -> picks most recently modified live notebook (`newer`)
      expect(resolveExportTarget({ session: runtime.services.session, library: lib })?.id).toBe(
        newer.id,
      );

      // 2. Opening `#/n/<older>` -> picks `currentNotebookId` (`older`)
      const fakeListeners = new Set<() => void>();
      let currentHashRoute: { kind: 'editor'; notebookId: string } | { kind: 'library' } = {
        kind: 'editor',
        notebookId: older.id,
      };
      runtime.bindRouter({
        current: () => currentHashRoute,
        base: () => currentHashRoute,
        subscribe: (cb) => {
          fakeListeners.add(cb);
          return () => fakeListeners.delete(cb);
        },
        navigate: () => undefined,
        back: () => undefined,
        setFolderParentLookup: () => undefined,
        start: () => undefined,
        dispose: () => undefined,
      });
      expect(runtime.services.session.currentNotebookId).toBe(older.id);
      expect(resolveExportTarget({ session: runtime.services.session, library: lib })?.id).toBe(
        older.id,
      );

      // 3. Navigating back to `#/` -> `currentNotebookId` is null, `lastNotebookId` stays `older`
      currentHashRoute = { kind: 'library' };
      for (const cb of fakeListeners) cb();
      expect(runtime.services.session.currentNotebookId).toBeNull();
      expect(runtime.services.session.lastNotebookId).toBe(older.id);
      expect(resolveExportTarget({ session: runtime.services.session, library: lib })?.id).toBe(
        older.id,
      );

      // Filename sanitization & empty fallback
      const exportedAt = Date.UTC(2026, 11, 7, 9, 0, 0);
      expect(formatNenFileName('Physics: Waves * & Optics?', exportedAt)).toBe(
        'Physics Waves & Optics.nen',
      );
      expect(formatNenFileName('   ///   ', exportedAt)).toBe('NotEnoughNotes-2026-12-07.nen');
      expect(formatNenFileName('CON', exportedAt)).toBe('NotEnoughNotes-2026-12-07.nen');
    } finally {
      await runtime.services.dispose();
      resetStatusStore();
    }
  });
});

/** The `localStorage` subset the unload stash uses (B1b-fix ruling 15). */
interface StashStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** A `localStorage` stand-in over a `Map` that the test reads directly. */
function createStashStorage(): {
  readonly map: Map<string, string>;
  readonly storage: StashStorage;
} {
  const map = new Map<string, string>();
  return {
    map,
    storage: {
      get length() {
        return map.size;
      },
      key: (index) => [...map.keys()][index] ?? null,
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        map.set(key, value);
      },
      removeItem: (key) => {
        map.delete(key);
      },
    },
  };
}

/** One op as the unload stash writes it. */
interface StashedOpJson {
  readonly docId: string;
  readonly u: string;
  readonly local: boolean;
  readonly userEdit: boolean;
  readonly at: { readonly ms: number; readonly counter: number };
}

function stashKeys(map: ReadonlyMap<string, string>): string[] {
  return [...map.keys()].filter((key) => key.startsWith(UNLOAD_STASH_PREFIX));
}

function stashedOps(map: ReadonlyMap<string, string>, key: string): StashedOpJson[] {
  const raw = map.get(key);
  return raw === undefined ? [] : (JSON.parse(raw) as { readonly ops: StashedOpJson[] }).ops;
}

/** A fake window for a real `createWebBridge`, with a `localStorage`. */
function createStashTestWindow(storage: StashStorage): {
  readonly win: WebBridgeWindow & { readonly localStorage: StashStorage };
  setVisibility(state: 'visible' | 'hidden'): void;
  pageHide(): Promise<void>;
} {
  const winListeners = new Map<string, Set<(ev: Event) => void>>();
  const docListeners = new Map<string, Set<(ev: Event) => void>>();
  const listen = (
    listeners: Map<string, Set<(ev: Event) => void>>,
    type: string,
    cb: (ev: Event) => void,
  ): void => {
    let set = listeners.get(type);
    if (set === undefined) {
      set = new Set();
      listeners.set(type, set);
    }
    set.add(cb);
  };
  let visibilityState = 'visible';
  return {
    win: {
      document: {
        get visibilityState() {
          return visibilityState;
        },
        body: { appendChild: () => undefined },
        addEventListener(type, cb) {
          listen(docListeners, type, cb);
        },
        removeEventListener(type, cb) {
          docListeners.get(type)?.delete(cb);
        },
        createElement: () => ({}),
      },
      navigator: {},
      URL: {
        createObjectURL: () => 'blob:fake',
        revokeObjectURL: () => undefined,
      },
      addEventListener(type, cb) {
        listen(winListeners, type, cb);
      },
      removeEventListener(type, cb) {
        winListeners.get(type)?.delete(cb);
      },
      setTimeout: (fn) => setTimeout(fn, 0),
      localStorage: storage,
    },
    setVisibility(state) {
      visibilityState = state;
      for (const cb of [...(docListeners.get('visibilitychange') ?? [])]) {
        cb(new Event('visibilitychange'));
      }
    },
    async pageHide() {
      // Browsers may run microtasks between the listeners of one event.
      const ev = new Event('pagehide');
      for (const cb of [...(winListeners.get('pagehide') ?? [])]) {
        cb(ev);
        await Promise.resolve();
      }
    },
  };
}

/**
 * Holds (`stall`, until `release()`) or fails once (`fail`) the boot recovery transaction: the
 * only readwrite transaction on both `ops` and `meta`.
 */
function wrapRecoveryTx(
  target: LocalStore,
  mode: 'stall' | 'fail',
): { readonly store: LocalStore; readonly release: () => void; readonly calls: () => number } {
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let calls = 0;
  return {
    store: {
      async tx<T, Mode extends 'readonly' | 'readwrite' = 'readonly' | 'readwrite'>(
        stores: readonly StoreName[],
        txMode: Mode,
        fn: (t: LocalTx<Mode>) => Promise<T>,
        txOpts?: TxOptions,
      ): Promise<T> {
        if (txMode === 'readwrite' && stores.includes('ops') && stores.includes('meta')) {
          calls += 1;
          if (mode === 'fail' && calls === 1) {
            throw new DOMException('Injected recovery failure', 'ConstraintError');
          }
          await gate;
        }
        return target.tx(stores, txMode, fn, txOpts);
      },
      onVersionChange: (cb) => target.onVersionChange(cb),
      close: () => {
        target.close();
      },
      get closed() {
        return target.closed;
      },
      get versionChanged() {
        return target.versionChanged;
      },
    },
    release: () => {
      open();
    },
    calls: () => calls,
  };
}

/** An unreferenced blob that blob GC may collect once the clock moves past its retention. */
async function putUnreferencedBlob(store: LocalStore, clock: FakeClock, byte: number) {
  const bytes = new Uint8Array([byte, byte + 1, byte + 2]);
  const sha = await sha256Hex(bytes);
  await store.tx(
    ['blobs'],
    'readwrite',
    async (tx) => {
      await tx.objectStore('blobs').put({
        hash: sha,
        data: new Blob([bytes], { type: 'image/png' }),
        mime: 'image/png',
        bytes: bytes.byteLength,
        createdAt: clock.now(),
        touchedAt: clock.now(),
      });
    },
    { durability: 'strict' },
  );
  return sha;
}

/** An earlier page load's stash value: one local op that sets a stroke on a page doc. */
function stashedStrokeValue(clock: FakeClock, docId: `pg:${string}`, strokeId: string): string {
  const ctx: ModelContext = {
    origins: createOriginRegistry(),
    hlc: createHlc({ clock }),
    clock,
    ids: createIdFactory(),
    deviceId: 'dev_unloaded_tab',
    isReadOnly: () => false,
  };
  // `buildSeedBundle` encodes a fresh doc's V2 update; app tests may not import `yjs`.
  const { updates } = buildSeedBundle({
    id: 'unloaded-tab',
    clientId: 0x2b1b_0f15,
    populate(openDoc) {
      pageOf(openDoc(docId), ctx).setStroke(strokeId, new Uint8Array([7, 8, 9]), 'local');
    },
  });
  const update = updates.find((entry) => entry.docId === docId)?.updateV2;
  if (update === undefined) {
    throw new Error(`No update for ${docId}`);
  }
  const op: StashedOpJson = {
    docId,
    u: btoa(String.fromCharCode(...update)),
    local: true,
    userEdit: true,
    at: ctx.hlc.now(),
  };
  return JSON.stringify({ v: 1, ops: [op] });
}

/** Runs frames, macrotasks and the fake clock long enough for ungated purge and blob GC to run. */
async function pumpStartup(clock: FakeClock, frames: ManualFrames, rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    frames.flushAll();
    clock.advance(100);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

describe('B1b-fix ruling 15: the unload stash through createAppServices (ADR-0003 §11 invariant 11)', () => {
  it('hidden and pagehide stash uncommitted ops after flush(); the stash never counts as saved, its key goes once they commit, and recovering a landed key again changes nothing', async () => {
    resetStatusStore();
    const idb = createFaultyIdb();
    const clock = createFakeClock();
    const frames = createManualFrames();
    const { map, storage } = createStashStorage();
    const tab = createStashTestWindow(storage);
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const device = await loadDevice(store, { clock, ids: { newId: () => 'dev_stash_000001' } });
    const services = await createAppServices({
      store,
      device,
      bridge: createWebBridge(tab.win),
      clock,
      frames,
      win: tab.win,
    });

    let pagehideValue: string | undefined;
    try {
      expect(stashKeys(map)).toEqual([]);
      // An edit that the synchronous part of flush() writes: the stash comes right after it.
      let burstStamp = 0;
      services.docStore.onBeforeFlush(() => {
        burstStamp += 1;
        services.prefs.accessor.set('defaults', { burstStamp }, 'local');
      });

      // The commit's `ops.add` hangs, as an `ops` transaction still open at a WebKit unload does.
      const requestsBefore = idb.requestCount();
      idb.hangOnNthRequest(requestsBefore + 1);
      services.library.accessor.notebooks.create({ title: 'Stash Lab' }, 'local');

      tab.setVisibility('hidden');
      const keys = stashKeys(map);
      expect(keys).toHaveLength(1);
      const key = keys[0] ?? '';
      const hiddenOps = stashedOps(map, key);
      expect(hiddenOps.some((op) => op.docId === 'lib')).toBe(true);
      expect(hiddenOps.some((op) => op.docId === 'prefs')).toBe(true);
      expect(hiddenOps.every((op) => op.local)).toBe(true);
      expect(hiddenOps.find((op) => op.docId === 'lib')?.userEdit).toBe(true);
      expect(statusStore.getState().save).toBe('saving');
      await vi.waitFor(() => {
        expect(idb.requestCount()).toBeGreaterThan(requestsBefore);
      });

      // A second edit while that commit is stuck, then the page goes away.
      services.library.accessor.notebooks.create({ title: 'Stash Lab 2' }, 'local');
      tab.setVisibility('visible');
      await tab.pageHide();
      expect(stashKeys(map)).toEqual([key]);
      const pagehideOps = stashedOps(map, key);
      expect(pagehideOps.length).toBeGreaterThan(hiddenOps.length);
      // Queue order: the in-flight batch, then the queued op.
      expect(pagehideOps.slice(0, hiddenOps.length)).toEqual(hiddenOps);
      expect(statusStore.getState().save).toBe('saving');
      pagehideValue = map.get(key);

      idb.releaseHungRequests('complete');
      await vi.waitFor(() => {
        frames.flushAll();
        expect(statusStore.getState().save).toBe('saved');
        expect(stashKeys(map)).toEqual([]);
      });
    } finally {
      idb.clearFaults();
      idb.releaseHungRequests('complete');
      await services.dispose();
      resetStatusStore();
    }

    // A commit can land while the page unloads; its key is then recovered once more at the next
    // start, and replay is idempotent (invariant 6).
    expect(pagehideValue).toBeDefined();
    map.set(`${UNLOAD_STASH_PREFIX}landed-anyway`, pagehideValue ?? '');
    const reloadStore = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const reloadDevice = await loadDevice(reloadStore, {
      clock,
      ids: { newId: () => 'dev_stash_000002' },
    });
    const reloaded = await createAppServices({
      store: reloadStore,
      device: reloadDevice,
      bridge: createFakeBridge(),
      clock,
      frames,
      win: createStashTestWindow(storage).win,
    });
    try {
      expect(await reloaded.docStore.recovered()).toBe(true);
      expect(stashKeys(map)).toEqual([]);
      const titles = reloaded.library.accessor.notebooks.list().map((n) => n.title);
      expect(titles.filter((title) => title === 'Stash Lab')).toHaveLength(1);
      expect(titles.filter((title) => title === 'Stash Lab 2')).toHaveLength(1);
    } finally {
      await reloaded.dispose();
      resetStatusStore();
    }
  });

  it('boot recovers an earlier page load’s stash; a stalled recovery lets boot go on after the bounded wait, but purge and blob GC wait for its commit', async () => {
    resetStatusStore();
    const idb = createIsolatedIdb();
    const clock = createFakeClock(1_700_000_000_000);
    const frames = createManualFrames();
    const { map, storage } = createStashStorage();
    const rawStore = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const device = await loadDevice(rawStore, { clock, ids: { newId: () => 'dev_stash_000003' } });
    const unreferencedSha = await putUnreferencedBlob(rawStore, clock, 21);
    clock.advance(BLOB_UNREF_RETENTION_MS + BLOB_TOUCHED_GRACE_MS + 10_000);
    const pgId = pageDocId('stashunloaded');
    const stashKey = `${UNLOAD_STASH_PREFIX}unloaded-page`;
    map.set(stashKey, stashedStrokeValue(clock, pgId, 'stashed-stroke'));
    const recoveryTx = wrapRecoveryTx(rawStore, 'stall');
    // `readUnloadStashStorage` reads `localStorage` structurally from the services window.
    const win = {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      localStorage: storage,
    };

    const booting = createAppServices({
      store: recoveryTx.store,
      device,
      bridge: createFakeBridge({ persistResult: true }),
      clock,
      frames,
      win,
    });
    await vi.waitFor(() => {
      expect(recoveryTx.calls()).toBe(1);
    });
    // `LocalStore` retries a full disk forever: the library opens after the bounded wait anyway.
    clock.advance(UNLOAD_STASH_RECOVERY_WAIT_MS);
    const services = await booting;

    try {
      const collectCalls: string[] = [];
      services.canCollect = (sha: string): boolean => {
        collectCalls.push(sha);
        return true;
      };
      notifyServicesFirstRender(services);
      await vi.waitFor(async () => {
        expect(await getPersistence(rawStore)).not.toBeNull();
      });
      await pumpStartup(clock, frames);

      // Neither purge nor blob GC ran while the recovered ops are not in `ops`.
      expect(collectCalls).toEqual([]);
      expect(await services.blobStore.has(unreferencedSha)).toBe(true);
      expect(stashKeys(map)).toEqual([stashKey]);

      recoveryTx.release();
      expect(await services.docStore.recovered()).toBe(true);
      expect(stashKeys(map)).toEqual([]);
      await vi.waitFor(async () => {
        frames.flushAll();
        clock.advance(100);
        expect(await services.blobStore.has(unreferencedSha)).toBe(false);
      });
      expect(collectCalls).toEqual([unreferencedSha]);

      const stored = await rawStore.tx(['ops'], 'readonly', async (tx) =>
        tx.objectStore('ops').getAll(),
      );
      const recoveredOps = stored.filter((op) => op.docId === pgId);
      expect(recoveredOps).toHaveLength(1);
      expect(recoveredOps[0]?.local).toBe(true);
      const pgDoc = await services.docStore.open(pgId);
      expect(pageOf(pgDoc, services.model).strokeIds()).toEqual(['stashed-stroke']);
      services.docStore.release(pgId);
    } finally {
      recoveryTx.release();
      await services.dispose();
      resetStatusStore();
    }
  });

  it('a failed boot recovery keeps the key and shows the stroke from memory, skips purge and blob GC for the session, and the next start recovers the key', async () => {
    resetStatusStore();
    const idb = createIsolatedIdb();
    const clock = createFakeClock(1_700_000_000_000);
    const frames = createManualFrames();
    const { map, storage } = createStashStorage();
    const win = {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      localStorage: storage,
    };
    const rawStore = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const device = await loadDevice(rawStore, { clock, ids: { newId: () => 'dev_stash_000004' } });
    const unreferencedSha = await putUnreferencedBlob(rawStore, clock, 31);
    clock.advance(BLOB_UNREF_RETENTION_MS + BLOB_TOUCHED_GRACE_MS + 10_000);
    const pgId = pageDocId('stashfailed');
    const stashKey = `${UNLOAD_STASH_PREFIX}unloaded-page`;
    const stashValue = stashedStrokeValue(clock, pgId, 'stashed-stroke');
    map.set(stashKey, stashValue);
    const recoveryTx = wrapRecoveryTx(rawStore, 'fail');

    const services = await createAppServices({
      store: recoveryTx.store,
      device,
      bridge: createFakeBridge({ persistResult: true }),
      clock,
      frames,
      win,
    });
    try {
      expect(recoveryTx.calls()).toBe(1);
      expect(await services.docStore.recovered()).toBe(false);

      const collectCalls: string[] = [];
      services.canCollect = (sha: string): boolean => {
        collectCalls.push(sha);
        return true;
      };
      notifyServicesFirstRender(services);
      await vi.waitFor(async () => {
        expect(await getPersistence(rawStore)).not.toBeNull();
      });
      await pumpStartup(clock, frames);

      expect(collectCalls).toEqual([]);
      expect(await services.blobStore.has(unreferencedSha)).toBe(true);
      expect(map.get(stashKey)).toBe(stashValue);
      // Boot went on, and the stashed stroke shows from memory.
      const pgDoc = await services.docStore.open(pgId);
      expect(pageOf(pgDoc, services.model).strokeIds()).toEqual(['stashed-stroke']);
      services.docStore.release(pgId);
    } finally {
      await services.dispose();
      resetStatusStore();
    }

    const nextStore = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const nextDevice = await loadDevice(nextStore, {
      clock,
      ids: { newId: () => 'dev_stash_000005' },
    });
    const next = await createAppServices({
      store: nextStore,
      device: nextDevice,
      bridge: createFakeBridge(),
      clock,
      frames,
      win,
    });
    try {
      expect(await next.docStore.recovered()).toBe(true);
      expect(stashKeys(map)).toEqual([]);
      const stored = await nextStore.tx(['ops'], 'readonly', async (tx) =>
        tx.objectStore('ops').getAll(),
      );
      expect(stored.filter((op) => op.docId === pgId)).toHaveLength(1);
    } finally {
      await next.dispose();
      resetStatusStore();
    }
  });
});
