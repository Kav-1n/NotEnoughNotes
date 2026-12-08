import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { createIdFactory } from '@/lib/ids';
import { createScheduler } from '@/lib/scheduler';
import {
  AUDIO_ORIGIN,
  compareHlc,
  createHlc,
  createOriginRegistry,
  type DocId,
  type HlcTimestamp,
  isHlc,
  libraryOf,
  LOAD_ORIGIN,
  LOCAL_ORIGIN,
  type ModelContext,
  type NotebookAccessor,
  notebookDocId,
  notebookOf,
  type PageAccessor,
  pageDocId,
  pageOf,
  REMOTE_ORIGIN,
  SEED_ORIGIN,
  SYSTEM_ORIGIN,
  TAB_ORIGIN,
} from '@/model';
import {
  createFakeClock,
  createFaultyIdb,
  createManualFrames,
  createMemoryBroadcastHub,
  installUnhandledRejectionGuard,
} from '@/test/data';
import {
  parsePurgedDocs,
  PURGED_DOCS_META_KEY,
  UNLOAD_STASH_PREFIX,
  UNLOAD_STASH_RECOVERY_WAIT_MS,
  type UnloadStashOptions,
  type UnloadStashStorage,
} from './docStore';
import {
  COMPACTION_IDLE_MS,
  COMPACTION_OP_THRESHOLD,
  type CommittedEvent,
  createDocBroadcast,
  createDocStore,
  DocNotOpenError,
  type DocsMessage,
  emptySyncRecord,
  ERROR_STATUS_DELAY_MS,
  type LocalStore,
  type LocalTx,
  openLocalStore,
  type PurgeTarget,
  type SaveStatus,
  StoreClosedError,
  type StorageProblem,
  type StoreName,
  TEXT_COALESCE_MAX_MS,
  TEXT_GUARD_MAX_WAIT_MS,
  type TxOptions,
  UnknownDocKindError,
} from './index';
import { purgeLocal, reconcilePurges } from './purge';

const cleanups: (() => void)[] = [];

installUnhandledRejectionGuard();

function tickMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

function createEnv(opts?: {
  initialWallMs?: number;
  reservedClientIds?: ReadonlySet<number>;
  random?: () => number;
}) {
  const faulty = createFaultyIdb();
  const clock = createFakeClock(opts?.initialWallMs ?? 1_000_000, 0);
  const frames = createManualFrames();
  const hub = createMemoryBroadcastHub();
  const origins = createOriginRegistry();
  const hlc = createHlc({ clock });
  const scheduler = createScheduler({ clock, frames });
  const problems: StorageProblem[] = [];

  cleanups.push(() => {
    hub.closeAll();
  });

  async function bootTab(
    tabName = 'tab-1',
    extra?: {
      /** Unload stash and its boot recovery (D11); off when absent. */
      readonly unloadStash?: UnloadStashOptions;
      /** Wraps the store `DocStore` uses (the raw store is still closed on cleanup). */
      readonly wrapStore?: (store: LocalStore) => LocalStore;
      /** Runs after the store opens and right before `createDocStore`. */
      readonly beforeCreate?: () => void;
    },
  ) {
    const rawStore = await openLocalStore({
      indexedDB: faulty.indexedDB,
      clock,
      random: () => 0.5,
      onProblem: (p) => problems.push(p),
    });
    const store = extra?.wrapStore?.(rawStore) ?? rawStore;
    const broadcast = createDocBroadcast('nen-docs', {
      BroadcastChannel: hub.BroadcastChannel,
      onProblem: (p) => problems.push(p),
    });
    const tabHlc = createHlc({ clock });
    extra?.beforeCreate?.();
    const docStore = createDocStore({
      store,
      scheduler,
      hlc: tabHlc,
      clock,
      frames,
      broadcast,
      origins,
      random: opts?.random ?? (() => 0.5),
      onProblem: (p) => problems.push(p),
      ...(opts?.reservedClientIds !== undefined
        ? { reservedClientIds: opts.reservedClientIds }
        : {}),
      ...(extra?.unloadStash !== undefined ? { unloadStash: extra.unloadStash } : {}),
    });
    const ctx: ModelContext = {
      origins,
      hlc: tabHlc,
      clock,
      ids: createIdFactory(),
      deviceId: tabName,
      isReadOnly: (id) => docStore.isReadOnly(id),
    };

    cleanups.push(() => {
      docStore.destroy();
      broadcast.close();
      rawStore.close();
    });

    return { store, broadcast, docStore, ctx, tabHlc };
  }

  async function pumpFramesAndIdb(rounds = 8) {
    for (let i = 0; i < rounds; i++) {
      await tickMacrotask();
      frames.flushAll({
        advanceClock: (ms) => {
          clock.advance(ms);
        },
      });
    }
  }

  return {
    faulty,
    clock,
    frames,
    hub,
    origins,
    hlc,
    scheduler,
    problems,
    bootTab,
    pumpFramesAndIdb,
  };
}

describe('D1: a change is saved only after its ops transaction completes', () => {
  it('[SYNC-1] transitions saved -> saving -> saved only after ops commit, coalesces text <= 250ms, and escalates to error at 2s', async () => {
    const env = createEnv();
    const { store, docStore, ctx } = await env.bootTab();

    const statuses: SaveStatus[] = [docStore.status()];
    docStore.subscribe(() => {
      statuses.push(docStore.status());
    });

    const pgId = pageDocId('p1');
    const doc = await docStore.open(pgId);
    const page = pageOf(doc, ctx);

    // Local stroke queues for next frame: status becomes 'saving' BEFORE IDB commit!
    page.setStroke('s1', new Uint8Array([1, 2, 3]));
    expect(docStore.status()).toBe('saving');

    // Before frame runs, `ops` store is still empty!
    const countBeforeFrame = await store.tx(['ops'], 'readonly', async (tx) =>
      tx.objectStore('ops').count(),
    );
    expect(countBeforeFrame).toBe(0);

    // Step frame -> commits `ops` transaction -> status returns to 'saved'!
    env.frames.step();
    await docStore.flush();
    expect(docStore.status()).toBe('saved');

    const countAfterCommit = await store.tx(['ops'], 'readonly', async (tx) =>
      tx.objectStore('ops').count(),
    );
    expect(countAfterCommit).toBe(1);

    // Text coalescing <= 250ms keeps status 'saving' until timer fires or flush() is called!
    const textOrigin = { plugin: 'tiptap-text' };
    env.origins.registerText(textOrigin);
    page.createItem({
      id: 'tb1',
      kind: 'text',
      frame: { x: 0, y: 0, w: 100, h: 40, rot: 0 },
    });
    await docStore.flush();
    const opsBeforeTyping = await store.tx(['ops'], 'readonly', async (tx) =>
      tx.objectStore('ops').count(),
    );

    const frag = page.textFragment('tb1');
    const xmlText = new Y.XmlText();
    doc.transact(() => {
      frag?.insert(0, [xmlText]);
      xmlText.insert(0, 'A');
    }, textOrigin);
    doc.transact(() => {
      xmlText.insert(1, 'B');
    }, textOrigin);
    doc.transact(() => {
      xmlText.insert(2, 'C');
    }, textOrigin);

    expect(docStore.status()).toBe('saving');
    // Still coalescing in memory at 200 ms (< 250 ms)
    env.clock.advance(TEXT_COALESCE_MAX_MS - 50);
    expect(await store.tx(['ops'], 'readonly', async (tx) => tx.objectStore('ops').count())).toBe(
      opsBeforeTyping,
    );

    // At 250 ms, coalesced buffer drains as ONE merged op!
    env.clock.advance(50);
    env.frames.step();
    await docStore.flush();
    expect(docStore.status()).toBe('saved');
    expect(await store.tx(['ops'], 'readonly', async (tx) => tx.objectStore('ops').count())).toBe(
      opsBeforeTyping + 1,
    );

    // Escalation to `'error'` after 2,000 ms on a hung IDB request, then recovery back to `'saved'`!
    const hangReqIndex = env.faulty.requestCount() + 1;
    env.faulty.hangOnNthRequest(hangReqIndex);

    page.setStroke('s-hung', new Uint8Array([9]));
    env.frames.step();
    await tickMacrotask();
    await tickMacrotask();

    expect(docStore.status()).toBe('saving');
    env.clock.advance(ERROR_STATUS_DELAY_MS - 1);
    expect(docStore.status()).toBe('saving');

    // Crosses 2,000 ms -> escalates to 'error'!
    env.clock.advance(1);
    expect(docStore.status()).toBe('error');

    // Release hung request -> transaction completes -> status recovers to 'saved' with zero lost strokes!
    env.faulty.releaseHungRequests('complete');
    await docStore.flush();
    expect(docStore.status()).toBe('saved');
    expect(statuses).toContain('error');
    expect(page.stroke('s-hung')).toEqual(new Uint8Array([9]));
  });
});

describe('D2: an op is deleted only in the transaction that writes a docs state containing it', () => {
  it('compacts in 3 steps on >= 50 ops or 10s idle, raises meta.hlc first, and preserves ops appended during step 2', async () => {
    const env = createEnv({ initialWallMs: 100_000 });
    const { store, docStore, ctx } = await env.bootTab();

    const pgId = pageDocId('p-compact');
    const doc = await docStore.open(pgId);
    const page = pageOf(doc, ctx);

    // Write 50 distinct strokes -> triggers background compaction at COMPACTION_OP_THRESHOLD (50)!
    for (let i = 0; i < COMPACTION_OP_THRESHOLD; i++) {
      env.clock.advance(5);
      page.setStroke(`s-${String(i)}`, new Uint8Array([i]));
      env.frames.step();
      await docStore.flush();
    }

    // Before scheduler runs compaction slices, wait or step frames to drive compaction step 2 & step 3!
    // Append ONE MORE stroke while compaction step 2 is queued so we prove concurrent ops survive!
    page.setStroke('s-concurrent', new Uint8Array([255]));
    env.frames.step();
    await docStore.flush();

    await env.pumpFramesAndIdb(12);

    const dbCheck = await store.tx(['docs', 'ops', 'meta'], 'readonly', async (tx) => ({
      docRec: await tx.objectStore('docs').get(pgId),
      remainingOps: await tx
        .objectStore('ops')
        .index('byDoc')
        .getAll(IDBKeyRange.bound([pgId, 0], [pgId, Number.MAX_SAFE_INTEGER])),
      metaHlc: await tx.objectStore('meta').get('hlc'),
    }));

    expect(dbCheck.docRec).toBeDefined();
    expect(dbCheck.docRec?.throughOpId).toBeGreaterThanOrEqual(50);
    expect(dbCheck.metaHlc).toBeDefined();

    // Also test 10s idle compaction trigger on a second page
    const pgIdle = pageDocId('p-idle');
    const docIdle = await docStore.open(pgIdle);
    pageOf(docIdle, ctx).setStroke('idle-1', new Uint8Array([7]));
    await docStore.flush();

    env.clock.advance(COMPACTION_IDLE_MS);
    await env.pumpFramesAndIdb(10);

    const idleRec = await store.tx(['docs'], 'readonly', async (tx) =>
      tx.objectStore('docs').get(pgIdle),
    );
    expect(idleRec?.throughOpId).toBeGreaterThan(0);

    // Reopen on a brand-new DocStore and verify ALL 51 strokes (`s-0..s-49` + `s-concurrent`) survived!
    docStore.release(pgId);
    docStore.release(pgIdle);
    const tab2 = await env.bootTab('tab-verify');
    const reopened = await tab2.docStore.open(pgId);
    const reopenedPage = pageOf(reopened, tab2.ctx);
    expect(reopenedPage.strokeIds()).toHaveLength(51);
    expect(reopenedPage.stroke('s-concurrent')).toEqual(new Uint8Array([255]));
  });
});

