// @vitest-environment jsdom
/**
 * Real-engine integration tests for B3-fix rulings 2 & 4 (E2).
 *
 * Unlike `src/engine/core/engine.test.ts` (which mocks `installTools`), this file runs the real
 * `createEngine` with the real `installTools` to verify:
 * - Ruling 2: `gesturePrefs` channel reads live `prefs.get('gestures')` (`snap.delayMs` at 300 ms
 *   and 1000 ms; `snap.enabled: false` disables snapping).
 * - Ruling 4 (E2): real `blur`, `visibilitychange` (`hidden`), and `lostpointercapture` events
 *   clear wet ink, commit nothing, and make later `pointermove`/`pointerup` for that pointer a no-op.
 */
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHAPE_KIND, decodeStroke } from '@/ink';
import { createEmitter } from '@/lib/emitter';
import { createScheduler } from '@/lib/scheduler';
import { notebookDocId, notebookOf, pageDocId, pageOf, prefsOf } from '@/model';
import { createFakeBridge, type FakeBridgeOptions } from '@/platform/testing';
import { createFakeClock, createManualFrames } from '@/test/data';
import { createRecordingContext } from '@/test/recordingContext';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createActionRegistry } from '../actions';
import { createEngine } from '../core/engine';
import {
  BALLPOINT_ID,
  ERASER_ID,
  FINELINER_ID,
  FOUNTAIN_ID,
  HIGHLIGHTER_ID,
  SHAPE_ID,
  createBallpoint,
  createEraser,
  createFineliner,
  createFountain,
  createHighlighter,
  createShapeTool,
} from './index';
import {
  createBackgroundRegistry,
  createEngineExtensionRegistry,
  createItemKindRegistry,
  createStrokeFilterRegistry,
  createToolRegistry,
} from '../registries';
import type { EngineDeps, EngineStrings } from '../types';

const TEST_STRINGS: EngineStrings = {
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
  pageLabel: (i, n) => `${String(i)} / ${String(n)}`,
  undoAnnounce: (l) => `Undid ${l}`,
  redoAnnounce: (l) => `Redid ${l}`,
  historyTyping: 'typing',
  pen: 'Pen',
  fountain: 'Fountain',
  fineliner: 'Fineliner',
  highlighter: 'Highlighter',
  eraser: 'Eraser',
  shapes: 'Shapes',
  previousTool: 'Previous',
  toggleEraser: 'Toggle eraser',
  widthDecrease: 'Decrease width',
  widthIncrease: 'Increase width',
  nextPreset: 'Next preset',
  clearPage: 'Clear page',
  eraseLabel: 'Erase',
  shapeLabel: 'Shape',
  applyPreset: (n) => `Apply preset ${String(n)}`,
};

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function makePointerEvent(
  type: string,
  init: {
    pointerId?: number;
    pointerType?: string;
    clientX?: number;
    clientY?: number;
    buttons?: number;
    pressure?: number;
  },
): PointerEvent {
  const ev = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
  Object.defineProperties(ev, {
    pointerId: { value: init.pointerId ?? 1 },
    pointerType: { value: init.pointerType ?? 'pen' },
    button: { value: 0 },
    clientX: { value: init.clientX ?? 0 },
    clientY: { value: init.clientY ?? 0 },
    buttons: { value: init.buttons ?? 1 },
    pressure: { value: init.pressure ?? 0.5 },
    tiltX: { value: 0 },
    tiltY: { value: 0 },
    twist: { value: 0 },
    isPrimary: { value: true },
    getCoalescedEvents: { value: () => [ev] },
    getPredictedEvents: { value: () => [] },
  });
  return ev;
}

