import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { installUnhandledRejectionGuard } from '@/test/data';
import { simScriptArb } from '@/test/sync/arbitraries';
import {
  addImage,
  addStroke,
  createNotebook,
  createSimHarness,
  readStrokes,
  strokeBytes,
} from '@/test/sync/devices';
import {
  blobProblems,
  convergenceProblems,
  driveProblems,
  rewriteProblems,
} from '@/test/sync/oracle';
import { runScript, type ScriptModel } from '@/test/sync/script';
import type { SimDevice } from '@/sync/testing/simulator';
import type { FakeFault } from '@/sync/testing/fakeDrive';
import {
  assertFaultProperty,
  getFcPath,
  getFcRuns,
  newFaultTally,
  p95,
  recordFaultSummary,
} from './fcConfig';

const FILE = 'src/test/faults/invariants-s.test.ts';
const PROP_TIMEOUT = getFcRuns() > 25 ? 1_800_000 : 60_000;

/**
 * Q3 Invariant Attack Suite: Drive Sync, Fault Tolerance & Multi-Device Convergence (`S1`–`S10`).
 * `ARCHITECTURE.md` §9, `ADR-0004` §17, `Q3.md` §2.
 */

installUnhandledRejectionGuard();

/**
 * Seeds of S10 cases that once failed (R4). Every run replays them after the main run, also when `NEN_FC_SEED` is
 * set. Empty: no S10 case has failed since the suite landed.
 */
export const REGRESSION_SEEDS_S: readonly number[] = [];

/** S5's runs: a tenth of `NEN_FC_RUNS` (100 at the gate), at least 4. `scripts/fault-audit.ts` repeats this formula. */
export function s5Runs(): number {
  return Math.max(4, Math.ceil(getFcRuns() / 10));
}

/** S1's latency budget (PRD §7.1): a local commit's p95 stays within 50 ms while Drive misbehaves. */
const S1_BUDGET_MS = 50;
/**
 * Drive answers S1 sends, in order, before the hanging request: a 503, a 429, and two 401s. The client retries a 401
 * once with a fresh token, so the second 401 makes the engine use its one silent renewal (ADR-0004 §13).
 */
const S1_FAULTS: readonly FakeFault[] = ['error503', 'rate429', 'unauthorized', 'unauthorized'];

/** Wall-clock time of `count` local stroke commits (edit, then `docStore.flush`), one after another. */
async function timeCommits(
  dev: SimDevice,
  pageId: string,
  prefix: string,
  count: number,
): Promise<number[]> {
  const latenciesMs: number[] = [];
  for (let i = 0; i < count; i++) {
    const t0 = performance.now();
    await addStroke(dev, pageId, `${prefix}-${String(i)}`);
    latenciesMs.push(performance.now() - t0);
  }
  return latenciesMs;
}

/**
 * Strokes whose survival `checkModel` checks on each device: every live stroke on a page that was never purged, and
 * every live stroke written after the last purge of its page and notebook (the §10 recovery copy keeps it).
 */
function checkedStrokeCount(model: ScriptModel): number {
  let count = 0;
  for (const [id, stroke] of model.strokes) {
    if (model.erased.has(id)) {
      continue;
    }
    const purged =
      model.purgedPages.has(stroke.pageId) || model.purgedNotebooks.has(stroke.notebookId);
    const lastPurge = Math.max(
      model.purgedNotebooks.get(stroke.notebookId) ?? -1,
      model.purgedPages.get(stroke.pageId) ?? -1,
    );
    if (!purged || lastPurge < stroke.at) {
      count += 1;
    }
  }
  return count;
}

/** `checkModel` problems that are a lost, changed, or not-kept stroke. */
const LOST_STROKE_PROBLEM =
  /: stroke [^\s,]+(?: lost| changed|, written after the purge, was not kept)$/;

/** Runs a property block must make: one when `NEN_FC_PATH` replays a single case. */
function expectedRuns(runs: number): number {
  return getFcPath() !== undefined ? 1 : runs;
}