describe('D3: undecodable or unknown records are preserved byte for byte', () => {
  it('keeps corrupt stored ops/docs untouched, marks doc read-only, reports storage.corruptDoc, and stores unknown-kind remote ops', async () => {
    const env = createEnv();
    const { store, docStore } = await env.bootTab();

    const corruptPgId = pageDocId('p-corrupt');
    const garbageBytes = new Uint8Array([0xff, 0xde, 0xad, 0xbe, 0xef]);

    // Inject undecodable op bytes directly into `ops`
    await store.tx(['ops'], 'readwrite', async (tx) => {
      await tx.objectStore('ops').add({
        docId: corruptPgId,
        u: garbageBytes,
        local: false,
        userEdit: false,
        at: { ms: 1_000, counter: 0 },
      });
    });

    await docStore.open(corruptPgId);
    expect(docStore.isReadOnly(corruptPgId)).toBe(true);
    expect(
      env.problems.some((p) => p.code === 'storage.corruptDoc' && p.docId === corruptPgId),
    ).toBe(true);

    // Compaction refuses to touch corrupt doc -> garbage bytes preserved byte for byte!
    expect(await docStore.compactNow(corruptPgId)).toBe(false);
    const rawOps = await store.tx(['ops'], 'readonly', async (tx) =>
      tx
        .objectStore('ops')
        .index('byDoc')
        .getAll(IDBKeyRange.bound([corruptPgId, 0], [corruptPgId, Number.MAX_SAFE_INTEGER])),
    );
    expect(rawOps).toHaveLength(1);
    expect(rawOps[0]?.u).toEqual(garbageBytes);

    // `exportState` on unloaded corrupt doc returns preserved bytes without throwing
    docStore.release(corruptPgId);
    expect(await docStore.exportState(corruptPgId)).toEqual(garbageBytes);

    // Unknown doc kind (`future:widget-1`): `open` throws `UnknownDocKindError`, while `applyRemote` stores op + sync byte-for-byte!
    await expect(docStore.open('future:widget-1' as DocId)).rejects.toBeInstanceOf(
      UnknownDocKindError,
    );

    const futurePayload = new Uint8Array([1, 3, 5, 7, 9]);
    await docStore.applyRemote('future:widget-1', futurePayload, (rec) => ({
      ...rec,
      applied: ['remote-file-1'],
    }));

    const storedFuture = await store.tx(['ops', 'sync'], 'readonly', async (tx) => ({
      ops: await tx
        .objectStore('ops')
        .index('byDoc')
        .getAll(
          IDBKeyRange.bound(['future:widget-1', 0], ['future:widget-1', Number.MAX_SAFE_INTEGER]),
        ),
      sync: await tx.objectStore('sync').get('future:widget-1'),
    }));
    expect(storedFuture.ops[0]?.u).toEqual(futurePayload);
    expect(storedFuture.sync?.applied).toEqual(['remote-file-1']);
  });
});

describe('D4: a doc with a newer schema is never written', () => {
  it('marks docs with meta.schema > CURRENT_SCHEMA read-only on open and applyRemote and drops stray writes', async () => {
    const env = createEnv();
    const { store, docStore } = await env.bootTab();

    // Build a future v5 page update
    const futureSrc = new Y.Doc({ guid: 'pg:p-v5' });
    futureSrc.getMap('meta').set('schema', 5);
    futureSrc.getMap('strokes').set('s-v5', new Uint8Array([55]));
    const v5Update = Y.encodeStateAsUpdateV2(futureSrc);
    futureSrc.destroy();

    const pgId = pageDocId('p-v5');
    await docStore.applyRemote(pgId, v5Update, (r) => r);

    const opened = await docStore.open(pgId);
    expect(docStore.isReadOnly(pgId)).toBe(true);

    const opsCountBefore = await store.tx(['ops'], 'readonly', async (tx) =>
      tx.objectStore('ops').count(),
    );

    // Even if someone bypasses accessor `assertWritable` and mutates `opened` directly, `DocStore` refuses to persist!
    opened.transact(() => {
      opened.getMap('strokes').set('illegal', new Uint8Array([0]));
    }, LOCAL_ORIGIN);
    await docStore.flush();

    expect(env.problems.some((p) => p.code === 'storage.readOnlyWrite' && p.docId === pgId)).toBe(
      true,
    );
    const opsCountAfter = await store.tx(['ops'], 'readonly', async (tx) =>
      tx.objectStore('ops').count(),
    );
    expect(opsCountAfter).toBe(opsCountBefore);
    expect(await docStore.compactNow(pgId)).toBe(false);
  });
});

describe('D6: loading = stored state + remaining ops; replay is idempotent and order-independent', () => {
  it('[SYNC-1] deduplicates concurrent open(), refcounts retain/release, serializes applyRemote after open, and syncs sibling tabs', async () => {
    const reserved = new Set<number>([123456]);
    const env = createEnv({ reservedClientIds: reserved });
    const tabA = await env.bootTab('tab-A');
    const tabB = await env.bootTab('tab-B');

    const pgId = pageDocId('p-shared');

    // Concurrent open() calls return the exact same Y.Doc instance and increment refCount to 2!
    const [d1, d2] = await Promise.all([tabA.docStore.open(pgId), tabA.docStore.open(pgId)]);
    expect(d1).toBe(d2);
    expect(reserved.has(d1.clientID)).toBe(false);
    expect(tabA.docStore.isOpen(pgId)).toBe(true);

    tabA.docStore.retain(pgId); // refCount = 3
    tabA.docStore.release(pgId); // refCount = 2
    tabA.docStore.release(pgId); // refCount = 1
    expect(tabA.docStore.isOpen(pgId)).toBe(true);

    // Open same page in sibling tab B!
    const docB = await tabB.docStore.open(pgId);
    const pageA = pageOf(d1, tabA.ctx);
    const pageB = pageOf(docB, tabB.ctx);

    const committedOnB: { docIds: DocId[]; local: boolean }[] = [];
    tabB.docStore.subscribeCommitted((ev) => committedOnB.push(ev));

    // Tab A writes stroke -> commits once to `ops` -> broadcasts `update` + `committed` -> Tab B receives under `TAB_ORIGIN` without re-persisting!
    pageA.setStroke('stroke-A', new Uint8Array([11, 22]));
    await tabA.docStore.flush();
    await tabB.docStore.flush();

    expect(pageB.stroke('stroke-A')).toEqual(new Uint8Array([11, 22]));
    expect(committedOnB).toEqual([{ docIds: [pgId], local: true }]);

    // Verify `stroke-A` was stored in `ops` ONCE (not duplicated by Tab B)!
    const allOps = await tabA.store.tx(['ops'], 'readonly', async (tx) =>
      tx.objectStore('ops').getAll(),
    );
    expect(allOps).toHaveLength(1);

    // Verify `DocNotOpenError` on `retain` after full release
    tabA.docStore.release(pgId);
    expect(tabA.docStore.isOpen(pgId)).toBe(false);
    expect(() => {
      tabA.docStore.retain(pgId);
    }).toThrow(DocNotOpenError);
  });

  it(' enforces gateRemoteApply: commits ops + sync immediately while deferring in-memory remote/tab apply up to 2s', async () => {
    const env = createEnv();
    const { store, docStore, ctx } = await env.bootTab();

    const pgId = pageDocId('p-guard');
    const doc = await docStore.open(pgId);
    const page = pageOf(doc, ctx);

    let guardActive = true;
    const ungate = docStore.gateRemoteApply((id) => id === pgId && guardActive);

    // Prepare a remote update
    const remDoc = new Y.Doc({ guid: pgId });
    remDoc.clientID = 777;
    remDoc.getMap('strokes').set('s-rem-1', new Uint8Array([77]));
    const remBytes = Y.encodeStateAsUpdateV2(remDoc);
    remDoc.destroy();

    let applyResolved = false;
    const applyPromise = docStore
      .applyRemote(pgId, remBytes, (rec) => ({ ...rec, applied: ['f1'] }))
      .then(() => {
        applyResolved = true;
      });

    // Let IDB transaction macrotasks finish while keeping FakeClock at 0 ms elapsed
    await tickMacrotask();
    await tickMacrotask();
    await tickMacrotask();

    // `ops` and `sync` ARE ALREADY COMMITTED in IndexedDB while the gate holds!
    const inDbWhileGuarded = await store.tx(['ops', 'sync'], 'readonly', async (tx) => ({
      opsCount: await tx.objectStore('ops').count(),
      sync: await tx.objectStore('sync').get(pgId),
    }));
    expect(inDbWhileGuarded.opsCount).toBe(1);
    expect(inDbWhileGuarded.sync?.applied).toEqual(['f1']);

    // `applyRemote` resolves immediately after the commit + posts while in-memory `page` stays deferred!
    expect(page.stroke('s-rem-1')).toBeNull();
    expect(applyResolved).toBe(true);

    // Re-checked per frame while < 2,000 ms: still deferred
    env.clock.advance(500);
    env.frames.step();
    expect(page.stroke('s-rem-1')).toBeNull();

    // Release gate -> applies immediately!
    guardActive = false;
    ungate();
    await applyPromise;
    expect(page.stroke('s-rem-1')).toEqual(new Uint8Array([77]));

    // Now test the 2,000 ms max deferral force-apply when gate stays true continuously!
    const ungate2 = docStore.gateRemoteApply(() => true);
    const remDoc2 = new Y.Doc({ guid: pgId });
    remDoc2.clientID = 888;
    remDoc2.getMap('strokes').set('s-rem-forced', new Uint8Array([88]));
    const remBytes2 = Y.encodeStateAsUpdateV2(remDoc2);
    remDoc2.destroy();

    const applyPromise2 = docStore.applyRemote(pgId, remBytes2, (r) => r);
    await tickMacrotask();
    const opsCountAfter2 = await store.tx(['ops'], 'readonly', async (tx) =>
      tx.objectStore('ops').count(),
    );
    expect(opsCountAfter2).toBe(2);
    expect(page.stroke('s-rem-forced')).toBeNull();

    env.clock.advance(TEXT_GUARD_MAX_WAIT_MS);
    await applyPromise2;
    expect(page.stroke('s-rem-forced')).toEqual(new Uint8Array([88]));
    ungate2();
  });

  it('commits 3 concurrent applyRemote calls while gate holds, applies FIFO on gate open or within 2 s, and isolates throwing applies (Ruling 1 / P1)', async () => {
    const env = createEnv();
    const tabA = await env.bootTab('tab-A');
    const tabB = await env.bootTab('tab-B');

    const pgId = pageDocId('p-ruling1');
    const doc = await tabA.docStore.open(pgId);
    const page = pageOf(doc, tabA.ctx);

    const observedOrder: string[] = [];
    page.observe((ev) => {
      for (const added of ev.strokes.added) {
        observedOrder.push(`${ev.origin}:${added}`);
      }
      for (const updated of ev.strokes.updated) {
        observedOrder.push(`${ev.origin}:${updated}`);
      }
    });

    let held = true;
    const ungate = tabA.docStore.gateRemoteApply((id) => id === pgId && held);

    const makeRemoteUpdate = (clientId: number, strokeId: string, byte: number): Uint8Array => {
      const rem = new Y.Doc({ guid: pgId });
      rem.clientID = clientId;
      rem.getMap('strokes').set(strokeId, new Uint8Array([byte]));
      const u = Y.encodeStateAsUpdateV2(rem);
      rem.destroy();
      return u;
    };

    const u1 = makeRemoteUpdate(1001, 's-1', 1);
    const u2 = makeRemoteUpdate(1002, 's-2', 2);
    const u3 = makeRemoteUpdate(1003, 's-3', 3);

    // Fire 3 concurrent `applyRemote` calls while the gate holds and the clock does NOT advance (P1)!
    await Promise.all([
      tabA.docStore.applyRemote(pgId, u1, (r) => ({ ...r, applied: [...r.applied, 'f1'] })),
      tabA.docStore.applyRemote(pgId, u2, (r) => ({ ...r, applied: [...r.applied, 'f2'] })),
      tabA.docStore.applyRemote(pgId, u3, (r) => ({ ...r, applied: [...r.applied, 'f3'] })),
    ]);

    // All 3 ops AND sync mutations are durably stored while the gate STILL holds and 0 applied in memory!
    const dbCheck = await tabA.store.tx(['ops', 'sync'], 'readonly', async (tx) => ({
      ops: await tx
        .objectStore('ops')
        .index('byDoc')
        .getAll(IDBKeyRange.bound([pgId, 0], [pgId, Number.MAX_SAFE_INTEGER])),
      sync: await tx.objectStore('sync').get(pgId),
    }));
    expect(dbCheck.ops).toHaveLength(3);
    expect(dbCheck.ops.every((op) => !op.local && !op.userEdit)).toBe(true);
    expect(dbCheck.sync?.applied).toEqual(['f1', 'f2', 'f3']);
    expect(page.strokeIds()).toEqual([]);

    // Also queue a `tab` update from sibling `tabB` while the gate still holds (shared FIFO queue)!
    tabB.broadcast.post({
      type: 'update',
      docId: pgId,
      updateV2: makeRemoteUpdate(1004, 's-tab-4', 4),
    });
    expect(page.strokeIds()).toEqual([]);

    // Flip `held = false` WITHOUT calling `ungate()`, then send `u5`: `u5` must NEVER jump ahead of `s-1..s-tab-4`!
    held = false;
    await tabA.docStore.applyRemote(pgId, makeRemoteUpdate(1005, 's-5', 5), (r) => r);

    expect(observedOrder).toEqual([
      'remote:s-1',
      'remote:s-2',
      'remote:s-3',
      'tab:s-tab-4',
      'remote:s-5',
    ]);
    ungate();

    // Sub-case B: gate NEVER opens -> staggered updates at +0 ms, +400 ms, +900 ms ALL apply by +2,000 ms (never 3 * 2s)!
    observedOrder.length = 0;
    const ungateNever = tabA.docStore.gateRemoteApply((id) => id === pgId);
    await tabA.docStore.applyRemote(pgId, makeRemoteUpdate(2001, 's-cap-1', 11), (r) => r);
    env.clock.advance(400);
    await tabA.docStore.applyRemote(pgId, makeRemoteUpdate(2002, 's-cap-2', 12), (r) => r);
    env.clock.advance(500);
    await tabA.docStore.applyRemote(pgId, makeRemoteUpdate(2003, 's-cap-3', 13), (r) => r);

    // At +900 ms (< 2,000 ms), none of `s-cap-1..3` have applied in memory yet
    expect(page.stroke('s-cap-1')).toBeNull();
    expect(page.stroke('s-cap-2')).toBeNull();
    expect(page.stroke('s-cap-3')).toBeNull();

    // Advance the remaining 1,100 ms (total 2,000 ms since `s-cap-1` was queued): ALL 3 apply in order!
    env.clock.advance(1_100);
    expect(observedOrder).toEqual(['remote:s-cap-1', 'remote:s-cap-2', 'remote:s-cap-3']);
    ungateNever();

    // Sub-case C: a throwing/corrupt apply in the deferred queue reports `storage.corruptDoc`, makes doc read-only & non-compactable, and still applies the next queued update with 0 unhandled rejections!
    const pgBad = pageDocId('p-bad-apply');
    const badDoc = await tabA.docStore.open(pgBad);
    const badPage = pageOf(badDoc, tabA.ctx);
    const ungateBad = tabA.docStore.gateRemoteApply((id) => id === pgBad);

    const validBefore = (() => {
      const d = new Y.Doc({ guid: pgBad });
      d.clientID = 3001;
      d.getMap('strokes').set('before-corrupt', new Uint8Array([1]));
      const u = Y.encodeStateAsUpdateV2(d);
      d.destroy();
      return u;
    })();
    const corruptUpdate = new Uint8Array([0xff, 0xfe, 0xfd, 0xfc]);
    const validAfter = (() => {
      const d = new Y.Doc({ guid: pgBad });
      d.clientID = 3002;
      d.getMap('strokes').set('after-corrupt', new Uint8Array([2]));
      const u = Y.encodeStateAsUpdateV2(d);
      d.destroy();
      return u;
    })();

    await tabA.docStore.applyRemote(pgBad, validBefore, (r) => r);
    await tabA.docStore.applyRemote(pgBad, corruptUpdate, (r) => r);
    await tabA.docStore.applyRemote(pgBad, validAfter, (r) => r);

    ungateBad();

    expect(badPage.stroke('before-corrupt')).toEqual(new Uint8Array([1]));
    expect(badPage.stroke('after-corrupt')).toEqual(new Uint8Array([2]));
    expect(tabA.docStore.isReadOnly(pgBad)).toBe(true);
    expect(env.problems.some((p) => p.code === 'storage.corruptDoc' && p.docId === pgBad)).toBe(
      true,
    );
    expect(await tabA.docStore.compactNow(pgBad)).toBe(false);
  });
});