async function mountRealEngine(bridgeOptions: FakeBridgeOptions = {}) {
  const clock = createFakeClock(1000);
  const frames = createManualFrames();
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, clock);
  const notebookId = 'b3-int-nb';
  const nbDocId = notebookDocId(notebookId);
  const nbDoc = await docs.open(nbDocId);
  const notebook = notebookOf(nbDoc, kit.model);
  notebook.pages.create({ id: 'p1' });
  docs.release(nbDocId);

  const container = document.createElement('div');
  Object.defineProperty(container, 'clientWidth', { value: 800, configurable: true });
  Object.defineProperty(container, 'clientHeight', { value: 1000, configurable: true });
  const containerRect: DOMRect = {
    left: 0,
    top: 0,
    right: 800,
    bottom: 1000,
    width: 800,
    height: 1000,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  };
  container.getBoundingClientRect = () => containerRect;
  document.body.append(container);

  const recorders = new Map<HTMLCanvasElement, ReturnType<typeof createRecordingContext>>();
  const recorderFor = (canvas: HTMLCanvasElement) => {
    let rec = recorders.get(canvas);
    if (!rec) {
      rec = createRecordingContext();
      recorders.set(canvas, rec);
    }
    return rec;
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return recorderFor(this) as unknown as CanvasRenderingContext2D;
  });
  // Mock pointer capture on Element so jsdom supports setPointerCapture
  const captured = new Set<number>();
  Element.prototype.setPointerCapture = vi.fn((id: number) => {
    captured.add(id);
  });
  Element.prototype.releasePointerCapture = vi.fn((id: number) => {
    captured.delete(id);
  });
  Element.prototype.hasPointerCapture = vi.fn((id: number) => captured.has(id));

  const prefs = prefsOf(new Y.Doc({ guid: 'prefs' }), kit.model);
  const bridge = createFakeBridge(bridgeOptions);
  const tools = createToolRegistry();
  tools.register(BALLPOINT_ID, createBallpoint);
  tools.register(FOUNTAIN_ID, createFountain);
  tools.register(FINELINER_ID, createFineliner);
  tools.register(HIGHLIGHTER_ID, createHighlighter);
  tools.register(ERASER_ID, createEraser);
  tools.register(SHAPE_ID, createShapeTool);

  const deviceChanged = createEmitter();
  const deps: EngineDeps = {
    ...kit,
    docs,
    notebookId,
    container,
    bridge,
    scheduler: createScheduler({ clock, frames }),
    prefs,
    tools,
    backgrounds: createBackgroundRegistry(),
    items: createItemKindRegistry(),
    extensions: createEngineExtensionRegistry(),
    strokeFilters: createStrokeFilterRegistry(),
    actions: createActionRegistry(),
    announce: vi.fn(),
    device: {
      oneFingerMode: 'scroll',
      palm: {},
      hoverPreview: true,
      handedness: 'right',
      penSeen: false,
      markPenSeen: vi.fn(),
      subscribe: (cb) => deviceChanged.subscribe(cb),
      edgeProtection: 'bottom',
    },
    strings: TEST_STRINGS,
  };

  let nextFrame = 0;
  const engineFrames = new Map<number, () => void>();
  const engine = createEngine(deps, {
    frames: {
      request(cb) {
        const id = ++nextFrame;
        const unsub = frames.request(() => {
          engineFrames.delete(id);
          cb(clock.monotonic());
        });
        engineFrames.set(id, unsub);
        return id;
      },
      cancel(id) {
        engineFrames.get(id)?.();
        engineFrames.delete(id);
      },
    },
    measure: () => ({ left: 0, top: 0, width: 800, height: 1000 }),
    makePath: () => ({
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      quadraticCurveTo: vi.fn(),
    }),
  });
  const ready = engine.mount();
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
    frames.step();
  }
  await ready;
  frames.flushAll({ maxFrames: 10 });

  const pageDoc = await docs.open(pageDocId('p1'));
  const page = pageOf(pageDoc, kit.model);

  const viewport = container.querySelector<HTMLElement>('.viewport');
  if (!viewport) throw new Error('expected engine .viewport');
  const vp = viewport;
  vp.getBoundingClientRect = () => containerRect;

  function drawHorizontalLine(y: number, holdMs: number, pointerId = 1) {
    const beforeIds = new Set(page.strokeIds());
    const startX = 120;
    const endX = 320;
    vp.dispatchEvent(makePointerEvent('pointerdown', { pointerId, clientX: startX, clientY: y }));
    for (let i = 1; i <= 10; i++) {
      clock.advance(10);
      vp.dispatchEvent(
        makePointerEvent('pointermove', {
          pointerId,
          clientX: startX + ((endX - startX) * i) / 10,
          clientY: y,
        }),
      );
    }
    if (holdMs > 0) {
      clock.advance(holdMs);
      frames.flushAll({ maxFrames: 10 });
    }
    vp.dispatchEvent(
      makePointerEvent('pointerup', { pointerId, clientX: endX, clientY: y, buttons: 0 }),
    );
    frames.flushAll({ maxFrames: 10 });
    const addedId = page.strokeIds().find((id) => !beforeIds.has(id));
    if (!addedId) return null;
    const r = decodeStroke(page.stroke(addedId) ?? new Uint8Array());
    if (!r.ok) throw new Error('decode failed');
    return r.stroke;
  }

  function strokes() {
    return page.strokeIds().map((id) => {
      const r = decodeStroke(page.stroke(id) ?? new Uint8Array());
      if (!r.ok) throw new Error('decode failed');
      return r.stroke;
    });
  }

  const wetCanvas = container.querySelector<HTMLCanvasElement>('canvas.wet');
  if (!wetCanvas) throw new Error('expected engine canvas.wet');
  const wetRecorder = recorderFor(wetCanvas);

  return {
    engine,
    bridge,
    prefs,
    clock,
    frames,
    viewport,
    page,
    wetRecorder,
    drawHorizontalLine,
    strokes,
    /** Every recorded 2D-context call on every canvas (tiles, wet, overlay). */
    canvasCalls: () => [...recorders.values()].reduce((n, r) => n + r.calls().length, 0),
    destroy: () => {
      docs.release(pageDocId('p1'));
      void engine.destroy();
    },
  };
}

