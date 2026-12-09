import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createIdFactory } from '@/lib/ids';
import { createScheduler } from '@/lib/scheduler';
import {
  createHlc,
  createOriginRegistry,
  type DocId,
  isPurgeValid,
  isTrashed,
  libraryOf,
  LOCAL_ORIGIN,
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
  createDocBroadcast,
  createDocStore,
  type DocStore,
  openLocalStore,
  type PurgeDeps,
  type ScratchNotebookSource,
} from './index';
import { copyNotebookFromScratch } from './purge';

/**
 * B11v V5: `copyNotebookFromScratch` copies decoded docs (a version row or a backup) under fresh ids, writing
 * page docs first, the `nb:` doc second and the `lib` entry last, and never touches the source docs.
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

const AUDIO = 'a'.repeat(64);
const IMAGE = 'b'.repeat(64);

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
  const model: ModelContext = {
    origins,
    hlc,
    clock,
    ids: createIdFactory(),
    deviceId: 'dev-1',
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
    for (let guard = 0; !isSettled() && guard < 4000; guard++) {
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

  return { clock, scheduler, store, docStore, model, drive };
}

type Rig = Awaited<ReturnType<typeof createRig>>;

/** Decoded source docs as a version row or a backup yields them: never opened through the doc store. */
function buildSource(model: ModelContext): {
  readonly source: ScratchNotebookSource;
  readonly snapshot: () => Map<string, string>;
} {
  const nbDoc = new Y.Doc({ guid: notebookDocId('nb-src'), gc: true });
  const nb = notebookOf(nbDoc, model);
  nb.ensureMeta({ notebookId: 'nb-src' });
  // All four pages are created before any is trashed, so each has its own order key (`create` orders a new page
  // after the last live one, and pages that tie on order sort by id, which the copy changes).
  nb.pages.create({ id: 'p-1' });
  nb.pages.create({ id: 'p-trashed' });
  nb.pages.create({ id: 'p-purged' });
  nb.pages.create({ id: 'p-blank' });
  nb.pages.trash('p-trashed');
  nb.pages.trash('p-purged');
  nb.pages.markPurged('p-purged');
  nb.createRecording({ id: 'rec-keep', title: 'Lecture' });
  nb.appendSegment('rec-keep', { blob: AUDIO, startMs: 0, durationMs: 1_000, mime: 'audio/mp4' });
  nb.createRecording({ id: 'rec-gone', title: 'Old' });
  nb.recordings.trash('rec-gone');
  nb.recordings.markPurged('rec-gone');
  nb.registerAsset({ sha256: IMAGE, kind: 'image', mime: 'image/png', bytes: 10 });
  nb.markUnref(IMAGE, 123);
  nbDoc.transact(() => {
    nbDoc.getMap<unknown>('meta').set('futureField', 'kept');
  }, LOCAL_ORIGIN);

  const pageDoc = (pageId: string, strokeId: string, bytes: number[]): Y.Doc => {
    const doc = new Y.Doc({ guid: pageDocId(pageId), gc: true });
    const page = pageOf(doc, model);
    page.ensureMeta({ notebookId: 'nb-src' });
    page.setStroke(strokeId, new Uint8Array(bytes));
    return doc;
  };
  const p1 = pageDoc('p-1', 's-1', [1, 2, 3]);
  pageOf(p1, model).createItem({
    id: 'it-unk',
    kind: 'molecule-3d',
    frame: { x: 5, y: 5, w: 90, h: 90, rot: 0 },
    extra: { smiles: 'C1=CC=CC=C1' },
  });
  const pages = new Map<string, Y.Doc>([
    ['p-1', p1],
    ['p-trashed', pageDoc('p-trashed', 's-2', [4, 5])],
    ['p-purged', pageDoc('p-purged', 's-3', [6])],
  ]);
  const encode = (doc: Y.Doc): string => Array.from(Y.encodeStateAsUpdateV2(doc)).join(',');
  const snapshot = (): Map<string, string> => {
    const out = new Map<string, string>();
    out.set('nb', encode(nbDoc));
    for (const [id, doc] of pages) {
      out.set(id, encode(doc));
    }
    return out;
  };
  return { source: { nb: nbDoc, pages }, snapshot };
}

/** Records the doc store calls that write, in order. */
function spyDocStore(docStore: DocStore, log: string[], failOn?: DocId): DocStore {
  return new Proxy(docStore, {
    get(target, prop, receiver): unknown {
      if (prop === 'open') {
        return async (docId: DocId) => {
          log.push(`open ${docId}`);
          if (docId === failOn) {
            throw new Error('injected failure');
          }
          return target.open(docId);
        };
      }
      if (prop === 'flush') {
        return async () => {
          log.push('flush');
          await target.flush();
        };
      }
      const member = Reflect.get(target, prop, receiver) as unknown;
      return typeof member === 'function'
        ? (member as (...args: unknown[]) => unknown).bind(target)
        : member;
    },
  });
}

