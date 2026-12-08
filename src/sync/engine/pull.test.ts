import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { sha256Hex } from '@/lib/sha256';
import { CURRENT_SCHEMA, type DocId, pageDocId, pageOf } from '@/model';
import { emptySyncRecord } from '@/storage';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import {
  addStroke,
  createNotebook,
  createSimHarness,
  readStrokes,
  strokeBytes,
} from '@/test/sync/devices';
import { buildAppProperties } from '../format/appProperties';
import { type ContainerHeader, encodeContainer } from '../format/container';
import { snapName } from '../format/names';

/**
 * Four-condition snapshot skipping (ADR-0004 §8, amended A4 F4). A device records a snapshot as
 * applied without applying it only when (1) `covers ∪ supersedes` is non-empty, (2) the header
 * lacks `forceApply`, (3) the device holds local state for the doc and (4) every listed id is
 * already in `sync[doc].applied`. Each test plants a foreign snapshot whose payload carries a
 * stroke device `a` does not have: a wrong skip loses that stroke, and a wrong apply shows up as an
 * `applyRemote` call and a moved state vector. The last test covers the bootstrap choice: newest
 * snapshot first, and a snapshot it supersedes is never downloaded.
 */

installUnhandledRejectionGuard();

const TEST_TIMEOUT = 60_000;
const FOREIGN_DEVICE = 'dev-foreign';
const HOUR = 3_600_000;

interface World {
  readonly sim: Simulator;
  readonly a: SimDevice;
  readonly notebookId: string;
  readonly pageId: string;
  readonly docId: DocId;
  /** `applyRemote` calls on device `a` for `docId` since the world was built. */
  readonly applies: (docId: string) => number;
  readonly next: { serial: number };
}

/** Device `a` holds a page with its own stroke and one from device `b`, all synced. */
async function createWorld(seed: number): Promise<World> {
  const { sim } = await createSimHarness({
    devices: 2,
    seed,
    prefix: `b11-skip-${String(seed)}`,
  });
  const a = sim.device(0);
  const b = sim.device(1);
  const { notebookId, pageId } = await createNotebook(a, 'Skipping');
  await addStroke(a, pageId, 'a1');
  await sim.converge();
  await addStroke(b, pageId, 'b1');
  await sim.converge();
  const spy = vi.spyOn(a.services().docStore, 'applyRemote');
  return {
    sim,
    a,
    notebookId,
    pageId,
    docId: pageDocId(pageId),
    applies: (docId) => spy.mock.calls.filter(([id]) => id === docId).length,
    next: { serial: 0 },
  };
}

async function disposeWorld(world: World): Promise<void> {
  vi.restoreAllMocks();
  await world.sim.dispose();
}

async function appliedIds(world: World, docId: DocId): Promise<readonly string[]> {
  const { store } = world.a.services();
  const record = await world.sim.drain(
    store.tx(['sync'], 'readonly', (t) => t.objectStore('sync').get(docId)),
    'read sync record',
  );
  return record?.applied ?? [];
}

async function stateVector(world: World, docId: DocId): Promise<Uint8Array> {
  return Y.encodeStateVectorFromUpdateV2(await world.a.state(docId));
}

async function strokeIds(world: World, pageId: string): Promise<string[]> {
  return [...(await readStrokes(world.a, pageId)).keys()].sort();
}

/** `base` (a page state, or nothing for a fresh page) plus one stroke, as another device holds it. */
function payloadWith(
  world: World,
  base: Uint8Array | null,
  pageId: string,
  strokeId: string,
): Uint8Array {
  const scratch = new Y.Doc();
  try {
    if (base !== null) {
      Y.applyUpdateV2(scratch, base);
    }
    const page = pageOf(scratch, world.a.services().model);
    if (base === null) {
      page.ensureMeta({ notebookId: world.notebookId, pageId });
    }
    page.setStroke(strokeId, strokeBytes(strokeId));
    return Y.encodeStateAsUpdateV2(scratch);
  } finally {
    scratch.destroy();
  }
}

interface PlantOptions {
  readonly docId: DocId;
  readonly payload: Uint8Array;
  readonly covers?: readonly string[];
  readonly supersedes?: readonly string[];
  readonly forceApply?: boolean;
  readonly createdTime?: number;
}