describe('B3-fix real engine integration (rulings 2 & 4 E2)', () => {
  it('ruling 2: pen built through createEngine + installTools reads live snap.delayMs (300ms, 1000ms) and snap.enabled', async () => {
    const rig = await mountRealEngine();
    try {
      // 1) Set snap.delayMs = 300 -> 350ms hold snaps, 200ms hold does not
      rig.prefs.setGesture('snap.delayMs', 300);
      const s1 = rig.drawHorizontalLine(120, 200, 1);
      expect(s1).not.toBeNull();
      expect(s1?.shape).toBeUndefined();

      const s2 = rig.drawHorizontalLine(160, 350, 2);
      expect(s2).not.toBeNull();
      expect(s2?.shape?.kind).toBe(SHAPE_KIND.line);

      // 2) Change snap.delayMs = 1000 -> 600ms hold does NOT snap, 1050ms hold DOES snap
      rig.prefs.setGesture('snap.delayMs', 1000);
      const s3 = rig.drawHorizontalLine(200, 600, 3);
      expect(s3).not.toBeNull();
      expect(s3?.shape).toBeUndefined();

      const s4 = rig.drawHorizontalLine(240, 1050, 4);
      expect(s4).not.toBeNull();
      expect(s4?.shape?.kind).toBe(SHAPE_KIND.line);

      // 3) Set snap.enabled = false -> 1200ms hold does NOT snap
      rig.prefs.setGesture('snap.enabled', false);
      const s5 = rig.drawHorizontalLine(280, 1200, 5);
      expect(s5).not.toBeNull();
      expect(s5?.shape).toBeUndefined();
    } finally {
      rig.destroy();
    }
  });

  for (const trigger of ['blur', 'hidden', 'lostpointercapture'] as const) {
    it(`ruling 4 E2: ${trigger} clears wet ink, commits nothing, and ignores later move/up`, async () => {
      const rig = await mountRealEngine();
      try {
        const pid = 7;
        const fillBefore = rig.wetRecorder.calls('fill').length;
        rig.viewport.dispatchEvent(
          makePointerEvent('pointerdown', { pointerId: pid, clientX: 140, clientY: 160 }),
        );
        rig.clock.advance(10);
        rig.viewport.dispatchEvent(
          makePointerEvent('pointermove', { pointerId: pid, clientX: 240, clientY: 160 }),
        );
        rig.frames.flushAll({ maxFrames: 10 });
        const fillDuring = rig.wetRecorder.calls('fill').length;
        expect(fillDuring).toBeGreaterThan(fillBefore);

        const clearBefore = rig.wetRecorder.calls('clearRect').length;

        if (trigger === 'blur') {
          window.dispatchEvent(new Event('blur'));
        } else if (trigger === 'hidden') {
          rig.bridge.emitVisibility('hidden');
        } else {
          rig.viewport.dispatchEvent(
            makePointerEvent('lostpointercapture', { pointerId: pid, clientX: 240, clientY: 160 }),
          );
        }
        rig.frames.flushAll({ maxFrames: 10 });

        // Wet canvas specifically cleared and nothing committed
        const clearAfter = rig.wetRecorder.calls('clearRect').length;
        expect(clearAfter).toBeGreaterThan(clearBefore);
        expect(rig.page.strokeIds()).toHaveLength(0);

        // Subsequent move and up for the cancelled pointer do nothing (no new wet fills, no commit)
        const fillAfterCancel = rig.wetRecorder.calls('fill').length;
        rig.clock.advance(10);
        rig.viewport.dispatchEvent(
          makePointerEvent('pointermove', { pointerId: pid, clientX: 300, clientY: 160 }),
        );
        rig.clock.advance(10);
        rig.viewport.dispatchEvent(
          makePointerEvent('pointerup', {
            pointerId: pid,
            clientX: 300,
            clientY: 160,
            buttons: 0,
          }),
        );
        rig.frames.flushAll({ maxFrames: 10 });
        expect(rig.wetRecorder.calls('fill').length).toBe(fillAfterCancel);
        expect(rig.page.strokeIds()).toHaveLength(0);
      } finally {
        rig.destroy();
      }
    });
  }
});

