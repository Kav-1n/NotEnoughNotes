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
import type { EngineDeps, GestureEvent, PalmThresholds, Point, ToolFactory } from '../types';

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
    extensions: createEngineExtensionRegistry(),
    strokeFilters: createStrokeFilterRegistry(),
    actions: createActionRegistry(),
    announce,
    device: {
      oneFingerMode: 'draw',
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
  ): void {
    const lifted = kind === 'up' || kind === 'cancel' || kind === 'hover';
    const sample = {
      x: client?.x ?? 0,
      y: client?.y ?? 0,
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
    announce,
    downs,
    events,
    /** Moves the engine clock to `ms` after `t0`, firing the shield's and recogniser's due timers on the way. */
    at(ms: number): void {
      const target = t0 + ms;
      while (clock.monotonic() < target) clock.advance(1);
    },
    touch(kind: RawPointerKind, pointerId: number, ms: number, size?: number): void {
      send('touch', kind, pointerId, ms, size);
    },
    pen(kind: RawPointerKind, ms: number): void {
      send('pen', kind, 99, ms);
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
    r.touch('move', 1, 5, 45);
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
