import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createIdFactory } from '@/lib/ids';
import { createScheduler, type Scheduler } from '@/lib/scheduler';
import {
  createHlc,
  createOriginRegistry,
  type DocId,
  libraryOf,
  type ModelContext,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
} from '@/model';
import {
  createFakeClock,
  createFaultyIdb,
  createManualFrames,
  createMemoryBroadcastHub,
  installUnhandledRejectionGuard,
} from '@/test/data';
import {
  createDocBroadcast,
  createDocStore,
  type DocStore,
  emptySyncRecord,
  type LocalStore,
  type LocalTx,
  openLocalStore,
  type PurgeDeps,
  type StoreName,
} from './index';
import { reconcilePurges } from './purge';

/**
 * B11-fix ruling 2: the recovery dedupe of the purge sweep is device-local. A copy another device
 * made never stops this device's copy, and a crash in the middle of a copy never leads to a second
 * copy on the re-run (pre-copy intent in `meta['purge.recoveryIntents']`).
 */

const cleanups: (() => void)[] = [];

installUnhandledRejectionGuard();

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

class SimulatedCrash extends Error {
  override readonly name = 'SimulatedCrash';
}

function createRig() {
  const faulty = createFaultyIdb();
  const clock = createFakeClock(30_000_000, 0);
  const frames = createManualFrames();
  const hub = createMemoryBroadcastHub();
  const origins = createOriginRegistry();
  const scheduler = createScheduler({ clock, frames });
  cleanups.push(() => {
    hub.closeAll();
  });

  async function bootInstance(deviceId: string) {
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
    const model: ModelContext = {
      origins,
      hlc,
      clock,
      ids: createIdFactory(),
      deviceId,
      isReadOnly: (id) => docStore.isReadOnly(id),
    };
    let closed = false;
    const closeInstance = (): void => {
      if (closed) {
        return;
      }
      closed = true;
      docStore.destroy();
      broadcast.close();
      store.close();
    };
    cleanups.push(closeInstance);
    return { store, docStore, model, closeInstance };
  }

  async function drive<T>(promise: Promise<T>, stepMs = 250): Promise<T> {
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
    while (!isSettled() && guard < 400) {
      guard += 1;
      await tickMacrotask();
      frames.flushAll({
        advanceClock: (ms) => {
          clock.advance(ms);
        },
      });
      if (!isSettled() && clock.pendingTimers() > 0) {
        clock.advance(stepMs);
      }
    }
    return promise;
  }

  return { clock, scheduler, bootInstance, drive };
}

type Instance = Awaited<ReturnType<ReturnType<typeof createRig>['bootInstance']>>;

const RECOVERED = (title: string): string => `Recovered ${title}`;

function forward(target: object, prop: string | symbol): unknown {
  const val: unknown = Reflect.get(target, prop, target);
  return typeof val === 'function' ? (val as (...a: unknown[]) => unknown).bind(target) : val;
}

/** A store whose first write of `meta[metaKey]` while `trap.armed` throws, so that tx never commits. */
function crashOnMetaPut(store: LocalStore, metaKey: string, trap: { armed: boolean }): LocalStore {
  const wrapMeta = (os: object): object =>
    new Proxy(os, {
      get(target, prop) {
        if (prop !== 'put') {
          return forward(target, prop);
        }
        const put = forward(target, prop) as (value: unknown, key?: unknown) => Promise<unknown>;
        return (value: unknown, key?: unknown): Promise<unknown> => {
          if (trap.armed && key === metaKey) {
            trap.armed = false;
            throw new SimulatedCrash(`crash before meta['${metaKey}'] is written`);
          }
          return put(value, key);
        };
      },
    });
  const wrapTx = (tx: object): object =>
    new Proxy(tx, {
      get(target, prop) {
        if (prop !== 'objectStore') {
          return forward(target, prop);
        }
        const objectStore = forward(target, prop) as (name: StoreName) => object;
        return (name: StoreName): object =>
          name === 'meta' ? wrapMeta(objectStore(name)) : objectStore(name);
      },
    });
  return new Proxy(store, {
    get(target, prop) {
      if (prop !== 'tx') {
        return forward(target, prop);
      }
      const tx: LocalStore['tx'] = (stores, mode, fn, opts) =>
        target.tx(stores, mode, (t) => fn(wrapTx(t) as LocalTx<typeof mode>), opts);
      return tx;
    },
  });
}

/**
 * A doc store that throws once from `open('lib')` after a recovery copy opened its new `nb:` doc:
 * the copy's page and notebook docs are written, its `lib` entry is not.
 */
function crashBeforeLibEntry(
  docStore: DocStore,
  sourceNbDocId: DocId,
): { readonly docStore: DocStore; readonly openedCopies: DocId[] } {
  const openedCopies: DocId[] = [];
  let fired = false;
  const proxy = new Proxy(docStore, {
    get(target, prop) {
      if (prop !== 'open') {
        return forward(target, prop);
      }
      const open: DocStore['open'] = async (docId) => {
        if (docId === 'lib' && openedCopies.length > 0 && !fired) {
          fired = true;
          throw new SimulatedCrash('crash before the copy gets its lib entry');
        }
        if (docId.startsWith('nb:') && docId !== sourceNbDocId) {
          openedCopies.push(docId);
        }
        return target.open(docId);
      };
      return open;
    },
  });
  return { docStore: proxy, openedCopies };
}

/**
 * A doc store that throws once from the first `open` of a `pg:` doc that is not one of `sourcePageDocIds`: the
 * recovery copy has written its intent, and none of its docs.
 */
function crashBeforeCopyDocs(docStore: DocStore, sourcePageDocIds: readonly DocId[]): DocStore {
  let fired = false;
  return new Proxy(docStore, {
    get(target, prop) {
      if (prop !== 'open') {
        return forward(target, prop);
      }
      const open: DocStore['open'] = async (docId) => {
        if (!fired && docId.startsWith('pg:') && !sourcePageDocIds.includes(docId)) {
          fired = true;
          throw new SimulatedCrash('crash before the copy writes its docs');
        }
        return target.open(docId);
      };
      return open;
    },
  });
}

function depsOf(inst: Instance, scheduler: Scheduler): PurgeDeps {
  return { store: inst.store, docStore: inst.docStore, model: inst.model, scheduler };
}

/** Read counts of {@link countingStore}. */
interface DocReads {
  /** Key scans of the `docs` store (`openKeyCursor`, `getAllKeys`), as the orphan index makes. */
  keyScans: number;
  /** Reads of a `pg:` doc's snapshot from the `docs` store, as decoding a page header makes. */
  pgReads: number;
}

