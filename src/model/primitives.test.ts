import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createIdFactory } from '@/lib/ids';
import { createFakeClock, installUnhandledRejectionGuard } from '@/test/data';
import {
  AUDIO_ORIGIN,
  buildSeedBundle,
  compareHlc,
  compareOrderAndId,
  createHlc,
  createOriginRegistry,
  CURRENT_SCHEMA,
  HLC_FUTURE_DRIFT_CAP_MS,
  type HlcTimestamp,
  isDocId,
  isHlc,
  isPurgeValid,
  isReservedClientId,
  isTrashed,
  isTrashExpired,
  isValidOrderKey,
  isVoidMarker,
  libraryOf,
  LOAD_ORIGIN,
  LOCAL_ORIGIN,
  MAX_HLC_COUNTER,
  MAX_HLC_MS,
  maxHlc,
  type MigrationsMap,
  type ModelContext,
  notebookDocId,
  orderBetween,
  ordersBetween,
  originPolicy,
  pageDocId,
  parseDocId,
  ReadOnlyDocError,
  REMOTE_ORIGIN,
  RESERVED_CLIENT_IDS,
  runMigrations,
  SEED_ORIGIN,
  STRING_ORIGINS,
  SYSTEM_ORIGIN,
  TAB_ORIGIN,
  TRASH_RETENTION_MS,
} from './index';
import { WELCOME_SEED_CLIENT_ID } from './seed';

installUnhandledRejectionGuard();

describe('model/docId', () => {
  it('constructs and parses canonical DocIds and returns null for unknown or malformed IDs (D3)', () => {
    expect(notebookDocId('nb-1')).toBe('nb:nb-1');
    expect(pageDocId('pg-1')).toBe('pg:pg-1');
    expect(() => notebookDocId('')).toThrow();
    expect(() => pageDocId('')).toThrow();

    expect(parseDocId('lib')).toEqual({ kind: 'lib', docId: 'lib' });
    expect(parseDocId('prefs')).toEqual({ kind: 'prefs', docId: 'prefs' });
    expect(parseDocId('nb:abc123')).toEqual({ kind: 'nb', docId: 'nb:abc123', id: 'abc123' });
    expect(parseDocId('pg:xyz789')).toEqual({ kind: 'pg', docId: 'pg:xyz789', id: 'xyz789' });

    // Malformed or future/unknown doc kinds return null instead of throwing
    expect(parseDocId('')).toBeNull();
    expect(parseDocId('nb:')).toBeNull();
    expect(parseDocId('pg:')).toBeNull();
    expect(parseDocId('nb:a:b')).toBeNull();
    expect(parseDocId('pg:a/b')).toBeNull();
    expect(parseDocId('canvas:future1')).toBeNull();
    expect(parseDocId('folder:123')).toBeNull();

    expect(isDocId('lib')).toBe(true);
    expect(isDocId('nb:123')).toBe(true);
    expect(isDocId('unknown:123')).toBe(false);
    expect(isDocId(42)).toBe(false);
  });
});

