/**
 * `installGestures` (B12 items 2–4): the wiring between the pure recogniser, the palm shield and the engine. The
 * recogniser and the shield have their own tests; these drive whole gestures through `install.recognizer` the way the
 * router does and check what reaches the engine: actions and gesture events, camera snaps, text-box blur, camera
 * claims, palm reports, `view.panHold`, the Apple Pencil, live settings and what `destroy()` releases.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Point } from '@/lib/pure/geometry';
import type { Scheduler } from '@/lib/scheduler';
import {
  DEFAULT_GESTURES,
  type GestureSettings,
  type NotebookHistory,
  type PrefsAccessor,
  type PrefsChange,
} from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { createFakeClock } from '@/test/data/fakeClock';
import { createActionRegistry } from '../actions/registry';
import type { ActionContext } from '../actions/types';
import { resolveInputConfig } from '../input/config';
import type {
  GestureContact,
  GestureEffect,
  GestureInput,
  GestureStep,
  PalmContactEvent,
} from '../input/gesture';
import type {
  CameraApi,
  CameraState,
  DeviceSettings,
  EngineStrings,
  GestureEvent,
  HistoryMeta,
  PalmThresholds,
} from '../types';
import { installGestures, type GesturesEnv, type GesturesInstall } from './index';
import { registerTapOwner } from './tapOwners';

const CONFIG = resolveInputConfig();
/** The fake clock's monotonic start: recogniser inputs and palm-shield events share this time base. */
const T0 = 1000;
const FIT = 1.25;
const VIEWPORT = { left: 100, top: 50, width: 800, height: 600 };
const WINDOW_WIDTH = 1024;
const ACTION_IDS = [
  'history.undo',
  'history.redo',
  'menu.context',
  'selection.selectAt',
  'tool.toggleEraser',
] as const;

function at(ms: number): number {
  return T0 + ms;
}

interface FakeElement {
  getAttribute(name: string): string | null;
  closest(selector: string): object | null;
  readonly blur: () => void;
}

interface RigOptions {
  readonly gestures?: Partial<GestureSettings>;
  readonly pencil?: unknown;
  readonly palm?: Partial<PalmThresholds>;
  readonly oneFingerMode?: DeviceSettings['oneFingerMode'];
  readonly standalone?: boolean;
  /** Another engine on the same registry registered `view.panHold` first. */
  readonly panHoldTaken?: boolean;
  /** `false`: strings without the hold-repeat labels and the `view.panHold` title. */
  readonly b12Strings?: boolean;
}

/** Drives `install.recognizer` the way the router does: one pending timer, `call` effects run in effect order. */
class Driver {
  state: unknown;
  timerAt = Number.POSITIVE_INFINITY;
  /** Every router effect (all but `timer` and `call`), in order. */
  readonly routed: GestureEffect[] = [];
  private readonly live = new Map<number, GestureContact>();

  constructor(private readonly install: GesturesInstall) {
    this.state = install.recognizer.initial();
  }

  private apply(step: GestureStep<unknown>): void {
    this.state = step.state;
    for (const e of step.effects) {
      if (e.kind === 'timer') this.timerAt = e.at;
      else if (e.kind === 'call') e.run();
      else {
        if (e.kind === 'claimTool') this.live.delete(e.id);
        this.routed.push(e);
      }
    }
  }

  /** The router timer fires for every deadline up to `t` (before `t` when not `inclusive`). */
  wait(t: number, inclusive = true): void {
    for (let guard = 0; guard < 200; guard += 1) {
      const due = this.timerAt;
      if (!(inclusive ? due <= t : due < t)) return;
      this.timerAt = Number.POSITIVE_INFINITY;
      const step = this.install.recognizer.tick?.(this.state, due, [...this.live.values()], CONFIG);
      if (step === undefined) throw new Error('the recogniser has no tick');
      this.apply(step);
    }
    throw new Error('the recogniser timer never settled');
  }

  private step(input: GestureInput): void {
    this.wait(input.t, false);
    this.apply(this.install.recognizer.step(this.state, input, CONFIG));
  }

  down(id: number, x: number, y: number, t: number): void {
    this.live.set(id, { id, x, y, t });
    this.step({ kind: 'down', id, t, contacts: [...this.live.values()] });
  }

  move(id: number, x: number, y: number, t: number): void {
    if (!this.live.has(id)) return;
    this.live.set(id, { id, x, y, t });
    this.step({ kind: 'move', t, contacts: [...this.live.values()] });
  }

  up(id: number, t: number): void {
    if (!this.live.delete(id)) return;
    this.step({ kind: 'up', id, t, contacts: [...this.live.values()] });
  }

  tap(id: number, x: number, y: number, t: number): void {
    this.down(id, x, y, t);
    this.up(id, t + 50);
  }

  kinds(): string[] {
    return this.routed.map((e) => e.kind);
  }
}

