import { describe, expect, it } from 'vitest';
import { notebookDocId, pageDocId, pageOf, SEED_ORIGIN } from '@/model';
import {
  COMPACTION_IDLE_MS,
  emptySyncRecord,
  type LocalStore,
  openLocalStore,
  type OpRecord,
  type StoredOpRecord,
  type SyncRecord,
} from '@/storage';
import {
  createSimulator,
  type SimDevice,
  type SimDeviceFactory,
  type Simulator,
} from '@/sync/testing/simulator';
import { createFakeClock, createIsolatedIdb, installUnhandledRejectionGuard } from '@/test/data';
import {
  addStroke,
  createNotebook,
  createSimDeviceFactory,
  createSimHarness,
  readStrokes,
  strokeBytes,
  yieldTurn,
} from '@/test/sync/devices';
import { type OpsValueRead, spyOnCountsReads, spyOnOpsValueReads } from '@/test/sync/opsReads';
import { PUSH_DEBOUNCE_MS, PUSH_IMMEDIATE_BYTES } from '../config';
import { type SettleOptions, settleForeignOpsInTx } from './context';
import { readLocalCounts } from './status';

installUnhandledRejectionGuard();

/**
 * B11-fix ruling 9, option A (the coordinator's binding answer): sync reads `ops` only through
 * bounded per-doc ranges and index keys, the status counts read no op payload, and `uploadedOpId`
 * moves past the remote and seed ops above it inside one readwrite transaction over `ops` and
 * `sync` that re-checks every condition itself. Outside catch-up and pending uploads, the ops above
 * `uploadedOpId` are exactly the local ops not yet uploaded (ADR-0004 §6.1).
 */

const TEST_TIMEOUT = 180_000;
const UPLOAD = '/upload/drive/v3/files';
/** A stroke whose op alone passes the §6.2 "256 KB pending" push trigger. */
const LARGE_STROKE_BYTES = PUSH_IMMEDIATE_BYTES + 40_000;

/** True for a create request whose metadata names `docId` (multipart or resumable start). */
async function createsFileOf(request: Request, docId: string): Promise<boolean> {
  if (request.method !== 'POST' || !request.url.includes(UPLOAD)) {
    return false;
  }
  return (await request.clone().text()).includes(`"doc":"${docId}"`);
}

/** Lets queued IndexedDB callbacks and compaction-lane tasks run without moving the clock. */
async function quiet(sim: Simulator): Promise<void> {
  await sim.drain(
    (async () => {
      for (let turn = 0; turn < 30; turn++) {
        await yieldTurn();
      }
    })(),
    'quiet',
  );
}

/** Device 1 joins once device 0 has set up the sync folder (one root, no setup race). */
async function joinSecond(sim: Simulator): Promise<void> {
  sim.device(1).online.setOnline(false);
  sim.start();
  await sim.sync(0);
  sim.device(1).online.setOnline(true);
  await sim.settle();
}

/** Lets every doc store fold its ops (idle compaction), then syncs: later reads start clean. */
async function settleCompactions(sim: Simulator, index: number): Promise<void> {
  await sim.advance(COMPACTION_IDLE_MS + 1_000);
  await sim.sync(index);
}

interface MarkView {
  readonly record: SyncRecord | undefined;
  readonly mark: number;
  /** Every stored op of the doc, in id order. */
  readonly ops: readonly { readonly id: number; readonly local: boolean }[];
}

/** One doc's upload mark and stored ops on `device` (a raw read; keep it out of spy windows). */
function readMark(sim: Simulator, device: SimDevice, docId: string): Promise<MarkView> {
  return sim.drain(
    device.services().store.tx(['ops', 'sync'], 'readonly', async (t) => {
      const ops = (await t
        .objectStore('ops')
        .index('byDoc')
        .getAll(
          IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]),
        )) as StoredOpRecord[];
      const record = await t.objectStore('sync').get(docId);
      return {
        record,
        mark: record?.uploadedOpId ?? 0,
        ops: ops.map((op) => ({ id: op.id, local: op.local })),
      };
    }),
    'readMark',
  );
}

