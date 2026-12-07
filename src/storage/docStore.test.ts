import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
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
  type StorageProblem,
  TEXT_COALESCE_MAX_MS,
  TEXT_GUARD_MAX_WAIT_MS,
  UnknownDocKindError,
} from './index';

const cleanups: (() => void)[] = [];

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

function createEnv(opts?: { initialWallMs?: number; reservedClientIds?: ReadonlySet<number> }) {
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

    // Yet in-memory `page` has NOT applied `s-rem-1` yet!
    expect(page.stroke('s-rem-1')).toBeNull();
    expect(applyResolved).toBe(false);

    // Re-checked per frame while < 2,000 ms: still deferred
    env.clock.advance(500);
    env.frames.step();
    expect(page.stroke('s-rem-1')).toBeNull();

    // Release gate -> next frame applies immediately!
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
});