function rig(options: RigOptions = {}) {
  const clock = createFakeClock(1_700_000_000_000, T0);

  const actions = createActionRegistry({ strict: true });
  const disabled = new Set<string>();
  const runs: [string, ActionContext][] = [];
  const unregister = new Map<string, () => void>();
  for (const id of ACTION_IDS) {
    unregister.set(
      id,
      actions.register({
        id,
        title: id,
        group: 'edit',
        enabled: () => !disabled.has(id),
        run: (ctx) => {
          runs.push([id, ctx]);
        },
      }),
    );
  }
  if (options.panHoldTaken === true)
    actions.register({
      id: 'view.panHold',
      title: 'Theirs',
      group: 'view',
      enabled: () => true,
      run: () => undefined,
    });
  const theirPanHold = actions.get('view.panHold');

  let gestures: GestureSettings = { ...DEFAULT_GESTURES, ...options.gestures };
  let pencil: unknown = options.pencil ?? { doubleTap: 'system', squeeze: 'system' };
  const prefsReads: string[] = [];
  const prefsObservers = new Set<(change: PrefsChange) => void>();
  const prefs: Pick<PrefsAccessor, 'get' | 'observe'> = {
    get: ((key: string): unknown => {
      prefsReads.push(key);
      return key === 'gestures' ? gestures : key === 'pencil' ? pencil : undefined;
    }) as PrefsAccessor['get'],
    observe(cb) {
      prefsObservers.add(cb);
      return () => {
        prefsObservers.delete(cb);
      };
    },
  };

  let palm: Partial<PalmThresholds> = options.palm ?? {};
  let oneFingerMode: DeviceSettings['oneFingerMode'] = options.oneFingerMode ?? 'scroll';
  const deviceSubs = new Set<() => void>();
  const device: Pick<DeviceSettings, 'palm' | 'oneFingerMode' | 'subscribe'> = {
    get palm() {
      return palm;
    },
    get oneFingerMode() {
      return oneFingerMode;
    },
    subscribe(cb) {
      deviceSubs.add(cb);
      return () => {
        deviceSubs.delete(cb);
      };
    },
  };

  let cam: CameraState = { pageId: 'p1', topPt: 0, xPt: 0, zoom: FIT, fitWidth: true };
  let maxZoom = 4;
  const camera = {
    state: () => cam,
    zoom: () => cam.zoom,
    fitWidthZoom: () => FIT,
    isFitWidth: () => cam.fitWidth,
    maxZoom: () => maxZoom,
    setZoom: vi.fn((zoom: number, _anchor?: Point) => {
      cam = { ...cam, zoom, fitWidth: false };
    }),
    fitWidth: vi.fn(() => {
      cam = { ...cam, zoom: FIT, fitWidth: true };
    }),
    restore: vi.fn((state: CameraState) => {
      cam = state;
    }),
    reducedMotion: false,
  } satisfies Partial<CameraApi>;

  let onPage = true;
  let pageOpen = true;
  let strokes: string[] = [];
  let items: object[] = [];
  const strokesAt = vi.fn((_pageId: string, _at: Point, _tolerancePt: number) => strokes);
  const itemsAt = vi.fn((_pageId: string, _at: Point, _tolerancePt: number) => items);
  let tool: string | null = 'ballpoint';

  /** A focusable element; `canvasTextBox` is the only kind `blurText` may blur. */
  function element(kind: { editable: boolean; inTextLayer: boolean }): FakeElement {
    return {
      getAttribute: (name) => (name === 'contenteditable' && kind.editable ? 'true' : null),
      closest: (selector) => (selector === '.text-layer' && kind.inTextLayer ? {} : null),
      blur: vi.fn(),
    };
  }
  const canvasTextBox = element({ editable: true, inTextLayer: true });
  const insideViewport = new Set<FakeElement>([canvasTextBox]);
  let focused: FakeElement | null = null;
  const doc = {
    get activeElement() {
      return focused;
    },
    defaultView: { innerWidth: WINDOW_WIDTH },
  };
  const viewport = {
    ownerDocument: doc,
    contains: (node: unknown) => insideViewport.has(node as FakeElement),
    getBoundingClientRect: () => VIEWPORT,
  };

  const bridge = createFakeBridge({ caps: { standalone: options.standalone ?? true } });
  const router = { reclassifyAsPalm: vi.fn<(id: number) => void>(), setSpacePanActive: vi.fn() };
  const events: GestureEvent[] = [];
  const pulls: (number | null)[] = [];
  const strings: Partial<EngineStrings> =
    options.b12Strings === false
      ? {}
      : {
          undoRepeatHud: (count) => `Undo ×${String(count)}`,
          redoRepeatHud: (count) => `Redo ×${String(count)}`,
          panHold: 'Pan with Space',
        };

  const env: GesturesEnv = {
    router,
    camera: camera as Partial<CameraApi> as CameraApi,
    pages: {
      pageAt: (point: Point) =>
        onPage
          ? { pageId: 'p1', at: { x: point.x - VIEWPORT.left, y: point.y - VIEWPORT.top } }
          : null,
      page: () => (pageOpen ? {} : null),
    } as unknown as GesturesEnv['pages'],
    hit: { strokesAt, itemsAt } as unknown as GesturesEnv['hit'],
    tools: { activeId: () => tool } as unknown as GesturesEnv['tools'],
    actions,
    history: {} as NotebookHistory<HistoryMeta>,
    overlay: {
      element: { parentElement: viewport },
      request: () => undefined,
    } as unknown as GesturesEnv['overlay'],
    device: device as DeviceSettings,
    prefs: prefs as PrefsAccessor,
    bridge,
    scheduler: {} as Scheduler,
    clock,
    strings: strings as EngineStrings,
    announce: vi.fn(),
    emit: vi.fn(),
    emitGesture: (event) => {
      events.push(event);
    },
    // NEN-PULL-ADD: the end of the note is in view with nothing left to scroll.
    pullRoom: () => 0,
    setPull: (progress) => {
      pulls.push(progress);
    },
  };
  const install = installGestures(env);
  if (install === null) throw new Error('installGestures returned null');

  function contact(
    pointerType: PalmContactEvent['pointerType'],
    kind: PalmContactEvent['kind'],
    pointerId: number,
    client: Point,
    t: number,
    size: number,
  ): PalmContactEvent {
    return {
      kind,
      pointerId,
      pointerType,
      client,
      t,
      width: size,
      height: size,
      pressure: pointerType === 'pen' ? 0.5 : 0,
    };
  }

  return {
    install,
    pages: env.pages,
    overlay: env.overlay,
    clock,
    actions,
    disabled,
    runs,
    unregister: (id: string) => unregister.get(id)?.(),
    theirPanHold,
    prefsReads,
    prefsObservers,
    deviceSubs,
    camera,
    strokesAt,
    itemsAt,
    canvasTextBox,
    bridge,
    router,
    events,
    pulls,
    driver: () => new Driver(install),
    cam: () => cam,
    setCamera: (next: Partial<CameraState>) => {
      cam = { ...cam, ...next };
    },
    setMaxZoom: (zoom: number) => {
      maxZoom = zoom;
    },
    setHit: (next: {
      onPage?: boolean;
      pageOpen?: boolean;
      strokes?: string[];
      items?: object[];
    }) => {
      onPage = next.onPage ?? onPage;
      pageOpen = next.pageOpen ?? pageOpen;
      strokes = next.strokes ?? strokes;
      items = next.items ?? items;
    },
    setTool: (id: string | null) => {
      tool = id;
    },
    focus: (
      target: 'canvasTextBox' | 'outsideTextBox' | 'button' | 'editableOutsideLayer' | null,
    ) => {
      if (target === null) focused = null;
      else if (target === 'canvasTextBox') focused = canvasTextBox;
      else {
        const other = element({
          editable: target !== 'button',
          inTextLayer: target === 'outsideTextBox',
        });
        if (target !== 'outsideTextBox') insideViewport.add(other);
        focused = other;
      }
      return focused;
    },
    changePrefs: (next: { gestures?: Partial<GestureSettings>; pencil?: unknown }) => {
      if (next.gestures !== undefined) gestures = { ...gestures, ...next.gestures };
      if ('pencil' in next) pencil = next.pencil;
      for (const cb of [...prefsObservers]) cb({ keys: ['gestures', 'pencil'], origin: 'remote' });
    },
    changeDevice: (next: {
      palm?: Partial<PalmThresholds>;
      oneFingerMode?: DeviceSettings['oneFingerMode'];
    }) => {
      palm = next.palm ?? palm;
      oneFingerMode = next.oneFingerMode ?? oneFingerMode;
      for (const cb of [...deviceSubs]) cb();
    },
    touch: (
      kind: PalmContactEvent['kind'],
      id: number,
      client: Point,
      t: number,
      size = 10,
    ): ReturnType<GesturesInstall['palm']['see']> =>
      install.palm.see(contact('touch', kind, id, client, t, size)),
    pen: (kind: PalmContactEvent['kind'], client: Point, t: number) =>
      install.palm.see(contact('pen', kind, 99, client, t, 1)),
  };
}

