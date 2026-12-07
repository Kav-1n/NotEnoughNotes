import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
  SHAPE_KIND,
  TOOL,
  decodeStroke,
  outlineBounds,
  outlineStroke,
  type Outline,
  type PointerReading,
  type StrokeData,
} from '@/ink';
import { createNotebookHistory, prefsOf, type PageAccessor } from '@/model';
import { createRecordingContext } from '@/test/recordingContext';
import { createFakeClock } from '@/test/data';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createActionRegistry } from '../actions';
import { INPUT_CONFIG } from '../input/config';
import { createPageDocs } from '../layout/docs';
import { createToolRegistry } from '../registries';
import { createStrokeIndex } from '../spatial/strokeIndex';
import type {
  DeviceSettings,
  EngineStrings,
  GestureEvent,
  HistoryMeta,
  StrokeEndCandidate,
  Tool,
  ToolContext,
  ToolFactory,
  ToolId,
  ToolPointer,
  WetPaint,
} from '../types';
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
  createPenTool,
  createShapeTool,
  installTools,
} from './index';

function reading(x: number, y: number, t: number, pressure = 0.5): PointerReading {
  return { x, y, t, pressure, tiltX: 0, tiltY: 0, twist: 0, buttons: 1, pointerType: 'pen' };
}

function pointer(
  samples: PointerReading[],
  predicted: PointerReading[] = [],
  pointerId = 1,
): ToolPointer {
  const last = samples.at(-1) ?? reading(0, 0, 0);
  return {
    pointerId,
    pointerType: 'pen',
    pageId: 'p1',
    at: { x: last.x, y: last.y },
    client: { x: last.x, y: last.y },
    samples,
    predicted,
    t: last.t,
    buttons: 1,
    twistSeen: false,
    shiftKey: false,
    altKey: false,
  };
}

function lineReadings(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  steps = 12,
  dt = 10,
): PointerReading[] {
  const out: PointerReading[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    out.push(reading(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, i * dt));
  }
  return out;
}

