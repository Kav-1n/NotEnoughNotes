// @vitest-environment jsdom
/**
 * The palm shield's grazing buffer on a real engine (B12-fix rulings 1 and 2; probes P5b and P4b of the B12 review).
 * `createEngine` runs with its real installs (router, palm shield, recogniser), no module mocks, in 1-finger Draw mode.
 * The pen is the test fixture pen (`src/test/fixturePen.ts`) registered as the default tool: B12 imports no B3 module
 * (J16), and the defects under test sit between the shield, the router and whichever tool receives the replayed
 * contact. Events go through `Router.inject` stamped with the engine clock, which also drives the shield's timers.
 */
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmitter } from '@/lib/emitter';
import { createScheduler } from '@/lib/scheduler';
import { notebookDocId, notebookOf, pageDocId, prefsOf } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { createFakeClock, createManualFrames } from '@/test/data';
import { createFixturePen, FIXTURE_PEN_ID } from '@/test/fixturePen';
import { createRecordingContext } from '@/test/recordingContext';
import { createActionRegistry } from '../actions';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createEngine, engineRuntime } from '../core/engine';
import { subscribeGestureEvents } from '../gestures/events';
import { touchVerdict } from '../gestures/touchVerdicts';
import { selectionExtension } from '../selection';
import type { RawPointerKind } from '../input/router';
import {
  createBackgroundRegistry,
  createEngineExtensionRegistry,
  createItemKindRegistry,
  createStrokeFilterRegistry,
  createToolRegistry,
} from '../registries';
import type {
  EngineDeps,
  EngineExtensionContext,
  GestureEvent,
  OverlayApi,
  PalmThresholds,
  Point,
  ToolFactory,
} from '../types';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

type RecordingContext = ReturnType<typeof createRecordingContext>;

interface RigOptions {
  /** Device palm overrides (`DeviceSettings.palm`). */
  readonly palm?: Partial<PalmThresholds>;
  /** The page's document never opens. */
  readonly unopened?: boolean;
  readonly oneFingerMode?: 'draw' | 'scroll' | 'nothing';
  readonly pageCount?: number;
  /** Adds this delay (ms) to 50 ms grazing timers to test late shield release vs router tick (HF4c finding 14). */
  readonly grazingTimerLateMs?: number;
  /** Registers `selectionExtension` so actions such as `selection.moveHere` and `selection.moveTo` are live. */
  readonly selectionActions?: boolean;
}

/** Where the contacts land, in page pt (well inside the page and away from the Safari-tab edge bands). */
const AT: Point = { x: 200, y: 240 };

async function rig(options: RigOptions = {}) {
  const rawClock = createFakeClock();
  const lateMs = options.grazingTimerLateMs ?? 0;
  let lateThreshold = Number.POSITIVE_INFINITY;
  const clock =
    lateMs === 0
      ? rawClock
      : {
          ...rawClock,
          setTimer(delayMs: number, callback: () => void) {
            const delayed = delayMs === 50 && rawClock.monotonic() > lateThreshold;
            return rawClock.setTimer(delayed ? delayMs + lateMs : delayMs, callback);
          },
        };
  const frames = createManualFrames();
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, clock);
  const notebookId = 'palm-notebook';
  const id = notebookDocId(notebookId);
  const doc = await docs.open(id);
  const page = notebookOf(doc, kit.model).pages.create({ id: 'palm-page' });
  for (let i = 1; i < (options.pageCount ?? 1); i += 1) {
    notebookOf(doc, kit.model).pages.create({ id: `palm-page-${String(i + 1)}` });
  }
  docs.release(id);
  if (options.unopened === true) {
    docs.fail(pageDocId(page.id));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  }
  const container = document.createElement('div');
  document.body.append(container);
  // One recording context per canvas, so the wet layer's draws can be told apart from the tiles'.
  const contexts = new WeakMap<HTMLCanvasElement, RecordingContext>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    let context = contexts.get(this);
    if (context === undefined) {
      context = createRecordingContext();
      contexts.set(this, context);
    }
    return context as unknown as CanvasRenderingContext2D;
  });
  const downs: number[] = [];
  const penEvents: string[] = [];
  const pen: ToolFactory = (ctx) => {
    const inner = createFixturePen(ctx);
    return {
      ...inner,
      onPointerDown(p) {
        downs.push(p.pointerId);
        if (p.pointerId === 99) penEvents.push('down');
        inner.onPointerDown(p);
      },
      onPointerMove(p) {
        if (p.pointerId === 99) penEvents.push('move');
        inner.onPointerMove(p);
      },
      onPointerUp(p) {
        if (p.pointerId === 99) penEvents.push('up');
        inner.onPointerUp(p);
      },
      onPointerCancel(p, reason) {
        if (p.pointerId === 99) penEvents.push(`cancel:${reason}`);
        inner.onPointerCancel(p, reason);
      },
    };
  };
  const tools = createToolRegistry();
  tools.register(FIXTURE_PEN_ID, pen);
  const announce = vi.fn<(message: string) => void>();
  const deviceChanged = createEmitter();
  const bridge = createFakeBridge();
  const extensions = createEngineExtensionRegistry();
  let extCtx: EngineExtensionContext | null = null;
  extensions.register('hf4d-test-hook', (ctx) => {
    extCtx = ctx;
    return { destroy: () => undefined };
  });
  if (options.selectionActions === true) {
    extensions.register('b3s.selection', selectionExtension);
  }
  const deps: EngineDeps = {
    ...kit,
    docs,
    notebookId,
    container,
    bridge,
    scheduler: createScheduler({ clock, frames }),
    prefs: prefsOf(new Y.Doc({ guid: 'prefs' }), kit.model),
    tools,
    backgrounds: createBackgroundRegistry(),
    items: createItemKindRegistry(),
    extensions,
    strokeFilters: createStrokeFilterRegistry(),
    actions: createActionRegistry(),
    announce,
    device: {
      oneFingerMode: options.oneFingerMode ?? 'draw',
      palm: options.palm ?? {},
      hoverPreview: false,
      handedness: 'right',
      penSeen: false,
      markPenSeen: vi.fn(),
      subscribe: (cb) => deviceChanged.subscribe(cb),
      edgeProtection: 'none',
    },
    strings: {
      pageUnavailable: 'Page unavailable',
      undo: 'Undo',
      redo: 'Redo',
      ballpoint: 'Ballpoint',
      none: 'None',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      zoomFit: 'Fit width',
      zoom100: 'Actual size',
      pageNext: 'Next page',
      pagePrev: 'Previous page',
      canvasLabel: 'Notebook',
      pageInkLabel: 'Ink',
      strokeLabel: 'Stroke',
      pageLabel: (index, total) => [index, total].join(' / '),
      undoAnnounce: (label) => `Undid ${label}`,
      redoAnnounce: (label) => `Redid ${label}`,
      historyTyping: 'typing',
      pen: 'Pen',
      fountain: 'Fountain',
      fineliner: 'Fineliner',
      highlighter: 'Highlighter',
      eraser: 'Eraser',
      shapes: 'Shapes',
      previousTool: 'Switch back to previous tool',
      toggleEraser: 'Toggle eraser',
      widthDecrease: 'Decrease stroke width',
      widthIncrease: 'Increase stroke width',
      nextPreset: 'Next preset or color',
      clearPage: 'Clear page',
      eraseLabel: 'Erase',
      shapeLabel: 'Shape',
      applyPreset: (n) => `Apply preset ${String(n)}`,
    },
  };
  let nextFrame = 0;
  const engineFrames = new Map<number, () => void>();
  const engine = createEngine(deps, {
    frames: {
      request(cb) {
        const frame = ++nextFrame;
        const unsubscribe = frames.request(() => {
          engineFrames.delete(frame);
          cb(clock.monotonic());
        });
        engineFrames.set(frame, unsubscribe);
        return frame;
      },
      cancel(frame) {
        engineFrames.get(frame)?.();
        engineFrames.delete(frame);
      },
    },
    measure: () => ({ left: 20, top: 30, width: 600, height: 800 }),
    makePath: () => ({
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      quadraticCurveTo: vi.fn(),
    }),
  });
  const events: GestureEvent[] = [];
  const unsubscribe = subscribeGestureEvents(engine, (event) => events.push(event));
  const ready = engine.mount();
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
    frames.step();
  }
  await ready;
  const runtime = engineRuntime(engine);
  const router = runtime?.router();
  const client = runtime?.camera.toClient(page.id, AT);
  if (!runtime || !router || !client) throw new Error('Engine did not start');
  // The contacts start a second into the engine's clock.
  clock.advance(1000);
  const t0 = clock.monotonic();
  lateThreshold = t0 + 10;
  const wet = container.querySelector<HTMLCanvasElement>('canvas.wet');
  if (wet === null) throw new Error('No wet ink layer');

  /** A raw contact event stamped `ms` after `t0` (the clock itself is moved with `at`). */
  function send(
    pointerType: 'touch' | 'pen',
    kind: RawPointerKind,
    pointerId: number,
    ms: number,
    size = 10,
    pt?: Point,
  ): void {
    const lifted = kind === 'up' || kind === 'cancel' || kind === 'hover';
    const sample = {
      x: pt?.x ?? client?.x ?? 0,
      y: pt?.y ?? client?.y ?? 0,
      t: t0 + ms,
      buttons: lifted ? 0 : 1,
      pressure: lifted ? 0 : 0.5,
      tiltX: 0,
      tiltY: 0,
      twist: 0,
    };
    router?.inject({
      ...sample,
      kind,
      pointerType,
      pointerId,
      button: 0,
      width: size,
      height: size,
      shiftKey: false,
      altKey: false,
      samples: [sample],
      predicted: [],
    });
  }

  return {
    engine,
    router,
    bridge,
    actions: deps.actions,
    tools,
    selectTool: (toolId: string) => extCtx?.tools.select(toolId) ?? false,
    /** The overlay every extension gets (`EngineExtensionContext.overlay`), `null` before the engine started. */
    overlay: (): OverlayApi | null => extCtx?.overlay ?? null,
    selectStrokes: (strokeIds: readonly string[]) =>
      extCtx?.selection.set({ empty: false, pageId: page.id, strokeIds, itemIds: [] }),
    page: () => runtime.pages.page(page.id),
    announce,
    downs,
    penEvents,
    events,
    container,
    t0,
    /** Moves the engine clock to `ms` after `t0`, firing the shield's and recogniser's due timers on the way. */
    at(ms: number): void {
      const target = t0 + ms;
      while (clock.monotonic() < target) clock.advance(1);
    },
    /** Advances the engine monotonic clock in one step (models clock skew vs event timeStamp). */
    jump(ms: number): void {
      clock.advance(ms);
    },
    touch(kind: RawPointerKind, pointerId: number, ms: number, size?: number, pt?: Point): void {
      send('touch', kind, pointerId, ms, size, pt);
    },
    pen(kind: RawPointerKind, ms: number, pt?: Point): void {
      send('pen', kind, 99, ms, 0.5, pt);
    },
    camera() {
      return runtime.camera.state();
    },
    strokes(): number {
      return runtime.pages.page(page.id)?.strokeIds().length ?? 0;
    },
    wetFills(): number {
      return contexts.get(wet)?.calls('fill').length ?? 0;
    },
    palms(): { readonly reason: unknown; readonly pointerId: unknown }[] {
      return events
        .filter((event) => event.kind === 'palm')
        .map((event) => ({ reason: event.detail?.reason, pointerId: event.detail?.pointerId }));
    },
    async destroy(): Promise<void> {
      unsubscribe();
      await engine.destroy();
    },
  };
}