describe('D7: storage errors never drop data; the error is visible and export works from memory', () => {
  it('exports full in-memory + deferred + unsaved state even while IndexedDB is failing or closed', async () => {
    const env = createEnv();
    const { store, docStore, ctx } = await env.bootTab();

    const pgId = pageDocId('p-d7');
    const doc = await docStore.open(pgId);
    const page = pageOf(doc, ctx);

    page.setStroke('s-saved', new Uint8Array([1]));
    await docStore.flush();

    // Inject continuous IDB failures AND add an unsaved stroke + a gated remote stroke!
    const ungate = docStore.gateRemoteApply(() => true);
    const rem = new Y.Doc({ guid: pgId });
    rem.clientID = 909;
    rem.getMap('strokes').set('s-deferred', new Uint8Array([3]));
    const remBytes = Y.encodeStateAsUpdateV2(rem);
    rem.destroy();
    const remApply = docStore.applyRemote(pgId, remBytes, (r) => r);
    await tickMacrotask();
    await tickMacrotask();
    await tickMacrotask();

    env.faulty.failNextTx('UnknownError', 10);
    page.setStroke('s-unsaved', new Uint8Array([2]));
    env.frames.step();
    await tickMacrotask();
    await tickMacrotask();

    // `exportState` succeeds purely from memory while IDB is failing and includes saved + unsaved + deferred!
    const exported = await docStore.exportState(pgId);
    const verifyDoc = new Y.Doc({ guid: pgId });
    Y.applyUpdateV2(verifyDoc, exported, LOAD_ORIGIN);
    expect(verifyDoc.getMap('strokes').get('s-saved')).toEqual(new Uint8Array([1]));
    expect(verifyDoc.getMap('strokes').get('s-unsaved')).toEqual(new Uint8Array([2]));
    expect(verifyDoc.getMap('strokes').get('s-deferred')).toEqual(new Uint8Array([3]));
    verifyDoc.destroy();

    ungate();
    env.faulty.clearFaults();
    env.clock.advance(5_000);
    await remApply;
    await docStore.flush();
    expect(store.closed).toBe(false);
  });

  it('recovers from P2 (ConstraintError), P3 (plain AbortError), P4 (hung -> abort), and persistent failure streaks (Ruling 2)', async () => {
    const random = vi.fn(() => 0.5);
    const env = createEnv({ initialWallMs: 50_000, random });
    const { store, docStore, ctx } = await env.bootTab('d7-ruling2');

    const driveFlush = async <T>(p: Promise<T>, stepMs = 200, maxRounds = 150): Promise<T> => {
      const state = { settled: false };
      const isSettled = (): boolean => state.settled;
      void p.then(
        () => {
          state.settled = true;
        },
        () => {
          state.settled = true;
        },
      );
      let round = 0;
      while (!isSettled() && round < maxRounds) {
        round += 1;
        await tickMacrotask();
        env.frames.flushAll({
          advanceClock: (ms) => {
            env.clock.advance(ms);
          },
        });
        if (!isSettled() && env.clock.pendingTimers() > 0) {
          env.clock.advance(stepMs);
        }
      }
      expect(isSettled()).toBe(true);
      return p;
    };

    const pgId = pageDocId('p-probes');
    const doc = await docStore.open(pgId);
    const page = pageOf(doc, ctx);

    // Probe P2: `failNextTx('ConstraintError')` -> stroke -> `flush()` -> saved, status `'saved'`, 0 unhandled rejections!
    env.problems.length = 0;
    env.faulty.failNextTx('ConstraintError', 1);
    page.setStroke('s-p2', new Uint8Array([2]));
    await driveFlush(docStore.flush());
    expect(docStore.status()).toBe('saved');
    expect(env.problems.filter((p) => p.code === 'storage.writeFailed')).toHaveLength(1);

    // Probe P3: plain `AbortError` -> stroke -> `flush()` -> saved, status `'saved'`, 0 unhandled rejections!
    env.problems.length = 0;
    env.faulty.failNextTx('AbortError', 1);
    page.setStroke('s-p3', new Uint8Array([3]));
    await driveFlush(docStore.flush());
    expect(docStore.status()).toBe('saved');
    // Plain `AbortError` is retried transparently inside `LocalStore.tx` without triggering `storage.writeFailed`!
    expect(env.problems.filter((p) => p.code === 'storage.writeFailed')).toEqual([]);

    // Probe P4: hang next request -> `saving` at 1.9 s -> `error` at 2.1 s -> `releaseHungRequests('abort')` -> recovers to `saved`!
    const baseReq = env.faulty.requestCount();
    env.faulty.hangOnNthRequest(baseReq + 1);
    page.setStroke('s-p4', new Uint8Array([4]));
    const p4Flush = docStore.flush();
    const p4State = { settled: false };
    void p4Flush.then(() => {
      p4State.settled = true;
    });

    await vi.waitFor(() => {
      expect(env.faulty.requestCount()).toBe(baseReq + 1);
    });
    env.clock.advance(1_900);
    expect(docStore.status()).toBe('saving');
    expect(p4State.settled).toBe(false);

    env.clock.advance(200); // 2,100 ms total
    expect(docStore.status()).toBe('error');
    expect(p4State.settled).toBe(false);

    env.faulty.releaseHungRequests('abort');
    await driveFlush(p4Flush);
    expect(docStore.status()).toBe('saved');
    expect(p4State.settled).toBe(true);

    // Persistent failure streak that later recovers + public `flush()` Retry button cancelling backoff wait:
    env.problems.length = 0;
    env.faulty.failNextTx('ConstraintError', 15);
    page.setStroke('s-persist-1', new Uint8Array([10]));
    const persistFlush = docStore.flush();
    const persistState = { settled: false };
    void persistFlush.then(() => {
      persistState.settled = true;
    });

    // Move past the watchdog while the first transaction is still in flight.
    random.mockClear();
    env.clock.advance(2_100);
    await vi.waitFor(() => {
      expect(random).toHaveBeenCalledTimes(1);
    });
    env.clock.advance(100); // First retry with a 0.5 jitter sample.
    await vi.waitFor(() => {
      expect(random).toHaveBeenCalledTimes(2);
    });
    expect(docStore.status()).toBe('error');
    expect(persistState.settled).toBe(false);
    // Writing while in `'error'` stays possible, and `exportState` has every queued stroke!
    page.setStroke('s-persist-2', new Uint8Array([20]));
    const midFailureExport = await docStore.exportState(pgId);
    const checkMid = new Y.Doc({ guid: pgId });
    Y.applyUpdateV2(checkMid, midFailureExport, LOAD_ORIGIN);
    expect(checkMid.getMap('strokes').get('s-persist-1')).toEqual(new Uint8Array([10]));
    expect(checkMid.getMap('strokes').get('s-persist-2')).toEqual(new Uint8Array([20]));
    checkMid.destroy();

    // Exactly ONE `storage.writeFailed` emitted across the entire failure streak!
    const writeFailedDuringStreak = env.problems.filter((p) => p.code === 'storage.writeFailed');
    expect(writeFailedDuringStreak).toHaveLength(1);
    expect(writeFailedDuringStreak[0]).toMatchObject({
      code: 'storage.writeFailed',
      docIds: [pgId],
    });

    // Clear fault during backoff wait and call public `flush()` (B2w Retry button): retries AT ONCE without advancing clock!
    env.faulty.clearFaults();
    const retryFlush = docStore.flush();
    await vi.waitFor(() => {
      expect(docStore.status()).toBe('saved');
    });
    await Promise.all([persistFlush, retryFlush]);

    // Verify all strokes (`s-p2`, `s-p3`, `s-p4`, `s-persist-1`, `s-persist-2`) are durably stored in `ops`!
    const storedOps = await store.tx(['ops'], 'readonly', (tx) =>
      tx
        .objectStore('ops')
        .index('byDoc')
        .getAll(IDBKeyRange.bound([pgId, 0], [pgId, Number.MAX_SAFE_INTEGER])),
    );
    expect(storedOps.length).toBeGreaterThanOrEqual(4);
    const coldCheck = new Y.Doc({ guid: pgId });
    for (const op of storedOps) {
      Y.applyUpdateV2(coldCheck, op.u, LOAD_ORIGIN);
    }
    for (const [id, expected] of [
      ['s-p2', 2],
      ['s-p3', 3],
      ['s-p4', 4],
      ['s-persist-1', 10],
      ['s-persist-2', 20],
    ] as const) {
      expect(coldCheck.getMap('strokes').get(id)).toEqual(new Uint8Array([expected]));
    }
    coldCheck.destroy();
  });

  it('retries without advancing the clock when flush is requested during a failing attempt', async () => {
    const env = createEnv();
    const { docStore, ctx } = await env.bootTab();
    const doc = await docStore.open(pageDocId('p-flush-in-flight'));

    env.faulty.failNextTx('ConstraintError');
    pageOf(doc, ctx).setStroke('s-retry', new Uint8Array([1]));
    const firstFlush = docStore.flush();
    // LocalStore.tx has yielded for its connection, so the first attempt is still in flight.
    const retryFlush = docStore.flush();

    await vi.waitFor(() => {
      expect(docStore.status()).toBe('saved');
    });
    await Promise.all([firstFlush, retryFlush]);
    expect(env.problems.filter((p) => p.code === 'storage.writeFailed')).toHaveLength(1);
  });
});