/** Plants a snapshot by a foreign device in the engine's `snap` folder; returns its file id. */
async function plantSnapshot(world: World, options: PlantOptions): Promise<string> {
  const { sim, a, notebookId } = world;
  const folder = a.engine().ctx.folders.ids?.snap;
  if (folder === undefined) {
    throw new Error('device a has no snap folder');
  }
  const header: ContainerHeader = {
    doc: options.docId,
    nb: notebookId,
    dev: FOREIGN_DEVICE,
    schema: CURRENT_SCHEMA.pg,
    at: { ms: sim.clock.now(), counter: 0 },
    app: 'planted-by-test',
    ...(options.covers !== undefined ? { covers: options.covers } : {}),
    ...(options.supersedes !== undefined ? { supersedes: options.supersedes } : {}),
    ...(options.forceApply !== undefined ? { forceApply: options.forceApply } : {}),
  };
  const bytes = await encodeContainer(header, options.payload, { kind: 'snap', codec: 'none' });
  const sha = await sha256Hex(bytes);
  world.next.serial += 1;
  return sim.drain(
    sim.drive.plant(sim.account.sub, {
      name: snapName(options.docId, FOREIGN_DEVICE, world.next.serial),
      parents: [folder],
      appProperties: buildAppProperties({
        k: 'snap',
        doc: options.docId,
        nb: notebookId,
        dev: FOREIGN_DEVICE,
        sha,
        sch: CURRENT_SCHEMA.pg,
      }),
      content: bytes,
      ...(options.createdTime !== undefined ? { createdTime: options.createdTime } : {}),
    }),
    'plant snapshot',
  );
}

function mediaReads(world: World, fileId: string): number {
  return world.sim.drive.requests.filter(
    (entry) => entry.route === 'getMedia' && entry.fileId === fileId,
  ).length;
}