/** Every doc with stored ops or a sync record on `device` and its mark (0 without a record). */
function readAllMarks(sim: Simulator, device: SimDevice): Promise<(readonly [string, number])[]> {
  return sim.drain(
    device.services().store.tx(['ops', 'sync'], 'readonly', async (t) => {
      const marks = new Map<string, number>();
      for (const op of await t.objectStore('ops').getAll()) {
        marks.set(op.docId, 0);
      }
      for (const rec of await t.objectStore('sync').getAll()) {
        marks.set(rec.docId, rec.uploadedOpId);
      }
      return [...marks].sort(([a], [b]) => a.localeCompare(b));
    }),
    'readAllMarks',
  );
}

function newestLocalId(view: MarkView): number {
  return Math.max(0, ...view.ops.filter((op) => op.local).map((op) => op.id));
}

function newestId(view: MarkView): number {
  return view.ops.at(-1)?.id ?? 0;
}

/** `pendingChanges` as the status refresh computes it, read now on `device`. */
async function pendingChanges(sim: Simulator, device: SimDevice): Promise<number> {
  return (await sim.drain(readLocalCounts(device.engine().ctx), 'counts')).pendingChanges;
}

function brief(reads: readonly OpsValueRead[]): Omit<OpsValueRead, 'db'>[] {
  return reads.map(({ source, method, docId }) => ({ source, method, docId }));
}

/**
 * Runs the hook `take()` hands out right after the start pass's scan commits. The scan is the only
 * read-only transaction over exactly `ops`, `sync` and `meta` (`settleMarksAtStart`).
 */
function afterStartScan(store: LocalStore, take: () => (() => Promise<void>) | null): void {
  const original = store.tx.bind(store);
  const patched: LocalStore['tx'] = (stores, mode, fn, opts) => {
    const scan =
      mode === 'readonly' &&
      stores.length === 3 &&
      stores[0] === 'ops' &&
      stores[1] === 'sync' &&
      stores[2] === 'meta';
    const run = scan ? take() : null;
    if (run === null) {
      return original(stores, mode, fn, opts);
    }
    return original(stores, mode, fn, opts).then(async (result) => {
      await run();
      return result;
    });
  };
  store.tx = patched;
}

describe('settleForeignOpsInTx (B11-fix ruling 9)', () => {
  function op(docId: string, local: boolean): OpRecord {
    return {
      docId,
      u: new Uint8Array(8).fill(local ? 1 : 2),
      local,
      userEdit: local,
      at: { ms: 1_000, counter: 0 },
    };
  }

  it('moves the mark past remote and seed ops only when no local change waits, checked in its own transaction', async () => {
    const idb = createIsolatedIdb('marks-unit');
    const store = await openLocalStore({
      indexedDB: idb.indexedDB,
      name: idb.name,
      clock: createFakeClock(),
      random: () => 0.5,
    });
    const spy = spyOnOpsValueReads();
    try {
      const doc = 'pg:settle';
      const settle = (options: SettleOptions = {}) =>
        store.tx(['ops', 'sync'], 'readwrite', (t) => settleForeignOpsInTx(t, doc, options));
      const record = () => store.tx(['sync'], 'readonly', (t) => t.objectStore('sync').get(doc));
      const put = (rec: SyncRecord) =>
        store.tx(['sync'], 'readwrite', async (t) => {
          await t.objectStore('sync').put(rec);
        });
      const add = (record: OpRecord) =>
        store.tx(['ops'], 'readwrite', (t) => t.objectStore('ops').add(record));
      const remove = (id: number) =>
        store.tx(['ops'], 'readwrite', async (t) => {
          await t.objectStore('ops').delete(id);
        });
      const reads = () => brief(spy.reads.filter((read) => read.db === idb.name));

      // No ops: nothing moves and no record is written.
      expect(await settle()).toBe('clean');
      expect(await record()).toBeUndefined();

      // Remote (or seed) ops of this doc around a local op of another doc.
      await add(op(doc, false));
      await add(op('pg:other', true));
      const r2 = await add(op(doc, false));
      // The start pass leaves a doc without a confirmed Drive file alone.
      expect(await settle({ confirmedOnly: true })).toBe('clean');
      expect(await record()).toBeUndefined();
      // Otherwise the mark moves past them, reading only this doc's ops above the mark.
      spy.clear();
      expect(await settle()).toBe('moved');
      expect((await record())?.uploadedOpId).toBe(r2);
      expect(reads()).toEqual([{ source: 'byDoc', method: 'getAll', docId: doc }]);
      expect(await settle()).toBe('clean');

      // A local op above the mark: dirty, and the mark stays, whatever follows the local op.
      const l1 = await add(op(doc, true));
      const r3 = await add(op(doc, false));
      expect(await settle()).toBe('dirty');
      expect(await settle({ confirmedOnly: true })).toBe('dirty');
      expect((await record())?.uploadedOpId).toBe(r2);

      // Compaction folds l1 before it is uploaded (catch-up): dirty, the mark stays.
      await remove(l1);
      const caughtUp: SyncRecord = {
        ...emptySyncRecord(doc),
        uploadedOpId: r2,
        compactedLocalThrough: l1,
        applied: ['file-1'],
      };
      await put(caughtUp);
      expect(await settle()).toBe('dirty');
      expect(await settle({ confirmedOnly: true })).toBe('dirty');
      expect((await record())?.uploadedOpId).toBe(r2);

      // The catch-up snapshot is confirmed through l1; only the remote r3 is above the mark now.
      const confirmed: SyncRecord = {
        ...caughtUp,
        uploadedOpId: l1,
        applied: ['file-1', 'file-2'],
      };
      // A pending log upload: dirty, without reading any op.
      await put({
        ...confirmed,
        pending: {
          fileId: 'file-3',
          name: 'log',
          bytes: new Uint8Array(1),
          opIdMax: l1,
          svAfter: new Uint8Array(0),
        },
      });
      spy.clear();
      expect(await settle()).toBe('dirty');
      expect(reads()).toEqual([]);
      // A pending snapshot holds the mark until its own confirm settles it.
      await put({ ...confirmed, pendingSnap: { svAfter: new Uint8Array(0) } });
      expect(await settle()).toBe('clean');
      expect((await record())?.uploadedOpId).toBe(l1);
      // The start pass needs a confirmed file (`applied`).
      await put({ ...confirmed, applied: [] });
      expect(await settle({ confirmedOnly: true })).toBe('clean');
      expect((await record())?.uploadedOpId).toBe(l1);
      await put(confirmed);
      expect(await settle({ confirmedOnly: true })).toBe('moved');
      expect((await record())?.uploadedOpId).toBe(r3);
    } finally {
      spy.restore();
      store.close();
    }
  });
});