type Rig = ReturnType<typeof rig>;

function twoFingerTap(d: Driver, start: number): void {
  d.down(1, 100, 100, at(start));
  d.down(2, 200, 100, at(start + 20));
  d.up(1, at(start + 100));
  d.up(2, at(start + 120));
}

function hold(d: Driver, fingers: 2 | 3): void {
  for (let i = 1; i <= fingers; i += 1) d.down(i, i * 50, 100, at((i - 1) * 10));
}

const GESTURE_CTX = { screen: 'editor', source: 'gesture' } as const;

describe('[GEST-1][HIST-1] installGestures: recognised gestures run their actions (J8, J10)', () => {
  it('a 2-finger tap undoes and a 3-finger tap redoes at the centroid, each reported once', () => {
    const r = rig();
    const d = r.driver();
    twoFingerTap(d, 0);
    d.down(1, 0, 0, at(1000));
    d.down(2, 90, 0, at(1010));
    d.down(3, 0, 90, at(1020));
    d.up(1, at(1100));
    d.up(2, at(1110));
    d.up(3, at(1120));
    expect(r.runs).toEqual([
      ['history.undo', { ...GESTURE_CTX, point: { x: 150, y: 100 } }],
      ['history.redo', { ...GESTURE_CTX, point: { x: 30, y: 30 } }],
    ]);
    expect(r.events).toEqual([
      { kind: 'undo2', at: r.clock.now(), actionId: 'history.undo' },
      { kind: 'redo3', at: r.clock.now(), actionId: 'history.redo' },
    ]);
  });

  it('a long press runs touch.longPress1 at the finger', () => {
    const r = rig();
    const d = r.driver();
    d.down(1, 320, 240, at(0));
    d.wait(at(450));
    expect(r.runs).toEqual([['menu.context', { ...GESTURE_CTX, point: { x: 320, y: 240 } }]]);
    expect(r.events).toEqual([{ kind: 'longPress1', at: r.clock.now(), actionId: 'menu.context' }]);
  });

  it('labels each hold-repeat step for the HUD pill: Undo ×n, Redo ×n', () => {
    const r = rig();
    const two = r.driver();
    hold(two, 2);
    // The second finger landed at 10: steps at 610 and 730 (hold.delayMs 600, holdRepeatMs 120).
    two.wait(at(730));
    const three = r.driver();
    hold(three, 3);
    three.wait(at(620));
    expect(r.runs.map(([id]) => id)).toEqual(['history.undo', 'history.undo', 'history.redo']);
    expect(r.events.map((e) => [e.kind, e.detail])).toEqual([
      ['undo2', { hold: true, count: 1, label: 'Undo ×1' }],
      ['undo2', { hold: true, count: 2, label: 'Undo ×2' }],
      ['redo3', { hold: true, count: 1, label: 'Redo ×1' }],
    ]);
  });

  it('reports hold steps without a label when the strings have none, or when the action is not undo or redo', () => {
    const plain = rig({ b12Strings: false });
    const d = plain.driver();
    hold(d, 2);
    d.wait(at(610));
    expect(plain.events.map((e) => e.detail)).toEqual([{ hold: true, count: 1 }]);

    const other = rig({ gestures: { 'touch.hold2': 'menu.context' } });
    const o = other.driver();
    hold(o, 2);
    o.wait(at(610));
    expect(other.runs.map(([id]) => id)).toEqual(['menu.context']);
    expect(other.events.map((e) => e.detail)).toEqual([{ hold: true, count: 1 }]);
  });

  it.each<[string, (r: Rig) => void]>([
    [
      'is disabled',
      (r) => {
        r.disabled.add('history.undo');
      },
    ],
    [
      'is unregistered after the hold began',
      (r) => {
        r.unregister('history.undo');
      },
    ],
    [
      'throws in enabled()',
      (r) => {
        r.unregister('history.undo');
        r.actions.register({
          id: 'history.undo',
          title: 'Undo',
          group: 'history',
          enabled: () => {
            throw new Error('enabled failed');
          },
          run: () => undefined,
        });
      },
    ],
  ])(
    'a hold whose action %s reports the gesture once with count 0 and runs nothing',
    (_label, arrange) => {
      const r = rig();
      const d = r.driver();
      hold(d, 2);
      arrange(r);
      d.wait(at(5000));
      expect(r.runs).toEqual([]);
      expect(r.events).toEqual([
        {
          kind: 'undo2',
          at: r.clock.now(),
          actionId: 'history.undo',
          detail: { hold: true, count: 0 },
        },
      ]);
    },
  );

  it('reads the synced gesture settings once, and again after a prefs change', () => {
    const r = rig();
    const d = r.driver();
    twoFingerTap(d, 0);
    twoFingerTap(d, 1000);
    expect(r.prefsReads.filter((key) => key === 'gestures')).toHaveLength(1);
    r.changePrefs({ gestures: { 'touch.tap2': 'history.redo' } });
    twoFingerTap(d, 2000);
    expect(r.runs.map(([id]) => id)).toEqual(['history.undo', 'history.undo', 'history.redo']);
    expect(r.prefsReads.filter((key) => key === 'gestures')).toHaveLength(2);
  });

  it('uses the synced hold.delayMs', () => {
    const r = rig({ gestures: { 'hold.delayMs': 400 } });
    const d = r.driver();
    hold(d, 2);
    d.wait(at(409));
    expect(r.runs).toEqual([]);
    d.wait(at(410));
    expect(r.runs.map(([id]) => id)).toEqual(['history.undo']);
  });
});