describe('HF3 tip pulse when a shape snaps (real engine)', () => {
  type Rig = Awaited<ReturnType<typeof mountRealEngine>>;

  /** Pen down at (x0, y), ten moves to (x1, y), then the pen rests `holdMs` without lifting. */
  function drawAndHold(rig: Rig, x0: number, x1: number, y: number, holdMs: number) {
    rig.viewport.dispatchEvent(makePointerEvent('pointerdown', { clientX: x0, clientY: y }));
    for (let i = 1; i <= 10; i++) {
      rig.clock.advance(10);
      rig.viewport.dispatchEvent(
        makePointerEvent('pointermove', { clientX: x0 + ((x1 - x0) * i) / 10, clientY: y }),
      );
    }
    rig.clock.advance(holdMs);
    rig.frames.flushAll({ maxFrames: 10 });
  }

  function lift(rig: Rig, x: number, y: number) {
    rig.viewport.dispatchEvent(
      makePointerEvent('pointerup', { clientX: x, clientY: y, buttons: 0 }),
    );
    rig.frames.flushAll({ maxFrames: 10 });
  }

  const pulses = (rig: Rig) =>
    Array.from(rig.viewport.querySelectorAll<HTMLElement>('.overlay > .nen-tip-pulse'));

  const undoSteps = (rig: Rig) => {
    let n = 0;
    while (rig.engine.history.undo() !== null) n += 1;
    return n;
  };

  it('a held 200 px line shows exactly one ring at the tip in the overlay, removed after 280 ms', async () => {
    const rig = await mountRealEngine();
    try {
      // The snap fires 450 ms into the 600 ms rest; the ring (no WAAPI in jsdom: the timed fallback) lives 280 ms.
      drawAndHold(rig, 120, 320, 200, 600);
      const shown = pulses(rig);
      expect(shown).toHaveLength(1);
      const [ring] = shown;
      expect(ring?.getAttribute('aria-hidden')).toBe('true');
      expect(Math.abs(Number.parseFloat(ring?.style.left ?? 'NaN') - 320)).toBeLessThanOrEqual(1);
      expect(Math.abs(Number.parseFloat(ring?.style.top ?? 'NaN') - 200)).toBeLessThanOrEqual(1);
      expect(rig.bridge.haptics.map((h) => h.kind)).toEqual(['alignment']);
      lift(rig, 320, 200);
      expect(rig.strokes().map((s) => s.shape?.kind)).toEqual([SHAPE_KIND.line]);
      rig.clock.advance(150);
      expect(pulses(rig)).toHaveLength(0);
    } finally {
      rig.destroy();
    }
  });

  it('the ring adds no ink, canvas work or undo step: the run matches one on a platform with haptics (no ring)', async () => {
    const runOn = async (haptics: boolean) => {
      const rig = await mountRealEngine({ caps: { haptics } });
      try {
        drawAndHold(rig, 120, 320, 200, 600);
        const rings = pulses(rig).length;
        lift(rig, 320, 200);
        rig.clock.advance(400);
        rig.frames.flushAll({ maxFrames: 10 });
        return {
          rings,
          // Sample times come from the events' real timeStamp, so compare everything but `t`.
          strokes: rig.strokes().map((s) => ({
            tool: s.tool,
            style: s.style,
            shape: s.shape,
            pressureMode: s.pressureMode,
            x: s.samples.x,
            y: s.samples.y,
            pressure: s.samples.pressure,
          })),
          canvasCalls: rig.canvasCalls(),
          haptics: rig.bridge.haptics.map((h) => h.kind),
          undoSteps: undoSteps(rig),
        };
      } finally {
        rig.destroy();
      }
    };
    const web = await runOn(false);
    const native = await runOn(true);
    expect(web.rings).toBe(1);
    expect(native.rings).toBe(0);
    expect(web.strokes).toEqual(native.strokes);
    expect(web.canvasCalls).toBe(native.canvasCalls);
    expect(web.haptics).toEqual(native.haptics);
    expect(web.undoSteps).toBe(native.undoSteps);
  });

  it('no ring for a held handwriting-size stroke', async () => {
    const rig = await mountRealEngine();
    try {
      drawAndHold(rig, 200, 230, 300, 600);
      expect(pulses(rig)).toHaveLength(0);
      lift(rig, 230, 300);
      expect(rig.strokes().map((s) => s.shape)).toEqual([undefined]);
      expect(rig.bridge.haptics).toEqual([]);
    } finally {
      rig.destroy();
    }
  });

  it('engine destroy removes a ring that is still showing', async () => {
    const rig = await mountRealEngine();
    drawAndHold(rig, 120, 320, 200, 500);
    expect(pulses(rig)).toHaveLength(1);
    const overlay = rig.viewport.querySelector('.overlay');
    rig.destroy();
    expect(overlay?.querySelector('.nen-tip-pulse')).toBeNull();
  });
});
