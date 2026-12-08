import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { notebookDocId, pageDocId } from '@/model';
import type { BlobSyncState } from '@/storage';
import { installUnhandledRejectionGuard } from '@/test/data';
import { fcRuns } from '@/test/sync/arbitraries';
import { addImage, addStroke, createNotebook, createSimHarness } from '@/test/sync/devices';
import { POLL_ACTIVE_MS, POLL_IDLE_MS, SYNCED_POLL_INTERVALS } from '../config';
import { metaGet, metaPut } from './records';
import {
  computeState,
  decodeStatusMessage,
  decodeSyncNowMessage,
  encodeStatusMessage,
  IDLE_ACTIVITY,
  makeProblem,
  PROBLEM_ACTIONS,
  readLocalCounts,
  type StateInput,
  statusKey,
  type SyncNowAction,
  syncNowMessage,
} from './status';
import type {
  NotebookProblem,
  SyncActivityKind,
  SyncProblemCode,
  SyncState,
  SyncStatus,
} from './types';

/**
 * The status store's pure parts (ADR-0004 §14 as amended; B11 Deliverable 11 and Tests "status
 * precedence"): the six-state precedence, the problem → actions table, the `nen-sync-status`
 * message codec a follower trusts nothing of, and the local counts a leader computes.
 */

installUnhandledRejectionGuard();

const TEST_TIMEOUT = 120_000;
const NOW = 1_800_000_000_000;

const STATES: readonly SyncState[] = ['off', 'syncing', 'synced', 'offline', 'reconnect', 'error'];
const CODES: readonly SyncProblemCode[] = [
  'sync.folderTrashed',
  'sync.folderDeleted',
  'sync.driveFull',
  'sync.updateRequired',
  'sync.failing',
  'sync.missingPermission',
];
const KINDS: readonly SyncActivityKind[] = [
  'idle',
  'uploading',
  'downloading',
  'reconciling',
  'compacting',
];
const NOTEBOOK_CODES: readonly NotebookProblem['code'][] = [
  'quarantined',
  'notebookUpdateRequired',
  'readOnly',
];
const SYNC_NOW_ACTIONS: readonly SyncNowAction[] = [
  'sync',
  'repair',
  'retryNow',
  'restoreFolder',
  'useNewFolder',
];

const BASE: StateInput = {
  signedIn: true,
  problem: null,
  reconnect: false,
  offline: false,
  busy: false,
  pendingChanges: 0,
  pendingFiles: 0,
  lastPullAt: NOW - 1_000,
  now: NOW,
  pollMs: POLL_ACTIVE_MS,
};

/** §14 written out independently of `computeState`: the first rule that holds wins. */
function expectedState(input: StateInput): SyncState {
  const fresh =
    input.lastPullAt !== null &&
    input.now - input.lastPullAt <= SYNCED_POLL_INTERVALS * input.pollMs;
  const rules: readonly (readonly [boolean, SyncState])[] = [
    [!input.signedIn, 'off'],
    [input.problem !== null, 'error'],
    [input.reconnect, 'reconnect'],
    [input.offline, 'offline'],
    [input.busy || input.pendingChanges > 0 || input.pendingFiles > 0, 'syncing'],
    [!fresh, 'syncing'],
  ];
  return rules.find(([holds]) => holds)?.[1] ?? 'synced';
}

/** Every combination of the axes' values (the cartesian product). */
function combinations<T extends Record<string, readonly unknown[]>>(
  axes: T,
): { [K in keyof T]: T[K][number] }[] {
  let out: Record<string, unknown>[] = [{}];
  for (const [key, values] of Object.entries(axes)) {
    out = out.flatMap((partial) => values.map((value) => ({ ...partial, [key]: value })));
  }
  return out as { [K in keyof T]: T[K][number] }[];
}

function byNotebookThenCode(a: NotebookProblem, b: NotebookProblem): number {
  if (a.notebookId !== b.notebookId) {
    return a.notebookId < b.notebookId ? -1 : 1;
  }
  return NOTEBOOK_CODES.indexOf(a.code) - NOTEBOOK_CODES.indexOf(b.code);
}

