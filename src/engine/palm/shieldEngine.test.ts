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
}

/** Where the contacts land, in page pt (well inside the page and away from the Safari-tab edge bands). */
const AT: Point = { x: 200, y: 240 };

async function rig(options: RigOptions = {}) {
  const clock = createFakeClock();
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
  const pen: ToolFactory = (ctx) => {
    const inner = createFixturePen(ctx);
    return {
      ...inner,
      onPointerDown(p) {
        downs.push(p.pointerId);
        inner.onPointerDown(p);
      },
    };
  };
  const tools = createToolRegistry();
  tools.register(FIXTURE_PEN_ID, pen);
  const announce = vi.fn<(message: string) => void>();
  const deviceChanged = createEmitter();
  const extensions = createEngineExtensionRegistry();
  let extCtx: EngineExtensionContext | null = null;
  extensions.register('hf4d-test-hook', (ctx) => {
    extCtx = ctx;
    return { destroy: () => undefined };
  });
  const deps: EngineDeps = {
    ...kit,
    docs,
    notebookId,
    container,
    bridge: createFakeBridge(),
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
    actions: deps.actions,
    tools,
    selectTool: (toolId: string) => extCtx?.tools.select(toolId) ?? false,
    selectStrokes: (strokeIds: readonly string[]) =>
      extCtx?.selection.set({ empty: false, pageId: page.id, strokeIds, itemIds: [] }),
    page: () => runtime.pages.page(page.id),
    announce,
    downs,
    events,
    /** Moves the engine clock to `ms` after `t0`, firing the shield's and recogniser's due timers on the way. */
    at(ms: number): void {
      const target = t0 + ms;
      while (clock.monotonic() < target) clock.advance(1);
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

  it('keeps Draw mode strict outside the pen window (104.2 pt rejected, no stroke)', async () => {
    const r = await rig({ oneFingerMode: 'draw', pageCount: 3 });
    r.touch('down', 1, 0, 104.2, { x: 300, y: 400 });
    r.at(60);
    r.touch('move', 1, 60, 104.2, { x: 340, y: 420 });
    r.at(100);
    r.touch('up', 1, 100, 104.2, { x: 340, y: 420 });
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
});
