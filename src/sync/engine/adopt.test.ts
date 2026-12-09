import { describe, expect, it } from 'vitest';
import type { DocId } from '@/model';
import type { FakeDrive, FakeFileView } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import {
  addImage,
  addStroke,
  createNotebook,
  createSimHarness,
  type CreatedNotebook,
  readStrokes,
  strokeBytes,
} from '@/test/sync/devices';
import { localDocIds, sameState } from '@/test/sync/oracle';
import type { AuthAccount } from '../auth/types';
import { decodeContainer } from '../format/container';
import { README_NAME, README_TEXT } from '../format/readme';
import { loadBinding } from './binding';
import { metaGet, metaPut, VOID_HANDLED_KEY } from './records';
import type { SyncStatus } from './types';

/**
 * Account adoption (ADR-0004 §10, B11 Deliverable 4): a different Google account never merges
 * silently. Only `SyncHandle.resolve('adoptAccount')`, called after the user confirms the
 * different-account prompt, rebinds this install and re-seeds the account's root (merging into an
 * existing one, or creating one); *Cancel* never calls B11. Two accounts on one FakeDrive.
 */

installUnhandledRejectionGuard();

const SECOND = 1_000;
const HOUR = 3_600 * SECOND;
const TEST_TIMEOUT = 180_000;
const ACCOUNT_B: AuthAccount = { sub: 'acct-b', email: 'b@example.com' };
const ACCOUNT_C: AuthAccount = { sub: 'acct-c', email: 'c@example.com' };

interface Traffic {
  readonly index: number;
  readonly method: string;
  readonly path: string;
}

async function statusOf(sim: Simulator, device: SimDevice): Promise<SyncStatus> {
  // Counts refresh at most once per STATUS_REFRESH_MS (1 s) after local commits.
  await sim.advance(2 * SECOND);
  return device.status();
}

function bindingOf(sim: Simulator, device: SimDevice): ReturnType<typeof loadBinding> {
  return sim.drain(loadBinding(device.services().store), 'binding');
}

/** Every file of the given accounts (trashed ones too) as comparable lines. */
function driveLines(drive: FakeDrive, subs: readonly string[]): string[] {
  return subs
    .flatMap((sub) =>
      drive
        .files(sub)
        .map((file) =>
          [
            sub,
            file.id,
            file.name,
            file.parents.join(','),
            String(file.trashed),
            String(file.version),
            file.sha256Checksum,
          ].join('|'),
        ),
    )
    .sort();
}

function blobFiles(sim: Simulator, sha: string): FakeFileView[] {
  return sim.drive
    .files(sim.account.sub)
    .filter((file) => file.appProperties.k === 'blob' && file.appProperties.sha === sha);
}

function liveRoots(sim: Simulator): FakeFileView[] {
  return sim.drive
    .files(sim.account.sub)
    .filter((file) => file.appProperties.k === 'root' && !file.trashed);
}

/** Docs of the live `forceApply` snapshots `dev` wrote to the simulator account's Drive. */
async function forceAppliedDocs(sim: Simulator, dev: string): Promise<string[]> {
  const docs: string[] = [];
  for (const file of sim.drive.files(sim.account.sub)) {
    if (
      file.appProperties.k !== 'snap' ||
      file.appProperties.dev !== dev ||
      file.effectiveTrashed
    ) {
      continue;
    }
    const decoded = await decodeContainer(file.content);
    if (decoded.status === 'ok' && decoded.header.forceApply === true) {
      docs.push(decoded.header.doc);
    }
  }
  return docs.sort();
}

/** Docs whose state differs between devices of different simulators (empty when converged). */
async function crossProblems(
  pairs: readonly (readonly [Simulator, SimDevice])[],
): Promise<string[]> {
  const ids = new Set<DocId>();
  for (const [sim, device] of pairs) {
    for (const id of await localDocIds(sim, device)) {
      ids.add(id);
    }
  }
  const problems: string[] = [];
  for (const docId of [...ids].sort()) {
    const states: Uint8Array[] = [];
    for (const [, device] of pairs) {
      states.push(await device.state(docId));
    }
    const [first, ...rest] = states;
    rest.forEach((state, offset) => {
      if (first === undefined || !sameState(first, state)) {
        problems.push(`${docId}: device ${String(offset + 1)} differs from device 0`);
      }
    });
  }
  return problems;
}