const STATUS: SyncStatus = {
  state: 'error',
  account: { email: 'private.person@example.com' },
  lastSyncAt: NOW - 60_000,
  leader: true,
  pendingChanges: 3,
  pendingFiles: 1,
  activity: { kind: 'uploading', done: 1, total: 4 },
  problem: makeProblem('sync.folderTrashed', NOW - 30_000),
  problems: [
    { notebookId: 'nb-1', code: 'quarantined' },
    { notebookId: 'nb-2', code: 'readOnly' },
  ],
};

/** A channel message as the receiving tab sees it (BroadcastChannel structured-clones). */
function received(status: SyncStatus = STATUS, at = NOW): Record<string, unknown> {
  return structuredClone(encodeStatusMessage(status, at)) as unknown as Record<string, unknown>;
}

function without(message: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(message).filter(([name]) => name !== key));
}

const statusArb: fc.Arbitrary<SyncStatus> = fc.record({
  state: fc.constantFrom(...STATES),
  account: fc.option(fc.record({ email: fc.string({ maxLength: 40 }) }), { nil: null }),
  lastSyncAt: fc.option(fc.nat(), { nil: null }),
  leader: fc.boolean(),
  pendingChanges: fc.nat(),
  pendingFiles: fc.nat(),
  activity: fc.record({ kind: fc.constantFrom(...KINDS), done: fc.nat(), total: fc.nat() }),
  problem: fc.option(
    fc.tuple(fc.constantFrom(...CODES), fc.nat()).map(([code, since]) => makeProblem(code, since)),
    { nil: null },
  ),
  problems: fc.array(
    fc.record({
      notebookId: fc.string({ minLength: 1, maxLength: 200 }),
      code: fc.constantFrom(...NOTEBOOK_CODES),
    }),
    { maxLength: 6 },
  ),
});

describe('status precedence (§14)', () => {
  it('follows off > error > reconnect > offline > syncing > synced for every combination', () => {
    const inputs = combinations({
      signedIn: [false, true],
      problem: [null, makeProblem('sync.failing', NOW - 5)],
      reconnect: [false, true],
      offline: [false, true],
      busy: [false, true],
      pendingChanges: [0, 2],
      pendingFiles: [0, 1],
      lastPullAt: [null, NOW - 1_000, NOW - 10 * POLL_IDLE_MS],
      pollMs: [POLL_ACTIVE_MS, POLL_IDLE_MS],
    });
    expect(inputs).toHaveLength(2 ** 8 * 3);
    const seen = new Set<SyncState>();
    for (const axes of inputs) {
      const input: StateInput = { ...axes, now: NOW };
      const state = computeState(input);
      expect(STATES).toContain(state);
      expect(state).toBe(expectedState(input));
      seen.add(state);
    }
    expect([...seen].sort()).toEqual([...STATES].sort());
  });

  it('is off whenever signed out, even with a problem, a reconnect or offline', () => {
    expect(
      computeState({
        ...BASE,
        signedIn: false,
        problem: makeProblem('sync.missingPermission', NOW),
        reconnect: true,
        offline: true,
        busy: true,
        pendingChanges: 5,
      }),
    ).toBe('off');
  });

  it('is synced up to two poll intervals after the last pull, inclusive, then syncing', () => {
    for (const pollMs of [POLL_ACTIVE_MS, POLL_IDLE_MS]) {
      const window = SYNCED_POLL_INTERVALS * pollMs;
      expect(computeState({ ...BASE, pollMs, lastPullAt: NOW })).toBe('synced');
      expect(computeState({ ...BASE, pollMs, lastPullAt: NOW - window })).toBe('synced');
      expect(computeState({ ...BASE, pollMs, lastPullAt: NOW - window - 1 })).toBe('syncing');
    }
    expect(computeState({ ...BASE, lastPullAt: null })).toBe('syncing');
    expect(SYNCED_POLL_INTERVALS * POLL_ACTIVE_MS).toBe(30_000);
  });

  it('is syncing while busy or with anything pending, however fresh the last pull', () => {
    expect(computeState({ ...BASE, busy: true })).toBe('syncing');
    expect(computeState({ ...BASE, pendingChanges: 1 })).toBe('syncing');
    expect(computeState({ ...BASE, pendingFiles: 1 })).toBe('syncing');
  });

  it('never yields a seventh state, whatever the numbers (fast-check)', () => {
    fc.assert(
      fc.property(
        fc.record({
          signedIn: fc.boolean(),
          problem: fc.option(
            fc.constantFrom(...CODES).map((code) => makeProblem(code, 0)),
            { nil: null },
          ),
          reconnect: fc.boolean(),
          offline: fc.boolean(),
          busy: fc.boolean(),
          pendingChanges: fc.integer(),
          pendingFiles: fc.integer(),
          lastPullAt: fc.option(fc.double(), { nil: null }),
          now: fc.double(),
          pollMs: fc.double(),
        }),
        (input) => {
          const state = computeState(input);
          expect(STATES).toContain(state);
          expect(state).toBe(expectedState(input));
        },
      ),
      { numRuns: fcRuns(500), seed: 1401 },
    );
  });
});