/** A store that counts, in `reads`, the `docs` key scans and `pg:` doc reads made through it. */
function countingStore(store: LocalStore, reads: DocReads): LocalStore {
  const wrapDocs = (os: object): object =>
    new Proxy(os, {
      get(target, prop) {
        if (prop === 'openKeyCursor' || prop === 'getAllKeys') {
          reads.keyScans += 1;
        }
        if (prop !== 'get') {
          return forward(target, prop);
        }
        const get = forward(target, prop) as (key: unknown) => Promise<unknown>;
        return (key: unknown): Promise<unknown> => {
          if (typeof key === 'string' && key.startsWith('pg:')) {
            reads.pgReads += 1;
          }
          return get(key);
        };
      },
    });
  const wrapTx = (tx: object): object =>
    new Proxy(tx, {
      get(target, prop) {
        if (prop !== 'objectStore') {
          return forward(target, prop);
        }
        const objectStore = forward(target, prop) as (name: StoreName) => object;
        return (name: StoreName): object =>
          name === 'docs' ? wrapDocs(objectStore(name)) : objectStore(name);
      },
    });
  return new Proxy(store, {
    get(target, prop) {
      if (prop !== 'tx') {
        return forward(target, prop);
      }
      const tx: LocalStore['tx'] = (stores, mode, fn, opts) =>
        target.tx(stores, mode, (t) => fn(wrapTx(t) as LocalTx<typeof mode>), opts);
      return tx;
    },
  });
}

/** Marks every op of `docIds` uploaded, as a push between a crash and the re-run would. */
async function markUploaded(store: LocalStore, docIds: readonly DocId[]): Promise<void> {
  await store.tx(['ops', 'sync'], 'readwrite', async (tx) => {
    const ops = await tx.objectStore('ops').getAll();
    for (const docId of docIds) {
      const existing = (await tx.objectStore('sync').get(docId)) ?? emptySyncRecord(docId);
      const uploadedOpId = Math.max(
        existing.compactedLocalThrough,
        ...ops.filter((op) => op.docId === docId).map((op) => op.id ?? 0),
      );
      await tx.objectStore('sync').put({ ...existing, uploadedOpId });
    }
  });
}

async function createNotebook(
  inst: Instance,
  notebookId: string,
  title: string,
  pages: readonly { readonly id: string; readonly stroke?: readonly [string, number] }[],
): Promise<void> {
  const { docStore, model } = inst;
  const libDoc = await docStore.open('lib');
  libraryOf(libDoc, model).notebooks.create({ id: notebookId, title });
  docStore.release('lib');
  const nbDoc = await docStore.open(notebookDocId(notebookId));
  const nb = notebookOf(nbDoc, model);
  nb.ensureMeta({ notebookId });
  for (const page of pages) {
    nb.pages.create({ id: page.id });
  }
  docStore.release(notebookDocId(notebookId));
  for (const page of pages) {
    if (page.stroke !== undefined) {
      const pgDoc = await docStore.open(pageDocId(page.id));
      pageOf(pgDoc, model).setStroke(page.stroke[0], new Uint8Array([page.stroke[1]]));
      docStore.release(pageDocId(page.id));
    }
  }
  await docStore.flush();
}

/** The `lib` entry another device's recovery copy leaves behind once it has synced here. */
async function addOtherDevicesCopy(inst: Instance, recoveredFrom: string): Promise<void> {
  const libDoc = await inst.docStore.open('lib');
  libraryOf(libDoc, inst.model).notebooks.create({
    id: 'copy-from-other-device',
    title: 'Recovered on the other iPad',
    recoveredFrom,
  });
  inst.docStore.release('lib');
  await inst.docStore.flush();
}

async function purgeNotebookInLib(inst: Instance, notebookId: string): Promise<void> {
  const libDoc = await inst.docStore.open('lib');
  const lib = libraryOf(libDoc, inst.model);
  lib.trash(notebookId);
  lib.markPurged(notebookId);
  inst.docStore.release('lib');
  await inst.docStore.flush();
}

async function copiesOf(inst: Instance, recoveredFrom: string): Promise<string[]> {
  const libDoc = await inst.docStore.open('lib');
  const ids = libraryOf(libDoc, inst.model)
    .notebooks.list({ includeTrashed: true })
    .filter((entry) => entry.recoveredFrom === recoveredFrom)
    .map((entry) => entry.id);
  inst.docStore.release('lib');
  return ids;
}

/** Page ids of the copy and the strokes on each of its pages. */
async function copyContent(
  inst: Instance,
  copyId: string,
): Promise<{ readonly pageIds: string[]; readonly strokes: Uint8Array[][] }> {
  const { docStore, model } = inst;
  const nbDoc = await docStore.open(notebookDocId(copyId));
  const pageIds = notebookOf(nbDoc, model)
    .pages.list({ includeTrashed: true })
    .map((p) => p.id);
  docStore.release(notebookDocId(copyId));
  const strokes: Uint8Array[][] = [];
  for (const pageId of pageIds) {
    const pgDoc = await docStore.open(pageDocId(pageId));
    const page = pageOf(pgDoc, model);
    strokes.push(
      page.strokeIds().flatMap((id) => {
        const bytes = page.stroke(id);
        return bytes === null ? [] : [bytes];
      }),
    );
    docStore.release(pageDocId(pageId));
  }
  return { pageIds, strokes };
}

async function readMeta(store: LocalStore, key: string): Promise<unknown> {
  return store.tx(['meta'], 'readonly', async (tx) => tx.objectStore('meta').get(key));
}

/** Every `nb:` / `pg:` doc with stored ops or a stored snapshot. */
async function storedDocIds(store: LocalStore): Promise<string[]> {
  const ids = await store.tx(['ops', 'docs'], 'readonly', async (tx) => {
    const out = new Set<string>();
    for (const key of await tx.objectStore('docs').getAllKeys()) {
      out.add(key);
    }
    for (const op of await tx.objectStore('ops').getAll()) {
      out.add(op.docId);
    }
    return out;
  });
  return [...ids].filter((id) => id.startsWith('nb:') || id.startsWith('pg:')).sort();
}

type Rig = ReturnType<typeof createRig>;

/** One sweep; `repair` sets `scanOrphanPages`, as the engine does only for a Repair (Q3 R2). */
function sweep(rig: Rig, inst: Instance, repair = false): ReturnType<typeof reconcilePurges> {
  return rig.drive(
    reconcilePurges(depsOf(inst, rig.scheduler), {
      recoveredTitle: RECOVERED,
      ...(repair ? { scanOrphanPages: true } : {}),
    }),
  );
}