describe('[GEST-1] installGestures: empty-canvas double tap (J11)', () => {
  /** Two taps 150 ms apart; the first one selects when its arrival window closes. */
  function doubleTap(d: Driver, start: number, point: Point = { x: 300, y: 300 }): void {
    d.tap(1, point.x, point.y, at(start));
    d.wait(at(start + 75));
    d.tap(2, point.x, point.y, at(start + 150));
    d.wait(at(start + 1000));
  }

  it('fit width goes to 2× fit around the tap; the next double tap goes back to fit width', () => {
    const r = rig();
    const d = r.driver();
    doubleTap(d, 0);
    expect(r.camera.setZoom).toHaveBeenCalledWith(2 * FIT, { x: 300, y: 300 });
    expect(r.cam()).toMatchObject({ zoom: 2 * FIT, fitWidth: false });
    doubleTap(d, 2000);
    expect(r.camera.fitWidth).toHaveBeenCalledTimes(1);
    expect(r.cam()).toMatchObject({ zoom: FIT, fitWidth: true });
    expect(r.events.filter((e) => e.kind === 'doubleTap1')).toEqual([
      { kind: 'doubleTap1', at: r.clock.now() },
      { kind: 'doubleTap1', at: r.clock.now() },
    ]);
    // The first tap of each pair selected.
    expect(r.runs.map(([id]) => id)).toEqual(['selection.selectAt', 'selection.selectAt']);
  });

  it('comes back to the zoom it left fit width from', () => {
    const r = rig();
    r.setCamera({ zoom: 1.8, fitWidth: false });
    const d = r.driver();
    doubleTap(d, 0);
    expect(r.cam()).toMatchObject({ zoom: FIT, fitWidth: true });
    doubleTap(d, 2000, { x: 400, y: 200 });
    expect(r.camera.setZoom).toHaveBeenLastCalledWith(1.8, { x: 400, y: 200 });
  });

  it('caps 2× fit at the maximum zoom, and treats a zoom within 0.001 of fit as fit', () => {
    const r = rig();
    r.setMaxZoom(2);
    const d = r.driver();
    doubleTap(d, 0);
    expect(r.camera.setZoom).toHaveBeenLastCalledWith(2, { x: 300, y: 300 });

    const near = rig();
    near.setCamera({ zoom: FIT + 0.0005, fitWidth: false });
    const n = near.driver();
    doubleTap(n, 0);
    doubleTap(n, 2000);
    expect(near.camera.setZoom).toHaveBeenLastCalledWith(2 * FIT, { x: 300, y: 300 });
  });

  it.each<[string, Parameters<Rig['setHit']>[0], boolean]>([
    ['off a page', { onPage: false }, true],
    ['on a page whose document is not open', { pageOpen: false }, true],
    ['on an empty page', {}, true],
    ['over ink', { strokes: ['s1'] }, false],
    ['over an item', { items: [{ id: 'i1' }] }, false],
  ])('a double tap %s toggles the zoom: %s', (_label, hit, zooms) => {
    const r = rig();
    r.setHit(hit);
    doubleTap(r.driver(), 0);
    expect(r.events.some((e) => e.kind === 'doubleTap1')).toBe(zooms);
    expect(r.camera.setZoom).toHaveBeenCalledTimes(zooms ? 1 : 0);
  });

  it('looks for ink and items within 8 pt on screen, in page pt at the current zoom', () => {
    const r = rig();
    doubleTap(r.driver(), 0);
    expect(r.strokesAt).toHaveBeenCalledWith('p1', { x: 200, y: 250 }, 8 / FIT);
    expect(r.itemsAt).toHaveBeenCalledWith('p1', { x: 200, y: 250 }, 8 / FIT);
  });
});

