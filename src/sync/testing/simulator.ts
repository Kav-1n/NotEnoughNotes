import type * as Y from 'yjs';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Scheduler } from '@/lib/scheduler';
import type { DocId, Hlc, LibraryAccessor, ModelContext } from '@/model';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import type { AuthAccount } from '../auth/types';
import { STEP_NAMES, type StepName } from '../engine/context';
import { createSyncEngineInternal, type EngineInternals } from '../engine/factory';
import type { SyncEngineDeps, SyncEvent, SyncFetch, SyncStatus } from '../engine/types';
import { createFakeAuth, type FakeAuth } from './fakeAuth';
import { createFakeDrive, type FakeDrive, type FakeRoute } from './fakeDrive';
import {
  createClockTimers,
  createFakeLockManager,
  createFakeOnline,
  createFakeVisibility,
  createStatusChannelHub,
  type FakeLockManager,
  type FakeOnline,
  type FakeVisibility,
  type StatusChannelHub,
} from './fakes';
import { createPrng } from './prng';

/**
 * Multi-device sync simulator (B11 Deliverable 12; Q3 and B11w reuse it). It runs 2–4 devices, each
 * with its own local store (from an injected factory), engine, auth, locks, visibility and online
 * state, against one shared `FakeDrive` and one shared fake clock. It drives the engines until they
 * are quiet (`settle`), injects crashes at every `StepName` (`crashAt`), restarts devices over the
 * same IndexedDB (`restart`) and brings every device to quiescence (`converge`).
 *
 * Determinism: the clock, ids, RNG, Drive faults and the op script are seeded. Cross-device
 * interleaving inside one `settle` also depends on WebCrypto and `CompressionStream` completion
 * order, so a failing seed replays the same script but not always the same interleaving.
 */

/** A `Clock` the simulator can move forward (`FakeClock` in `src/test/data`). */
export interface SimClock extends Clock {
  advance(ms: number): void;
}

/** The local half of one device (B2w's `createTestServices` in `src/test/sync/devices.ts`). */
export interface SimServices {
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly library: () => LibraryAccessor;
  readonly model: ModelContext;
  readonly hlc: Hlc;
  readonly ids: IdFactory;
  readonly deviceId: string;
  readonly scheduler: Scheduler;
  /** Runs one generation of queued animation frames (the scheduler's task pump). */
  pumpFrames(): void;
  dispose(): Promise<void>;
}

export interface SimDeviceFactoryInput {
  readonly index: number;
  readonly clock: SimClock;
  readonly seed: number;
  /** 0 for the first boot, +1 per restart (same IndexedDB). */
  readonly generation: number;
}

/** Opens a device's services; called again after a restart and must reuse the same IndexedDB. */
export type SimDeviceFactory = (input: SimDeviceFactoryInput) => Promise<SimServices>;

export interface SimulatorOptions {
  readonly factory: SimDeviceFactory;
  readonly clock: SimClock;
  /** One macrotask turn (`setImmediate` in Node) so IndexedDB and WebCrypto callbacks run. */
  readonly yieldTurn: () => Promise<void>;
  readonly devices: number;
  readonly seed: number;
  readonly account?: AuthAccount;
  /** A shared drive (two simulators, or a test that plants files first). */
  readonly drive?: FakeDrive;
  readonly appVersion?: string;
  /** Turns per drain round before the clock moves (default 40). */
  readonly turnsPerRound?: number;
  /** Clock step when nothing settled within a round (default 500 ms). */
  readonly stepMs?: number;
  /** Rounds before a drain gives up (default 20,000). */
  readonly maxRounds?: number;
  /** Start every engine right away (default `true`); `false` lets a test arm crashes first. */
  readonly autoStart?: boolean;
  /**
   * Awaited before each Drive request of a device that is online and not crashed: a hook for exact
   * interleavings (a local edit that must land while a pass is running).
   */
  readonly beforeFetch?: (request: Request, index: number) => Promise<void>;
}

/** Thrown by the step hook at an armed crash point; the device is then frozen until `restart()`. */
export class SimulatedCrash extends Error {
  readonly step: StepName;

