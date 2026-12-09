import fc from 'fast-check';
import type { FakeFault } from '@/sync/testing/fakeDrive';
import { STEP_NAMES, type StepName } from '@/sync/testing/simulator';

/**
 * Shared fast-check settings and arbitraries for the sync tests (B11).
 *
 * `NEN_FC_RUNS` overrides every property suite's `numRuns` (for example `NEN_FC_RUNS=500` for a
 * long soak run); the defaults keep all sync property suites under 60 s locally.
 */

export function fcRuns(defaultRuns: number): number {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  const raw = env?.NEN_FC_RUNS;
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : defaultRuns;
}

/**
 * One step of a simulated multi-device session. Device numbers and `pick` values are resolved at
 * run time (`device % devices`, `pick % candidates`) against what that device can see, so every
 * generated script is valid for any device count and shrinks cleanly.
 */
export type SimOp =
  | { readonly kind: 'stroke'; readonly device: number; readonly pick: number }
  | { readonly kind: 'erase'; readonly device: number; readonly pick: number }
  | { readonly kind: 'addPage'; readonly device: number; readonly pick: number }
  | {
      readonly kind: 'movePage';
      readonly device: number;
      readonly pick: number;
      readonly toFront: boolean;
    }
  | { readonly kind: 'trashPage'; readonly device: number; readonly pick: number }
  | { readonly kind: 'restorePage'; readonly device: number; readonly pick: number }
  | { readonly kind: 'notebook'; readonly device: number }
  | { readonly kind: 'trashNotebook'; readonly device: number; readonly pick: number }
  | { readonly kind: 'restoreNotebook'; readonly device: number; readonly pick: number }
  | { readonly kind: 'purgePage'; readonly device: number; readonly pick: number }
  | { readonly kind: 'purgeNotebook'; readonly device: number; readonly pick: number }
  | { readonly kind: 'text'; readonly device: number; readonly pick: number }
  | {
      readonly kind: 'image';
      readonly device: number;
      readonly pick: number;
      readonly size: number;
    }
  | { readonly kind: 'sync'; readonly device: number }
  | { readonly kind: 'online'; readonly device: number; readonly online: boolean }
  | { readonly kind: 'visible'; readonly device: number; readonly visible: boolean }
  | { readonly kind: 'expireTokens' }
  | { readonly kind: 'restart'; readonly device: number }
  | {
      readonly kind: 'crash';
      readonly device: number;
      readonly step: StepName;
      readonly nth: number;
    }
  | {
      /** Arms a crash, advances the clock by `ms` (timers drive the engine), then disarms. */
      readonly kind: 'arm';
      readonly device: number;
      readonly step: StepName;
      readonly nth: number;
      readonly ms: number;
    }
  | {
      readonly kind: 'faults';
      readonly ratePercent: number;
      readonly kinds: readonly FakeFault[];
      readonly seed: number;
    }
  | { readonly kind: 'clearFaults' }
  | { readonly kind: 'advance'; readonly ms: number }
  | { readonly kind: 'converge' };

export type SimOpKind = SimOp['kind'];

/**
 * Faults the random-fault switch may inject during a property run. `storageFull` is left out:
 * it pauses pushes for 30 minutes by design (§13), which a dedicated test covers.
 */
export const RANDOM_FAULT_KINDS: readonly FakeFault[] = [
  'error500',
  'error503',
  'rate429',
  'rateLimit403',
  'timeoutBefore',
  'timeoutAfter',
  'networkBefore',
  'networkAfter',
  'truncate',
  'alter',
  'expireSession',
  'unauthorized',
  'invalidPageToken',
  'conflict409',
];

const device = fc.nat({ max: 3 });
const pick = fc.nat({ max: 999 });

/** Clock jumps: seconds (debounce), minutes (poll, quiet), hours (compaction), a day (reconcile). */
export const ADVANCE_MS: readonly number[] = [
  5_000,
  60_000,
  11 * 60_000,
  61 * 60_000,
  25 * 60 * 60_000,
];

