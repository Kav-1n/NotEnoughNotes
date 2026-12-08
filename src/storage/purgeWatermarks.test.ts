import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createIdFactory } from '@/lib/ids';
import { createScheduler } from '@/lib/scheduler';
import {
  createHlc,
  createOriginRegistry,
  type HlcTimestamp,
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
import { parsePurgedDocs, PURGED_DOCS_META_KEY } from './docStore';
import {
  createDocBroadcast,
  createDocStore,
  type LocalStore,
  type LocalTx,
  openLocalStore,
  purgeLocal,
  type PurgeTarget,
  reconcilePurges,
  type StoreName,
  type TxOptions,
} from './index';
import { PURGED_DOCS_RETENTION_MS } from './purge';
import type { PurgedDocsMetaMap, PurgedDocWatermark } from './types';

/**
 * Local purge watermarks, `meta['purge.purgedDocs']` (ADR-0003 §11 invariant 11, B1b-fix ruling 16):
 * written in the purge transaction, merged by newer `at`, pruned by `reconcilePurges`. The unload
 * stash side (dropping the stashed ops of a purged doc) is in `docStore.test.ts` (D11b).
 */

const cleanups: (() => void)[] = [];

installUnhandledRejectionGuard();

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

const DAY_MS = 24 * 60 * 60 * 1000;
const SWEEP_OPTIONS = { recoveredTitle: (title: string) => `Recovered ${title}` };
const INJECTED_FAILURE = 'Injected transaction failure';

type StoreWrap = (store: LocalStore) => LocalStore;

function createRig(initialWallMs = 50_000_000) {
  const faulty = createFaultyIdb();
  const clock = createFakeClock(initialWallMs, 0);
  const frames = createManualFrames();
  const hub = createMemoryBroadcastHub();
  const origins = createOriginRegistry();
  const scheduler = createScheduler({ clock, frames });

  cleanups.push(() => {
    hub.closeAll();
  });

  /** One app start on the rig's database; `wrapStore` sees every transaction. */
  async function boot(wrapStore?: StoreWrap) {
    const rawStore = await openLocalStore({
      indexedDB: faulty.indexedDB,
      clock,
      random: () => 0.5,
    });
    const store = wrapStore?.(rawStore) ?? rawStore;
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
      deviceId: 'dev-watermarks',
      isReadOnly: (id) => docStore.isReadOnly(id),
    };
    let running = true;
    const shutdown = (): void => {
      if (!running) {
        return;
      }
      running = false;
      docStore.destroy();
      broadcast.close();
      rawStore.close();
    };
    cleanups.push(shutdown);
    return { store, docStore, model, shutdown };
  }

  /** Moves the model clock forward to `wallMs`. */
  function advanceTo(wallMs: number): void {
    clock.advance(wallMs - clock.now());
  }

  return { clock, boot, advanceTo };
}

type Rig = ReturnType<typeof createRig>;
type Instance = Awaited<ReturnType<Rig['boot']>>;

function depsOf(inst: Instance) {
  return { store: inst.store, docStore: inst.docStore, model: inst.model };
}

/** A notebook with one stroke on each page, saved; only `lib` stays open. */
async function seedNotebook(
  inst: Instance,
  notebookId: string,
  pageIds: readonly string[],
): Promise<void> {
  const { docStore, model } = inst;
  libraryOf(await docStore.open('lib'), model).notebooks.create({
    id: notebookId,
    title: `Notebook ${notebookId}`,
  });
  const nbId = notebookDocId(notebookId);
  const nb = notebookOf(await docStore.open(nbId), model);
  nb.ensureMeta({ notebookId });
  for (const pageId of pageIds) {
    nb.pages.create({ id: pageId });
    const page = pageOf(await docStore.open(pageDocId(pageId)), model);
    page.ensureMeta({ notebookId });
    page.setStroke(`s-${pageId}`, new Uint8Array([1]));
  }
  await docStore.flush();
  for (const pageId of pageIds) {
    docStore.release(pageDocId(pageId));
  }
  docStore.release(nbId);
}