async function libEntry(inst: Instance, notebookId: string) {
  const libDoc = await inst.docStore.open('lib');
  const entry = libraryOf(libDoc, inst.model).notebooks.get(notebookId);
  inst.docStore.release('lib');
  return entry;
}

/** `recoveredFrom` of every recovery copy in `lib`, sorted. */
async function recoveredFromKeys(inst: Instance): Promise<string[]> {
  const libDoc = await inst.docStore.open('lib');
  const keys = libraryOf(libDoc, inst.model)
    .notebooks.list({ includeTrashed: true, includePurged: true })
    .flatMap((entry) => (entry.recoveredFrom === undefined ? [] : [entry.recoveredFrom]));
  inst.docStore.release('lib');
  return keys.sort();
}

/** Titles of the notebooks `lib` shows (not trashed, not purged), sorted. */
async function notebookTitles(inst: Instance): Promise<string[]> {
  const libDoc = await inst.docStore.open('lib');
  const titles = libraryOf(libDoc, inst.model)
    .notebooks.list()
    .map((entry) => entry.title);
  inst.docStore.release('lib');
  return titles.sort();
}

/** Every page entry of a notebook (trashed and purged included) and the ids of its visible pages. */
async function notebookPages(
  inst: Instance,
  notebookId: string,
): Promise<{ readonly all: string[]; readonly visible: string[] }> {
  const nbDoc = await inst.docStore.open(notebookDocId(notebookId));
  const nb = notebookOf(nbDoc, inst.model);
  const all = nb.pages.list({ includeTrashed: true, includePurged: true }).map((p) => p.id);
  const visible = nb.pages.list().map((p) => p.id);
  inst.docStore.release(notebookDocId(notebookId));
  return { all, visible };
}

/** Each copied page's stroke bytes as sorted arrays, pages sorted, so page and stroke order do not matter. */
function strokeSets(content: { readonly strokes: Uint8Array[][] }): number[][][] {
  return content.strokes
    .map((page) => page.map((bytes) => Array.from(bytes)).sort())
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

async function purgePageInNotebook(
  inst: Instance,
  notebookId: string,
  pageId: string,
): Promise<void> {
  const nbDoc = await inst.docStore.open(notebookDocId(notebookId));
  const nb = notebookOf(nbDoc, inst.model);
  nb.pages.trash(pageId);
  nb.pages.markPurged(pageId);
  inst.docStore.release(notebookDocId(notebookId));
  await inst.docStore.flush();
}

async function addStroke(
  inst: Instance,
  pageId: string,
  strokeId: string,
  byte: number,
): Promise<void> {
  const pgDoc = await inst.docStore.open(pageDocId(pageId));
  pageOf(pgDoc, inst.model).setStroke(strokeId, new Uint8Array([byte]));
  inst.docStore.release(pageDocId(pageId));
  await inst.docStore.flush();
}

/** A `pg:` doc its notebook does not list (a true orphan): its header names `notebookId`. */
async function seedOrphanPage(
  inst: Instance,
  pageId: string,
  notebookId: string,
  byte: number,
): Promise<void> {
  const pgDoc = await inst.docStore.open(pageDocId(pageId));
  const pg = pageOf(pgDoc, inst.model);
  pg.ensureMeta({ notebookId, pageId });
  pg.setStroke(`s-${pageId}`, new Uint8Array([byte]));
  inst.docStore.release(pageDocId(pageId));
  await inst.docStore.flush();
}

/** A `lib` entry for a notebook whose `nb:` doc never reaches this device, then its purge. */
async function purgedNotebookWithoutDoc(
  rig: Rig,
  inst: Instance,
  notebookId: string,
): Promise<void> {
  const libDoc = await inst.docStore.open('lib');
  libraryOf(libDoc, inst.model).notebooks.create({ id: notebookId, title: 'Missing Nb' });
  inst.docStore.release('lib');
  await inst.docStore.flush();
  rig.clock.advance(10);
  await purgeNotebookInLib(inst, notebookId);
  rig.clock.advance(10);
}

/**
 * Notebook X: live pg-a [11] and pg-p [22], all uploaded; pg-p then purged (its marker uploaded too);
 * an unuploaded stroke [12] on pg-a; X purged. Only pg-a's work needs keeping.
 */
async function purgedNotebookWithUploadedPurgedPage(rig: Rig, inst: Instance): Promise<void> {
  await createNotebook(inst, 'nb-x', 'Notebook X', [
    { id: 'pg-a', stroke: ['s-a', 11] },
    { id: 'pg-p', stroke: ['s-p', 22] },
  ]);
  await markUploaded(inst.store, [notebookDocId('nb-x'), pageDocId('pg-a'), pageDocId('pg-p')]);
  rig.clock.advance(50);
  await purgePageInNotebook(inst, 'nb-x', 'pg-p');
  await markUploaded(inst.store, [notebookDocId('nb-x')]);
  rig.clock.advance(50);
  await addStroke(inst, 'pg-a', 's-a2', 12);
  rig.clock.advance(50);
  await purgeNotebookInLib(inst, 'nb-x');
}

describe("a copy another device made never stops this device's copy (B11-fix ruling 2)", () => {
  it("copies a notebook whose purge another device already recovered, with this device's strokes", async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-b');
    await createNotebook(inst, 'nb-physics', 'Physics', [
      { id: 'pg-forces', stroke: ['s-written-on-b', 41] },
    ]);
    await addOtherDevicesCopy(inst, 'nb-physics');
    rig.clock.advance(50);
    await purgeNotebookInLib(inst, 'nb-physics');

    const res = await rig.drive(
      reconcilePurges(depsOf(inst, rig.scheduler), { recoveredTitle: RECOVERED }),
    );

    expect(res.purged).toEqual(['nb-physics']);
    expect(res.recovered).toHaveLength(1);
    const ownCopy = res.recovered[0] ?? '';
    expect(ownCopy).not.toBe('copy-from-other-device');
    expect((await copiesOf(inst, 'nb-physics')).sort()).toEqual(
      ['copy-from-other-device', ownCopy].sort(),
    );
    const content = await copyContent(inst, ownCopy);
    expect(content.strokes).toEqual([[new Uint8Array([41])]]);
  });

  it("copies a page whose purge another device already recovered, with this device's strokes", async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-b');
    await createNotebook(inst, 'nb-chem', 'Chemistry', [
      { id: 'pg-keep', stroke: ['s-kept', 1] },
      { id: 'pg-gone', stroke: ['s-written-on-b', 42] },
    ]);
    await addOtherDevicesCopy(inst, 'pg:pg-gone');
    rig.clock.advance(50);
    const nbDoc = await inst.docStore.open(notebookDocId('nb-chem'));
    const nb = notebookOf(nbDoc, inst.model);
    nb.pages.trash('pg-gone');
    nb.pages.markPurged('pg-gone');
    inst.docStore.release(notebookDocId('nb-chem'));
    await inst.docStore.flush();

    const res = await rig.drive(
      reconcilePurges(depsOf(inst, rig.scheduler), { recoveredTitle: RECOVERED }),
    );

    expect(res.purged).toEqual(['pg:pg-gone']);
    expect(res.recovered).toHaveLength(1);
    const ownCopy = res.recovered[0] ?? '';
    expect((await copiesOf(inst, 'pg:pg-gone')).sort()).toEqual(
      ['copy-from-other-device', ownCopy].sort(),
    );
    const content = await copyContent(inst, ownCopy);
    expect(content.strokes).toEqual([[new Uint8Array([42])]]);
  });
});