describe('[GEST-1] installGestures: fast pinch to fit width (pinch.snapFit)', () => {
  /** A closing pinch (fast when the lift comes right after the last move). */
  function pinch(d: Driver, liftAt: number): void {
    d.down(1, 100, 100, at(0));
    d.down(2, 300, 100, at(10));
    d.move(2, 285, 100, at(110));
    d.move(2, 270, 100, at(120));
    d.move(2, 255, 100, at(130));
    d.up(2, at(liftAt));
  }

  it.each<[string, Partial<CameraState>, number, Partial<GestureSettings>, boolean]>([
    ['a fast pinch ending below 0.9 × fit', { zoom: 1.124, fitWidth: false }, 140, {}, true],
    ['a fast pinch ending at 0.9 × fit', { zoom: 0.9 * FIT, fitWidth: false }, 140, {}, false],
    ['a slow pinch', { zoom: 1, fitWidth: false }, 300, {}, false],
    ['a fast pinch at fit width', { zoom: 1, fitWidth: true }, 140, {}, false],
    [
      'a fast pinch with pinch.snapFit off',
      { zoom: 1, fitWidth: false },
      140,
      { 'pinch.snapFit': false },
      false,
    ],
  ])('%s snaps to fit width: %s', (_label, camera, liftAt, gestures, snaps) => {
    const r = rig({ gestures });
    const d = r.driver();
    r.setCamera(camera);
    pinch(d, liftAt);
    expect(r.camera.fitWidth).toHaveBeenCalledTimes(snaps ? 1 : 0);
    expect(r.events.filter((e) => e.kind === 'pinchFit')).toHaveLength(snaps ? 1 : 0);
  });
});

