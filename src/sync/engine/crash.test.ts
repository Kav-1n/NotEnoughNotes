import { describe, expect, it } from 'vitest';
import type { StepName } from '@/sync/testing/simulator';
import { installUnhandledRejectionGuard } from '@/test/data';
import type { SimOp, SimScript } from '@/test/sync/arbitraries';
import { createSimHarness } from '@/test/sync/devices';
import { runScript } from '@/test/sync/script';
import { STEP_NAMES } from './context';

/**
 * Crash injection (ADR-0004 Verification, B11 Tests): the tab dies between every pair of durable
 * steps of push (pending, upload, confirm), snapshots, pull (download, append, applied, token),
 * compaction (snapshot, delete), purge (marker, local delete, Drive trash), the void-marker steps
 * and blob transfers. After a restart and quiescence every oracle check of SYNC-2 holds (S10):
 * the same state everywhere, no lost or changed stroke, verified Drive files that rebuild it, no
 * rewritten file, every live blob on Drive and on each device.
 */

installUnhandledRejectionGuard();

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const notebook = (device: number): SimOp => ({ kind: 'notebook', device });
const stroke = (device: number, pick = 0): SimOp => ({ kind: 'stroke', device, pick });
const image = (device: number): SimOp => ({ kind: 'image', device, pick: 0, size: 2_000 });
const sync = (device: number): SimOp => ({ kind: 'sync', device });
const online = (device: number, value: boolean): SimOp => ({
  kind: 'online',
  device,
  online: value,
});
const converge: SimOp = { kind: 'converge' };
const advance = (ms: number): SimOp => ({ kind: 'advance', ms });
/** Arms `step`, then `syncNow` on the device; the crash fires inside that sync. */
const crash = (device: number, step: StepName, nth = 1): SimOp => ({
  kind: 'crash',
  device,
  step,
  nth,
});
/** Arms `step`, then lets `ms` pass; the crash fires inside a timer-driven cycle. */
const arm = (device: number, step: StepName, ms: number): SimOp => ({
  kind: 'arm',
  device,
  step,
  nth: 1,
  ms,
});

function repeat(times: number, ops: readonly SimOp[]): SimOp[] {
  return Array.from({ length: times }, () => ops).flat();
}

/** Local edits made offline, so nothing reaches Drive before the crash is armed. */
function offline(device: number, ops: readonly SimOp[]): SimOp[] {
  return [online(device, false), ...ops, online(device, true)];
}

/** Device 1 stays offline, so device 0 is the one that snapshots and compacts (any device may). */
function solo(ops: readonly SimOp[]): SimOp[] {
  return offline(1, ops);
}

/** 33 confirmed logs of one page (SNAPSHOT_MIN_LOGS = 32), then quiet. */
const MANY_LOGS: readonly SimOp[] = [notebook(0), ...repeat(33, [stroke(0), sync(0)])];

/**
 * A void marker (§10): B restores the trashed notebook offline and writes to it while A purges
 * it; when B comes back, the purge is undone (or B's work is kept in a recovered copy).
 */
function voidScenario(step: StepName): SimOp[] {
  return [
    notebook(0),
    stroke(0),
    converge,
    { kind: 'trashNotebook', device: 0, pick: 0 },
    converge,
    online(1, false),
    { kind: 'restoreNotebook', device: 1, pick: 0 },
    { kind: 'purgeNotebook', device: 0, pick: 0 },
    sync(0),
    stroke(1),
    online(1, true),
    crash(1, step),
  ];
}

interface CrashCase {
  readonly device: number;
  readonly ops: readonly SimOp[];
}