describe('[GEST-1] palm shield on a real engine: every touch survives its own window (B12-fix ruling 1)', () => {
  it('P5b: a grazing touch that lands after a palm emptied the group draws nothing before a Pencil hover', async () => {
    const r = await rig();
    // Touch 1 lands small, grows into a palm at 5 ms and lifts at 10 ms.
    r.touch('down', 1, 0, 30);
    r.at(5);
    r.touch('move', 1, 5, 104.2);
    r.at(10);
    r.touch('up', 1, 10);
    // Touch 2 grazes the glass at 48–49 ms; the Pencil hovers in at 55 ms, inside Touch 2's window (to 98 ms).
    r.at(48);
    r.touch('down', 2, 48, 30);
    r.at(49);
    r.touch('up', 2, 49);
    r.at(55);
    r.pen('hover', 55);
    r.at(400);
    expect(r.strokes()).toBe(0);
    expect(r.downs).toEqual([]);
    // Touch 1 was a palm by size before; Touch 2 is the one palm the Pencil's arrival makes.
    expect(r.palms()).toEqual([
      { reason: 'size', pointerId: 1 },
      { reason: 'pen', pointerId: 2 },
    ]);
    expect(r.router.liveTokens).toBe(0);
    await r.destroy();
  });

  it('a touch that survives its window still draws (the fix holds nothing back)', async () => {
    const r = await rig();
    r.touch('down', 1, 0, 10);
    r.at(30);
    r.touch('move', 1, 30, 10);
    r.at(80);
    r.touch('up', 1, 80);
    r.at(200);
    expect(r.downs).toEqual([1]);
    // The wet layer drew it (so `wetFills() === 0` below means no wet ink at all).
    expect(r.wetFills()).toBeGreaterThan(0);
    expect(r.strokes()).toBe(1);
    expect(r.palms()).toEqual([]);
    await r.destroy();
  });
});

describe('[GEST-1] palm shield on a real engine: pointercancel on a held touch (B12-fix ruling 2)', () => {
  type Rig = Awaited<ReturnType<typeof rig>>;

  /** Nothing of the cancelled touch reached a tool, the wet layer, the page, the status or the gesture events. */
  function expectDropped(r: Rig): void {
    expect(r.strokes()).toBe(0);
    expect(r.downs).toEqual([]);
    expect(r.wetFills()).toBe(0);
    expect(r.announce).not.toHaveBeenCalledWith('Page unavailable');
    expect(r.engine.getSnapshot('status').pageUnavailable).toBe(false);
    // Not a palm (no `palm` event) and no finger-draw tip (it follows `drag1` events).
    expect(r.events.filter((event) => event.kind === 'palm' || event.kind === 'drag1')).toEqual([]);
    expect(r.router.liveTokens).toBe(0);
  }

  it.each([false, true])(
    'P4b: a touch cancelled at 70 ms of a 100 ms window is dropped, not replayed (unopened page: %s)',
    async (unopened) => {
      const r = await rig({ palm: { grazingMs: 100, cancelShortMs: 60 }, unopened });
      r.touch('down', 1, 0);
      r.at(30);
      r.touch('move', 1, 30);
      r.at(70);
      // Older than cancelShortMs: a replay would end it as a committed stroke.
      r.touch('cancel', 1, 70);
      r.at(110);
      expectDropped(r);
      r.at(400);
      expectDropped(r);
      await r.destroy();
    },
  );

  it.each([false, true])(
    'a cancel stamped 82 ms that beats a late grazing timer is dropped (default config, unopened page: %s)',
    async (unopened) => {
      const r = await rig({ unopened });
      r.touch('down', 1, 0);
      r.at(40);
      // A busy main thread: the 50 ms timer has not run yet when the cancel, stamped past cancelShortMs (80), arrives.
      r.touch('cancel', 1, 82);
      r.at(400);
      expectDropped(r);
      await r.destroy();
    },
  );
});