describe('[GEST-1][TXT-1] installGestures: canvas text boxes', () => {
  it('[GEST-1][TXT-1] a tap owner registered on the overlay takes the 1-finger tap from its raw down', () => {
    const r = rig();
    let armed = true;
    const off = registerTapOwner(r.overlay, () => armed);
    const d = r.driver();
    // The shield samples the owner at the raw down; B5 then disarms on the raw up.
    expect(r.touch('down', 1, { x: 300, y: 300 }, at(0))).toBe('hold');
    d.down(1, 300, 300, at(0));
    r.touch('up', 1, { x: 300, y: 300 }, at(30));
    armed = false;
    d.up(1, at(30));
    d.wait(at(1000));
    expect(r.runs).toEqual([]);
    expect(r.events).toEqual([]);
    // A touch that lands once the owner let go taps as usual.
    r.clock.advance(1000);
    r.touch('down', 2, { x: 300, y: 300 }, at(2000));
    d.tap(2, 300, 300, at(2000));
    d.wait(at(3000));
    expect(r.runs).toEqual([['selection.selectAt', { ...GESTURE_CTX, point: { x: 300, y: 300 } }]]);
    // Unregistered, an owner that still answers true owns nothing.
    armed = true;
    off();
    r.touch('down', 3, { x: 300, y: 300 }, at(4000));
    d.tap(3, 300, 300, at(4000));
    d.wait(at(5000));
    expect(r.runs.map(([id]) => id)).toEqual(['selection.selectAt', 'selection.selectAt']);
  });

  it('blurs the focused canvas text box before a Draw-mode touch reaches the tool', () => {
    const r = rig({ oneFingerMode: 'draw' });
    r.focus('canvasTextBox');
    const d = r.driver();
    d.down(1, 300, 300, at(0));
    expect(r.canvasTextBox.blur).toHaveBeenCalledTimes(1);
    expect(d.routed).toEqual([{ kind: 'claimTool', id: 1 }]);
  });

  it.each([
    ['a text box outside the canvas', 'outsideTextBox'],
    ['an editable element outside the text layer', 'editableOutsideLayer'],
    ['a button', 'button'],
    ['nothing', null],
  ] as const)('leaves %s alone', (_label, target) => {
    const r = rig({ oneFingerMode: 'draw' });
    const focused = r.focus(target);
    r.driver().down(1, 300, 300, at(0));
    if (focused !== null) expect(focused.blur).not.toHaveBeenCalled();
    expect(r.canvasTextBox.blur).not.toHaveBeenCalled();
  });
});

describe('[GEST-1] installGestures: camera claims reach the palm shield (ADR-0006 §2 rule 4, E3)', () => {
  it('a pen landing within penArrivalMs of a 1-finger scroll rolls the camera back to where it began', () => {
    const r = rig({ palm: { grazingMs: 0 } });
    const before = r.cam();
    const d = r.driver();
    expect(r.touch('down', 1, { x: 300, y: 300 }, at(0))).toBe('pass');
    d.down(1, 300, 300, at(0));
    d.move(1, 300, 320, at(20));
    expect(d.kinds()).toEqual(['claimCamera']);
    expect(r.events.map((e) => e.kind)).toEqual(['scroll1']);
    r.setCamera({ topPt: 120 });
    r.pen('down', { x: 500, y: 500 }, at(749));
    expect(r.camera.restore).toHaveBeenCalledWith(before);
    expect(r.events.at(-1)).toEqual({
      kind: 'palm',
      at: r.clock.now(),
      detail: { reason: 'pen', pointerId: 1 },
    });
  });

  it('a pen landing later leaves the camera where the scroll took it', () => {
    const r = rig({ palm: { grazingMs: 0 } });
    const d = r.driver();
    r.touch('down', 1, { x: 300, y: 300 }, at(0));
    d.down(1, 300, 300, at(0));
    d.move(1, 300, 320, at(20));
    r.setCamera({ topPt: 120 });
    r.pen('down', { x: 500, y: 500 }, at(750));
    expect(r.camera.restore).not.toHaveBeenCalled();
    expect(r.cam().topPt).toBe(120);
  });

  it('a finger joining the scroll joins the claim, so the rollback survives the first finger lifting', () => {
    const r = rig({ palm: { grazingMs: 0 } });
    const before = r.cam();
    const d = r.driver();
    r.touch('down', 1, { x: 300, y: 300 }, at(0));
    d.down(1, 300, 300, at(0));
    d.move(1, 300, 320, at(20));
    r.touch('down', 2, { x: 400, y: 320 }, at(40));
    d.down(2, 400, 320, at(40));
    r.touch('up', 1, { x: 300, y: 320 }, at(60));
    d.up(1, at(60));
    r.setCamera({ topPt: 80 });
    r.pen('down', { x: 500, y: 500 }, at(300));
    expect(r.camera.restore).toHaveBeenCalledWith(before);
  });
});

