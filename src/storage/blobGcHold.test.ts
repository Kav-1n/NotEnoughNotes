import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createIdFactory } from '@/lib/ids';
import { createScheduler } from '@/lib/scheduler';
import {
  type AssetEntry,
  createHlc,
  createOriginRegistry,
  libraryOf,
  type ModelContext,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  SYSTEM_ORIGIN,
} from '@/model';
import {
  createFakeClock,
  createFaultyIdb,
  createManualFrames,
  createMemoryBroadcastHub,
  installUnhandledRejectionGuard,
} from '@/test/data';
import {
  type BlobGcReport,
  createBlobStore,
  createDocBroadcast,
  createDocStore,
  emptySyncRecord,
  openLocalStore,
  type SyncRecord,
} from './index';
import { BLOB_TOUCHED_GRACE_MS, BLOB_UNREF_RETENTION_MS, runBlobGc } from './blobGc';

/**
 * B11-fix ruling 7: local blob GC holds a notebook while sync shows remote state of it that this
 * device has not applied, and registers a referenced blob again when another device removed its
 * registry entry while this one was offline.
 */

installUnhandledRejectionGuard();

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

function tickMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

const NB = 'nb-1';
const NB_DOC = notebookDocId(NB);
const PAGE = 'p1';
const PAGE_DOC = pageDocId(PAGE);
const MIME = 'image/png';

async function createRig() {
  const faulty = createFaultyIdb();
  const clock = createFakeClock(10_000_000, 0);
  const frames = createManualFrames();
  const hub = createMemoryBroadcastHub();
  const origins = createOriginRegistry();
  const scheduler = createScheduler({ clock, frames });
  const store = await openLocalStore({ indexedDB: faulty.indexedDB, clock, random: () => 0.5 });
  const broadcast = createDocBroadcast('nen-docs', { BroadcastChannel: hub.BroadcastChannel });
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
  });
  const blobStore = createBlobStore({ store, clock });
  const model: ModelContext = {
    origins,
    hlc,
    clock,
    ids: createIdFactory(),
    deviceId: 'dev-offline',
    isReadOnly: (id) => docStore.isReadOnly(id),
  };
  cleanups.push(() => {
    docStore.destroy();
    broadcast.close();
    store.close();
    hub.closeAll();
  });

  async function drive<T>(promise: Promise<T>): Promise<T> {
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
    for (let guard = 0; !isSettled() && guard < 400; guard++) {
      await tickMacrotask();
      frames.flushAll({
        advanceClock: (ms) => {
          clock.advance(ms);
        },
      });
      if (!isSettled() && clock.pendingTimers() > 0) {
        clock.advance(250);
      }
    }
    return promise;
  }

  function gc(): Promise<BlobGcReport> {
    return drive(runBlobGc({ store, docs: docStore, scheduler, clock }));
  }

  async function registry(): Promise<Map<string, AssetEntry>> {
    const doc = await docStore.open(NB_DOC);
    try {
      return new Map(
        notebookOf(doc, model)
          .assets()
          .map((entry) => [entry.sha256, entry]),
      );
    } finally {
      docStore.release(NB_DOC);
    }
  }

  async function putSync(rec: SyncRecord): Promise<void> {
    await store.tx(['sync'], 'readwrite', async (t) => {
      await t.objectStore('sync').put(rec);
    });
  }

  return { clock, store, docStore, blobStore, model, drive, gc, registry, putSync };
}

type Rig = Awaited<ReturnType<typeof createRig>>;

function pngBlob(tag: string): Blob {
  return new Blob([new TextEncoder().encode(tag)], { type: MIME });
}

/**
 * Notebook `nb-1` with page `p1` (a page doc with one picture) and page `p2` (blank: no page doc and
 * no sync record anywhere). Its registry lists `live` (on `p1`), `loose` (on no page, never marked)
 * and `expired` (on no page, marked more than 30 days ago). All bytes are more than 24 h old.
 */
async function seedNotebook(rig: Rig) {
  const { docStore, blobStore, model, clock } = rig;
  const live = await blobStore.put(pngBlob('live'), MIME);
  const loose = await blobStore.put(pngBlob('loose'), MIME);
  const expired = await blobStore.put(pngBlob('expired'), MIME);

  const libDoc = await docStore.open('lib');
  libraryOf(libDoc, model).notebooks.create({ id: NB, title: 'Field notes' });
  docStore.release('lib');

  const nbDoc = await docStore.open(NB_DOC);
  const nb = notebookOf(nbDoc, model);
  nb.ensureMeta({ notebookId: NB });
  nb.pages.create({ id: PAGE });
  nb.pages.create({ id: 'p2' });
  nb.registerAsset({ sha256: live, kind: 'image', mime: MIME, bytes: 4 });
  nb.registerAsset({ sha256: loose, kind: 'image', mime: MIME, bytes: 5 });
  nb.registerAsset({ sha256: expired, kind: 'image', mime: MIME, bytes: 7 });
  nb.markUnref(expired, clock.now(), SYSTEM_ORIGIN);
  docStore.release(NB_DOC);

  const pgDoc = await docStore.open(PAGE_DOC);
  const page = pageOf(pgDoc, model);
  page.ensureMeta({ notebookId: NB });
  page.createItem({
    id: 'img-live',
    kind: 'image',
    frame: { x: 0, y: 0, w: 40, h: 40, rot: 0 },
    blob: live,
    px: { w: 40, h: 40 },
    mime: MIME,
  });
  docStore.release(PAGE_DOC);
  await docStore.flush();

  // Past the 24 h `touchedAt` grace of every blob and the 30-day retention of `expired`.
  clock.advance(BLOB_UNREF_RETENTION_MS + BLOB_TOUCHED_GRACE_MS + 60_000);
  return { live, loose, expired };
}