describe('model/hlc', () => {
  it('validates, compares, and computes maxHlc accurately', () => {
    expect(isHlc({ ms: 0, counter: 0 })).toBe(true);
    expect(isHlc({ ms: MAX_HLC_MS, counter: MAX_HLC_COUNTER })).toBe(true);
    expect(isHlc({ ms: -1, counter: 0 })).toBe(false);
    expect(isHlc({ ms: MAX_HLC_MS + 1, counter: 0 })).toBe(false);
    expect(isHlc({ ms: 100, counter: -1 })).toBe(false);
    expect(isHlc({ ms: 100, counter: MAX_HLC_COUNTER + 1 })).toBe(false);
    expect(isHlc({ ms: 100.5, counter: 0 })).toBe(false);
    expect(isHlc(null)).toBe(false);
    expect(isHlc('100:0')).toBe(false);

    const a: HlcTimestamp = { ms: 1_000, counter: 2 };
    const b: HlcTimestamp = { ms: 1_000, counter: 5 };
    const c: HlcTimestamp = { ms: 1_001, counter: 0 };

    expect(compareHlc(a, a)).toBe(0);
    expect(compareHlc(a, b)).toBe(-1);
    expect(compareHlc(b, a)).toBe(1);
    expect(compareHlc(b, c)).toBe(-1);

    expect(maxHlc(null, undefined)).toBeNull();
    expect(maxHlc(a, null)).toEqual(a);
    expect(maxHlc(null, b)).toEqual(b);
    expect(maxHlc(a, b)).toEqual(b);
    expect(maxHlc(c, b)).toEqual(c);
  });

  it('overflows u16 counter (65535) into ms + 1 with counter 0', () => {
    const clock = createFakeClock(5_000);
    const hlc = createHlc({
      clock,
      initial: { ms: 5_000, counter: MAX_HLC_COUNTER - 1 },
    });

    const t1 = hlc.now();
    expect(t1).toEqual({ ms: 5_000, counter: MAX_HLC_COUNTER });

    const t2 = hlc.now();
    expect(t2).toEqual({ ms: 5_001, counter: 0 });

    const t3 = hlc.now();
    expect(t3).toEqual({ ms: 5_001, counter: 1 });
  });

  it('caps observe(remote) at clock.now() + 24 h while preserving data', () => {
    const clock = createFakeClock(1_000_000);
    const hlc = createHlc({ clock });

    const initial = hlc.now();
    expect(initial).toEqual({ ms: 1_000_000, counter: 0 });

    // Exactly at +24h is accepted
    const atCap: HlcTimestamp = { ms: 1_000_000 + HLC_FUTURE_DRIFT_CAP_MS, counter: 7 };
    expect(hlc.observe(atCap)).toEqual(atCap);
    expect(hlc.current()).toEqual(atCap);

    // 1 ms beyond +24h does NOT advance the local HLC
    const beyondCap: HlcTimestamp = {
      ms: 1_000_000 + HLC_FUTURE_DRIFT_CAP_MS + 1,
      counter: 0,
    };
    expect(hlc.observe(beyondCap)).toEqual(atCap);
    expect(hlc.now()).toEqual({ ms: atCap.ms, counter: 8 });
  });

  it('property: strictly monotonic on now() across clock skew, backwards jumps, overflow, and restarts', () => {
    type Action =
      | { readonly tag: 'now' }
      | { readonly tag: 'skew'; readonly delta: number }
      | { readonly tag: 'observe'; readonly ms: number; readonly counter: number }
      | { readonly tag: 'restart' };

    const actionArb: fc.Arbitrary<Action> = fc.oneof(
      fc.constant({ tag: 'now' as const }),
      fc.record({
        tag: fc.constant('skew' as const),
        delta: fc.integer({ min: -100_000_000, max: 100_000_000 }),
      }),
      fc.record({
        tag: fc.constant('observe' as const),
        ms: fc.integer({ min: 0, max: 2_000_000_000 }),
        counter: fc.integer({ min: 0, max: MAX_HLC_COUNTER }),
      }),
      fc.constant({ tag: 'restart' as const }),
    );

    fc.assert(
      fc.property(fc.array(actionArb, { minLength: 1, maxLength: 120 }), (actions) => {
        const clock = createFakeClock(1_000_000_000);
        let persistedMax: HlcTimestamp | undefined;
        let hlc = createHlc({ clock });
        let prevEmitted: HlcTimestamp | null = null;

        for (const action of actions) {
          switch (action.tag) {
            case 'now': {
              const next = hlc.now();
              expect(isHlc(next)).toBe(true);
              if (prevEmitted !== null) {
                expect(compareHlc(next, prevEmitted)).toBe(1);
              }
              prevEmitted = next;
              persistedMax = maxHlc(persistedMax, next);
              break;
            }
            case 'skew': {
              clock.setWall(Math.max(0, clock.now() + action.delta));
              break;
            }
            case 'observe': {
              const remote: HlcTimestamp = { ms: action.ms, counter: action.counter };
              const afterObs = hlc.observe(remote);
              expect(isHlc(afterObs)).toBe(true);
              expect(afterObs.ms).toBeLessThanOrEqual(
                Math.max(persistedMax?.ms ?? 0, clock.now() + HLC_FUTURE_DRIFT_CAP_MS),
              );
              persistedMax = maxHlc(persistedMax, afterObs);
              break;
            }
            case 'restart': {
              hlc = createHlc(
                persistedMax !== undefined ? { clock, initial: persistedMax } : { clock },
              );
              break;
            }
          }
        }
      }),
      { numRuns: 100 },
    );

    // Regression replay for fast-check seed 669508463 (observe within +24h followed by backwards clock skew)
    const regClock = createFakeClock(1_000_000_000);
    const regHlc = createHlc({ clock: regClock });
    regClock.setWall(1_000_000_000 - 69_397_677);
    const obs1 = regHlc.observe({ ms: 1_000_464_542, counter: 0 });
    expect(obs1).toEqual({ ms: 1_000_464_542, counter: 0 });
    regClock.setWall(regClock.now() - 16_537_782);
    const obs2 = regHlc.observe({ ms: 0, counter: 0 });
    expect(obs2).toEqual({ ms: 1_000_464_542, counter: 0 });
    expect(compareHlc(regHlc.now(), obs2)).toBe(1);
  });
});