describe('[GEST-1][GEST-3] installGestures: gesture events (J8)', () => {
  it.each([
    ['ballpoint', true],
    ['highlighter', true],
    ['eraser', false],
    ['lasso', false],
    [null, false],
  ] as const)(
    'a 1-finger scroll with %s active reports scroll1, then drag1 with inkTool %s',
    (tool, ink) => {
      const r = rig();
      r.setTool(tool);
      const d = r.driver();
      d.down(1, 300, 300, at(0));
      d.move(1, 300, 320, at(20));
      d.up(1, at(400));
      expect(r.events).toEqual([
        { kind: 'scroll1', at: r.clock.now() },
        { kind: 'drag1', at: r.clock.now(), detail: { mode: 'scroll', inkTool: ink } },
      ]);
    },
  );

  it('reports a palm with its reason and pointer id', () => {
    const r = rig();
    expect(r.touch('down', 4, { x: 300, y: 300 }, at(0), 115)).toBe('reject');
    expect(r.events).toEqual([
      { kind: 'palm', at: r.clock.now(), detail: { reason: 'size', pointerId: 4 } },
    ]);
  });

  it('guards both window edges in a Safari tab only, reading caps.standalone and the window width live (rule 7)', () => {
    const r = rig({ standalone: false });
    expect(r.install.palm.edgeGuarded?.(24)).toBe(true);
    expect(r.install.palm.edgeGuarded?.(24.01)).toBe(false);
    expect(r.install.palm.edgeGuarded?.(WINDOW_WIDTH - 24)).toBe(true);
    expect(r.install.palm.edgeGuarded?.(WINDOW_WIDTH - 24.01)).toBe(false);
    expect(r.touch('down', 5, { x: 10, y: 300 }, at(0))).toBe('reject');
    expect(r.events.at(-1)?.detail).toEqual({ reason: 'edge', pointerId: 5 });
    r.bridge.setCaps({ standalone: true });
    expect(r.install.palm.edgeGuarded?.(0)).toBe(false);
  });
});

describe('[GEST-1] installGestures: live device settings', () => {
  it('applies palm settings at once, clamped to their ranges', () => {
    const r = rig();
    // Probes are spaced past multiFingerArrivalMs (75 ms) so each tests its own threshold independently (HF4c rank 3).
    r.changeDevice({ oneFingerMode: 'draw' });
    expect(r.touch('down', 1, { x: 300, y: 300 }, at(0), 80)).not.toBe('reject');
    r.changeDevice({ palm: { contactSizePt: 64 } });
    expect(r.touch('down', 2, { x: 300, y: 300 }, at(100), 65)).toBe('reject');
    // 10 pt is below the 64 pt minimum: the shield uses 64.
    r.changeDevice({ palm: { contactSizePt: 10 } });
    expect(r.touch('down', 3, { x: 300, y: 300 }, at(200), 64)).not.toBe('reject');
    expect(r.touch('down', 4, { x: 300, y: 300 }, at(300), 64.5)).toBe('reject');
  });

  it('reads the 1-finger mode at each touch', () => {
    const r = rig();
    const d = r.driver();
    d.down(1, 300, 300, at(0));
    d.up(1, at(50));
    d.wait(at(1000));
    r.changeDevice({ oneFingerMode: 'draw' });
    d.down(2, 300, 300, at(2000));
    expect(d.routed).toEqual([{ kind: 'claimTool', id: 2 }]);
  });
});

describe('[GEST-4] installGestures: view.panHold (ADR-0006 §5)', () => {
  it('registers a display-only Space shortcut that drives the router Space pan', async () => {
    const r = rig();
    expect(r.actions.get('view.panHold')).toMatchObject({
      title: 'Pan with Space',
      group: 'view',
      shortcuts: [{ key: ' ' }],
      displayOnly: true,
    });
    const ctx = { screen: 'editor', source: 'keyboard' } as const;
    await r.actions.invoke('view.panHold', ctx, { active: true });
    await r.actions.invoke('view.panHold', ctx, { active: false });
    await r.actions.invoke('view.panHold', ctx);
    expect(r.router.setSpacePanActive.mock.calls).toEqual([[true], [false], [false]]);
    r.install.destroy();
    expect(r.actions.get('view.panHold')).toBeUndefined();
  });

  it('keeps the view.panHold another engine registered first, also after destroy (J5)', () => {
    const r = rig({ panHoldTaken: true });
    expect(r.theirPanHold).toBeDefined();
    expect(r.actions.get('view.panHold')).toBe(r.theirPanHold);
    r.install.destroy();
    expect(r.actions.get('view.panHold')).toBe(r.theirPanHold);
  });

  it('has an empty title when the strings have none', () => {
    expect(rig({ b12Strings: false }).actions.get('view.panHold')?.title).toBe('');
  });
});

