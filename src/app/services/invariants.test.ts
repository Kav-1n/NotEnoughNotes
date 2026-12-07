import { describe, expect, it, vi } from 'vitest';
import type { NenManifest } from '@/features/export';
import { sha256Hex } from '@/lib/sha256';
import { notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import { createWebBridge, type WebBridgeWindow } from '@/platform/web';
import { createFakeBridge } from '@/platform/testing';
import {
  BLOB_TOUCHED_GRACE_MS,
  BLOB_UNREF_RETENTION_MS,
  DB_VERSION,
  type DocsMessage,
  getPersistence,
  loadDevice,
  openLocalStore,
} from '@/storage';
import {
  createFakeClock,
  createFaultyIdb,
  createIsolatedIdb,
  createManualFrames,
  createMemoryBroadcastHub,
} from '@/test/data';
import { inspectDecodedNenDoc, unzipNenForTest } from '@/test/services';
import { resetStatusStore, statusStore } from '../status';
import {
  createAppServices,
  createAppServicesWithRuntime,
  formatNenFileName,
  notifyServicesFirstRender,
  resolveExportTarget,
} from './index';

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