describe('problem actions', () => {
  it('maps each problem code to the actions of the B11 table', () => {
    expect(PROBLEM_ACTIONS).toEqual({
      'sync.folderTrashed': ['restoreFolder', 'useNewFolder'],
      'sync.folderDeleted': ['useNewFolder'],
      'sync.driveFull': ['retryNow'],
      'sync.updateRequired': [],
      'sync.failing': ['retryNow'],
      'sync.missingPermission': ['signIn'],
    });
    expect(Object.keys(PROBLEM_ACTIONS).sort()).toEqual([...CODES].sort());
  });

  it('builds every problem with the actions of its code', () => {
    for (const code of CODES) {
      expect(makeProblem(code, 7)).toEqual({ code, actions: PROBLEM_ACTIONS[code], since: 7 });
    }
  });
});

describe('nen-sync-status messages', () => {
  it('carry codes, counts and timestamps only: no account and no leader flag', () => {
    const message = encodeStatusMessage(STATUS, NOW);
    expect(message).toEqual({
      type: 'status',
      v: 1,
      state: 'error',
      lastSyncAt: NOW - 60_000,
      pendingChanges: 3,
      pendingFiles: 1,
      activity: { kind: 'uploading', done: 1, total: 4 },
      problem: {
        code: 'sync.folderTrashed',
        actions: ['restoreFolder', 'useNewFolder'],
        since: NOW - 30_000,
      },
      problems: [
        { notebookId: 'nb-1', code: 'quarantined' },
        { notebookId: 'nb-2', code: 'readOnly' },
      ],
      at: NOW,
    });
    expect(Object.keys(message)).not.toContain('account');
    expect(Object.keys(message)).not.toContain('leader');
    expect(JSON.stringify(message)).not.toContain('private.person');
  });

  it('do not share arrays with the status they were built from', () => {
    const message = encodeStatusMessage(STATUS, NOW);
    expect(message.problems).not.toBe(STATUS.problems);
    expect(message.problem?.actions).not.toBe(STATUS.problem?.actions);
    expect(message.activity).not.toBe(STATUS.activity);
  });

  it('round-trip through structured cloning, with and without a problem', () => {
    expect(decodeStatusMessage(received())).toEqual(encodeStatusMessage(STATUS, NOW));
    const quiet: SyncStatus = {
      ...STATUS,
      state: 'synced',
      lastSyncAt: null,
      pendingChanges: 0,
      pendingFiles: 0,
      activity: IDLE_ACTIVITY,
      problem: null,
      problems: [],
    };
    expect(decodeStatusMessage(received(quiet, 0))).toEqual(encodeStatusMessage(quiet, 0));
  });

  it('round-trip for any status (fast-check)', () => {
    fc.assert(
      fc.property(statusArb, fc.nat(), (status, at) => {
        const message = encodeStatusMessage(status, at);
        expect(decodeStatusMessage(structuredClone(message))).toEqual(message);
      }),
      { numRuns: fcRuns(300), seed: 1402 },
    );
  });

  it('take problem actions from the table and drop every unknown field', () => {
    const decoded = decodeStatusMessage({
      ...received(),
      problem: { code: 'sync.updateRequired', actions: ['retryNow', 'signIn'], since: 5 },
      account: { email: 'someone@example.com' },
      leader: true,
      token: 'tok_secret',
      problems: [{ notebookId: 'nb-1', code: 'readOnly', title: 'Secret title' }],
    });
    expect(decoded?.problem).toEqual({ code: 'sync.updateRequired', actions: [], since: 5 });
    expect(decoded?.problems).toEqual([{ notebookId: 'nb-1', code: 'readOnly' }]);
    expect(Object.keys(decoded ?? {}).sort()).toEqual(
      Object.keys(encodeStatusMessage(STATUS, NOW)).sort(),
    );
    expect(JSON.stringify(decoded)).not.toMatch(/tok_|someone@|Secret title/);
  });

  it('accept the boundary values', () => {
    const edge = decodeStatusMessage({
      ...received(),
      lastSyncAt: 0,
      pendingChanges: 0,
      pendingFiles: Number.MAX_SAFE_INTEGER,
      at: 0,
      problems: [{ notebookId: 'n'.repeat(200), code: 'notebookUpdateRequired' }],
    });
    expect(edge?.problems[0]?.notebookId).toHaveLength(200);
    expect(edge?.pendingFiles).toBe(Number.MAX_SAFE_INTEGER);
  });

  const malformed: readonly (readonly [string, (m: Record<string, unknown>) => unknown])[] = [
    ['a string body', () => 'status'],
    ['a null body', () => null],
    ['an array body', (m) => [m]],
    ['another type', (m) => ({ ...m, type: 'syncNow' })],
    ['another version', (m) => ({ ...m, v: 2 })],
    ['a string version', (m) => ({ ...m, v: '1' })],
    ['a seventh state', (m) => ({ ...m, state: 'paused' })],
    ['a missing state', (m) => without(m, 'state')],
    ['a negative count', (m) => ({ ...m, pendingChanges: -1 })],
    ['a fractional count', (m) => ({ ...m, pendingFiles: 1.5 })],
    ['a string count', (m) => ({ ...m, pendingChanges: '3' })],
    ['an unsafe count', (m) => ({ ...m, pendingChanges: 2 ** 53 })],
    ['a negative lastSyncAt', (m) => ({ ...m, lastSyncAt: -1 })],
    ['an infinite lastSyncAt', (m) => ({ ...m, lastSyncAt: Number.POSITIVE_INFINITY })],
    ['a missing lastSyncAt', (m) => without(m, 'lastSyncAt')],
    ['an unknown activity', (m) => ({ ...m, activity: { kind: 'printing', done: 0, total: 0 } })],
    [
      'a negative activity count',
      (m) => ({ ...m, activity: { kind: 'idle', done: -1, total: 0 } }),
    ],
    ['an activity without a total', (m) => ({ ...m, activity: { kind: 'idle', done: 0 } })],
    ['an activity array', (m) => ({ ...m, activity: [] })],
    ['a missing activity', (m) => without(m, 'activity')],
    [
      'a problem with an unknown code',
      (m) => ({ ...m, problem: { code: 'sync.unknown', actions: [], since: 1 } }),
    ],
    [
      'a problem with a bad since',
      (m) => ({ ...m, problem: { code: 'sync.failing', actions: [], since: 'yesterday' } }),
    ],
    [
      'a problem with a negative since',
      (m) => ({ ...m, problem: { code: 'sync.failing', actions: [], since: -1 } }),
    ],
    ['a problem that is a string', (m) => ({ ...m, problem: 'sync.failing' })],
    ['a missing problem', (m) => without(m, 'problem')],
    ['problems that are not an array', (m) => ({ ...m, problems: {} })],
    ['a missing problems list', (m) => without(m, 'problems')],
    [
      'a notebook problem with an empty id',
      (m) => ({ ...m, problems: [{ notebookId: '', code: 'readOnly' }] }),
    ],
    [
      'a notebook problem with a 201-character id',
      (m) => ({ ...m, problems: [{ notebookId: 'n'.repeat(201), code: 'readOnly' }] }),
    ],
    [
      'a notebook problem with a numeric id',
      (m) => ({ ...m, problems: [{ notebookId: 7, code: 'readOnly' }] }),
    ],
    [
      'a notebook problem with a sync code',
      (m) => ({ ...m, problems: [{ notebookId: 'nb', code: 'sync.failing' }] }),
    ],
    ['a notebook problem that is a string', (m) => ({ ...m, problems: ['nb'] })],
    ['a negative at', (m) => ({ ...m, at: -5 })],
    ['a NaN at', (m) => ({ ...m, at: Number.NaN })],
    ['a missing at', (m) => without(m, 'at')],
  ];

  it.each(malformed)('ignore a message with %s', (_label, mutate) => {
    expect(decodeStatusMessage(mutate(received()))).toBeNull();
  });

  it('never throw on arbitrary input (fast-check)', () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        const status = decodeStatusMessage(value);
        const request = decodeSyncNowMessage(value);
        expect(status === null || STATES.includes(status.state)).toBe(true);
        expect(request === null || SYNC_NOW_ACTIONS.includes(request.action)).toBe(true);
      }),
      { numRuns: fcRuns(300), seed: 1403 },
    );
  });

  it('decode to a stable message or nothing when any field is replaced (fast-check)', () => {
    const valid = received();
    fc.assert(
      fc.property(fc.constantFrom(...Object.keys(valid)), fc.anything(), (key, value) => {
        const decoded = decodeStatusMessage({ ...valid, [key]: value });
        if (decoded !== null) {
          expect(STATES).toContain(decoded.state);
          expect(decodeStatusMessage(structuredClone(decoded))).toEqual(decoded);
        }
      }),
      { numRuns: fcRuns(400), seed: 1404 },
    );
  });
});

