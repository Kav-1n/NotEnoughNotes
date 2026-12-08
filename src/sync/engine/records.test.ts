import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { CURRENT_SCHEMA } from '@/model';
import {
  advanceSV,
  blockingSchema,
  decodeSV,
  type DocProblem,
  EMPTY_FOLDERS,
  encodeProblem,
  encodeSV,
  FOLDER_KEYS,
  hasProblem,
  maxSV,
  NO_PROBLEM,
  readFolders,
  readIdPool,
  readNumber,
  readPendingSnap,
  readProblem,
  readStringSet,
} from './records';

/**
 * The engine's bookkeeping helpers (ADR-0004 §6–§8): state-vector arithmetic with the contiguity
 * rule, and the readers that validate every structured value read back from IndexedDB (values
 * there are `unknown`, so a malformed or older record must degrade to "nothing", never throw).
 */

const CLIENT = 7;

/** A text doc whose updates come from one client, so struct clocks are predictable. */
function textDoc(): { readonly doc: Y.Doc; readonly insert: (text: string) => Uint8Array } {
  const doc = new Y.Doc();
  doc.clientID = CLIENT;
  const text = doc.getText('t');
  return {
    doc,
    insert: (value) => {
      const before = Y.encodeStateVector(doc);
      text.insert(text.length, value);
      return Y.encodeStateAsUpdateV2(doc, before);
    },
  };
}

describe('state vectors', () => {
  it('decodes empty and malformed vectors as empty and takes the per-client maximum', () => {
    expect(decodeSV(new Uint8Array(0)).size).toBe(0);
    expect(decodeSV(new Uint8Array([0xff, 0xff, 0xff])).size).toBe(0);
    const a = encodeSV(
      new Map([
        [1, 5],
        [2, 3],
      ]),
    );
    const b = encodeSV(
      new Map([
        [2, 7],
        [3, 1],
      ]),
    );
    expect(decodeSV(maxSV(a, b))).toEqual(
      new Map([
        [1, 5],
        [2, 7],
        [3, 1],
      ]),
    );
    expect(decodeSV(maxSV(b, new Uint8Array(0)))).toEqual(decodeSV(b));
  });

  it('advances only across contiguous structs and never claims a gap (contiguity rule)', () => {
    const { doc, insert } = textDoc();
    try {
      const first = insert('ab'); // clocks 0-1
      const second = insert('cd'); // clocks 2-3
      const third = insert('ef'); // clocks 4-5
      const empty = new Uint8Array(0);

      // An update that starts above the current clock is a gap: nothing advances.
      expect(decodeSV(advanceSV(empty, second)).has(CLIENT)).toBe(false);
      const afterFirst = advanceSV(empty, first);
      expect(decodeSV(afterFirst).get(CLIENT)).toBe(2);
      expect(decodeSV(advanceSV(afterFirst, second)).get(CLIENT)).toBe(4);
      // A merged update missing the middle stops at the gap.
      expect(decodeSV(advanceSV(empty, Y.mergeUpdatesV2([first, third]))).get(CLIENT)).toBe(2);
      // An update entirely below the vector never moves it back.
      const ahead = encodeSV(new Map([[CLIENT, 6]]));
      expect(decodeSV(advanceSV(ahead, first)).get(CLIENT)).toBe(6);
      // Other clients in the vector are kept.
      const mixed = encodeSV(new Map([[99, 3]]));
      expect(decodeSV(advanceSV(mixed, first))).toEqual(
        new Map([
          [99, 3],
          [CLIENT, 2],
        ]),
      );
    } finally {
      doc.destroy();
    }
  });
});

describe('SyncRecord.problem', () => {
  it('reads only version 1 records and drops malformed entries', () => {
    expect(readProblem(undefined)).toBe(NO_PROBLEM);
    expect(readProblem([])).toBe(NO_PROBLEM);
    expect(readProblem({ v: 2, newerSchema: 3 })).toBe(NO_PROBLEM);
    expect(readProblem({ v: 1 })).toEqual(NO_PROBLEM);
    expect(
      readProblem({
        v: 1,
        quarantined: [
          { fileId: 'f1', reason: 'sha', at: 5 },
          { fileId: 'f2', reason: 'sha' },
          { fileId: 3, reason: 'sha', at: 1 },
          'junk',
          null,
        ],
        unsupported: [
          { fileId: 'f3', reason: 'kind', app: '1.0.0' },
          { fileId: 'f4', reason: 'kind', app: 7 },
          { fileId: 'f5', app: '1.0.0' },
        ],
        newerSchema: 3,
      }),
    ).toEqual({
      quarantined: [{ fileId: 'f1', reason: 'sha', at: 5 }],
      unsupported: [{ fileId: 'f3', reason: 'kind', app: '1.0.0' }],
      newerSchema: 3,
    });
    expect(readProblem({ v: 1, quarantined: 'f1', newerSchema: 2.5 })).toEqual(NO_PROBLEM);
    expect(readProblem({ v: 1, unsupported: {}, newerSchema: '3' })).toEqual(NO_PROBLEM);
  });

  it('encodes nothing for no problem and round-trips each kind of problem', () => {
    expect(encodeProblem(NO_PROBLEM)).toBeUndefined();
    expect(hasProblem(NO_PROBLEM)).toBe(false);
    const quarantined: DocProblem = {
      quarantined: [{ fileId: 'f1', reason: 'sha', at: 5 }],
      unsupported: [],
      newerSchema: null,
    };
    const unsupported: DocProblem = {
      quarantined: [],
      unsupported: [{ fileId: 'f3', reason: 'kind', app: '1.0.0' }],
      newerSchema: null,
    };
    const newer: DocProblem = { quarantined: [], unsupported: [], newerSchema: 4 };
    for (const problem of [quarantined, unsupported, newer]) {
      expect(hasProblem(problem)).toBe(true);
      expect(readProblem(encodeProblem(problem))).toEqual(problem);
    }
    expect(encodeProblem(quarantined)).not.toHaveProperty('newerSchema');
    expect(encodeProblem(newer)).toEqual({
      v: 1,
      quarantined: [],
      unsupported: [],
      newerSchema: 4,
    });
  });

  it('blocks uploads only for a newer schema than this build reads (B11-fix ruling 13)', () => {
    const newer = (newerSchema: number | null): DocProblem => ({
      quarantined: [],
      unsupported: [],
      newerSchema,
    });
    expect(blockingSchema('pg:p1', newer(null))).toBeNull();
    expect(blockingSchema('pg:p1', newer(CURRENT_SCHEMA.pg + 1))).toBe(CURRENT_SCHEMA.pg + 1);
    expect(blockingSchema('nb:n1', newer(CURRENT_SCHEMA.nb + 3))).toBe(CURRENT_SCHEMA.nb + 3);
    expect(blockingSchema('lib', newer(CURRENT_SCHEMA.lib + 1))).toBe(CURRENT_SCHEMA.lib + 1);
    // After an app update this build reads the recorded schema: the doc is writable again.
    expect(blockingSchema('pg:p1', newer(CURRENT_SCHEMA.pg))).toBeNull();
    expect(blockingSchema('prefs', newer(CURRENT_SCHEMA.prefs))).toBeNull();
    // Not a doc id: nothing to block here (uploads check the id first).
    expect(blockingSchema('pg:', newer(9))).toBeNull();
  });
});