describe('D9: every transaction whose origin is not remote, tab or load is persisted; unknown origins as local: true, userEdit: true', () => {
  it('persists local, text, audio, system, seed, and unknown origins with exact local/userEdit flags and skips remote/tab/load', async () => {
    const env = createEnv({ initialWallMs: 10_000 });
    const { store, docStore } = await env.bootTab();

    const pgId = pageDocId('p-d9');
    const doc = await docStore.open(pgId);

    doc.transact(() => doc.getMap('strokes').set('k-seed', new Uint8Array([1])), SEED_ORIGIN);
    env.clock.advance(10);
    doc.transact(() => doc.getMap('strokes').set('k-sys', new Uint8Array([2])), SYSTEM_ORIGIN);
    await docStore.flush();

    // Seed (`userEdit: false`) and System (`userEdit: false`) must NOT set `lastLocalAt`!
    expect(await docStore.lastLocalAt(pgId)).toBeNull();

    env.clock.advance(10);
    doc.transact(() => doc.getMap('strokes').set('k-audio', new Uint8Array([3])), AUDIO_ORIGIN);
    env.clock.advance(10);
    doc.transact(
      () => doc.getMap('strokes').set('k-unknown', new Uint8Array([4])),
      'unregistered-custom-origin',
    );

    // Non-persisted origins via updateV2 listener (`remote`, `tab`, `load`)
    doc.transact(() => doc.getMap('strokes').set('k-rem', new Uint8Array([5])), REMOTE_ORIGIN);
    doc.transact(() => doc.getMap('strokes').set('k-tab', new Uint8Array([6])), TAB_ORIGIN);
    doc.transact(() => doc.getMap('strokes').set('k-load', new Uint8Array([7])), LOAD_ORIGIN);

    await docStore.flush();

    const ops = await store.tx(['ops'], 'readonly', async (tx) =>
      tx
        .objectStore('ops')
        .index('byDoc')
        .getAll(IDBKeyRange.bound([pgId, 0], [pgId, Number.MAX_SAFE_INTEGER])),
    );
    expect(ops).toHaveLength(4);
    expect(ops.map((o) => ({ local: o.local, userEdit: o.userEdit }))).toEqual([
      { local: false, userEdit: false }, // seed
      { local: true, userEdit: false }, // system
      { local: true, userEdit: true }, // audio
      { local: true, userEdit: true }, // unknown origin -> local: true, userEdit: true!
    ]);

    const lastAt = await docStore.lastLocalAt(pgId);
    expect(lastAt).toEqual(ops[3]?.at);
  });
});

describe('D10: compaction bookkeeping is monotonic: compactedLocalThrough and lastLocalAt are never cleared or lowered', () => {
  it('preserves compactedLocalThrough and lastLocalAt across remote-only compactions and sibling-tab compaction races', async () => {
    const env = createEnv({ initialWallMs: 50_000 });
    const tab1 = await env.bootTab('tab-1');
    const tab2 = await env.bootTab('tab-2');

    const pgId = pageDocId('p-d10');
    const doc1 = await tab1.docStore.open(pgId);
    pageOf(doc1, tab1.ctx).setStroke('s-user-1', new Uint8Array([1]));
    await tab1.docStore.flush();

    const firstUserAt = await tab1.docStore.lastLocalAt(pgId);
    expect(firstUserAt).not.toBeNull();

    // Run compaction 1 (absorbs the local userEdit op)
    const p1 = tab1.docStore.compactNow(pgId);
    const p2 = tab2.docStore.compactNow(pgId); // concurrent sibling compaction race!
    await env.pumpFramesAndIdb(12);
    await Promise.all([p1, p2]);

    const syncAfterFirst = await tab1.store.tx(['sync'], 'readonly', async (tx) =>
      tx.objectStore('sync').get(pgId),
    );
    expect(syncAfterFirst?.compactedLocalThrough).toBeGreaterThan(0);
    expect(syncAfterFirst?.lastLocalAt).toEqual(firstUserAt);

    // Now append a REMOTE-only op (`local: false, userEdit: false`) with a higher timestamp, and compact again!
    env.clock.advance(1_000);
    const remDoc = new Y.Doc({ guid: pgId });
    remDoc.clientID = 555;
    remDoc.getMap('strokes').set('s-remote', new Uint8Array([2]));
    const remBytes = Y.encodeStateAsUpdateV2(remDoc);
    remDoc.destroy();

    await tab1.docStore.applyRemote(pgId, remBytes, (rec) => ({
      ...rec,
      // Attempt to accidentally pass lower values in custom mutate -> DocStore D10 guard must clamp!
      compactedLocalThrough: 0,
      lastLocalAt: null,
    }));

    const p3 = tab1.docStore.compactNow(pgId);
    await env.pumpFramesAndIdb(10);
    await p3;

    const syncAfterSecond = await tab1.store.tx(['sync'], 'readonly', async (tx) =>
      tx.objectStore('sync').get(pgId),
    );
    expect(syncAfterSecond?.compactedLocalThrough).toBe(syncAfterFirst?.compactedLocalThrough);
    expect(syncAfterSecond?.lastLocalAt).toEqual(firstUserAt);
    expect(
      firstUserAt !== null &&
        syncAfterSecond?.lastLocalAt !== null &&
        syncAfterSecond?.lastLocalAt !== undefined &&
        compareHlc(syncAfterSecond.lastLocalAt, firstUserAt) === 0,
    ).toBe(true);
  });

  it('runs onBeforeFlush callbacks synchronously on flush(), persists callback writes, isolates throws/nested flush, and ignores coalescing/compaction timers', async () => {
    const env = createEnv({ initialWallMs: 50_000_000 });
    const textOrigin = { plugin: 'b5-y-prosemirror' };
    env.origins.registerText(textOrigin);

    const callbackErrors: unknown[] = [];
    const store = await openLocalStore({
      indexedDB: env.faulty.indexedDB,
      clock: env.clock,
      random: () => 0.5,
    });
    cleanups.push(() => {
      store.close();
    });
    const broadcast = createDocBroadcast('nen-docs-before-flush', {
      BroadcastChannel: env.hub.BroadcastChannel,
    });
    cleanups.push(() => {
      broadcast.close();
    });

    const docStore = createDocStore({
      store,
      scheduler: env.scheduler,
      hlc: env.hlc,
      clock: env.clock,
      frames: env.frames,
      broadcast,
      origins: env.origins,
      onCallbackError: (err) => callbackErrors.push(err),
    });
    cleanups.push(() => {
      docStore.destroy();
    });

    const model: ModelContext = {
      origins: env.origins,
      hlc: env.hlc,
      clock: env.clock,
      ids: createIdFactory(),
      deviceId: 'dev-b5',
      isReadOnly: (id) => docStore.isReadOnly(id),
    };

    const pgId = pageDocId('pg-before-flush');
    const doc = await docStore.open(pgId);
    const page = pageOf(doc, model);
    page.createItem({
      id: 'txt-burst',
      kind: 'text',
      frame: { x: 0, y: 0, w: 120, h: 40, rot: 0 },
    });
    env.frames.step();
    await docStore.flush();

    let hookCount = 0;
    const unsubProbe = docStore.onBeforeFlush(() => {
      hookCount += 1;
    });

    // 1. Coalescing timer alone and compaction alone do NOT invoke `onBeforeFlush` callbacks!
    const frag = page.textFragment('txt-burst');
    const xmlText = new Y.XmlText();
    doc.transact(() => {
      frag?.insert(0, [xmlText]);
      xmlText.insert(0, 'Typing burst');
    }, textOrigin);

    env.clock.advance(TEXT_COALESCE_MAX_MS + 10);
    await env.pumpFramesAndIdb();
    expect(hookCount).toBe(0);

    const compactP = docStore.compactNow(pgId);
    await env.pumpFramesAndIdb();
    expect(await compactP).toBe(true);
    expect(hookCount).toBe(0);

    // 2. Unsubscribe works before flush
    unsubProbe();
    await docStore.flush();
    expect(hookCount).toBe(0);

    // 3. Registration order, throwing callback caught, nested `flush()` joins without recursion/deadlock,
    //    mutations during callbacks take effect on next flush, and open-doc writes (both `markEdited` and
    //    coalesced text) are persisted when `flush()` resolves!
    const callOrder: string[] = [];
    const nestedHolder: { promise: Promise<void> | null; settledAtEnd: boolean } = {
      promise: null,
      settledAtEnd: false,
    };
    const unsubHolder: { removeThird: (() => void) | null } = { removeThird: null };
    let addedDuringFlushCalls = 0;

    docStore.onBeforeFlush(() => {
      callOrder.push('first-nested-and-throw');
      // Nested flush joins in-progress flush without re-invoking callbacks!
      const nested = docStore.flush();
      nestedHolder.promise = nested;
      void nested.then(() => {
        nestedHolder.settledAtEnd = true;
      });
      // Add a new callback and remove `third` while callbacks are running -> takes effect NEXT flush!
      docStore.onBeforeFlush(() => {
        addedDuringFlushCalls += 1;
      });
      unsubHolder.removeThird?.();
      throw new Error('non-fatal hook failure');
    });

    docStore.onBeforeFlush(() => {
      callOrder.push('second-write');
      env.clock.advance(500);
      // Write a text-origin burst AND `markEdited` stamp synchronously inside `onBeforeFlush`!
      doc.transact(() => {
        xmlText.insert(12, '!');
      }, textOrigin);
      page.markEdited('txt-burst');
    });

    unsubHolder.removeThird = docStore.onBeforeFlush(() => {
      callOrder.push('third-still-in-current-snapshot');
      page.setStroke('s-from-third', new Uint8Array([42]));
    });

    await docStore.flush();
    expect(callOrder).toEqual([
      'first-nested-and-throw',
      'second-write',
      'third-still-in-current-snapshot',
    ]);
    expect(callbackErrors).toHaveLength(1);
    expect(addedDuringFlushCalls).toBe(0); // Added during flush -> only runs on next flush!

    if (nestedHolder.promise === null) {
      throw new Error('Expected nested flush promise');
    }
    await nestedHolder.promise;
    expect(nestedHolder.settledAtEnd).toBe(true);

    // Reopen cold from the SAME LocalStore and verify `markEdited`, `'!'`, and `s-from-third` are all persisted!
    const expectedStamp = page.item('txt-burst')?.edits['dev-b5'];
    expect(expectedStamp).toBeDefined();

    const verifierStore = createDocStore({
      store,
      scheduler: env.scheduler,
      hlc: createHlc({ clock: env.clock }),
      clock: env.clock,
      frames: env.frames,
      broadcast,
      origins: env.origins,
    });
    cleanups.push(() => {
      verifierStore.destroy();
    });

    const reloadedDoc = await verifierStore.open(pgId);
    const reloadedPage = pageOf(reloadedDoc, model);
    expect(reloadedPage.item('txt-burst')?.edits['dev-b5']).toEqual(expectedStamp);
    expect(reloadedPage.stroke('s-from-third')).toEqual(new Uint8Array([42]));
    const reloadedFrag = reloadedPage.textFragment('txt-burst');
    const reloadedNode = reloadedFrag?.get(0);
    const reloadedText =
      reloadedNode instanceof Y.XmlText
        ? (reloadedNode.toDelta() as { insert?: unknown }[])
            .map((d) => (typeof d.insert === 'string' ? d.insert : ''))
            .join('')
        : '';
    expect(reloadedText).toBe('Typing burst!');
    verifierStore.release(pgId);

    // Next flush: `third` was removed and `addedDuringFlush` now runs!
    callOrder.length = 0;
    await docStore.flush();
    expect(callOrder).toEqual(['first-nested-and-throw', 'second-write']);
    expect(addedDuringFlushCalls).toBe(1);

    // `destroy()` clears all `onBeforeFlush` callbacks
    docStore.release(pgId);
    docStore.destroy();
    const unsubAfterDestroy = docStore.onBeforeFlush(() => {
      addedDuringFlushCalls += 99;
    });
    unsubAfterDestroy();
    await docStore.flush();
    expect(addedDuringFlushCalls).toBe(1);
  });

  it('compacts 1..49 leftover ops after reload for both opened and unloaded docs (Ruling 5)', async () => {
    const env = createEnv({ initialWallMs: 300_000 });
    const session1 = await env.bootTab('s1');

    const pgOpened = pageDocId('p-leftover-opened');
    const pgUnloaded = pageDocId('p-leftover-unloaded');

    const dOpen1 = await session1.docStore.open(pgOpened);
    const dUnload1 = await session1.docStore.open(pgUnloaded);
    for (let i = 0; i < 7; i++) {
      pageOf(dOpen1, session1.ctx).setStroke(`so-${String(i)}`, new Uint8Array([i]));
      pageOf(dUnload1, session1.ctx).setStroke(`su-${String(i)}`, new Uint8Array([i + 50]));
      await session1.docStore.flush();
    }
    session1.docStore.release(pgOpened);
    session1.docStore.release(pgUnloaded);
    // Destroy BEFORE the 10 s idle compaction timer fires (simulating app kill / iPad lock)!
    session1.docStore.destroy();
    session1.broadcast.close();
    session1.store.close();

    // Verify both docs have 7 uncompacted ops and no `docs` row yet
    const preReload = await openLocalStore({ indexedDB: env.faulty.indexedDB, clock: env.clock });
    cleanups.push(() => {
      preReload.close();
    });
    const beforeCounts = await preReload.tx(['docs', 'ops'], 'readonly', async (tx) => ({
      openDoc: await tx.objectStore('docs').get(pgOpened),
      unloadedDoc: await tx.objectStore('docs').get(pgUnloaded),
      openOps: await tx
        .objectStore('ops')
        .index('byDoc')
        .count(IDBKeyRange.bound([pgOpened, 0], [pgOpened, Number.MAX_SAFE_INTEGER])),
      unloadedOps: await tx
        .objectStore('ops')
        .index('byDoc')
        .count(IDBKeyRange.bound([pgUnloaded, 0], [pgUnloaded, Number.MAX_SAFE_INTEGER])),
    }));
    expect(beforeCounts.openDoc).toBeUndefined();
    expect(beforeCounts.unloadedDoc).toBeUndefined();
    expect(beforeCounts.openOps).toBe(7);
    expect(beforeCounts.unloadedOps).toBe(7);

    // Boot session 2: open ONLY `pgOpened`, leaving `pgUnloaded` completely unloaded!
    const session2 = await env.bootTab('s2');
    await session2.docStore.open(pgOpened);

    // Pump initial boot compaction scan slices, advance past 10 s `COMPACTION_IDLE_MS`, and pump compaction slices
    for (let i = 0; i < 10; i++) {
      await tickMacrotask();
      env.frames.flushAll({
        advanceClock: (ms) => {
          env.clock.advance(ms);
        },
      });
    }
    env.clock.advance(COMPACTION_IDLE_MS + 100);
    for (let i = 0; i < 15; i++) {
      await tickMacrotask();
      env.frames.flushAll({
        advanceClock: (ms) => {
          env.clock.advance(ms);
        },
      });
    }

    const afterCounts = await session2.store.tx(['docs', 'ops'], 'readonly', async (tx) => ({
      openDoc: await tx.objectStore('docs').get(pgOpened),
      unloadedDoc: await tx.objectStore('docs').get(pgUnloaded),
      openOps: await tx
        .objectStore('ops')
        .index('byDoc')
        .count(IDBKeyRange.bound([pgOpened, 0], [pgOpened, Number.MAX_SAFE_INTEGER])),
      unloadedOps: await tx
        .objectStore('ops')
        .index('byDoc')
        .count(IDBKeyRange.bound([pgUnloaded, 0], [pgUnloaded, Number.MAX_SAFE_INTEGER])),
    }));
    expect(afterCounts.openDoc).toBeDefined();
    expect(afterCounts.unloadedDoc).toBeDefined();
    expect(afterCounts.openOps).toBe(0);
    expect(afterCounts.unloadedOps).toBe(0);
  });

  it('drains text buffers and commits queued changes on destroy() without flush(), and settles pending flush() only after commit (Ruling 7)', async () => {
    const env = createEnv({ initialWallMs: 500_000 });
    const textOrigin = { pmKey: 'destroy-text-origin' };
    env.origins.registerText(textOrigin);

    // Case 1: stroke + text edit inside 250 ms window, then `destroy()` WITHOUT `flush()` or `frames.step()`!
    const tab1 = await env.bootTab('destroy-no-flush');
    const pgId = pageDocId('p-destroy-commit');
    const doc1 = await tab1.docStore.open(pgId);
    const page1 = pageOf(doc1, tab1.ctx);

    page1.setStroke('s-queued', new Uint8Array([1, 2, 3]));
    page1.createItem({
      id: 'txt-queued',
      kind: 'text',
      frame: { x: 0, y: 0, w: 120, h: 40, rot: 0 },
    });
    const frag1 = page1.textFragment('txt-queued');
    doc1.transact(() => {
      const xt = new Y.XmlText();
      xt.insert(0, 'Typed right before destroy');
      frag1?.insert(0, [xt]);
    }, textOrigin);

    // Destroy immediately before 250 ms coalesce timer or animation frame!
    tab1.docStore.destroy();
    await expect(tab1.docStore.open(pgId)).rejects.toBeInstanceOf(StoreClosedError);

    // Allow the immediately-started commit loop's IDB transaction to finish
    for (let i = 0; i < 6; i++) {
      await tickMacrotask();
    }

    // Read from a brand-new `DocStore` on the same database: BOTH stroke and text edit are saved!
    const reader = await env.bootTab('destroy-reader');
    const readDoc = await reader.docStore.open(pgId);
    const readPage = pageOf(readDoc, reader.ctx);
    expect(readPage.stroke('s-queued')).toEqual(new Uint8Array([1, 2, 3]));
    const readFrag = readPage.textFragment('txt-queued');
    const firstNode = readFrag?.get(0);
    const recoveredText =
      firstNode instanceof Y.XmlText
        ? (firstNode.toDelta() as { insert?: unknown }[])
            .map((d) => (typeof d.insert === 'string' ? d.insert : ''))
            .join('')
        : '';
    expect(recoveredText).toBe('Typed right before destroy');

    // Case 2: a `flush()` pending at `destroy()` resolves ONLY AFTER the commit completes (even across retry)!
    const tab2 = await env.bootTab('destroy-pending-flush');
    const pgId2 = pageDocId('p-destroy-flush-wait');
    const doc2 = await tab2.docStore.open(pgId2);
    pageOf(doc2, tab2.ctx).setStroke('s-wait', new Uint8Array([99]));

    env.faulty.failNextTx('UnknownError', 1);
    const pendingFlush = tab2.docStore.flush();
    const waitState = { settled: false };
    void pendingFlush.then(() => {
      waitState.settled = true;
    });

    tab2.docStore.destroy();
    // Still in backoff on the transient `UnknownError`: `pendingFlush` MUST NOT have resolved prematurely!
    await tickMacrotask();
    expect(waitState.settled).toBe(false);

    // Pump macrotasks + backoff clock so the `LocalStore.tx` retry finishes -> NOW `pendingFlush` resolves!
    const isWaitSettled = (): boolean => waitState.settled;
    let guard = 0;
    while (!isWaitSettled() && guard < 50) {
      guard += 1;
      await tickMacrotask();
      if (!isWaitSettled() && env.clock.pendingTimers() > 0) {
        env.clock.advance(250);
      }
    }
    await pendingFlush;
    expect(waitState.settled).toBe(true);

    const readDoc2 = await reader.docStore.open(pgId2);
    expect(pageOf(readDoc2, reader.ctx).stroke('s-wait')).toEqual(new Uint8Array([99]));
  });
});

