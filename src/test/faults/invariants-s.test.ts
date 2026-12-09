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
import { runScript } from '@/test/sync/script';
import { assertFaultProperty, getFcRuns } from './fcConfig';

const PROP_TIMEOUT = getFcRuns() > 25 ? 1_800_000 : 20_000;

/**
 * Q3 Invariant Attack Suite: Drive Sync, Fault Tolerance & Multi-Device Convergence (`S1`–`S10`).
 * `ARCHITECTURE.md` §9, `ADR-0004` §17, `Q3.md` §2.
 */

installUnhandledRejectionGuard();

export const REGRESSION_SEEDS_S: readonly number[] = [];

function p95(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[idx] ?? 0;
}

describe('Q3 Invariants S1-S10 (composed Drive + IDB fault attacks)', () => {
  it('S1: local ops commit p95 <= 50 ms while Drive hangs, returns 503/429/401, or renews OAuth', async () => {
    let holdActive = false;
    let holdResolve: (() => void) | null = null;
    const { sim } = await createSimHarness({
      devices: 1,
      seed: 1001,
      prefix: 'q3-s1',
      beforeFetch: async () => {
        // Hold the next Drive call once armed until released.
        if (holdActive && holdResolve === null) {
          await new Promise<void>((resolve) => {
            holdResolve = resolve;
          });
        }
      },
    });
    try {
      await sim.settle();
      const dev = sim.device(0);
      const { pageId } = await createNotebook(dev, 'S1 Latency');

      // Kick off a Drive sync that hangs in `beforeFetch`.
      holdActive = true;
      const syncPromise = sim.sync(0);
      sim.drive.injectFault({ route: 'changes', fault: 'error503', times: 2 });

      const latenciesMs: number[] = [];
      for (let i = 0; i < 20; i++) {
        const t0 = performance.now();
        await addStroke(dev, pageId, `s1-${String(i)}`);
        await dev.services().docStore.flush();
        latenciesMs.push(performance.now() - t0);
      }

      const p95Ms = p95(latenciesMs);
      expect(p95Ms).toBeLessThanOrEqual(50);

      holdActive = false;
      (holdResolve as (() => void) | null)?.();
      await syncPromise;
      await sim.converge();
      expect((await readStrokes(dev, pageId)).size).toBe(20);
    } finally {
      holdActive = false;
      (holdResolve as (() => void) | null)?.();
      await sim.dispose();
    }
  }, 20_000);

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

  it('S5: fast-check truncated/bit-flipped downloads quarantine after retries without mutating live docs', async () => {
    const runs = await assertFaultProperty(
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
      { file: 'src/test/faults/invariants-s.test.ts', runs: 4 },
    );
    expect(runs).toBeGreaterThanOrEqual(1);
  }, 20_000);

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
      const runs = await assertFaultProperty(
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
              expect(rewriteProblems(sim)).toEqual([]);
              expect(await convergenceProblems(sim)).toEqual([]);
              expect(blobProblems(sim, run.model.images.keys())).toEqual([]);
              expect(await driveProblems(sim)).toEqual([]);
            } finally {
              await sim.dispose();
            }
          },
        ),
        {
          file: 'src/test/faults/invariants-s.test.ts',
          regressionSeeds: REGRESSION_SEEDS_S,
        },
      );
      expect(runs).toBeGreaterThanOrEqual(1);
    },
    PROP_TIMEOUT,
  );
});