describe('[GEST-1] real-size iPad gestures through router, shield and recogniser (HF4b)', () => {
  const STEPS = [41.7, 52.1, 62.5, 72.9, 83.4] as const;

  it('one-finger scroll keeps working when contact width steps up 41.7 → 83.4 pt', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, STEPS[0], { x: 300, y: 550 });
    for (let i = 1; i < STEPS.length; i += 1) {
      const ms = i * 25;
      r.at(ms);
      r.touch('move', 1, ms, STEPS[i], { x: 300, y: 550 - i * 60 });
    }
    r.at(125);
    r.touch('up', 1, 125, STEPS[4], { x: 300, y: 310 });
    r.at(300);
    expect(r.camera().topPt).toBeGreaterThan(top0 + 100);
    expect(r.palms()).toEqual([]);
    await r.destroy();
  });

  it('two-finger pan keeps working when contact width steps up 41.7 → 83.4 pt', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, STEPS[0], { x: 240, y: 550 });
    r.touch('down', 2, 1, STEPS[0], { x: 360, y: 550 });
    for (let i = 1; i < STEPS.length; i += 1) {
      const ms = i * 25;
      r.at(ms);
      r.touch('move', 1, ms, STEPS[i], { x: 240, y: 550 - i * 60 });
      r.touch('move', 2, ms + 1, STEPS[i], { x: 360, y: 550 - i * 60 });
    }
    r.at(130);
    r.touch('up', 1, 130, STEPS[4], { x: 240, y: 310 });
    r.touch('up', 2, 131, STEPS[4], { x: 360, y: 310 });
    r.at(300);
    expect(r.camera().topPt).toBeGreaterThan(top0 + 100);
    expect(r.palms()).toEqual([]);
    await r.destroy();
  });

  it('two-finger pinch keeps working when contact width steps up 41.7 → 83.4 pt', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const zoom0 = r.camera().zoom;
    r.touch('down', 1, 0, STEPS[0], { x: 240, y: 400 });
    r.touch('down', 2, 1, STEPS[0], { x: 360, y: 400 });
    for (let i = 1; i < STEPS.length; i += 1) {
      const ms = i * 25;
      r.at(ms);
      r.touch('move', 1, ms, STEPS[i], { x: 240 - i * 24, y: 400 });
      r.touch('move', 2, ms + 1, STEPS[i], { x: 360 + i * 24, y: 400 });
    }
    r.at(130);
    r.touch('up', 1, 130, STEPS[4], { x: 144, y: 400 });
    r.touch('up', 2, 131, STEPS[4], { x: 456, y: 400 });
    r.at(300);
    expect(r.camera().zoom).toBeGreaterThan(zoom0 * 1.2);
    expect(r.palms()).toEqual([]);
    await r.destroy();
  });

  it('two-finger hold fires undo2 when contact width steps up 41.7 → 83.4 pt', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.touch('down', 1, 0, STEPS[0], { x: 260, y: 400 });
    r.touch('down', 2, 5, STEPS[0], { x: 340, y: 400 });
    for (let i = 1; i < STEPS.length; i += 1) {
      const ms = i * 30;
      r.at(ms);
      r.touch('move', 1, ms, STEPS[i], { x: 260, y: 400 });
      r.touch('move', 2, ms + 1, STEPS[i], { x: 340, y: 400 });
    }
    r.at(700);
    r.touch('up', 1, 700, STEPS[4], { x: 260, y: 400 });
    r.touch('up', 2, 701, STEPS[4], { x: 340, y: 400 });
    expect(r.events.some((e) => e.kind === 'undo2')).toBe(true);
    expect(r.palms()).toEqual([]);
    await r.destroy();
  });

  it.each([72.9, 83.4])(
    'two-finger tap fires undo2 when one finger lands at %s pt',
    async (wide) => {
      const r = await rig({ oneFingerMode: 'scroll' });
      r.touch('down', 1, 0, 52.1, { x: 260, y: 400 });
      r.touch('down', 2, 8, wide, { x: 340, y: 400 });
      r.at(40);
      r.touch('up', 1, 40, 52.1, { x: 260, y: 400 });
      r.touch('up', 2, 42, wide, { x: 340, y: 400 });
      r.at(200);
      expect(r.events.some((e) => e.kind === 'undo2')).toBe(true);
      expect(r.palms()).toEqual([]);
      await r.destroy();
    },
  );

  it.each([72.9, 83.4])(
    'three-finger tap fires redo3 when one finger lands at %s pt',
    async (wide) => {
      const r = await rig({ oneFingerMode: 'scroll' });
      r.touch('down', 1, 0, 52.1, { x: 220, y: 400 });
      r.touch('down', 2, 6, 62.5, { x: 300, y: 400 });
      r.touch('down', 3, 12, wide, { x: 380, y: 400 });
      r.at(45);
      r.touch('up', 1, 45, 52.1, { x: 220, y: 400 });
      r.touch('up', 2, 47, 62.5, { x: 300, y: 400 });
      r.touch('up', 3, 49, wide, { x: 380, y: 400 });
      r.at(200);
      expect(r.events.some((e) => e.kind === 'redo3')).toBe(true);
      expect(r.palms()).toEqual([]);
      await r.destroy();
    },
  );

  it.each([93.8, 104.2])('rejects a palm landing at %s pt with no scroll', async (size) => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.pen('down', -410);
    r.pen('up', -400);
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, size, { x: 300, y: 550 });
    r.at(60);
    r.touch('move', 1, 60, size, { x: 300, y: 300 });
    r.at(100);
    r.touch('up', 1, 100, size, { x: 300, y: 300 });
    r.at(300);
    expect(r.camera().topPt).toBe(top0);
    expect(r.palms()).toEqual([{ reason: 'size', pointerId: 1 }]);
    await r.destroy();
  });

  it('rejects a palm landing at 52.1 pt and growing to 104.2 pt within 100 ms, rolling back scroll', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.pen('down', -410);
    r.pen('up', -400);
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, 52.1, { x: 300, y: 550 });
    r.at(60);
    r.touch('move', 1, 60, 62.5, { x: 300, y: 530 });
    r.at(75);
    r.touch('move', 1, 75, 62.5, { x: 300, y: 410 });
    expect(r.camera().topPt).toBeGreaterThan(top0 + 20);
    r.at(90);
    r.touch('move', 1, 90, 104.2, { x: 300, y: 380 });
    r.at(300);
    expect(r.palms()).toEqual([{ reason: 'size', pointerId: 1 }]);
    expect(r.camera().topPt).toBeCloseTo(top0, 1);
    await r.destroy();
  });

  it('rejects a resting palm while the Pencil writes and commits the stroke', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const top0 = r.camera().topPt;
    r.pen('down', 0, { x: 200, y: 240 });
    r.at(10);
    r.touch('down', 1, 10, 52.1, { x: 320, y: 500 });
    r.at(20);
    r.pen('move', 20, { x: 280, y: 260 });
    r.touch('move', 1, 20, 104.2, { x: 320, y: 400 });
    r.at(40);
    r.pen('up', 40, { x: 280, y: 260 });
    r.touch('up', 1, 45, 104.2, { x: 320, y: 400 });
    r.at(200);
    expect(r.strokes()).toBe(1);
    expect(r.camera().topPt).toBe(top0);
    expect(r.palms()).toEqual([{ reason: 'lockout', pointerId: 1 }]);
    await r.destroy();
  });

  it('one-finger scroll and pinch stay fingers when stepping from 72.9 to 93.8 pt (catches mutants a and b)', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.pen('down', -410);
    r.pen('up', -400);
    const top0 = r.camera().topPt;
    const grow = [72.9, 83.4, 93.8] as const;
    r.touch('down', 1, 0, grow[0], { x: 300, y: 550 });
    r.at(60);
    r.touch('move', 1, 60, grow[1], { x: 300, y: 470 });
    r.at(90);
    r.touch('move', 1, 90, grow[2], { x: 300, y: 350 });
    r.at(120);
    r.touch('up', 1, 120, grow[2], { x: 300, y: 350 });
    r.at(200);
    expect(r.camera().topPt).toBeGreaterThan(top0 + 80);
    expect(r.palms()).toEqual([]);

    const zoom0 = r.camera().zoom;
    r.touch('down', 2, 220, grow[0], { x: 240, y: 400 });
    r.touch('down', 3, 221, grow[0], { x: 360, y: 400 });
    r.at(280);
    r.touch('move', 2, 280, grow[1], { x: 200, y: 400 });
    r.touch('move', 3, 281, grow[1], { x: 400, y: 400 });
    r.at(310);
    r.touch('move', 2, 310, grow[2], { x: 160, y: 400 });
    r.touch('move', 3, 311, grow[2], { x: 440, y: 400 });
    r.at(340);
    r.touch('up', 2, 340, grow[2], { x: 160, y: 400 });
    r.touch('up', 3, 341, grow[2], { x: 440, y: 400 });
    r.at(420);
    expect(r.camera().zoom).toBeGreaterThan(zoom0 * 1.15);
    expect(r.palms()).toEqual([]);
    await r.destroy();
  });

  it('rejects and rolls back reviewer probe a1 by 200 ms through the real engine', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.pen('down', -410);
    r.pen('up', -400);
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, 62.5, { x: 300, y: 580 });
    r.at(50);
    r.touch('move', 1, 50, 72.9, { x: 300, y: 550 });
    r.at(75);
    r.touch('move', 1, 75, 83.4, { x: 300, y: 500 });
    r.at(100);
    r.touch('move', 1, 100, 93.8, { x: 300, y: 450 });
    r.at(150);
    r.touch('move', 1, 150, 93.8, { x: 300, y: 400 });
    r.at(175);
    r.touch('move', 1, 175, 104.2, { x: 300, y: 360 });
    expect(r.camera().topPt).toBeGreaterThan(top0 + 50);
    r.at(200);
    r.touch('move', 1, 200, 114.6, { x: 300, y: 320 });
    r.at(250);
    r.touch('move', 1, 250, 125, { x: 300, y: 280 });
    r.at(450);
    expect(r.palms()).toEqual([{ reason: 'size', pointerId: 1 }]);
    expect(r.camera().topPt).toBeCloseTo(top0, 1);
    await r.destroy();
  });

  it('keeps an 83.4 pt finger that reaches 104.2 pt at 400 ms scrolling (catches mutant c1)', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.pen('down', -410);
    r.pen('up', -400);
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, 83.4, { x: 300, y: 580 });
    r.at(60);
    r.touch('move', 1, 60, 83.4, { x: 300, y: 540 });
    r.at(100);
    r.touch('move', 1, 100, 93.8, { x: 300, y: 480 });
    r.at(400);
    r.touch('move', 1, 400, 104.2, { x: 300, y: 380 });
    r.at(450);
    r.touch('up', 1, 450, 104.2, { x: 300, y: 380 });
    r.at(600);
    expect(r.camera().topPt).toBeGreaterThan(top0 + 100);
    expect(r.palms()).toEqual([]);
    await r.destroy();
  });

  it('ends a scroll without a camera jump when a palm passes 109 pt after > 750 ms', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.pen('down', -410);
    r.pen('up', -400);
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, 62.5, { x: 300, y: 580 });
    r.at(60);
    r.touch('move', 1, 60, 72.9, { x: 300, y: 540 });
    r.at(200);
    r.touch('move', 1, 200, 83.4, { x: 300, y: 420 });
    const scrolled = r.camera().topPt;
    expect(scrolled).toBeGreaterThan(top0 + 80);
    r.at(800);
    r.touch('move', 1, 800, 114.6, { x: 300, y: 360 });
    r.at(1000);
    expect(r.palms()).toEqual([{ reason: 'size', pointerId: 1 }]);
    expect(r.camera().topPt).toBeCloseTo(scrolled, 1);
    await r.destroy();
  });
});
describe('HF4c: held-group pointercancel (Rank 5)', () => {
  it('discards the whole held group when 1 finger of a 3-finger tap is cancelled (no undo2)', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.touch('down', 1, 0, 62.5, { x: 220, y: 400 });
    r.touch('down', 2, 4, 62.5, { x: 300, y: 400 });
    r.touch('down', 3, 8, 62.5, { x: 380, y: 400 });
    r.at(20);
    r.touch('cancel', 3, 20, 62.5, { x: 380, y: 400 });
    r.at(40);
    r.touch('up', 1, 40, 62.5, { x: 220, y: 400 });
    r.touch('up', 2, 42, 62.5, { x: 300, y: 400 });
    r.at(200);
    expect(r.events.some((e) => e.kind === 'undo2')).toBe(false);
    expect(r.events.some((e) => e.kind === 'redo3')).toBe(false);
    expect(r.palms()).toEqual([]);
    await r.destroy();
  });

  it('discards the whole held group when 1 finger of a 2-finger pinch is cancelled (no 1-finger scroll)', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, 62.5, { x: 260, y: 500 });
    r.touch('down', 2, 4, 62.5, { x: 340, y: 500 });
    r.at(20);
    r.touch('cancel', 2, 20, 62.5, { x: 340, y: 500 });
    r.at(70);
    r.touch('move', 1, 70, 62.5, { x: 260, y: 340 });
    r.at(120);
    r.touch('up', 1, 120, 62.5, { x: 260, y: 340 });
    r.at(300);
    expect(r.camera().topPt).toBeCloseTo(top0, 1);
    expect(r.events.some((e) => e.kind === 'scroll1')).toBe(false);
    expect(r.palms()).toEqual([]);
    await r.destroy();
  });
});