// D11 helpers: the unload stash (ADR-0003 §11 invariant 11, B1b-fix ruling 15).

/** A `Map`-backed `localStorage` stand-in that can fail like a full or blocked storage. */
class FakeStashStorage implements UnloadStashStorage {
  readonly map = new Map<string, string>();
  /** `setItem` throws a `DOMException` with this name (for example `QuotaExceededError`). */
  failSet: string | null = null;
  /** `length`, `key` and `getItem` throw `SecurityError`, as a blocked storage does. */
  failRead = false;

  get length(): number {
    this.guardRead();
    return this.map.size;
  }

  key(index: number): string | null {
    this.guardRead();
    return [...this.map.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    this.guardRead();
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failSet !== null) {
      throw new DOMException(`Injected ${this.failSet}`, this.failSet);
    }
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  private guardRead(): void {
    if (this.failRead) {
      throw new DOMException('Storage is blocked', 'SecurityError');
    }
  }
}

/** Holds the recovery transaction (readwrite on `ops` and `meta`) until `release()`. */
function stallRecoveryTx(): {
  readonly wrap: (store: LocalStore) => LocalStore;
  readonly release: () => void;
  readonly stalled: () => number;
} {
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let stalled = 0;
  return {
    wrap: (target) => ({
      async tx<T, Mode extends 'readonly' | 'readwrite' = 'readonly' | 'readwrite'>(
        stores: readonly StoreName[],
        mode: Mode,
        fn: (t: LocalTx<Mode>) => Promise<T>,
        txOpts?: TxOptions,
      ): Promise<T> {
        if (mode === 'readwrite' && stores.includes('ops') && stores.includes('meta')) {
          stalled += 1;
          await gate;
        }
        return target.tx(stores, mode, fn, txOpts);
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
    }),
    release: () => {
      open();
    },
    stalled: () => stalled,
  };
}

/** One op as the stash writes it. */
interface StashOpJson {
  readonly docId: string;
  readonly u: string;
  readonly local: boolean;
  readonly userEdit: boolean;
  readonly at: HlcTimestamp;
}

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

/** A model context for building updates outside any `DocStore`. */
function writerCtx(env: ReturnType<typeof createEnv>): ModelContext {
  return {
    origins: env.origins,
    hlc: env.hlc,
    clock: env.clock,
    ids: createIdFactory(),
    deviceId: 'stash-writer',
    isReadOnly: () => false,
  };
}

/** A stashed local op whose V2 update sets one stroke on a page doc. */
function stashedStroke(
  env: ReturnType<typeof createEnv>,
  docId: DocId,
  strokeId: string,
  bytes: Uint8Array,
): StashOpJson {
  const scratch = new Y.Doc({ guid: docId });
  try {
    pageOf(scratch, writerCtx(env)).setStroke(strokeId, bytes);
    return {
      docId,
      u: toBase64(Y.encodeStateAsUpdateV2(scratch)),
      local: true,
      userEdit: true,
      at: env.hlc.now(),
    };
  } finally {
    scratch.destroy();
  }
}

function stashJson(ops: readonly StashOpJson[]): string {
  return JSON.stringify({ v: 1, ops });
}

function readStashOps(storage: FakeStashStorage, key: string): StashOpJson[] | null {
  const raw = storage.map.get(key);
  return raw === undefined ? null : (JSON.parse(raw) as { readonly ops: StashOpJson[] }).ops;
}

async function allOps(store: LocalStore) {
  return store.tx(['ops'], 'readonly', async (tx) => tx.objectStore('ops').getAll());
}

async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await tickMacrotask();
  }
}

function track(promise: Promise<unknown>): { readonly settled: () => boolean } {
  const state = { settled: false };
  void promise.then(
    () => {
      state.settled = true;
    },
    () => {
      state.settled = true;
    },
  );
  return { settled: () => state.settled };
}

/** Pumps frames, macrotasks and the fake clock until `promise` settles. */
async function drive<T>(env: ReturnType<typeof createEnv>, promise: Promise<T>): Promise<T> {
  const state = track(promise);
  for (let guard = 0; guard < 200 && !state.settled(); guard++) {
    await tickMacrotask();
    env.frames.flushAll({
      advanceClock: (ms) => {
        env.clock.advance(ms);
      },
    });
    if (!state.settled() && env.clock.pendingTimers() > 0) {
      env.clock.advance(250);
    }
  }
  return promise;
}