async function createFolder(rig: Rig, folderId: string): Promise<void> {
  const libDoc = await rig.docStore.open('lib');
  try {
    libraryOf(libDoc, rig.model).folders.create({ id: folderId, name: 'Chemistry' });
  } finally {
    rig.docStore.release('lib');
  }
}

describe('copyNotebookFromScratch (B11v V5)', () => {
  it('writes pages, then the notebook, then the library entry under fresh ids, leaving the source untouched', async () => {
    const rig = await createRig();
    await createFolder(rig, 'f-1');
    const { source, snapshot } = buildSource(rig.model);
    const before = snapshot();
    const log: string[] = [];
    const deps: PurgeDeps = {
      store: rig.store,
      docStore: spyDocStore(rig.docStore, log),
      model: rig.model,
      scheduler: rig.scheduler,
    };

    const result = await rig.drive(
      copyNotebookFromScratch(deps, source, {
        title: 'Organic Chem (restored Dec 8, 9:41 AM)',
        folder: 'f-1',
        tags: ['tag-1'],
        starred: true,
        cover: { kind: 'color', color: '#9373D1' },
      }),
    );

    // Fresh ids for the notebook and for every page not validly purged (the trashed and the blank one too).
    expect(result.notebookId).not.toBe('nb-src');
    expect(result.pageIds).toHaveLength(3);
    for (const id of result.pageIds) {
      expect(['p-1', 'p-trashed', 'p-purged', 'p-blank']).not.toContain(id);
    }
    expect(new Set(result.pageIds).size).toBe(3);
    // `pageIds` follows the source's page order without the purged page.
    const sourceOrder = notebookOf(source.nb, rig.model)
      .pages.list({ includeTrashed: true })
      .filter((p) => !isPurgeValid(p))
      .map((p) => p.id);
    const newIdOf = new Map(sourceOrder.map((id, i) => [id, result.pageIds[i]]));
    const newP1 = newIdOf.get('p-1');
    const newTrashed = newIdOf.get('p-trashed');
    if (newP1 === undefined || newTrashed === undefined || !newIdOf.has('p-blank')) {
      throw new Error('expected page ids');
    }

    // Write order: page docs, the `nb:` doc, a flush, then `lib` (the blank page has no doc to copy).
    expect(log).toEqual([
      `open ${pageDocId(newP1)}`,
      `open ${pageDocId(newTrashed)}`,
      `open ${notebookDocId(result.notebookId)}`,
      'flush',
      'open lib',
      'flush',
    ]);

    const nbDoc = await rig.docStore.open(notebookDocId(result.notebookId));
    const nb = notebookOf(nbDoc, rig.model);
    expect(nb.meta()?.notebookId).toBe(result.notebookId);
    expect(nbDoc.getMap<unknown>('meta').get('futureField')).toBe('kept');
    expect(nb.pages.list({ includeTrashed: true }).map((p) => p.id)).toEqual(result.pageIds);
    expect(nb.pages.get(newTrashed)?.deletedAt).toBeDefined();
    expect(nb.recordings.get('rec-keep')?.segments.map((s) => s.blob)).toEqual([AUDIO]);
    expect(nbDoc.getMap<unknown>('recordings').has('rec-gone')).toBe(false);
    expect(nb.asset(IMAGE)).not.toBeNull();
    expect(nb.asset(IMAGE)?.unrefAt).toBeUndefined();
    rig.docStore.release(notebookDocId(result.notebookId));

    const pgDoc = await rig.docStore.open(pageDocId(newP1));
    const page = pageOf(pgDoc, rig.model);
    expect(page.stroke('s-1')).toEqual(new Uint8Array([1, 2, 3]));
    expect(page.item('it-unk')?.unknownFields).toEqual({ smiles: 'C1=CC=CC=C1' });
    expect(pgDoc.getMap<unknown>('meta').get('pageId')).toBe(newP1);
    expect(pgDoc.getMap<unknown>('meta').get('notebookId')).toBe(result.notebookId);
    rig.docStore.release(pageDocId(newP1));

    const libDoc = await rig.docStore.open('lib');
    const entry = libraryOf(libDoc, rig.model).notebooks.get(result.notebookId);
    rig.docStore.release('lib');
    expect(entry?.title).toBe('Organic Chem (restored Dec 8, 9:41 AM)');
    expect(entry?.folder).toBe('f-1');
    expect(entry?.pageCount).toBe(3);
    expect(entry?.starred).toBe(true);
    expect(entry?.tags).toEqual(['tag-1']);
    expect(entry?.cover).toEqual({ kind: 'color', color: '#9373D1' });
    expect(isTrashed(entry)).toBe(false);

    // The source docs are byte-identical and were never opened through the store.
    expect(snapshot()).toEqual(before);
    expect(log.some((line) => line.includes('nb-src') || line.includes('p-1 '))).toBe(false);
  });

  it('puts a trashed copy straight into Trash with deletedAt in the same library write (V13)', async () => {
    const rig = await createRig();
    const { source } = buildSource(rig.model);
    const libDoc = await rig.docStore.open('lib');
    const libOrigins: unknown[] = [];
    libDoc.on('afterTransaction', (tr: Y.Transaction) => {
      libOrigins.push(tr.origin);
    });
    const deps: PurgeDeps = { store: rig.store, docStore: rig.docStore, model: rig.model };

    // `lib` stays open across the copy, so the copy writes into the same instance.
    const result = await rig.drive(
      copyNotebookFromScratch(deps, source, { title: 'Old notes', folder: null, trashed: true }),
    );
    rig.docStore.release('lib');

    const lib = await rig.docStore.open('lib');
    const entry = libraryOf(lib, rig.model).notebooks.get(result.notebookId);
    rig.docStore.release('lib');
    expect(entry?.folder).toBeNull();
    expect(entry?.tags).toEqual([]);
    expect(isTrashed(entry)).toBe(true);
    expect(entry?.deletedAt).toBeDefined();
    // One library transaction, as a user action (LOCAL_ORIGIN by default).
    expect(libOrigins).toEqual([LOCAL_ORIGIN]);
  });

  it('passes a custom origin through to the library write', async () => {
    const rig = await createRig();
    const { source } = buildSource(rig.model);
    const libDoc = await rig.docStore.open('lib');
    const libOrigins: unknown[] = [];
    libDoc.on('afterTransaction', (tr: Y.Transaction) => {
      libOrigins.push(tr.origin);
    });
    const deps: PurgeDeps = { store: rig.store, docStore: rig.docStore, model: rig.model };
    const result = await rig.drive(
      copyNotebookFromScratch(deps, source, {
        title: 'System copy',
        folder: null,
        origin: SYSTEM_ORIGIN,
      }),
    );
    rig.docStore.release('lib');
    expect(libOrigins).toEqual([SYSTEM_ORIGIN]);
    const nbDoc = await rig.docStore.open(notebookDocId(result.notebookId));
    expect(notebookOf(nbDoc, rig.model).meta()?.notebookId).toBe(result.notebookId);
    rig.docStore.release(notebookDocId(result.notebookId));
  });

  it('shows nothing in the library when the copy is interrupted before its library entry', async () => {
    const rig = await createRig();
    const { source, snapshot } = buildSource(rig.model);
    const before = snapshot();
    const libDoc = await rig.docStore.open('lib');
    libraryOf(libDoc, rig.model).notebooks.create({ id: 'nb-existing', title: 'Existing' });
    rig.docStore.release('lib');
    await rig.drive(rig.docStore.flush());
    const log: string[] = [];
    const deps: PurgeDeps = {
      store: rig.store,
      docStore: spyDocStore(rig.docStore, log, 'lib'),
      model: rig.model,
    };

    await expect(
      rig.drive(copyNotebookFromScratch(deps, source, { title: 'Copy', folder: null })),
    ).rejects.toThrow('injected failure');

    const lib = await rig.docStore.open('lib');
    const ids = libraryOf(lib, rig.model)
      .notebooks.list({ includeTrashed: true })
      .map((n) => n.id);
    rig.docStore.release('lib');
    expect(ids).toEqual(['nb-existing']);
    expect(snapshot()).toEqual(before);
  });

  it('reads page docs one at a time from a lazy source (backup import)', async () => {
    const rig = await createRig();
    const { source, snapshot } = buildSource(rig.model);
    const before = snapshot();
    const asked: string[] = [];
    const lazy: ScratchNotebookSource = {
      nb: source.nb,
      pages: {
        async get(pageId: string): Promise<Y.Doc | undefined> {
          asked.push(pageId);
          await tickMacrotask();
          return source.pages.get(pageId);
        },
      },
    };
    const deps: PurgeDeps = { store: rig.store, docStore: rig.docStore, model: rig.model };

    const result = await rig.drive(
      copyNotebookFromScratch(deps, lazy, { title: 'Imported', folder: null }),
    );

    // Every kept page is asked for once, in notebook order; the blank page has no doc.
    expect(asked).toEqual(['p-1', 'p-trashed', 'p-blank']);
    expect(result.pageIds).toHaveLength(3);
    const firstPageId = pageDocId(result.pageIds[0] ?? 'missing');
    const pgDoc = await rig.docStore.open(firstPageId);
    expect(pageOf(pgDoc, rig.model).stroke('s-1')).toEqual(new Uint8Array([1, 2, 3]));
    rig.docStore.release(firstPageId);
    expect(snapshot()).toEqual(before);
  });
});