describe('HF4c: size reject within multiFingerArrivalMs cancels sequence (Rank 3 / Finding 5)', () => {
  it('3-finger tap with one 93.8 pt finger does not invert into undo2 in any landing order', async () => {
    for (const wideIdx of [0, 1, 2]) {
      const r = await rig({ oneFingerMode: 'scroll' });
      const widths: [number, number, number] = [62.5, 62.5, 62.5];
      widths[wideIdx] = 93.8;
      r.touch('down', 1, 0, widths[0], { x: 220, y: 400 });
      r.touch('down', 2, 6, widths[1], { x: 300, y: 400 });
      r.touch('down', 3, 12, widths[2], { x: 380, y: 400 });
      r.at(45);
      r.touch('up', 1, 45, widths[0], { x: 220, y: 400 });
      r.touch('up', 2, 47, widths[1], { x: 300, y: 400 });
      r.touch('up', 3, 49, widths[2], { x: 380, y: 400 });
      r.at(250);
      expect(r.events.some((e) => e.kind === 'undo2')).toBe(false);
      expect(r.events.some((e) => e.kind === 'redo3')).toBe(false);
      await r.destroy();
    }
  });

  it('2-finger tap with one 93.8 pt finger does not fire tap1', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.touch('down', 2, 8, 93.8, { x: 340, y: 400 });
    r.at(40);
    r.touch('up', 1, 40, 62.5, { x: 260, y: 400 });
    r.touch('up', 2, 42, 93.8, { x: 340, y: 400 });
    r.at(250);
    expect(r.events.some((e) => e.kind === 'tap1')).toBe(false);
    expect(r.events.some((e) => e.kind === 'undo2')).toBe(false);
    await r.destroy();
  });

  it('2-finger pinch with one 93.8 pt thumb does not become a 1-finger scroll', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.pen('down', -410);
    r.pen('up', -400);
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, 62.5, { x: 260, y: 500 });
    r.touch('down', 2, 5, 93.8, { x: 340, y: 500 });
    r.at(70);
    r.touch('move', 1, 70, 62.5, { x: 260, y: 340 });
    r.touch('move', 2, 72, 93.8, { x: 340, y: 340 });
    r.at(120);
    r.touch('up', 1, 120, 62.5, { x: 260, y: 340 });
    r.touch('up', 2, 122, 93.8, { x: 340, y: 340 });
    r.at(300);
    expect(r.camera().topPt).toBeCloseTo(top0, 1);
    expect(r.events.some((e) => e.kind === 'scroll1')).toBe(false);
    await r.destroy();
  });

  it('a palm resting for more than 75 ms BEFORE a gesture never cancels that gesture', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.pen('down', -410);
    r.pen('up', -400);
    const zoom0 = r.camera().zoom;
    // Palm lands at t=0 and stays resting on the glass (even sending moves).
    r.touch('down', 10, 0, 104.2, { x: 520, y: 550 });
    r.at(40);
    r.touch('move', 10, 40, 104.2, { x: 522, y: 552 });
    // 100 ms later (> 75 ms), user pinches with two fingers while palm stays down.
    r.at(100);
    r.touch('down', 1, 100, 62.5, { x: 240, y: 400 });
    r.touch('down', 2, 102, 62.5, { x: 360, y: 400 });
    for (let i = 1; i <= 5; i += 1) {
      const t = 100 + i * 20;
      r.at(t);
      r.touch('move', 1, t, 62.5, { x: 240 - i * 20, y: 400 });
      r.touch('move', 2, t + 1, 62.5, { x: 360 + i * 20, y: 400 });
    }
    r.at(300);
    r.touch('up', 1, 300, 62.5, { x: 140, y: 400 });
    r.touch('up', 2, 301, 62.5, { x: 460, y: 400 });
    r.touch('up', 10, 350, 104.2, { x: 522, y: 552 });
    r.at(500);
    expect(r.camera().zoom).toBeGreaterThan(zoom0 * 1.15);
    await r.destroy();
  });

  it('a 93.8 pt palm landing 200 ms into an active 2-finger pan does not kill the pan', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, 62.5, { x: 260, y: 550 });
    r.touch('down', 2, 4, 62.5, { x: 340, y: 550 });
    r.at(80);
    r.touch('move', 1, 80, 62.5, { x: 260, y: 500 });
    r.touch('move', 2, 82, 62.5, { x: 340, y: 500 });
    r.at(200);
    r.touch('down', 3, 200, 93.8, { x: 500, y: 600 });
    r.at(230);
    r.touch('move', 1, 230, 62.5, { x: 260, y: 360 });
    r.touch('move', 2, 232, 62.5, { x: 340, y: 360 });
    r.at(320);
    r.touch('up', 1, 320, 62.5, { x: 260, y: 360 });
    r.touch('up', 2, 322, 62.5, { x: 340, y: 360 });
    r.touch('up', 3, 350, 93.8, { x: 500, y: 600 });
    r.at(500);
    expect(r.camera().topPt).toBeGreaterThan(top0 + 60);
    await r.destroy();
  });

  it('P2 (Scroll): palm at 0 ms with fingers at 40 and 100 ms chains suppression so finger 2 does not scroll, and reports palms', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.pen('down', -410);
    r.pen('up', -400);
    const top0 = r.camera().topPt;
    r.touch('down', 10, 0, 104.2, { x: 520, y: 550 });
    r.at(40);
    r.touch('down', 1, 40, 62.5, { x: 240, y: 500 });
    r.at(100);
    r.touch('down', 2, 100, 62.5, { x: 360, y: 500 });
    for (let i = 1; i <= 5; i += 1) {
      const t = 120 + i * 20;
      r.at(t);
      r.touch('move', 1, t, 62.5, { x: 240, y: 500 - i * 30 });
      r.touch('move', 2, t + 1, 62.5, { x: 360, y: 500 - i * 30 });
    }
    r.at(260);
    r.touch('up', 1, 260, 62.5, { x: 240, y: 350 });
    r.touch('up', 2, 261, 62.5, { x: 360, y: 350 });
    r.touch('up', 10, 280, 104.2, { x: 520, y: 550 });
    r.at(400);
    expect(r.camera().topPt).toBeCloseTo(top0, 1);
    expect(r.events.some((e) => e.kind === 'scroll1')).toBe(false);
    expect(r.palms()).toEqual([
      { reason: 'size', pointerId: 10 },
      { reason: 'size', pointerId: 1 },
      { reason: 'size', pointerId: 2 },
    ]);
    await r.destroy();
  });

  it('P2 (Draw): palm at 0 ms with fingers at 40 and 100 ms draws no stray stroke', async () => {
    const r = await rig({ oneFingerMode: 'draw', pageCount: 3 });
    r.touch('down', 10, 0, 104.2, { x: 520, y: 550 });
    r.at(40);
    r.touch('down', 1, 40, 62.5, { x: 240, y: 500 });
    r.at(100);
    r.touch('down', 2, 100, 62.5, { x: 360, y: 500 });
    for (let i = 1; i <= 5; i += 1) {
      const t = 120 + i * 20;
      r.at(t);
      r.touch('move', 1, t, 62.5, { x: 240, y: 500 - i * 30 });
      r.touch('move', 2, t + 1, 62.5, { x: 360, y: 500 - i * 30 });
    }
    r.at(260);
    r.touch('up', 1, 260, 62.5, { x: 240, y: 350 });
    r.touch('up', 2, 261, 62.5, { x: 360, y: 350 });
    r.touch('up', 10, 280, 104.2, { x: 520, y: 550 });
    r.at(400);
    expect(r.strokes()).toBe(0);
    expect(r.palms()).toEqual([
      { reason: 'size', pointerId: 10 },
      { reason: 'size', pointerId: 1 },
      { reason: 'size', pointerId: 2 },
    ]);
    await r.destroy();
  });

  it('P2b: palm at 0 ms with fingers at 30 and 35 ms suppresses both and reports palms', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.pen('down', -410);
    r.pen('up', -400);
    const zoom0 = r.camera().zoom;
    r.touch('down', 10, 0, 104.2, { x: 520, y: 550 });
    r.at(30);
    r.touch('down', 1, 30, 62.5, { x: 240, y: 400 });
    r.at(35);
    r.touch('down', 2, 35, 62.5, { x: 360, y: 400 });
    for (let i = 1; i <= 5; i += 1) {
      const t = 60 + i * 20;
      r.at(t);
      r.touch('move', 1, t, 62.5, { x: 240 - i * 20, y: 400 });
      r.touch('move', 2, t + 1, 62.5, { x: 360 + i * 20, y: 400 });
    }
    r.at(220);
    r.touch('up', 1, 220, 62.5, { x: 140, y: 400 });
    r.touch('up', 2, 221, 62.5, { x: 460, y: 400 });
    r.touch('up', 10, 240, 104.2, { x: 520, y: 550 });
    r.at(400);
    expect(r.camera().zoom).toBeCloseTo(zoom0, 3);
    expect(r.palms()).toEqual([
      { reason: 'size', pointerId: 10 },
      { reason: 'size', pointerId: 1 },
      { reason: 'size', pointerId: 2 },
    ]);
    await r.destroy();
  });

  it('P2c: live pinch released at 55 ms survives a palm landing at 65 ms (within 75 ms of finger 1 down)', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.pen('down', -410);
    r.pen('up', -400);
    const zoom0 = r.camera().zoom;
    r.touch('down', 1, 0, 62.5, { x: 240, y: 400 });
    r.at(5);
    r.touch('down', 2, 5, 62.5, { x: 360, y: 400 });
    // Grazing buffer (50 ms) releases both fingers to live at 55 ms.
    r.at(60);
    r.touch('move', 1, 60, 62.5, { x: 220, y: 400 });
    r.touch('move', 2, 61, 62.5, { x: 380, y: 400 });
    // Palm lands at 65 ms (within multiFingerArrivalMs 75 ms of finger 1's down at 0 ms).
    r.at(65);
    r.touch('down', 10, 65, 104.2, { x: 520, y: 550 });
    for (let i = 2; i <= 5; i += 1) {
      const t = 65 + i * 20;
      r.at(t);
      r.touch('move', 1, t, 62.5, { x: 240 - i * 20, y: 400 });
      r.touch('move', 2, t + 1, 62.5, { x: 360 + i * 20, y: 400 });
    }
    r.at(240);
    r.touch('up', 1, 240, 62.5, { x: 140, y: 400 });
    r.touch('up', 2, 241, 62.5, { x: 460, y: 400 });
    r.touch('up', 10, 260, 104.2, { x: 520, y: 550 });
    r.at(400);
    expect(r.camera().zoom).toBeGreaterThan(zoom0 * 1.15);
    expect(r.palms()).toEqual([{ reason: 'size', pointerId: 10 }]);
    await r.destroy();
  });

  it('reports held touches cancelled by a simultaneous size reject via onPalm (Finding 9)', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.pen('down', -410);
    r.pen('up', -400);
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.at(8);
    r.touch('down', 2, 8, 93.8, { x: 340, y: 400 });
    r.at(40);
    r.touch('up', 1, 40, 62.5, { x: 260, y: 400 });
    r.touch('up', 2, 42, 93.8, { x: 340, y: 400 });
    r.at(200);
    expect(r.palms()).toEqual([
      { reason: 'size', pointerId: 1 },
      { reason: 'size', pointerId: 2 },
    ]);
    await r.destroy();
  });
});