describe('a crash in the middle of a recovery copy never makes a second copy (B11-fix ruling 2)', () => {
  it('records the finished copy after a crash between the lib flush and the recovery record', async () => {
    const rig = createRig();
    const first = await rig.bootInstance('ipad-b');
    await createNotebook(first, 'nb-bio', 'Biology', [
      { id: 'pg-cells', stroke: ['s-cells', 51] },
      { id: 'pg-dna', stroke: ['s-dna', 52] },
    ]);
    rig.clock.advance(50);
    await purgeNotebookInLib(first, 'nb-bio');

    const trap = { armed: true };
    const crashing: PurgeDeps = {
      ...depsOf(first, rig.scheduler),
      store: crashOnMetaPut(first.store, 'purge.recoveries', trap),
    };
    await expect(
      rig.drive(reconcilePurges(crashing, { recoveredTitle: RECOVERED })),
    ).rejects.toBeInstanceOf(SimulatedCrash);
    expect(trap.armed).toBe(false);
    const [madeBeforeCrash, ...extra] = await copiesOf(first, 'nb-bio');
    expect(extra).toEqual([]);
    expect(madeBeforeCrash).toBeDefined();
    first.closeInstance();

    const second = await rig.bootInstance('ipad-b');
    const res = await rig.drive(
      reconcilePurges(depsOf(second, rig.scheduler), { recoveredTitle: RECOVERED }),
    );

    expect(res.recovered).toEqual([madeBeforeCrash]);
    expect(res.purged).toEqual(['nb-bio']);
    expect(await copiesOf(second, 'nb-bio')).toEqual([madeBeforeCrash]);
    const content = await copyContent(second, madeBeforeCrash ?? '');
    expect(content.strokes).toEqual([[new Uint8Array([51])], [new Uint8Array([52])]]);
    expect(await readMeta(second.store, 'purge.recoveries')).toMatchObject({
      'nb-bio': { copyNotebookId: madeBeforeCrash },
    });
    expect(await readMeta(second.store, 'purge.recoveryIntents')).toBeUndefined();

    // A later sweep finds nothing more to do.
    const again = await rig.drive(
      reconcilePurges(depsOf(second, rig.scheduler), { recoveredTitle: RECOVERED }),
    );
    expect(again.recovered).toEqual([]);
    expect(await copiesOf(second, 'nb-bio')).toEqual([madeBeforeCrash]);
  });

  it.each([
    { uploadedInBetween: false, label: '' },
    { uploadedInBetween: true, label: ', even when its changes were uploaded in between' },
  ])(
    'finishes the same copy, under the same ids, after a crash before its lib entry$label',
    async ({ uploadedInBetween }) => {
      const rig = createRig();
      const first = await rig.bootInstance('ipad-b');
      await createNotebook(first, 'nb-geo', 'Geography', [
        { id: 'pg-rivers', stroke: ['s-rivers', 61] },
        { id: 'pg-hills', stroke: ['s-hills', 62] },
      ]);
      rig.clock.advance(50);
      await purgeNotebookInLib(first, 'nb-geo');

      const crashing = crashBeforeLibEntry(first.docStore, notebookDocId('nb-geo'));
      await expect(
        rig.drive(
          reconcilePurges(
            { ...depsOf(first, rig.scheduler), docStore: crashing.docStore },
            { recoveredTitle: RECOVERED },
          ),
        ),
      ).rejects.toBeInstanceOf(SimulatedCrash);
      expect(crashing.openedCopies).toHaveLength(1);
      const copyNbDocId = crashing.openedCopies[0] ?? 'nb:missing';
      expect(await copiesOf(first, 'nb-geo')).toEqual([]);
      expect(await storedDocIds(first.store)).toContain(copyNbDocId);
      first.closeInstance();

      const second = await rig.bootInstance('ipad-b');
      if (uploadedInBetween) {
        // The source's changes now count as uploaded and are older than the purge, so only the
        // unfinished copy says this device must keep them.
        await markUploaded(second.store, [
          notebookDocId('nb-geo'),
          pageDocId('pg-rivers'),
          pageDocId('pg-hills'),
        ]);
      }
      const res = await rig.drive(
        reconcilePurges(depsOf(second, rig.scheduler), { recoveredTitle: RECOVERED }),
      );

      const copyId = copyNbDocId.slice('nb:'.length);
      expect(res.recovered).toEqual([copyId]);
      expect(res.purged).toEqual(['nb-geo']);
      expect(await copiesOf(second, 'nb-geo')).toEqual([copyId]);
      const content = await copyContent(second, copyId);
      expect(content.strokes).toEqual([[new Uint8Array([61])], [new Uint8Array([62])]]);
      // Only the copy's docs are stored: the re-run rewrote the docs the crashed attempt wrote,
      // so no half copy is left behind.
      expect(await storedDocIds(second.store)).toEqual(
        [copyNbDocId, ...content.pageIds.map((id) => pageDocId(id))].sort(),
      );
      expect(await readMeta(second.store, 'purge.recoveryIntents')).toBeUndefined();
    },
  );
});

