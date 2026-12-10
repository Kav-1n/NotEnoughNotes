import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import toolsStateSource from './toolsState.ts?raw';
import {
  MAX_SAMPLES,
  SHAPE_KIND,
  TOOL,
  createOutlineBuilder,
  decodeStroke,
  outlineStroke,
  recognizeShape,
  shapeSamples,
  type Outline,
  type PointerReading,
  type StrokeData,
} from '@/ink';
import { DEFAULT_GESTURES, createNotebookHistory, prefsOf, type PageAccessor } from '@/model';
import { createRecordingContext } from '@/test/recordingContext';
import { createFakeClock } from '@/test/data';
import { shapeCorpus } from '@/test/ink/shapeCorpus';
import {
  CAPITALS_AND_DIGITS,
  DELIBERATE_SHAPES,
  HIGHLIGHTER_NEVER,
  HIGHLIGHTER_STRAIGHT,
  TABLE_C_STROKES,
  UNITS_PER_X_HEIGHT,
  trace,
  type CorpusStroke,
  type Trace,
} from '@/test/ink/handwritingCorpus';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createActionRegistry } from '../actions';
import { createDefaultToolSettings } from '../core/defaults';
import { INPUT_CONFIG } from '../input/config';
import { createPageDocs } from '../layout/docs';
import { OVERLAY_RELEASE_IDLE_MS, createOverlay } from '../overlay/overlay';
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
import { createDrawHold, morphStroke } from './drawHold';
import { readGesturePrefs } from './gesturePrefs';
import {
  BALLPOINT_ID,
  CLEAR_PAGE_CONFIRM_THRESHOLD,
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
  getToolsRuntime,
  installTools,
} from './index';
import { steadyLiftReadings } from './pen';
import { DEFAULT_ERASER_OPTIONS } from './toolsState';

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