/** Trashes and purge-marks a notebook one second later; returns its `purgedAt`. */
async function markNotebookPurged(
  rig: Rig,
  inst: Instance,
  notebookId: string,
): Promise<HlcTimestamp> {
  rig.clock.advance(1_000);
  const lib = libraryOf(await inst.docStore.open('lib'), inst.model);
  lib.trash(notebookId);
  lib.markPurged(notebookId);
  const purgedAt = lib.notebooks.get(notebookId)?.purgedAt;
  await inst.docStore.flush();
  inst.docStore.release('lib');
  if (purgedAt === undefined) {
    throw new Error(`notebook ${notebookId} is not purge-marked`);
  }
  return purgedAt;
}

/** Trashes and purge-marks a page one second later; returns its `purgedAt`. */
async function markPagePurged(
  rig: Rig,
  inst: Instance,
  notebookId: string,
  pageId: string,
): Promise<HlcTimestamp> {
  rig.clock.advance(1_000);
  const nbId = notebookDocId(notebookId);
  const nb = notebookOf(await inst.docStore.open(nbId), inst.model);
  nb.pages.trash(pageId);
  nb.pages.markPurged(pageId);
  const purgedAt = nb.pages.get(pageId)?.purgedAt;
  await inst.docStore.flush();
  inst.docStore.release(nbId);
  if (purgedAt === undefined) {
    throw new Error(`page ${pageId} is not purge-marked`);
  }
  return purgedAt;
}

/**
 * The next app start at `wallMs`: shuts `prev` down (so none of its timers fire), moves the clock,
 * boots a new instance and runs the boot purge sweep. The new instance makes no commit and has no
 * timer due, so the sweep is the only writer while it runs.
 */
async function sweepAt(rig: Rig, prev: Instance, wallMs: number, wrapStore?: StoreWrap) {
  prev.shutdown();
  rig.advanceTo(wallMs);
  const inst = await rig.boot(wrapStore);
  const sweep = await reconcilePurges(depsOf(inst), SWEEP_OPTIONS);
  return { inst, sweep };
}

async function readRecord(store: LocalStore): Promise<unknown> {
  return store.tx(['meta'], 'readonly', async (tx) =>
    tx.objectStore('meta').get(PURGED_DOCS_META_KEY),
  );
}

async function putRecord(store: LocalStore, record: PurgedDocsMetaMap): Promise<void> {
  await store.tx(['meta'], 'readwrite', async (tx) => {
    await tx.objectStore('meta').put(record, PURGED_DOCS_META_KEY);
  });
}

/** The `nb:` and `pg:` doc ids among `ids`, once each, sorted. */
function notebookDataOf(ids: readonly string[]): string[] {
  return [...new Set(ids)].filter((id) => id.startsWith('nb:') || id.startsWith('pg:')).sort();
}

/** Every `nb:` and `pg:` doc with a `docs` record or an `ops` row. */
async function storedNotebookData(store: LocalStore): Promise<string[]> {
  const ids = await store.tx(['docs', 'ops'], 'readonly', async (tx) => {
    const docKeys = await tx.objectStore('docs').getAllKeys();
    const opRows = await tx.objectStore('ops').getAll();
    return [...docKeys, ...opRows.map((r) => r.docId)];
  });
  return notebookDataOf(ids);
}

interface TxHooks {
  /** Runs before the picked transaction opens, with the unwrapped store. */
  readonly before?: (target: LocalStore) => Promise<void>;
  /** Runs inside the picked transaction after its own work; a throw aborts the transaction. */
  readonly after?: <Mode extends 'readonly' | 'readwrite'>(tx: LocalTx<Mode>) => Promise<void>;
}