interface World {
  /** Account A (the default simulator account) with this install, `a`. */
  readonly simA: Simulator;
  /** Account B with its own iPad, `b`, on the same FakeDrive and clock. */
  readonly simB: Simulator;
  readonly a: SimDevice;
  readonly b: SimDevice;
  readonly mine: CreatedNotebook;
  readonly theirs: CreatedNotebook;
  /** An image both installs hold (same bytes, so the same blob). */
  readonly shared: string;
  /** An image only `a` holds. */
  readonly own: string;
  /** Every Drive request of `a`. */
  readonly trafficA: Traffic[];
}

/** `a` synced into account A's root, `b` into account B's; both quiet. */
async function createWorld(seed: number): Promise<World> {
  const trafficA: Traffic[] = [];
  const harnessA = await createSimHarness({
    devices: 1,
    seed,
    prefix: `b11-adopt-a-${String(seed)}`,
    beforeFetch: (request, index) => {
      trafficA.push({
        index,
        method: request.method.toUpperCase(),
        path: new URL(request.url).pathname,
      });
      return Promise.resolve();
    },
  });
  const simA = harnessA.sim;
  simA.drive.addAccount(ACCOUNT_B.sub, ACCOUNT_B.email);
  const { sim: simB } = await createSimHarness({
    devices: 1,
    seed: seed + 1,
    prefix: `b11-adopt-b-${String(seed)}`,
    drive: simA.drive,
    clock: harnessA.clock,
    account: ACCOUNT_B,
  });
  const [a, b] = [simA.device(0), simB.device(0)];
  await simA.settle();
  await simB.settle();

  const mine = await createNotebook(a, 'Mine');
  await addStroke(a, mine.pageId, 'a1');
  const shared = await addImage(simA, a, mine.notebookId, mine.pageId, strokeBytes('shared', 96));
  const own = await addImage(simA, a, mine.notebookId, mine.pageId, strokeBytes('own', 96));
  const theirs = await createNotebook(b, 'Theirs');
  await addStroke(b, theirs.pageId, 'b1');
  const sharedOnB = await addImage(
    simB,
    b,
    theirs.notebookId,
    theirs.pageId,
    strokeBytes('shared', 96),
  );
  expect(sharedOnB).toBe(shared);
  await simA.converge();
  await simB.converge();
  expect(liveRoots(simA)).toHaveLength(1);
  expect(liveRoots(simB)).toHaveLength(1);
  return { simA, simB, a, b, mine, theirs, shared, own, trafficA };
}

async function disposeAll(...sims: readonly Simulator[]): Promise<void> {
  for (const sim of sims) {
    await sim.dispose();
  }
}