describe('four-condition snapshot skipping (ADR-0004 §8)', () => {
  it(
    'records a snapshot as applied without touching the doc when all four conditions hold',
    async () => {
      const world = await createWorld(2301);
      try {
        const { a, docId, pageId } = world;
        const applied = await appliedIds(world, docId);
        // a's own log and b's log.
        expect(applied.length).toBeGreaterThanOrEqual(2);
        const before = await stateVector(world, docId);
        const payload = payloadWith(world, await a.state(docId), pageId, 'hidden');
        const snapId = await plantSnapshot(world, { docId, payload, covers: applied });
        await world.sim.sync(0);

        expect(await appliedIds(world, docId)).toContain(snapId);
        expect(world.applies(docId)).toBe(0);
        expect(await stateVector(world, docId)).toEqual(before);
        expect(await strokeIds(world, pageId)).toEqual(['a1', 'b1']);
      } finally {
        await disposeWorld(world);
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'skips a snapshot that lists only an applied snapshot in supersedes',
    async () => {
      const world = await createWorld(2303);
      try {
        const { a, docId, pageId } = world;
        const covered = payloadWith(world, await a.state(docId), pageId, 'hidden-1');
        const first = await plantSnapshot(world, {
          docId,
          payload: covered,
          covers: await appliedIds(world, docId),
        });
        await world.sim.sync(0);
        expect(await appliedIds(world, docId)).toContain(first);

        const before = await stateVector(world, docId);
        const payload = payloadWith(world, covered, pageId, 'hidden-2');
        const second = await plantSnapshot(world, { docId, payload, supersedes: [first] });
        await world.sim.sync(0);

        expect(await appliedIds(world, docId)).toContain(second);
        expect(world.applies(docId)).toBe(0);
        expect(await stateVector(world, docId)).toEqual(before);
        expect(await strokeIds(world, pageId)).toEqual(['a1', 'b1']);
      } finally {
        await disposeWorld(world);
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'applies a forceApply snapshot even when every listed id is applied (condition 2)',
    async () => {
      const world = await createWorld(2305);
      try {
        const { a, docId, pageId } = world;
        const applied = await appliedIds(world, docId);
        const payload = payloadWith(world, await a.state(docId), pageId, 'forced');
        const snapId = await plantSnapshot(world, {
          docId,
          payload,
          covers: applied,
          forceApply: true,
        });
        await world.sim.sync(0);

        expect(world.applies(docId)).toBe(1);
        expect(await appliedIds(world, docId)).toContain(snapId);
        expect(await strokeIds(world, pageId)).toEqual(['a1', 'b1', 'forced']);
      } finally {
        await disposeWorld(world);
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'applies a snapshot that lists an id the device has not applied (condition 4)',
    async () => {
      const world = await createWorld(2307);
      try {
        const { a, docId, pageId } = world;
        // An unknown id in covers...
        const logPayload = payloadWith(world, await a.state(docId), pageId, 'unseen-log');
        const first = await plantSnapshot(world, {
          docId,
          payload: logPayload,
          covers: [...(await appliedIds(world, docId)), 'never-seen-log'],
        });
        await world.sim.sync(0);
        expect(world.applies(docId)).toBe(1);
        expect(await strokeIds(world, pageId)).toEqual(['a1', 'b1', 'unseen-log']);
        // ...and the listed ids now count as applied, with the snapshot itself.
        const afterFirst = await appliedIds(world, docId);
        expect(afterFirst).toContain(first);
        expect(afterFirst).toContain('never-seen-log');

        // An unknown id in supersedes.
        const snapPayload = payloadWith(world, await a.state(docId), pageId, 'unseen-snap');
        await plantSnapshot(world, {
          docId,
          payload: snapPayload,
          covers: afterFirst,
          supersedes: ['never-seen-snap'],
        });
        await world.sim.sync(0);
        expect(world.applies(docId)).toBe(2);
        expect(await strokeIds(world, pageId)).toEqual(['a1', 'b1', 'unseen-log', 'unseen-snap']);
      } finally {
        await disposeWorld(world);
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'applies a snapshot with empty or missing covers and supersedes (condition 1)',
    async () => {
      const world = await createWorld(2309);
      try {
        const { a, docId, pageId } = world;
        const empty = payloadWith(world, await a.state(docId), pageId, 'empty-lists');
        const first = await plantSnapshot(world, {
          docId,
          payload: empty,
          covers: [],
          supersedes: [],
        });
        await world.sim.sync(0);
        expect(world.applies(docId)).toBe(1);
        expect(await appliedIds(world, docId)).toContain(first);

        const missing = payloadWith(world, await a.state(docId), pageId, 'no-lists');
        const second = await plantSnapshot(world, { docId, payload: missing });
        await world.sim.sync(0);
        expect(world.applies(docId)).toBe(2);
        expect(await appliedIds(world, docId)).toContain(second);
        expect(await strokeIds(world, pageId)).toEqual(['a1', 'b1', 'empty-lists', 'no-lists']);
      } finally {
        await disposeWorld(world);
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'applies a snapshot for a doc without local state even when its ids are recorded (condition 3)',
    async () => {
      const world = await createWorld(2311);
      try {
        const { a, sim } = world;
        const freshPageId = a.services().ids.newId();
        const freshDoc = pageDocId(freshPageId);
        // A sync record that claims `x1` without any stored state (`docs` or `ops`) behind it.
        const { store } = a.services();
        await sim.drain(
          store.tx(['sync'], 'readwrite', async (t) => {
            await t.objectStore('sync').put({ ...emptySyncRecord(freshDoc), applied: ['x1'] });
          }),
          'seed sync record',
        );
        const payload = payloadWith(world, null, freshPageId, 'orphan');
        const snapId = await plantSnapshot(world, { docId: freshDoc, payload, covers: ['x1'] });
        await world.sim.sync(0);

        expect(world.applies(freshDoc)).toBe(1);
        expect(await appliedIds(world, freshDoc)).toContain(snapId);
        expect(await strokeIds(world, freshPageId)).toEqual(['orphan']);
      } finally {
        await disposeWorld(world);
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'bootstraps from the newest snapshot and never downloads the one it supersedes',
    async () => {
      const world = await createWorld(2313);
      try {
        const { a, sim } = world;
        const freshPageId = a.services().ids.newId();
        const freshDoc = pageDocId(freshPageId);
        const oldPayload = payloadWith(world, null, freshPageId, 'old');
        const newPayload = payloadWith(world, oldPayload, freshPageId, 'new');
        const now = sim.clock.now();
        const oldSnap = await plantSnapshot(world, {
          docId: freshDoc,
          payload: oldPayload,
          covers: ['log-1'],
          createdTime: now - 2 * HOUR,
        });
        const newSnap = await plantSnapshot(world, {
          docId: freshDoc,
          payload: newPayload,
          covers: ['log-1', 'log-2'],
          supersedes: [oldSnap],
          createdTime: now - HOUR,
        });
        sim.drive.clearRequests();
        await world.sim.sync(0);

        expect(world.applies(freshDoc)).toBe(1);
        expect(mediaReads(world, newSnap)).toBe(1);
        expect(mediaReads(world, oldSnap)).toBe(0);
        expect([...(await appliedIds(world, freshDoc))].sort()).toEqual(
          [newSnap, oldSnap, 'log-1', 'log-2'].sort(),
        );
        expect(await strokeIds(world, freshPageId)).toEqual(['new', 'old']);
      } finally {
        await disposeWorld(world);
      }
    },
    TEST_TIMEOUT,
  );
});