describe('syncNow requests', () => {
  it.each(SYNC_NOW_ACTIONS)('accept %s', (action) => {
    expect(decodeSyncNowMessage({ type: 'syncNow', v: 1, action })).toEqual(syncNowMessage(action));
  });

  it('reject anything else, including the actions only the asking tab may run', () => {
    const rejected: unknown[] = [
      null,
      undefined,
      'syncNow',
      [{ type: 'syncNow', v: 1, action: 'sync' }],
      { type: 'syncNow', v: 2, action: 'sync' },
      { type: 'syncNow', v: '1', action: 'sync' },
      { type: 'status', v: 1, action: 'sync' },
      { type: 'syncNow', v: 1 },
      { type: 'syncNow', v: 1, action: 'adoptAccount' },
      { type: 'syncNow', v: 1, action: 'signIn' },
      { type: 'syncNow', v: 1, action: 'SYNC' },
    ];
    for (const data of rejected) {
      expect(decodeSyncNowMessage(data)).toBeNull();
    }
  });

  it('drop extra fields', () => {
    expect(
      decodeSyncNowMessage({ type: 'syncNow', v: 1, action: 'retryNow', token: 'tok_x' }),
    ).toEqual({ type: 'syncNow', v: 1, action: 'retryNow' });
  });
});