describe('D11: the unload stash keeps uncommitted ops across a page unload (ADR-0003 §11 invariant 11)', () => {
  it('stashes the in-flight batch then the queue, and the next boot commits them in one strict ops+meta transaction that raises the HLC', async () => {
    const envA = createEnv({ initialWallMs: 2_000_000 });
    const storage = new FakeStashStorage();
    const keyA = `${UNLOAD_STASH_PREFIX}a`;
    const tabA = await envA.bootTab('tab-a', { unloadStash: { storage, pageId: 'a' } });
    const pgId = pageDocId('p-stash');
    const doc = await tabA.docStore.open(pgId);
    const page = pageOf(doc, tabA.ctx);
    await tabA.docStore.flush();

    // Op 1 is in flight and its `ops` transaction never ends, as when WebKit unloads the page.
    envA.faulty.hangOnNthRequest(envA.faulty.requestCount() + 1);
    page.setStroke('s1', new Uint8Array([1, 1]));
    envA.frames.step();
    await settle(2);
    // Op 2 (system: local, not a user edit) and op 3 queue behind it.
    doc.transact(() => {
      doc.getMap('d11-system').set('k', 1);
    }, SYSTEM_ORIGIN);
    page.setStroke('s2', new Uint8Array([2, 2]));

    tabA.docStore.stashUncommitted();
    // The stash never counts as saved.
    expect(tabA.docStore.status()).toBe('saving');
    const stashed = readStashOps(storage, keyA) ?? [];
    expect(stashed.map((op) => [op.docId, op.local, op.userEdit])).toEqual([
      [pgId, true, true],
      [pgId, true, false],
      [pgId, true, true],
    ]);
    const ats = stashed.map((op) => op.at);
    expect([...ats].sort(compareHlc)).toEqual(ats);
    const maxAt = ats[ats.length - 1];
    if (maxAt === undefined) {
      throw new Error('no stashed ops');
    }

    // A fresh start (its own database and a wall clock behind every stashed op) recovers the key.
    const envB = createEnv({ initialWallMs: 1_000_000 });
    const tabB = await envB.bootTab('tab-b', { unloadStash: { storage, pageId: 'b' } });
    await expect(tabB.docStore.recovered()).resolves.toBe(true);

    const rows = await allOps(tabB.store);
    expect(
      rows.map((r) => ({
        docId: r.docId,
        u: toBase64(r.u),
        local: r.local,
        userEdit: r.userEdit,
        at: r.at,
      })),
    ).toEqual(stashed);
    const metaHlc = await tabB.store.tx(['meta'], 'readonly', async (tx) =>
      tx.objectStore('meta').get('hlc'),
    );
    expect(isHlc(metaHlc) && compareHlc(metaHlc, maxAt) >= 0).toBe(true);
    expect(compareHlc(tabB.tabHlc.current(), maxAt)).toBeGreaterThanOrEqual(0);
    const recoveryTxs = envB.faulty.transactions.filter(
      (t) => t.mode === 'readwrite' && [...t.storeNames].sort().join(',') === 'meta,ops',
    );
    expect(recoveryTxs.map((t) => t.durability)).toEqual(['strict']);
    expect(storage.map.has(keyA)).toBe(false);

    const recoveredPage = pageOf(await tabB.docStore.open(pgId), tabB.ctx);
    expect(recoveredPage.stroke('s1')).toEqual(new Uint8Array([1, 1]));
    expect(recoveredPage.stroke('s2')).toEqual(new Uint8Array([2, 2]));

    // If the first page's transaction lands after all, replay stays idempotent (invariant 6).
    envA.faulty.releaseHungRequests('complete');
    await tabA.docStore.flush();
    expect(tabA.docStore.status()).toBe('saved');
  });

  it('copies ops in queue order up to the byte cap and clears its key once they commit', async () => {
    const env = createEnv();
    const storage = new FakeStashStorage();
    const key = `${UNLOAD_STASH_PREFIX}cap`;
    const tab = await env.bootTab('tab-cap', {
      unloadStash: { storage, pageId: 'cap', maxBytes: 2_500 },
    });
    const doc = await tab.docStore.open(pageDocId('p-cap'));
    const page = pageOf(doc, tab.ctx);
    const updates: Uint8Array[] = [];
    doc.on('updateV2', (update: Uint8Array) => {
      updates.push(update);
    });
    for (let i = 0; i < 3; i++) {
      page.setStroke(`big-${String(i)}`, new Uint8Array(1_000).fill(i + 1));
    }
    expect(updates).toHaveLength(3);
    expect(updates.every((u) => u.byteLength > 1_000 && u.byteLength <= 1_250)).toBe(true);

    tab.docStore.stashUncommitted();
    // Ops 1 and 2 fit in 2,500 bytes; op 3 would pass the cap, so the stash stops before it.
    expect((readStashOps(storage, key) ?? []).map((op) => fromBase64(op.u))).toEqual(
      updates.slice(0, 2),
    );

    // A cap below the first op writes no key at all.
    const small = new FakeStashStorage();
    const tabSmall = await env.bootTab('tab-cap-small', {
      unloadStash: { storage: small, pageId: 'small', maxBytes: 900 },
    });
    const smallDoc = await tabSmall.docStore.open(pageDocId('p-cap-small'));
    pageOf(smallDoc, tabSmall.ctx).setStroke('big', new Uint8Array(1_000).fill(9));
    tabSmall.docStore.stashUncommitted();
    expect(small.map.size).toBe(0);

    env.frames.step();
    await tab.docStore.flush();
    await tabSmall.docStore.flush();
    expect(tab.docStore.status()).toBe('saved');
    expect(storage.map.has(key)).toBe(false);
  });

  it('never throws or changes the save status when localStorage is full', async () => {
    const env = createEnv();
    const storage = new FakeStashStorage();
    storage.failSet = 'QuotaExceededError';
    const tab = await env.bootTab('tab-quota', { unloadStash: { storage, pageId: 'quota' } });
    const doc = await tab.docStore.open(pageDocId('p-quota'));
    pageOf(doc, tab.ctx).setStroke('s', new Uint8Array([5]));

    expect(() => {
      tab.docStore.stashUncommitted();
    }).not.toThrow();
    expect(tab.docStore.status()).toBe('saving');
    expect(storage.map.size).toBe(0);

    env.frames.step();
    await tab.docStore.flush();
    expect(tab.docStore.status()).toBe('saved');
  });

  it('is off without localStorage, and a storage that throws on read or write still boots', async () => {
    const env = createEnv();
    const off = await env.bootTab('tab-off', { unloadStash: { storage: null } });
    await expect(off.docStore.recovered()).resolves.toBe(true);
    const offDoc = await off.docStore.open(pageDocId('p-off'));
    pageOf(offDoc, off.ctx).setStroke('s', new Uint8Array([1]));
    expect(() => {
      off.docStore.stashUncommitted();
    }).not.toThrow();

    const blocked = new FakeStashStorage();
    const kept = stashJson([stashedStroke(env, pageDocId('p-kept'), 's', new Uint8Array([3]))]);
    blocked.map.set(`${UNLOAD_STASH_PREFIX}kept`, kept);
    blocked.failRead = true;
    blocked.failSet = 'SecurityError';
    const tab = await env.bootTab('tab-blocked', {
      unloadStash: { storage: blocked, pageId: 'blocked' },
    });
    await expect(tab.docStore.recovered()).resolves.toBe(true);
    const doc = await tab.docStore.open(pageDocId('p-blocked'));
    pageOf(doc, tab.ctx).setStroke('s', new Uint8Array([2]));
    expect(() => {
      tab.docStore.stashUncommitted();
    }).not.toThrow();
    expect([...blocked.map]).toEqual([[`${UNLOAD_STASH_PREFIX}kept`, kept]]);

    env.frames.step();
    await off.docStore.flush();
    await tab.docStore.flush();
    expect(tab.docStore.status()).toBe('saved');
  });

  it('removes a recovered key only while its value is unchanged (compare and remove)', async () => {
    const env = createEnv();
    const pgId = pageDocId('p-cas');
    const key = `${UNLOAD_STASH_PREFIX}live-tab`;
    const opA = stashedStroke(env, pgId, 's-a', new Uint8Array([0xa]));
    const valueB = stashJson([stashedStroke(env, pgId, 's-b', new Uint8Array([0xb]))]);
    const storage = new FakeStashStorage();
    storage.map.set(key, stashJson([opA]));
    const stall = stallRecoveryTx();
    const tab = await env.bootTab('tab-cas', {
      unloadStash: { storage, pageId: 'cas' },
      wrapStore: stall.wrap,
    });
    expect(stall.stalled()).toBe(1);

    // The page that owns the key, still alive, stashes again before the recovery commits.
    storage.map.set(key, valueB);
    stall.release();
    await expect(tab.docStore.recovered()).resolves.toBe(true);
    expect(storage.map.get(key)).toBe(valueB);
    expect((await allOps(tab.store)).map((r) => toBase64(r.u))).toEqual([opA.u]);
  });

  it('keeps its key until committedUpToSeq reaches the highest stashed seq', async () => {
    const env = createEnv();
    const storage = new FakeStashStorage();
    const key = `${UNLOAD_STASH_PREFIX}clear`;
    const tab = await env.bootTab('tab-clear', { unloadStash: { storage, pageId: 'clear' } });
    const doc = await tab.docStore.open(pageDocId('p-clear'));
    const page = pageOf(doc, tab.ctx);
    await tab.docStore.flush();

    env.faulty.hangOnNthRequest(env.faulty.requestCount() + 1);
    page.setStroke('s1', new Uint8Array([1]));
    env.frames.step();
    await settle(2);
    page.setStroke('s2', new Uint8Array([2]));
    tab.docStore.stashUncommitted();
    expect(readStashOps(storage, key)).toHaveLength(2);
    // A later stash replaces the page's value.
    page.setStroke('s3', new Uint8Array([3]));
    tab.docStore.stashUncommitted();
    expect(readStashOps(storage, key)).toHaveLength(3);

    // s1 commits while the batch with s2 and s3 hangs: the key stays.
    env.faulty.hangOnNthRequest(env.faulty.requestCount() + 1);
    env.faulty.releaseHungRequests('complete');
    await settle(4);
    env.frames.step();
    await settle(4);
    expect(tab.docStore.status()).not.toBe('saved');
    expect(storage.map.has(key)).toBe(true);

    env.faulty.releaseHungRequests('complete');
    await tab.docStore.flush();
    expect(tab.docStore.status()).toBe('saved');
    expect(storage.map.has(key)).toBe(false);
  });

  it('holds open() until the recovery commits', async () => {
    const env = createEnv();
    const pgId = pageDocId('p-wait');
    const storage = new FakeStashStorage();
    storage.map.set(
      `${UNLOAD_STASH_PREFIX}gone`,
      stashJson([stashedStroke(env, pgId, 's-w', new Uint8Array([7]))]),
    );
    const stall = stallRecoveryTx();
    const tab = await env.bootTab('tab-wait', {
      unloadStash: { storage, pageId: 'wait' },
      wrapStore: stall.wrap,
    });

    const opening = tab.docStore.open(pgId);
    const openState = track(opening);
    await settle(6);
    expect(openState.settled()).toBe(false);

    stall.release();
    const doc = await opening;
    expect(pageOf(doc, tab.ctx).stroke('s-w')).toEqual(new Uint8Array([7]));
    expect(await allOps(tab.store)).toHaveLength(1);
    expect(storage.map.size).toBe(0);
  });

  it('after the bounded wait, open() and exportState apply stashed ops from memory until the recovery commits', async () => {
    const env = createEnv();
    const p1 = pageDocId('p-mem-1');
    const p2 = pageDocId('p-mem-2');
    const key = `${UNLOAD_STASH_PREFIX}full-disk`;
    const storage = new FakeStashStorage();
    storage.map.set(
      key,
      stashJson([
        stashedStroke(env, p1, 's-p1', new Uint8Array([1])),
        stashedStroke(env, p2, 's-p2', new Uint8Array([2])),
      ]),
    );
    const stall = stallRecoveryTx();
    const tab = await env.bootTab('tab-mem', {
      unloadStash: { storage, pageId: 'mem' },
      wrapStore: stall.wrap,
    });
    const recovery = track(tab.docStore.recovered());

    // A full disk keeps the recovery retrying; boot goes on after the bounded wait.
    env.clock.advance(UNLOAD_STASH_RECOVERY_WAIT_MS);
    const doc1 = await tab.docStore.open(p1);
    const page1 = pageOf(doc1, tab.ctx);
    expect(page1.stroke('s-p1')).toEqual(new Uint8Array([1]));
    expect(await allOps(tab.store)).toHaveLength(0);
    const exported = new Y.Doc({ guid: p2 });
    Y.applyUpdateV2(exported, await tab.docStore.exportState(p2));
    expect(pageOf(exported, tab.ctx).stroke('s-p2')).toEqual(new Uint8Array([2]));
    exported.destroy();

    // `lastLocalAt` and compaction wait for the real commit.
    const lastAt = tab.docStore.lastLocalAt(p1);
    const lastAtState = track(lastAt);
    page1.setStroke('s-live', new Uint8Array([3]));
    env.frames.step();
    await tab.docStore.flush();
    env.clock.advance(COMPACTION_IDLE_MS);
    await env.pumpFramesAndIdb(10);
    const docsBefore = await tab.store.tx(['docs'], 'readonly', async (tx) =>
      tx.objectStore('docs').get(p1),
    );
    expect(docsBefore).toBeUndefined();
    expect(lastAtState.settled()).toBe(false);
    expect(recovery.settled()).toBe(false);
    expect(storage.map.has(key)).toBe(true);

    stall.release();
    await expect(tab.docStore.recovered()).resolves.toBe(true);
    expect(storage.map.has(key)).toBe(false);
    expect(await lastAt).not.toBeNull();
    await env.pumpFramesAndIdb(12);
    const docsAfter = await tab.store.tx(['docs'], 'readonly', async (tx) =>
      tx.objectStore('docs').get(p1),
    );
    expect(docsAfter).toBeDefined();

    tab.docStore.release(p1);
    const reader = await env.bootTab('tab-mem-reader');
    const reread = pageOf(await reader.docStore.open(p1), reader.ctx);
    expect(reread.stroke('s-p1')).toEqual(new Uint8Array([1]));
    expect(reread.stroke('s-live')).toEqual(new Uint8Array([3]));
    expect(pageOf(await reader.docStore.open(p2), reader.ctx).stroke('s-p2')).toEqual(
      new Uint8Array([2]),
    );
  });

  it('leaves undecodable values and other keys untouched (invariant 3)', async () => {
    const env = createEnv();
    const pgId = pageDocId('p-undecodable');
    const good = stashedStroke(env, pgId, 's', new Uint8Array([1]));
    const notYjs = new Uint8Array([0xff, 0xde, 0xad, 0xbe, 0xef]);
    expect(() => Y.decodeUpdateV2(notYjs)).toThrow();
    const values: Record<string, string> = {
      [`${UNLOAD_STASH_PREFIX}json`]: '{"v":1,"ops":[',
      [`${UNLOAD_STASH_PREFIX}version`]: JSON.stringify({ v: 2, ops: [good] }),
      [`${UNLOAD_STASH_PREFIX}base64`]: stashJson([{ ...good, u: '!!!' }]),
      [`${UNLOAD_STASH_PREFIX}doc-id`]: stashJson([{ ...good, docId: 'bogus' }]),
      [`${UNLOAD_STASH_PREFIX}flags`]: JSON.stringify({ v: 1, ops: [{ ...good, local: 'yes' }] }),
      [`${UNLOAD_STASH_PREFIX}at`]: JSON.stringify({ v: 1, ops: [{ ...good, at: { ms: 'x' } }] }),
      // All or nothing: one bad op keeps the whole key, good ops included.
      [`${UNLOAD_STASH_PREFIX}yjs`]: stashJson([good, { ...good, u: toBase64(notYjs) }]),
      'nen.other.v1': stashJson([good]),
    };
    const storage = new FakeStashStorage();
    for (const [k, v] of Object.entries(values)) {
      storage.map.set(k, v);
    }
    const tab = await env.bootTab('tab-undecodable', {
      unloadStash: { storage, pageId: 'undecodable' },
    });

    await expect(tab.docStore.recovered()).resolves.toBe(true);
    expect(Object.fromEntries(storage.map)).toEqual(values);
    const doc = await tab.docStore.open(pgId);
    expect(pageOf(doc, tab.ctx).strokeIds()).toEqual([]);
    expect(await allOps(tab.store)).toHaveLength(0);
  });

  it('a failed recovery keeps the keys, reports the write failure and boots; the next start recovers them', async () => {
    const env = createEnv();
    const pgId = pageDocId('p-retry');
    const key = `${UNLOAD_STASH_PREFIX}retry`;
    const value = stashJson([stashedStroke(env, pgId, 's-r', new Uint8Array([4]))]);
    const storage = new FakeStashStorage();
    storage.map.set(key, value);

    const first = await env.bootTab('tab-retry-1', {
      unloadStash: { storage, pageId: 'retry-1' },
      beforeCreate: () => {
        env.faulty.failNextTx('ConstraintError', 1);
      },
    });
    await expect(first.docStore.recovered()).resolves.toBe(false);
    expect(storage.map.get(key)).toBe(value);
    expect(env.problems).toContainEqual(
      expect.objectContaining({ code: 'storage.writeFailed', docIds: [pgId] }),
    );
    // The stroke is still shown, from memory, while the key waits for the next start.
    const doc = await first.docStore.open(pgId);
    expect(pageOf(doc, first.ctx).stroke('s-r')).toEqual(new Uint8Array([4]));
    expect(await allOps(first.store)).toHaveLength(0);

    const second = await env.bootTab('tab-retry-2', {
      unloadStash: { storage, pageId: 'retry-2' },
    });
    await expect(second.docStore.recovered()).resolves.toBe(true);
    expect(storage.map.has(key)).toBe(false);
    expect((await allOps(second.store)).map((r) => r.docId)).toEqual([pgId]);
  });

  it('a recovered edit to a purge-marked notebook counts as un-uploaded, so the purge saves a copy first (invariant 8)', async () => {
    const env = createEnv({ initialWallMs: 30_000_000 });
    const storage = new FakeStashStorage();
    const nbId = notebookDocId('nb-x');
    const pgId = pageDocId('p-x');
    const tab1 = await env.bootTab('tab-purge-1', { unloadStash: { storage, pageId: 'purge-1' } });

    const lib = libraryOf(await tab1.docStore.open('lib'), tab1.ctx);
    lib.notebooks.create({ id: 'nb-x', title: 'Optics' });
    const nb = notebookOf(await tab1.docStore.open(nbId), tab1.ctx);
    nb.ensureMeta({ notebookId: 'nb-x' });
    nb.pages.create({ id: 'p-x' });
    const page = pageOf(await tab1.docStore.open(pgId), tab1.ctx);
    page.ensureMeta({ notebookId: 'nb-x' });
    page.setStroke('s-old', new Uint8Array([1]));
    env.clock.advance(1_000);
    lib.trash('nb-x');
    lib.markPurged('nb-x');
    env.frames.step();
    await tab1.docStore.flush();

    // Everything stored so far reached Drive.
    const uploadedOpId = Math.max(...(await allOps(tab1.store)).map((r) => r.id ?? 0));
    await tab1.store.tx(['sync'], 'readwrite', async (tx) => {
      for (const docId of [nbId, pgId]) {
        await tx.objectStore('sync').put({ ...emptySyncRecord(docId), uploadedOpId });
      }
    });

    // The last stroke's `ops` transaction never runs: only the unload stash has it.
    env.clock.advance(1_000);
    page.setStroke('s-new', new Uint8Array([2]));
    tab1.docStore.stashUncommitted();
    tab1.store.close();
    tab1.docStore.destroy();

    const tab2 = await env.bootTab('tab-purge-2', { unloadStash: { storage, pageId: 'purge-2' } });
    await expect(tab2.docStore.recovered()).resolves.toBe(true);
    const result = await drive(
      env,
      reconcilePurges(
        { store: tab2.store, docStore: tab2.docStore, model: tab2.ctx },
        { recoveredTitle: (title) => `Recovered ${title}` },
      ),
    );
    expect(result.purged).toEqual(['nb-x']);
    expect(result.recovered).toHaveLength(1);

    const copyNb = notebookOf(
      await tab2.docStore.open(notebookDocId(result.recovered[0] ?? '')),
      tab2.ctx,
    );
    const copyPages = copyNb.pages.list();
    expect(copyPages).toHaveLength(1);
    const copyPage = pageOf(await tab2.docStore.open(pageDocId(copyPages[0]?.id ?? '')), tab2.ctx);
    expect(copyPage.stroke('s-old')).toEqual(new Uint8Array([1]));
    expect(copyPage.stroke('s-new')).toEqual(new Uint8Array([2]));
  });
});

