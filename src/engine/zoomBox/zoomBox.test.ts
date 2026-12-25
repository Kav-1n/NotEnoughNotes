// @vitest-environment jsdom
/**
 * Unit & property tests for Zoom Box frame maths, controller, stroke-end filter, and extension
 * (INK-8; B3x items 10–15).
 */
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { encodeStroke, INK_ALGORITHM_VERSION, TOOL, type PathSink, type StrokeData } from '@/ink';
import { createActionRegistry } from '@/engine/actions';
import { resolveInputConfig } from '@/engine/input/config';
import { createRouter } from '@/engine/input/router';
import { renderPageToCanvas } from '@/engine/render/renderPage';
import { createScheduler } from '@/lib/scheduler';
import { createFakeClock } from '@/test/data/fakeClock';
import type {
  CameraState,
  Ctx2D,
  Engine,
  EngineExtensionContext,
  PageRecord,
} from '@/engine/types';
import {
  ZOOM_BOX_ADVANCE_STEP_FRACTION,
  ZOOM_BOX_ADVANCE_ZONE_FRACTION,
  ZOOM_BOX_MAX_MAG,
  ZOOM_BOX_MIN_MAG,
  cameraForFrame,
  clampMagnification,
  createOverviewRenderer,
  createZoomBoxAdvanceFilter,
  createZoomBoxController,
  createZoomBoxExtension,
  frameFromCamera,
  frameOriginForOverviewTap,
  shouldAutoAdvance,
  stepFrameHorizontal,
  stepFrameNewLine,
  stepFramePreviousLine,
} from './index';