describe('model/origins', () => {
  it('encodes ADR-0003 §4 origin policies accurately', () => {
    expect(STRING_ORIGINS).toEqual([
      LOCAL_ORIGIN,
      SYSTEM_ORIGIN,
      SEED_ORIGIN,
      AUDIO_ORIGIN,
      REMOTE_ORIGIN,
      TAB_ORIGIN,
      LOAD_ORIGIN,
    ]);

    expect(originPolicy('local')).toEqual({ persist: true, local: true, userEdit: true });
    expect(originPolicy('text')).toEqual({ persist: true, local: true, userEdit: true });
    expect(originPolicy('audio')).toEqual({ persist: true, local: true, userEdit: true });
    expect(originPolicy('system')).toEqual({ persist: true, local: true, userEdit: false });
    expect(originPolicy('seed')).toEqual({ persist: true, local: false, userEdit: false });
    expect(originPolicy('remote')).toEqual({ persist: false, local: false, userEdit: false });
    expect(originPolicy('tab')).toEqual({ persist: false, local: false, userEdit: false });
    expect(originPolicy('load')).toEqual({ persist: false, local: false, userEdit: false });
  });

  it('registers text origins both before and after UndoManager attach', () => {
    const registry = createOriginRegistry();
    const earlyPluginKey = { plugin: 'tiptap-early' };
    const latePluginKey = { plugin: 'tiptap-late' };

    registry.registerText(earlyPluginKey);
    registry.registerText(earlyPluginKey); // idempotent
    expect(registry.isTextOrigin(earlyPluginKey)).toBe(true);
    expect(registry.classify(earlyPluginKey)).toBe('text');

    const doc = new Y.Doc();
    const map = doc.getMap('items');
    const um = new Y.UndoManager([map], { trackedOrigins: new Set([LOCAL_ORIGIN]) });

    const detach = registry.attach(um);
    expect(um.trackedOrigins.has(earlyPluginKey)).toBe(true);

    // Late registration after attach (lazy-loaded text chunk in B5)
    registry.registerText(latePluginKey);
    expect(um.trackedOrigins.has(latePluginKey)).toBe(true);
    expect(registry.classify(um)).toBe('local');

    // UndoManager tracks transactions using the late-registered text origin
    doc.transact(() => {
      map.set('k1', 'v1');
    }, latePluginKey);
    expect(um.undoStack.length).toBe(1);

    detach();
    detach(); // idempotent

    const postDetachKey = { plugin: 'after-detach' };
    registry.registerText(postDetachKey);
    expect(um.trackedOrigins.has(postDetachKey)).toBe(false);

    um.destroy();
    doc.destroy();
  });
});

describe('D9: unknown transaction origins default to local durable userEdit', () => {
  it('classifies null, undefined, numbers, symbols, and unregistered objects as local', () => {
    const registry = createOriginRegistry();
    const samples: unknown[] = [
      undefined,
      null,
      '',
      'custom-unregistered',
      42,
      Symbol('x'),
      { custom: true },
    ];
    for (const origin of samples) {
      const kind = registry.classify(origin);
      expect(kind).toBe('local');
      expect(originPolicy(kind)).toEqual({
        persist: true,
        local: true,
        userEdit: true,
      });
    }
  });
});

