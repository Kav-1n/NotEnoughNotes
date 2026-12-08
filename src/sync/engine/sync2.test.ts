import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { installUnhandledRejectionGuard } from '@/test/data';
import { fcRuns, simScriptArb, type SimScript } from '@/test/sync/arbitraries';
import { createSimHarness } from '@/test/sync/devices';
import { runScript } from '@/test/sync/script';

/**
 * SYNC-2 (PRD §10, ADR-0004 Verification): 2–4 devices edit offline and online under random Drive
 * faults, token expiry, restarts and crashes at every step; after quiescence every device holds the
 * same state, no stroke is lost or changed, no erased stroke comes back, every Drive file verifies,
 * the live files reconstruct every device's state, only device files and exports are ever
 * rewritten, and every live image blob is on Drive.
 *
 * `NEN_FC_RUNS` raises the run count (Q3 runs ≥ 1,000); the default keeps this suite under 60 s.
 * `NEN_FC_SEED` runs the property under another seed (a soak or a replay).
 */

installUnhandledRejectionGuard();

/** The seed in `NEN_FC_SEED` when it is an integer, otherwise `fallback`. */
function seedFromEnv(fallback: number): number {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  const raw = env?.NEN_FC_SEED?.trim();
  const parsed = raw === undefined || raw === '' ? Number.NaN : Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : fallback;
}

/** Fixed seed for `npm run ci`; a failing run prints its own seed and path for replay. */
const SEED = seedFromEnv(20_261_207);

let runCounter = 0;

async function problemsOf(script: SimScript): Promise<string[]> {
  runCounter++;
  const { sim } = await createSimHarness({
    devices: script.devices,
    seed: script.seed,
    prefix: `sync2-${String(runCounter)}`,
  });
  let problems: string[];
  try {
    ({ problems } = await runScript(sim, script));
  } catch (error) {
    // Report the run's own error: a dispose that fails after it must not replace it.
    await sim.dispose().catch(() => undefined);
    throw error;
  }
  await sim.dispose();
  return problems;
}

/**
 * Scripts that once failed; they stay here as fixed regression cases. Cross-device interleavings
 * depend on WebCrypto and CompressionStream callbacks, so a case may need several runs to fail
 * again; each one also has a deterministic test next to its fix.
 */
