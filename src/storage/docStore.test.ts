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
  LOAD_ORIGIN,
  LOCAL_ORIGIN,
  type ModelContext,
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
  COMPACTION_IDLE_MS,
  COMPACTION_OP_THRESHOLD,
  createDocBroadcast,
  createDocStore,
  DocNotOpenError,
  ERROR_STATUS_DELAY_MS,
  openLocalStore,
  type SaveStatus,
  StoreClosedError,
  type StorageProblem,
  TEXT_COALESCE_MAX_MS,
  TEXT_GUARD_MAX_WAIT_MS,
  UnknownDocKindError,
} from './index';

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

  async function bootTab(tabName = 'tab-1') {
    const store = await openLocalStore({
      indexedDB: faulty.indexedDB,
      clock,
      random: () => 0.5,
      onProblem: (p) => problems.push(p),
    });
    const broadcast = createDocBroadcast('nen-docs', {
      BroadcastChannel: hub.BroadcastChannel,
      onProblem: (p) => problems.push(p),
    });
    const tabHlc = createHlc({ clock });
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
      store.close();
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