  constructor(step: StepName) {
    super(`Simulated crash at ${step}`);
    this.name = 'SimulatedCrash';
    this.step = step;
  }
}

export interface SimDevice {
  readonly index: number;
  readonly auth: FakeAuth;
  readonly visibility: FakeVisibility;
  readonly online: FakeOnline;
  readonly locks: FakeLockManager;
  readonly channels: StatusChannelHub;
  /** Engine events (`trashedElsewhere`) since the simulator started. */
  readonly events: SyncEvent[];
  /** Diagnostics codes since the simulator started (codes and details only). */
  readonly diagnostics: { readonly code: string; readonly detail: unknown }[];
  /** Every step reached since the simulator started, in order. */
  readonly steps: StepName[];
  /** The steps at which an armed crash fired, in order. */
  readonly crashes: StepName[];
  services(): SimServices;
  engine(): EngineInternals;
  status(): SyncStatus;
  /** Arms a crash the `nth` time (1-based, counted from now) the device reaches `step`. */
  crashAt(step: StepName, nth?: number): void;
  disarm(): void;
  /** True after an armed crash fired and before the next `restart()`. */
  crashed(): boolean;
  /** Closes the tab: disposes the engine and services, then reopens both over the same IndexedDB. */
  restart(): Promise<void>;
  /** Opens a doc, runs `fn`, flushes it to IndexedDB and releases it. */
  edit<T>(docId: DocId, fn: (doc: Y.Doc, services: SimServices) => T): Promise<T>;
  /** Exported state of a doc (compacted state plus every op). */
  state(docId: DocId): Promise<Uint8Array>;
}

export interface Simulator {
  readonly drive: FakeDrive;
  readonly account: AuthAccount;
  readonly clock: SimClock;
  readonly devices: readonly SimDevice[];
  device(index: number): SimDevice;
  /** Starts every engine (only needed with `autoStart: false`). */
  start(): void;
  /** Pumps frames and turns, moving the clock only when nothing settles, until `promise` settles. */
  drain<T>(promise: Promise<T>, label?: string): Promise<T>;
  /** Waits until every engine is idle. */
  settle(): Promise<void>;
  /** `syncNow` on one device, drained. */
  sync(index: number): Promise<void>;
  /**
   * Advances the clock by at least `ms` in at most 40 slices (each at least `stepMs`), settling every
   * engine after each slice, so work a slice's timers start finishes before the next jump (a cycle
   * never straddles hours of fake time). Long jumps fire each due timer at most once per slice.
   */
  advance(ms: number): Promise<void>;
  /**
   * Quiescence (§17 S10): clears faults, restarts crashed devices, brings every device online,
   * visible and signed in (a device that asks the user to sign in again gets the tap), then syncs
   * every device in turn until a whole round writes nothing to Drive and nothing is pending
   * anywhere.
   */
  converge(maxRounds?: number): Promise<void>;
  dispose(): Promise<void>;
}

const DEFAULT_ACCOUNT: AuthAccount = { sub: 'sim-account', email: 'sim@example.com' };

/** Drive routes that change server state (a quiet round has none of them succeed). */
export const WRITE_ROUTES: ReadonlySet<FakeRoute | 'unknown'> = new Set<FakeRoute | 'unknown'>([
  'createMultipart',
  'createResumable',
  'uploadChunk',
  'create',
  'update',
  'updateMedia',
  'delete',
]);

export { STEP_NAMES, type StepName };