const REGRESSIONS: readonly { readonly name: string; readonly script: SimScript }[] = [
  {
    // An image registered while a push pass ran reached Drive in the notebook log with no blob
    // row, so its blob never left the device (fixed by the notebook gate, see push.test.ts).
    name: 'asset registered during a push pass (simScriptArb seed 7, sample 31)',
    script: {
      devices: 4,
      seed: 1_151_798_603,
      ops: [
        { kind: 'stroke', device: 3, pick: 903 },
        { kind: 'notebook', device: 0 },
        { kind: 'sync', device: 0 },
        { kind: 'restoreNotebook', device: 3, pick: 190 },
        { kind: 'erase', device: 0, pick: 278 },
        { kind: 'erase', device: 1, pick: 204 },
        { kind: 'stroke', device: 1, pick: 734 },
        { kind: 'image', device: 2, pick: 179, size: 1806 },
        { kind: 'online', device: 1, online: true },
        { kind: 'stroke', device: 3, pick: 733 },
        { kind: 'erase', device: 2, pick: 282 },
      ],
    },
  },
  {
    // A purge ran B2's blob GC on a device that held the notebook but not yet the page placing an
    // image, so the asset got an `unrefAt` mark that synced everywhere; the scan then made the blob
    // lazy and one device never downloaded it (fixed: only audio is lazy, see blobs.test.ts).
    name: 'image marked unreferenced by a partial GC (SYNC-2 seed 20261207, path 21)',
    script: {
      devices: 4,
      seed: 666_647_615,
      ops: [
        { kind: 'stroke', device: 0, pick: 293 },
        { kind: 'text', device: 3, pick: 148 },
        { kind: 'erase', device: 1, pick: 811 },
        { kind: 'trashNotebook', device: 1, pick: 370 },
        { kind: 'visible', device: 1, visible: false },
        { kind: 'restart', device: 0 },
        { kind: 'erase', device: 0, pick: 543 },
        { kind: 'stroke', device: 0, pick: 671 },
        { kind: 'movePage', device: 1, pick: 990, toFront: true },
        { kind: 'expireTokens' },
        { kind: 'sync', device: 2 },
        { kind: 'sync', device: 0 },
        { kind: 'restorePage', device: 0, pick: 9 },
        { kind: 'stroke', device: 1, pick: 7 },
        { kind: 'stroke', device: 1, pick: 840 },
        { kind: 'arm', device: 3, step: 'pull:applied', nth: 2, ms: 60_000 },
        { kind: 'advance', ms: 660_000 },
        { kind: 'image', device: 1, pick: 6, size: 3744 },
        { kind: 'movePage', device: 1, pick: 993, toFront: true },
        { kind: 'addPage', device: 1, pick: 619 },
        { kind: 'stroke', device: 1, pick: 670 },
        { kind: 'image', device: 3, pick: 516, size: 110 },
        { kind: 'purgeNotebook', device: 3, pick: 993 },
        { kind: 'notebook', device: 2 },
        { kind: 'stroke', device: 1, pick: 335 },
      ],
    },
  },
  {
    // Two devices wrote to a notebook after a third purged it. The first to sync saved them in a
    // recovered copy; the second found that copy's `recoveredFrom` in the synced `lib`, made no
    // copy of its own and purged its later strokes (fixed: the recovery dedupe is device-local,
    // B11-fix ruling 2; see the P11 test in purge.test.ts).
    name: "a second device's strokes after a purge (simScriptArb maxOps 25, seed 99991, path 8)",
    script: {
      devices: 3,
      seed: 4,
      ops: [
        { kind: 'sync', device: 2 },
        { kind: 'text', device: 0, pick: 727 },
        { kind: 'converge' },
        { kind: 'purgeNotebook', device: 2, pick: 643 },
        { kind: 'restorePage', device: 0, pick: 748 },
        { kind: 'erase', device: 0, pick: 189 },
        { kind: 'image', device: 3, pick: 523, size: 736 },
        { kind: 'trashPage', device: 3, pick: 444 },
        { kind: 'movePage', device: 1, pick: 713, toFront: false },
        { kind: 'sync', device: 3 },
        { kind: 'stroke', device: 3, pick: 595 },
        { kind: 'erase', device: 3, pick: 373 },
        { kind: 'stroke', device: 1, pick: 834 },
        { kind: 'expireTokens' },
        { kind: 'notebook', device: 1 },
        { kind: 'addPage', device: 3, pick: 737 },
        { kind: 'converge' },
        { kind: 'expireTokens' },
        { kind: 'sync', device: 3 },
      ],
    },
  },
  // In the next two, random 401s hit one device twice before a cycle succeeded: the second 401
  // after its silent renewal left it in Reconnect (ADR-0004 §13) with pending changes while its
  // token worked again, and converge never tapped Sign in, so it never converged (fixed in the
  // simulator: converge answers a sign-in prompt, see simulator.test.ts).
  {
    name: 'a device left in Reconnect by random 401s (SYNC-2 seed 20261208, path 36)',
    script: {
      devices: 4,
      seed: 920_512_533,
      ops: [
        { kind: 'stroke', device: 3, pick: 904 },
        { kind: 'stroke', device: 3, pick: 964 },
        { kind: 'stroke', device: 1, pick: 474 },
        { kind: 'sync', device: 0 },
        { kind: 'restorePage', device: 1, pick: 902 },
        { kind: 'restorePage', device: 3, pick: 346 },
        { kind: 'stroke', device: 0, pick: 72 },
        { kind: 'crash', device: 0, step: 'pull:downloaded', nth: 1 },
        { kind: 'expireTokens' },
        { kind: 'text', device: 0, pick: 936 },
        { kind: 'stroke', device: 2, pick: 195 },
        { kind: 'clearFaults' },
        {
          kind: 'faults',
          ratePercent: 20,
          kinds: [
            'timeoutBefore',
            'timeoutAfter',
            'networkBefore',
            'networkAfter',
            'truncate',
            'alter',
            'unauthorized',
          ],
          seed: 86_784_374,
        },
        { kind: 'stroke', device: 3, pick: 130 },
        { kind: 'sync', device: 0 },
        { kind: 'erase', device: 1, pick: 932 },
        { kind: 'stroke', device: 0, pick: 83 },
        { kind: 'restart', device: 1 },
        { kind: 'visible', device: 2, visible: false },
        { kind: 'converge' },
      ],
    },
  },
  {
    name: 'a device left in Reconnect by random 401s (SYNC-2 seed 52817, path 24)',
    script: {
      devices: 4,
      seed: 1_490_104_045,
      ops: [
        { kind: 'sync', device: 0 },
        { kind: 'faults', ratePercent: 20, kinds: ['unauthorized'], seed: 18 },
        { kind: 'sync', device: 0 },
        { kind: 'sync', device: 3 },
        { kind: 'stroke', device: 2, pick: 994 },
        { kind: 'online', device: 1, online: false },
        { kind: 'arm', device: 1, step: 'compact:delete', nth: 1, ms: 3_660_000 },
        { kind: 'visible', device: 0, visible: false },
        { kind: 'stroke', device: 2, pick: 171 },
        { kind: 'faults', ratePercent: 3, kinds: ['networkAfter', 'unauthorized'], seed: 8 },
        { kind: 'notebook', device: 1 },
        { kind: 'sync', device: 0 },
        { kind: 'addPage', device: 0, pick: 395 },
        { kind: 'movePage', device: 2, pick: 9, toFront: true },
        { kind: 'stroke', device: 0, pick: 992 },
        { kind: 'stroke', device: 3, pick: 61 },
        { kind: 'notebook', device: 2 },
        { kind: 'stroke', device: 3, pick: 260 },
        { kind: 'addPage', device: 3, pick: 924 },
        { kind: 'addPage', device: 0, pick: 868 },
        { kind: 'stroke', device: 1, pick: 165 },
        { kind: 'sync', device: 1 },
        { kind: 'trashPage', device: 2, pick: 52 },
        { kind: 'addPage', device: 3, pick: 558 },
      ],
    },
  },
];

describe('SYNC-2', () => {
  it('SYNC-2 multi-device offline edits under faults converge bit-identically', async () => {
    await fc.assert(
      fc.asyncProperty(simScriptArb({ maxOps: 30, purge: 2 }), async (script) => {
        expect(await problemsOf(script)).toEqual([]);
      }),
      { numRuns: fcRuns(40), seed: SEED, endOnFailure: true },
    );
  }, 600_000);

  for (const regression of REGRESSIONS) {
    it(`SYNC-2 regression: ${regression.name}`, async () => {
      expect(await problemsOf(regression.script)).toEqual([]);
    }, 120_000);
  }
});
