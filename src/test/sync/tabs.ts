import type { DocStore } from '@/storage';
import { createSyncEngineInternal, type EngineInternals } from '@/sync/engine/factory';
import type { SyncEngineDeps, SyncFetch } from '@/sync/engine/types';
import {
  createClockTimers,
  createFakeVisibility,
  type FakeVisibility,
  type StatusChannelHub,
} from '@/sync/testing/fakes';
import { createPrng } from '@/sync/testing/prng';
import type { SimDevice, SimServices } from '@/sync/testing/simulator';
import { type SimHarness, yieldTurn } from './devices';

/**
 * Extra browser tabs for the B11 engine tests (Q3 and B11w may reuse them). A tab is a second
 * engine on a simulator device: the same IndexedDB, Web Locks, auth, online state and
 * `nen-sync-status` hub (unless `channels` names another), with its own services connection,
 * visibility and diagnostics, so leadership hand-over, `pushOnHide` and follower mirroring run
 * against real engines. `Simulator.drain` pumps only the simulator's own devices, so a test with
 * tabs drains, settles and advances through the `TabHarness` instead.
 */

export interface SimTab {
  readonly name: string;
  readonly device: SimDevice;
  readonly services: SimServices;
  readonly engine: EngineInternals;
  readonly visibility: FakeVisibility;
  readonly diagnostics: { readonly code: string; readonly detail: unknown }[];
}

export interface OpenTabOptions {
  /** The Web Locks holder name (`tab-<index>` is the simulator's own engine). */
  readonly name: string;
  readonly visible?: boolean;
  readonly appVersion?: string;
  /** Another status-channel hub (default: the device's own). */
  readonly channels?: StatusChannelHub;
  readonly wrapDocStore?: (docStore: DocStore) => DocStore;
  readonly wrapFetch?: (fetch: SyncFetch) => SyncFetch;
}

export interface TabDrainOptions {
  readonly label?: string;
  /** Move the clock by `stepMs` when a round of turns settles nothing (default `true`). */
  readonly moveClock?: boolean;
}

export interface TabHarnessOptions {
  /** Turns per drain round before the clock moves (default 40). */
  readonly turnsPerRound?: number;
  /** Clock step when nothing settled within a round (default 500 ms). */
  readonly stepMs?: number;
  /** Rounds before a drain gives up (default 20,000). */
  readonly maxRounds?: number;
}

export interface TabHarness {
  readonly tabs: readonly SimTab[];
  /** Opens a tab on `device` and starts its engine. */
  open(device: SimDevice, options: OpenTabOptions): Promise<SimTab>;
  /** `Simulator.drain` that also pumps every tab's frames. */
  drain<T>(promise: Promise<T>, options?: TabDrainOptions): Promise<T>;
  /** Waits until every simulator engine and every tab is idle. */
  settle(): Promise<void>;
  /** `Simulator.advance` that also settles every tab after each slice. */
  advance(ms: number): Promise<void>;
  /** Closes one tab (engine, then services). */
  close(tab: SimTab): Promise<void>;
  /** Closes every tab, then disposes the simulator. */
  dispose(): Promise<void>;
}

export function createTabHarness(
  harness: SimHarness,
  seed: number,
  options: TabHarnessOptions = {},
): TabHarness {
  const { sim, clock, factory } = harness;
  const turnsPerRound = options.turnsPerRound ?? 40;
  const stepMs = options.stepMs ?? 500;
  const maxRounds = options.maxRounds ?? 20_000;
  const tabs: SimTab[] = [];
  // Simulator restarts count generations up from 0; tabs take their own range of seeded ids.
  let generation = 100;

  function pumpAll(): void {
    for (const device of sim.devices) {
      device.services().pumpFrames();
    }
    for (const tab of tabs) {
      tab.services.pumpFrames();
    }
  }

  async function drain<T>(promise: Promise<T>, drainOptions: TabDrainOptions = {}): Promise<T> {
    const moveClock = drainOptions.moveClock ?? true;
    let settled = false;
    promise.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    const isSettled = (): boolean => settled;
    for (let round = 0; round < maxRounds && !isSettled(); round++) {
      for (let turn = 0; turn < turnsPerRound && !isSettled(); turn++) {
        pumpAll();
        clock.advance(0);
        await yieldTurn();
      }
      if (!isSettled() && moveClock) {
        clock.advance(stepMs);
      }
    }
    if (!isSettled()) {
      throw new Error(`tabs: ${drainOptions.label ?? 'operation'} did not settle`);
    }
    return promise;
  }

  async function settle(): Promise<void> {
    await drain(
      Promise.all([
        ...sim.devices.map((device) => device.engine().idle()),
        ...tabs.map((tab) => tab.engine.idle()),
      ]),
      { label: 'settle' },
    );
  }

  async function advance(ms: number): Promise<void> {
    const sliceMs = Math.max(stepMs, Math.ceil(ms / 40));
    let left = ms;
    while (left > 0) {
      const slice = Math.min(left, sliceMs);
      clock.advance(slice);
      left -= slice;
      await settle();
    }
    await settle();
  }

  async function open(device: SimDevice, tabOptions: OpenTabOptions): Promise<SimTab> {
    generation++;
    const services = await drain(factory({ index: device.index, clock, seed, generation }), {
      label: 'tab services',
    });
    const visibility = createFakeVisibility(tabOptions.visible ?? true);
    const diagnostics: { readonly code: string; readonly detail: unknown }[] = [];
    const prng = createPrng(seed * 31 + generation);
    const fetch: SyncFetch = (request) =>
      device.online.online()
        ? sim.drive.fetch(request)
        : Promise.reject(new TypeError('Failed to fetch'));
    const deps: SyncEngineDeps = {
      store: services.store,
      docStore: tabOptions.wrapDocStore?.(services.docStore) ?? services.docStore,
      blobStore: services.blobStore,
      library: services.library,
      model: services.model,
      hlc: services.hlc,
      ids: services.ids,
      deviceId: services.deviceId,
      auth: device.auth,
      fetch: tabOptions.wrapFetch?.(fetch) ?? fetch,
      online: device.online,
      clock,
      timers: createClockTimers(clock),
      random: () => prng.next(),
      scheduler: services.scheduler,
      locks: device.locks.provider(tabOptions.name),
      visibility,
      statusChannel: (tabOptions.channels ?? device.channels).channel(),
      editorActivity: () => null,
      device: {
        name: `Simulated device ${String(device.index + 1)}`,
        platform: 'simulator',
        appVersion: tabOptions.appVersion ?? '0.0.0-sim',
      },
      titles: {
        recovered: (title) => `Recovered ${title}`,
        orphan: () => 'Recovered notebook',
      },
      onDiagnostic: (code, detail) => {
        diagnostics.push({ code, detail });
      },
    };
    const engine = createSyncEngineInternal(deps);
    const tab: SimTab = {
      name: tabOptions.name,
      device,
      services,
      engine,
      visibility,
      diagnostics,
    };
    tabs.push(tab);
    engine.handle.engine.start();
    return tab;
  }

  async function close(tab: SimTab): Promise<void> {
    if (!tabs.includes(tab)) {
      return;
    }
    await drain(tab.engine.handle.dispose(), { label: 'tab engine dispose' });
    await drain(tab.services.dispose(), { label: 'tab services dispose' });
    tabs.splice(tabs.indexOf(tab), 1);
  }

  async function dispose(): Promise<void> {
    try {
      for (const tab of [...tabs]) {
        await close(tab);
      }
    } finally {
      await sim.dispose();
    }
  }

  return { tabs, open, drain, settle, advance, close, dispose };
}