const PENDING_UPLOAD = {
  fileId: 'file-up',
  name: 'log.nen',
  bytes: new Uint8Array([1]),
  opIdMax: 1,
  svAfter: new Uint8Array(0),
};

const HOLDS: readonly (readonly [string, SyncRecord])[] = [
  [
    'a quarantined page file',
    {
      ...emptySyncRecord(PAGE_DOC),
      problem: { quarantined: [{ fileId: 'file-bad', reason: 'hash', at: 1 }], unsupported: [] },
    },
  ],
  ['page files listed but not applied', { ...emptySyncRecord(PAGE_DOC), unapplied: ['file-late'] }],
  ['a pending page log upload', { ...emptySyncRecord(PAGE_DOC), pending: PENDING_UPLOAD }],
  ['a pending page snapshot upload', { ...emptySyncRecord(PAGE_DOC), pendingSnap: { name: 's' } }],
  [
    'notebook files listed but not applied',
    { ...emptySyncRecord(NB_DOC), unapplied: ['file-nb-late'] },
  ],
];

describe('local blob GC holds a notebook with remote state it has not applied (B11-fix ruling 7)', () => {
  it.each(HOLDS)('%s: no unrefAt stamp and no deletion until the hold ends', async (_, hold) => {
    const rig = await createRig();
    const { live, loose, expired } = await seedNotebook(rig);
    await rig.putSync(hold);

    const held = await rig.gc();
    expect(held.heldNotebooks).toEqual([NB]);
    expect(held.markedUnref).toEqual([]);
    expect(held.deletedHashes).toEqual([]);
    expect(await rig.blobStore.has(expired)).toBe(true);
    const during = await rig.registry();
    expect(during.get(loose)?.unrefAt).toBeUndefined();
    expect(during.get(expired)?.unrefAt).toBeTypeOf('number');
    expect(during.get(live)?.unrefAt).toBeUndefined();

    // The same record once sync applied everything: the notebook is collected as before.
    await rig.putSync({ ...emptySyncRecord(hold.docId), applied: ['file-ok'] });
    const free = await rig.gc();
    expect(free.heldNotebooks).toEqual([]);
    expect(free.markedUnref).toEqual([loose]);
    expect(free.deletedHashes).toEqual([expired]);
    expect(await rig.blobStore.has(expired)).toBe(false);
    expect(await rig.blobStore.has(live)).toBe(true);
    const after = await rig.registry();
    expect(after.has(expired)).toBe(false);
    expect(after.get(loose)?.unrefAt).toBeTypeOf('number');
  });

  it('a blank page with no doc and no sync record holds nothing', async () => {
    const rig = await createRig();
    const { loose, expired } = await seedNotebook(rig);
    expect(
      await rig.store.tx(['docs', 'sync'], 'readonly', async (t) => {
        return [await t.objectStore('docs').get('pg:p2'), await t.objectStore('sync').get('pg:p2')];
      }),
    ).toEqual([undefined, undefined]);

    const report = await rig.gc();
    expect(report.heldNotebooks).toEqual([]);
    expect(report.markedUnref).toEqual([loose]);
    expect(report.deletedHashes).toEqual([expired]);
  });

  it('a long-offline device registers a referenced blob again when another device removed its entry', async () => {
    const rig = await createRig();
    const { live } = await seedNotebook(rig);
    // A second picture on the page whose bytes never reached this device.
    const missing = 'f'.repeat(64);
    const pgDoc = await rig.docStore.open(PAGE_DOC);
    pageOf(pgDoc, rig.model).createItem({
      id: 'img-missing',
      kind: 'image',
      frame: { x: 50, y: 0, w: 40, h: 40, rot: 0 },
      blob: missing,
      px: { w: 40, h: 40 },
      mime: MIME,
    });
    rig.docStore.release(PAGE_DOC);
    await rig.docStore.flush();

    // Another device never saw this device's reference: its GC dropped the entry of `live`, and
    // the change arrives through sync.
    const other = new Y.Doc({ guid: NB_DOC });
    try {
      Y.applyUpdateV2(other, await rig.drive(rig.docStore.exportState(NB_DOC)));
      const before = Y.encodeStateVector(other);
      const otherModel: ModelContext = {
        ...rig.model,
        deviceId: 'dev-other',
        isReadOnly: () => false,
      };
      notebookOf(other, otherModel).deleteAsset(live, SYSTEM_ORIGIN);
      const update = Y.encodeStateAsUpdateV2(other, before);
      await rig.drive(rig.docStore.applyRemote(NB_DOC, update, (rec) => rec));
    } finally {
      other.destroy();
    }
    expect((await rig.registry()).has(live)).toBe(false);

    const report = await rig.gc();
    expect(report.reregistered).toEqual([live]);
    expect(report.deletedHashes).not.toContain(live);
    expect(await rig.blobStore.has(live)).toBe(true);
    const registry = await rig.registry();
    expect(registry.get(live)).toEqual({ sha256: live, kind: 'image', mime: MIME, bytes: 4 });
    // Without local bytes there is nothing to register from.
    expect(registry.has(missing)).toBe(false);

    // The reference stays resolved: two months on, bytes and entry are still here.
    rig.clock.advance(2 * BLOB_UNREF_RETENTION_MS);
    const later = await rig.gc();
    expect(later.reregistered).toEqual([]);
    expect(later.markedUnref).not.toContain(live);
    expect(await rig.blobStore.has(live)).toBe(true);
    expect((await rig.registry()).get(live)?.unrefAt).toBeUndefined();
  });
});