describe('statusKey', () => {
  it('is equal for equal statuses and changes with every posted field, the account or the leader flag', () => {
    const key = statusKey(STATUS);
    expect(
      statusKey({
        ...STATUS,
        problems: STATUS.problems.map((p) => ({ ...p })),
        activity: { ...STATUS.activity },
      }),
    ).toBe(key);
    const variants: SyncStatus[] = [
      { ...STATUS, state: 'syncing' },
      { ...STATUS, account: null },
      { ...STATUS, account: { email: 'other@example.com' } },
      { ...STATUS, leader: false },
      { ...STATUS, lastSyncAt: null },
      { ...STATUS, pendingChanges: 4 },
      { ...STATUS, pendingFiles: 0 },
      { ...STATUS, activity: { kind: 'uploading', done: 2, total: 4 } },
      { ...STATUS, problem: makeProblem('sync.folderTrashed', NOW) },
      { ...STATUS, problem: null },
      { ...STATUS, problems: [] },
    ];
    const keys = new Set([key, ...variants.map((variant) => statusKey(variant))]);
    expect(keys.size).toBe(variants.length + 1);
  });
});

describe('local counts', () => {
  it(
    'count pending docs, re-seeds and files, and list each notebook problem once, in order',
    async () => {
      const { sim } = await createSimHarness({ devices: 1, seed: 1405, prefix: 'st-counts' });
      try {
        await sim.settle();
        const device = sim.device(0);
        const first = await createNotebook(device, 'First');
        const second = await createNotebook(device, 'Second');
        await sim.converge();
        const { ctx } = device.engine();
        const synced = await sim.drain(readLocalCounts(ctx), 'counts');
        expect(synced).toMatchObject({
          pendingChanges: 0,
          pendingFiles: 0,
          pendingBytes: 0,
          problems: [],
        });
        expect(typeof synced.lastPullAt).toBe('number');

        // Nothing may push or rewrite the planted records from here on.
        await sim.drain(device.engine().handle.engine.stop(), 'stop');
        await addStroke(device, second.pageId, 'stroke-1');
        await addImage(sim, device, second.notebookId, second.pageId, new Uint8Array([1, 2, 3]));
        const { store } = device.services();
        await sim.drain(
          store.tx(['sync', 'meta', 'blobSync'], 'readwrite', async (t) => {
            // Blob rows come from the engine's asset scan, which is stopped: plant one per state.
            const blobSync = t.objectStore('blobSync');
            const states = ['local', 'uploading', 'uploaded', 'remote', 'downloading', 'present'];
            for (const [i, state] of (states as BlobSyncState[]).entries()) {
              await blobSync.put(
                { state, owners: [second.notebookId], lazy: false, attempts: 0 },
                `sha-${String(i)}`,
              );
            }
            const sync = t.objectStore('sync');
            const plant = async (docId: string, problem: unknown): Promise<void> => {
              const record = await sync.get(docId);
              if (record === undefined) {
                throw new Error(`no sync record for ${docId}`);
              }
              await sync.put({ ...record, problem });
            };
            await plant(pageDocId(first.pageId), {
              v: 1,
              quarantined: [{ fileId: 'q1', reason: 'hash', at: 1 }],
              unsupported: [],
              newerSchema: 9,
            });
            await plant(notebookDocId(first.notebookId), {
              v: 1,
              quarantined: [{ fileId: 'q2', reason: 'hash', at: 2 }],
              unsupported: [{ fileId: 'u1', reason: 'kind', app: 'nen/9' }],
            });
            await plant('lib', { v: 1, quarantined: [], unsupported: [], newerSchema: 3 });
            const folders = (await metaGet(t, 'sync.folders')) as Record<string, unknown>;
            await metaPut(t, 'sync.folders', { ...folders, reseed: [pageDocId(first.pageId)] });
          }),
          'plant problems',
        );

        const counts = await sim.drain(readLocalCounts(ctx), 'counts');
        // The second notebook's page and notebook docs (local edits) and the first page (re-seed).
        expect(counts.pendingChanges).toBe(3);
        // Rows still `local` or `uploading`.
        expect(counts.pendingFiles).toBe(2);
        expect(counts.pendingBytes).toBeGreaterThan(0);
        expect(counts.lastPullAt).toBe(synced.lastPullAt);
        const expected: NotebookProblem[] = [
          { notebookId: first.notebookId, code: 'quarantined' },
          { notebookId: first.notebookId, code: 'notebookUpdateRequired' },
          { notebookId: first.notebookId, code: 'readOnly' },
          { notebookId: 'lib', code: 'readOnly' },
        ];
        expect(counts.problems).toEqual(expected.sort(byNotebookThenCode));
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});