/** One scenario per step (the record type makes a missing step a type error). */
const CASES: Record<Exclude<StepName, 'folders:plan'>, CrashCase> = {
  'push:pending': {
    device: 0,
    ops: [...offline(0, [notebook(0), stroke(0)]), crash(0, 'push:pending'), stroke(0)],
  },
  'push:uploaded': {
    device: 0,
    ops: [...offline(0, [notebook(0), stroke(0)]), crash(0, 'push:uploaded', 2), stroke(0)],
  },
  'push:confirmed': {
    device: 0,
    ops: [...offline(0, [notebook(0), stroke(0)]), crash(0, 'push:confirmed', 3), stroke(0)],
  },
  // Compaction runs hourly, at the first poll an hour after the last pass: two hours always hold one.
  'snap:pending': { device: 0, ops: solo([...MANY_LOGS, arm(0, 'snap:pending', 2 * HOUR)]) },
  'snap:uploaded': { device: 0, ops: solo([...MANY_LOGS, arm(0, 'snap:uploaded', 2 * HOUR)]) },
  'snap:confirmed': { device: 0, ops: solo([...MANY_LOGS, arm(0, 'snap:confirmed', 2 * HOUR)]) },
  'pull:downloaded': {
    device: 1,
    ops: [
      notebook(0),
      converge,
      ...offline(1, [stroke(0), sync(0)]),
      crash(1, 'pull:downloaded'),
      stroke(1),
    ],
  },
  'pull:applied': {
    device: 1,
    ops: [
      notebook(0),
      converge,
      ...offline(1, [stroke(0), sync(0)]),
      crash(1, 'pull:applied'),
      stroke(1),
    ],
  },
  'pull:token': {
    device: 1,
    ops: [
      notebook(0),
      converge,
      ...offline(1, [stroke(0), sync(0)]),
      crash(1, 'pull:token'),
      stroke(1),
    ],
  },
  'compact:delete': {
    device: 0,
    ops: solo([...MANY_LOGS, advance(2 * HOUR), arm(0, 'compact:delete', 26 * HOUR)]),
  },
  'purge:local': {
    device: 1,
    ops: [
      notebook(0),
      stroke(0),
      converge,
      ...offline(1, [{ kind: 'purgeNotebook', device: 0, pick: 0 }, sync(0)]),
      crash(1, 'purge:local'),
    ],
  },
  'purge:trash': {
    device: 0,
    ops: [
      notebook(0),
      stroke(0),
      converge,
      ...offline(0, [{ kind: 'purgeNotebook', device: 0, pick: 0 }]),
      crash(0, 'purge:trash'),
    ],
  },
  'void:untrash': { device: 1, ops: voidScenario('void:untrash') },
  'void:snapshot': { device: 1, ops: voidScenario('void:snapshot') },
  'void:clear': { device: 1, ops: voidScenario('void:clear') },
  'blob:uploading': {
    device: 0,
    ops: [...offline(0, [notebook(0), image(0)]), crash(0, 'blob:uploading'), stroke(0)],
  },
  'blob:uploaded': {
    device: 0,
    ops: [...offline(0, [notebook(0), image(0)]), crash(0, 'blob:uploaded'), stroke(0)],
  },
  'blob:downloaded': {
    device: 1,
    ops: [
      notebook(0),
      converge,
      ...offline(1, [image(0), sync(0)]),
      crash(1, 'blob:downloaded'),
      stroke(1),
    ],
  },
};

describe('crash injection: a crash at every durable step converges (S10)', () => {
  it('covers every step the engine reports', () => {
    expect(new Set([...Object.keys(CASES), 'folders:plan'])).toEqual(new Set(STEP_NAMES));
  });

  it('crash at folders:plan (root creation) converges', async () => {
    const { sim } = await createSimHarness({ devices: 2, seed: 101, autoStart: false });
    try {
      sim.device(0).crashAt('folders:plan');
      sim.start();
      await sim.settle();
      expect(sim.device(0).crashes).toEqual(['folders:plan']);
      const script: SimScript = { devices: 2, seed: 101, ops: [notebook(0), stroke(0), sync(0)] };
      const { problems } = await runScript(sim, script);
      expect(problems).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 120_000);

  for (const [step, { device, ops }] of Object.entries(CASES)) {
    it(`crash at ${step} converges`, async () => {
      const seed = 200 + STEP_NAMES.indexOf(step as StepName);
      const { sim } = await createSimHarness({ devices: 2, seed });
      try {
        const { problems } = await runScript(sim, { devices: 2, seed, ops });
        expect(sim.device(device).crashes).toEqual([step]);
        expect(problems).toEqual([]);
      } finally {
        await sim.dispose();
      }
    }, 120_000);
  }
});