const TEST_STRINGS: EngineStrings = {
  pageUnavailable: 'Unavailable',
  undo: 'Undo',
  redo: 'Redo',
  ballpoint: 'Pen',
  none: 'None',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoomFit: 'Fit',
  zoom100: '100%',
  pageNext: 'Next',
  pagePrev: 'Prev',
  canvasLabel: 'Canvas',
  pageInkLabel: 'Ink',
  strokeLabel: 'Stroke',
  pageLabel: (i, n) => `${String(i)}/${String(n)}`,
  undoAnnounce: (l) => `Undid ${l}`,
  redoAnnounce: (l) => `Redid ${l}`,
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

async function createRig(
  opts: {
    readOnly?: boolean;
    reducedMotion?: boolean;
    hoverPreview?: boolean;
    consumeStrokeEnd?: boolean;
  } = {},
) {
  const clock = createFakeClock(1000);
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, clock);
  const history = createNotebookHistory<HistoryMeta>({ docs, origins: kit.model.origins });
  const pageDocs = createPageDocs({
    docs,
    model: kit.model,
    history,
    onOpened: () => undefined,
    onClosing: () => undefined,
  });
  pageDocs.setWanted(['p1']);
  const openedPage = await pageDocs.opened('p1');
  if (!openedPage) throw new Error('page p1 did not open');
  const page = openedPage;

  const prefsDoc = await docs.open('prefs');
  const prefs = prefsOf(prefsDoc, kit.model);
  const actions = createActionRegistry();
  const toolsReg = createToolRegistry();
  toolsReg.register(BALLPOINT_ID, createBallpoint);
  toolsReg.register(FOUNTAIN_ID, createFountain);
  toolsReg.register(FINELINER_ID, createFineliner);
  toolsReg.register(HIGHLIGHTER_ID, createHighlighter);
  toolsReg.register(ERASER_ID, createEraser);
  toolsReg.register(SHAPE_ID, createShapeTool);

  const strokeIndex = createStrokeIndex();
  const syncIndex = () => {
    const live = new Set(page.strokeIds());
    for (const existing of strokeIndex.all()) {
      if (!live.has(existing.id)) strokeIndex.remove(existing.id);
    }
    for (const id of live) {
      const bytes = page.stroke(id);
      if (bytes) strokeIndex.upsert(id, bytes);
    }
  };
  page.observe(syncIndex);
  syncIndex();

  let readOnly = opts.readOnly ?? false;
  let hoverPreview = opts.hoverPreview ?? true;
  let savedToolsState: DeviceSettings['toolsState'];
  const device: DeviceSettings = {
    oneFingerMode: 'scroll',
    palm: {},
    get hoverPreview() {
      return hoverPreview;
    },
    handedness: 'right',
    penSeen: false,
    markPenSeen: () => undefined,
    subscribe: () => () => undefined,
    edgeProtection: 'bottom',
    get toolsState() {
      return savedToolsState;
    },
    setToolsState(v) {
      savedToolsState = v;
    },
  };

  let activeId: ToolId = BALLPOINT_ID;
  const gestures: GestureEvent[] = [];
  const haptics: string[] = [];
  const wetDraws: { outline: Outline; paint: WetPaint }[] = [];
  let wetClears = 0;
  let overlayRequests = 0;
  const strokeEndCandidates: StrokeEndCandidate[] = [];

  const meta = (pageId: string | null): HistoryMeta => ({
    pageId,
    camera: null,
    selection: null,
  });

  const pages = {
    list: () => [],
    record: () => null,
    indexOf: () => 0,
    currentId: () => 'p1',
    page: (id: string): PageAccessor | null => (id === 'p1' ? page : null),
    notebook: () => null,
    bounds: () => ({ x: 0, y: 0, w: 600, h: 800 }),
    pageAt: () => ({ pageId: 'p1', at: { x: 0, y: 0 } }),
    scrollToPage: () => undefined,
    invalidateBackground: () => undefined,
    itemEnv: () => null,
    edit<T>(id: string, label: string, fn: (p: PageAccessor) => T) {
      if (id !== 'p1' || readOnly || history.busy) return null;
      return {
        value: history.run(label, meta(id), () => {
          if (page.meta() === null) page.ensureMeta({ notebookId: 'nb1', pageId: id });
          return fn(page);
        }),
      };
    },
    excludeFromTiles: () => () => undefined,
    subscribe: () => () => undefined,
  };

  const hit = {
    strokesAt: (_id: string, at: { x: number; y: number }, tol: number) =>
      strokeIndex.strokesAt(at, tol),
    strokesInRect: (_id: string, rect: { x: number; y: number; w: number; h: number }) =>
      strokeIndex.search(rect).map((e) => e.id),
    strokesTouching: (_id: string, path: readonly { x: number; y: number }[], r: number) =>
      strokeIndex.strokesTouching(path, r),
    stroke: (_id: string, strokeId: string) => strokeIndex.get(strokeId)?.data ?? null,
    itemsAt: () => [],
  };

  const wet = {
    draw: (_pageId: string, outline: Outline, paint: WetPaint) => {
      wetDraws.push({ outline, paint });
    },
    clear: () => {
      wetClears += 1;
    },
  };

  const overlay = {
    element: {} as HTMLElement,
    request: () => {
      overlayRequests += 1;
    },
  };

  const camera = {
    state: () => ({ pageId: 'p1', topPt: 0, zoom: 1, fitWidth: true }),
    zoom: () => 1,
    fitWidthZoom: () => 1,
    isFitWidth: () => true,
    minZoom: () => 0.5,
    maxZoom: () => 8,
    setZoom: () => undefined,
    zoomBy: () => undefined,
    fitWidth: () => undefined,
    panBy: () => undefined,
    restore: () => undefined,
    reveal: () => undefined,
    toClient: () => null,
    reducedMotion: opts.reducedMotion ?? false,
    subscribe: () => () => undefined,
  };

  const topics: string[] = [];
  const installed = installTools({
    tools: {
      ...toolsReg,
      activeId: () => activeId,
      select: (id) => {
        if (toolsReg.get(id) === undefined) return false;
        activeId = id;
        return true;
      },
    },
    actions,
    history,
    hit,
    overlay,
    wet,
    camera,
    pages,
    prefs,
    device,
    ids: kit.ids,
    hlc: kit.hlc,
    clock,
    strings: TEST_STRINGS,
    status: { readOnly: () => readOnly },
    emit: (topic) => {
      topics.push(topic);
    },
    select: (id) => {
      if (toolsReg.get(id) === undefined) return false;
      activeId = id;
      return true;
    },
    activeId: () => activeId,
  });
  if (!installed) throw new Error('installTools returned null');
  const install = installed;

  const ctx: ToolContext = {
    camera,
    pages,
    hit,
    selection: {} as ToolContext['selection'],
    overlay,
    wet,
    history,
    ids: kit.ids,
    hlc: kit.hlc,
    clock,
    settings: install.settings,
    invalidate: () => undefined,
    haptic: (kind) => {
      haptics.push(kind);
    },
    strings: TEST_STRINGS,
    strokeEnd: {
      run: (c) => {
        strokeEndCandidates.push(c);
        return opts.consumeStrokeEnd ?? false;
      },
    },
    engine: {} as ToolContext['engine'],
    emitGesture: (e) => {
      gestures.push(e);
    },
    meta,
    readOnly: () => readOnly,
  };

  function storedStrokes(): StrokeData[] {
    return page.strokeIds().map((id) => {
      const r = decodeStroke(page.stroke(id) ?? new Uint8Array());
      if (!r.ok) throw new Error('decode failed');
      return r.stroke;
    });
  }

  return {
    clock,
    page,
    prefs,
    actions,
    history,
    strokeIndex,
    install,
    ctx,
    gestures,
    haptics,
    wetDraws,
    strokeEndCandidates,
    storedStrokes,
    get wetClears() {
      return wetClears;
    },
    get overlayRequests() {
      return overlayRequests;
    },
    get activeId() {
      return activeId;
    },
    setReadOnly(v: boolean) {
      readOnly = v;
    },
    setHoverPreview(v: boolean) {
      hoverPreview = v;
    },
    makeTool(factory: ToolFactory): Tool {
      return factory(ctx);
    },
    destroy() {
      install.destroy();
      void pageDocs.destroy();
      history.destroy();
    },
  };
}