describe('SyncRecord.pendingSnap', () => {
  const valid = {
    fileId: 'snap-1',
    name: 'pg_a.dev.1.nensnap',
    bytes: new Uint8Array([1, 2]),
    sha: 'ab12',
    covers: ['log-1'],
    supersedes: [],
  };

  it('reads a valid record and defaults the optional fields', () => {
    expect(readPendingSnap(valid)).toEqual({
      ...valid,
      forceApply: false,
      opIdMax: 0,
      svAfter: new Uint8Array(0),
    });
    const full = { ...valid, forceApply: true, opIdMax: 9, svAfter: new Uint8Array([3]) };
    expect(readPendingSnap(full)).toEqual(full);
    expect(readPendingSnap({ ...valid, opIdMax: Number.NaN })?.opIdMax).toBe(0);
    expect(readPendingSnap({ ...valid, forceApply: 'yes', svAfter: [3] })).toEqual({
      ...valid,
      forceApply: false,
      opIdMax: 0,
      svAfter: new Uint8Array(0),
    });
  });

  it('rejects a record with a missing or mistyped required field', () => {
    expect(readPendingSnap(null)).toBeNull();
    expect(readPendingSnap('snap-1')).toBeNull();
    const broken: unknown[] = [
      { ...valid, fileId: 1 },
      { ...valid, name: undefined },
      { ...valid, bytes: [1, 2] },
      { ...valid, sha: null },
      { ...valid, covers: 'log-1' },
      { ...valid, covers: [1] },
      { ...valid, supersedes: undefined },
    ];
    for (const raw of broken) {
      expect(readPendingSnap(raw)).toBeNull();
    }
  });
});

describe("meta['sync.folders']", () => {
  const ids = Object.fromEntries(FOLDER_KEYS.map((key) => [key, `id-${key}`]));

  it('reads a complete record unchanged', () => {
    const raw = {
      rootId: 'root',
      ids,
      plan: { ...ids, root: 'root', readme: 'readme' },
      device: { fileId: 'dev', at: 5, app: '1.0.0', createdAt: 2 },
      reseed: ['pg:a', 'nb:b'],
    };
    expect(readFolders(raw)).toEqual(raw);
  });

  it('falls back field by field on malformed values', () => {
    expect(readFolders(undefined)).toBe(EMPTY_FOLDERS);
    expect(readFolders([])).toBe(EMPTY_FOLDERS);
    expect(readFolders({})).toEqual(EMPTY_FOLDERS);
    const { snap: _snap, ...partial } = ids;
    expect(
      readFolders({
        rootId: 7,
        ids: partial,
        plan: { ...ids, root: 'root' },
        device: { fileId: 'dev', at: 1 },
        reseed: [1],
      }),
    ).toEqual(EMPTY_FOLDERS);
    expect(readFolders({ ids: { ...ids, log: '' } }).ids).toBeNull();
    expect(readFolders({ ids: 'ids', plan: { root: 'root', readme: 'readme' } })).toEqual(
      EMPTY_FOLDERS,
    );
    // A device record written before `createdAt` existed reuses `at`.
    expect(readFolders({ device: { fileId: 'dev', at: 4, app: '1.0.0' } }).device).toEqual({
      fileId: 'dev',
      at: 4,
      app: '1.0.0',
      createdAt: 4,
    });
  });
});

describe('meta values', () => {
  it('reads id pools, numbers and string sets defensively', () => {
    expect(readIdPool(['a', '', 3, 'b', null])).toEqual(['a', 'b']);
    expect(readIdPool('a')).toEqual([]);
    expect(readNumber(5)).toBe(5);
    expect(readNumber(Number.POSITIVE_INFINITY)).toBeNull();
    expect(readNumber('5')).toBeNull();
    expect(readStringSet({ a: true, b: false, c: 'true' })).toEqual({ a: true });
    expect(readStringSet(['a'])).toEqual({});
    expect(readStringSet(null)).toEqual({});
  });
});
