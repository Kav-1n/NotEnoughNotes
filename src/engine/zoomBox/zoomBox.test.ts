// @vitest-environment jsdom
/**
 * Unit & property tests for Zoom Box frame maths, controller, stroke-end filter, and extension
 * (INK-8; B3x items 10–15).
 */
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { INK_ALGORITHM_VERSION, TOOL, type StrokeData } from '@/ink';
import { createActionRegistry } from '@/engine/actions';
import type { CameraState, Engine, EngineExtensionContext, PageRecord } from '@/engine/types';
import {
  ZOOM_BOX_ADVANCE_STEP_FRACTION,
  ZOOM_BOX_ADVANCE_ZONE_FRACTION,
  ZOOM_BOX_MAX_MAG,
  ZOOM_BOX_MIN_MAG,
  cameraForFrame,
  clampMagnification,
  createZoomBoxAdvanceFilter,
  createZoomBoxController,
  createZoomBoxExtension,
  frameFromCamera,
  frameOriginForOverviewTap,
  shouldAutoAdvance,
  stepFrameHorizontal,
  stepFrameNewLine,
} from './index';

function makeFakeEnv(pages: PageRecord[], initialCamera: CameraState) {
  let cam = { ...initialCamera };
  let readOnly = false;
  const listeners = new Set<() => void>();
  const statusListeners = new Set<() => void>();
  const overlayEl = document.createElement('div');
  Object.defineProperty(overlayEl, 'getBoundingClientRect', {
    value: () => ({ left: 0, top: 0, width: 800, height: 320, right: 800, bottom: 320 }),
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
  });

  it('detects right auto-advance zone and clamps overview taps', () => {
    const frame = { x: 100, y: 50, w: 200, h: 100 };
    const zoneStart = 100 + 200 * ZOOM_BOX_ADVANCE_ZONE_FRACTION;
    expect(shouldAutoAdvance({ x: 110, y: 60, w: 40, h: 10 }, frame)).toBe(false);
    expect(shouldAutoAdvance({ x: zoneStart - 10, y: 60, w: 12, h: 10 }, frame)).toBe(true);

    const origin = frameOriginForOverviewTap({ x: 0, y: 0 }, frame, { w: 612, h: 792 });
    expect(origin).toEqual({ x: 0, y: 0 });
  });

  it('[fast-check] open then close restores the saved camera exactly', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 300, noNaN: true }),
        fc.double({ min: 0, max: 400, noNaN: true }),
        fc.double({ min: 0.5, max: 3.0, noNaN: true }),
        fc.boolean(),
        (xPt, topPt, zoom, fitWidth) => {
          const saved: CameraState = { pageId: 'p1', xPt, topPt, zoom, fitWidth };
          const env = makeFakeEnv([makePage('p1'), makePage('p2')], saved);
          const ctrl = createZoomBoxController(env.ctx);
          ctrl.open();
          expect(ctrl.snapshot().open).toBe(true);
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

  it('[fast-check] any sequence of Advance / Back / New line keeps the frame on a page and inside the zoom clamp', () => {
    const opArb = fc.constantFrom<'advance' | 'back' | 'newLine'>('advance', 'back', 'newLine');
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
          else ctrl.newLine();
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
});