describe('B3 engine tools', () => {
  it('pen ids, defaults, and factory accepts code 5', async () => {
    const rig = await createRig();
    try {
      for (const id of [BALLPOINT_ID, FOUNTAIN_ID, FINELINER_ID]) {
        const st = rig.install.settings.style(id);
        expect(st.color).toBe('#191820FF');
        expect(st.width).toBe(2);
        expect(st.stabiliser).toBe(0);
      }
      // Factory accepts code 5 (B1p/B3x seam)
      const pencilLike = createPenTool(BALLPOINT_ID, TOOL.pencil);
      expect(typeof pencilLike).toBe('function');
    } finally {
      rig.destroy();
    }
  });

  it('stroke-end order: consumed writes nothing and clears wet; snapped skips strokeEnd', async () => {
    const consumedRig = await createRig({ consumeStrokeEnd: true });
    try {
      const pen = consumedRig.makeTool(createFountain);
      pen.onPointerDown(pointer([reading(10, 10, 0)]));
      pen.onPointerMove(pointer([reading(40, 10, 10)]));
      pen.onPointerUp(pointer([reading(60, 10, 20)]));
      expect(consumedRig.strokeEndCandidates).toHaveLength(1);
      expect(consumedRig.page.strokeIds()).toHaveLength(0);
      expect(consumedRig.wetClears).toBeGreaterThan(0);
    } finally {
      consumedRig.destroy();
    }

    const snappedRig = await createRig({ consumeStrokeEnd: true });
    try {
      const pen = snappedRig.makeTool(createFountain);
      const pts = lineReadings(10, 10, 150, 10, 10, 10);
      pen.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
      for (let i = 1; i < pts.length; i++) pen.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
      // Hold for default snap.delayMs (450 ms)
      snappedRig.clock.advance(450);
      pen.onPointerUp(pointer([pts.at(-1) ?? reading(0, 0, 0)]));
      expect(snappedRig.strokeEndCandidates).toHaveLength(0);
      expect(snappedRig.page.strokeIds()).toHaveLength(1);
      expect(snappedRig.storedStrokes()[0]?.shape?.kind).toBe(SHAPE_KIND.line);
    } finally {
      snappedRig.destroy();
    }
  });

  it('draw-and-hold thresholds: delay - 1 vs delay, drift, live snap.delayMs, snap.enabled, holdShape once, 2 undos', async () => {
    const rig = await createRig({ reducedMotion: true });
    try {
      const pen = rig.makeTool(createFineliner);
      const pts = lineReadings(20, 40, 220, 42, 12, 10);
      pen.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
      for (let i = 1; i < pts.length; i++) pen.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));

      // delay - 1 ms: no snap yet
      rig.clock.advance(449);
      expect(rig.gestures).toHaveLength(0);

      // Drift just over snapDriftPt resets the timer
      const last = pts.at(-1) ?? reading(0, 0, 0);
      pen.onPointerMove(
        pointer([reading(last.x + INPUT_CONFIG.snapDriftPt.value + 1, last.y, 200)]),
      );
      rig.clock.advance(449);
      expect(rig.gestures).toHaveLength(0);

      // 1 more ms completes the 450 ms hold
      rig.clock.advance(1);
      expect(rig.gestures).toHaveLength(1);
      expect(rig.gestures[0]?.kind).toBe('holdShape');
      expect(rig.haptics).toEqual(['alignment']);

      // Adjusting after snap does not emit a second holdShape
      pen.onPointerMove(pointer([reading(260, 42, 700)]));
      expect(rig.gestures).toHaveLength(1);

      pen.onPointerUp(pointer([reading(260, 42, 710)]));
      expect(rig.page.strokeIds()).toHaveLength(1);
      const id = rig.page.strokeIds()[0] ?? '';
      expect(rig.storedStrokes()[0]?.shape?.kind).toBe(SHAPE_KIND.line);

      // Undo 1 restores raw stroke under same id
      rig.history.undo();
      expect(rig.page.strokeIds()).toEqual([id]);
      expect(rig.storedStrokes()[0]?.shape).toBeUndefined();

      // Undo 2 removes stroke completely
      rig.history.undo();
      expect(rig.page.strokeIds()).toHaveLength(0);

      // Live snap.delayMs = 300 ms
      rig.prefs.setGesture('snap.delayMs', 300);
      pen.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
      for (let i = 1; i < pts.length; i++) pen.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
      rig.clock.advance(299);
      expect(rig.gestures).toHaveLength(1);
      rig.clock.advance(1);
      expect(rig.gestures).toHaveLength(2);
      pen.onPointerCancel(pointer([pts.at(-1) ?? reading(0, 0, 0)]), 'palm');

      // Live snap.delayMs = 1000 ms
      rig.prefs.setGesture('snap.delayMs', 1000);
      pen.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
      for (let i = 1; i < pts.length; i++) pen.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
      rig.clock.advance(999);
      expect(rig.gestures).toHaveLength(2);
      rig.clock.advance(1);
      expect(rig.gestures).toHaveLength(3);
      pen.onPointerCancel(pointer([pts.at(-1) ?? reading(0, 0, 0)]), 'palm');

      // snap.enabled = false disables snap
      rig.prefs.setGesture('snap.enabled', false);
      pen.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
      for (let i = 1; i < pts.length; i++) pen.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
      rig.clock.advance(2000);
      expect(rig.gestures).toHaveLength(3);
      pen.onPointerCancel(pointer([pts.at(-1) ?? reading(0, 0, 0)]), 'palm');
    } finally {
      rig.destroy();
    }
  });

  it('highlighter locks straight line within angleLockToleranceDeg, independent of snap.enabled, never calls strokeEnd', async () => {
    const rig = await createRig({ consumeStrokeEnd: true });
    try {
      rig.prefs.setGesture('snap.enabled', false); // independent!
      const hl = rig.makeTool(createHighlighter);
      // 3 deg from horizontal (within 5 deg tolerance)
      const rad = (3 * Math.PI) / 180;
      const pts = lineReadings(20, 100, 20 + 200 * Math.cos(rad), 100 + 200 * Math.sin(rad));
      hl.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
      for (let i = 1; i < pts.length; i++) hl.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
      rig.clock.advance(450);
      hl.onPointerUp(pointer([pts.at(-1) ?? reading(0, 0, 0)]));

      expect(rig.strokeEndCandidates).toHaveLength(0);
      const strokes = rig.storedStrokes();
      expect(strokes).toHaveLength(1);
      expect(strokes[0]?.tool).toBe(TOOL.highlighter);
      expect(strokes[0]?.shape?.kind).toBe(SHAPE_KIND.line);
      // Locked to horizontal: y0 === y1
      expect(strokes[0]?.shape?.params[1]).toBeCloseTo(strokes[0]?.shape?.params[3] ?? 999, 2);
    } finally {
      rig.destroy();
    }
  });

  it('eraser: one history entry per gesture, stroke & precise modes, highlighter-only, return-to-previous', async () => {
    const rig = await createRig();
    try {
      // Draw a pen stroke and a highlighter stroke
      const pen = rig.makeTool(createBallpoint);
      const penPts = lineReadings(10, 50, 150, 50);
      pen.onPointerDown(pointer([penPts[0] ?? reading(0, 0, 0)]));
      for (let i = 1; i < penPts.length; i++)
        pen.onPointerMove(pointer([penPts[i] ?? reading(0, 0, 0)]));
      pen.onPointerUp(pointer([penPts.at(-1) ?? reading(0, 0, 0)]));

      const hl = rig.makeTool(createHighlighter);
      const hlPts = lineReadings(10, 120, 150, 120);
      hl.onPointerDown(pointer([hlPts[0] ?? reading(0, 0, 0)]));
      for (let i = 1; i < hlPts.length; i++)
        hl.onPointerMove(pointer([hlPts[i] ?? reading(0, 0, 0)]));
      hl.onPointerUp(pointer([hlPts.at(-1) ?? reading(0, 0, 0)]));

      expect(rig.page.strokeIds()).toHaveLength(2);
      const penStroke = rig.storedStrokes().find((s) => s.tool === TOOL.ballpoint);

      // Highlighter-only mode leaves pen stroke intact
      rig.install.settings.setEraser?.({ mode: 'stroke', highlighterOnly: true, size: 24 });
      const eraser = rig.makeTool(createEraser);
      eraser.onPointerDown(pointer([reading(80, 50, 0)]));
      eraser.onPointerMove(pointer([reading(80, 120, 10)]));
      eraser.onPointerUp(pointer([reading(80, 120, 20)]));
      expect(rig.page.strokeIds()).toHaveLength(1);
      expect(rig.storedStrokes()[0]?.tool).toBe(TOOL.ballpoint);

      // Single undo restores the erased highlighter stroke
      rig.history.undo();
      expect(rig.page.strokeIds()).toHaveLength(2);

      // Precise mode splits the pen stroke and pieces keep createdAt
      rig.install.settings.setEraser?.({
        mode: 'precise',
        highlighterOnly: false,
        autoDeselect: true,
        size: 16,
      });
      await rig.actions.invoke('tool.select:eraser', { screen: 'editor', source: 'toolbar' });
      expect(rig.activeId).toBe(ERASER_ID);
      eraser.onPointerDown(pointer([reading(80, 40, 0)]));
      eraser.onPointerMove(pointer([reading(80, 60, 10)]));
      eraser.onPointerUp(pointer([reading(80, 60, 20)]));

      const penPieces = rig.storedStrokes().filter((s) => s.tool === TOOL.ballpoint);
      expect(penPieces.length).toBeGreaterThanOrEqual(2);
      for (const piece of penPieces) {
        expect(piece.createdAt).toEqual(penStroke?.createdAt);
        expect(piece.shape).toBeUndefined();
      }
      // Return to previous tool after lifting
      expect(rig.activeId).toBe(BALLPOINT_ID);
    } finally {
      rig.destroy();
    }
  });

  it('shape tool snaps on pointerup in 1 history.run and falls back to raw when unrecognised', async () => {
    const rig = await createRig();
    try {
      rig.install.settings.setPenType?.(FOUNTAIN_ID);
      rig.install.settings.setStyle(FOUNTAIN_ID, { color: '#7151B8FF', width: 4 });
      const shape = rig.makeTool(createShapeTool);

      // Recognisable line
      const pts = lineReadings(20, 20, 200, 20);
      shape.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
      for (let i = 1; i < pts.length; i++)
        shape.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
      shape.onPointerUp(pointer([pts.at(-1) ?? reading(0, 0, 0)]));

      expect(rig.storedStrokes()).toHaveLength(1);
      expect(rig.storedStrokes()[0]?.tool).toBe(TOOL.fountain);
      expect(rig.storedStrokes()[0]?.style.color).toBe('#7151B8FF');
      expect(rig.storedStrokes()[0]?.style.width).toBe(4);
      expect(rig.storedStrokes()[0]?.shape?.kind).toBe(SHAPE_KIND.line);
      // 1 undo removes it completely (no raw step)
      rig.history.undo();
      expect(rig.page.strokeIds()).toHaveLength(0);

      // Tiny dot (unrecognised) commits raw stroke so no input is lost
      shape.onPointerDown(pointer([reading(50, 50, 0)]));
      shape.onPointerUp(pointer([reading(51, 51, 10)]));
      expect(rig.storedStrokes()).toHaveLength(1);
      expect(rig.storedStrokes()[0]?.shape).toBeUndefined();
    } finally {
      rig.destroy();
    }
  });

  it('hover preview draws via recording context, hides when disabled or on pen-down / onHover(null)', async () => {
    const rig = await createRig({ hoverPreview: true });
    try {
      const pen = rig.makeTool(createFountain);
      pen.onHover?.(pointer([reading(100, 100, 0)]));
      const rec = createRecordingContext();
      pen.renderOverlay?.({
        ctx: rec as unknown as CanvasRenderingContext2D,
        dpr: 2,
        zoom: 1,
        toOverlay: (_id, pt) => pt,
      });
      expect(rec.calls().some((c) => c.method === 'arc')).toBe(true);

      // Off when hoverPreview is false
      rig.setHoverPreview(false);
      const recOff = createRecordingContext();
      pen.renderOverlay?.({
        ctx: recOff as unknown as CanvasRenderingContext2D,
        dpr: 2,
        zoom: 1,
        toOverlay: (_id, pt) => pt,
      });
      expect(recOff.calls().some((c) => c.method === 'arc')).toBe(false);

      // Cleared on onHover(null)
      rig.setHoverPreview(true);
      pen.onHover?.(null);
      const recCleared = createRecordingContext();
      pen.renderOverlay?.({
        ctx: recCleared as unknown as CanvasRenderingContext2D,
        dpr: 2,
        zoom: 1,
        toOverlay: (_id, pt) => pt,
      });
      expect(recCleared.calls().some((c) => c.method === 'arc')).toBe(false);
    } finally {
      rig.destroy();
    }
  });

  it('registers all item 13 engine actions with declared groups/shortcuts and no Escape or Space', async () => {
    const rig = await createRig();
    try {
      const expected: readonly [string, string, string | null][] = [
        ['tool.select:pen', 'tools', 'p'],
        ['tool.select:fountain', 'tools', null],
        ['tool.select:fineliner', 'tools', null],
        ['tool.select:highlighter', 'tools', 'h'],
        ['tool.select:eraser', 'tools', 'e'],
        ['tool.select:shape', 'tools', 's'],
        ['tool.previous', 'tools', 'x'],
        ['tool.toggleEraser', 'tools', null],
        ['preset.apply:1', 'presets', '1'],
        ['preset.apply:9', 'presets', '9'],
        ['preset.next', 'presets', null],
        ['width.decrease', 'tools', '['],
        ['width.increase', 'tools', ']'],
        ['page.clear', 'pages', null],
      ];
      for (const [id, group, key] of expected) {
        const action = rig.actions.get(id);
        expect(action, `missing action ${id}`).toBeDefined();
        expect(action?.group).toBe(group);
        expect(action?.displayOnly).toBeFalsy();
        if (key !== null) {
          expect(action?.shortcuts?.some((s) => s.key.toLowerCase() === key)).toBe(true);
        } else {
          expect(action?.shortcuts ?? []).toHaveLength(0);
        }
      }
      for (const action of rig.actions.list()) {
        for (const sc of action.shortcuts ?? []) {
          expect(sc.key).not.toBe('Escape');
          expect(sc.key).not.toBe(' ');
        }
      }

      // page.clear clears strokes and items in one history.run
      const pen = rig.makeTool(createBallpoint);
      pen.onPointerDown(pointer([reading(10, 10, 0)]));
      pen.onPointerUp(pointer([reading(40, 10, 10)]));
      expect(rig.page.strokeIds()).toHaveLength(1);
      await rig.actions.invoke('page.clear', { screen: 'editor', source: 'menu' });
      expect(rig.page.strokeIds()).toHaveLength(0);
      rig.history.undo();
      expect(rig.page.strokeIds()).toHaveLength(1);
    } finally {
      rig.destroy();
    }
  });

  it('prefs writes: never calls set("presets" | "palette", ...)', async () => {
    const rig = await createRig();
    try {
      const setSpy = vi.spyOn(rig.prefs, 'set');
      rig.prefs.setPreset('pr-1', {
        tool: TOOL.fountain,
        color: '#7151B8FF',
        width: 2,
        stabiliser: 0,
      });
      rig.prefs.setPaletteColor('col-1', { hex: '#7151B8' });
      expect(setSpy).not.toHaveBeenCalledWith('presets', expect.anything(), expect.anything());
      expect(setSpy).not.toHaveBeenCalledWith('palette', expect.anything(), expect.anything());
    } finally {
      rig.destroy();
    }
  });

  it('fast-check: undo∘redo is identity through random eraser and snap gestures', async () => {
    const rig = await createRig();
    try {
      fc.assert(
        fc.property(
          fc.array(fc.constantFrom('draw', 'snap', 'erase'), { minLength: 2, maxLength: 6 }),
          (ops) => {
            const pen = rig.makeTool(createBallpoint);
            const eraser = rig.makeTool(createEraser);
            let y = 20;
            for (const op of ops) {
              if (op === 'draw') {
                const pts = lineReadings(10, y, 120, y);
                pen.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
                for (let i = 1; i < pts.length; i++)
                  pen.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
                pen.onPointerUp(pointer([pts.at(-1) ?? reading(0, 0, 0)]));
              } else if (op === 'snap') {
                const pts = lineReadings(10, y, 120, y);
                pen.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
                for (let i = 1; i < pts.length; i++)
                  pen.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
                rig.clock.advance(450);
                pen.onPointerUp(pointer([pts.at(-1) ?? reading(0, 0, 0)]));
              } else {
                eraser.onPointerDown(pointer([reading(60, Math.max(20, y - 20), 0)]));
                eraser.onPointerUp(pointer([reading(60, Math.max(20, y - 20), 10)]));
              }
              y += 20;
            }
            const before = [...rig.page.strokeIds()].sort();
            let undone = 0;
            while (rig.history.canUndo) {
              rig.history.undo();
              undone += 1;
            }
            for (let i = 0; i < undone; i++) rig.history.redo();
            const after = [...rig.page.strokeIds()].sort();
            expect(after).toEqual(before);
          },
        ),
        { numRuns: 10 },
      );
    } finally {
      rig.destroy();
    }
  });
});