describe('orphan page repair sweep (Q3 ruling R2)', () => {
  it('skips orphan pg: docs when scanOrphanPages is omitted, and purges safe orphans when true', async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-orphan-clean');

    // Only the page doc `pg:pg-orphan` exists locally; `nb:nb-gone` never reached this device.
    const pgDoc = await inst.docStore.open(pageDocId('pg-orphan'));
    const pgAcc = pageOf(pgDoc, inst.model);
    pgAcc.ensureMeta({ notebookId: 'nb-gone', pageId: 'pg-orphan' });
    pgAcc.setStroke('s1', new Uint8Array([1, 2, 3]));
    inst.docStore.release(pageDocId('pg-orphan'));
    await inst.docStore.flush();
    // Mark all ops uploaded and older than `deletedAt` -> safe to purge.
    await markUploaded(inst.store, [pageDocId('pg-orphan')]);

    rig.clock.advance(10);
    const libDoc = await inst.docStore.open('lib');
    const libAcc = libraryOf(libDoc, inst.model);
    libAcc.notebooks.create({ id: 'nb-gone', title: 'Gone Elsewhere' });
    libAcc.notebooks.trash('nb-gone');
    inst.docStore.release('lib');
    await inst.docStore.flush();
    rig.clock.advance(10);
    await purgeNotebookInLib(inst, 'nb-gone');

    // Normal sweep: O(1) skip because `nb:nb-gone` is absent.
    const normalSweep = await rig.drive(
      reconcilePurges(depsOf(inst, rig.scheduler), { recoveredTitle: RECOVERED }),
    );
    expect(normalSweep.purged).toEqual([]);
    expect(await storedDocIds(inst.store)).toContain(pageDocId('pg-orphan'));

    // Repair sweep (`scanOrphanPages: true`): finds `pg:pg-orphan` and purges it.
    const repairSweep = await rig.drive(
      reconcilePurges(depsOf(inst, rig.scheduler), {
        recoveredTitle: RECOVERED,
        scanOrphanPages: true,
      }),
    );
    expect(repairSweep.purged).toEqual(['nb-gone']);
    expect(repairSweep.recovered).toEqual([]);
    expect(await storedDocIds(inst.store)).not.toContain(pageDocId('pg-orphan'));
  });

  it('recovers an orphan pg: doc with unuploaded local strokes before purging it (D8 + R2)', async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-orphan-recover');

    const libDoc = await inst.docStore.open('lib');
    const libAcc = libraryOf(libDoc, inst.model);
    libAcc.notebooks.create({ id: 'nb-miss', title: 'Missing Nb' });
    libAcc.notebooks.trash('nb-miss');
    inst.docStore.release('lib');
    await inst.docStore.flush();
    rig.clock.advance(10);
    await purgeNotebookInLib(inst, 'nb-miss');

    // Orphan page with unuploaded local stroke (never synced).
    const pgDoc = await inst.docStore.open(pageDocId('pg-local'));
    const pgAcc = pageOf(pgDoc, inst.model);
    pgAcc.ensureMeta({ notebookId: 'nb-miss', pageId: 'pg-local' });
    pgAcc.setStroke('s-keep', new Uint8Array([42, 43]));
    inst.docStore.release(pageDocId('pg-local'));
    await inst.docStore.flush();

    const repairSweep = await rig.drive(
      reconcilePurges(depsOf(inst, rig.scheduler), {
        recoveredTitle: RECOVERED,
        scanOrphanPages: true,
      }),
    );
    expect(repairSweep.purged).toEqual(['nb-miss']);
    expect(repairSweep.recovered).toHaveLength(1);
    const copyId = repairSweep.recovered[0] ?? 'missing';
    const content = await copyContent(inst, copyId);
    expect(content.strokes).toEqual([[new Uint8Array([42, 43])]]);
    expect(await storedDocIds(inst.store)).not.toContain(pageDocId('pg-local'));
  });
});

describe('a normal sweep reads no orphan, and Repair recovers the ones with later work (Q3 fix round 1, ruling 4)', () => {
  it('makes no docs key scan and reads no pg: doc in a normal sweep when no purged notebook has a stored nb: doc', async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-r4-reads');
    await purgedNotebookWithoutDoc(rig, inst, 'nb-gone');
    const orphanIds = ['pg-g0', 'pg-g1', 'pg-g2', 'pg-g3', 'pg-g4'];
    for (const [i, id] of orphanIds.entries()) {
      await seedOrphanPage(inst, id, 'nb-gone', 60 + i);
    }
    await createNotebook(inst, 'nb-live', 'Live', [{ id: 'pg-live', stroke: ['s-live', 1] }]);
    const storedBefore = await storedDocIds(inst.store);
    const reads: DocReads = { keyScans: 0, pgReads: 0 };
    const deps: PurgeDeps = {
      ...depsOf(inst, rig.scheduler),
      store: countingStore(inst.store, reads),
    };

    const normal = await rig.drive(reconcilePurges(deps, { recoveredTitle: RECOVERED }));

    expect(reads).toEqual({ keyScans: 0, pgReads: 0 });
    expect(normal).toEqual({ purged: [], recovered: [], voidMarkers: [], skippedInUse: [] });
    expect(await storedDocIds(inst.store)).toEqual(storedBefore);

    const repair = await rig.drive(
      reconcilePurges(deps, { recoveredTitle: RECOVERED, scanOrphanPages: true }),
    );

    expect(reads.keyScans).toBeGreaterThan(0);
    expect(reads.pgReads).toBeGreaterThanOrEqual(orphanIds.length);
    expect(repair.purged).toEqual(['nb-gone']);
    expect(repair.recovered).toHaveLength(1);
    const copyId = repair.recovered[0] ?? 'missing';
    expect(strokeSets(await copyContent(inst, copyId))).toEqual([
      [[60]],
      [[61]],
      [[62]],
      [[63]],
      [[64]],
    ]);
    const copyPages = await notebookPages(inst, copyId);
    expect(await storedDocIds(inst.store)).toEqual(
      [
        notebookDocId(copyId),
        ...copyPages.all.map((id) => pageDocId(id)),
        notebookDocId('nb-live'),
        pageDocId('pg-live'),
      ].sort(),
    );
  });

  /** Notebook nb-miss, never stored here, purged; its orphan pg-k [91] edited before or after the purge, all uploaded. */
  async function uploadedOrphan(rig: Rig, inst: Instance, editAfterDelete: boolean): Promise<void> {
    const libDoc = await inst.docStore.open('lib');
    libraryOf(libDoc, inst.model).notebooks.create({ id: 'nb-miss', title: 'Missing' });
    inst.docStore.release('lib');
    await inst.docStore.flush();
    rig.clock.advance(10);
    if (!editAfterDelete) {
      await seedOrphanPage(inst, 'pg-k', 'nb-miss', 91);
      rig.clock.advance(10);
    }
    await purgeNotebookInLib(inst, 'nb-miss');
    rig.clock.advance(10);
    if (editAfterDelete) {
      await seedOrphanPage(inst, 'pg-k', 'nb-miss', 91);
    }
    await markUploaded(inst.store, [pageDocId('pg-k')]);
  }

  it('K1: Repair copies an orphan whose edits after the purge are all uploaded, then purges it', async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-r4-k1');
    await uploadedOrphan(rig, inst, true);

    const repair = await sweep(rig, inst, true);

    expect(repair.purged).toEqual(['nb-miss']);
    expect(repair.recovered).toHaveLength(1);
    const copyId = repair.recovered[0] ?? 'missing';
    expect(await notebookTitles(inst)).toEqual(['Recovered Missing']);
    expect(strokeSets(await copyContent(inst, copyId))).toEqual([[[91]]]);
    const copyPages = await notebookPages(inst, copyId);
    expect(copyPages.visible).toEqual(copyPages.all);
    expect(await storedDocIds(inst.store)).toEqual(
      [notebookDocId(copyId), ...copyPages.all.map((id) => pageDocId(id))].sort(),
    );
  });

  it('K2: Repair purges an orphan whose uploaded edits are older than the purge, with no copy', async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-r4-k2');
    await uploadedOrphan(rig, inst, false);

    const repair = await sweep(rig, inst, true);

    expect(repair.purged).toEqual(['nb-miss']);
    expect(repair.recovered).toEqual([]);
    expect(await recoveredFromKeys(inst)).toEqual([]);
    expect(await storedDocIds(inst.store)).toEqual([]);
  });
});