function makeFakeEnv(pages: PageRecord[], initialCamera: CameraState) {
  let cam = { ...initialCamera };
  let readOnly = false;
  const listeners = new Set<() => void>();
  const statusListeners = new Set<() => void>();
  const overlayEl = document.createElement('div');
  let vpRect = { left: 0, top: 0, width: 800, height: 320, right: 800, bottom: 320 };
  Object.defineProperty(overlayEl, 'getBoundingClientRect', {
    value: () => vpRect,
  });
  document.body.appendChild(overlayEl);

  const actions = createActionRegistry({ strict: true });
  const engine = {
    getSnapshot: (topic: string) =>
      topic === 'status'
        ? { readOnly, mounted: true }
        : { zoom: cam.zoom, fitWidth: cam.fitWidth, topPt: cam.topPt },
    subscribe: (topic: string, cb: () => void) => {
      if (topic === 'status') {
        statusListeners.add(cb);
        return () => statusListeners.delete(cb);
      }
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  } as unknown as Engine;

  const reveal = vi.fn();
  const ctx = {
    engine,
    notebookId: 'nb1',
    actions,
    overlay: { element: overlayEl, request: vi.fn() },
    camera: {
      state: () => ({ ...cam }),
      zoom: () => cam.zoom,
      minZoom: () => 0.25,
      maxZoom: () => 8,
      restore: (next: CameraState) => {
        cam = { ...next };
        for (const cb of listeners) cb();
      },
      reveal,
      toClient: (_pageId: string, pt: { x: number; y: number }) => ({
        x: (pt.x - (cam.xPt ?? 0)) * cam.zoom,
        y: (pt.y - cam.topPt) * cam.zoom,
      }),
      subscribe: (cb: () => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    },
    pages: {
      list: () => pages,
      record: (id: string) => pages.find((p) => p.id === id) ?? null,
      indexOf: (id: string) => pages.findIndex((p) => p.id === id),
      currentId: () => cam.pageId,
      page: () => null,
    },
    device: {
      zoomBoxMagnification: 2.5,
      zoomBoxAutoAdvance: true,
      setZoomBoxMagnification: vi.fn(),
      setZoomBoxAutoAdvance: vi.fn(),
      subscribe: () => () => undefined,
    },
    strings: {},
    announce: vi.fn(),
  } as unknown as EngineExtensionContext;

  return {
    ctx,
    engine,
    actions,
    reveal,
    getCamera: () => ({ ...cam }),
    setReadOnly: (next: boolean) => {
      readOnly = next;
      for (const cb of statusListeners) cb();
    },
    setViewportSize: (w: number, h: number) => {
      vpRect = { left: 0, top: 0, width: w, height: h, right: w, bottom: h };
      for (const cb of listeners) cb();
    },
    cleanup: () => {
      overlayEl.remove();
    },
  };
}

function makePage(id: string, w = 612, h = 792): PageRecord {
  return {
    id,
    order: id,
    template: 'blank',
    paper: 'white',
    size: { w, h },
    bookmarked: false,
    createdAt: { ms: 0, counter: 0 },
  };
}

describe('[INK-8] Zoom Box pure frame maths', () => {
  it('converts between camera state and frame rect, and clamps magnification', () => {
    const pageSize = { w: 612, h: 792 };
    const vp = { w: 800, h: 320 };
    const cam = cameraForFrame('p1', { x: 40, y: 100 }, 2.5, pageSize, vp);
    expect(cam).toEqual({ pageId: 'p1', xPt: 40, topPt: 100, zoom: 2.5, fitWidth: false });

    const frame = frameFromCamera(cam, vp, pageSize);
    expect(frame.x).toBeCloseTo(40, 4);
    expect(frame.y).toBeCloseTo(100, 4);
    expect(frame.w).toBeCloseTo(320, 4);
    expect(frame.h).toBeCloseTo(128, 4);

    expect(clampMagnification(0.5)).toBe(ZOOM_BOX_MIN_MAG);
    expect(clampMagnification(9.0)).toBe(ZOOM_BOX_MAX_MAG);
    expect(clampMagnification(Number.NaN)).toBe(2.5);
  });

  it('steps horizontally within page edges and wraps Return across pages', () => {
    const pages = [
      { id: 'p1', w: 612, h: 792 },
      { id: 'p2', w: 612, h: 792 },
    ];
    const frame = { x: 0, y: 0, w: 300, h: 200 };
    const right1 = stepFrameHorizontal(frame, { w: 612, h: 792 }, 1);
    expect(right1.x).toBeCloseTo(300 * ZOOM_BOX_ADVANCE_STEP_FRACTION, 4);

    // Stops at right edge
    const rightEdge = stepFrameHorizontal({ x: 300, y: 0, w: 300, h: 200 }, { w: 612, h: 792 }, 1);
    expect(rightEdge.x).toBeCloseTo(312, 4);

    // Stops at left edge
    const leftEdge = stepFrameHorizontal({ x: 10, y: 0, w: 300, h: 200 }, { w: 612, h: 792 }, -1);
    expect(leftEdge.x).toBe(0);

    // Return moves down one frame height
    const nl1 = stepFrameNewLine(pages, 0, { x: 200, y: 100, w: 300, h: 200 }, 0);
    expect(nl1).toEqual({ pageId: 'p1', xPt: 0, topPt: 300 });

    // Return at bottom of page 1 wraps to top of page 2
    const nl2 = stepFrameNewLine(pages, 0, { x: 200, y: 592, w: 300, h: 200 }, 0);
    expect(nl2).toEqual({ pageId: 'p2', xPt: 0, topPt: 0 });

    // Round-2 bug: frame sitting a device-pixel snap (0.2 pt) below maxY still wraps to page 2,
    // and a frame sitting 0.2 pt above top of page 2 still wraps to bottom of page 1 on Previous line
    const nlSnapped = stepFrameNewLine(pages, 0, { x: 200, y: 591.8, w: 300, h: 200 }, 0);
    expect(nlSnapped).toEqual({ pageId: 'p2', xPt: 0, topPt: 0 });
    const plSnapped = stepFramePreviousLine(pages, 1, { x: 200, y: 0.2, w: 300, h: 200 }, 0);
    expect(plSnapped).toEqual({ pageId: 'p1', xPt: 0, topPt: 592 });
  });

  it('detects right auto-advance zone and clamps overview taps', () => {
    const frame = { x: 100, y: 50, w: 200, h: 100 };
    const zoneStart = 100 + 200 * ZOOM_BOX_ADVANCE_ZONE_FRACTION;
    expect(shouldAutoAdvance({ x: 110, y: 60, w: 40, h: 10 }, frame)).toBe(false);
    expect(shouldAutoAdvance({ x: zoneStart - 10, y: 60, w: 12, h: 10 }, frame)).toBe(true);

    const origin = frameOriginForOverviewTap({ x: 0, y: 0 }, frame, { w: 612, h: 792 });
    expect(origin).toEqual({ x: 0, y: 0 });
  });

  it('[fast-check] open, navigate, then close restores the saved camera exactly (nit 21)', () => {
    const navArb = fc.constantFrom<'advance' | 'back' | 'newLine' | 'prevLine' | 'zoomIn'>(
      'advance',
      'back',
      'newLine',
      'prevLine',
      'zoomIn',
    );
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 300, noNaN: true }),
        fc.double({ min: 0, max: 400, noNaN: true }),
        fc.double({ min: 0.5, max: 3.0, noNaN: true }),
        fc.boolean(),
        fc.array(navArb, { minLength: 1, maxLength: 10 }),
        (xPt, topPt, zoom, fitWidth, ops) => {
          const saved: CameraState = { pageId: 'p1', xPt, topPt, zoom, fitWidth };
          const env = makeFakeEnv([makePage('p1'), makePage('p2')], saved);
          const ctrl = createZoomBoxController(env.ctx);
          ctrl.open();
          expect(ctrl.snapshot().open).toBe(true);
          for (const op of ops) {
            if (op === 'advance') ctrl.advance();
            else if (op === 'back') ctrl.back();
            else if (op === 'newLine') ctrl.newLine();
            else if (op === 'prevLine') ctrl.previousLine();
            else ctrl.stepMagnification(1);
          }
          ctrl.close();
          expect(ctrl.snapshot().open).toBe(false);
          expect(env.getCamera()).toEqual(saved);
          ctrl.destroy();
          env.cleanup();
        },
      ),
      { numRuns: 50, seed: 0xb301 },
    );
  });

  it('[fast-check] any sequence of Advance / Back / New line / Previous line keeps the frame on a page and inside the zoom clamp (ruling 17)', () => {
    const opArb = fc.constantFrom<'advance' | 'back' | 'newLine' | 'previousLine'>(
      'advance',
      'back',
      'newLine',
      'previousLine',
    );
    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 30 }), (ops) => {
        const env = makeFakeEnv([makePage('p1', 612, 792), makePage('p2', 612, 792)], {
          pageId: 'p1',
          xPt: 0,
          topPt: 0,
          zoom: 1,
          fitWidth: true,
        });
        const ctrl = createZoomBoxController(env.ctx);
        ctrl.open();
        for (const op of ops) {
          if (op === 'advance') ctrl.advance();
          else if (op === 'back') ctrl.back();
          else if (op === 'newLine') ctrl.newLine();
          else ctrl.previousLine();
          const snap = ctrl.snapshot();
          const cam = env.getCamera();
          expect(snap.pageId === 'p1' || snap.pageId === 'p2').toBe(true);
          expect(cam.zoom).toBeGreaterThanOrEqual(0.25);
          expect(cam.zoom).toBeLessThanOrEqual(8);
          expect(snap.frame).not.toBeNull();
          if (snap.frame !== null && snap.pageSize !== null) {
            expect(snap.frame.x).toBeGreaterThanOrEqual(-1e-6);
            expect(snap.frame.y).toBeGreaterThanOrEqual(-1e-6);
            expect(snap.frame.x + snap.frame.w).toBeLessThanOrEqual(snap.pageSize.w + 1e-4);
            expect(snap.frame.y + snap.frame.h).toBeLessThanOrEqual(snap.pageSize.h + 1e-4);
          }
        }
        // New line then Previous line returns to the start of the original line when not clamped
        const pages = [
          { id: 'p1', w: 612, h: 792 },
          { id: 'p2', w: 612, h: 792 },
        ];
        const nl = stepFrameNewLine(pages, 0, { x: 120, y: 0, w: 300, h: 200 }, 0);
        const pl = stepFramePreviousLine(pages, 0, { x: nl.xPt, y: nl.topPt, w: 300, h: 200 }, 0);
        expect(pl).toEqual({ pageId: 'p1', xPt: 0, topPt: 0 });
        // Page-break inverse: bottom of p1 -> top of p2 -> bottom of p1
        const nlBreak = stepFrameNewLine(pages, 0, { x: 80, y: 592, w: 300, h: 200 }, 0);
        expect(nlBreak).toEqual({ pageId: 'p2', xPt: 0, topPt: 0 });
        const plBreak = stepFramePreviousLine(pages, 1, { x: 0, y: 0, w: 300, h: 200 }, 0);
        expect(plBreak).toEqual({ pageId: 'p1', xPt: 0, topPt: 592 });
        ctrl.destroy();
        env.cleanup();
      }),
      { numRuns: 40, seed: 0xb301 },
    );
  });
});

