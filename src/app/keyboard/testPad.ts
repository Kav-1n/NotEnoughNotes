/**
 * Headless Gesture Test Pad session (B12 item 7, J8, J15). **Owner: B12.** B13's `GestureTestPad` renders it.
 *
 * Every mount composes a scratch `Engine` with the editor's router, palm shield, recogniser, Pencil mapping and
 * scribble filter, plus the tools the caller installs (`TestPadDeps.install`; B13: B3's pens), on an in-memory notebook
 * (`createScratchNotebook`): never persisted, no IndexedDB, no sync, discarded on unmount and on Clear pad. It owns
 * private registries (`createEditorRegistries()`, so its actions never collide with `services.actions`), a private model
 * context and HLC (the device clock never moves), and reads the live `prefs` and `device` stores, so a change in the
 * rows above applies at once. Pencil detection (`markPenSeen`) stays in memory: drawing on the pad writes nothing
 * anywhere.
 *
 * Lifecycle calls (`mount`, `unmount`, `clear`, `destroy`) run one after another, so React StrictMode's double effect
 * is safe: create the session once and `mount`/`unmount` it in an effect. Unmounting never waits for a pending first
 * draw. Only one engine should own the shared Platform bridge (Pencil events, edge deferral) at a time: mount the pad
 * while no editor engine is live.
 */
import { createEngine, type DeviceSettings, type Engine, type GestureEvent } from '@/engine';
import {
  CHIP_KINDS,
  isChipKind,
  subscribeGestureEvents,
  type ChipKind,
} from '@/engine/gestures/events';
import { createScratchNotebook, type ScratchNotebook } from '@/engine/gestures/scratchNotebook';
import { createScribbleFilter, SCRIBBLE_FILTER_ID } from '@/engine/gestures/scribbleFilter';
import { createEditorRegistries } from '@/engine/registries';
import { createHlc, createOriginRegistry, type ModelContext } from '@/model';
import { announce as announceLive } from '@/ui/a11y';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import { createEngineDeviceSettings } from '../editor/deviceSettingsAdapter';
import { engineStrings } from '../editor/engineStrings';
import {
  createTouchTracker,
  type TouchDetail,
  type TouchTracker,
} from '../editor/hud/touchDetails';
import type { AppServices } from '../services';
import { resetGestureDefaults } from './settingsRows';

export const TEST_PAD_NOTEBOOK_ID = 'b12-test-pad';
export const TEST_PAD_PAGE_ID = 'b12-test-pad-page';

const CHIP_LABELS: Readonly<Record<ChipKind, StringKeyWithoutParams>> = {
  undo2: 'settings.chipUndo2',
  redo3: 'settings.chipRedo3',
  scroll1: 'settings.chipScroll1',
  longPress1: 'settings.chipLongPress1',
  palm: 'settings.chipPalm',
  scribbleErase: 'settings.chipScribbleErase',
  holdShape: 'settings.chipHoldShape',
};

/** The pad's private registries: the editor's set (`createEditorRegistries()`), never `services.*`. */
export type TestPadRegistries = ReturnType<typeof createEditorRegistries>;

export interface TestPadDeps {
  readonly services: Pick<
    AppServices,
    'prefs' | 'device' | 'bridge' | 'scheduler' | 'clock' | 'ids' | 'deviceId'
  >;
  /**
   * Registers the pad's tools on each mount's private registries, after the scribble filter, and returns their cleanup.
   * B13's `GestureTestPad` passes B3's pens: the engine selects the ballpoint (`DEFAULT_TOOL_ID`) at mount, so pen
   * strokes draw, and the pen core's draw-and-hold lights the `holdShape` chip. B12 imports no B3 module (zero
   * imports between B3, B3s and B12), so the pad has no tool of its own; without one, touch gestures and the palm
   * chip still work but a pen draws nothing.
   */
  readonly install: (registries: TestPadRegistries) => () => void;
  /** Screen-reader announcements: engine Undo/Redo and Reset (default: the app live region). */
  readonly announce?: (message: string) => void;
}