describe('HF4c: grazing-buffer stagger corner case (Rank 6 / Finding 6)', () => {
  it.each([55, 60, 70, 75])(
    '2-finger tap with %i ms stagger where finger 1 lifts at 85 ms fires undo2 (not tap1)',
    async (staggerMs) => {
      const r = await rig({ oneFingerMode: 'scroll' });
      r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
      r.at(staggerMs);
      r.touch('down', 2, staggerMs, 62.5, { x: 340, y: 400 });
      r.at(85);
      r.touch('up', 1, 85, 62.5, { x: 260, y: 400 });
      r.at(120);
      r.touch('up', 2, 120, 62.5, { x: 340, y: 400 });
      r.at(250);
      expect(r.events.some((e) => e.kind === 'undo2')).toBe(true);
      expect(r.events.some((e) => e.kind === 'tap1')).toBe(false);
      await r.destroy();
    },
  );

  it('still fires tap1 when finger 2 lands at 80 ms (> multiFingerArrivalMs 75 ms)', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.at(80);
    r.touch('down', 2, 80, 62.5, { x: 340, y: 400 });
    r.at(85);
    r.touch('up', 1, 85, 62.5, { x: 260, y: 400 });
    r.at(120);
    r.touch('up', 2, 120, 62.5, { x: 340, y: 400 });
    r.at(250);
    expect(r.events.some((e) => e.kind === 'undo2')).toBe(false);
    expect(r.events.filter((e) => e.kind === 'tap1').length).toBeGreaterThanOrEqual(1);
    await r.destroy();
  });

  it('P3b: finger 1 tap (0-40 ms) fires at 75 ms when a second touch lands at 60 ms and rests to 300 ms', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.at(40);
    r.touch('up', 1, 40, 62.5, { x: 260, y: 400 });
    r.at(60);
    r.touch('down', 2, 60, 62.5, { x: 360, y: 400 });
    r.at(80);
    // Finger 1's tap1 must have fired at 75 ms (not deferred past 110 ms and cleared by touch 2).
    expect(r.events.filter((e) => e.kind === 'tap1').length).toBe(1);
    r.at(300);
    r.touch('up', 2, 300, 62.5, { x: 360, y: 400 });
    r.at(400);
    expect(r.events.some((e) => e.kind === 'undo2')).toBe(false);
    await r.destroy();
  });

  it('HF4c finding 15 (a): touch at 45 ms resting to 300 ms keeps finger 1 tap1 (catches M5b)', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.at(40);
    r.touch('up', 1, 40, 62.5, { x: 260, y: 400 });
    r.at(45);
    r.touch('down', 2, 45, 30, { x: 360, y: 400 });
    r.at(300);
    r.touch('up', 2, 300, 30, { x: 360, y: 400 });
    r.at(400);
    expect(r.events.filter((e) => e.kind === 'tap1').length).toBe(1);
    expect(r.events.some((e) => e.kind === 'undo2')).toBe(false);
    await r.destroy();
  });

  it('HF4c finding 15 (b): touch at 45 ms lifting at 90 ms fires two tap1 (catches M5b)', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.at(40);
    r.touch('up', 1, 40, 62.5, { x: 260, y: 400 });
    r.at(45);
    r.touch('down', 2, 45, 30, { x: 360, y: 400 });
    r.at(90);
    r.touch('up', 2, 90, 30, { x: 360, y: 400 });
    r.at(300);
    expect(r.events.filter((e) => e.kind === 'tap1').length).toBe(2);
    expect(r.events.some((e) => e.kind === 'undo2')).toBe(false);
    await r.destroy();
  });

  it('fires tap1 at lift (85 ms) when touch 2 lands at 76 ms (1 ms past multiFingerArrivalMs, catches m9c)', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.at(76);
    r.touch('down', 2, 76, 62.5, { x: 360, y: 400 });
    r.at(85);
    r.touch('up', 1, 85, 62.5, { x: 260, y: 400 });
    r.at(90);
    // Touch 2 landed at 76 ms (> 75 ms), so it cannot join; tap1 must fire immediately at 85 ms.
    expect(r.events.filter((e) => e.kind === 'tap1').length).toBe(1);
    r.at(200);
    r.touch('up', 2, 200, 62.5, { x: 360, y: 400 });
    await r.destroy();
  });

  it('fires tap1 at heldUntil + 1 (111 ms) after a held touch at 60 ms is rejected at 80 ms (catches m9d)', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.pen('down', -410);
    r.pen('up', -400);
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.at(60);
    r.touch('down', 2, 60, 62.5, { x: 360, y: 400 });
    r.at(70);
    r.touch('up', 1, 70, 62.5, { x: 260, y: 400 });
    r.at(80);
    // Touch 2 grows into a palm and is rejected before its 110 ms grazing deadline.
    r.touch('move', 2, 80, 104.2, { x: 360, y: 400 });
    r.at(109);
    expect(r.events.some((e) => e.kind === 'tap1')).toBe(false);
    r.at(112);
    expect(r.events.filter((e) => e.kind === 'tap1').length).toBe(1);
    r.touch('up', 2, 120, 104.2, { x: 360, y: 400 });
    await r.destroy();
  });

  it.each([
    [2, 55],
    [2, 60],
    [2, 70],
    [2, 75],
    [10, 55],
    [10, 60],
    [10, 70],
    [10, 75],
  ])(
    'grazing timer %i ms late still fires undo2 for %i ms stagger (HF4c finding 14)',
    async (lateMs, staggerMs) => {
      const r = await rig({ oneFingerMode: 'scroll', grazingTimerLateMs: lateMs });
      r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
      r.at(staggerMs);
      r.touch('down', 2, staggerMs, 62.5, { x: 340, y: 400 });
      r.at(85);
      r.touch('up', 1, 85, 62.5, { x: 260, y: 400 });
      r.at(120);
      r.touch('up', 2, 120, 62.5, { x: 340, y: 400 });
      r.at(260);
      expect(r.events.some((e) => e.kind === 'undo2')).toBe(true);
      expect(r.events.some((e) => e.kind === 'tap1')).toBe(false);
      await r.destroy();
    },
  );

  it('a grazing timer more than grazingMs late (60 ms) fires tap1 by design of the bound (HF4c finding 14)', async () => {
    const r = await rig({ oneFingerMode: 'scroll', grazingTimerLateMs: 60 });
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.at(60);
    r.touch('down', 2, 60, 62.5, { x: 340, y: 400 });
    r.at(85);
    r.touch('up', 1, 85, 62.5, { x: 260, y: 400 });
    r.at(120);
    r.touch('up', 2, 120, 62.5, { x: 340, y: 400 });
    r.at(260);
    expect(r.events.some((e) => e.kind === 'tap1')).toBe(true);
    await r.destroy();
  });
});