describe('bounded ops reads and status counts (B11-fix ruling 9)', () => {
  it(
    'the 1 s status refresh reads no op payload and never runs during contact; the 256 KB check reads only the docs committed since its last run',
    async () => {
      const prefix = 'marks-refresh';
      const { sim } = await createSimHarness({ devices: 1, seed: 9201, prefix });
      const spy = spyOnOpsValueReads();
      try {
        const a = sim.device(0);
        const one = await createNotebook(a, 'One');
        const two = await createNotebook(a, 'Two');
        // A large stroke, so reading every op value would be the expensive part of a refresh.
        await addStroke(a, one.pageId, 'large', strokeBytes('large', 64 * 1024));
        await sim.converge();
        await settleCompactions(sim, 0);
        const reads = () => brief(spy.of(`${prefix}-0-`));

        // Offline: the refresh counts the commit from index keys alone; the check does not run.
        a.online.setOnline(false);
        await addStroke(a, one.pageId, 's1');
        await quiet(sim);
        spy.clear();
        await sim.advance(1_500);
        expect(a.status().pendingChanges).toBe(1);
        expect(reads()).toEqual([]);

        // A refresh that falls due during contact waits until the contact ends. The status counts
        // the new commit at once, from the commit event alone (E4: never too few while unpushed).
        await addStroke(a, two.pageId, 's2');
        await quiet(sim);
        const endContact = a.services().scheduler.beginContact();
        spy.clear();
        const countsReads = spyOnCountsReads(`${prefix}-0-`);
        try {
          await sim.advance(2_000);
          expect(countsReads.count()).toBe(0);
          expect(a.status().pendingChanges).toBe(2);
          endContact();
          await sim.advance(1_000);
          expect(countsReads.count()).toBeGreaterThan(0);
        } finally {
          countsReads.restore();
        }
        expect(a.status().pendingChanges).toBe(2);
        expect(reads()).toEqual([]);

        // Online on the leader: each check reads the ops of the docs committed since its last run
        // (both pushes still wait for their debounce).
        await sim.converge();
        await settleCompactions(sim, 0);
        await addStroke(a, two.pageId, 's3');
        await quiet(sim);
        spy.clear();
        await sim.advance(1_500);
        expect(reads()).toEqual([
          { source: 'byDoc', method: 'getAll', docId: pageDocId(two.pageId) },
        ]);
        await addStroke(a, one.pageId, 's4');
        await quiet(sim);
        spy.clear();
        await sim.advance(1_500);
        expect(a.status().pendingChanges).toBe(2);
        expect(reads()).toEqual([
          { source: 'byDoc', method: 'getAll', docId: pageDocId(one.pageId) },
        ]);
      } finally {
        spy.restore();
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'a push pass reads only the ops of the docs it pushes',
    async () => {
      const prefix = 'marks-push';
      const { sim } = await createSimHarness({ devices: 1, seed: 9202, prefix });
      const spy = spyOnOpsValueReads();
      try {
        const a = sim.device(0);
        const idle = await createNotebook(a, 'Quiet');
        const busy = await createNotebook(a, 'Busy');
        await addStroke(a, idle.pageId, 'large', strokeBytes('large', 64 * 1024));
        await sim.converge();
        await settleCompactions(sim, 0);
        await addStroke(a, busy.pageId, 'b1');
        await quiet(sim);
        spy.clear();
        await sim.sync(0);
        const reads = spy.of(`${prefix}-0-`);
        expect(
          brief(reads.filter((read) => read.source === 'store' || read.docId === null)),
        ).toEqual([]);
        expect(reads.some((read) => read.docId === pageDocId(busy.pageId))).toBe(true);
        expect(brief(reads.filter((read) => read.docId === pageDocId(idle.pageId)))).toEqual([]);
        expect(a.status().pendingChanges).toBe(0);
      } finally {
        spy.restore();
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'after a pull with no local ops the counts drop to 0 and the state is synced; the refresh reads no payload',
    async () => {
      const prefix = 'marks-pull';
      const { sim } = await createSimHarness({ devices: 2, seed: 9207, prefix, autoStart: false });
      const spy = spyOnOpsValueReads();
      try {
        await joinSecond(sim);
        await sim.converge();
        const a = sim.device(0);
        const b = sim.device(1);
        const { notebookId, pageId } = await createNotebook(a, 'Pulled');
        await addStroke(a, pageId, 'p1', strokeBytes('p1', 64 * 1024));
        await addStroke(a, pageId, 'p2');
        await sim.sync(0);

        spy.clear();
        await sim.sync(1);
        await sim.settle();
        const reads = spy.of(`${prefix}-1-`);
        expect(
          brief(reads.filter((read) => read.source === 'store' || read.docId === null)),
        ).toEqual([]);
        expect(b.status()).toMatchObject({ state: 'synced', pendingChanges: 0, pendingFiles: 0 });
        expect((await readStrokes(b, pageId)).get('p2')).toEqual(strokeBytes('p2'));
        // The pulled (remote) ops are stored, and none is above its doc's mark.
        const page = await readMark(sim, b, pageDocId(pageId));
        expect(page.ops.length).toBeGreaterThan(0);
        for (const docId of ['lib', notebookDocId(notebookId), pageDocId(pageId)]) {
          const view = await readMark(sim, b, docId);
          expect(
            view.ops.filter((op) => op.id > view.mark),
            docId,
          ).toEqual([]);
        }

        spy.clear();
        expect(await pendingChanges(sim, b)).toBe(0);
        expect(spy.of(`${prefix}-1-`)).toEqual([]);
      } finally {
        spy.restore();
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'at 256 KB pending the push starts at once; the check never runs during contact',
    async () => {
      const prefix = 'marks-bytes';
      const clock = createFakeClock();
      const requests: { readonly at: number; readonly upload: boolean }[] = [];
      let watched = '';
      const { sim } = await createSimHarness({
        devices: 1,
        seed: 9210,
        prefix,
        clock,
        beforeFetch: async (request) => {
          const at = clock.now();
          requests.push({ at, upload: watched !== '' && (await createsFileOf(request, watched)) });
        },
      });
      const spy = spyOnOpsValueReads();
      const a = sim.device(0);
      // When each push phase starts (activity `uploading`). The upload request is no measure: the
      // payload is compressed and hashed first, and under load the simulated clock moves meanwhile.
      const pushes: number[] = [];
      let uploading = false;
      const unsubscribe = a.engine().handle.engine.subscribe(() => {
        const now = a.status().activity.kind === 'uploading';
        if (now && !uploading) {
          pushes.push(clock.now());
        }
        uploading = now;
      });
      const firstPushFrom = (from: number): number =>
        pushes.find((at) => at >= from) ?? Number.POSITIVE_INFINITY;
      try {
        const { pageId } = await createNotebook(a, 'Large');
        await sim.converge();
        await settleCompactions(sim, 0);
        watched = pageDocId(pageId);

        // The first refresh after the commit finds 256 KB pending: the push starts long before
        // the push debounce would start it.
        const t0 = clock.now();
        const from0 = requests.length;
        await addStroke(a, pageId, 'big1', strokeBytes('big1', LARGE_STROKE_BYTES));
        await sim.advance(2_000);
        expect(firstPushFrom(t0)).toBeLessThan(t0 + PUSH_DEBOUNCE_MS);
        expect(requests.slice(from0).some((entry) => entry.upload)).toBe(true);

        // During contact the check waits (no op read, no request); right after it, the push.
        await sim.converge();
        await settleCompactions(sim, 0);
        await addStroke(a, pageId, 'big2', strokeBytes('big2', LARGE_STROKE_BYTES));
        await quiet(sim);
        const endContact = a.services().scheduler.beginContact();
        const from1 = requests.length;
        spy.clear();
        await sim.advance(1_500);
        expect(requests.slice(from1)).toEqual([]);
        expect(spy.of(`${prefix}-0-`)).toEqual([]);
        // A small commit at the end of the contact moves the push debounce out again.
        await addStroke(a, pageId, 'tick');
        const t1 = clock.now();
        endContact();
        await sim.advance(2_000);
        expect(firstPushFrom(t1)).toBeLessThan(t1 + PUSH_DEBOUNCE_MS);
        expect(requests.slice(from1).some((entry) => entry.upload)).toBe(true);
        await sim.converge();
        expect(a.status().pendingChanges).toBe(0);
      } finally {
        unsubscribe();
        spy.restore();
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});

describe('the upload mark never skips a local change (B11-fix ruling 9)', () => {
  it(
    'a local commit that lands while applyRemote runs counts as pending and uploads in the next cycle',
    async () => {
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9203,
        prefix: 'marks-apply',
        autoStart: false,
      });
      try {
        await joinSecond(sim);
        const a = sim.device(0);
        const b = sim.device(1);
        const { pageId } = await createNotebook(a, 'Apply');
        await sim.converge();
        const pageDoc = pageDocId(pageId);
        await addStroke(a, pageId, 'remote');
        await sim.sync(0);

        const docStore = b.services().docStore;
        const applyRemote = docStore.applyRemote.bind(docStore);
        let localId = 0;
        docStore.applyRemote = async (docId, update, mutate) => {
          await applyRemote(docId, update, mutate);
          if (docId === pageDoc && localId === 0) {
            // Between the apply and its settle: the settle must see this op and keep the mark.
            await addStroke(b, pageId, 'local');
            localId = newestLocalId(await readMark(sim, b, pageDoc));
            b.online.setOnline(false);
          }
        };
        await sim.sync(1);
        await sim.settle();
        expect(localId).toBeGreaterThan(0);
        expect((await readMark(sim, b, pageDoc)).mark).toBeLessThan(localId);
        expect(await pendingChanges(sim, b)).toBeGreaterThanOrEqual(1);

        await sim.converge();
        expect((await readStrokes(a, pageId)).get('local')).toEqual(strokeBytes('local'));
        expect((await readStrokes(b, pageId)).get('remote')).toEqual(strokeBytes('remote'));
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'a local commit that lands while an upload is confirmed counts as pending and uploads in the next cycle',
    async () => {
      let onUpload: (() => Promise<void>) | null = null;
      let watched = '';
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9204,
        prefix: 'marks-confirm',
        autoStart: false,
        beforeFetch: async (request, index) => {
          if (index === 1 && onUpload !== null && (await createsFileOf(request, watched))) {
            const run = onUpload;
            onUpload = null;
            await run();
          }
        },
      });
      try {
        await joinSecond(sim);
        const a = sim.device(0);
        const b = sim.device(1);
        const { pageId } = await createNotebook(a, 'Confirm');
        await sim.converge();
        const pageDoc = pageDocId(pageId);

        await addStroke(b, pageId, 'early');
        const earlyId = newestLocalId(await readMark(sim, b, pageDoc));
        let lateId = 0;
        watched = pageDoc;
        onUpload = async () => {
          // The upload of `early` goes through; its confirm must keep `late` above the mark.
          await addStroke(b, pageId, 'late');
          lateId = newestLocalId(await readMark(sim, b, pageDoc));
          b.online.setOnline(false);
        };
        await sim.sync(1);
        await sim.settle();
        expect(onUpload).toBeNull();
        expect(lateId).toBeGreaterThan(earlyId);
        const view = await readMark(sim, b, pageDoc);
        expect(view.mark).toBeGreaterThanOrEqual(earlyId);
        expect(view.mark).toBeLessThan(lateId);
        expect(await pendingChanges(sim, b)).toBeGreaterThanOrEqual(1);

        await sim.converge();
        const strokes = await readStrokes(a, pageId);
        expect(strokes.get('early')).toEqual(strokeBytes('early'));
        expect(strokes.get('late')).toEqual(strokeBytes('late'));
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'a local commit that lands while the start pass runs counts as pending and uploads in the next cycle',
    async () => {
      const clock = createFakeClock();
      const devices = createSimDeviceFactory(clock, { prefix: 'marks-start' });
      let onScan: (() => Promise<void>) | null = null;
      const factory: SimDeviceFactory = async (input) => {
        const services = await devices(input);
        if (input.index === 1) {
          afterStartScan(services.store, () => {
            const run = onScan;
            onScan = null;
            return run;
          });
        }
        return services;
      };
      const sim = await createSimulator({
        factory,
        clock,
        yieldTurn,
        devices: 2,
        seed: 9205,
        autoStart: false,
      });
      try {
        await joinSecond(sim);
        const a = sim.device(0);
        const b = sim.device(1);
        const { pageId } = await createNotebook(a, 'Start');
        await sim.converge();
        const pageDoc = pageDocId(pageId);
        await addStroke(a, pageId, 'remote');
        await sim.sync(0);
        // A stop between the apply and its settle leaves the remote op above B's mark.
        b.crashAt('pull:applied');
        await sim.sync(1);
        await sim.settle();
        b.disarm();
        expect(b.crashes).toEqual(['pull:applied']);

        let localId = 0;
        onScan = async () => {
          await addStroke(b, pageId, 'local');
          localId = newestLocalId(await readMark(sim, b, pageDoc));
          b.online.setOnline(false);
        };
        await b.restart();
        await sim.settle();
        expect(onScan).toBeNull();
        expect(localId).toBeGreaterThan(0);
        expect((await readMark(sim, b, pageDoc)).mark).toBeLessThan(localId);
        expect(await pendingChanges(sim, b)).toBeGreaterThanOrEqual(1);

        await sim.converge();
        expect((await readStrokes(a, pageId)).get('local')).toEqual(strokeBytes('local'));
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'the start pass moves the mark past remote ops a stop left above it, before the first Drive request',
    async () => {
      let onFirstRequest: (() => Promise<void>) | null = null;
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9206,
        prefix: 'marks-start2',
        autoStart: false,
        beforeFetch: async (_request, index) => {
          if (index === 1 && onFirstRequest !== null) {
            const run = onFirstRequest;
            onFirstRequest = null;
            await run();
          }
        },
      });
      try {
        await joinSecond(sim);
        const a = sim.device(0);
        const b = sim.device(1);
        const { pageId } = await createNotebook(a, 'Start');
        await sim.converge();
        const pageDoc = pageDocId(pageId);
        await addStroke(a, pageId, 'remote');
        await sim.sync(0);
        b.crashAt('pull:applied');
        await sim.sync(1);
        await sim.settle();
        b.disarm();
        expect(b.crashes).toEqual(['pull:applied']);

        // Restarted offline (no cycle yet): the applied remote op sits above the mark.
        b.online.setOnline(false);
        await b.restart();
        await sim.settle();
        const before = await readMark(sim, b, pageDoc);
        const above = before.ops.filter((op) => op.id > before.mark);
        expect(above.length).toBeGreaterThan(0);
        expect(above.every((op) => !op.local)).toBe(true);

        const seen: { readonly view: MarkView; readonly pending: number }[] = [];
        onFirstRequest = async () => {
          seen.push({
            view: await readMark(sim, b, pageDoc),
            pending: await pendingChanges(sim, b),
          });
        };
        b.online.setOnline(true);
        await sim.settle();
        expect(seen).toHaveLength(1);
        const first = seen.at(0);
        expect(first?.view.mark).toBe(newestId(before));
        expect(first?.pending).toBe(0);
        await sim.converge();
        expect(b.status()).toMatchObject({ state: 'synced', pendingChanges: 0 });
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'a doc in catch-up never moves its mark',
    async () => {
      let onUpload: (() => Promise<void>) | null = null;
      let watched = '';
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9208,
        prefix: 'marks-catchup',
        autoStart: false,
        beforeFetch: async (request, index) => {
          if (index === 1 && onUpload !== null && (await createsFileOf(request, watched))) {
            const run = onUpload;
            onUpload = null;
            await run();
          }
        },
      });
      try {
        await joinSecond(sim);
        const a = sim.device(0);
        const b = sim.device(1);
        const { pageId } = await createNotebook(a, 'Catch-up');
        await sim.converge();
        const pageDoc = pageDocId(pageId);

        // B edits offline and its doc store folds the edit before it is uploaded: catch-up.
        b.online.setOnline(false);
        await addStroke(b, pageId, 'c1');
        expect(await sim.drain(b.services().docStore.compactNow(pageDoc), 'compactNow')).toBe(true);
        const before = await readMark(sim, b, pageDoc);
        expect(before.record?.compactedLocalThrough ?? 0).toBeGreaterThan(before.mark);

        // A remote op lands above the mark while the doc is in catch-up (applied, then settled).
        await addStroke(a, pageId, 'r1');
        await sim.sync(0);
        const marks: number[] = [];
        watched = pageDoc;
        onUpload = async () => {
          marks.push((await readMark(sim, b, pageDoc)).mark);
        };
        b.online.setOnline(true);
        await sim.settle();
        // B's catch-up upload starts with the mark where it was.
        expect(marks).toEqual([before.mark]);

        await sim.converge();
        expect((await readStrokes(a, pageId)).get('c1')).toEqual(strokeBytes('c1'));
        expect((await readStrokes(b, pageId)).get('r1')).toEqual(strokeBytes('r1'));
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'a device that signs in with notebooks it never uploaded uploads every one; the start pass moves no mark of a doc without a confirmed file',
    async () => {
      let onFirstRequest: (() => Promise<void>) | null = null;
      const { sim } = await createSimHarness({
        devices: 2,
        seed: 9209,
        prefix: 'marks-signin',
        autoStart: false,
        beforeFetch: async (_request, index) => {
          if (index === 1 && onFirstRequest !== null) {
            const run = onFirstRequest;
            onFirstRequest = null;
            await run();
          }
        },
      });
      try {
        const a = sim.device(0);
        const b = sim.device(1);
        b.auth.setStatus('signedOut');
        sim.start();
        await sim.sync(0);
        await sim.settle();

        const pages: string[] = [];
        for (const title of ['First', 'Second', 'Third']) {
          const { pageId } = await createNotebook(b, title);
          await addStroke(b, pageId, `stroke-${title}`);
          pages.push(pageId);
        }
        // A doc that holds only seed ops (no local change) and has no Drive file.
        const seedDoc = pageDocId('seedpage01');
        await b.edit(seedDoc, (doc, services) => {
          pageOf(doc, services.model).setStroke('seed1', strokeBytes('seed1'), SEED_ORIGIN);
        });
        const seeded = await readMark(sim, b, seedDoc);
        expect(seeded.ops.filter((op) => op.id > seeded.mark).length).toBeGreaterThan(0);
        const marksBefore = await readAllMarks(sim, b);

        const seen: (readonly [string, number])[][] = [];
        onFirstRequest = async () => {
          seen.push(await readAllMarks(sim, b));
        };
        b.auth.setStatus('verified');
        await sim.settle();
        expect(seen).toEqual([marksBefore]);

        await sim.converge();
        for (const [index, pageId] of pages.entries()) {
          const title = ['First', 'Second', 'Third'][index] ?? '';
          expect((await readStrokes(a, pageId)).get(`stroke-${title}`)).toEqual(
            strokeBytes(`stroke-${title}`),
          );
        }
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});