describe('the second pairing loop pairs only true orphans (Q3 fix round 1, ruling 2)', () => {
  it("gives a normal sweep's notebook copy only the source's pages that are not purged", async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-q3-r2a');
    await purgedNotebookWithUploadedPurgedPage(rig, inst);

    const res = await sweep(rig, inst);

    expect(res.purged).toEqual(['nb-x']);
    expect(res.recovered).toHaveLength(1);
    const copyId = res.recovered[0] ?? 'missing';
    expect((await libEntry(inst, copyId))?.pageCount).toBe(1);
    const pages = await notebookPages(inst, copyId);
    expect(pages.all).toHaveLength(1);
    expect(pages.visible).toEqual(pages.all);
    expect(strokeSets(await copyContent(inst, copyId))).toEqual([[[11], [12]]]);
    // pg-p's purged, uploaded content is copied nowhere: only the copy's docs are left.
    expect(await storedDocIds(inst.store)).toEqual(
      [notebookDocId(copyId), ...pages.all.map((id) => pageDocId(id))].sort(),
    );
  });

  it('recovers nothing in a second normal sweep after that copy', async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-q3-r2b');
    await purgedNotebookWithUploadedPurgedPage(rig, inst);
    const first = await sweep(rig, inst);
    expect(first.recovered).toHaveLength(1);
    const storedAfterFirst = await storedDocIds(inst.store);

    const second = await sweep(rig, inst);

    expect(second.recovered).toEqual([]);
    expect(second.purged).toEqual([]);
    expect(await recoveredFromKeys(inst)).toEqual(['nb-x']);
    expect(await storedDocIds(inst.store)).toEqual(storedAfterFirst);
  });

  it('still copies true orphan pages in a Repair sweep, as visible pages of the copy', async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-q3-r2c');
    await purgedNotebookWithoutDoc(rig, inst, 'nb-miss');
    await seedOrphanPage(inst, 'pg-o1', 'nb-miss', 71);
    await seedOrphanPage(inst, 'pg-o2', 'nb-miss', 72);

    const normal = await sweep(rig, inst);
    expect(normal.recovered).toEqual([]);
    expect(normal.purged).toEqual([]);
    expect(await storedDocIds(inst.store)).toEqual([pageDocId('pg-o1'), pageDocId('pg-o2')]);

    const repair = await sweep(rig, inst, true);
    expect(repair.purged).toEqual(['nb-miss']);
    expect(repair.recovered).toHaveLength(1);
    const copyId = repair.recovered[0] ?? 'missing';
    expect((await libEntry(inst, copyId))?.pageCount).toBe(2);
    const pages = await notebookPages(inst, copyId);
    expect(pages.visible).toHaveLength(2);
    expect(pages.all).toEqual(pages.visible);
    expect(strokeSets(await copyContent(inst, copyId))).toEqual([[[71]], [[72]]]);
    expect(await storedDocIds(inst.store)).toEqual(
      [notebookDocId(copyId), ...pages.all.map((id) => pageDocId(id))].sort(),
    );

    const again = await sweep(rig, inst, true);
    expect(again.recovered).toEqual([]);
    expect(again.purged).toEqual([]);
  });
});