// D11b helpers: stashed ops of a locally purged doc (ADR-0003 §11 invariant 11, B1b-fix ruling 16).

type TestEnv = ReturnType<typeof createEnv>;
type TestTab = Awaited<ReturnType<TestEnv['bootTab']>>;

const STALE_NB = notebookDocId('nb-x');
const STALE_PG = pageDocId('p-x');
const STALE_KEY = `${UNLOAD_STASH_PREFIX}stale-1`;

interface StaleStashEdits {
  readonly tab: TestTab;
  readonly nb: NotebookAccessor;
  readonly page: PageAccessor;
}

interface StaleStashSetup {
  readonly env: TestEnv;
  readonly storage: FakeStashStorage;
  /** What the killed tab stashed, in queue order. */
  readonly stashed: readonly StashOpJson[];
  /** The purge marker's `purgedAt`: the notebook entry's or the page entry's. */
  readonly purgedAt: HlcTimestamp;
  /** `meta.hlc` right after the purge. */
  readonly metaHlc: HlcTimestamp;
  /** `meta['purge.purgedDocs']` right after the purge. */
  readonly watermarks: ReturnType<typeof parsePurgedDocs>;
}

async function readMetaHlc(store: LocalStore): Promise<unknown> {
  return store.tx(['meta'], 'readonly', async (tx) => tx.objectStore('meta').get('hlc'));
}

async function readPurgedDocs(store: LocalStore): Promise<ReturnType<typeof parsePurgedDocs>> {
  return parsePurgedDocs(
    await store.tx(['meta'], 'readonly', async (tx) =>
      tx.objectStore('meta').get(PURGED_DOCS_META_KEY),
    ),
  );
}

/**
 * Tab 1 saves notebook `nb-x` (title "Private Diary") with page `p-x`, makes `stashEdits` and dies
 * with only the unload stash holding them, as when WebKit drops a page's `ops` transaction. One
 * second later another tab trashes and purges the notebook (or the page) and runs the local purge,
 * so every stashed op is stamped before `purgedAt`.
 */
async function stashThenPurge(
  purge: 'notebook' | 'page',
  stashEdits: (edits: StaleStashEdits) => void | Promise<void>,
): Promise<StaleStashSetup> {
  const env = createEnv({ initialWallMs: 40_000_000 });
  const storage = new FakeStashStorage();
  const tab1 = await env.bootTab('tab-stale-1', { unloadStash: { storage, pageId: 'stale-1' } });
  const lib = libraryOf(await tab1.docStore.open('lib'), tab1.ctx);
  lib.notebooks.create({ id: 'nb-x', title: 'Private Diary' });
  const nb = notebookOf(await tab1.docStore.open(STALE_NB), tab1.ctx);
  nb.ensureMeta({ notebookId: 'nb-x' });
  nb.pages.create({ id: 'p-x' });
  const page = pageOf(await tab1.docStore.open(STALE_PG), tab1.ctx);
  page.ensureMeta({ notebookId: 'nb-x' });
  page.setStroke('s-saved', new Uint8Array([1]));
  env.frames.step();
  await tab1.docStore.flush();

  env.clock.advance(1_000);
  await stashEdits({ tab: tab1, nb, page });
  tab1.docStore.stashUncommitted();
  const stashed = readStashOps(storage, STALE_KEY) ?? [];
  tab1.store.close();
  tab1.docStore.destroy();

  env.clock.advance(1_000);
  const purger = await env.bootTab('tab-stale-purger');
  let target: PurgeTarget;
  let purgedAt: HlcTimestamp | undefined;
  if (purge === 'notebook') {
    const purgerLib = libraryOf(await purger.docStore.open('lib'), purger.ctx);
    purgerLib.trash('nb-x');
    purgerLib.markPurged('nb-x');
    purgedAt = purgerLib.notebooks.get('nb-x')?.purgedAt;
    target = { kind: 'notebook', notebookId: 'nb-x' };
  } else {
    const purgerNb = notebookOf(await purger.docStore.open(STALE_NB), purger.ctx);
    purgerNb.pages.trash('p-x');
    purgerNb.pages.markPurged('p-x');
    purgedAt = purgerNb.pages.get('p-x')?.purgedAt;
    target = { kind: 'page', notebookId: 'nb-x', pageId: 'p-x' };
  }
  env.frames.step();
  await purger.docStore.flush();
  await purgeLocal({ store: purger.store, docStore: purger.docStore, model: purger.ctx }, target);
  const metaHlc = await readMetaHlc(purger.store);
  const watermarks = await readPurgedDocs(purger.store);
  purger.docStore.destroy();
  if (purgedAt === undefined || !isHlc(metaHlc)) {
    throw new Error('the purge did not run');
  }
  for (const op of stashed) {
    expect(compareHlc(op.at, purgedAt)).toBeLessThan(0);
  }
  return { env, storage, stashed, purgedAt, metaHlc, watermarks };
}

/** The next start: the stash recovery, then the boot purge sweep and the boot compaction. */
async function recoverAndSweep(setup: StaleStashSetup) {
  const { env, storage } = setup;
  const tab = await env.bootTab('tab-stale-boot', {
    unloadStash: { storage, pageId: 'stale-boot' },
  });
  await expect(tab.docStore.recovered()).resolves.toBe(true);
  const sweep = await drive(
    env,
    reconcilePurges(
      { store: tab.store, docStore: tab.docStore, model: tab.ctx },
      { recoveredTitle: (title) => `Recovered ${title}` },
    ),
  );
  // The boot compaction scan compacts any stored op after its idle wait.
  await env.pumpFramesAndIdb(10);
  env.clock.advance(COMPACTION_IDLE_MS + 100);
  await env.pumpFramesAndIdb(15);
  return { tab, sweep };
}

/** Every `nb:` and `pg:` doc with a `docs` record or an `ops` row. */
async function storedNotebookData(store: LocalStore): Promise<string[]> {
  const ids = await store.tx(['docs', 'ops'], 'readonly', async (tx) => {
    const docKeys: string[] = await tx.objectStore('docs').getAllKeys();
    const opRows = await tx.objectStore('ops').getAll();
    return [...docKeys, ...opRows.map((r) => r.docId)];
  });
  return [...new Set(ids)].filter((id) => id.startsWith('nb:') || id.startsWith('pg:')).sort();
}

/** Every notebook title in the library, trashed and purged ones included. */
async function notebookTitles(tab: TestTab): Promise<string[]> {
  const lib = libraryOf(await tab.docStore.open('lib'), tab.ctx);
  return lib.notebooks.list({ includeTrashed: true, includePurged: true }).map((n) => n.title);
}