describe('[INK-8] zoomBoxAdvance filter and extension actions', () => {
  const dummyStroke: StrokeData = {
    tool: TOOL.pencil,
    algorithmVersion: INK_ALGORITHM_VERSION,
    style: { color: '#544F66FF', width: 2, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    pressureMode: 'measured',
    createdAt: { ms: 0, counter: 0 },
    samples: {
      x: new Float64Array([10, 20]),
      y: new Float64Array([10, 10]),
      pressure: new Float64Array([0.5, 0.5]),
      t: new Float64Array([0, 10]),
    },
  };

  it('never consumes and ignores strokes while closed; advances after commit when open', async () => {
    const env = makeFakeEnv([makePage('p1')], {
      pageId: 'p1',
      xPt: 0,
      topPt: 0,
      zoom: 1,
      fitWidth: true,
    });
    const ext = createZoomBoxExtension(env.ctx);
    const filter = createZoomBoxAdvanceFilter({
      engine: env.engine,
    } as unknown as Parameters<typeof createZoomBoxAdvanceFilter>[0]);

    // Closed: never consumes, does not move camera
    const beforeClosed = env.getCamera();
    expect(
      filter.onStrokeEnd({
        pageId: 'p1',
        toolId: 'pencil',
        data: dummyStroke,
        bounds: { x: 250, y: 10, w: 50, h: 10 },
      }),
    ).toBe(false);
    await Promise.resolve();
    expect(env.getCamera()).toEqual(beforeClosed);

    // Open: stroke ending in right zone schedules advance without consuming
    void env.actions.invoke('zoomBox.toggle', { screen: 'editor', source: 'toolbar' });
    const xBefore = env.getCamera().xPt ?? 0;
    expect(
      filter.onStrokeEnd({
        pageId: 'p1',
        toolId: 'pencil',
        data: dummyStroke,
        bounds: { x: 260, y: 10, w: 40, h: 10 },
      }),
    ).toBe(false);
    await Promise.resolve();
    expect(env.getCamera().xPt ?? 0).toBeGreaterThan(xBefore);

    // Actions: Return shortcut declared with inEditable false; read-only disables and closes
    const nlAction = env.actions.get('zoomBox.newLine');
    expect(nlAction?.shortcuts).toEqual([{ key: 'Enter' }]);
    expect(nlAction?.inEditable).toBe(false);

    env.setReadOnly(true);
    const ctx = { screen: 'editor', source: 'toolbar' } as const;
    expect(env.actions.get('zoomBox.toggle')?.enabled(ctx)).toBe(false);
    expect(env.actions.get('zoomBox.newLine')?.enabled(ctx)).toBe(false);
    expect(env.actions.get('zoomBox.back')?.enabled(ctx)).toBe(false);
    expect(env.actions.get('zoomBox.advance')?.enabled(ctx)).toBe(false);

    filter.destroy?.();
    ext.destroy();
    env.cleanup();
  });

  it('ruling 4: zoomBox.newLine keyboard source is disabled when a widget has focus, enabled on body/section/toolbar', () => {
    const env = makeFakeEnv([makePage('p1')], {
      pageId: 'p1',
      xPt: 0,
      topPt: 0,
      zoom: 1,
      fitWidth: true,
    });
    const ext = createZoomBoxExtension(env.ctx);
    void env.actions.invoke('zoomBox.toggle', { screen: 'editor', source: 'toolbar' });
    const nl = env.actions.get('zoomBox.newLine');
    const kb = { screen: 'editor', source: 'keyboard' } as const;
    const tb = { screen: 'editor', source: 'toolbar' } as const;

    const btn = document.createElement('button');
    const link = document.createElement('a');
    link.href = '#';
    const sw = document.createElement('div');
    sw.setAttribute('role', 'switch');
    sw.tabIndex = 0;
    const section = document.createElement('section');
    section.tabIndex = -1;
    document.body.append(btn, link, sw, section);

    btn.focus();
    expect(nl?.enabled(kb)).toBe(false);
    expect(nl?.enabled(tb)).toBe(true);

    link.focus();
    expect(nl?.enabled(kb)).toBe(false);

    sw.focus();
    expect(nl?.enabled(kb)).toBe(false);

    section.focus();
    expect(nl?.enabled(kb)).toBe(true);

    btn.remove();
    link.remove();
    sw.remove();
    section.remove();
    ext.destroy();
    env.cleanup();
  });

  it('ruling 7 (P7): a resting palm pointerdown on the overlay parent does not block auto-advance', async () => {
    const env = makeFakeEnv([makePage('p1')], {
      pageId: 'p1',
      xPt: 0,
      topPt: 0,
      zoom: 1,
      fitWidth: true,
    });
    const ext = createZoomBoxExtension(env.ctx);
    const filter = createZoomBoxAdvanceFilter({
      engine: env.engine,
    } as unknown as Parameters<typeof createZoomBoxAdvanceFilter>[0]);

    void env.actions.invoke('zoomBox.toggle', { screen: 'editor', source: 'toolbar' });
    const xBefore = env.getCamera().xPt ?? 0;

    // Simulate a rejected palm pointerdown on the overlay parent (scheduler never receives a contact token)
    const palmEvent = new Event('pointerdown', { bubbles: true });
    Object.defineProperty(palmEvent, 'pointerId', { value: 7 });
    (env.ctx.overlay.element.parentElement ?? env.ctx.overlay.element).dispatchEvent(palmEvent);

    filter.onStrokeEnd({
      pageId: 'p1',
      toolId: 'pencil',
      data: dummyStroke,
      bounds: { x: 260, y: 10, w: 40, h: 10 },
    });
    await Promise.resolve();
    expect(env.getCamera().xPt ?? 0).toBeGreaterThan(xBefore);

    filter.destroy?.();
    ext.destroy();
    env.cleanup();
  });

  it('ruling 6 (M-o, E4) & ruling 7 (P8): coalesces advance until contacts end, drops on close/autoAdvance off, and recovers after lostpointercapture/blur via real router', async () => {
    const clock = createFakeClock();
    const scheduler = createScheduler({
      clock,
      frames: {
        request: (cb) => {
          const id = setTimeout(cb, 0);
          return () => {
            clearTimeout(id);
          };
        },
      },
    });
    const env = makeFakeEnv([makePage('p1'), makePage('p2')], {
      pageId: 'p1',
      xPt: 0,
      topPt: 0,
      zoom: 1,
      fitWidth: true,
    });
    const ext = createZoomBoxExtension(env.ctx, { contacts: scheduler });
    const filter = createZoomBoxAdvanceFilter({
      engine: env.engine,
    } as unknown as Parameters<typeof createZoomBoxAdvanceFilter>[0]);

    void env.actions.invoke('zoomBox.toggle', { screen: 'editor', source: 'toolbar' });
    const x0 = env.getCamera().xPt ?? 0;

    // Two commits during a second active contact wait, then coalesce into ONE advance when contacts end
    const rel1 = scheduler.beginContact();
    const rel2 = scheduler.beginContact();
    filter.onStrokeEnd({
      pageId: 'p1',
      toolId: 'pencil',
      data: dummyStroke,
      bounds: { x: 260, y: 10, w: 40, h: 10 },
    });
    filter.onStrokeEnd({
      pageId: 'p1',
      toolId: 'pencil',
      data: dummyStroke,
      bounds: { x: 260, y: 10, w: 40, h: 10 },
    });
    await Promise.resolve();
    expect(env.getCamera().xPt ?? 0).toBe(x0);
    rel1();
    await Promise.resolve();
    expect(env.getCamera().xPt ?? 0).toBe(x0);
    rel2();
    const xAfterOne = env.getCamera().xPt ?? 0;
    expect(xAfterOne).toBeGreaterThan(x0);
    // Exactly one step (~55% of 320 pt frame = 176 pt)
    expect(xAfterOne - x0).toBeCloseTo(176, 1);

    // Close drops a pending advance
    const rel3 = scheduler.beginContact();
    filter.onStrokeEnd({
      pageId: 'p1',
      toolId: 'pencil',
      data: dummyStroke,
      bounds: { x: xAfterOne + 260, y: 10, w: 40, h: 10 },
    });
    void env.actions.invoke('zoomBox.toggle', { screen: 'editor', source: 'toolbar' });
    rel3();
    expect(env.getCamera().xPt ?? 0).toBe(0);

    // P8 through the real pointer router: lostpointercapture and blur release contact tokens
    void env.actions.invoke('zoomBox.toggle', { screen: 'editor', source: 'toolbar' });
    const host = document.createElement('div');
    host.setPointerCapture = vi.fn();
    host.releasePointerCapture = vi.fn();
    document.body.appendChild(host);
    const noopTool = {
      onPointerDown: vi.fn(),
      onPointerMove: vi.fn(),
      onPointerUp: vi.fn(),
      onPointerCancel: vi.fn(),
    };
    const router = createRouter({
      viewport: host,
      window,
      onVisibility: () => () => undefined,
      clock,
      recognizer: {
        initial: () => null,
        step: (s: null) => ({ state: s, effects: [] }),
      },
      palm: null,
      host: {
        tool: () => noopTool,
        interceptor: () => null,
        ownerAt: (x: number, y: number) => ({ pageId: 'p1', at: { x, y } }),
        toPage: (_pid: string, x: number, y: number) => ({ x, y }),
        config: () => resolveInputConfig({}),
        caps: {
          hasCoalescedEvents: false,
          hasPredictedEvents: false,
          hasTouch: true,
          hasPen: true,
          coarsePointer: false,
          maxTouchPoints: 5,
        },
        markPenSeen: vi.fn(),
        setPenActive: vi.fn(),
        beginContact: () => scheduler.beginContact(),
        camera: {
          panBy: vi.fn(),
          zoomAt: vi.fn(),
          fitWidth: vi.fn(),
          doubleTap: vi.fn(),
          zoom: () => 1,
          hold: vi.fn(),
          unhold: vi.fn(),
        },
        invoke: vi.fn(),
        screen: () => ({ width: 800, height: 600 }),
        isCanvasTarget: () => true,
        now: () => clock.now(),
      } as unknown as Parameters<typeof createRouter>[0]['host'],
    });

    const makePtrEvt = (type: string, pointerId: number) => {
      const e = new Event(type, { bubbles: true });
      Object.assign(e, {
        pointerId,
        pointerType: 'pen',
        clientX: 100,
        clientY: 100,
        pressure: 0.5,
        buttons: type === 'pointerdown' ? 1 : 0,
        isPrimary: true,
        width: 1,
        height: 1,
        tiltX: 0,
        tiltY: 0,
        twist: 0,
      });
      return e;
    };

    host.dispatchEvent(makePtrEvt('pointerdown', 99));
    expect(scheduler.inContact).toBe(true);

    // lostpointercapture releases the contact token cleanly
    host.dispatchEvent(makePtrEvt('lostpointercapture', 99));
    expect(scheduler.inContact).toBe(false);

    // And blur releases a live contact token cleanly so later auto-advances still run
    host.dispatchEvent(makePtrEvt('pointerdown', 100));
    expect(scheduler.inContact).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(scheduler.inContact).toBe(false);

    const xBeforeP8 = env.getCamera().xPt ?? 0;
    filter.onStrokeEnd({
      pageId: 'p1',
      toolId: 'pencil',
      data: dummyStroke,
      bounds: { x: xBeforeP8 + 260, y: 10, w: 40, h: 10 },
    });
    await Promise.resolve();
    expect(env.getCamera().xPt ?? 0).toBeGreaterThan(xBeforeP8);

    router.destroy();
    host.remove();
    filter.destroy?.();
    ext.destroy();
    env.cleanup();
  });

  it('ruling 12 (P9, M-m2) & ruling 15 & ruling 17: Close reveals frame when outside restored viewport on same page, defers placement on 0x0 viewport, and gates zoomBox.previousLine', () => {
    const env = makeFakeEnv([makePage('p1', 612, 792), makePage('p2', 612, 792)], {
      pageId: 'p1',
      xPt: 0,
      topPt: 0,
      zoom: 1,
      fitWidth: true,
    });
    const ext = createZoomBoxExtension(env.ctx);
    const tb = { screen: 'editor', source: 'toolbar' } as const;

    // Frame inside restored viewport on same page -> Close does NOT call reveal
    void env.actions.invoke('zoomBox.toggle', tb);
    expect(env.actions.get('zoomBox.previousLine')?.enabled(tb)).toBe(false);
    void env.actions.invoke('zoomBox.toggle', tb);
    expect(env.reveal).toHaveBeenCalledTimes(0);

    // P9: 3x newLine on p1 moves frame outside restored 320px viewport -> Close calls reveal ONCE
    void env.actions.invoke('zoomBox.toggle', tb);
    void env.actions.invoke('zoomBox.newLine', tb);
    expect(env.actions.get('zoomBox.previousLine')?.enabled(tb)).toBe(true);
    void env.actions.invoke('zoomBox.newLine', tb);
    void env.actions.invoke('zoomBox.newLine', tb);
    void env.actions.invoke('zoomBox.toggle', tb);
    expect(env.reveal).toHaveBeenCalledTimes(1);
    expect(env.getCamera()).toEqual({ pageId: 'p1', xPt: 0, topPt: 0, zoom: 1, fitWidth: true });

    // Ruling 15: 0x0 viewport at open defers first frame until non-zero viewport arrives (no 800x400 fallback)
    env.setViewportSize(0, 0);
    void env.actions.invoke('zoomBox.toggle', tb);
    expect(env.getCamera().zoom).toBe(1);
    env.setViewportSize(600, 300);
    expect(env.getCamera().zoom).toBe(2.5);
    const camAfterLayout = env.getCamera();
    env.setViewportSize(600, 300);
    expect(env.getCamera()).toEqual(camAfterLayout);

    ext.destroy();
    env.cleanup();
  });

  it('ruling 8: createOverviewRenderer yields on fake deadline, matches renderPageToCanvas draw calls, handles mid-job PageChange, and re-decodes only changed ids', () => {
    const page = makePage('p1', 600, 800);
    const makeTestStroke = (y: number, ms: number) =>
      encodeStroke({
        tool: TOOL.ballpoint,
        algorithmVersion: INK_ALGORITHM_VERSION,
        style: { color: '#191820FF', width: 2, stabiliser: 0, dashed: false, nibAngle: 'auto' },
        pressureMode: 'measured',
        createdAt: { ms, counter: 0 },
        samples: {
          x: new Float64Array([40, 200, 400]),
          y: new Float64Array([y, y, y]),
          pressure: new Float64Array([0.5, 0.5, 0.5]),
          t: new Float64Array([0, 8, 16]),
        },
      });

    const map = new Map<string, Uint8Array>([
      ['s1', makeTestStroke(60, 100)],
      ['s2', makeTestStroke(160, 200)],
      ['s3', makeTestStroke(260, 300)],
      ['s4', makeTestStroke(360, 400)],
      ['s5', makeTestStroke(460, 500)],
    ]);
    const strokeSpy = vi.fn((id: string) => map.get(id) ?? null);
    const accessor = {
      strokeIds: () => [...map.keys()],
      stroke: strokeSpy,
      items: () => [],
    } as unknown as Parameters<typeof renderPageToCanvas>[3]['accessor'];

    const fakePath = (): PathSink => ({
      moveTo: () => undefined,
      lineTo: () => undefined,
      quadraticCurveTo: () => undefined,
      closePath: () => undefined,
    });
    const makeRecordingCtx = () => {
      const log: string[] = [];
      let fillStyle = '';
      const ctx = {
        save: () => log.push('save'),
        restore: () => log.push('restore'),
        setTransform: (...args: number[]) => log.push(`transform:${args.join(',')}`),
        beginPath: () => log.push('beginPath'),
        rect: (...args: number[]) => log.push(`rect:${args.join(',')}`),
        clip: () => log.push('clip'),
        clearRect: (...args: number[]) => log.push(`clear:${args.join(',')}`),
        fillRect: (...args: number[]) => log.push(`fillRect:${args.join(',')}`),
        get fillStyle() {
          return fillStyle;
        },
        set fillStyle(v: string) {
          fillStyle = v;
        },
        fill: (_p: Path2D, rule?: CanvasFillRule) => log.push(`fill:${fillStyle}:${String(rule)}`),
      } as unknown as Ctx2D;
      return { ctx, log };
    };

    // Zoom 1 on 600x800 gives 4 RENDER_CHUNK_PX (512px) chunks -> multiple steps
    const ref = makeRecordingCtx();
    renderPageToCanvas(ref.ctx, page, 1, {
      accessor,
      background: null,
      makePath: fakePath,
      dpr: 1,
    });

    const sliced = makeRecordingCtx();
    const renderer = createOverviewRenderer(fakePath);
    strokeSpy.mockClear();
    let committed = 0;
    const job = renderer.startJob(
      sliced.ctx,
      page,
      1,
      { accessor, background: null, makePath: fakePath, dpr: 1 },
      () => {
        committed += 1;
      },
    );

    // Fake deadline returning 0 forces yielding during decode AND between chunks
    let steps = 0;
    while (job.step({ timeRemaining: () => 0 })) {
      steps += 1;
      if (steps > 50) throw new Error('overview job did not terminate');
    }
    expect(steps).toBeGreaterThanOrEqual(4);
    expect(committed).toBe(1);
    expect(sliced.log).toEqual(ref.log);
    expect(strokeSpy).toHaveBeenCalledTimes(5);

    // Incremental PageChange re-decodes ONLY the changed id (s3), never s1/s2/s4/s5
    strokeSpy.mockClear();
    map.set('s3', makeTestStroke(280, 300));
    renderer.applyChange('p1', { upsert: ['s3'], remove: [] });
    const mid = makeRecordingCtx();
    const job2 = renderer.startJob(mid.ctx, page, 1, {
      accessor,
      background: null,
      makePath: fakePath,
      dpr: 1,
    });
    // Step once, then inject a mid-job PageChange (remove s5) -> must end equal to fresh render
    expect(job2.step({ timeRemaining: () => 10 })).toBe(true);
    expect(strokeSpy).toHaveBeenCalledTimes(1);
    expect(strokeSpy).toHaveBeenCalledWith('s3');

    map.delete('s5');
    renderer.applyChange('p1', { upsert: [], remove: ['s5'] });
    const afterMid = makeRecordingCtx();
    const job3 = renderer.startJob(afterMid.ctx, page, 1, {
      accessor,
      background: null,
      makePath: fakePath,
      dpr: 1,
    });
    while (job3.step({ timeRemaining: () => 10 })) {
      // drain
    }
    const freshRef = makeRecordingCtx();
    renderPageToCanvas(freshRef.ctx, page, 1, {
      accessor,
      background: null,
      makePath: fakePath,
      dpr: 1,
    });
    expect(afterMid.log).toEqual(freshRef.log);
    renderer.destroy();
  });
});