export interface TestPadChip {
  readonly kind: ChipKind;
  readonly label: string;
  /** Times the pad recognised this gesture since mount or the last Clear pad (hold repeats count each step). */
  readonly count: number;
  /** `GestureEvent.at` (the services clock) of the last one, or `null`. */
  readonly lastAt: number | null;
}

export interface TestPadSnapshot {
  /** The pad engine drew its page and takes input. */
  readonly mounted: boolean;
  /** The seven J8 chips, in `CHIP_KINDS` order. */
  readonly chips: readonly TestPadChip[];
  /** The last gesture event of any kind (chip or not). */
  readonly lastGesture: GestureEvent | null;
  readonly showTouchDetails: boolean;
  /** Live and recently lifted pad contacts (client CSS px); empty unless `showTouchDetails`. */
  readonly contacts: readonly TouchDetail[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

/** A `useSyncExternalStore` source: its functions need no `this`. */
export interface TestPadSession {
  /**
   * Mounts the pad into `container`, which must be positioned and sized (the pad fills it). Resolves once the page
   * is drawn (or the mount was superseded). Mounting into another container moves the pad; the same one is a no-op.
   */
  readonly mount: (container: HTMLElement) => Promise<void>;
  /** Discards the pad engine and its notebook; `mount` may follow. */
  readonly unmount: () => Promise<void>;
  /** Clear pad: a fresh empty page and history, chips reset. */
  readonly clear: () => Promise<void>;
  /** Reset gestures to defaults (`resetGestureDefaults`), then announces it. */
  readonly resetDefaults: () => Promise<void>;
  /** Lists the pad's contacts in `contacts` (`settings.showTouchDetails`). */
  readonly setShowTouchDetails: (on: boolean) => void;
  /** The pad's own Undo and Redo (button and ⌘Z parity, B13 R10); `false` when nothing ran. */
  readonly undo: () => Promise<boolean>;
  readonly redo: () => Promise<boolean>;
  readonly getSnapshot: () => TestPadSnapshot;
  readonly subscribe: (cb: () => void) => () => void;
  /** Unmounts for good; later `mount` calls do nothing. */
  readonly destroy: () => Promise<void>;
}

interface Generation {
  readonly container: HTMLElement;
  readonly host: HTMLElement;
  readonly engine: Engine;
  readonly registries: TestPadRegistries;
  readonly scratch: ScratchNotebook;
  /** Registry cleanups, undone in reverse after the engine is gone. */
  readonly registrations: readonly (() => void)[];
  readonly subscriptions: (() => void)[];
  /** Resolves when the first draw finished or the generation stopped; rejects if the engine failed to mount. */
  ready: Promise<void>;
  mounted: boolean;
  stopped: boolean;
  tracker: TouchTracker | null;
  offTracker: (() => void) | null;
}

const EMPTY_CONTACTS: readonly TouchDetail[] = Object.freeze([]);

/** The live device settings, except that Pencil detection stays in memory (the pad writes nothing). */
function scratchDevice(live: DeviceSettings): DeviceSettings {
  let penSeen = false;
  const markPenSeen = (): void => {
    penSeen = true;
  };
  return new Proxy(live, {
    get(target, key) {
      if (key === 'penSeen') return penSeen || target.penSeen;
      if (key === 'markPenSeen') return markPenSeen;
      return Reflect.get(target, key) as unknown;
    },
  });
}

export function createTestPadSession(deps: TestPadDeps): TestPadSession {
  const { services } = deps;
  const announce = deps.announce ?? announceLive;
  const listeners = new Set<() => void>();
  const counts = new Map<ChipKind, number>();
  const lastAt = new Map<ChipKind, number>();
  let current: Generation | null = null;
  let destroyed = false;
  let showTouchDetails = false;
  let contacts = EMPTY_CONTACTS;
  let lastGesture: GestureEvent | null = null;
  let canUndo = false;
  let canRedo = false;
  let snapshot = buildSnapshot();
  let chain: Promise<void> = Promise.resolve();

  function buildSnapshot(): TestPadSnapshot {
    return Object.freeze({
      mounted: current?.mounted ?? false,
      chips: Object.freeze(
        CHIP_KINDS.map((kind) =>
          Object.freeze({
            kind,
            label: t(CHIP_LABELS[kind]),
            count: counts.get(kind) ?? 0,
            lastAt: lastAt.get(kind) ?? null,
          }),
        ),
      ),
      lastGesture,
      showTouchDetails,
      contacts,
      canUndo,
      canRedo,
    });
  }

  function publish(): void {
    snapshot = buildSnapshot();
    for (const listener of [...listeners]) listener();
  }

  /** Runs lifecycle work in call order; a failed step rejects its caller and never stalls the queue. */
  function enqueue<T>(op: () => Promise<T> | T): Promise<T> {
    const run = chain.then(op);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function attachTracker(gen: Generation): void {
    if (gen.tracker !== null) return;
    const tracker = createTouchTracker({
      engine: gen.engine,
      window: gen.host.ownerDocument.defaultView ?? window,
      oneFingerMode: () => services.device.get('oneFingerMode'),
    });
    gen.tracker = tracker;
    gen.offTracker = tracker.subscribe(() => {
      if (current !== gen) return;
      contacts = tracker.snapshot().contacts;
      publish();
    });
  }

  function detachTracker(gen: Generation): void {
    gen.offTracker?.();
    gen.tracker?.dispose();
    gen.offTracker = null;
    gen.tracker = null;
  }

  function onGesture(gen: Generation, event: GestureEvent): void {
    if (current !== gen) return;
    lastGesture = event;
    if (isChipKind(event.kind)) {
      counts.set(event.kind, (counts.get(event.kind) ?? 0) + 1);
      lastAt.set(event.kind, event.at);
    }
    publish();
  }

  function onHistory(gen: Generation): void {
    if (current !== gen) return;
    const history = gen.engine.getSnapshot('history');
    if (history.canUndo === canUndo && history.canRedo === canRedo) return;
    canUndo = history.canUndo;
    canRedo = history.canRedo;
    publish();
  }

  /** Builds a generation and starts its first draw; the caller awaits `gen.ready`. */
  function start(container: HTMLElement): Generation {
    const host = container.ownerDocument.createElement('div');
    host.dataset.testid = 'b12-test-pad-host';
    Object.assign(host.style, {
      position: 'absolute',
      inset: '0',
      display: 'flex',
      flexDirection: 'column',
    });
    const hlc = createHlc({ clock: services.clock });
    const model: ModelContext = {
      origins: createOriginRegistry(),
      hlc,
      clock: services.clock,
      ids: services.ids,
      deviceId: services.deviceId,
      isReadOnly: () => false,
    };
    const scratch = createScratchNotebook(model, {
      notebookId: TEST_PAD_NOTEBOOK_ID,
      pageId: TEST_PAD_PAGE_ID,
    });
    const registries = createEditorRegistries();
    const registrations: (() => void)[] = [];
    let engine: Engine;
    try {
      registrations.push(
        registries.strokeFilters.register(
          SCRIBBLE_FILTER_ID,
          createScribbleFilter({
            enabled: () => services.prefs.accessor.get('gestures')['scribbleErase.enabled'],
            label: () => t('editor.scribbleEraseLabel'),
          }),
        ),
      );
      registrations.push(deps.install(registries));
      container.append(host);
      engine = createEngine({
        notebookId: TEST_PAD_NOTEBOOK_ID,
        container: host,
        docs: scratch.docs,
        tools: registries.tools,
        backgrounds: registries.backgrounds,
        items: registries.items,
        strokeFilters: registries.strokeFilters,
        extensions: registries.extensions,
        actions: registries.actions,
        bridge: services.bridge,
        prefs: services.prefs.accessor,
        device: scratchDevice(createEngineDeviceSettings(services.device)),
        scheduler: services.scheduler,
        strings: { ...engineStrings(t), canvasLabel: t('settings.testPadTitle') },
        clock: services.clock,
        ids: services.ids,
        hlc,
        model,
        announce,
      });
    } catch (error) {
      for (const cleanup of registrations.reverse()) cleanup();
      scratch.destroy();
      host.remove();
      throw error;
    }
    const gen: Generation = {
      container,
      host,
      engine,
      registries,
      scratch,
      registrations,
      subscriptions: [],
      ready: Promise.resolve(),
      mounted: false,
      stopped: false,
      tracker: null,
      offTracker: null,
    };
    current = gen;
    canUndo = false;
    canRedo = false;
    gen.subscriptions.push(
      subscribeGestureEvents(engine, (event) => {
        onGesture(gen, event);
      }),
      engine.subscribe('history', () => {
        onHistory(gen);
      }),
    );
    if (showTouchDetails) attachTracker(gen);
    gen.ready = engine.mount().then(
      () => {
        if (gen.stopped || current !== gen) return;
        gen.mounted = true;
        onHistory(gen);
        publish();
      },
      async (error: unknown) => {
        // A superseded pad's failure is moot; a live pad that cannot draw is discarded and the caller sees why.
        if (gen.stopped) return;
        await enqueue(() => (current === gen ? stop(gen) : undefined));
        throw error;
      },
    );
    publish();
    return gen;
  }

  /** Engine first (it releases the bridge and its docs), then the registrations, the notebook and the host. */
  async function stop(gen: Generation): Promise<void> {
    if (gen.stopped) return;
    gen.stopped = true;
    if (current === gen) current = null;
    for (const unsubscribe of gen.subscriptions.splice(0)) unsubscribe();
    detachTracker(gen);
    contacts = EMPTY_CONTACTS;
    canUndo = false;
    canRedo = false;
    try {
      await gen.engine.destroy();
    } finally {
      for (const cleanup of [...gen.registrations].reverse()) {
        try {
          cleanup();
        } catch (error) {
          console.error('[test pad] cleanup failed', error);
        }
      }
      gen.scratch.destroy();
      gen.host.remove();
      publish();
    }
  }

  function resetChips(): void {
    counts.clear();
    lastAt.clear();
    lastGesture = null;
  }

  const mount = async (container: HTMLElement): Promise<void> => {
    const gen = await enqueue(async () => {
      if (destroyed) return null;
      if (current?.container === container) return current;
      if (current !== null) await stop(current);
      return start(container);
    });
    await gen?.ready;
  };

  const unmount = (): Promise<void> =>
    enqueue(async () => {
      if (current !== null) await stop(current);
    });

  const clear = async (): Promise<void> => {
    const gen = await enqueue(async () => {
      resetChips();
      if (current === null) {
        publish();
        return null;
      }
      const { container } = current;
      await stop(current);
      return destroyed ? null : start(container);
    });
    await gen?.ready;
  };

  const resetDefaults = async (): Promise<void> => {
    await resetGestureDefaults(services);
    announce(t('settings.resetDone'));
  };

  const setShowTouchDetails = (on: boolean): void => {
    if (on === showTouchDetails) return;
    showTouchDetails = on;
    const gen = current;
    if (gen !== null) {
      if (on) attachTracker(gen);
      else detachTracker(gen);
    }
    if (!on) contacts = EMPTY_CONTACTS;
    publish();
  };

  const invokeHistory = (id: 'history.undo' | 'history.redo'): Promise<boolean> => {
    const gen = current;
    if (gen?.mounted !== true) return Promise.resolve(false);
    return gen.registries.actions.invoke(id, { screen: 'settings', source: 'toolbar' });
  };

  const destroy = (): Promise<void> => {
    destroyed = true;
    return enqueue(async () => {
      if (current !== null) await stop(current);
      listeners.clear();
    });
  };

  return {
    mount,
    unmount,
    clear,
    resetDefaults,
    setShowTouchDetails,
    undo: () => invokeHistory('history.undo'),
    redo: () => invokeHistory('history.redo'),
    getSnapshot: () => snapshot,
    subscribe: (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    destroy,
  };
}