describe('[GEST-2] installGestures: Apple Pencil (ADR-0006 §4)', () => {
  it('runs a double-tap at the viewport centre, then at the last pen point once the pen has been seen', () => {
    const r = rig();
    r.bridge.emitPencilTap({ preferredAction: 'switchEraser' });
    r.pen('hover', { x: 10, y: 20 }, at(0));
    r.bridge.emitPencilTap({ preferredAction: 'switchEraser' });
    const ctx = { screen: 'editor', source: 'pencil' } as const;
    expect(r.runs).toEqual([
      ['tool.toggleEraser', { ...ctx, point: { x: 500, y: 350 } }],
      ['tool.toggleEraser', { ...ctx, point: { x: 10, y: 20 } }],
    ]);
  });

  it('reads the Pencil prefs once, and again after a prefs change', () => {
    const r = rig({ pencil: { doubleTap: 'off', squeeze: 'off' } });
    r.bridge.emitPencilTap({ preferredAction: 'switchEraser' });
    r.bridge.emitPencilTap({ preferredAction: 'switchEraser' });
    expect(r.runs).toEqual([]);
    expect(r.prefsReads.filter((key) => key === 'pencil')).toHaveLength(1);
    r.changePrefs({ pencil: { doubleTap: 'eraserToggle', squeeze: 'off' } });
    r.bridge.emitPencilTap({ preferredAction: 'ignore' });
    expect(r.runs.map(([id]) => id)).toEqual(['tool.toggleEraser']);
    expect(r.prefsReads.filter((key) => key === 'pencil')).toHaveLength(2);
  });
});

describe('[GEST-1] installGestures: destroy', () => {
  it('releases the device, prefs, view.panHold and Pencil subscriptions and the shield, once', () => {
    const r = rig();
    expect(r.deviceSubs.size).toBe(1);
    expect(r.prefsObservers.size).toBe(1);
    r.install.destroy();
    r.install.destroy();
    expect(r.deviceSubs.size).toBe(0);
    expect(r.prefsObservers.size).toBe(0);
    expect(r.actions.get('view.panHold')).toBeUndefined();
    r.bridge.emitPencilTap({ preferredAction: 'switchEraser' });
    expect(r.runs).toEqual([]);
    // A destroyed shield lets everything pass and reports nothing.
    expect(r.touch('down', 1, { x: 300, y: 300 }, at(0), 120)).toBe('pass');
    expect(r.events).toEqual([]);
  });
});

describe('pull past the last page: the host guards (NEN-PULL-ADD)', () => {
  const PAGES = [{ id: 'p1' }, { id: 'p2' }];

  /** A rig with the add-page and presentation actions, after one slow pull of 200 pt past the end. */
  function pull(options: { writable?: boolean; presenting?: boolean; editing?: boolean } = {}) {
    const r = rig();
    const added: unknown[] = [];
    r.actions.register<unknown>({
      id: 'page.insertAfter',
      title: 'Insert',
      group: 'pages',
      enabled: () => options.writable !== false,
      run: (_ctx, args) => {
        added.push(args);
      },
    });
    r.actions.register({
      id: 'view.presentToggle',
      title: 'Present',
      group: 'view',
      enabled: () => true,
      checked: () => options.presenting === true,
      run: () => undefined,
    });
    Object.assign(r.pages, { list: () => PAGES });
    if (options.editing === true) r.focus('canvasTextBox');
    const d = r.driver();
    d.down(1, 300, 600, at(0));
    d.move(1, 300, 590, at(20));
    for (let i = 1; i <= 10; i += 1) d.move(1, 300, 590 - i * 20, at(20 + i * 100));
    d.up(1, at(1400));
    return { r, added };
  }

  it('adds one page after the last one', () => {
    const { r, added } = pull();
    expect(added).toEqual([{ pageId: 'p2' }]);
    expect(r.pulls.at(-1)).toBeNull();
    expect(r.pulls).toContain(1);
  });

  it.each([
    ['a read-only note', { writable: false }],
    ['presentation mode', { presenting: true }],
    ['a text box being edited', { editing: true }],
  ])('does nothing and shows no sign with %s', (_name, options) => {
    const { r, added } = pull(options);
    expect(added).toEqual([]);
    expect(r.pulls).toEqual([]);
  });
});