describe("a purged page's own work survives its notebook's purge (Q3 fix round 1, ruling 3; D8)", () => {
  /**
   * Q3-F3 (review issue 3). Page pg-p of notebook X is purged while its `pg:` doc still holds unuploaded
   * strokes, as when another device deletes the page and then the notebook forever and both markers arrive in
   * one pull. The notebook-level recovery copy left the validly purged page out and then purged its doc with
   * the notebook, so the strokes were lost (base 5e0bc0d too). It now keeps the page, as a visible page.
   */
  it("Q3-F3: copies a purged page with unuploaded strokes into the notebook's recovery copy, as a visible page", async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-q3-f3');
    await createNotebook(inst, 'nb-x', 'Notebook X', [
      { id: 'pg-a', stroke: ['s-a', 11] },
      { id: 'pg-p', stroke: ['s-p', 22] },
    ]);
    rig.clock.advance(50);
    await purgePageInNotebook(inst, 'nb-x', 'pg-p');
    rig.clock.advance(50);
    await purgeNotebookInLib(inst, 'nb-x');

    const res = await sweep(rig, inst);

    expect(res.purged).toEqual(['nb-x']);
    expect(res.recovered).toHaveLength(1);
    const copyId = res.recovered[0] ?? 'missing';
    expect((await libEntry(inst, copyId))?.pageCount).toBe(2);
    const pages = await notebookPages(inst, copyId);
    expect(pages.visible).toHaveLength(2);
    expect(pages.all).toEqual(pages.visible);
    expect(strokeSets(await copyContent(inst, copyId))).toEqual([[[11]], [[22]]]);
    expect(await storedDocIds(inst.store)).toEqual(
      [notebookDocId(copyId), ...pages.all.map((id) => pageDocId(id))].sort(),
    );
  });

  it('leaves a purged page with nothing unuploaded and nothing later than its own marker out of the copy', async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-q3-f3-out');
    await purgedNotebookWithUploadedPurgedPage(rig, inst);

    const res = await sweep(rig, inst);

    const copyId = res.recovered[0] ?? 'missing';
    expect(res.recovered).toHaveLength(1);
    const strokes = strokeSets(await copyContent(inst, copyId)).flat(2);
    expect(strokes).toContain(11);
    expect(strokes).not.toContain(22);
    expect(await storedDocIds(inst.store)).not.toContain(pageDocId('pg-p'));
  });

  it("makes a copy for a purged page whose uploaded work is later than its own marker, though older than the notebook's", async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-q3-f3-later');
    await createNotebook(inst, 'nb-x', 'Notebook X', [
      { id: 'pg-a', stroke: ['s-a', 11] },
      { id: 'pg-p', stroke: ['s-p', 22] },
    ]);
    rig.clock.advance(50);
    await purgePageInNotebook(inst, 'nb-x', 'pg-p');
    rig.clock.advance(50);
    // Written after the page's marker (another device's offline stroke would arrive the same way).
    await addStroke(inst, 'pg-p', 's-p2', 23);
    await markUploaded(inst.store, [notebookDocId('nb-x'), pageDocId('pg-a'), pageDocId('pg-p')]);
    rig.clock.advance(50);
    await purgeNotebookInLib(inst, 'nb-x');

    const res = await sweep(rig, inst);

    expect(res.purged).toEqual(['nb-x']);
    expect(res.recovered).toHaveLength(1);
    const copyId = res.recovered[0] ?? 'missing';
    const pages = await notebookPages(inst, copyId);
    expect(pages.visible).toHaveLength(2);
    expect(strokeSets(await copyContent(inst, copyId))).toEqual([[[11]], [[22], [23]]]);
  });

  it.each([
    { crashPoint: 'before the copy writes any doc' as const },
    { crashPoint: 'before the copy gets its lib entry' as const },
  ])(
    'finishes a copy a crash interrupted $crashPoint with the purged page it chose, even when that page was uploaded in between',
    async ({ crashPoint }) => {
      const rig = createRig();
      const first = await rig.bootInstance('ipad-q3-f3-resume');
      await createNotebook(first, 'nb-x', 'Notebook X', [
        { id: 'pg-a', stroke: ['s-a', 11] },
        { id: 'pg-p', stroke: ['s-p', 22] },
      ]);
      rig.clock.advance(50);
      await purgePageInNotebook(first, 'nb-x', 'pg-p');
      rig.clock.advance(50);
      await purgeNotebookInLib(first, 'nb-x');
      const crashing =
        crashPoint === 'before the copy writes any doc'
          ? crashBeforeCopyDocs(first.docStore, [pageDocId('pg-a'), pageDocId('pg-p')])
          : crashBeforeLibEntry(first.docStore, notebookDocId('nb-x')).docStore;
      await expect(
        rig.drive(
          reconcilePurges(
            { ...depsOf(first, rig.scheduler), docStore: crashing },
            { recoveredTitle: RECOVERED },
          ),
        ),
      ).rejects.toBeInstanceOf(SimulatedCrash);
      const intents = (await readMeta(first.store, 'purge.recoveryIntents')) as Record<
        string,
        { readonly copyNotebookId: string; readonly pageIds: Record<string, string> }
      >;
      const intent = intents['nb-x'];
      expect(Object.keys(intent?.pageIds ?? {}).sort()).toEqual(['pg-a', 'pg-p']);
      const copyId = intent?.copyNotebookId ?? 'missing';
      first.closeInstance();

      const second = await rig.bootInstance('ipad-q3-f3-resume');
      // pg-p's work now counts as uploaded and is older than its marker: only the intent keeps it.
      await markUploaded(second.store, [
        notebookDocId('nb-x'),
        pageDocId('pg-a'),
        pageDocId('pg-p'),
      ]);
      const res = await sweep(rig, second);

      expect(res.recovered).toEqual([copyId]);
      expect(res.purged).toEqual(['nb-x']);
      expect((await libEntry(second, copyId))?.pageCount).toBe(2);
      const pages = await notebookPages(second, copyId);
      expect(pages.visible).toHaveLength(2);
      expect(pages.all).toEqual(pages.visible);
      expect(strokeSets(await copyContent(second, copyId))).toEqual([[[11]], [[22]]]);
      expect(await storedDocIds(second.store)).toEqual(
        [notebookDocId(copyId), ...pages.all.map((id) => pageDocId(id))].sort(),
      );
    },
  );
});