describe('model/order', () => {
  it('handles equal, inverted, corrupt, and ASCII boundary keys without throwing', () => {
    const first = orderBetween(null, null);
    expect(isValidOrderKey(first)).toBe(true);

    // Equal keys (concurrent inserts that produced identical keys)
    const betweenEqual = orderBetween('a0', 'a0');
    expect(isValidOrderKey(betweenEqual)).toBe(true);
    expect(betweenEqual > 'a0').toBe(true);

    const manyEqual = ordersBetween('a0', 'a0', 4);
    expect(manyEqual).toHaveLength(4);
    for (let i = 0; i < manyEqual.length; i++) {
      const cur = manyEqual[i];
      expect(isValidOrderKey(cur)).toBe(true);
      if (i > 0) {
        const prev = manyEqual[i - 1];
        expect(prev !== undefined && cur !== undefined && prev < cur).toBe(true);
      }
    }

    // Inverted keys (a > b) with n >= 2 must be strictly ascending!
    const inverted = ordersBetween('a5', 'a0', 5);
    expect(inverted).toHaveLength(5);
    for (let i = 0; i < inverted.length; i++) {
      const cur = inverted[i];
      expect(cur !== undefined && cur > 'a0' && cur < 'a5').toBe(true);
      if (i > 0) {
        const prev = inverted[i - 1];
        expect(prev !== undefined && cur !== undefined && prev < cur).toBe(true);
      }
    }

    // Corrupt / untrusted keys degrade safely instead of throwing
    expect(isValidOrderKey('')).toBe(false);
    expect(isValidOrderKey('a00')).toBe(false); // trailing zero banned in fractional-indexing
    expect(isValidOrderKey('!bad!')).toBe(false);
    expect(isValidOrderKey(orderBetween('!bad!', 'a00'))).toBe(true);
    expect(ordersBetween('a0', 'a1', 0)).toEqual([]);
    expect(ordersBetween('a0', 'a1', -3)).toEqual([]);
    expect(ordersBetween('a0', 'a1', Number.NaN)).toEqual([]);

    // ASCII code-unit ordering ('Z' < 'a')
    expect(compareOrderAndId('Zz', 'id2', 'a0', 'id1')).toBe(-1);
    expect(compareOrderAndId('a0', 'id1', 'a0', 'id2')).toBe(-1);
    expect(compareOrderAndId('a0', 'id1', 'a0', 'id1')).toBe(0);
  });

  it('property: orderBetween and ordersBetween never throw on arbitrary strings and return sorted valid keys', () => {
    const boundArb = fc.oneof(
      fc.constant(null),
      fc.constant(undefined),
      fc.constantFrom('a0', 'a1', 'Zz', 'Zy', 'b00', 'A000000000000000000000000001'),
      fc.string({ maxLength: 12 }),
    );

    fc.assert(
      fc.property(boundArb, boundArb, fc.integer({ min: 1, max: 8 }), (a, b, n) => {
        const single = orderBetween(a, b);
        expect(isValidOrderKey(single)).toBe(true);

        const batch = ordersBetween(a, b, n);
        expect(batch).toHaveLength(n);
        for (let i = 0; i < batch.length; i++) {
          const item = batch[i];
          expect(isValidOrderKey(item)).toBe(true);
          if (i > 0) {
            const prev = batch[i - 1];
            expect(prev !== undefined && item !== undefined && prev < item).toBe(true);
          }
        }
      }),
      { numRuns: 150 },
    );

    // Regression replay for fast-check seed 1645106707 (non-BASE62 characters matching head length)
    expect(isValidOrderKey('W   {')).toBe(false);
    const regBatch = ordersBetween('a0', 'W   {', 2);
    expect(regBatch).toHaveLength(2);
    expect(
      regBatch[0] !== undefined && regBatch[1] !== undefined && regBatch[0] < regBatch[1],
    ).toBe(true);
  });

  it('property: concurrent inserts between arbitrary positions maintain strict total order', () => {
    fc.assert(
      fc.property(fc.array(fc.nat({ max: 50 }), { minLength: 1, maxLength: 40 }), (picks) => {
        const list: { order: string; id: string }[] = [];
        let idSeq = 0;
        for (const rawPick of picks) {
          const idx = list.length === 0 ? 0 : rawPick % (list.length + 1);
          const left = idx > 0 ? (list[idx - 1]?.order ?? null) : null;
          const right = idx < list.length ? (list[idx]?.order ?? null) : null;
          const order = orderBetween(left, right);
          list.push({ order, id: `id-${String(idSeq++)}` });
          list.sort((x, y) => compareOrderAndId(x.order, x.id, y.order, y.id));
        }

        for (let i = 1; i < list.length; i++) {
          const prev = list[i - 1];
          const cur = list[i];
          expect(
            prev !== undefined &&
              cur !== undefined &&
              compareOrderAndId(prev.order, prev.id, cur.order, cur.id) < 0,
          ).toBe(true);
        }
      }),
      { numRuns: 80 },
    );
  });
});