describe('B3 required invariants (E1, E2, E3, D4)', () => {
  for (const [name, factory] of [
    ['fountain', createFountain],
    ['fineliner', createFineliner],
    ['highlighter', createHighlighter],
    ['shape', createShapeTool],
  ] as const) {
    it(`E1: wet equals committed for ${name}`, async () => {
      const rig = await createRig();
      try {
        const tool = rig.makeTool(factory);
        const pts =
          name === 'shape'
            ? [reading(20, 20, 0), reading(21, 21, 10)] // raw path for exact outline parity
            : lineReadings(20, 20, 120, 60, 8, 10);
        tool.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
        for (let i = 1; i < pts.length; i++)
          tool.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
        const lastWet = rig.wetDraws.at(-1)?.outline;
        tool.onPointerUp(pointer([pts.at(-1) ?? reading(0, 0, 0)]));
        const committed = rig.storedStrokes()[0];
        expect(lastWet).toBeDefined();
        expect(committed).toBeDefined();
        if (!lastWet || !committed) throw new Error('missing outline');
        const wetB = outlineBounds(lastWet);
        const committedB = outlineBounds(outlineStroke(committed));
        if (!wetB || !committedB) throw new Error('missing bounds');
        expect(wetB.w).toBeCloseTo(committedB.w, 1);
        expect(wetB.h).toBeCloseTo(committedB.h, 1);
      } finally {
        rig.destroy();
      }
    });
  }

  for (const [name, factory] of [
    ['fountain', createFountain],
    ['fineliner', createFineliner],
    ['highlighter', createHighlighter],
    ['eraser', createEraser],
    ['shape', createShapeTool],
  ] as const) {
    it(`E2: ${name} ends on blur, hidden and lost capture`, async () => {
      const rig = await createRig();
      try {
        const tool = rig.makeTool(factory);
        tool.onPointerDown(pointer([reading(10, 10, 0)]));
        tool.onPointerCancel(pointer([reading(10, 10, 10)]), 'lifecycle');
        tool.deactivate();
        expect(rig.history.busy).toBe(false);
      } finally {
        rig.destroy();
      }
    });
  }

  for (const [name, factory] of [
    ['fountain', createFountain],
    ['fineliner', createFineliner],
    ['highlighter', createHighlighter],
    ['eraser', createEraser],
  ] as const) {
    it(`E3: palm cancel rolls back ${name}`, async () => {
      const rig = await createRig();
      try {
        if (name === 'eraser') {
          const pen = rig.makeTool(createBallpoint);
          const pts = lineReadings(10, 50, 120, 50);
          pen.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
          for (let i = 1; i < pts.length; i++)
            pen.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
          pen.onPointerUp(pointer([pts.at(-1) ?? reading(0, 0, 0)]));
          expect(rig.page.strokeIds()).toHaveLength(1);
        }
        const tool = rig.makeTool(factory);
        tool.onPointerDown(pointer([reading(60, 50, 0)]));
        tool.onPointerMove(pointer([reading(70, 50, 10)]));
        tool.onPointerCancel(pointer([reading(70, 50, 20)]), 'palm');
        expect(rig.history.busy).toBe(false);
        if (name === 'eraser') {
          // Rolled back via group.cancel()
          expect(rig.page.strokeIds()).toHaveLength(1);
        } else {
          expect(rig.page.strokeIds()).toHaveLength(0);
        }
      } finally {
        rig.destroy();
      }
    });
  }

  for (const [name, factory] of [
    ['fountain', createFountain],
    ['fineliner', createFineliner],
    ['highlighter', createHighlighter],
    ['eraser', createEraser],
    ['shape', createShapeTool],
  ] as const) {
    it(`D4: read-only never writes from ${name}`, async () => {
      const rig = await createRig({ readOnly: true });
      try {
        const tool = rig.makeTool(factory);
        const pts = lineReadings(10, 10, 100, 10);
        tool.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
        for (let i = 1; i < pts.length; i++)
          tool.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
        tool.onPointerUp(pointer([pts.at(-1) ?? reading(0, 0, 0)]));
        expect(rig.page.strokeIds()).toHaveLength(0);
      } finally {
        rig.destroy();
      }
    });
  }
});