async function createRig(
  opts: {
    readOnly?: boolean;
    reducedMotion?: boolean;
    hoverPreview?: boolean;
    consumeStrokeEnd?: boolean;
    /** Camera zoom (CSS px per page pt), read by the HF3 hold snap size gate; default 1. */
    zoom?: number;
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
  const hapticCalls: { kind: string; at: { x: number; y: number }; pageId?: string }[] = [];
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
    hold: (id: string) => ({
      ready: Promise.resolve(id === 'p1' ? page : null),
      release: () => undefined,
    }),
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
    state: () => ({ pageId: 'p1', topPt: 0, zoom: opts.zoom ?? 1, fitWidth: true }),
    zoom: () => opts.zoom ?? 1,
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
    haptic: (kind, at, pageId) => {
      haptics.push(kind);
      hapticCalls.push(pageId === undefined ? { kind, at } : { kind, at, pageId });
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
    hit,
    install,
    ctx,
    gestures,
    haptics,
    hapticCalls,
    wetDraws,
    strokeEndCandidates,
    storedStrokes,
    get savedToolsState() {
      return savedToolsState;
    },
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

  it('preset.apply:N shows the stored preset tool icon, pencil-line for Pencil and pen-tool for Fineliner (G1 nit 7, V1 issue 6)', async () => {
    const rig = await createRig();
    try {
      expect(rig.actions.get('tool.select:fineliner')?.icon).toBe('pen-tool');
      expect(rig.actions.get('preset.apply:1')?.icon).toBe('pen');
      rig.prefs.setPreset('preset-a', {
        tool: TOOL.pencil,
        color: '#2D2A3AFF',
        width: 2,
        stabiliser: 0,
      });
      rig.prefs.setPreset('preset-b', {
        tool: TOOL.fountain,
        color: '#7151B8FF',
        width: 3,
        stabiliser: 0,
      });
      rig.prefs.setPreset('preset-c', {
        tool: TOOL.fineliner,
        color: '#191820FF',
        width: 1.5,
        stabiliser: 0,
      });
      const icons = [1, 2, 3].map((n) => rig.actions.get(`preset.apply:${String(n)}`)?.icon);
      expect(icons.sort()).toEqual(['fountain-pen', 'pen-tool', 'pencil-line']);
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

function expectOutlinesMatchPointByPoint(a: Outline, b: Outline, tol = 0.15): void {
  expect(Array.from(a.contours)).toEqual(Array.from(b.contours));
  expect(a.points.length).toBe(b.points.length);
  for (let i = 0; i < a.points.length; i++) {
    expect(Math.abs((a.points[i] ?? 0) - (b.points[i] ?? 0))).toBeLessThanOrEqual(tol);
  }
}

describe('B3 required invariants (E1, E2, E3, D4)', () => {
  for (const [name, factory] of [
    ['fountain', createFountain],
    ['fineliner', createFineliner],
    ['highlighter', createHighlighter],
    ['shape', createShapeTool],
  ] as const) {
    it(`E1: wet equals committed point-by-point for ${name}`, async () => {
      const rig = await createRig({ reducedMotion: true });
      try {
        const tool = rig.makeTool(factory);
        const pts =
          name === 'shape'
            ? [reading(20, 20, 0), reading(21, 21, 10)]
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
        expectOutlinesMatchPointByPoint(lastWet, outlineStroke(committed), 0.15);
      } finally {
        rig.destroy();
      }
    });
  }

  it('E1: wet equals committed point-by-point for snapped pen stroke', async () => {
    const rig = await createRig({ reducedMotion: true });
    try {
      const pen = rig.makeTool(createBallpoint);
      const pts = lineReadings(20, 40, 180, 40, 16, 10);
      pen.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
      for (let i = 1; i < pts.length; i++) pen.onPointerMove(pointer([pts[i] ?? reading(0, 0, 0)]));
      rig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
      const lastWet = rig.wetDraws.at(-1)?.outline;
      pen.onPointerUp(pointer([pts.at(-1) ?? reading(0, 0, 0)]));
      const committed = rig.storedStrokes()[0];
      expect(lastWet).toBeDefined();
      expect(committed?.shape?.kind).toBe(SHAPE_KIND.line);
      if (!lastWet || !committed) throw new Error('missing snapped outline');
      expectOutlinesMatchPointByPoint(lastWet, outlineStroke(committed), 0.15);
    } finally {
      rig.destroy();
    }
  });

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

// ---------------------------------------------------------------------------------------------------------------
// B3-fix unit tests: rulings 1, 2, 6, 7 and nits 13, 17
// ---------------------------------------------------------------------------------------------------------------

function circleTopReadings(cx: number, cy: number, r: number, steps = 48): PointerReading[] {
  const out: PointerReading[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (i / steps) * Math.PI * 2;
    out.push(reading(cx + Math.cos(a) * r, cy + Math.sin(a) * r, i * 10));
  }
  return out;
}

function rectMidEdgeReadings(
  cx: number,
  cy: number,
  w: number,
  h: number,
  angleRad = 0,
  stepsPerSide = 12,
): PointerReading[] {
  const hw = w / 2;
  const hh = h / 2;
  const rot = (lx: number, ly: number) => ({
    x: cx + lx * Math.cos(angleRad) - ly * Math.sin(angleRad),
    y: cy + lx * Math.sin(angleRad) + ly * Math.cos(angleRad),
  });
  const corners = [
    { x: hw, y: 0 },
    { x: hw, y: hh },
    { x: -hw, y: hh },
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: 0 },
  ];
  const out: PointerReading[] = [];
  let t = 0;
  for (let s = 0; s < corners.length - 1; s++) {
    const a = corners[s];
    const b = corners[s + 1];
    if (!a || !b) continue;
    const n =
      s === 0 || s === corners.length - 2
        ? Math.max(4, Math.floor(stepsPerSide / 2))
        : stepsPerSide;
    for (let i = s === 0 ? 0 : 1; i <= n; i++) {
      const u = i / n;
      const p = rot(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u);
      out.push(reading(p.x, p.y, t));
      t += 10;
    }
  }
  return out;
}

function triangleMidSideReadings(
  cx: number,
  cy: number,
  r: number,
  stepsPerSide = 12,
): PointerReading[] {
  const v0 = { x: cx, y: cy - r };
  const v1 = { x: cx + r * Math.cos(Math.PI / 6), y: cy + r * Math.sin(Math.PI / 6) };
  const v2 = { x: cx - r * Math.cos(Math.PI / 6), y: cy + r * Math.sin(Math.PI / 6) };
  const mid01 = { x: (v0.x + v1.x) / 2, y: (v0.y + v1.y) / 2 };
  const path = [mid01, v1, v2, v0, mid01];
  const out: PointerReading[] = [];
  let t = 0;
  for (let s = 0; s < path.length - 1; s++) {
    const a = path[s];
    const b = path[s + 1];
    if (!a || !b) continue;
    const n =
      s === 0 || s === path.length - 2 ? Math.max(4, Math.floor(stepsPerSide / 2)) : stepsPerSide;
    for (let i = s === 0 ? 0 : 1; i <= n; i++) {
      const u = i / n;
      out.push(reading(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, t));
      t += 10;
    }
  }
  return out;
}

function feedReadings(tool: Tool, pts: readonly PointerReading[]): PointerReading {
  const first = pts[0] ?? reading(0, 0, 0);
  tool.onPointerDown(pointer([first]));
  for (let i = 1; i < pts.length; i++) {
    const pt = pts[i];
    if (pt) tool.onPointerMove(pointer([pt]));
  }
  return pts.at(-1) ?? first;
}

function paramAt(params: readonly number[], index: number): number {
  return params[index] ?? 0;
}

describe('B3-fix rulings 1, 2, 6, 7 & nits 13, 17', () => {
  it('ruling 1: circle, rectangle, 30deg rotated rectangle, and triangle keep exact snap params on 0.3pt and pressure-only moves, and adjust relatively on 20pt drag', async () => {
    const cases = [
      {
        name: 'circle closed at top',
        pts: circleTopReadings(200, 200, 60),
        expectedKind: SHAPE_KIND.ellipse,
        dragDelta: { dx: 0, dy: -20 },
      },
      {
        name: 'rectangle closed mid-edge',
        pts: rectMidEdgeReadings(220, 200, 140, 90, 0),
        expectedKind: SHAPE_KIND.rectangle,
        dragDelta: { dx: 20, dy: 0 },
      },
      {
        name: '30deg rotated rectangle',
        pts: rectMidEdgeReadings(220, 200, 140, 90, Math.PI / 6),
        expectedKind: SHAPE_KIND.rectangle,
        dragDelta: { dx: 20 * Math.cos(Math.PI / 6), dy: 20 * Math.sin(Math.PI / 6) },
      },
      {
        name: 'triangle closed mid-side',
        pts: triangleMidSideReadings(220, 220, 80),
        expectedKind: SHAPE_KIND.triangle,
        dragDelta: { dx: 20, dy: -10 },
      },
    ] as const;

    for (const c of cases) {
      const baseRig = await createRig({ reducedMotion: true });
      let baseParams: readonly number[];
      try {
        const pen = baseRig.makeTool(createBallpoint);
        const last = feedReadings(pen, c.pts);
        baseRig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
        pen.onPointerUp(pointer([last]));
        const s = baseRig.storedStrokes()[0];
        expect(s?.shape?.kind, c.name).toBe(c.expectedKind);
        if (!s?.shape) throw new Error(`missing shape for ${c.name}`);
        baseParams = s.shape.params;
      } finally {
        baseRig.destroy();
      }

      const jitterRig = await createRig({ reducedMotion: true });
      try {
        const pen = jitterRig.makeTool(createBallpoint);
        const last = feedReadings(pen, c.pts);
        jitterRig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
        pen.onPointerMove(pointer([reading(last.x + 0.3, last.y, last.t + 500, 0.5)]));
        pen.onPointerMove(pointer([reading(last.x + 0.3, last.y, last.t + 520, 0.9)]));
        pen.onPointerUp(pointer([reading(last.x + 0.3, last.y, last.t + 530, 0.9)]));
        const s = jitterRig.storedStrokes()[0];
        expect(s?.shape?.kind, c.name).toBe(c.expectedKind);
        expect(s?.shape?.params, `${c.name} jitter params`).toEqual(baseParams);
      } finally {
        jitterRig.destroy();
      }

      const dragRig = await createRig({ reducedMotion: true });
      try {
        const pen = dragRig.makeTool(createBallpoint);
        const last = feedReadings(pen, c.pts);
        dragRig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
        const dragged = reading(
          last.x + c.dragDelta.dx,
          last.y + c.dragDelta.dy,
          last.t + 550,
          0.5,
        );
        pen.onPointerMove(pointer([dragged]));
        pen.onPointerUp(pointer([dragged]));

        const s = dragRig.storedStrokes()[0];
        expect(s?.shape?.kind, c.name).toBe(c.expectedKind);
        if (!s?.shape) throw new Error(`missing dragged shape for ${c.name}`);
        const p = s.shape.params;

        if (c.expectedKind === SHAPE_KIND.ellipse) {
          const baseTop = paramAt(baseParams, 1) - paramAt(baseParams, 3);
          const baseBottom = paramAt(baseParams, 1) + paramAt(baseParams, 3);
          const newTop = paramAt(p, 1) - paramAt(p, 3);
          const newBottom = paramAt(p, 1) + paramAt(p, 3);
          expect(Math.abs(newTop - (baseTop - 20))).toBeLessThanOrEqual(0.5);
          expect(Math.abs(newBottom - baseBottom)).toBeLessThanOrEqual(0.5);
        } else if (c.expectedKind === SHAPE_KIND.rectangle) {
          const cos = Math.cos(paramAt(baseParams, 4));
          const sin = Math.sin(paramAt(baseParams, 4));
          const baseLeftX = paramAt(baseParams, 0) - (paramAt(baseParams, 2) / 2) * cos;
          const baseLeftY = paramAt(baseParams, 1) - (paramAt(baseParams, 2) / 2) * sin;
          const newLeftX = paramAt(p, 0) - (paramAt(p, 2) / 2) * cos;
          const newLeftY = paramAt(p, 1) - (paramAt(p, 2) / 2) * sin;
          expect(Math.abs(paramAt(p, 2) - (paramAt(baseParams, 2) + 20))).toBeLessThanOrEqual(0.5);
          expect(Math.hypot(newLeftX - baseLeftX, newLeftY - baseLeftY)).toBeLessThanOrEqual(0.5);
        } else {
          const baseCx =
            (paramAt(baseParams, 0) + paramAt(baseParams, 2) + paramAt(baseParams, 4)) / 3;
          const baseCy =
            (paramAt(baseParams, 1) + paramAt(baseParams, 3) + paramAt(baseParams, 5)) / 3;
          const newCx = (paramAt(p, 0) + paramAt(p, 2) + paramAt(p, 4)) / 3;
          const newCy = (paramAt(p, 1) + paramAt(p, 3) + paramAt(p, 5)) / 3;
          expect(Math.hypot(newCx - baseCx, newCy - baseCy)).toBeLessThanOrEqual(0.5);
          const baseDist = Math.hypot(
            paramAt(baseParams, 0) - baseCx,
            paramAt(baseParams, 1) - baseCy,
          );
          const snapPointerDist = Math.hypot(last.x - baseCx, last.y - baseCy);
          const newPointerDist = Math.hypot(dragged.x - baseCx, dragged.y - baseCy);
          const expectedDist = baseDist * (newPointerDist / snapPointerDist);
          const newDist = Math.hypot(paramAt(p, 0) - newCx, paramAt(p, 1) - newCy);
          expect(Math.abs(newDist - expectedDist)).toBeLessThanOrEqual(0.5);
        }

        dragRig.history.undo();
        const afterUndo1 = dragRig.storedStrokes();
        expect(afterUndo1).toHaveLength(1);
        expect(afterUndo1[0]?.shape).toBeUndefined();
        dragRig.history.undo();
        expect(dragRig.storedStrokes()).toHaveLength(0);
      } finally {
        dragRig.destroy();
      }
    }
  });

  it('ruling 2: unbound settings yields DEFAULT_GESTURES from @/model', () => {
    const unbound = createDefaultToolSettings();
    expect(readGesturePrefs(unbound)).toEqual(DEFAULT_GESTURES);
  });

  it('ruling 7: move of exact snapDriftPt keeps hold timer and snaps; drift + 0.01 resets timer and does not snap', async () => {
    const drift = INPUT_CONFIG.snapDriftPt.value;
    const delay = DEFAULT_GESTURES['snap.delayMs'];

    const runCase = async (moveDx: number) => {
      const rig = await createRig({ reducedMotion: true });
      try {
        const pen = rig.makeTool(createBallpoint);
        const pts = lineReadings(20, 40, 180, 40, 12, 10);
        const last = feedReadings(pen, pts);
        // Advance to delay - 50, then move by moveDx, then advance 60 (total = delay + 10)
        rig.clock.advance(delay - 50);
        pen.onPointerMove(pointer([reading(last.x + moveDx, last.y, last.t + delay - 50)]));
        rig.clock.advance(60);
        pen.onPointerUp(pointer([reading(last.x + moveDx, last.y, last.t + delay + 10)]));
        return rig.storedStrokes()[0]?.shape?.kind;
      } finally {
        rig.destroy();
      }
    };

    expect(await runCase(drift)).toBe(SHAPE_KIND.line);
    expect(await runCase(drift + 0.01)).toBeUndefined();
  });

  it('ruling 6: highlighter angle lock snaps at angleLockToleranceDeg and does not snap just over', async () => {
    const tolDeg = INPUT_CONFIG.angleLockToleranceDeg.value;
    const runAngle = async (deg: number) => {
      const rig = await createRig({ reducedMotion: true });
      try {
        const hl = rig.makeTool(createHighlighter);
        const rad = (deg * Math.PI) / 180;
        const len = 160;
        const pts = lineReadings(
          20,
          100,
          20 + Math.cos(rad) * len,
          100 + Math.sin(rad) * len,
          12,
          10,
        );
        const last = feedReadings(hl, pts);
        rig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
        hl.onPointerUp(pointer([last]));
        const stroke = rig.storedStrokes()[0];
        if (!stroke) throw new Error('missing highlighter stroke');
        return stroke;
      } finally {
        rig.destroy();
      }
    };

    const atLimit = await runAngle(tolDeg - 0.1);
    expect(atLimit.shape?.kind).toBe(SHAPE_KIND.line);
    expect(
      Math.abs((atLimit.shape?.params[1] ?? 0) - (atLimit.shape?.params[3] ?? 1)),
    ).toBeLessThan(0.5);

    const overLimit = await runAngle(tolDeg + 1);
    expect(overLimit.shape?.kind).toBe(SHAPE_KIND.line);
    expect(
      Math.abs((overLimit.shape?.params[1] ?? 0) - (overLimit.shape?.params[3] ?? 0)),
    ).toBeGreaterThan(5);
  });

  it('ruling 6: eraser updates rbush after delete and split, ignores HistoryBusyError, and batches many strokes in one undo', async () => {
    const rig = await createRig();
    try {
      const pen = rig.makeTool(createBallpoint);
      for (const y of [40, 70, 100]) {
        const pts = lineReadings(20, y, 180, y, 16, 10);
        const last = feedReadings(pen, pts);
        pen.onPointerUp(pointer([last]));
      }
      expect(rig.page.strokeIds()).toHaveLength(3);
      expect(rig.hit.strokesAt('p1', { x: 100, y: 40 }, 10)).toHaveLength(1);

      const busyGroup = rig.history.group('Other op');
      const eraser = rig.makeTool(createEraser);
      eraser.onPointerDown(pointer([reading(100, 40, 0)]));
      eraser.onPointerUp(pointer([reading(100, 40, 10)]));
      busyGroup.cancel();
      expect(rig.page.strokeIds()).toHaveLength(3);

      getToolsRuntime(rig.actions)?.settings.setEraser?.({ mode: 'precise', size: 24 });
      eraser.onPointerDown(pointer([reading(100, 30, 0)]));
      eraser.onPointerMove(pointer([reading(100, 50, 10)]));
      eraser.onPointerUp(pointer([reading(100, 50, 20)]));
      expect(rig.hit.strokesAt('p1', { x: 100, y: 40 }, 2)).toHaveLength(0);
      expect(rig.hit.strokesAt('p1', { x: 40, y: 40 }, 6).length).toBeGreaterThanOrEqual(1);
      expect(rig.hit.strokesAt('p1', { x: 160, y: 40 }, 6).length).toBeGreaterThanOrEqual(1);

      getToolsRuntime(rig.actions)?.settings.setEraser?.({ mode: 'stroke', size: 24 });
      const countBefore = rig.page.strokeIds().length;
      eraser.onPointerDown(pointer([reading(40, 35, 0)]));
      eraser.onPointerMove(pointer([reading(40, 70, 10)]));
      eraser.onPointerMove(pointer([reading(40, 105, 20)]));
      eraser.onPointerUp(pointer([reading(40, 105, 30)]));
      expect(rig.hit.strokesAt('p1', { x: 40, y: 70 }, 6)).toHaveLength(0);
      expect(rig.hit.strokesAt('p1', { x: 40, y: 100 }, 6)).toHaveLength(0);
      expect(rig.page.strokeIds().length).toBeLessThan(countBefore);
      rig.history.undo();
      expect(rig.page.strokeIds()).toHaveLength(countBefore);
    } finally {
      rig.destroy();
    }
  });

  it('ruling 6 & nit 13: page.clear confirms above CLEAR_PAGE_CONFIRM_THRESHOLD, not at threshold, and refuses above with no confirm hook', async () => {
    const rig = await createRig();
    try {
      const pen = rig.makeTool(createBallpoint);
      const drawStroke = (i: number) => {
        const y = 20 + i * 10;
        pen.onPointerDown(pointer([reading(10, y, 0)]));
        pen.onPointerUp(pointer([reading(50, y, 10)]));
      };
      for (let i = 0; i < CLEAR_PAGE_CONFIRM_THRESHOLD; i++) drawStroke(i);
      expect(rig.page.strokeIds()).toHaveLength(CLEAR_PAGE_CONFIRM_THRESHOLD);

      const confirmSpy = vi.fn(() => Promise.resolve(true));
      getToolsRuntime(rig.actions)?.setClearPageConfirm(confirmSpy);
      const clearedAtLimit = await rig.actions.invoke('page.clear', {
        screen: 'editor',
        source: 'menu',
      });
      expect(clearedAtLimit).toBe(true);
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(rig.page.strokeIds()).toHaveLength(0);

      rig.history.undo();
      drawStroke(CLEAR_PAGE_CONFIRM_THRESHOLD);
      expect(rig.page.strokeIds()).toHaveLength(CLEAR_PAGE_CONFIRM_THRESHOLD + 1);

      getToolsRuntime(rig.actions)?.setClearPageConfirm(null);
      expect(rig.actions.get('page.clear')?.enabled({ screen: 'editor', source: 'menu' })).toBe(
        false,
      );
      const refused = await rig.actions.invoke('page.clear', {
        screen: 'editor',
        source: 'menu',
      });
      expect(refused).toBe(false);
      expect(rig.page.strokeIds()).toHaveLength(CLEAR_PAGE_CONFIRM_THRESHOLD + 1);

      getToolsRuntime(rig.actions)?.setClearPageConfirm(confirmSpy);
      const clearedAbove = await rig.actions.invoke('page.clear', {
        screen: 'editor',
        source: 'menu',
      });
      expect(clearedAbove).toBe(true);
      expect(confirmSpy).toHaveBeenCalledWith(CLEAR_PAGE_CONFIRM_THRESHOLD + 1);
      expect(rig.page.strokeIds()).toHaveLength(0);
    } finally {
      rig.destroy();
    }
  });

  it('ruling 7: morphStroke interpolates at 0, 0.5, 1 and createDrawHold ticks stop at 1 (0 ticks under reducedMotion)', async () => {
    const rig = await createRig({ reducedMotion: false });
    try {
      const pts: PointerReading[] = [];
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        pts.push(reading(20 + 160 * u, 40 + 6 * Math.sin(Math.PI * u), i * 10));
      }
      const pen = rig.makeTool(createBallpoint);
      const last = feedReadings(pen, pts);
      pen.onPointerUp(pointer([last]));
      const raw = rig.storedStrokes()[0];
      if (!raw) throw new Error('missing raw stroke');
      const target = shapeSamples({ kind: SHAPE_KIND.line, params: [20, 40, 180, 40] }, raw);
      if (!target) throw new Error('missing shapeSamples');

      const m0 = morphStroke(raw, target, 0);
      const mHalf = morphStroke(raw, target, 0.5);
      const m1 = morphStroke(raw, target, 1);

      const mid0 = Math.floor(m0.samples.x.length / 2);
      const midHalf = Math.floor(mHalf.samples.x.length / 2);
      const mid1 = Math.floor(m1.samples.x.length / 2);
      const y0 = m0.samples.y[mid0] ?? 0;
      const yHalf = mHalf.samples.y[midHalf] ?? 0;
      const y1 = m1.samples.y[mid1] ?? 0;
      expect(y0).toBeGreaterThan(44);
      expect(Math.abs(y1 - 40)).toBeLessThan(0.5);
      expect(yHalf).toBeCloseTo((y0 + y1) / 2, 0);

      const runHold = (reducedMotion: boolean) => {
        const progresses: number[] = [];
        const hold = createDrawHold({
          mode: 'shape',
          clock: rig.clock,
          enabled: true,
          delayMs: DEFAULT_GESTURES['snap.delayMs'],
          angleLock: true,
          reducedMotion,
          getPoints: () => ({ x: raw.samples.x, y: raw.samples.y, t: raw.samples.t }),
          getRawStroke: () => raw,
          onSnap: () => undefined,
          onAdjust: (_fit, _stroke, progress) => {
            progresses.push(progress);
          },
        });
        hold.onPoint({ x: 180, y: 40 }, 120);
        rig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + INPUT_CONFIG.snapMorphMs.value * 3);
        hold.cancel();
        return progresses;
      };

      const animated = runHold(false);
      expect(animated.length).toBeGreaterThan(1);
      expect(animated.at(-1)).toBe(1);
      expect(animated.filter((p) => p === 1)).toHaveLength(1);

      const reduced = runHold(true);
      expect(reduced).toHaveLength(0);
    } finally {
      rig.destroy();
    }
  });

  it('nit 17: tools.state write is debounced and flushed immediately on destroy()', async () => {
    const rig = await createRig();
    try {
      const rt = getToolsRuntime(rig.actions);
      if (!rt) throw new Error('missing tools runtime');
      expect(rig.savedToolsState).toBeUndefined();
      rt.settings.setStyle(BALLPOINT_ID, { width: 4.5 });
      expect(rig.savedToolsState).toBeUndefined();
      rig.install.destroy();
      expect(rig.savedToolsState?.styles.ballpoint?.width).toBe(4.5);
    } finally {
      rig.destroy();
    }
  });
});

describe('B3-fix2 rulings 2, 8 & 13 (latch, mutation kills, source-scan, eraser default)', () => {
  it('ruling 2: dead-zone latch returns rectangle and ellipse to snapped params within 0.01 when dragged 20pt out and back', async () => {
    const cases = [
      {
        name: 'rectangle',
        pts: rectMidEdgeReadings(220, 200, 140, 90, 0),
        outDx: 20,
        outDy: 0,
      },
      {
        name: 'ellipse',
        pts: circleTopReadings(200, 200, 60),
        outDx: 0,
        outDy: -20,
      },
    ] as const;

    for (const c of cases) {
      const baseRig = await createRig({ reducedMotion: true });
      let baseParams: readonly number[];
      try {
        const pen = baseRig.makeTool(createBallpoint);
        const last = feedReadings(pen, c.pts);
        baseRig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
        pen.onPointerUp(pointer([last]));
        const s = baseRig.storedStrokes()[0];
        if (!s?.shape) throw new Error(`missing base shape for ${c.name}`);
        baseParams = s.shape.params;
      } finally {
        baseRig.destroy();
      }

      const rig = await createRig({ reducedMotion: true });
      try {
        const pen = rig.makeTool(createBallpoint);
        const last = feedReadings(pen, c.pts);
        rig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
        let t = last.t + DEFAULT_GESTURES['snap.delayMs'] + 50;
        // Drag 20 pt out in 2 pt steps
        for (let step = 1; step <= 10; step++) {
          t += 10;
          pen.onPointerMove(
            pointer([reading(last.x + (c.outDx * step) / 10, last.y + (c.outDy * step) / 10, t)]),
          );
        }
        // Drag back to exact snap point in 1 pt steps (crosses back into dead zone!)
        for (let step = 19; step >= 0; step--) {
          t += 10;
          pen.onPointerMove(
            pointer([reading(last.x + (c.outDx * step) / 20, last.y + (c.outDy * step) / 20, t)]),
          );
        }
        pen.onPointerUp(pointer([reading(last.x, last.y, t + 10)]));
        const s = rig.storedStrokes()[0];
        if (!s?.shape) throw new Error(`missing returned shape for ${c.name}`);
        expect(s.shape.params.length).toBe(baseParams.length);
        for (let i = 0; i < baseParams.length; i++) {
          expect(Math.abs(paramAt(s.shape.params, i) - paramAt(baseParams, i))).toBeLessThanOrEqual(
            0.01,
          );
        }
      } finally {
        rig.destroy();
      }
    }
  });

  it('nit 8 (R1e & R1f): corner drag resizes both axes keeping opposite corner anchored; mid-edge drag applies normal only', async () => {
    // R1e: rectangle closed at top-right corner (+hw, -hh)
    const hw = 70;
    const hh = 45;
    const cx = 220;
    const cy = 200;
    const cornerPath = [
      { x: cx + hw, y: cy - hh },
      { x: cx + hw, y: cy + hh },
      { x: cx - hw, y: cy + hh },
      { x: cx - hw, y: cy - hh },
      { x: cx + hw, y: cy - hh },
    ];
    const cornerPts: PointerReading[] = [];
    let t = 0;
    for (let s = 0; s < cornerPath.length - 1; s++) {
      const a = cornerPath[s];
      const b = cornerPath[s + 1];
      if (!a || !b) continue;
      for (let i = s === 0 ? 0 : 1; i <= 10; i++) {
        const u = i / 10;
        cornerPts.push(reading(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, t));
        t += 10;
      }
    }

    const baseRig = await createRig({ reducedMotion: true });
    let baseCx: number;
    let baseCy: number;
    let baseW: number;
    let baseH: number;
    try {
      const pen = baseRig.makeTool(createBallpoint);
      const last = feedReadings(pen, cornerPts);
      baseRig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
      pen.onPointerUp(pointer([last]));
      const p = baseRig.storedStrokes()[0]?.shape?.params;
      if (!p) throw new Error('missing corner base');
      baseCx = paramAt(p, 0);
      baseCy = paramAt(p, 1);
      baseW = paramAt(p, 2);
      baseH = paramAt(p, 3);
    } finally {
      baseRig.destroy();
    }

    const cornerRig = await createRig({ reducedMotion: true });
    try {
      const pen = cornerRig.makeTool(createBallpoint);
      const last = feedReadings(pen, cornerPts);
      cornerRig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
      const dragged = reading(last.x + 20, last.y - 20, last.t + 600);
      pen.onPointerMove(pointer([dragged]));
      pen.onPointerUp(pointer([dragged]));
      const p = cornerRig.storedStrokes()[0]?.shape?.params;
      if (!p) throw new Error('missing corner adjusted');
      expect(Math.abs(paramAt(p, 2) - (baseW + 20))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(paramAt(p, 3) - (baseH + 20))).toBeLessThanOrEqual(0.5);
      // B3-fix3 ruling 8: opposite bottom-left corner stays anchored within ±0.5 pt
      const baseLeft = baseCx - baseW / 2;
      const baseBottom = baseCy + baseH / 2;
      const nextLeft = paramAt(p, 0) - paramAt(p, 2) / 2;
      const nextBottom = paramAt(p, 1) + paramAt(p, 3) / 2;
      expect(Math.abs(nextLeft - baseLeft)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(nextBottom - baseBottom)).toBeLessThanOrEqual(0.5);
    } finally {
      cornerRig.destroy();
    }

    // R1f: mid-right-edge drag (+20, +15) grows width by 20 ± 0.5 and leaves height unchanged within 0.5
    const edgePts = rectMidEdgeReadings(220, 200, 140, 90, 0);
    const edgeRig = await createRig({ reducedMotion: true });
    try {
      const pen = edgeRig.makeTool(createBallpoint);
      const last = feedReadings(pen, edgePts);
      edgeRig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
      const dragged = reading(last.x + 20, last.y + 15, last.t + 600);
      pen.onPointerMove(pointer([dragged]));
      pen.onPointerUp(pointer([dragged]));
      const p = edgeRig.storedStrokes()[0]?.shape?.params;
      if (!p) throw new Error('missing edge adjusted');
      expect(Math.abs(paramAt(p, 2) - 160)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(paramAt(p, 3) - 90)).toBeLessThanOrEqual(0.5);
    } finally {
      edgeRig.destroy();
    }
  });

  it('nit 8 (R2d): highlighter reads live snap.delayMs from prefs', async () => {
    const rig = await createRig({ reducedMotion: true });
    try {
      rig.prefs.setGesture('snap.delayMs', 300);
      const hl = rig.makeTool(createHighlighter);
      const pts = lineReadings(20, 100, 180, 100, 12, 10);
      const last = feedReadings(hl, pts);
      rig.clock.advance(299);
      expect(rig.gestures).toHaveLength(0);
      rig.clock.advance(1);
      expect(rig.gestures).toHaveLength(1);
      hl.onPointerUp(pointer([last]));
      expect(rig.storedStrokes()[0]?.shape?.kind).toBe(SHAPE_KIND.line);
    } finally {
      rig.destroy();
    }
  });

  it('nit 8 (R7c, R7d, R7e): morphStroke aligns reversed closed strokes, and pen + highlighter draw adjusted shape on wet layer', async () => {
    const rig = await createRig({ reducedMotion: true });
    try {
      // R7c: closed circle raw vs reversed target -> morph at 0.5 stays near perimeter (radius ~ 60, not collapsed to 0)
      const pts = circleTopReadings(200, 200, 60, 40);
      const pen = rig.makeTool(createBallpoint);
      const last = feedReadings(pen, pts);
      pen.onPointerUp(pointer([last]));
      const raw = rig.storedStrokes()[0];
      if (!raw) throw new Error('missing circle raw');
      const target = shapeSamples({ kind: SHAPE_KIND.ellipse, params: [200, 200, 60, 60, 0] }, raw);
      if (!target) throw new Error('missing circle target');
      // Reverse target coordinates to verify alignment prevents twisting through centre
      const revTarget: StrokeData = {
        ...target,
        samples: {
          ...target.samples,
          x: Float64Array.from(target.samples.x).reverse(),
          y: Float64Array.from(target.samples.y).reverse(),
        },
      };
      const mid = morphStroke(raw, revTarget, 0.5);
      let minRadius = Number.POSITIVE_INFINITY;
      for (let i = 0; i < mid.samples.x.length; i++) {
        const r = Math.hypot((mid.samples.x[i] ?? 0) - 200, (mid.samples.y[i] ?? 0) - 200);
        if (r < minRadius) minRadius = r;
      }
      expect(minRadius).toBeGreaterThan(45);

      // R7d: pen onAdjust draws adjusted shape onto wet layer
      const linePts = lineReadings(20, 40, 180, 40, 12, 10);
      const lastLine = feedReadings(pen, linePts);
      rig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
      const drawsAfterSnap = rig.wetDraws.length;
      const movedPen = reading(lastLine.x + 40, lastLine.y, lastLine.t + 600);
      pen.onPointerMove(pointer([movedPen]));
      expect(rig.wetDraws.length).toBeGreaterThan(drawsAfterSnap);
      const wetAdjustedPen = rig.wetDraws.at(-1)?.outline;
      pen.onPointerUp(pointer([movedPen]));
      const committedPen = rig.storedStrokes().at(-1);
      if (!wetAdjustedPen || !committedPen) throw new Error('missing pen adjusted');
      expectOutlinesMatchPointByPoint(wetAdjustedPen, outlineStroke(committedPen), 0.15);

      // R7e: highlighter onAdjust draws adjusted shape onto wet layer
      const hl = rig.makeTool(createHighlighter);
      const hlPts = lineReadings(20, 120, 180, 120, 12, 10);
      const lastHl = feedReadings(hl, hlPts);
      rig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
      const hlDrawsAfterSnap = rig.wetDraws.length;
      const movedHl = reading(lastHl.x + 40, lastHl.y, lastHl.t + 600);
      hl.onPointerMove(pointer([movedHl]));
      expect(rig.wetDraws.length).toBeGreaterThan(hlDrawsAfterSnap);
      const wetAdjustedHl = rig.wetDraws.at(-1)?.outline;
      hl.onPointerUp(pointer([movedHl]));
      const committedHl = rig.storedStrokes().at(-1);
      if (!wetAdjustedHl || !committedHl) throw new Error('missing hl adjusted');
      expectOutlinesMatchPointByPoint(wetAdjustedHl, outlineStroke(committedHl), 0.15);
    } finally {
      rig.destroy();
    }
  });

  it('nit 8 (n17b & n18): tools.state debounces (no write at 149ms, writes at 151ms); canSnap=false prevents snap', async () => {
    const rig = await createRig({ reducedMotion: true });
    try {
      const rt = getToolsRuntime(rig.actions);
      if (!rt) throw new Error('missing runtime');
      rt.settings.setStyle(BALLPOINT_ID, { width: 5.5 });
      rig.clock.advance(149);
      expect(rig.savedToolsState).toBeUndefined();
      rig.clock.advance(2);
      expect(rig.savedToolsState?.styles.ballpoint?.width).toBe(5.5);

      // n18: createDrawHold with canSnap=false does not snap
      const pts = lineReadings(20, 40, 180, 40, 12, 10);
      const pen = rig.makeTool(createBallpoint);
      const last = feedReadings(pen, pts);
      pen.onPointerUp(pointer([last]));
      const raw = rig.storedStrokes()[0];
      if (!raw) throw new Error('missing raw');
      let snapped = false;
      const hold = createDrawHold({
        mode: 'shape',
        clock: rig.clock,
        enabled: true,
        delayMs: DEFAULT_GESTURES['snap.delayMs'],
        angleLock: true,
        reducedMotion: true,
        canSnap: () => false,
        getPoints: () => ({ x: raw.samples.x, y: raw.samples.y, t: raw.samples.t }),
        getRawStroke: () => raw,
        onSnap: () => {
          snapped = true;
        },
        onAdjust: () => undefined,
      });
      hold.onPoint({ x: 180, y: 40 }, 120);
      rig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 100);
      expect(snapped).toBe(false);
      expect(hold.snapped).toBe(false);
      hold.cancel();
    } finally {
      rig.destroy();
    }
  });

  it('nit 8 (R5a): toolsState.ts imports only types from @/ink (zero runtime @/ink imports)', () => {
    const inkImports = [
      ...toolsStateSource.matchAll(/^import\s+(.+?)\s+from\s+['"]@\/ink['"];?$/gm),
    ];
    for (const m of inkImports) {
      expect(m[0]).toMatch(/^import\s+type\s+/);
    }
  });

  it('ruling 13: eraser autoDeselect is on by default, returns to previous tool (or pen if none), and stays active when turned off', async () => {
    expect(DEFAULT_ERASER_OPTIONS.autoDeselect).toBe(true);

    // 1) With previous tool = highlighter, one erase stroke returns to highlighter
    const rig1 = await createRig();
    try {
      const pen = rig1.makeTool(createBallpoint);
      const last = feedReadings(pen, lineReadings(20, 40, 180, 40, 12, 10));
      pen.onPointerUp(pointer([last]));

      await rig1.actions.invoke('tool.select:highlighter', { screen: 'editor', source: 'toolbar' });
      await rig1.actions.invoke('tool.select:eraser', { screen: 'editor', source: 'toolbar' });
      expect(rig1.activeId).toBe(ERASER_ID);

      const eraser = rig1.makeTool(createEraser);
      eraser.onPointerDown(pointer([reading(100, 40, 0)]));
      eraser.onPointerUp(pointer([reading(100, 40, 10)]));
      expect(rig1.activeId).toBe(HIGHLIGHTER_ID);
    } finally {
      rig1.destroy();
    }

    // 2) With no previous tool, one erase stroke returns to pen (ballpoint)
    const rig2 = await createRig();
    try {
      const rt = getToolsRuntime(rig2.actions);
      if (!rt) throw new Error('missing runtime');
      rt.settings.setActiveAndPrevious(ERASER_ID, null);
      await rig2.actions.invoke('tool.select:eraser', { screen: 'editor', source: 'toolbar' });
      rt.settings.setActiveAndPrevious(ERASER_ID, null);
      expect(rig2.activeId).toBe(ERASER_ID);

      const eraser = rig2.makeTool(createEraser);
      eraser.onPointerDown(pointer([reading(100, 40, 0)]));
      eraser.onPointerUp(pointer([reading(100, 40, 10)]));
      expect(rig2.activeId).toBe(BALLPOINT_ID);
    } finally {
      rig2.destroy();
    }

    // 3) With autoDeselect = false, eraser stays active after a stroke
    const rig3 = await createRig();
    try {
      const rt = getToolsRuntime(rig3.actions);
      if (!rt) throw new Error('missing runtime');
      rt.settings.setEraser?.({ autoDeselect: false });
      await rig3.actions.invoke('tool.select:eraser', { screen: 'editor', source: 'toolbar' });
      expect(rig3.activeId).toBe(ERASER_ID);

      const eraser = rig3.makeTool(createEraser);
      eraser.onPointerDown(pointer([reading(100, 40, 0)]));
      eraser.onPointerUp(pointer([reading(100, 40, 10)]));
      expect(rig3.activeId).toBe(ERASER_ID);
    } finally {
      rig3.destroy();
    }
  });

  it('[APP-4] transient tool guard: recordActiveTool/setActiveAndPrevious ignore laser; tool.previous returns to last drawing tool', async () => {
    const rig = await createRig();
    try {
      const rt = getToolsRuntime(rig.actions);
      if (!rt) throw new Error('missing runtime');

      // Select highlighter so state has activeId = highlighter, previousId = ballpoint.
      await rig.actions.invoke('tool.select:highlighter', { screen: 'editor', source: 'toolbar' });
      rt.settings.flush();
      const savedBefore = rig.savedToolsState;
      expect(rt.settings.state.activeId).toBe(HIGHLIGHTER_ID);
      expect(rt.settings.state.previousId).toBe(BALLPOINT_ID);

      // recordActiveTool('laser') is a no-op and does not schedule persistence.
      rt.settings.recordActiveTool('laser');
      rig.clock.advance(200);
      expect(rt.settings.state.activeId).toBe(HIGHLIGHTER_ID);
      expect(rt.settings.state.previousId).toBe(BALLPOINT_ID);
      expect(rig.savedToolsState).toBe(savedBefore);

      // setActiveAndPrevious('laser', ...) leaves state unchanged.
      rt.settings.setActiveAndPrevious('laser', BALLPOINT_ID);
      expect(rt.settings.state.activeId).toBe(HIGHLIGHTER_ID);
      expect(rt.settings.state.previousId).toBe(BALLPOINT_ID);

      // setActiveAndPrevious(id, 'laser') stores previousId: null.
      rt.settings.setActiveAndPrevious(FOUNTAIN_ID, 'laser');
      expect(rt.settings.state.activeId).toBe(FOUNTAIN_ID);
      expect(rt.settings.state.previousId).toBeNull();

      // When active tool is transient ('laser'), tool.previous is enabled even when previousId is null,
      // and invoking it returns to settings.state.activeId (fountain).
      const prevAction = rig.actions.get('tool.previous');
      if (!prevAction) throw new Error('missing tool.previous');
      expect(prevAction.enabled({ screen: 'editor', source: 'keyboard' })).toBe(false);

      rt.env.tools.register('laser', () => ({
        onPointerDown: () => undefined,
        onPointerMove: () => undefined,
        onPointerUp: () => undefined,
        onPointerCancel: () => undefined,
        cursor: () => ({ css: 'crosshair' }),
        deactivate: () => undefined,
      }));
      rt.selectTool('laser');
      expect(rig.activeId).toBe('laser');
      expect(rt.settings.state.activeId).toBe(FOUNTAIN_ID);
      expect(prevAction.enabled({ screen: 'editor', source: 'keyboard' })).toBe(true);

      await rig.actions.invoke('tool.previous', { screen: 'editor', source: 'keyboard' });
      expect(rig.activeId).toBe(FOUNTAIN_ID);
    } finally {
      rig.destroy();
    }
  });

  it('[INK-5][SHP-2] C8 tool lock: shape/eraser respect isToolLocked and tool.toggleLock toggles & announces', async () => {
    const rig = await createRig();
    try {
      const rt = getToolsRuntime(rig.actions);
      if (!rt) throw new Error('missing runtime');
      const announced: string[] = [];
      const unbind = rt.bindSelector(
        (id) => rt.env.tools.select(id),
        () => rt.env.tools.activeId(),
        () => () => undefined,
        (msg) => announced.push(msg),
      );
      try {
        // Default locks: shape=true, eraser=false, text=false, elements=false
        expect(rt.settings.isToolLocked?.(SHAPE_ID)).toBe(true);
        expect(rt.settings.isToolLocked?.(ERASER_ID)).toBe(false);
        expect(rt.settings.isToolLocked?.('text')).toBe(false);
        expect(rt.settings.isToolLocked?.('elements')).toBe(false);

        // Locked shape stays active after onPointerUp
        await rig.actions.invoke('tool.select:shape', { screen: 'editor', source: 'toolbar' });
        expect(rig.activeId).toBe(SHAPE_ID);
        const shape = rig.makeTool(createShapeTool);
        shape.onPointerDown(pointer([reading(10, 10, 0), reading(80, 10, 20)]));
        shape.onPointerUp(pointer([reading(120, 10, 40)]));
        expect(rig.activeId).toBe(SHAPE_ID);

        // Unlock shape via tool.toggleLock -> returns to previousId after onPointerUp
        await rig.actions.invoke('tool.toggleLock', { screen: 'editor', source: 'menu' });
        expect(rt.settings.isToolLocked?.(SHAPE_ID)).toBe(false);
        expect(announced.at(-1)).toMatch(/unlocked/i);
        shape.onPointerDown(pointer([reading(10, 40, 0), reading(80, 40, 20)]));
        shape.onPointerUp(pointer([reading(120, 40, 40)]));
        expect(rig.activeId).toBe(BALLPOINT_ID);

        // Lock eraser via tool.toggleLock({ toolId: 'eraser' }) while on ballpoint -> selects eraser, locks, syncs autoDeselect=false
        await rig.actions.invoke(
          'tool.toggleLock',
          { screen: 'editor', source: 'menu' },
          { toolId: ERASER_ID },
        );
        expect(rig.activeId).toBe(ERASER_ID);
        expect(rt.settings.isToolLocked?.(ERASER_ID)).toBe(true);
        expect(rt.settings.snapshot().toolLocks?.eraser).toBe(true);
        expect(rt.settings.snapshot().eraser?.autoDeselect).toBe(false);
        expect(announced.at(-1)).toMatch(/locked/i);

        // Locked eraser stays on eraser after pointer up
        const eraser = rig.makeTool(createEraser);
        eraser.onPointerDown(pointer([reading(100, 40, 0)]));
        eraser.onPointerUp(pointer([reading(100, 40, 10)]));
        expect(rig.activeId).toBe(ERASER_ID);

        // Flipping eraser.autoDeselect=true unlocks eraser in lockstep
        rt.settings.setEraser?.({ autoDeselect: true });
        expect(rt.settings.isToolLocked?.(ERASER_ID)).toBe(false);
        expect(rt.settings.snapshot().toolLocks?.eraser).toBe(false);
      } finally {
        unbind();
      }
    } finally {
      rig.destroy();
    }
  });
});

describe('B3-fix3 rulings 2 & 8 (real-tool overlay lifecycle, MAX_SAMPLES cap)', () => {
  it.each<[string, ToolFactory]>([
    ['ballpoint', createBallpoint],
    ['highlighter', createHighlighter],
    ['eraser', createEraser],
    ['shape', createShapeTool],
  ])(
    'ruling 2: real %s tool allocates no overlay on activation, sizes on hover, clears on leave, releases after OVERLAY_RELEASE_IDLE_MS',
    async (_name, factory) => {
      const rig = await createRig();
      try {
        const tool = rig.makeTool(factory);
        const rec = createRecordingContext();
        let widthVal = 0;
        let heightVal = 0;
        let widthWrites = 0;
        const canvas = {
          get width() {
            return widthVal;
          },
          set width(v: number) {
            widthVal = v;
            widthWrites += 1;
          },
          get height() {
            return heightVal;
          },
          set height(v: number) {
            heightVal = v;
          },
          style: { width: '', height: '' },
          getContext: () => rec as unknown as CanvasRenderingContext2D,
        } as unknown as HTMLCanvasElement;

        let now = 0;
        let nextTimer = 1;
        const timers = new Map<number, { due: number; fn: () => void }>();
        const setTimer = (fn: () => void, ms: number): number => {
          const id = nextTimer++;
          timers.set(id, { due: now + ms, fn });
          return id;
        };
        const clearTimer = (id: unknown): void => {
          timers.delete(id as number);
        };
        const advance = (ms: number): void => {
          now += ms;
          for (const [id, entry] of [...timers]) {
            if (entry.due <= now) {
              timers.delete(id);
              entry.fn();
            }
          }
        };

        const overlay = createOverlay({
          element: {} as HTMLElement,
          canvas,
          requestFrame: () => 1,
          cancelFrame: () => undefined,
          size: () => ({ w: 100, h: 50 }),
          dpr: () => 2,
          zoom: () => 1,
          toOverlay: (_pageId, at) => at,
          tool: () => tool,
          setTimer,
          clearTimer,
        });

        // 1) Activating tool without hover makes no width writes
        overlay.flush();
        expect(widthWrites).toBe(0);
        expect(widthVal).toBe(0);
        expect(heightVal).toBe(0);

        // 2) onHover(p) sizes the canvas and draws the preview
        tool.onHover?.(pointer([reading(100, 100, 10)]));
        overlay.flush();
        expect(widthWrites).toBe(1);
        expect(widthVal).toBe(200);
        expect(heightVal).toBe(100);
        expect(rec.calls('arc').length + rec.calls('stroke').length).toBeGreaterThan(0);

        // 3) onHover(null) clears the canvas once and starts idle release timer
        const clearsBefore = rec.calls('clearRect').length;
        tool.onHover?.(null);
        overlay.flush();
        expect(rec.calls('clearRect').length).toBe(clearsBefore + 1);

        // 4) Backing store stays sized before OVERLAY_RELEASE_IDLE_MS, releases at threshold
        advance(OVERLAY_RELEASE_IDLE_MS - 1);
        expect(widthVal).toBe(200);
        advance(1);
        expect(widthVal).toBe(0);
        expect(heightVal).toBe(0);

        overlay.destroy();
      } finally {
        rig.destroy();
      }
    },
  );

  it.each<[string, ToolFactory]>([
    ['ballpoint', createBallpoint],
    ['highlighter', createHighlighter],
  ])(
    'ruling 8: %s snaps at MAX_SAMPLES and does not snap at MAX_SAMPLES + 1',
    async (_name, factory) => {
      const runWithCount = async (
        totalSamples: number,
      ): Promise<{ shapeKind: number | undefined; haptics: readonly string[] }> => {
        const rig = await createRig({ reducedMotion: true });
        try {
          const tool = rig.makeTool(factory);
          const first = reading(20, 120, 0);
          tool.onPointerDown(pointer([first]));
          const remaining = totalSamples - 1;
          const batchSize = 500;
          let last = first;
          for (let sent = 0; sent < remaining; sent += batchSize) {
            const count = Math.min(batchSize, remaining - sent);
            const batch: PointerReading[] = [];
            for (let j = 1; j <= count; j++) {
              const idx = sent + j;
              const u = idx / remaining;
              const pt = reading(20 + u * 200, 120, idx * 0.1);
              batch.push(pt);
              last = pt;
            }
            tool.onPointerMove(pointer(batch));
          }
          rig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
          const haptics = [...rig.haptics];
          tool.onPointerUp(pointer([last]));
          return { shapeKind: rig.storedStrokes()[0]?.shape?.kind, haptics };
        } finally {
          rig.destroy();
        }
      };

      const atCap = await runWithCount(MAX_SAMPLES);
      expect(atCap.shapeKind).toBe(SHAPE_KIND.line);
      expect(atCap.haptics).toEqual(['alignment']);

      const overCap = await runWithCount(MAX_SAMPLES + 1);
      expect(overCap.shapeKind).toBeUndefined();
      expect(overCap.haptics).toEqual([]);
    },
  );
});

describe('HF3 hold snap size gate, tip pulse seam and steady lift pressure', () => {
  type Rig = Awaited<ReturnType<typeof createRig>>;
  /** Page origin of the HF3 strokes, pt. */
  const ORIGIN = 120;
  /** A rest long enough for the 450 ms timer even when tremor moves the anchor once early in it. */
  const HOLD_MS = 1000;

  function corpusStroke(list: readonly CorpusStroke[], name: string): CorpusStroke {
    const found = list.find((s) => s.name === name);
    if (found === undefined) throw new Error(`no corpus stroke named ${name}`);
    return found;
  }

  /**
   * Draws `tr` (CSS px, ms) with `tool` at `zoom` (page pt = px / zoom): one reading per event with the fake clock
   * advanced between readings, then a lift at the last position. Returns the tip in page pt.
   */
  function drawTrace(rig: Rig, tool: Tool, tr: Trace, zoom: number): { x: number; y: number } {
    let prevT = tr.t[0] ?? 0;
    let last = reading(ORIGIN, ORIGIN, 0);
    for (let i = 0; i < tr.x.length; i++) {
      const t = tr.t[i] ?? prevT;
      rig.clock.advance(t - prevT);
      prevT = t;
      last = reading(ORIGIN + (tr.x[i] ?? 0) / zoom, ORIGIN + (tr.y[i] ?? 0) / zoom, t);
      if (i === 0) tool.onPointerDown(pointer([last]));
      else tool.onPointerMove(pointer([last]));
    }
    tool.onPointerUp(pointer([last]));
    return { x: last.x, y: last.y };
  }

  const holdShapes = (rig: Rig) => rig.gestures.filter((g) => g.kind === 'holdShape');

  it.each([1, 2.5])(
    'pen at zoom %s: letters held 1 s at an x-height of 18 px stay as written (no shape, haptic or gesture)',
    async (zoom) => {
      const rig = await createRig({ reducedMotion: true, zoom });
      try {
        const pen = rig.makeTool(createBallpoint);
        const glyphs = [
          corpusStroke(TABLE_C_STROKES, 'l (down-stroke)'),
          corpusStroke(TABLE_C_STROKES, 'o'),
          corpusStroke(TABLE_C_STROKES, 'w'),
          corpusStroke(CAPITALS_AND_DIGITS, 'O'),
          corpusStroke(CAPITALS_AND_DIGITS, 'D'),
          corpusStroke(CAPITALS_AND_DIGITS, 'L'),
        ];
        for (const [i, glyph] of glyphs.entries()) {
          const tr = trace(glyph.vs, {
            scale: 18 / UNITS_PER_X_HEIGHT,
            speed: 20,
            amp: 0,
            seed: i + 1,
            holdAt: 'end',
            holdMs: HOLD_MS,
          });
          drawTrace(rig, pen, tr, zoom);
        }
        const stored = rig.storedStrokes();
        expect(stored).toHaveLength(glyphs.length);
        expect(stored.map((s) => s.shape)).toEqual(glyphs.map(() => undefined));
        expect(rig.haptics).toEqual([]);
        expect(holdShapes(rig)).toEqual([]);
      } finally {
        rig.destroy();
      }
    },
  );

  it.each([1, 2.5])(
    'pen at zoom %s: a deliberate line, box and circle held 1 s still snap, with one alignment haptic at the tip',
    async (zoom) => {
      const cases: [string, number][] = [
        ['line 160 px at 30°', SHAPE_KIND.line],
        ['rectangle 100 × 50 px', SHAPE_KIND.rectangle],
        ['circle 70 px', SHAPE_KIND.ellipse],
      ];
      for (const [i, [name, kind]] of cases.entries()) {
        const rig = await createRig({ reducedMotion: true, zoom });
        try {
          const pen = rig.makeTool(createBallpoint);
          const tr = trace(corpusStroke(DELIBERATE_SHAPES, name).vs, {
            scale: 1,
            speed: 250,
            amp: 0,
            seed: i + 1,
            holdAt: 'end',
            holdMs: HOLD_MS,
          });
          const tip = drawTrace(rig, pen, tr, zoom);
          expect(
            rig.storedStrokes().map((s) => s.shape?.kind),
            name,
          ).toEqual([kind]);
          expect(rig.hapticCalls, name).toHaveLength(1);
          const [call] = rig.hapticCalls;
          expect(call?.kind).toBe('alignment');
          expect(call?.pageId).toBe('p1');
          expect(call?.at.x ?? Number.NaN).toBeCloseTo(tip.x, 6);
          expect(call?.at.y ?? Number.NaN).toBeCloseTo(tip.y, 6);
          expect(holdShapes(rig), name).toHaveLength(1);
        } finally {
          rig.destroy();
        }
      }
    },
  );

  it('highlighter at zoom 1.79: a held 120 px stroke straightens; a held circle, zigzag, check mark or short stroke stays', async () => {
    const zoom = 1.79;
    const run = async (vs: CorpusStroke['vs'], jitter: number, seed: number) => {
      const rig = await createRig({ reducedMotion: true, zoom });
      try {
        const tool = rig.makeTool(createHighlighter);
        const tr = trace(vs, {
          scale: 1,
          speed: 250,
          amp: 0,
          seed,
          holdAt: 'end',
          holdMs: HOLD_MS,
          jitter,
        });
        drawTrace(rig, tool, tr, zoom);
        return {
          kinds: rig.storedStrokes().map((s) => s.shape?.kind),
          haptics: [...rig.haptics],
        };
      } finally {
        rig.destroy();
      }
    };
    for (const [i, c] of HIGHLIGHTER_STRAIGHT.entries()) {
      const out = await run(c.vs, c.jitter, i + 1);
      expect(out.kinds, c.name).toEqual([SHAPE_KIND.line]);
      expect(out.haptics, c.name).toEqual(['alignment']);
    }
    for (const [i, c] of HIGHLIGHTER_NEVER.entries()) {
      const out = await run(c.vs, c.jitter, i + 11);
      expect(out.kinds, c.name).toEqual([undefined]);
      expect(out.haptics, c.name).toEqual([]);
    }
  });

  it('the Shapes tool still fits handwriting-size shapes as before: it does not use the hold gate', async () => {
    const rig = await createRig({ reducedMotion: true, zoom: 1 });
    try {
      const style = rig.install.settings.style(BALLPOINT_ID);
      const circle = Array.from({ length: 49 }, (_, i): [number, number] => {
        const a = (i / 48) * 2 * Math.PI;
        return [20 + 10 * Math.cos(a), 20 + 10 * Math.sin(a)];
      });
      const box: [number, number][] = [
        [0, 0],
        [36, 0],
        [36, 20],
        [0, 20],
        [0, 0],
      ];
      const shortLine: [number, number][] = [
        [0, 0],
        [30, 0],
      ];
      const shapes: [string, [number, number][]][] = [
        ['circle 20 pt', circle],
        ['box 36 × 20 pt', box],
        ['line 30 pt', shortLine],
      ];
      for (const [name, vs] of shapes) {
        const readings = trace(vs, {
          scale: 1,
          speed: 200,
          amp: 0,
          seed: 1,
          holdAt: 'none',
          holdMs: 0,
        });
        const pts = readings.x.map((x, i) =>
          reading(ORIGIN + x, ORIGIN + (readings.y[i] ?? 0), readings.t[i] ?? 0),
        );
        // What the Shapes tool's own recogniser makes of these samples (it is not gated).
        const builder = createOutlineBuilder({
          tool: TOOL.ballpoint,
          style,
          pointerType: 'pen',
          twistSeen: false,
        });
        builder.push(pts);
        const expected = recognizeShape(
          builder.finish({ createdAt: rig.ctx.hlc.now() }).stroke.samples,
        );
        expect(expected, name).not.toBeNull();

        const before = rig.storedStrokes().length;
        const tool = rig.makeTool(createShapeTool);
        tool.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
        for (const r of pts.slice(1)) tool.onPointerMove(pointer([r]));
        tool.onPointerUp(pointer([pts.at(-1) ?? reading(0, 0, 0)]));
        const stored = rig.storedStrokes();
        expect(stored.length, name).toBe(before + 1);
        const kinds = stored.map((s) => s.shape?.kind);
        expect(kinds.at(-1), name).toBe(expected?.kind);
      }
      expect(rig.haptics).toEqual([]);
    } finally {
      rig.destroy();
    }
  });

  it.each([0.5, 2.5])(
    'the Shapes tool at zoom %s commits what recognizeShape makes of the shape corpus, at full and handwriting size',
    async (zoom) => {
      const rig = await createRig({ reducedMotion: true, zoom });
      try {
        const style = rig.install.settings.style(BALLPOINT_ID);
        const items = shapeCorpus(7, 2);
        let fitted = 0;
        for (const [i, item] of items.entries()) {
          for (const scale of [1, 0.15]) {
            const name = `${item.category} #${String(i)} × ${String(scale)}`;
            let minX = Infinity;
            let minY = Infinity;
            for (let k = 0; k < item.x.length; k++) {
              minX = Math.min(minX, item.x[k] ?? 0);
              minY = Math.min(minY, item.y[k] ?? 0);
            }
            const pts = Array.from(item.x, (x, k) =>
              reading(
                ORIGIN + (x - minX) * scale,
                ORIGIN + ((item.y[k] ?? 0) - minY) * scale,
                k * 4,
              ),
            );
            // What the Shapes tool's own commit makes of these samples: recognise, then keep the fit only if valid.
            const builder = createOutlineBuilder({
              tool: TOOL.ballpoint,
              style,
              pointerType: 'pen',
              twistSeen: false,
            });
            builder.push(pts);
            const raw = builder.finish({ createdAt: rig.ctx.hlc.now() }).stroke;
            const fit = recognizeShape(raw.samples);
            const expected = fit !== null && shapeSamples(fit, raw) !== null ? fit : null;
            if (expected !== null) fitted++;

            const before = rig.storedStrokes().length;
            const tool = rig.makeTool(createShapeTool);
            tool.onPointerDown(pointer([pts[0] ?? reading(0, 0, 0)]));
            for (const r of pts.slice(1)) tool.onPointerMove(pointer([r]));
            tool.onPointerUp(pointer([pts.at(-1) ?? reading(0, 0, 0)]));
            const stored = rig.storedStrokes();
            expect(stored.length, name).toBe(before + 1);
            const shape = stored.at(-1)?.shape;
            expect(shape?.kind, name).toBe(expected?.kind);
            // Lines may be angle-locked by the tool; every other fit is stored as recognised.
            if (expected !== null && expected.kind !== SHAPE_KIND.line) {
              const got = Array.from(shape?.params ?? []);
              expect(got, name).toHaveLength(expected.params.length);
              for (const [k, v] of expected.params.entries()) {
                expect(got[k] ?? Number.NaN, `${name} param ${String(k)}`).toBeCloseTo(v, 3);
              }
            }
          }
        }
        // The corpus exercises fits at both sizes, including many far below the hold gate's floors.
        expect(fitted).toBeGreaterThan(items.length);
        expect(rig.haptics).toEqual([]);
        expect(holdShapes(rig)).toEqual([]);
      } finally {
        rig.destroy();
      }
    },
  );

  describe('option D: steady pressure at the lift', () => {
    const up = (x: number, y: number, t: number): PointerReading => ({
      ...reading(x, y, t, 0),
      buttons: 0,
    });

    it('steadyLiftReadings keeps the last measured pressure for pressure-0 and non-finite pen readings only', () => {
      const lift = [reading(1, 1, 10, 0.4), up(1, 1, 18)];
      expect(steadyLiftReadings(lift, 'pen', 'measured', 0.6).map((r) => r.pressure)).toEqual([
        0.4, 0.4,
      ]);
      expect(steadyLiftReadings([up(1, 1, 18)], 'pen', 'measured', 0.6)[0]?.pressure).toBe(0.6);
      const nan = [{ ...reading(1, 1, 18), pressure: Number.NaN }];
      expect(steadyLiftReadings(nan, 'pen', 'measured', 0.3)[0]?.pressure).toBe(0.3);
      // Readings are copied, never changed in place.
      expect(lift[1]?.pressure).toBe(0);
      // Untouched: no zero reading, pressure not measured (simulated or pending), touch, mouse, no pressure yet.
      const full = [reading(1, 1, 18, 0.5)];
      expect(steadyLiftReadings(full, 'pen', 'measured', 0.6)).toBe(full);
      for (const source of ['simulated', 'pending'] as const) {
        expect(steadyLiftReadings(lift, 'pen', source, 0.6)).toBe(lift);
      }
      for (const type of ['touch', 'mouse'] as const) {
        expect(steadyLiftReadings(lift, type, 'measured', 0.6)).toBe(lift);
      }
      expect(steadyLiftReadings(lift, 'pen', 'measured', null)).toBe(lift);
    });

    it('a measured pen stroke keeps its end pressure when the lift reports pressure 0', async () => {
      const rig = await createRig({ reducedMotion: true });
      try {
        const pen = rig.makeTool(createBallpoint);
        // At the last position (iPad Safari) and a little further on.
        for (const dx of [0, 0.5]) {
          pen.onPointerDown(pointer([reading(10, 40, 0, 0.5)]));
          pen.onPointerMove(pointer([reading(20, 40, 8, 0.55)]));
          pen.onPointerMove(pointer([reading(30, 40, 16, 0.6)]));
          pen.onPointerUp(pointer([up(30 + dx, 40, 24)]));
        }
        for (const stroke of rig.storedStrokes()) {
          expect(stroke.pressureMode).toBe('measured');
          const pressure = Array.from(stroke.samples.pressure ?? []);
          expect(pressure.length).toBeGreaterThanOrEqual(3);
          expect(Math.min(...pressure)).toBeGreaterThan(0.45);
          expect(pressure.at(-1) ?? 0).toBeCloseTo(0.6, 2);
        }
        expect(rig.storedStrokes()).toHaveLength(2);
      } finally {
        rig.destroy();
      }
    });

    it('two readings: down 0.5 then a pressure-0 lift stores [0.5, 0.5]; a pending stroke keeps its zeros', async () => {
      const rig = await createRig({ reducedMotion: true });
      try {
        const pen = rig.makeTool(createBallpoint);
        pen.onPointerDown(pointer([reading(10, 60, 0, 0.5)]));
        pen.onPointerUp(pointer([up(14, 60, 8)]));
        // Pending at the lift (down with pressure 0 and buttons 1): the probe decides, readings unchanged.
        pen.onPointerDown(pointer([reading(10, 90, 100, 0)]));
        pen.onPointerUp(pointer([up(14, 90, 108)]));
        const [measured, pending] = rig.storedStrokes();
        expect(measured?.pressureMode).toBe('measured');
        const kept = Array.from(measured?.samples.pressure ?? []);
        expect(kept).toHaveLength(2);
        for (const p of kept) expect(p).toBeCloseTo(0.5, 2);
        expect(pending?.pressureMode).toBe('measured');
        expect(Array.from(pending?.samples.pressure ?? [])).toEqual([0, 0]);
      } finally {
        rig.destroy();
      }
    });

    it('a touch stroke keeps its readings: stored as the builder makes of them, lift pressure 0 included', async () => {
      const rig = await createRig({ reducedMotion: true });
      try {
        const style = rig.install.settings.style(BALLPOINT_ID);
        const touch = (r: PointerReading): PointerReading => ({ ...r, pointerType: 'touch' });
        const rs = [reading(10, 40, 0, 0.5), reading(20, 40, 8, 0.6), reading(30, 40, 16, 0.7)].map(
          touch,
        );
        const lift = touch(up(30, 40, 24));
        const builder = createOutlineBuilder({
          tool: TOOL.ballpoint,
          style,
          pointerType: 'touch',
          twistSeen: false,
        });
        builder.push(rs);
        builder.push([lift]);
        const expected = builder.finish({ createdAt: rig.ctx.hlc.now() }).stroke;

        const pen = rig.makeTool(createBallpoint);
        const at = (r: PointerReading): ToolPointer => ({ ...pointer([r]), pointerType: 'touch' });
        pen.onPointerDown(at(rs[0] ?? lift));
        for (const r of rs.slice(1)) pen.onPointerMove(at(r));
        pen.onPointerUp(at(lift));
        const [stored] = rig.storedStrokes();
        expect(stored?.pressureMode).toBe(expected.pressureMode);
        expect(stored?.samples.x.length).toBe(expected.samples.x.length);
        const want = Array.from(expected.samples.pressure ?? []);
        const got = Array.from(stored?.samples.pressure ?? []);
        expect(got).toHaveLength(want.length);
        for (const [k, v] of want.entries()) expect(got[k] ?? Number.NaN).toBeCloseTo(v, 3);
      } finally {
        rig.destroy();
      }
    });

    it('a stroke without pressure (three zero readings, simulated) is stored as before', async () => {
      const rig = await createRig({ reducedMotion: true });
      try {
        const pen = rig.makeTool(createBallpoint);
        pen.onPointerDown(pointer([reading(10, 40, 0, 0)]));
        pen.onPointerMove(pointer([reading(20, 40, 8, 0)]));
        pen.onPointerMove(pointer([reading(30, 40, 16, 0)]));
        pen.onPointerUp(pointer([up(30, 40, 24)]));
        const [stroke] = rig.storedStrokes();
        expect(stroke?.pressureMode).toBe('simulated');
        expect(stroke?.samples.pressure).toBeUndefined();
      } finally {
        rig.destroy();
      }
    });
  });
});