describe('adoptAccount (§10)', () => {
  it(
    'Cancel: a different account leaves sync off; binding, local data and both Drives untouched',
    async () => {
      const { simA, simB, a, b, mine, trafficA } = await createWorld(2201);
      try {
        // b goes quiet so account B's Drive can only change through a.
        b.online.setOnline(false);
        const binding = await bindingOf(simA, a);
        expect(binding).toMatchObject({ sub: simA.account.sub, email: simA.account.email });
        const drives = driveLines(simA.drive, [simA.account.sub, ACCOUNT_B.sub]);

        a.auth.setAccount(ACCOUNT_B);
        await simA.settle();
        const off = await statusOf(simA, a);
        expect(off).toMatchObject({ state: 'off', leader: false, problem: null });
        trafficA.length = 0;

        // The user keeps writing; Cancel means B11 is never called. Sync now, start(), a reload
        // and hours of polls never adopt the account on their own.
        await addStroke(a, mine.pageId, 'kept-local');
        await simA.sync(0);
        a.engine().handle.engine.start();
        await simA.settle();
        await a.restart();
        await simA.settle();
        await simA.advance(3 * HOUR);
        expect((await statusOf(simA, a)).state).toBe('off');
        expect(trafficA).toEqual([]);
        expect(await bindingOf(simA, a)).toEqual(binding);
        expect(driveLines(simA.drive, [simA.account.sub, ACCOUNT_B.sub])).toEqual(drives);
        const strokes = await readStrokes(a, mine.pageId);
        expect(strokes.get('a1')).toEqual(strokeBytes('a1'));
        expect(strokes.get('kept-local')).toEqual(strokeBytes('kept-local'));

        // The bound account comes back: sync resumes into its own root and nothing was lost.
        a.auth.setAccount(simA.account);
        await simA.converge();
        expect(await statusOf(simA, a)).toMatchObject({
          state: 'synced',
          problem: null,
          pendingChanges: 0,
        });
        expect(trafficA.some((entry) => entry.method !== 'GET')).toBe(true);
        expect(await bindingOf(simA, a)).toEqual(binding);
        expect(liveRoots(simA)).toHaveLength(1);
      } finally {
        await disposeAll(simA, simB);
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'the new account has a root: forceApply snapshots of every local doc, only the blobs it lacks; its iPad converges',
    async () => {
      const { simA, simB, a, b, mine, theirs, shared, own } = await createWorld(2203);
      try {
        const aDev = a.services().deviceId;
        const docsOfA = await localDocIds(simA, a);
        const [rootB] = liveRoots(simB);
        const sharedBefore = blobFiles(simB, shared);
        expect(sharedBefore).toHaveLength(1);
        expect(blobFiles(simB, own)).toEqual([]);
        const driveA = driveLines(simA.drive, [simA.account.sub]);
        // A void marker handled for the old root (B11-fix ruling 1): adoption forgets it.
        const { store } = a.services();
        const voidRecords = (): Promise<unknown> =>
          simA.drain(
            store.tx(['meta'], 'readonly', (t) => metaGet(t, VOID_HANDLED_KEY)),
            'void records',
          );
        await simA.drain(
          store.tx(['meta'], 'readwrite', (t) =>
            metaPut(t, VOID_HANDLED_KEY, { 'nb:old@1/1': true }),
          ),
          'seed void record',
        );
        expect(await voidRecords()).toEqual({ 'nb:old@1/1': true });

        a.auth.setAccount(ACCOUNT_B);
        await simA.settle();
        expect((await statusOf(simA, a)).state).toBe('off');

        // The user confirmed "Merge this iPad's notes into b@example.com's Google Drive?".
        await simA.drain(a.engine().handle.resolve('adoptAccount'), 'adopt');
        await simA.settle();
        expect(await bindingOf(simA, a)).toEqual({
          sub: ACCOUNT_B.sub,
          email: ACCOUNT_B.email,
          rootId: rootB?.id,
        });
        expect(await voidRecords()).toBeUndefined();

        for (let round = 0; round < 2; round++) {
          await simA.converge();
          await simB.converge();
        }
        expect(liveRoots(simB).map((file) => file.id)).toEqual([rootB?.id]);
        expect(await forceAppliedDocs(simB, aDev)).toEqual(docsOfA);
        // The blob B already had was never uploaded again; the missing one was uploaded once.
        expect(blobFiles(simB, shared)).toEqual(sharedBefore);
        expect(blobFiles(simB, own)).toHaveLength(1);
        // Account A's Drive is left as it was (only local data moves).
        expect(driveLines(simA.drive, [simA.account.sub])).toEqual(driveA);

        for (const device of [a, b]) {
          expect((await readStrokes(device, mine.pageId)).get('a1')).toEqual(strokeBytes('a1'));
          expect((await readStrokes(device, theirs.pageId)).get('b1')).toEqual(strokeBytes('b1'));
          for (const sha of [shared, own]) {
            expect(await simB.drain(device.services().blobStore.has(sha), 'has')).toBe(true);
          }
          expect(device.status()).toMatchObject({ problem: null, pendingChanges: 0 });
        }
        expect(await crossProblems([[simA, a] as const, [simB, b] as const])).toEqual([]);
      } finally {
        await disposeAll(simA, simB);
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'the new account has no root: a new root as Use a new folder, which its next iPad syncs from',
    async () => {
      const harness = await createSimHarness({ devices: 1, seed: 2205, prefix: 'b11-adopt-new' });
      const simA = harness.sim;
      const sims: Simulator[] = [simA];
      try {
        const a = simA.device(0);
        await simA.settle();
        const mine = await createNotebook(a, 'Moving');
        await addStroke(a, mine.pageId, 'm1');
        const image = await addImage(simA, a, mine.notebookId, mine.pageId, strokeBytes('img', 80));
        await simA.converge();
        const aDev = a.services().deviceId;
        const docsOfA = await localDocIds(simA, a);
        const driveA = driveLines(simA.drive, [simA.account.sub]);

        simA.drive.addAccount(ACCOUNT_C.sub, ACCOUNT_C.email);
        a.auth.setAccount(ACCOUNT_C);
        await simA.settle();
        expect((await statusOf(simA, a)).state).toBe('off');
        expect(simA.drive.files(ACCOUNT_C.sub)).toEqual([]);

        await simA.drain(a.engine().handle.resolve('adoptAccount'), 'adopt');
        await simA.converge();
        expect(driveLines(simA.drive, [simA.account.sub])).toEqual(driveA);

        // The second iPad of account C starts after the root exists.
        const { sim: simC } = await createSimHarness({
          devices: 1,
          seed: 2206,
          prefix: 'b11-adopt-new-c',
          drive: simA.drive,
          clock: harness.clock,
          account: ACCOUNT_C,
        });
        sims.push(simC);
        const c = simC.device(0);
        await simC.settle();
        await simC.converge();
        await simA.converge();

        const roots = liveRoots(simC);
        expect(roots).toHaveLength(1);
        const rootId = roots[0]?.id ?? '';
        expect(await bindingOf(simA, a)).toEqual({ ...ACCOUNT_C, rootId });
        const readme = simC.drive
          .files(ACCOUNT_C.sub)
          .filter((file) => file.name === README_NAME && file.parents.includes(rootId));
        expect(readme.map((file) => new TextDecoder().decode(file.content))).toEqual([README_TEXT]);
        expect(await forceAppliedDocs(simC, aDev)).toEqual(docsOfA);
        expect(blobFiles(simC, image)).toHaveLength(1);
        expect((await readStrokes(c, mine.pageId)).get('m1')).toEqual(strokeBytes('m1'));
        expect(await simC.drain(c.services().blobStore.has(image), 'has')).toBe(true);
        expect(await crossProblems([[simA, a] as const, [simC, c] as const])).toEqual([]);
      } finally {
        await disposeAll(...sims);
      }
    },
    TEST_TIMEOUT,
  );

  it(
    'is reachable only through resolve, needs a verified account, and keeps a matching binding',
    async () => {
      const sync = await import('@/sync');
      expect(Object.keys(sync)).not.toContain('adoptAccount');
      const { sim } = await createSimHarness({ devices: 1, seed: 2207, prefix: 'b11-adopt-only' });
      try {
        const a = sim.device(0);
        await sim.settle();
        const mine = await createNotebook(a, 'Only');
        await addStroke(a, mine.pageId, 'o1');
        await sim.converge();
        const { handle } = a.engine();
        expect(Object.keys(handle).sort()).toEqual([
          'dispose',
          'engine',
          'pushOnHide',
          'resolve',
          'writeExport',
        ]);
        expect(Object.keys(handle.engine).sort()).toEqual([
          'prioritize',
          'requestBlob',
          'signIn',
          'signOut',
          'start',
          'status',
          'stop',
          'subscribe',
          'syncNow',
        ]);
        expect('adoptAccount' in handle.engine).toBe(false);

        const binding = await bindingOf(sim, a);
        a.auth.setStatus('reconnect');
        const refused = await sim.drain(
          handle.resolve('adoptAccount').then(
            () => null,
            (error: unknown) => error,
          ),
          'adopt while reconnecting',
        );
        expect(refused).toBeInstanceOf(Error);
        expect((refused as Error).message).toBe('adoptAccount needs a verified account');
        expect(await bindingOf(sim, a)).toEqual(binding);

        // The bound account itself: nothing is reset or re-seeded.
        a.auth.setStatus('verified');
        await sim.converge();
        const drive = driveLines(sim.drive, [sim.account.sub]);
        await sim.drain(handle.resolve('adoptAccount'), 'adopt the bound account');
        await sim.converge();
        expect(await bindingOf(sim, a)).toEqual(binding);
        expect(await forceAppliedDocs(sim, a.services().deviceId)).toEqual([]);
        expect(driveLines(sim.drive, [sim.account.sub])).toEqual(drive);
        expect(await statusOf(sim, a)).toMatchObject({ state: 'synced', pendingChanges: 0 });
      } finally {
        await sim.dispose();
      }
    },
    TEST_TIMEOUT,
  );
});