export async function createSimulator(options: SimulatorOptions): Promise<Simulator> {
  const { clock, factory, yieldTurn } = options;
  const turnsPerRound = options.turnsPerRound ?? 40;
  const stepMs = options.stepMs ?? 500;
  const maxRounds = options.maxRounds ?? 20_000;
  const account = options.account ?? DEFAULT_ACCOUNT;
  const drive = options.drive ?? createFakeDrive({ clock, seed: options.seed });
  if (options.drive === undefined) {
    drive.addAccount(account.sub, account.email);
  }

  interface DeviceState {
    services: SimServices;
    engine: EngineInternals;
    generation: number;
    crashed: boolean;
    armed: { readonly step: StepName; remaining: number } | null;
  }

  const states: DeviceState[] = [];
  const devices: SimDevice[] = [];

  function pumpAll(): void {
    for (const state of states) {
      state.services.pumpFrames();
    }
  }

  async function drain<T>(promise: Promise<T>, label = 'operation'): Promise<T> {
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
      if (!isSettled()) {
        clock.advance(stepMs);
      }
    }
    if (!isSettled()) {
      throw new Error(`simulator: ${label} did not settle`);
    }
    return promise;
  }

  async function settle(): Promise<void> {
    await drain(Promise.all(states.map((state) => state.engine.idle())), 'settle');
  }

  function makeEngine(index: number, device: SimDevice, services: SimServices): EngineInternals {
    const state = (): DeviceState | undefined => states[index];
    const fetch: SyncFetch = (request) => {
      const current = state();
      if (current?.crashed === true || !device.online.online()) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      const hook = options.beforeFetch;
      return hook === undefined
        ? drive.fetch(request)
        : hook(request, index).then(() => drive.fetch(request));
    };
    const prng = createPrng(options.seed * 7919 + index * 104_729 + (state()?.generation ?? 0));
    const deps: SyncEngineDeps = {
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      library: services.library,
      model: services.model,
      hlc: services.hlc,
      ids: services.ids,
      deviceId: services.deviceId,
      auth: device.auth,
      fetch,
      online: device.online,
      clock,
      timers: createClockTimers(clock),
      random: () => prng.next(),
      scheduler: services.scheduler,
      locks: device.locks.provider(`tab-${String(index)}`),
      visibility: device.visibility,
      statusChannel: device.channels.channel(),
      editorActivity: () => null,
      device: {
        name: `Simulated device ${String(index + 1)}`,
        platform: 'simulator',
        appVersion: options.appVersion ?? '0.0.0-sim',
      },
      titles: {
        recovered: (title) => `Recovered ${title}`,
        orphan: () => 'Recovered notebook',
      },
      onEvent: (event) => {
        device.events.push(event);
      },
      onDiagnostic: (code, detail) => {
        device.diagnostics.push({ code, detail });
      },
    };
    return createSyncEngineInternal(deps, {
      hooks: {
        step(name) {
          device.steps.push(name);
          const current = state();
          if (current === undefined || current.crashed) {
            return;
          }
          const armed = current.armed;
          if (armed?.step !== name) {
            return;
          }
          armed.remaining--;
          if (armed.remaining > 0) {
            return;
          }
          current.armed = null;
          current.crashed = true;
          device.crashes.push(name);
          // A crash freezes the device: no later local write and no later Drive request lands.
          current.services.store.close();
          throw new SimulatedCrash(name);
        },
      },
    });
  }

  for (let index = 0; index < options.devices; index++) {
    const services = await factory({ index, clock, seed: options.seed, generation: 0 });
    const auth = createFakeAuth({ drive, account });
    const device: SimDevice = {
      index,
      auth,
      visibility: createFakeVisibility(true),
      online: createFakeOnline(true),
      locks: createFakeLockManager(),
      channels: createStatusChannelHub(),
      events: [],
      diagnostics: [],
      steps: [],
      crashes: [],
      services: () => stateOf(index).services,
      engine: () => stateOf(index).engine,
      status: () => stateOf(index).engine.handle.engine.status(),
      crashAt(step, nth = 1) {
        stateOf(index).armed = { step, remaining: Math.max(1, nth) };
      },
      disarm() {
        stateOf(index).armed = null;
      },
      crashed: () => stateOf(index).crashed,
      async restart() {
        const current = stateOf(index);
        await drain(current.engine.handle.dispose(), 'engine dispose');
        await drain(current.services.dispose(), 'services dispose');
        const generation = current.generation + 1;
        const next = await drain(
          factory({ index, clock, seed: options.seed, generation }),
          'services open',
        );
        current.services = next;
        current.generation = generation;
        current.crashed = false;
        current.armed = null;
        current.engine = makeEngine(index, device, next);
        current.engine.handle.engine.start();
      },
      async edit(docId, fn) {
        const services = stateOf(index).services;
        const doc = await drain(services.docStore.open(docId), 'open');
        try {
          return fn(doc, services);
        } finally {
          await drain(services.docStore.flush(), 'flush');
          services.docStore.release(docId);
        }
      },
      state(docId) {
        return drain(stateOf(index).services.docStore.exportState(docId), 'exportState');
      },
    };
    devices.push(device);
    states.push({
      services,
      engine: makeEngine(index, device, services),
      generation: 0,
      crashed: false,
      armed: null,
    });
  }

  function stateOf(index: number): DeviceState {
    const state = states[index];
    if (state === undefined) {
      throw new RangeError(`simulator: no device ${String(index)}`);
    }
    return state;
  }

  function device(index: number): SimDevice {
    const found = devices[index];
    if (found === undefined) {
      throw new RangeError(`simulator: no device ${String(index)}`);
    }
    return found;
  }

  function start(): void {
    for (const state of states) {
      state.engine.handle.engine.start();
    }
  }

  if (options.autoStart !== false) {
    start();
  }

  async function sync(index: number): Promise<void> {
    await drain(stateOf(index).engine.handle.engine.syncNow(), 'syncNow');
  }

  async function advance(ms: number): Promise<void> {
    const sliceMs = Math.max(stepMs, Math.ceil(ms / 40));
    let left = ms;
    while (left > 0) {
      const slice = Math.min(left, sliceMs);
      clock.advance(slice);
      left -= slice;
      // Settle before the next jump: WebCrypto and CompressionStream finish on the thread pool, so a
      // fixed number of turns could leave a cycle running while the clock jumps hours past it.
      await settle();
    }
    await settle();
  }

  /**
   * The user's tap on Sign in, through the engine as the status sheet does it. After its one silent
   * renewal (ADR-0004 §13) an engine shows Reconnect on the next 401 and waits for the provider to
   * change, so a device whose fake token works again (a token revoked, renewed, then a 401 before
   * a cycle succeeds) still waits for the user; so does a problem that offers `signIn`.
   */
  async function answerSignIn(index: number): Promise<void> {
    const engine = stateOf(index).engine.handle.engine;
    const status = engine.status();
    if (status.state === 'reconnect' || status.problem?.actions.includes('signIn') === true) {
      await drain(engine.signIn(), 'sign in');
    }
  }

  async function converge(rounds = 12): Promise<void> {
    drive.clearFaults();
    drive.setRandomFaults(null);
    drive.setStaleListMs(0);
    drive.setChangeDelayMs(0);
    for (const [index, state] of states.entries()) {
      state.armed = null;
      if (state.crashed) {
        await device(index).restart();
      }
    }
    for (const entry of devices) {
      entry.online.setOnline(true);
      entry.visibility.setVisible(true);
      entry.auth.setRenewResult('renewed');
      entry.auth.setInsufficientScope(false);
      if (entry.auth.state().status !== 'verified') {
        entry.auth.setStatus('verified');
      }
      entry.auth.refreshToken();
    }
    await settle();
    for (let round = 0; round < rounds; round++) {
      const before = drive.requests.length;
      for (let index = 0; index < states.length; index++) {
        await answerSignIn(index);
        await sync(index);
      }
      await settle();
      const wrote = drive.requests
        .slice(before)
        .some(
          (entry) =>
            WRITE_ROUTES.has(entry.route) && typeof entry.status === 'number' && entry.status < 300,
        );
      const pending = devices.some((entry) => {
        const status = entry.status();
        return status.pendingChanges > 0 || status.pendingFiles > 0;
      });
      if (!wrote && !pending) {
        return;
      }
    }
    throw new Error('simulator: devices did not converge');
  }

  async function dispose(): Promise<void> {
    for (const state of states) {
      await drain(state.engine.handle.dispose(), 'engine dispose');
    }
    for (const state of states) {
      await drain(state.services.dispose(), 'services dispose');
    }
  }

  return {
    drive,
    account,
    clock,
    devices,
    device,
    start,
    drain,
    settle,
    sync,
    advance,
    converge,
    dispose,
  };
}