describe('a true orphan page goes into every recovery copy of its notebook (Q3 fix round 1, Q3-F4 ruling)', () => {
  /**
   * Q3-F4 (R5 finding of fix round 1). The purged notebook's `nb:` doc is stored, and a true orphan `pg:` doc
   * (its header names the notebook, no stored notebook lists it, as after a crash between a new page's `pg:`
   * commit and its `nb:` commit) holds unuploaded strokes. A normal sweep collected the orphan through the orphan
   * index, made a copy because of the orphan's work, left the orphan out of the copy (true orphans were paired
   * only in Repair), then purged the orphan with the notebook. Base 5e0bc0d lost it the same way. Every sweep
   * that makes a recovery copy now pairs the true orphans.
   */
  it("Q3-F4: a normal sweep keeps a true orphan page's unuploaded strokes when the notebook's nb: doc is stored", async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-q3-f4');
    await createNotebook(inst, 'nb-y', 'Notebook Y', [{ id: 'pg-b', stroke: ['s-b', 31] }]);
    await markUploaded(inst.store, [notebookDocId('nb-y'), pageDocId('pg-b')]);
    await seedOrphanPage(inst, 'pg-o', 'nb-y', 33);
    rig.clock.advance(50);
    await purgeNotebookInLib(inst, 'nb-y');

    const res = await sweep(rig, inst);

    expect(res.purged).toEqual(['nb-y']);
    expect(res.recovered).toHaveLength(1);
    const copyId = res.recovered[0] ?? 'missing';
    expect((await libEntry(inst, copyId))?.pageCount).toBe(2);
    const pages = await notebookPages(inst, copyId);
    expect(pages.visible).toHaveLength(2);
    expect(pages.all).toEqual(pages.visible);
    expect(strokeSets(await copyContent(inst, copyId))).toEqual([[[31]], [[33]]]);
    expect(await storedDocIds(inst.store)).toEqual(
      [notebookDocId(copyId), ...pages.all.map((id) => pageDocId(id))].sort(),
    );
  });

  it.each([
    { crashPoint: 'before the copy writes any doc' as const },
    { crashPoint: 'before the copy gets its lib entry' as const },
  ])(
    "a Repair copy a crash interrupted $crashPoint, finished by a later normal sweep, keeps the orphan's strokes",
    async ({ crashPoint }) => {
      const rig = createRig();
      const first = await rig.bootInstance('ipad-q3-f4-resume');
      await createNotebook(first, 'nb-y', 'Notebook Y', [{ id: 'pg-b', stroke: ['s-b', 31] }]);
      await markUploaded(first.store, [notebookDocId('nb-y'), pageDocId('pg-b')]);
      await seedOrphanPage(first, 'pg-o', 'nb-y', 33);
      rig.clock.advance(50);
      await purgeNotebookInLib(first, 'nb-y');

      const crashing =
        crashPoint === 'before the copy writes any doc'
          ? crashBeforeCopyDocs(first.docStore, [pageDocId('pg-b'), pageDocId('pg-o')])
          : crashBeforeLibEntry(first.docStore, notebookDocId('nb-y')).docStore;
      await expect(
        rig.drive(
          reconcilePurges(
            { ...depsOf(first, rig.scheduler), docStore: crashing },
            { recoveredTitle: RECOVERED, scanOrphanPages: true },
          ),
        ),
      ).rejects.toBeInstanceOf(SimulatedCrash);
      // The Repair attempt chose the orphan: its intent maps both pages.
      const intents = (await readMeta(first.store, 'purge.recoveryIntents')) as Record<
        string,
        { readonly copyNotebookId: string; readonly pageIds: Record<string, string> }
      >;
      const intent = intents['nb-y'];
      expect(Object.keys(intent?.pageIds ?? {}).sort()).toEqual(['pg-b', 'pg-o']);
      const copyId = intent?.copyNotebookId ?? 'missing';
      first.closeInstance();

      const second = await rig.bootInstance('ipad-q3-f4-resume');
      const res = await sweep(rig, second);

      expect(res.recovered).toEqual([copyId]);
      expect(res.purged).toEqual(['nb-y']);
      expect((await libEntry(second, copyId))?.pageCount).toBe(2);
      const pages = await notebookPages(second, copyId);
      expect(pages.visible).toHaveLength(2);
      expect(pages.all).toEqual(pages.visible);
      expect(strokeSets(await copyContent(second, copyId))).toEqual([[[31]], [[33]]]);
      expect(await storedDocIds(second.store)).toEqual(
        [notebookDocId(copyId), ...pages.all.map((id) => pageDocId(id))].sort(),
      );
      expect(await readMeta(second.store, 'purge.recoveryIntents')).toBeUndefined();
    },
  );

  it('three normal sweeps in a row leave one copy, no copy of a copy, every page once, and never pair a purged page the source lists', async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-q3-f4-three');
    // Live pg-a with an unuploaded stroke, validly purged pg-p with nothing to keep, true orphan pg-o.
    await purgedNotebookWithUploadedPurgedPage(rig, inst);
    await seedOrphanPage(inst, 'pg-o', 'nb-x', 33);

    const first = await sweep(rig, inst);
    expect(first.purged).toEqual(['nb-x']);
    expect(first.recovered).toHaveLength(1);
    const copyId = first.recovered[0] ?? 'missing';
    for (const label of ['second sweep', 'third sweep']) {
      const again = await sweep(rig, inst);
      expect(again.recovered, label).toEqual([]);
      expect(again.purged, label).toEqual([]);
    }

    expect(await recoveredFromKeys(inst)).toEqual(['nb-x']);
    expect(await notebookTitles(inst)).toEqual(['Recovered Notebook X']);
    expect((await libEntry(inst, copyId))?.pageCount).toBe(2);
    const pages = await notebookPages(inst, copyId);
    expect(pages.visible).toHaveLength(2);
    expect(pages.all).toEqual(pages.visible);
    // pg-a once, pg-o once, pg-p (purged, listed by the source, nothing to keep) nowhere.
    expect(strokeSets(await copyContent(inst, copyId))).toEqual([[[11], [12]], [[33]]]);
    expect(await storedDocIds(inst.store)).toEqual(
      [notebookDocId(copyId), ...pages.all.map((id) => pageDocId(id))].sort(),
    );
  });

  it("puts an orphan with no local work into the copy that another page's work makes", async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-q3-f4-idle-orphan');
    await createNotebook(inst, 'nb-z', 'Notebook Z', [{ id: 'pg-c', stroke: ['s-c', 41] }]);
    await seedOrphanPage(inst, 'pg-u', 'nb-z', 43);
    await markUploaded(inst.store, [notebookDocId('nb-z'), pageDocId('pg-c'), pageDocId('pg-u')]);
    rig.clock.advance(50);
    await addStroke(inst, 'pg-c', 's-c2', 42);
    rig.clock.advance(50);
    await purgeNotebookInLib(inst, 'nb-z');

    const res = await sweep(rig, inst);

    expect(res.purged).toEqual(['nb-z']);
    expect(res.recovered).toHaveLength(1);
    const copyId = res.recovered[0] ?? 'missing';
    const pages = await notebookPages(inst, copyId);
    expect(pages.visible).toHaveLength(2);
    expect(strokeSets(await copyContent(inst, copyId))).toEqual([[[41], [42]], [[43]]]);
    expect(await storedDocIds(inst.store)).toEqual(
      [notebookDocId(copyId), ...pages.all.map((id) => pageDocId(id))].sort(),
    );
  });

  it('makes no copy when nothing in the notebook has local work, and purges the orphan with it', async () => {
    const rig = createRig();
    const inst = await rig.bootInstance('ipad-q3-f4-no-work');
    await createNotebook(inst, 'nb-w', 'Notebook W', [{ id: 'pg-d', stroke: ['s-d', 51] }]);
    await seedOrphanPage(inst, 'pg-v', 'nb-w', 53);
    await markUploaded(inst.store, [notebookDocId('nb-w'), pageDocId('pg-d'), pageDocId('pg-v')]);
    rig.clock.advance(50);
    await purgeNotebookInLib(inst, 'nb-w');

    const res = await sweep(rig, inst);

    expect(res.purged).toEqual(['nb-w']);
    expect(res.recovered).toEqual([]);
    expect(await recoveredFromKeys(inst)).toEqual([]);
    expect(await storedDocIds(inst.store)).toEqual([]);
  });
});