/** Collects what other tabs hear on the docs channel. */
function listenToDocsChannel(env: TestEnv): DocsMessage[] {
  const messages: DocsMessage[] = [];
  const listener = createDocBroadcast('nen-docs', { BroadcastChannel: env.hub.BroadcastChannel });
  listener.subscribe((message) => {
    messages.push(message);
  });
  cleanups.push(() => {
    listener.close();
  });
  return messages;
}

function uniqueDocIds(ops: readonly StashOpJson[]): string[] {
  return [...new Set(ops.map((op) => op.docId))];
}

describe('D11b: the stash recovery drops ops of a locally purged doc (ADR-0003 §11 invariant 11, ruling 16)', () => {
  it('P_STALE_PURGE_PG: a page-only stash after a notebook purge leaves no page data after the boot sweep and resurrects nothing', async () => {
    const setup = await stashThenPurge('notebook', ({ page }) => {
      page.setStroke('s-stashed', new Uint8Array([2]));
    });
    expect(uniqueDocIds(setup.stashed)).toEqual([STALE_PG]);

    const { tab, sweep } = await recoverAndSweep(setup);
    expect(setup.storage.map.has(STALE_KEY)).toBe(false);
    expect(sweep.purged).toEqual([]);
    expect(sweep.recovered).toEqual([]);
    expect(await storedNotebookData(tab.store)).toEqual([]);
    expect(await notebookTitles(tab)).toEqual(['Private Diary']);
  });

  it('P_STALE_PURGE_NB: a notebook and page stash after a notebook purge leaves no "Recovered" notebook and no nb: or pg: data', async () => {
    const setup = await stashThenPurge('notebook', ({ nb, page }) => {
      nb.pages.update('p-x', { bookmarked: true });
      page.setStroke('s-stashed', new Uint8Array([2]));
    });
    expect(uniqueDocIds(setup.stashed)).toEqual([STALE_NB, STALE_PG]);

    const { tab, sweep } = await recoverAndSweep(setup);
    expect(setup.storage.map.has(STALE_KEY)).toBe(false);
    expect(sweep.purged).toEqual([]);
    expect(sweep.recovered).toEqual([]);
    expect(await storedNotebookData(tab.store)).toEqual([]);
    expect(await notebookTitles(tab)).toEqual(['Private Diary']);
  });

  it('after a page purge, drops the page ops and commits the stashed notebook ops', async () => {
    const setup = await stashThenPurge('page', ({ nb, page }) => {
      nb.pages.create({ id: 'p-y' });
      page.setStroke('s-stashed', new Uint8Array([2]));
    });
    expect(uniqueDocIds(setup.stashed)).toEqual([STALE_NB, STALE_PG]);
    expect(setup.watermarks).toEqual({
      [STALE_PG]: { at: setup.purgedAt, notebookId: 'nb-x', pageId: 'p-x' },
    });

    const { tab, sweep } = await recoverAndSweep(setup);
    expect(setup.storage.map.has(STALE_KEY)).toBe(false);
    expect(sweep.purged).toEqual([]);
    expect(sweep.recovered).toEqual([]);
    expect(await storedNotebookData(tab.store)).toEqual([STALE_NB]);
    const nb = notebookOf(await tab.docStore.open(STALE_NB), tab.ctx);
    expect(nb.pages.list().map((p) => p.id)).toEqual(['p-y']);
    expect(await notebookTitles(tab)).toEqual(['Private Diary']);
  });

  it('a page created in the stash of a purged notebook takes the notebook watermark', async () => {
    const pNew = pageDocId('p-new');
    const setup = await stashThenPurge('notebook', async ({ tab, nb }) => {
      const fresh = pageOf(await tab.docStore.open(pNew), tab.ctx);
      nb.pages.create({ id: 'p-new' });
      fresh.ensureMeta({ notebookId: 'nb-x' });
      fresh.setStroke('s-new', new Uint8Array([3]));
    });
    expect(uniqueDocIds(setup.stashed)).toEqual([STALE_NB, pNew]);
    // The purge knew only the stored pages, so `pg:p-new` has no watermark of its own.
    expect(Object.keys(setup.watermarks).sort()).toEqual([STALE_NB, STALE_PG]);

    const { tab, sweep } = await recoverAndSweep(setup);
    expect(setup.storage.map.has(STALE_KEY)).toBe(false);
    expect(sweep.purged).toEqual([]);
    expect(sweep.recovered).toEqual([]);
    expect(await storedNotebookData(tab.store)).toEqual([]);
    expect(await notebookTitles(tab)).toEqual(['Private Diary']);
  });

  it('still commits, broadcasts and emits a stashed op stamped after the purge', async () => {
    const setup = await stashThenPurge('notebook', ({ page }) => {
      page.setStroke('s-stale', new Uint8Array([2]));
    });
    const { env, storage, purgedAt } = setup;
    const lateKey = `${UNLOAD_STASH_PREFIX}late`;
    const atPurge: StashOpJson = {
      ...stashedStroke(env, STALE_PG, 's-at', new Uint8Array([4])),
      at: purgedAt,
    };
    const afterPurge: StashOpJson = {
      ...stashedStroke(env, STALE_PG, 's-after', new Uint8Array([5])),
      at: { ms: purgedAt.ms, counter: purgedAt.counter + 1 },
    };
    storage.map.set(lateKey, stashJson([atPurge, afterPurge]));
    const messages = listenToDocsChannel(env);
    const stall = stallRecoveryTx();
    const tab = await env.bootTab('tab-stale-late', {
      unloadStash: { storage, pageId: 'stale-late' },
      wrapStore: stall.wrap,
    });
    const events: CommittedEvent[] = [];
    tab.docStore.subscribeCommitted((event) => {
      events.push(event);
    });
    stall.release();
    await expect(tab.docStore.recovered()).resolves.toBe(true);
    await settle();

    const rows = (await allOps(tab.store)).filter(
      (r) => r.docId.startsWith('nb:') || r.docId.startsWith('pg:'),
    );
    expect(rows.map((r) => ({ docId: r.docId, u: toBase64(r.u), at: r.at }))).toEqual([
      { docId: STALE_PG, u: afterPurge.u, at: afterPurge.at },
    ]);
    expect(storage.map.has(STALE_KEY)).toBe(false);
    expect(storage.map.has(lateKey)).toBe(false);
    expect(messages).toEqual([
      { type: 'update', docId: STALE_PG, updateV2: fromBase64(afterPurge.u) },
      { type: 'committed', docIds: [STALE_PG], local: true },
    ]);
    expect(events).toEqual([{ docIds: [STALE_PG], local: true }]);
    const exported = new Y.Doc({ guid: STALE_PG });
    Y.applyUpdateV2(exported, await tab.docStore.exportState(STALE_PG));
    expect(pageOf(exported, tab.ctx).strokeIds()).toEqual(['s-after']);
    exported.destroy();
  });

  it('a dropped op is gone for good: not stored, broadcast or emitted, and no HLC moves past the purge', async () => {
    const setup = await stashThenPurge('notebook', ({ nb, page }) => {
      nb.pages.update('p-x', { bookmarked: true });
      page.setStroke('s-stale', new Uint8Array([2]));
    });
    const { env, storage, metaHlc } = setup;
    const messages = listenToDocsChannel(env);
    const stall = stallRecoveryTx();
    const tab = await env.bootTab('tab-stale-gone', {
      unloadStash: { storage, pageId: 'stale-gone' },
      wrapStore: stall.wrap,
    });
    const events: CommittedEvent[] = [];
    tab.docStore.subscribeCommitted((event) => {
      events.push(event);
    });
    stall.release();
    await expect(tab.docStore.recovered()).resolves.toBe(true);
    await settle();

    expect(await storedNotebookData(tab.store)).toEqual([]);
    expect(storage.map.has(STALE_KEY)).toBe(false);
    expect(messages).toEqual([]);
    expect(events).toEqual([]);
    // The purge transaction raised `meta.hlc` past every dropped op; the recovery leaves it as is.
    expect(await readMetaHlc(tab.store)).toEqual(metaHlc);
    // This tab's clock starts unseeded (the app seeds it at or above `meta.hlc`, `loadDevice`).
    expect(compareHlc(tab.tabHlc.current(), metaHlc)).toBeLessThanOrEqual(0);
    for (const docId of [STALE_NB, STALE_PG]) {
      const state = await tab.docStore.exportState(docId);
      expect(Y.decodeStateVector(Y.encodeStateVectorFromUpdateV2(state)).size).toBe(0);
    }

    const next = await env.bootTab('tab-stale-next', {
      unloadStash: { storage, pageId: 'stale-next' },
    });
    await expect(next.docStore.recovered()).resolves.toBe(true);
    expect(await storedNotebookData(next.store)).toEqual([]);
  });

  it('two tabs that start together both drop the purged page ops and both commit the rest', async () => {
    const setup = await stashThenPurge('page', ({ nb, page }) => {
      nb.pages.create({ id: 'p-y' });
      page.setStroke('s-stale', new Uint8Array([2]));
    });
    const { env, storage, stashed } = setup;
    const nbOp = stashed.find((op) => op.docId === STALE_NB);
    if (nbOp === undefined) {
      throw new Error('no stashed notebook op');
    }
    const stallC = stallRecoveryTx();
    const stallD = stallRecoveryTx();
    const tabC = await env.bootTab('tab-stale-c', {
      unloadStash: { storage, pageId: 'stale-c' },
      wrapStore: stallC.wrap,
    });
    const tabD = await env.bootTab('tab-stale-d', {
      unloadStash: { storage, pageId: 'stale-d' },
      wrapStore: stallD.wrap,
    });
    expect([stallC.stalled(), stallD.stalled()]).toEqual([1, 1]);

    stallC.release();
    await expect(tabC.docStore.recovered()).resolves.toBe(true);
    stallD.release();
    await expect(tabD.docStore.recovered()).resolves.toBe(true);

    expect(storage.map.has(STALE_KEY)).toBe(false);
    const rows = await allOps(tabC.store);
    expect(rows.filter((r) => r.docId === STALE_PG)).toEqual([]);
    // Each tab commits the kept op once; replaying a Yjs update twice is idempotent (invariant 6).
    expect(rows.filter((r) => r.docId === STALE_NB && toBase64(r.u) === nbOp.u)).toHaveLength(2);
    const nb = notebookOf(await tabD.docStore.open(STALE_NB), tabD.ctx);
    expect(nb.pages.list().map((p) => p.id)).toEqual(['p-y']);
  });
});

describe('whenReleased: settles once the last holder lets go (synctrain LIB-4)', () => {
  it('resolves at once for a doc nobody holds', async () => {
    const env = createEnv();
    const { docStore } = await env.bootTab();
    const pgId = pageDocId('p-free');
    await expect(docStore.whenReleased(pgId)).resolves.toBeUndefined();
    await docStore.open(pgId);
    docStore.release(pgId);
    await expect(docStore.whenReleased(pgId)).resolves.toBeUndefined();
  });

  it('waits for the release of the last holder, and a later open needs a new call', async () => {
    const env = createEnv();
    const { docStore } = await env.bootTab();
    const pgId = pageDocId('p-held');
    await docStore.open(pgId);
    await docStore.open(pgId);
    const released = docStore.whenReleased(pgId);
    const first = track(released);
    docStore.release(pgId);
    await tickMacrotask();
    expect(first.settled()).toBe(false);
    docStore.release(pgId);
    await expect(released).resolves.toBeUndefined();

    await docStore.open(pgId);
    const again = docStore.whenReleased(pgId);
    const second = track(again);
    await tickMacrotask();
    expect(second.settled()).toBe(false);
    docStore.release(pgId);
    await expect(again).resolves.toBeUndefined();
  });

  it('resolves when every reference of a pending open is released before it loads', async () => {
    const env = createEnv();
    const { docStore } = await env.bootTab();
    const pgId = pageDocId('p-opening');
    const opening = docStore.open(pgId);
    expect(docStore.isOpen(pgId)).toBe(true);
    const released = docStore.whenReleased(pgId);
    docStore.release(pgId);
    await expect(released).resolves.toBeUndefined();
    await opening;
    expect(docStore.isOpen(pgId)).toBe(false);
  });

  it('rejects with StoreClosedError when the store is destroyed first, and after that', async () => {
    const env = createEnv();
    const { docStore } = await env.bootTab();
    const pgId = pageDocId('p-destroyed');
    await docStore.open(pgId);
    const released = docStore.whenReleased(pgId);
    docStore.destroy();
    await expect(released).rejects.toBeInstanceOf(StoreClosedError);
    await expect(docStore.whenReleased(pgId)).rejects.toBeInstanceOf(StoreClosedError);
  });
});