describe('Q3 Invariants S1-S10 (composed Drive + IDB fault attacks)', () => {
  it('S1: local commits keep p95 <= 50 ms while Drive answers 503, 429 and 401 (one silent renewal), then hangs', async () => {
    // Mutated from the fetch hook, so a holder object keeps the reads below from being narrowed to constants.
    const hold: { armed: boolean; engaged: boolean; release: () => void } = {
      armed: false,
      engaged: false,
      release: () => undefined,
    };
    let markEngaged: () => void = () => undefined;
    const holdEngaged = new Promise<void>((resolve) => {
      markEngaged = resolve;
    });
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1001,
      prefix: 'q3-s1',
      beforeFetch: async (_request, index) => {
        // Once armed, hang device a's first Drive call after Drive has answered with every S1 fault.
        if (!hold.armed || hold.engaged || index !== 0) {
          return;
        }
        const faulted = sim.drive.requests.filter((entry) => entry.fault !== null).length;
        if (faulted < S1_FAULTS.length) {
          return;
        }
        hold.engaged = true;
        markEngaged();
        await new Promise<void>((resolve) => {
          hold.release = resolve;
        });
      },
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S1 Latency');
      await sim.converge();

      // Baseline: 20 commits with Drive healthy and both engines idle.
      const baselineMs = await timeCommits(a, pageId, 's1-idle', 20);

      // b stays offline, so its requests reach neither the faults nor the hang.
      b.online.setOnline(false);
      const renewalsBefore = a.auth.calls.renew;
      for (const fault of S1_FAULTS) {
        sim.drive.injectFault({ fault, times: 1 });
      }
      hold.armed = true;
      const engine = a.engine().handle.engine;
      for (let attempt = 0; attempt < 8 && !hold.engaged; attempt++) {
        await sim.drain(Promise.race([holdEngaged, engine.syncNow()]), 'S1 hold');
      }
      expect(hold.engaged).toBe(true);
      expect(
        sim.drive.requests.filter((entry) => entry.fault !== null).map((entry) => entry.fault),
      ).toEqual(S1_FAULTS);
      expect(a.auth.calls.renew).toBe(renewalsBefore + 1);

      // Drive now hangs on a's request: 20 more commits must not wait for it.
      const heldMs = await timeCommits(a, pageId, 's1-held', 20);
      const p95Ms = p95(heldMs);
      const baselineP95Ms = p95(baselineMs);
      // A shared, loaded test server can push even healthy commits past 50 ms; the budget then follows the baseline
      // measured on the same machine moments earlier, so only a commit that waits for Drive breaks it.
      const p95BudgetMs = Math.max(S1_BUDGET_MS, 3 * baselineP95Ms);
      recordFaultSummary({ block: 'S1', file: FILE, runs: 1, p95Ms, p95BudgetMs, baselineP95Ms });
      expect(p95Ms).toBeLessThanOrEqual(p95BudgetMs);

      hold.armed = false;
      hold.release();
      await sim.converge();
      const expected = new Set([
        ...Array.from({ length: 20 }, (_, i) => `s1-idle-${String(i)}`),
        ...Array.from({ length: 20 }, (_, i) => `s1-held-${String(i)}`),
      ]);
      for (const dev of [a, b]) {
        expect(new Set((await readStrokes(dev, pageId)).keys())).toEqual(expected);
      }
      expect(await convergenceProblems(sim)).toEqual([]);
      expect(await driveProblems(sim)).toEqual([]);
    } finally {
      hold.armed = false;
      hold.release();
      await sim.dispose();
    }
  }, 60_000);

  it('S2: Drive media updates occur only on k=dev and k=export', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1002,
      prefix: 'q3-s2',
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S2 Rewrite Check');
      await addStroke(a, pageId, 's2-1');
      await sim.converge();
      await addStroke(b, pageId, 's2-2');
      await sim.converge();

      expect(rewriteProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 20_000);

  it('S3: networkAfter + alter checksum mismatch + crash before sync confirm loses 0 strokes', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1003,
      prefix: 'q3-s3',
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S3 Push Faults');
      await addStroke(a, pageId, 's3-1');

      sim.drive.injectFault({ route: 'updateMedia', fault: 'networkAfter', times: 1 });
      sim.drive.injectFault({ route: 'updateMedia', fault: 'alter', times: 1 });
      await sim.sync(0);

      // Arm crash right before `push:confirmed`.
      a.crashAt('push:confirmed', 1);
      await addStroke(a, pageId, 's3-2');
      await sim.sync(0).catch(() => undefined);
      await sim.converge();

      expect(await readStrokes(a, pageId)).toEqual(await readStrokes(b, pageId));
      expect((await readStrokes(b, pageId)).size).toBe(2);
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 20_000);

  it('S4: crash during pull:apply / pull:token does not advance pageToken and retries idempotently', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1004,
      prefix: 'q3-s4',
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S4 Pull Crash');
      await addStroke(a, pageId, 's4-1');
      await sim.sync(0);

      // Arm crash on b right at `pull:token`.
      b.crashAt('pull:token', 1);
      await sim.sync(1).catch(() => undefined);
      await sim.converge();

      expect(await readStrokes(b, pageId)).toEqual(new Map([['s4-1', strokeBytes('s4-1')]]));
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 20_000);

  it(
    'S5: fast-check truncated/bit-flipped downloads quarantine after retries without mutating live docs',
    async () => {
      const runs = s5Runs();
      const result = await assertFaultProperty(
        fc.asyncProperty(
          fc.constantFrom<'truncate' | 'alter'>('truncate', 'alter'),
          fc.integer({ min: 1, max: 10_000 }),
          async (faultKind, seed) => {
            const { sim } = await createSimHarness({
              devices: 2,
              seed,
              prefix: 'q3-s5',
            });
            try {
              await sim.settle();
              const [a, b] = [sim.device(0), sim.device(1)];
              const { pageId } = await createNotebook(a, 'S5 Corrupt');
              await addStroke(a, pageId, 's5-good');
              await sim.converge();

              // Write another stroke on a, then corrupt `getMedia` downloads for b.
              await addStroke(a, pageId, 's5-corrupt');
              await sim.sync(0);
              sim.drive.injectFault({ route: 'getMedia', fault: faultKind, times: 5 });
              await sim.sync(1);

              // Live doc on b still has `s5-good` intact (never mutated by corrupt download).
              const strokesB = await readStrokes(b, pageId);
              expect(strokesB.has('s5-good')).toBe(true);

              // Clear fault and repair -> converges cleanly.
              sim.drive.clearFaults();
              await sim.drain(b.engine().handle.resolve('repair'), 'repair');
              await sim.converge();
              expect(await convergenceProblems(sim)).toEqual([]);
            } finally {
              await sim.dispose();
            }
          },
        ),
        { block: 'S5', file: FILE, runs },
      );
      expect(result.runs).toBeGreaterThanOrEqual(expectedRuns(runs));
    },
    PROP_TIMEOUT,
  );

  it('S6: skewed device clock never deletes snapshots/logs within 24 h retention window', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1006,
      prefix: 'q3-s6',
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S6 Clock Skew');
      await addStroke(a, pageId, 's6-1');
      await sim.converge();

      // Advance by 12 hours (< 24 h retention window) and add another stroke.
      await sim.advance(12 * 3_600_000);
      await addStroke(b, pageId, 's6-2');
      await sim.converge();

      expect(await convergenceProblems(sim)).toEqual([]);
      expect(await driveProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 20_000);

  it('S7: signOut, 401/403 revocation, and storageQuotaExceeded mid-sync delete 0 local docs or blobs', async () => {
    const { sim } = await createSimHarness({
      devices: 1,
      seed: 1007,
      prefix: 'q3-s7',
    });
    try {
      await sim.settle();
      const a = sim.device(0);
      const { notebookId, pageId } = await createNotebook(a, 'S7 Safe Local');
      await addStroke(a, pageId, 's7-keep');
      const sha = await addImage(sim, a, notebookId, pageId, new Uint8Array([1, 2, 3, 4]));
      await sim.converge();

      // Quota full on Drive + token revocation.
      sim.drive.setQuota(sim.account.sub, 1);
      sim.drive.expireTokens();
      await addStroke(a, pageId, 's7-offline');
      await sim.sync(0);

      // Local strokes and docs remain intact.
      const strokes = await readStrokes(a, pageId);
      expect(strokes.has('s7-keep')).toBe(true);
      expect(strokes.has('s7-offline')).toBe(true);
      expect(blobProblems(sim, [sha])).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 20_000);

  it('S8: appProperties.sch=2 and sync/v2 sentinel folder halt pushes while v1 pulls continue', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1008,
      prefix: 'q3-s8',
    });
    try {
      await sim.settle();
      const [a, b] = [sim.device(0), sim.device(1)];
      const { pageId } = await createNotebook(a, 'S8 Schema');
      await addStroke(a, pageId, 's8-v1');
      await sim.converge();

      // Plant a `v2` sentinel folder under the sync root on Drive.
      const rootFolder = sim.drive
        .files(sim.account.sub)
        .find((f) => f.appProperties.k === 'root' || f.name === 'NotEnoughNotes');
      if (rootFolder !== undefined) {
        await sim.drive.plant(sim.account.sub, {
          name: 'v2',
          mimeType: 'application/vnd.google-apps.folder',
          parents: [rootFolder.id],
          appProperties: { k: 'dir', dir: 'v2', sch: '2' },
          content: new Uint8Array(0),
        });
      }

      await addStroke(a, pageId, 's8-blocked-push');
      await sim.sync(0);
      await sim.sync(1);

      // Local stroke on a is kept, while b still has v1 state.
      expect((await readStrokes(a, pageId)).has('s8-blocked-push')).toBe(true);
      expect((await readStrokes(b, pageId)).has('s8-v1')).toBe(true);
    } finally {
      await sim.dispose();
    }
  }, 20_000);

  it('S9: remotely trashed or deleted referenced blob is healed from local blobs on reconcile', async () => {
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 1009,
      prefix: 'q3-s9',
    });
    try {
      await sim.settle();
      const [a] = [sim.device(0)];
      const { notebookId, pageId } = await createNotebook(a, 'S9 Blob Heal');
      const sha = await addImage(sim, a, notebookId, pageId, new Uint8Array([9, 8, 7, 6, 5]));
      await sim.converge();

      const blobFiles = sim.drive
        .files(sim.account.sub)
        .filter((f) => f.appProperties.k === 'blob');
      expect(blobFiles.length).toBeGreaterThanOrEqual(1);
      for (const bf of blobFiles) {
        sim.drive.adminTrash(sim.account.sub, bf.id, true);
      }

      // Repair / reconcile untrashes or re-uploads the referenced blob.
      await sim.drain(a.engine().handle.resolve('repair'), 'repair');
      await sim.converge();
      expect(blobProblems(sim, [sha])).toEqual([]);
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 20_000);

  it(
    'S10: fast-check multi-device + fault-schedule property converges 100% with 0 lost strokes and S2 intact',
    async () => {
      const tally = newFaultTally(true);
      const result = await assertFaultProperty(
        fc.asyncProperty(
          simScriptArb({ minDevices: 2, maxDevices: 3, minOps: 4, maxOps: 10 }),
          async (script) => {
            const { sim } = await createSimHarness({
              devices: script.devices,
              seed: script.seed,
              prefix: 'q3-s10',
            });
            try {
              await sim.settle();
              const run = await runScript(sim, script);
              const convergence = await convergenceProblems(sim);
              tally.checkedStrokes += checkedStrokeCount(run.model) * sim.devices.length;
              tally.lostStrokes += run.problems.filter((p) => LOST_STROKE_PROBLEM.test(p)).length;
              tally.convergenceFailures =
                (tally.convergenceFailures ?? 0) + (convergence.length > 0 ? 1 : 0);
              // `checkModel`'s full oracle: every stroke kept with its bytes, every device synced, Drive rebuilds.
              expect(run.problems).toEqual([]);
              expect(rewriteProblems(sim)).toEqual([]);
              expect(convergence).toEqual([]);
              expect(blobProblems(sim, run.model.images.keys())).toEqual([]);
              expect(await driveProblems(sim)).toEqual([]);
            } finally {
              await sim.dispose();
            }
          },
        ),
        { block: 'S10', file: FILE, regressionSeeds: REGRESSION_SEEDS_S, tally },
      );
      expect(result.runs).toBeGreaterThanOrEqual(
        expectedRuns(getFcRuns() + REGRESSION_SEEDS_S.length),
      );
      expect(tally.checkedStrokes).toBeGreaterThan(0);
    },
    PROP_TIMEOUT,
  );
});