describe('HF4c: grazing timer and pen lockout stay on the event clock', () => {
  const TEN_MIN_MS = 10 * 60 * 1000;

  it('does not lock out touches after endAll / hidden-visible when event timeStamp is 10 minutes behind performance.now()', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    // performance.now() jumps 10 minutes ahead of event timeStamp (event clock stays near 0).
    r.jump(TEN_MIN_MS);
    r.pen('down', 0, { x: 200, y: 240 });
    r.pen('move', 20, { x: 260, y: 260 });
    // Tool switch / app switch while pen is down: calls router.endAll() and shield.reset().
    r.router.endAll();
    r.bridge.emitVisibility('hidden');
    r.bridge.emitVisibility('visible');

    // 400 ms later on both clocks (well past penLockoutMs 300 ms): scroll and pinch must work.
    r.jump(400);
    const top0 = r.camera().topPt;
    r.touch('down', 1, 400, 62.5, { x: 300, y: 550 });
    r.at(TEN_MIN_MS + 460);
    r.touch('move', 1, 460, 62.5, { x: 300, y: 530 });
    r.at(TEN_MIN_MS + 490);
    r.touch('move', 1, 490, 62.5, { x: 300, y: 360 });
    r.at(TEN_MIN_MS + 560);
    r.touch('up', 1, 560, 62.5, { x: 300, y: 360 });
    r.at(TEN_MIN_MS + 700);
    expect(r.camera().topPt).toBeGreaterThan(top0 + 40);
    expect(r.palms()).toEqual([]);

    // 2-finger tap also fires undo2 without being locked out or delayed.
    r.touch('down', 2, 700, 62.5, { x: 260, y: 400 });
    r.touch('down', 3, 704, 62.5, { x: 340, y: 400 });
    r.at(TEN_MIN_MS + 740);
    r.touch('up', 2, 740, 62.5, { x: 260, y: 400 });
    r.touch('up', 3, 742, 62.5, { x: 340, y: 400 });
    r.at(TEN_MIN_MS + 900);
    expect(r.events.some((e) => e.kind === 'undo2')).toBe(true);
    await r.destroy();
  });

  it('does not hold touches past grazingMs when event timeStamp is 10 minutes ahead of performance.now()', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    // Event timestamps are 10 minutes ahead of performance.now().
    r.pen('down', TEN_MIN_MS, { x: 200, y: 240 });
    r.pen('up', TEN_MIN_MS + 30, { x: 260, y: 260 });
    r.router.endAll();
    r.bridge.emitVisibility('hidden');
    r.bridge.emitVisibility('visible');

    // 400 ms later (past 300 ms lockout): scroll must release after 50 ms grazingMs, NOT 10 minutes!
    r.at(400);
    const top0 = r.camera().topPt;
    r.touch('down', 1, TEN_MIN_MS + 400, 62.5, { x: 300, y: 550 });
    // Advance only 60 ms of monotonic time (past 50 ms grazingMs).
    r.at(460);
    r.touch('move', 1, TEN_MIN_MS + 460, 62.5, { x: 300, y: 530 });
    r.at(490);
    r.touch('move', 1, TEN_MIN_MS + 490, 62.5, { x: 300, y: 360 });
    r.at(560);
    r.touch('up', 1, TEN_MIN_MS + 560, 62.5, { x: 300, y: 360 });
    r.at(700);
    expect(r.camera().topPt).toBeGreaterThan(top0 + 40);
    expect(r.palms()).toEqual([]);

    // 2-finger tap fires undo2 promptly within 200 ms.
    r.touch('down', 2, TEN_MIN_MS + 700, 62.5, { x: 260, y: 400 });
    r.touch('down', 3, TEN_MIN_MS + 704, 62.5, { x: 340, y: 400 });
    r.at(740);
    r.touch('up', 2, TEN_MIN_MS + 740, 62.5, { x: 260, y: 400 });
    r.touch('up', 3, TEN_MIN_MS + 742, 62.5, { x: 340, y: 400 });
    r.at(900);
    expect(r.events.some((e) => e.kind === 'undo2')).toBe(true);
    await r.destroy();
  });

  it('re-anchors after a 10-minute early timestamp so a later staggered 2-finger tap still fires undo2 (Finding 11)', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    // One touch lifts with an out-of-order stamp 10 minutes ahead.
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.at(20);
    r.touch('up', 1, 20 + TEN_MIN_MS, 62.5, { x: 260, y: 400 });
    // 4 s later, normal stamps resume: rank 6 staggered 2-finger tap must fire undo2 (not tap1 x2).
    r.at(4000);
    r.touch('down', 2, 4000, 62.5, { x: 260, y: 400 });
    r.at(4060);
    r.touch('down', 3, 4060, 62.5, { x: 340, y: 400 });
    r.at(4085);
    r.touch('up', 2, 4085, 62.5, { x: 260, y: 400 });
    r.at(4120);
    r.touch('up', 3, 4120, 62.5, { x: 340, y: 400 });
    r.at(4300);
    expect(r.events.some((e) => e.kind === 'undo2')).toBe(true);
    await r.destroy();
  });

  it('re-anchors after a 10-minute early timestamp before pen down + endAll/hidden-visible (Finding 11)', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.at(20);
    r.touch('up', 1, 20 + TEN_MIN_MS, 62.5, { x: 260, y: 400 });
    // Pen down at 1 s (normal stamp re-anchors clock), then blur / hidden / visible.
    r.at(1000);
    r.pen('down', 1000, { x: 200, y: 240 });
    r.router.endAll();
    r.bridge.emitVisibility('hidden');
    r.bridge.emitVisibility('visible');
    // At 3 s (well past 300 ms pen lockout), a scroll must work with no lockout palm.
    r.at(3000);
    const top0 = r.camera().topPt;
    r.touch('down', 2, 3000, 62.5, { x: 300, y: 550 });
    r.at(3060);
    r.touch('move', 2, 3060, 62.5, { x: 300, y: 530 });
    r.at(3090);
    r.touch('move', 2, 3090, 62.5, { x: 300, y: 360 });
    r.at(3160);
    r.touch('up', 2, 3160, 62.5, { x: 300, y: 360 });
    r.at(3300);
    expect(r.camera().topPt).toBeGreaterThan(top0 + 40);
    expect(r.palms()).toEqual([]);
    await r.destroy();
  });

  it('keeps staggered 2-finger tap undo2 working when event stamps are 10 minutes behind performance.now() (Finding 12)', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.jump(TEN_MIN_MS);
    r.touch('down', 1, 0, 62.5, { x: 260, y: 400 });
    r.at(TEN_MIN_MS + 60);
    r.touch('down', 2, 60, 62.5, { x: 340, y: 400 });
    r.at(TEN_MIN_MS + 85);
    r.touch('up', 1, 85, 62.5, { x: 260, y: 400 });
    r.at(TEN_MIN_MS + 120);
    r.touch('up', 2, 120, 62.5, { x: 340, y: 400 });
    r.at(TEN_MIN_MS + 250);
    expect(r.events.some((e) => e.kind === 'undo2')).toBe(true);
    expect(r.events.some((e) => e.kind === 'tap1')).toBe(false);
    await r.destroy();
  });

  it('fires tap1 promptly when event stamps are 10 minutes ahead of performance.now() (catches m10d)', async () => {
    const r = await rig({ oneFingerMode: 'scroll' });
    r.touch('down', 1, TEN_MIN_MS, 62.5, { x: 260, y: 400 });
    r.at(40);
    r.touch('up', 1, TEN_MIN_MS + 40, 62.5, { x: 260, y: 400 });
    r.at(200);
    expect(r.events.some((e) => e.kind === 'tap1')).toBe(true);
    await r.destroy();
  });

  it('handles late palm reclassification and rollback cleanly when event stamps are 10 minutes behind performance.now() (Finding 12)', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    r.jump(TEN_MIN_MS);
    r.pen('down', -410);
    r.pen('up', -400);
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, 52.1, { x: 300, y: 550 });
    r.at(TEN_MIN_MS + 60);
    r.touch('move', 1, 60, 62.5, { x: 300, y: 530 });
    r.at(TEN_MIN_MS + 75);
    r.touch('move', 1, 75, 62.5, { x: 300, y: 410 });
    expect(r.camera().topPt).toBeGreaterThan(top0 + 20);
    r.at(TEN_MIN_MS + 90);
    r.touch('move', 1, 90, 104.2, { x: 300, y: 380 });
    r.at(TEN_MIN_MS + 300);
    expect(r.palms()).toEqual([{ reason: 'size', pointerId: 1 }]);
    expect(r.camera().topPt).toBeCloseTo(top0, 1);
    expect(r.router.liveTokens).toBe(0);
    await r.destroy();
  });

  it('reclassifyAsPalm uses event clock: growing palm 10 min behind skips longPress1 (catches m10e)', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const contextMenu = vi.fn();
    r.actions.register({
      id: 'menu.context',
      title: 'Menu',
      group: 'edit',
      enabled: () => true,
      run: contextMenu,
    });
    r.jump(TEN_MIN_MS);
    r.pen('down', -410);
    r.pen('up', -400);
    r.touch('down', 1, 0, 52.1, { x: 300, y: 400 });
    r.at(TEN_MIN_MS + 60);
    r.touch('move', 1, 60, 62.5, { x: 300, y: 400 });
    r.at(TEN_MIN_MS + 90);
    r.touch('move', 1, 90, 104.2, { x: 300, y: 400 });
    r.at(TEN_MIN_MS + 1000);
    r.touch('up', 1, 1000, 104.2, { x: 300, y: 400 });
    r.at(TEN_MIN_MS + 1100);
    expect(r.palms()).toEqual([{ reason: 'size', pointerId: 1 }]);
    expect(r.events.some((e) => e.kind === 'longPress1')).toBe(false);
    expect(contextMenu).not.toHaveBeenCalled();
    await r.destroy();
  });

  it('control for HF4c finding 16: non-growing touch 10 min behind opens menu.context once', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const contextMenu = vi.fn();
    r.actions.register({
      id: 'menu.context',
      title: 'Menu',
      group: 'edit',
      enabled: () => true,
      run: contextMenu,
    });
    r.jump(TEN_MIN_MS);
    r.pen('down', -410);
    r.pen('up', -400);
    r.touch('down', 1, 0, 52.1, { x: 300, y: 400 });
    r.at(TEN_MIN_MS + 500);
    r.touch('up', 1, 500, 52.1, { x: 300, y: 400 });
    r.at(TEN_MIN_MS + 600);
    expect(r.palms()).toEqual([]);
    expect(r.events.filter((e) => e.kind === 'longPress1').length).toBe(1);
    expect(contextMenu).toHaveBeenCalledTimes(1);
    await r.destroy();
  });
});

describe('HF4c: focused text box promotion time and latest samples (Rank 4 / Finding 4)', () => {
  function fireDomPointer(
    target: Element,
    type: string,
    opts: {
      pointerId: number;
      clientX: number;
      clientY: number;
      timeStamp: number;
      width?: number;
      height?: number;
    },
  ): void {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(e, {
      pointerId: { value: opts.pointerId },
      pointerType: { value: 'touch' },
      isPrimary: { value: false },
      button: { value: 0 },
      buttons: { value: type === 'pointerup' || type === 'pointercancel' ? 0 : 1 },
      clientX: { value: opts.clientX },
      clientY: { value: opts.clientY },
      width: { value: opts.width ?? 20 },
      height: { value: opts.height ?? 20 },
      pressure: { value: type === 'pointerup' || type === 'pointercancel' ? 0 : 0.5 },
      tiltX: { value: 0 },
      tiltY: { value: 0 },
      twist: { value: 0 },
      shiftKey: { value: false },
      altKey: { value: false },
      timeStamp: { value: opts.timeStamp },
    });
    target.dispatchEvent(e);
  }

  function mountBox(container: HTMLElement): HTMLElement {
    const viewport = container.querySelector<HTMLElement>('.viewport') ?? container;
    let layer = viewport.querySelector<HTMLElement>('.text-layer');
    if (layer === null) {
      layer = document.createElement('div');
      layer.className = 'text-layer';
      viewport.append(layer);
    }
    const box = document.createElement('div');
    box.setAttribute('contenteditable', 'true');
    box.tabIndex = 0;
    layer.append(box);
    box.focus();
    return box;
  }

  it('a finger held still for 600 ms in a focused box in Draw mode pinches with no stroke', async () => {
    const r = await rig({ oneFingerMode: 'draw', pageCount: 3 });
    const box = mountBox(r.container);
    const zoom0 = r.camera().zoom;
    fireDomPointer(box, 'pointerdown', {
      pointerId: 1,
      clientX: 240,
      clientY: 400,
      timeStamp: r.t0,
    });
    // Finger 1 stays still for 600 ms (past fingerDrawHandoverMs = 250 ms).
    r.at(600);
    fireDomPointer(box, 'pointerdown', {
      pointerId: 2,
      clientX: 360,
      clientY: 400,
      timeStamp: r.t0 + 600,
    });
    for (let i = 1; i <= 5; i += 1) {
      const ms = 600 + i * 20;
      r.at(ms);
      fireDomPointer(box, 'pointermove', {
        pointerId: 1,
        clientX: 240 - i * 16,
        clientY: 400,
        timeStamp: r.t0 + ms,
      });
      fireDomPointer(box, 'pointermove', {
        pointerId: 2,
        clientX: 360 + i * 16,
        clientY: 400,
        timeStamp: r.t0 + ms + 1,
      });
    }
    r.at(740);
    fireDomPointer(box, 'pointerup', {
      pointerId: 1,
      clientX: 160,
      clientY: 400,
      timeStamp: r.t0 + 740,
    });
    fireDomPointer(box, 'pointerup', {
      pointerId: 2,
      clientX: 440,
      clientY: 400,
      timeStamp: r.t0 + 741,
    });
    r.at(900);
    expect(r.camera().zoom).toBeGreaterThan(zoom0 * 1.15);
    expect(r.strokes()).toBe(0);
    await r.destroy();
  });

  it('zoom factor of a pre-moved finger 1 matches final spread / spread at promotion (catches mutant m7)', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const box = mountBox(r.container);
    const zoom0 = r.camera().zoom;
    // Finger 1 lands at x=180, drifts to x=280 before finger 2 lands at x=340.
    // Spread at promotion = 340 - 280 = 60; spread at down point (m7) = 340 - 180 = 160.
    fireDomPointer(box, 'pointerdown', {
      pointerId: 1,
      clientX: 180,
      clientY: 400,
      timeStamp: r.t0,
    });
    r.at(10);
    fireDomPointer(box, 'pointermove', {
      pointerId: 1,
      clientX: 280,
      clientY: 400,
      timeStamp: r.t0 + 10,
    });
    r.at(20);
    fireDomPointer(box, 'pointerdown', {
      pointerId: 2,
      clientX: 340,
      clientY: 400,
      timeStamp: r.t0 + 20,
    });
    // Release grazing buffer (20 + 50 = 70 ms), then spread finger 2 out to x=460 while finger 1 stays at x=280.
    // With promotion at latest (x=280): spread goes 60 -> 180 (~2.5x). Under m7 (x=180): 160 -> 280 (~1.6x).
    for (let i = 1; i <= 6; i += 1) {
      const ms = 75 + i * 20;
      r.at(ms);
      fireDomPointer(box, 'pointermove', {
        pointerId: 2,
        clientX: 340 + i * 20,
        clientY: 400,
        timeStamp: r.t0 + ms,
      });
    }
    r.at(220);
    fireDomPointer(box, 'pointerup', {
      pointerId: 1,
      clientX: 280,
      clientY: 400,
      timeStamp: r.t0 + 220,
    });
    fireDomPointer(box, 'pointerup', {
      pointerId: 2,
      clientX: 460,
      clientY: 400,
      timeStamp: r.t0 + 221,
    });
    r.at(320);
    // With promotion at latest (x=280): pinch locks at spread 100 (x=380), zooms to 180 -> 1.80x.
    // Under m7 (down point x=180): pinch locks at spread 200, zooms to 280 -> 1.40x.
    const factor = r.camera().zoom / zoom0;
    expect(factor).toBeGreaterThan(1.65);
    expect(factor).toBeLessThan(1.95);
    await r.destroy();
  });
});