describe('model/trash', () => {
  it('partitions active, trashed, valid-purged, and void-marker states and enforces 30d retention', () => {
    expect(TRASH_RETENTION_MS).toBe(30 * 24 * 60 * 60 * 1000);

    const active = {};
    expect(isTrashed(active)).toBe(false);
    expect(isPurgeValid(active)).toBe(false);
    expect(isVoidMarker(active)).toBe(false);

    const t1: HlcTimestamp = { ms: 1_000_000, counter: 0 };
    const t2: HlcTimestamp = { ms: 2_000_000, counter: 1 };

    const trashed = { deletedAt: t1 };
    expect(isTrashed(trashed)).toBe(true);
    expect(isPurgeValid(trashed)).toBe(false);
    expect(isVoidMarker(trashed)).toBe(false);

    // 29d 23h 59m 59.999s -> not expired
    expect(isTrashExpired(trashed, t1.ms + TRASH_RETENTION_MS - 1)).toBe(false);
    // 30d exact -> expired
    expect(isTrashExpired(trashed, t1.ms + TRASH_RETENTION_MS)).toBe(true);
    // Future-dated deletedAt -> never expires early (A4 F13)
    const futureTrashed = { deletedAt: { ms: 900_000_000_000, counter: 0 } };
    expect(isTrashExpired(futureTrashed, 100_000_000_000)).toBe(false);

    // Valid purge marker (deletedAt === purgeOf)
    const purged = { deletedAt: t1, purgedAt: t2, purgeOf: { ms: 1_000_000, counter: 0 } };
    expect(isPurgeValid(purged)).toBe(true);
    expect(isTrashed(purged)).toBe(false);
    expect(isVoidMarker(purged)).toBe(false);
    expect(isTrashExpired(purged, t1.ms + TRASH_RETENTION_MS * 2)).toBe(false);

    // Void marker: restored after purge (deletedAt cleared)
    const restoredVoid = { purgedAt: t2, purgeOf: t1 };
    expect(isPurgeValid(restoredVoid)).toBe(false);
    expect(isTrashed(restoredVoid)).toBe(false);
    expect(isVoidMarker(restoredVoid)).toBe(true);

    // Void marker: re-trashed with a newer deletedAt !== purgeOf
    const retrashedVoid = { deletedAt: t2, purgedAt: t2, purgeOf: t1 };
    expect(isPurgeValid(retrashedVoid)).toBe(false);
    expect(isTrashed(retrashedVoid)).toBe(true);
    expect(isVoidMarker(retrashedVoid)).toBe(true);
  });
});