/** A `LocalStore` that runs `hooks` around each readwrite transaction that `pick` selects. */
function hookReadwriteTx(
  target: LocalStore,
  pick: (stores: readonly StoreName[]) => boolean,
  hooks: TxHooks,
): LocalStore {
  return {
    async tx<T, Mode extends 'readonly' | 'readwrite' = 'readonly' | 'readwrite'>(
      stores: readonly StoreName[],
      mode: Mode,
      fn: (t: LocalTx<Mode>) => Promise<T>,
      txOpts?: TxOptions,
    ): Promise<T> {
      if (mode !== 'readwrite' || !pick(stores)) {
        return target.tx(stores, mode, fn, txOpts);
      }
      await hooks.before?.(target);
      return target.tx(
        stores,
        mode,
        async (t) => {
          const result = await fn(t);
          await hooks.after?.(t);
          return result;
        },
        txOpts,
      );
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
  };
}

const PURGE_TX_STORES: readonly StoreName[] = ['docs', 'ops', 'sync', 'meta'];

function isMetaOnly(stores: readonly StoreName[]): boolean {
  return stores.length === 1 && stores[0] === 'meta';
}

/** What a purge transaction holds after its own work, read inside that transaction. */
interface PurgeTxView {
  readonly record: unknown;
  readonly storedNotebookData: readonly string[];
}

/**
 * Watches each purge transaction (readwrite on `docs`, `ops`, `sync` and `meta`): after the purge's
 * own work, still inside the transaction, it reads the record and which `nb:` and `pg:` docs are
 * left. With `fail`, it then throws, so the whole transaction aborts.
 */
function spyPurgeTx(fail = false): { readonly wrap: StoreWrap; readonly seen: PurgeTxView[] } {
  const seen: PurgeTxView[] = [];
  const wrap: StoreWrap = (target) =>
    hookReadwriteTx(target, (stores) => PURGE_TX_STORES.every((s) => stores.includes(s)), {
      after: async <Mode extends 'readonly' | 'readwrite'>(tx: LocalTx<Mode>) => {
        const record: unknown = await tx.objectStore('meta').get(PURGED_DOCS_META_KEY);
        const docKeys = await tx.objectStore('docs').getAllKeys();
        const opRows = await tx.objectStore('ops').getAll();
        seen.push({
          record,
          storedNotebookData: notebookDataOf([...docKeys, ...opRows.map((r) => r.docId)]),
        });
        if (fail) {
          throw new Error(INJECTED_FAILURE);
        }
      },
    });
  return { wrap, seen };
}

describe('purge watermarks: a local purge records its docs in its own transaction (ruling 16)', () => {
  it("a notebook purge records its nb: doc and every page at the notebook marker's purgedAt", async () => {
    const rig = createRig();
    const spy = spyPurgeTx();
    const inst = await rig.boot(spy.wrap);
    await seedNotebook(inst, 'nb-1', ['p-1', 'p-2']);
    await seedNotebook(inst, 'nb-2', ['p-9']);
    const purgedAt = await markNotebookPurged(rig, inst, 'nb-1');
    expect(await readRecord(inst.store)).toBeUndefined();

    await purgeLocal(depsOf(inst), { kind: 'notebook', notebookId: 'nb-1' });

    const mark: PurgedDocWatermark = { at: purgedAt, notebookId: 'nb-1' };
    const expected = { 'nb:nb-1': mark, 'pg:p-1': mark, 'pg:p-2': mark };
    expect(await readRecord(inst.store)).toStrictEqual(expected);
    // Written by the purge transaction itself, next to its deletes.
    expect(spy.seen).toStrictEqual([
      { record: expected, storedNotebookData: ['nb:nb-2', 'pg:p-9'] },
    ]);
    expect(await storedNotebookData(inst.store)).toEqual(['nb:nb-2', 'pg:p-9']);
  });

  it("a page purge records its page doc at the page marker's purgedAt, with the pageId", async () => {
    const rig = createRig();
    const spy = spyPurgeTx();
    const inst = await rig.boot(spy.wrap);
    await seedNotebook(inst, 'nb-1', ['p-1', 'p-2']);
    const purgedAt = await markPagePurged(rig, inst, 'nb-1', 'p-1');
    expect(await readRecord(inst.store)).toBeUndefined();

    await purgeLocal(depsOf(inst), { kind: 'page', notebookId: 'nb-1', pageId: 'p-1' });

    const expected = { 'pg:p-1': { at: purgedAt, notebookId: 'nb-1', pageId: 'p-1' } };
    expect(await readRecord(inst.store)).toStrictEqual(expected);
    expect(spy.seen).toStrictEqual([
      { record: expected, storedNotebookData: ['nb:nb-1', 'pg:p-2'] },
    ]);
    expect(await storedNotebookData(inst.store)).toEqual(['nb:nb-1', 'pg:p-2']);
  });

  it.each(['notebook', 'page'] as const)(
    'a %s purge whose transaction fails leaves no watermark and deletes nothing',
    async (kind) => {
      const rig = createRig();
      const spy = spyPurgeTx(true);
      const inst = await rig.boot(spy.wrap);
      await seedNotebook(inst, 'nb-1', ['p-1', 'p-2']);
      const target: PurgeTarget =
        kind === 'notebook'
          ? { kind, notebookId: 'nb-1' }
          : { kind, notebookId: 'nb-1', pageId: 'p-1' };
      if (target.kind === 'notebook') {
        await markNotebookPurged(rig, inst, 'nb-1');
      } else {
        await markPagePurged(rig, inst, 'nb-1', 'p-1');
      }
      const before = await storedNotebookData(inst.store);
      expect(before).toEqual(['nb:nb-1', 'pg:p-1', 'pg:p-2']);

      await expect(purgeLocal(depsOf(inst), target)).rejects.toThrow(INJECTED_FAILURE);

      // The transaction had written the watermark when the failure aborted it.
      expect(spy.seen).toHaveLength(1);
      expect(spy.seen[0]?.record).toMatchObject({ 'pg:p-1': { notebookId: 'nb-1' } });
      expect(await readRecord(inst.store)).toBeUndefined();
      expect(await storedNotebookData(inst.store)).toEqual(before);
    },
  );

  it('a doc that already has a watermark keeps the newer at', async () => {
    const rig = createRig();
    const inst = await rig.boot();
    await seedNotebook(inst, 'nb-1', ['p-1', 'p-2']);
    await seedNotebook(inst, 'nb-2', ['p-9']);
    const nb2At = await markNotebookPurged(rig, inst, 'nb-2');
    await purgeLocal(depsOf(inst), { kind: 'notebook', notebookId: 'nb-2' });
    const p1At = await markPagePurged(rig, inst, 'nb-1', 'p-1');
    await purgeLocal(depsOf(inst), { kind: 'page', notebookId: 'nb-1', pageId: 'p-1' });

    const nb2Mark: PurgedDocWatermark = { at: nb2At, notebookId: 'nb-2' };
    expect(await readRecord(inst.store)).toStrictEqual({
      'nb:nb-2': nb2Mark,
      'pg:p-9': nb2Mark,
      'pg:p-1': { at: p1At, notebookId: 'nb-1', pageId: 'p-1' },
    });

    // A watermark newer than the coming notebook purge, as from a clock that ran ahead.
    const ahead: PurgedDocWatermark = {
      at: { ms: rig.clock.now() + 3_600_000, counter: 0 },
      notebookId: 'nb-1',
      pageId: 'p-2',
    };
    await putRecord(inst.store, {
      ...parsePurgedDocs(await readRecord(inst.store)),
      'pg:p-2': ahead,
    });
    const nbAt = await markNotebookPurged(rig, inst, 'nb-1');
    await purgeLocal(depsOf(inst), { kind: 'notebook', notebookId: 'nb-1' });

    const nbMark: PurgedDocWatermark = { at: nbAt, notebookId: 'nb-1' };
    expect(await readRecord(inst.store)).toStrictEqual({
      'nb:nb-2': nb2Mark,
      'pg:p-9': nb2Mark,
      'nb:nb-1': nbMark,
      // Older than the notebook purge: replaced (so no pageId any more).
      'pg:p-1': nbMark,
      // Newer than the notebook purge: kept.
      'pg:p-2': ahead,
    });
  });
});

describe('purge watermarks: reconcilePurges prunes the record (ruling 16)', () => {
  it('drops an entry once its at is more than 30 days old by the model clock, then deletes the key', async () => {
    const rig = createRig();
    const inst1 = await rig.boot();
    await seedNotebook(inst1, 'nb-1', ['p-1']);
    await seedNotebook(inst1, 'nb-2', ['p-2']);
    const at1 = await markNotebookPurged(rig, inst1, 'nb-1');
    await purgeLocal(depsOf(inst1), { kind: 'notebook', notebookId: 'nb-1' });
    inst1.shutdown();
    rig.advanceTo(at1.ms + 10 * DAY_MS);
    const inst2 = await rig.boot();
    const at2 = await markNotebookPurged(rig, inst2, 'nb-2');
    await purgeLocal(depsOf(inst2), { kind: 'notebook', notebookId: 'nb-2' });

    const mark1: PurgedDocWatermark = { at: at1, notebookId: 'nb-1' };
    const mark2: PurgedDocWatermark = { at: at2, notebookId: 'nb-2' };
    const both = { 'nb:nb-1': mark1, 'pg:p-1': mark1, 'nb:nb-2': mark2, 'pg:p-2': mark2 };
    expect(await readRecord(inst2.store)).toStrictEqual(both);

    // Exactly 30 days old: kept.
    const day30 = await sweepAt(rig, inst2, at1.ms + PURGED_DOCS_RETENTION_MS);
    expect(await readRecord(day30.inst.store)).toStrictEqual(both);

    const later = await sweepAt(rig, day30.inst, at1.ms + PURGED_DOCS_RETENTION_MS + 1);
    expect(await readRecord(later.inst.store)).toStrictEqual({
      'nb:nb-2': mark2,
      'pg:p-2': mark2,
    });

    const last = await sweepAt(rig, later.inst, at2.ms + PURGED_DOCS_RETENTION_MS + 1);
    expect(await readRecord(last.inst.store)).toBeUndefined();
    expect(last.sweep).toMatchObject({ purged: [], recovered: [] });
  });

  it('drops the entries of a purge whose marker went void (a restored notebook or page) and keeps a valid one', async () => {
    const rig = createRig();
    const inst = await rig.boot();
    await seedNotebook(inst, 'nb-1', ['p-1']);
    await seedNotebook(inst, 'nb-2', ['p-2', 'p-3']);
    await markNotebookPurged(rig, inst, 'nb-1');
    await purgeLocal(depsOf(inst), { kind: 'notebook', notebookId: 'nb-1' });
    await markPagePurged(rig, inst, 'nb-2', 'p-2');
    await purgeLocal(depsOf(inst), { kind: 'page', notebookId: 'nb-2', pageId: 'p-2' });
    const p3At = await markPagePurged(rig, inst, 'nb-2', 'p-3');
    await purgeLocal(depsOf(inst), { kind: 'page', notebookId: 'nb-2', pageId: 'p-3' });
    expect(Object.keys(parsePurgedDocs(await readRecord(inst.store))).sort()).toEqual([
      'nb:nb-1',
      'pg:p-1',
      'pg:p-2',
      'pg:p-3',
    ]);

    // A restore (here as if synced from another device) leaves both markers void.
    libraryOf(await inst.docStore.open('lib'), inst.model).restore('nb-1');
    notebookOf(await inst.docStore.open(notebookDocId('nb-2')), inst.model).pages.restore('p-2');
    await inst.docStore.flush();

    const { inst: next, sweep } = await sweepAt(rig, inst, rig.clock.now());
    expect(sweep.voidMarkers).toContainEqual({ kind: 'notebook', notebookId: 'nb-1' });
    expect(sweep.voidMarkers).toContainEqual({ kind: 'page', notebookId: 'nb-2', pageId: 'p-2' });
    expect(await readRecord(next.store)).toStrictEqual({
      'pg:p-3': { at: p3At, notebookId: 'nb-2', pageId: 'p-3' },
    });
  });

  it('keeps an entry whose marker cannot be read until it is more than 30 days old', async () => {
    const rig = createRig();
    const inst = await rig.boot();
    await seedNotebook(inst, 'nb-1', ['p-1']);
    const at = await markNotebookPurged(rig, inst, 'nb-1');
    await purgeLocal(depsOf(inst), { kind: 'notebook', notebookId: 'nb-1' });
    // `nb-ghost` has no library entry, and `p-ghost`'s marker would be in `nb:nb-1`, which is gone.
    const record: PurgedDocsMetaMap = {
      'nb:nb-1': { at, notebookId: 'nb-1' },
      'pg:p-1': { at, notebookId: 'nb-1' },
      'nb:nb-ghost': { at, notebookId: 'nb-ghost' },
      'pg:p-ghost': { at, notebookId: 'nb-1', pageId: 'p-ghost' },
    };
    await putRecord(inst.store, record);

    const first = await sweepAt(rig, inst, at.ms + PURGED_DOCS_RETENTION_MS);
    expect(await readRecord(first.inst.store)).toStrictEqual(record);

    const second = await sweepAt(rig, first.inst, at.ms + PURGED_DOCS_RETENTION_MS + 1);
    expect(await readRecord(second.inst.store)).toBeUndefined();
  });

  it('removes an entry only while it is unchanged, and a failed prune keeps the record', async () => {
    const rig = createRig();
    const inst = await rig.boot();
    await seedNotebook(inst, 'nb-1', ['p-1', 'p-2']);
    const p1At = await markPagePurged(rig, inst, 'nb-1', 'p-1');
    await purgeLocal(depsOf(inst), { kind: 'page', notebookId: 'nb-1', pageId: 'p-1' });
    const p2At = await markPagePurged(rig, inst, 'nb-1', 'p-2');
    await purgeLocal(depsOf(inst), { kind: 'page', notebookId: 'nb-1', pageId: 'p-2' });
    const p1Mark: PurgedDocWatermark = { at: p1At, notebookId: 'nb-1', pageId: 'p-1' };
    const p2Mark: PurgedDocWatermark = { at: p2At, notebookId: 'nb-1', pageId: 'p-2' };
    const stale = { 'pg:p-1': p1Mark, 'pg:p-2': p2Mark };
    expect(await readRecord(inst.store)).toStrictEqual(stale);
    const late = p2At.ms + PURGED_DOCS_RETENTION_MS + 1;

    // The prune's write fails: the sweep still resolves and the record stays for the next one.
    const failed = await sweepAt(rig, inst, late, (target) =>
      hookReadwriteTx(target, isMetaOnly, {
        after: () => Promise.reject(new Error(INJECTED_FAILURE)),
      }),
    );
    expect(await readRecord(failed.inst.store)).toStrictEqual(stale);

    // `pg:p-1` changes after the prune read the record (still more than 30 days old): only the
    // unchanged `pg:p-2` goes.
    const changed: PurgedDocWatermark = {
      ...p1Mark,
      at: { ms: p1At.ms, counter: p1At.counter + 1 },
    };
    let writes = 0;
    const raced = await sweepAt(rig, failed.inst, late, (target) =>
      hookReadwriteTx(target, isMetaOnly, {
        before: async (raw) => {
          writes += 1;
          if (writes === 1) {
            await putRecord(raw, { ...stale, 'pg:p-1': changed });
          }
        },
      }),
    );
    expect(writes).toBe(1);
    expect(await readRecord(raced.inst.store)).toStrictEqual({ 'pg:p-1': changed });

    // It was kept only because it changed: the next sweep prunes it.
    const next = await sweepAt(rig, raced.inst, late);
    expect(await readRecord(next.inst.store)).toBeUndefined();
  });
});