describe('[GEST-1] HF4d: pen-window palm policy and relaxed-touch limits (real engine)', () => {
  it('allows 1-finger scroll and 2-finger pinch with 104.2 pt contacts outside the pen window', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, 104.2, { x: 300, y: 550 });
    r.at(60);
    r.touch('move', 1, 60, 104.2, { x: 300, y: 500 });
    r.at(90);
    r.touch('move', 1, 90, 104.2, { x: 300, y: 350 });
    r.at(120);
    r.touch('up', 1, 120, 104.2, { x: 300, y: 350 });
    r.at(200);
    expect(r.camera().topPt).toBeGreaterThan(top0 + 80);
    expect(r.palms()).toEqual([]);

    const zoom0 = r.camera().zoom;
    r.touch('down', 2, 220, 72.9, { x: 240, y: 400 });
    r.touch('down', 3, 221, 72.9, { x: 360, y: 400 });
    r.at(280);
    r.touch('move', 2, 280, 104.2, { x: 200, y: 400 });
    r.touch('move', 3, 281, 104.2, { x: 400, y: 400 });
    r.at(310);
    r.touch('move', 2, 310, 104.2, { x: 160, y: 400 });
    r.touch('move', 3, 311, 104.2, { x: 440, y: 400 });
    r.at(340);
    r.touch('up', 2, 340, 104.2, { x: 160, y: 400 });
    r.touch('up', 3, 341, 104.2, { x: 440, y: 400 });
    r.at(420);
    expect(r.camera().zoom).toBeGreaterThan(zoom0 * 1.15);
    expect(r.palms()).toEqual([]);
    await r.destroy();
  });

  it('rolls back a 104.2 pt scroll accepted outside the window when the pen lands 400 ms later', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, 104.2, { x: 300, y: 550 });
    r.at(60);
    r.touch('move', 1, 60, 104.2, { x: 300, y: 500 });
    r.at(90);
    r.touch('move', 1, 90, 104.2, { x: 300, y: 380 });
    expect(r.camera().topPt).toBeGreaterThan(top0 + 50);
    r.at(400);
    r.pen('down', 400, { x: 200, y: 240 });
    expect(r.palms()).toEqual([{ reason: 'pen', pointerId: 1 }]);
    expect(r.camera().topPt).toBeCloseTo(top0, 1);
    await r.destroy();
  });

  it('keeps Draw mode strict outside the pen window (95 pt rejected, no stroke; catches M3)', async () => {
    const r = await rig({ oneFingerMode: 'draw', pageCount: 3 });
    r.touch('down', 1, 0, 95, { x: 300, y: 400 });
    r.at(60);
    r.touch('move', 1, 60, 95, { x: 340, y: 420 });
    r.at(100);
    r.touch('up', 1, 100, 95, { x: 340, y: 420 });
    r.at(200);
    expect(r.palms()).toEqual([{ reason: 'size', pointerId: 1 }]);
    expect(r.strokes()).toBe(0);
    await r.destroy();
  });

  it('blocks text.insertAt for a relaxed 1-finger tap when the Text tool is active', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 2 });
    const insertText = vi.fn();
    r.actions.register({
      id: 'text.insertAt',
      title: 'Insert text',
      group: 'text',
      enabled: () => true,
      run: insertText,
    });
    r.tools.register('text', () => ({
      activate: () => undefined,
      deactivate: () => undefined,
      onPointerDown: () => undefined,
      onPointerMove: () => undefined,
      onPointerUp: () => undefined,
      onPointerCancel: () => undefined,
      cursor: () => ({ css: 'text' }),
    }));
    expect(r.selectTool('text')).toBe(true);
    // Relaxed 104.2 pt tap: does nothing.
    r.touch('down', 1, 0, 104.2, { x: 300, y: 400 });
    r.at(60);
    r.touch('up', 1, 60, 104.2, { x: 300, y: 400 });
    r.at(250);
    expect(insertText).not.toHaveBeenCalled();
    // Normal 72.9 pt tap still inserts text.
    r.touch('down', 2, 300, 72.9, { x: 300, y: 400 });
    r.at(360);
    r.touch('up', 2, 360, 72.9, { x: 300, y: 400 });
    r.at(550);
    expect(insertText).toHaveBeenCalledTimes(1);
    await r.destroy();
  });

  it('blocks selection.selectAt (tapText / task checkbox), long-press menu.context, and double-tap zoom for relaxed touches', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 2 });
    const selectAt = vi.fn();
    const contextMenu = vi.fn();
    r.actions.register({
      id: 'selection.selectAt',
      title: 'Select',
      group: 'edit',
      enabled: () => true,
      run: selectAt,
    });
    r.actions.register({
      id: 'menu.context',
      title: 'Menu',
      group: 'edit',
      enabled: () => true,
      run: contextMenu,
    });
    const zoom0 = r.camera().zoom;
    // Relaxed single tap (would hit task checkbox / text box via selection.selectAt): does nothing.
    r.touch('down', 1, 0, 104.2, { x: 300, y: 400 });
    r.at(60);
    r.touch('up', 1, 60, 104.2, { x: 300, y: 400 });
    // Second relaxed tap within doubleTapWindowMs: does not toggle zoom either.
    r.at(120);
    r.touch('down', 2, 120, 104.2, { x: 300, y: 400 });
    r.at(170);
    r.touch('up', 2, 170, 104.2, { x: 300, y: 400 });
    r.at(350);
    expect(selectAt).not.toHaveBeenCalled();
    expect(r.camera().zoom).toBe(zoom0);
    // Relaxed long press (500 ms): does not open context menu.
    r.touch('down', 3, 400, 104.2, { x: 300, y: 400 });
    r.at(950);
    r.touch('up', 3, 950, 104.2, { x: 300, y: 400 });
    r.at(1050);
    expect(contextMenu).not.toHaveBeenCalled();
    await r.destroy();
  });

  it('blocks 2-finger tap undo, 2-finger hold undo, 3-finger tap redo, and growing-into-relaxed hold', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 2 });
    // Draw a real stroke with the pen, then wait past the 1500 ms pen window so undo is enabled.
    r.pen('down', 0, { x: 200, y: 240 });
    r.at(10);
    r.pen('move', 10, { x: 260, y: 260 });
    r.at(20);
    r.pen('up', 20, { x: 260, y: 260 });
    r.at(2000);
    expect(r.strokes()).toBe(1);
    const invoked = vi.spyOn(r.actions, 'invoke');

    // Relaxed 2-finger tap (104.2 pt): no undo.
    r.touch('down', 1, 2000, 104.2, { x: 260, y: 400 });
    r.touch('down', 2, 2005, 104.2, { x: 340, y: 400 });
    r.at(2070);
    r.touch('up', 1, 2070, 104.2, { x: 260, y: 400 });
    r.touch('up', 2, 2072, 104.2, { x: 340, y: 400 });
    r.at(2200);
    expect(r.strokes()).toBe(1);
    expect(r.events.filter((e) => e.kind === 'undo2')).toEqual([]);

    // Relaxed 2-finger hold (104.2 pt for 800 ms): no undo repeats.
    r.touch('down', 3, 2250, 104.2, { x: 260, y: 400 });
    r.touch('down', 4, 2255, 104.2, { x: 340, y: 400 });
    r.at(3050);
    r.touch('up', 3, 3050, 104.2, { x: 260, y: 400 });
    r.touch('up', 4, 3052, 104.2, { x: 340, y: 400 });
    r.at(3150);
    expect(r.strokes()).toBe(1);

    // Relaxed 3-finger tap (104.2 pt): no redo.
    r.touch('down', 5, 3200, 104.2, { x: 220, y: 400 });
    r.touch('down', 6, 3205, 104.2, { x: 300, y: 400 });
    r.touch('down', 7, 3208, 104.2, { x: 380, y: 400 });
    r.at(3280);
    r.touch('up', 5, 3280, 104.2, { x: 220, y: 400 });
    r.touch('up', 6, 3282, 104.2, { x: 300, y: 400 });
    r.touch('up', 7, 3285, 104.2, { x: 380, y: 400 });
    r.at(3400);
    expect(r.events.filter((e) => e.kind === 'redo3')).toEqual([]);

    // Mixed 2-finger tap (72.9 + 104.2): no undo.
    r.touch('down', 8, 3450, 72.9, { x: 260, y: 400 });
    r.touch('down', 9, 3455, 104.2, { x: 340, y: 400 });
    r.at(3520);
    r.touch('up', 8, 3520, 72.9, { x: 260, y: 400 });
    r.touch('up', 9, 3522, 104.2, { x: 340, y: 400 });
    r.at(3650);
    expect(r.strokes()).toBe(1);

    // Strict fingers (72.9 pt) that grow past strict limit (104.2 pt) during a 2-finger hold: no undo.
    r.touch('down', 10, 3700, 72.9, { x: 260, y: 400 });
    r.touch('down', 11, 3705, 72.9, { x: 340, y: 400 });
    r.at(3780);
    r.touch('move', 10, 3780, 104.2, { x: 261, y: 400 });
    r.at(4500);
    r.touch('up', 10, 4500, 104.2, { x: 261, y: 400 });
    r.touch('up', 11, 4502, 72.9, { x: 340, y: 400 });
    r.at(4600);
    expect(r.strokes()).toBe(1);
    expect(invoked).not.toHaveBeenCalledWith('history.undo', expect.anything());
    expect(invoked).not.toHaveBeenCalledWith('history.redo', expect.anything());
    await r.destroy();
  });

  it('rejects a relaxed touch on the real selection interceptor as a size palm without scrolling, and reclassifies strict claims that grow', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    // Draw a real stroke with the pen, then wait past the 1500 ms pen window and select it.
    r.pen('down', 0, { x: 260, y: 360 });
    r.at(10);
    r.pen('move', 10, { x: 340, y: 420 });
    r.at(20);
    r.pen('up', 20, { x: 340, y: 420 });
    r.at(2000);
    expect(r.strokes()).toBe(1);
    const strokeIds = r.page()?.strokeIds() ?? [];
    expect(strokeIds).toHaveLength(1);
    r.selectStrokes(strokeIds);
    const selBefore = r.engine.getSnapshot('selection');
    expect(selBefore.empty).toBe(false);
    expect(selBefore.bounds).not.toBeNull();

    const top0 = r.camera().topPt;
    // Relaxed 104.2 pt touch landing inside the selection box: rejected as size palm, no move, no scroll.
    r.touch('down', 1, 2000, 104.2, { x: 300, y: 390 });
    r.at(2060);
    r.touch('move', 1, 2060, 104.2, { x: 380, y: 300 });
    r.at(2090);
    r.touch('move', 1, 2090, 104.2, { x: 420, y: 240 });
    r.at(2120);
    r.touch('up', 1, 2120, 104.2, { x: 420, y: 240 });
    r.at(2200);
    expect(r.camera().topPt).toBe(top0);
    expect(r.palms()).toEqual([{ reason: 'size', pointerId: 1 }]);
    expect(r.engine.getSnapshot('selection').bounds).toEqual(selBefore.bounds);

    // Strict 72.9 pt touch dragging the selection that grows to 104.2 pt within 150 ms: reclassified as size palm and reverted.
    r.touch('down', 2, 2250, 72.9, { x: 300, y: 390 });
    r.at(2310);
    r.touch('move', 2, 2310, 72.9, { x: 360, y: 350 });
    r.at(2330);
    r.touch('move', 2, 2330, 104.2, { x: 400, y: 320 });
    r.at(2360);
    r.touch('up', 2, 2360, 104.2, { x: 400, y: 320 });
    r.at(2450);
    expect(r.palms()).toEqual([
      { reason: 'size', pointerId: 1 },
      { reason: 'size', pointerId: 2 },
    ]);
    expect(r.engine.getSnapshot('selection').bounds).toEqual(selBefore.bounds);
    await r.destroy();
  });

  it('rejects a relaxed tap on armed Move here without invoking selection.moveTo (catches T1)', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3, selectionActions: true });
    r.pen('down', 0, { x: 260, y: 360 });
    r.at(10);
    r.pen('move', 10, { x: 340, y: 420 });
    r.at(20);
    r.pen('up', 20, { x: 340, y: 420 });
    r.at(2000);
    expect(r.strokes()).toBe(1);
    const strokeIds = r.page()?.strokeIds() ?? [];
    expect(strokeIds).toHaveLength(1);
    r.selectStrokes(strokeIds);
    const selBefore = r.engine.getSnapshot('selection');
    expect(selBefore.empty).toBe(false);
    expect(selBefore.bounds).not.toBeNull();

    expect(
      await r.actions.invoke('selection.moveHere', { screen: 'editor', source: 'toolbar' }),
    ).toBe(true);
    const invoked = vi.spyOn(r.actions, 'invoke');
    // Relaxed 104.2 pt tap (down, up, no move) away from the selection.
    r.touch('down', 1, 2000, 104.2, { x: 520, y: 560 });
    r.at(2060);
    r.touch('up', 1, 2060, 104.2, { x: 520, y: 560 });
    r.at(2200);
    expect(r.palms()).toEqual([{ reason: 'size', pointerId: 1 }]);
    expect(invoked).not.toHaveBeenCalledWith('selection.moveTo', expect.anything());
    expect(r.engine.getSnapshot('selection').bounds).toEqual(selBefore.bounds);
    await r.destroy();
  });

  it('R1 (probe G1): a palm joining a >750 ms scroll and growing within 150 ms is rejected without undoing the scroll', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    // Open pen window so 104.2 pt is above the strict 100 pt early growth cap.
    r.pen('down', -410);
    r.pen('up', -400);
    const top0 = r.camera().topPt;
    r.touch('down', 1, 0, 62.5, { x: 300, y: 600 });
    r.at(60);
    r.touch('move', 1, 60, 62.5, { x: 300, y: 580 });
    for (let t = 100; t <= 1000; t += 100) {
      r.at(t);
      r.touch('move', 1, t, 62.5, { x: 300, y: 580 - (t / 1000) * 200 });
    }
    const scrolled = r.camera().topPt;
    expect(scrolled).toBeGreaterThan(top0 + 150);
    // Palm joins at 1000 ms at 62.5 pt, moves with the finger, and reaches 104.2 pt at 1100 ms (100 ms after its down).
    r.touch('down', 2, 1000, 62.5, { x: 380, y: 380 });
    r.at(1060);
    r.touch('move', 1, 1060, 62.5, { x: 300, y: 365 });
    r.touch('move', 2, 1060, 83.4, { x: 380, y: 365 });
    r.at(1100);
    r.touch('move', 2, 1100, 104.2, { x: 380, y: 355 });
    r.at(1350);
    expect(r.palms()).toEqual([{ reason: 'size', pointerId: 2 }]);
    expect(r.camera().topPt).toBeGreaterThan(top0 + 150);
    await r.destroy();
  });

  it('held-Pencil backstop (HF4d review observation): Pencil held still > 2 s keeps stroke whole and blocks a 100 pt touch drag from scrolling', async () => {
    const r = await rig({ oneFingerMode: 'scroll', pageCount: 3 });
    const top0 = r.camera().topPt;
    // Pencil touches down and draws an initial segment, then rests still > 2 s (past shield PEN_STALE_MS).
    r.pen('down', 0, { x: 200, y: 240 });
    r.at(20);
    r.pen('move', 20, { x: 240, y: 250 });
    r.at(2300);
    // A 100 pt touch (within HF4d's 112 pt relaxed cap) lands and drags while the Pencil is still down.
    r.touch('down', 1, 2300, 100, { x: 320, y: 560 });
    r.at(2360);
    r.touch('move', 1, 2360, 100, { x: 320, y: 440 });
    r.at(2420);
    r.touch('move', 1, 2420, 100, { x: 320, y: 320 });
    r.at(2460);
    r.touch('up', 1, 2460, 100, { x: 320, y: 320 });
    // Pencil resumes moving and finishes the same unbroken stroke.
    r.at(2500);
    r.pen('move', 2500, { x: 300, y: 270 });
    r.at(2540);
    r.pen('up', 2540, { x: 340, y: 280 });
    r.at(2700);
    expect(r.camera().topPt).toBeCloseTo(top0, 1);
    expect(r.strokes()).toBe(1);
    expect(r.downs).toEqual([99]);
    // All 4 pen events (down, move before pause, move after pause, up) belong to one unbroken stroke (no cut/cancel).
    expect(r.penEvents).toEqual(['down', 'move', 'move', 'up']);
    await r.destroy();
  });
});