describe('D4: newer schema marks doc read-only and blocks writes', () => {
  it('leaves completely empty docs untouched and flags newer or invalid schema as readOnly', () => {
    const emptyDoc = new Y.Doc({ guid: 'lib' });
    let updates = 0;
    emptyDoc.on('updateV2', () => {
      updates += 1;
    });
    expect(runMigrations(emptyDoc, 'lib')).toEqual({
      status: 'empty',
      schema: CURRENT_SCHEMA.lib,
      readOnly: false,
    });
    expect(updates).toBe(0);
    emptyDoc.destroy();

    // Newer schema doc (v99)
    const futureDoc = new Y.Doc({ guid: 'lib' });
    futureDoc.getMap('meta').set('schema', 99);
    futureDoc.getMap('notebooks').set('nb-future', new Y.Map([['title', 'Future Note']]));

    let futureMutations = 0;
    futureDoc.on('updateV2', () => {
      futureMutations += 1;
    });
    const res = runMigrations(futureDoc, 'lib');
    expect(res).toEqual({
      status: 'newer-schema',
      schema: 99,
      targetSchema: 1,
      readOnly: true,
    });
    expect(futureMutations).toBe(0);

    // Accessor refuses writes with ReadOnlyDocError before mutating the Y.Doc
    const clock = createFakeClock(10_000);
    const ctx: ModelContext = {
      origins: createOriginRegistry(),
      hlc: createHlc({ clock }),
      clock,
      ids: createIdFactory(),
      deviceId: 'dev-a',
      isReadOnly: (id) => id === 'lib',
    };
    const lib = libraryOf(futureDoc, ctx);
    expect(lib.notebooks.get('nb-future')?.title).toBe('Future Note');
    expect(() => lib.notebooks.create({ title: 'Blocked' })).toThrow(ReadOnlyDocError);
    expect(futureMutations).toBe(0);

    futureDoc.destroy();
  });

  it('property: convergent v1 -> v2 migration across independent replicas produces identical state', () => {
    const migrations: MigrationsMap = {
      lib: {
        targetSchema: 2,
        steps: {
          1: (doc) => {
            const nbs = doc.getMap<unknown>('notebooks');
            nbs.forEach((raw) => {
              if (raw instanceof Y.Map) {
                const m = raw as Y.Map<unknown>;
                if (!m.has('migratedFlag')) {
                  m.set('migratedFlag', true);
                }
              }
            });
          },
        },
      },
    };

    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 1, maxLength: 12 }), { minLength: 1, maxLength: 5 }),
        fc.boolean(),
        (titles, reverseSync) => {
          const base = new Y.Doc({ guid: 'lib' });
          base.clientID = 10;
          base.transact(() => {
            base.getMap('meta').set('schema', 1);
            const nbs = base.getMap('notebooks');
            titles.forEach((title, idx) => {
              const m = new Y.Map<unknown>();
              m.set('title', title);
              m.set('order', `a${String(idx)}`);
              nbs.set(`nb-${String(idx)}`, m);
            });
          });
          const v1Snapshot = Y.encodeStateAsUpdateV2(base);
          base.destroy();

          const repA = new Y.Doc({ guid: 'lib' });
          repA.clientID = 101;
          Y.applyUpdateV2(repA, v1Snapshot, LOAD_ORIGIN);

          const repB = new Y.Doc({ guid: 'lib' });
          repB.clientID = 202;
          Y.applyUpdateV2(repB, v1Snapshot, LOAD_ORIGIN);

          const migA = runMigrations(repA, 'lib', migrations);
          const migB = runMigrations(repB, 'lib', migrations);
          expect(migA.status).toBe('migrated');
          expect(migB.status).toBe('migrated');

          const uA = Y.encodeStateAsUpdateV2(repA);
          const uB = Y.encodeStateAsUpdateV2(repB);

          if (reverseSync) {
            Y.applyUpdateV2(repB, uA, REMOTE_ORIGIN);
            Y.applyUpdateV2(repA, uB, REMOTE_ORIGIN);
          } else {
            Y.applyUpdateV2(repA, uB, REMOTE_ORIGIN);
            Y.applyUpdateV2(repB, uA, REMOTE_ORIGIN);
          }

          expect(repA.getMap('meta').get('schema')).toBe(2);
          expect(repB.getMap('meta').get('schema')).toBe(2);
          expect(repA.getMap('notebooks').toJSON()).toEqual(repB.getMap('notebooks').toJSON());

          repA.destroy();
          repB.destroy();
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe('model/seed', () => {
  it('reserves only the B13 Welcome seed client id and builds deterministic byte-identical SeedBundles', () => {
    expect([...RESERVED_CLIENT_IDS]).toEqual([WELCOME_SEED_CLIENT_ID]);
    expect(isReservedClientId(1)).toBe(false);
    expect(isReservedClientId(77, new Set([77]))).toBe(true);

    const buildOnce = () =>
      buildSeedBundle({
        id: 'test-bundle-v1',
        clientId: 4242,
        populate(openDoc) {
          const pg = openDoc('pg:p1');
          pg.getMap('meta').set('schema', 1);
          const lib = openDoc('lib');
          lib.getMap('meta').set('schema', 1);
        },
      });

    const b1 = buildOnce();
    const b2 = buildOnce();

    expect(b1.updates.map((u) => u.docId)).toEqual(['lib', 'pg:p1']);
    expect(b1.updates).toEqual(b2.updates);

    expect(() =>
      buildSeedBundle({
        id: 'bad',
        clientId: 0,
        populate: () => undefined,
      }),
    ).toThrow(RangeError);
  });
});