export const strokeOpArb = fc.record({ kind: fc.constant('stroke' as const), device, pick });
export const eraseOpArb = fc.record({ kind: fc.constant('erase' as const), device, pick });
export const addPageOpArb = fc.record({ kind: fc.constant('addPage' as const), device, pick });
export const movePageOpArb = fc.record({
  kind: fc.constant('movePage' as const),
  device,
  pick,
  toFront: fc.boolean(),
});
export const trashPageOpArb = fc.record({ kind: fc.constant('trashPage' as const), device, pick });
export const restorePageOpArb = fc.record({
  kind: fc.constant('restorePage' as const),
  device,
  pick,
});
export const notebookOpArb = fc.record({ kind: fc.constant('notebook' as const), device });
export const trashNotebookOpArb = fc.record({
  kind: fc.constant('trashNotebook' as const),
  device,
  pick,
});
export const restoreNotebookOpArb = fc.record({
  kind: fc.constant('restoreNotebook' as const),
  device,
  pick,
});
export const purgePageOpArb = fc.record({ kind: fc.constant('purgePage' as const), device, pick });
export const purgeNotebookOpArb = fc.record({
  kind: fc.constant('purgeNotebook' as const),
  device,
  pick,
});
export const textOpArb = fc.record({ kind: fc.constant('text' as const), device, pick });
export const imageOpArb = fc.record({
  kind: fc.constant('image' as const),
  device,
  pick,
  size: fc.integer({ min: 16, max: 4_096 }),
});
export const syncOpArb = fc.record({ kind: fc.constant('sync' as const), device });
export const onlineOpArb = fc.record({
  kind: fc.constant('online' as const),
  device,
  online: fc.boolean(),
});
export const visibleOpArb = fc.record({
  kind: fc.constant('visible' as const),
  device,
  visible: fc.boolean(),
});
export const expireTokensOpArb = fc.record({ kind: fc.constant('expireTokens' as const) });
export const restartOpArb = fc.record({ kind: fc.constant('restart' as const), device });
export const crashOpArb = fc.record({
  kind: fc.constant('crash' as const),
  device,
  step: fc.constantFrom(...STEP_NAMES),
  nth: fc.integer({ min: 1, max: 3 }),
});
export const armOpArb = fc.record({
  kind: fc.constant('arm' as const),
  device,
  step: fc.constantFrom(...STEP_NAMES),
  nth: fc.integer({ min: 1, max: 3 }),
  ms: fc.constantFrom(...ADVANCE_MS),
});
export const faultsOpArb = fc.record({
  kind: fc.constant('faults' as const),
  ratePercent: fc.integer({ min: 2, max: 25 }),
  kinds: fc.subarray([...RANDOM_FAULT_KINDS], { minLength: 1 }),
  seed: fc.nat({ max: 0x7fff_ffff }),
});
export const clearFaultsOpArb = fc.record({ kind: fc.constant('clearFaults' as const) });
export const advanceOpArb = fc.record({
  kind: fc.constant('advance' as const),
  ms: fc.constantFrom(...ADVANCE_MS),
});
export const convergeOpArb = fc.record({ kind: fc.constant('converge' as const) });

export interface SimOpWeights {
  readonly purge?: number;
}

/** Edits, sync, faults, offline periods, token expiry, restarts and crashes, weighted. */
export function simOpArb(weights: SimOpWeights = {}): fc.Arbitrary<SimOp> {
  const purge = weights.purge ?? 0;
  const entries: { arbitrary: fc.Arbitrary<SimOp>; weight: number }[] = [
    { arbitrary: strokeOpArb, weight: 30 },
    { arbitrary: eraseOpArb, weight: 8 },
    { arbitrary: addPageOpArb, weight: 6 },
    { arbitrary: movePageOpArb, weight: 5 },
    { arbitrary: trashPageOpArb, weight: 3 },
    { arbitrary: restorePageOpArb, weight: 3 },
    { arbitrary: notebookOpArb, weight: 3 },
    { arbitrary: trashNotebookOpArb, weight: 2 },
    { arbitrary: restoreNotebookOpArb, weight: 2 },
    { arbitrary: textOpArb, weight: 4 },
    { arbitrary: imageOpArb, weight: 3 },
    { arbitrary: syncOpArb, weight: 12 },
    { arbitrary: onlineOpArb, weight: 5 },
    { arbitrary: visibleOpArb, weight: 2 },
    { arbitrary: expireTokensOpArb, weight: 2 },
    { arbitrary: restartOpArb, weight: 2 },
    { arbitrary: crashOpArb, weight: 5 },
    { arbitrary: armOpArb, weight: 2 },
    { arbitrary: faultsOpArb, weight: 3 },
    { arbitrary: clearFaultsOpArb, weight: 1 },
    { arbitrary: advanceOpArb, weight: 3 },
    { arbitrary: convergeOpArb, weight: 4 },
  ];
  if (purge > 0) {
    entries.push(
      { arbitrary: purgePageOpArb, weight: purge },
      { arbitrary: purgeNotebookOpArb, weight: purge },
    );
  }
  return fc.oneof(...entries);
}

export interface SimScript {
  readonly devices: number;
  readonly seed: number;
  readonly ops: readonly SimOp[];
}

export interface SimScriptOptions extends SimOpWeights {
  readonly minDevices?: number;
  readonly maxDevices?: number;
  readonly minOps?: number;
  readonly maxOps?: number;
}

/**
 * 2–4 devices, a seed for the Drive/RNG/ids and `minOps`–`maxOps` operations (lengths spread
 * evenly over the range rather than fast-check's default bias towards short arrays).
 */
export function simScriptArb(options: SimScriptOptions = {}): fc.Arbitrary<SimScript> {
  return fc.record({
    devices: fc.integer({ min: options.minDevices ?? 2, max: options.maxDevices ?? 4 }),
    seed: fc.nat({ max: 0x7fff_ffff }),
    ops: fc.array(simOpArb(options), {
      minLength: options.minOps ?? 8,
      maxLength: options.maxOps ?? 30,
      size: 'max',
    }),
  });
}