describe('[GEST-1][TXT-1] palm shield on a real engine: touch verdicts on the engine overlay (T14h)', () => {
  it('a feature reads what the shield made of each touch through the overlay until the engine is destroyed', async () => {
    const r = await rig();
    const overlay = r.overlay();
    if (overlay === null) throw new Error('No extension context');
    // A palm-sized contact is a palm from its down, and still one after its up.
    r.touch('down', 1, 0, 125);
    expect(touchVerdict(overlay, 1)).toBe('palm');
    r.at(10);
    r.touch('up', 1, 10);
    expect(touchVerdict(overlay, 1)).toBe('palm');
    // A finger tap later is a finger, through its up; the palm before it is forgotten when it lands.
    r.at(300);
    r.touch('down', 2, 300, 30);
    expect(touchVerdict(overlay, 1)).toBeNull();
    expect(touchVerdict(overlay, 2)).toBe('finger');
    r.at(330);
    r.touch('up', 2, 330);
    r.at(500);
    expect(touchVerdict(overlay, 2)).toBe('finger');
    // A Pencil hovering in mid-tap makes the finger a palm.
    r.touch('down', 3, 500, 30);
    r.at(520);
    r.pen('hover', 520);
    expect(r.palms()).toEqual([
      { reason: 'size', pointerId: 1 },
      { reason: 'pen', pointerId: 3 },
    ]);
    r.at(530);
    r.touch('up', 3, 530);
    expect(touchVerdict(overlay, 3)).toBe('palm');
    expect(touchVerdict(overlay, 99)).toBeNull();
    await r.destroy();
    expect(touchVerdict(overlay, 3)).toBeNull();
  });
});
