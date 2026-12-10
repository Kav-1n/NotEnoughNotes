/**
 * C6 tools (spec Tests, "Engine"): Auto-fill on the shape tool's and the pen's hold-snap commits (closed kinds and
 * fillable tools only; the pen's first Undo restores raw ink), both new setters persisting, the tools-state parse
 * rule against `withFill` and `withLineStyle`, shape.ts's inlined fill rule against `canFill`, presets carrying
 * `lineStyle` (parse, rewrite, apply and the checked state), the eraser on fills and dashed strokes, and the pen's
 * hold-snap drawing solid before the dash kit loads (C6 split; last, because it resets the module graph).
 */
import * as fc from 'fast-check';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type * as Ink from '@/ink';
import {
  SHAPE_KIND,
  TOOL,
  canFill,
  dashKit,
  decodeStroke,
  encodeStroke,
  isFilled,
  lineStyleOf,
  loadDashKit,
  recognizeShape,
  shapeSamples,
  withFill,
  withLineStyle,
  type LineStyle,
  type Outline,
  type PointerReading,
  type ShapeFit,
  type StrokeData,
  type ToolCode,
} from '@/ink';
import { createNotebookHistory, prefsOf, type PageAccessor } from '@/model';
import { createFakeClock } from '@/test/data';
import { INK_SEED } from '@/test/ink/fixtures';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import type { ActionContext } from '../actions/types';
import { createActionRegistry } from '../actions';
import { createPageDocs } from '../layout/docs';
import { createToolRegistry } from '../registries';
import { createStrokeIndex } from '../spatial/strokeIndex';
import type {
  DeviceSettings,
  EngineStrings,
  HistoryMeta,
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
  createShapeTool,
  installTools,
} from './index';
import { parsePresets, parseToolsState } from './prefs';
import { createToolSettings } from './settings';

// The real `@/ink`, with three spies the shape tool's pin test steers one call at a time.
vi.mock('@/ink', async (importOriginal) => {
  const actual = await importOriginal<typeof Ink>();
  return {
    ...actual,
    recognizeShape: vi.fn(actual.recognizeShape),
    shapeSamples: vi.fn(actual.shapeSamples),
    encodeStroke: vi.fn(actual.encodeStroke),
  };
});

const RUNS = { seed: INK_SEED, numRuns: 100 };
const MENU: ActionContext = { screen: 'editor', source: 'menu' };

// Wet dash frames read the dash kit (C6 split): install it, as the editor does.
beforeAll(async () => {
  expect(await loadDashKit()).not.toBeNull();
});

function reading(x: number, y: number, t: number, pressure = 0.5): PointerReading {
  return { x, y, t, pressure, tiltX: 0, tiltY: 0, twist: 0, buttons: 1, pointerType: 'pen' };
}

function pointer(samples: PointerReading[]): ToolPointer {
  const last = samples.at(-1) ?? reading(0, 0, 0);
  return {
    pointerId: 1,
    pointerType: 'pen',
    pageId: 'p1',
    at: { x: last.x, y: last.y },
    client: { x: last.x, y: last.y },
    samples,
    predicted: [],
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
): PointerReading[] {
  const out: PointerReading[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    out.push(reading(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, i * 10));
  }
  return out;
}

/** A rectangle traced from the middle of its right edge, as tools.test.ts draws one. */
function rectReadings(
  cx: number,
  cy: number,
  w: number,
  h: number,
  stepsPerSide = 12,
): PointerReading[] {
  const hw = w / 2;
  const hh = h / 2;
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
    const n = s === 0 || s === corners.length - 2 ? Math.floor(stepsPerSide / 2) : stepsPerSide;
    for (let i = s === 0 ? 0 : 1; i <= n; i++) {
      const u = i / n;
      out.push(reading(cx + a.x + (b.x - a.x) * u, cy + a.y + (b.y - a.y) * u, t));
      t += 10;
    }
  }
  return out;
}

/** Feeds every reading but the last; returns the last for `onPointerUp`. */
function feed(tool: Tool, pts: readonly PointerReading[]): PointerReading {
  const first = pts[0] ?? reading(0, 0, 0);
  tool.onPointerDown(pointer([first]));
  for (const pt of pts.slice(1)) tool.onPointerMove(pointer([pt]));
  return pts.at(-1) ?? first;
}

const STRINGS: EngineStrings = {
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

function memoryDevice(initial?: DeviceSettings['toolsState']) {
  let saved = initial;
  const device: DeviceSettings = {
    oneFingerMode: 'scroll',
    palm: {},
    hoverPreview: false,
    handedness: 'right',
    penSeen: false,
    markPenSeen: () => undefined,
    subscribe: () => () => undefined,
    edgeProtection: 'bottom',
    get toolsState() {
      return saved;
    },
    setToolsState(v) {
      saved = v;
    },
  };
  return device;
}

/** The engine tools installed on one open page, a trimmed copy of tools.test.ts's rig. */
async function createRig() {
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
  const opened = await pageDocs.opened('p1');
  if (!opened) throw new Error('page p1 did not open');
  const page = opened;
  const prefs = prefsOf(await docs.open('prefs'), kit.model);
  const actions = createActionRegistry();
  const registry = createToolRegistry();
  registry.register(BALLPOINT_ID, createBallpoint);
  registry.register(FOUNTAIN_ID, createFountain);
  registry.register(FINELINER_ID, createFineliner);
  registry.register(HIGHLIGHTER_ID, createHighlighter);
  registry.register(ERASER_ID, createEraser);
  registry.register(SHAPE_ID, createShapeTool);

  const strokeIndex = createStrokeIndex();
  page.observe(() => {
    const live = new Set(page.strokeIds());
    for (const e of strokeIndex.all()) if (!live.has(e.id)) strokeIndex.remove(e.id);
    for (const id of live) {
      const bytes = page.stroke(id);
      if (bytes) strokeIndex.upsert(id, bytes);
    }
  });

  const device = memoryDevice();
  let activeId: ToolId = BALLPOINT_ID;
  const wetDraws: { outline: Outline; paint: WetPaint }[] = [];
  const meta = (pageId: string | null): HistoryMeta => ({ pageId, camera: null, selection: null });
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
      if (id !== 'p1' || history.busy) return null;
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
    clear: () => undefined,
  };
  const overlay = { element: {} as HTMLElement, request: () => undefined };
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
    reducedMotion: true,
    subscribe: () => () => undefined,
  };
  const select = (id: ToolId): boolean => {
    if (registry.get(id) === undefined) return false;
    activeId = id;
    return true;
  };
  const install = installTools({
    tools: { ...registry, activeId: () => activeId, select },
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
    strings: STRINGS,
    status: { readOnly: () => false },
    emit: () => undefined,
    select,
    activeId: () => activeId,
  });
  if (!install) throw new Error('installTools returned null');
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
    haptic: () => undefined,
    strings: STRINGS,
    strokeEnd: { run: () => false },
    engine: {} as ToolContext['engine'],
    emitGesture: () => undefined,
    meta,
    readOnly: () => false,
  };
  return {
    clock,
    page,
    prefs,
    actions,
    history,
    device,
    install,
    wetDraws,
    makeTool: (factory: ToolFactory): Tool => factory(ctx),
    stored(): StrokeData[] {
      return page.strokeIds().map((id) => {
        const r = decodeStroke(page.stroke(id) ?? new Uint8Array());
        if (!r.ok) throw new Error('decode failed');
        return r.stroke;
      });
    },
    destroy() {
      install.destroy();
      void pageDocs.destroy();
      history.destroy();
    },
  };
}

/** One valid fit per kind (page pt, radians), as fill.test.ts uses. */
const FITS: readonly ShapeFit[] = [
  { kind: SHAPE_KIND.line, params: [10, 10, 110, 10] },
  { kind: SHAPE_KIND.polyline, params: [10, 10, 60, 40, 110, 10] },
  { kind: SHAPE_KIND.triangle, params: [10, 100, 60, 10, 110, 100] },
  { kind: SHAPE_KIND.rectangle, params: [60, 60, 100, 50, 0] },
  { kind: SHAPE_KIND.ellipse, params: [60, 60, 40, 25, 0.3] },
  { kind: SHAPE_KIND.polygon, params: [10, 10, 90, 10, 110, 60, 60, 100, 10, 60] },
];
const TOOLS: readonly ToolCode[] = [1, 2, 3, 4, 5, 6];

describe('Auto-fill on the shape tool', () => {
  it('stores exactly what canFill allows, for every kind and tools 1 to 6, only while Auto-fill is on', async () => {
    const actual = await vi.importActual<typeof Ink>('@/ink');
    const rig = await createRig();
    const captured: StrokeData[] = [];
    try {
      const shape = rig.makeTool(createShapeTool);
      for (const autoFill of [false, true]) {
        rig.install.settings.setShapeAutoFill?.(autoFill);
        for (const fit of FITS) {
          for (const tool of TOOLS) {
            // Steer one commit: the recogniser returns `fit`, the samples carry `tool`, and the stored stroke is
            // captured before encoding (tools 4 and 6 never reach the shape tool in the app).
            vi.mocked(recognizeShape).mockReturnValueOnce(fit);
            vi.mocked(shapeSamples).mockImplementationOnce((f, raw) => {
              const s = actual.shapeSamples(f, raw);
              return s === null ? null : { ...s, tool };
            });
            vi.mocked(encodeStroke).mockImplementationOnce((s) => {
              captured.push(s);
              return actual.encodeStroke({ ...s, tool: TOOL.ballpoint });
            });
            const last = feed(shape, lineReadings(20, 20, 140, 60, 6));
            shape.onPointerUp(pointer([last]));
            const s = captured.at(-1);
            expect(s?.shape?.kind).toBe(fit.kind);
            expect(s?.tool).toBe(tool);
            if (s === undefined) continue;
            const where = `kind ${String(fit.kind)} tool ${String(tool)} auto-fill ${String(autoFill)}`;
            expect(isFilled(s), where).toBe(autoFill && canFill(s));
            expect(s.style.filled === true, where).toBe(autoFill && canFill(s));
          }
        }
      }
      expect(captured).toHaveLength(2 * FITS.length * TOOLS.length);
    } finally {
      vi.mocked(recognizeShape).mockImplementation(actual.recognizeShape);
      vi.mocked(shapeSamples).mockImplementation(actual.shapeSamples);
      vi.mocked(encodeStroke).mockImplementation(actual.encodeStroke);
      rig.destroy();
    }
  });

  it('fills a drawn rectangle in one Undo step, never a line, and nothing once Auto-fill is off', async () => {
    const rig = await createRig();
    try {
      rig.install.settings.setPenType?.(FINELINER_ID);
      const shape = rig.makeTool(createShapeTool);
      rig.install.settings.setShapeAutoFill?.(true);

      shape.onPointerUp(pointer([feed(shape, rectReadings(200, 200, 160, 100))]));
      const [rect] = rig.stored();
      expect(rect?.shape?.kind).toBe(SHAPE_KIND.rectangle);
      expect(rect?.tool).toBe(TOOL.fineliner);
      expect(rect !== undefined && isFilled(rect)).toBe(true);
      // The shape tool commits once, so one Undo removes the filled shape.
      rig.history.undo();
      expect(rig.page.strokeIds()).toHaveLength(0);
      rig.history.redo();
      expect(rig.stored()[0]?.style.filled).toBe(true);
      rig.history.undo();

      shape.onPointerUp(pointer([feed(shape, lineReadings(20, 400, 220, 400))]));
      expect(rig.stored()[0]?.shape?.kind).toBe(SHAPE_KIND.line);
      expect(rig.stored()[0]?.style.filled).toBeUndefined();
      rig.history.undo();

      rig.install.settings.setShapeAutoFill?.(false);
      shape.onPointerUp(pointer([feed(shape, rectReadings(200, 200, 160, 100))]));
      expect(rig.stored()[0]?.shape?.kind).toBe(SHAPE_KIND.rectangle);
      expect(rig.stored()[0]?.style.filled).toBeUndefined();
    } finally {
      rig.destroy();
    }
  });
});

describe('Auto-fill on the pen hold-snap', () => {
  it('stores the snapped rectangle filled and dashed, shows the wet fill, and the first Undo restores raw ink', async () => {
    const rig = await createRig();
    try {
      rig.install.settings.setShapeAutoFill?.(true);
      rig.install.settings.setLineStyle?.(FINELINER_ID, 'dashed');
      const pen = rig.makeTool(createFineliner);
      const last = feed(pen, rectReadings(200, 200, 160, 100));
      rig.clock.advance(450);
      // The hold drew the fit with its fill and its dashes.
      const wet = rig.wetDraws.at(-1);
      expect(wet?.paint.fill).toBeDefined();
      expect(wet?.outline.contours.length ?? 0).toBeGreaterThan(1);
      pen.onPointerUp(pointer([last]));

      const id = rig.page.strokeIds()[0] ?? '';
      const [snapped] = rig.stored();
      expect(snapped?.shape?.kind).toBe(SHAPE_KIND.rectangle);
      expect(snapped !== undefined && isFilled(snapped)).toBe(true);
      expect(snapped !== undefined && lineStyleOf(snapped)).toBe('dashed');

      rig.history.undo();
      expect(rig.page.strokeIds()).toEqual([id]);
      const [raw] = rig.stored();
      expect(raw?.shape).toBeUndefined();
      expect(raw?.style.filled).toBeUndefined();
      expect(raw !== undefined && lineStyleOf(raw)).toBe('dashed');
      rig.history.undo();
      expect(rig.page.strokeIds()).toHaveLength(0);
    } finally {
      rig.destroy();
    }
  });

  it('leaves the snap unfilled while Auto-fill is off and a snapped line unfilled while it is on', async () => {
    const rig = await createRig();
    try {
      const pen = rig.makeTool(createFineliner);
      let last = feed(pen, rectReadings(200, 200, 160, 100));
      rig.clock.advance(450);
      expect(rig.wetDraws.at(-1)?.paint.fill).toBeUndefined();
      pen.onPointerUp(pointer([last]));
      expect(rig.stored()[0]?.shape?.kind).toBe(SHAPE_KIND.rectangle);
      expect(rig.stored()[0]?.style.filled).toBeUndefined();
      rig.history.undo();
      rig.history.undo();

      rig.install.settings.setShapeAutoFill?.(true);
      last = feed(pen, lineReadings(20, 40, 220, 42));
      rig.clock.advance(450);
      pen.onPointerUp(pointer([last]));
      expect(rig.stored()[0]?.shape?.kind).toBe(SHAPE_KIND.line);
      expect(rig.stored()[0]?.style.filled).toBeUndefined();
    } finally {
      rig.destroy();
    }
  });
});

describe('the Auto-fill and line style setters', () => {
  it('persist through tools.state and read back after a restart', async () => {
    const rig = await createRig();
    try {
      const settings = rig.install.settings;
      expect(settings.snapshot().shapeAutoFill).toBe(false);
      settings.setShapeAutoFill?.(true);
      settings.setPenType?.(FINELINER_ID);
      // The Shapes popover writes to the active pen.
      settings.setLineStyle?.(SHAPE_ID, 'dotted');
      settings.setLineStyle?.(BALLPOINT_ID, 'dashed');
      expect(settings.snapshot().shapeAutoFill).toBe(true);
      expect(settings.style(FINELINER_ID)).toMatchObject({ dashed: false, dotted: true });
      expect(settings.style(BALLPOINT_ID).dashed).toBe(true);
      expect(typeof rig.install.settings.flush).toBe('function');
      rig.install.settings.flush?.();

      const saved = rig.device.toolsState;
      expect(saved?.shapeAutoFill).toBe(true);
      const restarted = createToolSettings({ prefs: rig.prefs, device: memoryDevice(saved) });
      expect(restarted.snapshot().shapeAutoFill).toBe(true);
      expect(lineStyleOf({ tool: TOOL.fineliner, style: restarted.style(FINELINER_ID) })).toBe(
        'dotted',
      );
      expect(restarted.style(BALLPOINT_ID).dashed).toBe(true);
      restarted.destroy();
    } finally {
      rig.destroy();
    }
  });

  it('leave pens that draw solid alone and change nothing when the value is the same', async () => {
    const rig = await createRig();
    try {
      const settings = rig.install.settings;
      const before = settings.snapshot();
      settings.setLineStyle?.(FOUNTAIN_ID, 'dashed');
      settings.setLineStyle?.(HIGHLIGHTER_ID, 'dotted');
      settings.setLineStyle?.(BALLPOINT_ID, 'solid');
      settings.setShapeAutoFill?.(false);
      expect(settings.snapshot()).toBe(before);
      // The shape tool follows a solid-only pen too.
      settings.setPenType?.(FOUNTAIN_ID);
      settings.setLineStyle?.(SHAPE_ID, 'dotted');
      expect(settings.style(FOUNTAIN_ID).dotted).toBeUndefined();
      expect(settings.style(FOUNTAIN_ID).dashed).toBe(false);
    } finally {
      rig.destroy();
    }
  });

  it('setStyle keeps dotted through a width change, and a dashed patch clears it', async () => {
    const rig = await createRig();
    try {
      const settings = rig.install.settings;
      settings.setLineStyle?.(FINELINER_ID, 'dotted');
      settings.setStyle(FINELINER_ID, { width: 3 });
      expect(settings.style(FINELINER_ID)).toMatchObject({ width: 3, dashed: false, dotted: true });
      settings.setStyle(FINELINER_ID, { dashed: true });
      expect(settings.style(FINELINER_ID).dashed).toBe(true);
      expect(settings.style(FINELINER_ID).dotted).toBeUndefined();
    } finally {
      rig.destroy();
    }
  });
});

describe('parseToolsState keeps the C6a style rule', () => {
  const loose = fc.oneof(
    fc.constant(undefined),
    fc.boolean(),
    fc.constantFrom(0, 1, 'true', null, {}),
  );
  const PEN_IDS = ['ballpoint', 'fountain', 'fineliner', 'highlighter', 'pencil', 'shape'] as const;

  it('agrees with withLineStyle(withFill(base, filled === true), style) for any stored bits', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...PEN_IDS),
        loose,
        loose,
        loose,
        fc.double({ min: 0.5, max: 16, noNaN: true }),
        (id, filled, dotted, dashed, width) => {
          const raw = { color: '#191820FF', width, stabiliser: 0, filled, dotted, dashed };
          const parsed = parseToolsState({ styles: { [id]: raw } }).styles[id];
          const base = parseToolsState({
            styles: { [id]: { ...raw, filled: undefined, dotted: undefined } },
          }).styles[id];
          expect(base).toBeDefined();
          if (base === undefined) return;
          const lineStyle: LineStyle =
            dotted === true ? 'dotted' : base.dashed ? 'dashed' : 'solid';
          expect(parsed).toStrictEqual(withLineStyle(withFill(base, filled === true), lineStyle));
          // Never a stray false or non-boolean bit, and never dashed with dotted.
          expect(parsed?.filled === undefined || parsed.filled).toBe(true);
          expect(parsed?.dotted === undefined || parsed.dotted).toBe(true);
          expect(parsed?.dotted === true && parsed.dashed).toBe(false);
        },
      ),
      RUNS,
    );
  });

  it('reads shapeAutoFill as a boolean and falls back to off', () => {
    expect(parseToolsState({}).shapeAutoFill).toBe(false);
    expect(parseToolsState({ shapeAutoFill: true }).shapeAutoFill).toBe(true);
    expect(parseToolsState({ shapeAutoFill: 'yes' }).shapeAutoFill).toBe(false);
    expect(parseToolsState({ shapeAutoFill: 1 }).shapeAutoFill).toBe(false);
  });
});

describe('presets carry lineStyle', () => {
  const base = { color: '#191820FF', width: 2, stabiliser: 0 };

  it('parsePresets keeps dashed and dotted for the ballpoint and fineliner only', () => {
    const parsed = parsePresets([
      { id: 'a', order: 'a0', value: { ...base, tool: TOOL.ballpoint, lineStyle: 'dashed' } },
      { id: 'b', order: 'a1', value: { ...base, tool: TOOL.fineliner, lineStyle: 'dotted' } },
      { id: 'c', order: 'a2', value: { ...base, tool: TOOL.fountain, lineStyle: 'dashed' } },
      { id: 'd', order: 'a3', value: { ...base, tool: TOOL.fineliner, lineStyle: 'wavy' } },
      { id: 'e', order: 'a4', value: { ...base, tool: TOOL.ballpoint, lineStyle: 'solid' } },
    ]);
    expect(parsed.map((p) => p.lineStyle)).toEqual([
      'dashed',
      'dotted',
      undefined,
      undefined,
      undefined,
    ]);
    expect(parsed.map((p) => 'lineStyle' in p)).toEqual([true, true, false, false, false]);
  });

  it('keeps lineStyle through a rename and a reorder rewrite, applies it, and checks only the matching preset', async () => {
    const rig = await createRig();
    try {
      rig.prefs.setPreset('dash', { ...base, tool: TOOL.fineliner, lineStyle: 'dashed' });
      rig.prefs.setPreset('solid', { ...base, tool: TOOL.fineliner });
      // A rename and a reorder rewrite the stored fields, as ToolsOverlay.tsx and settings/index.tsx do.
      const stored = rig.install.settings.snapshot().presets?.[0];
      expect(stored?.lineStyle).toBe('dashed');
      if (stored === undefined) return;
      const value = {
        tool: stored.tool,
        color: stored.color,
        width: stored.width,
        stabiliser: stored.stabiliser,
        ...(stored.lineStyle !== undefined ? { lineStyle: stored.lineStyle } : {}),
      };
      rig.prefs.setPreset('dash', { ...value, name: 'Dashes' }, stored.order);
      expect(rig.install.settings.snapshot().presets?.[0]?.lineStyle).toBe('dashed');
      rig.prefs.setPreset('dash', { ...value, name: 'Dashes' }, 'a9');
      const presets = rig.install.settings.snapshot().presets ?? [];
      expect(presets.map((p) => [p.id, p.name, p.lineStyle])).toEqual([
        ['solid', undefined, undefined],
        ['dash', 'Dashes', 'dashed'],
      ]);

      const applySolid = rig.actions.get('preset.apply:1');
      const applyDash = rig.actions.get('preset.apply:2');
      expect(await rig.actions.invoke('preset.apply:2', MENU)).toBe(true);
      expect(rig.install.settings.style(FINELINER_ID).dashed).toBe(true);
      expect(applyDash?.checked?.(MENU)).toBe(true);
      expect(applySolid?.checked?.(MENU)).toBe(false);
      expect(await rig.actions.invoke('preset.apply:1', MENU)).toBe(true);
      expect(rig.install.settings.style(FINELINER_ID).dashed).toBe(false);
      expect(applySolid?.checked?.(MENU)).toBe(true);
      expect(applyDash?.checked?.(MENU)).toBe(false);
    } finally {
      rig.destroy();
    }
  });
});

// C6 review major 1 group 7: the eraser over fills and dashes, with the real eraser tool on the rig.
describe('[C6 item 14] the eraser on filled shapes and dashed strokes', () => {
  /** A filled, dashed fineliner rectangle round 200,300 (edges x 120…280, y 250…350). */
  function filledRect(): StrokeData {
    const raw = {
      algorithmVersion: 1,
      tool: TOOL.fineliner,
      style: { color: '#2E86C1FF', width: 3, stabiliser: 0, dashed: false, nibAngle: 'auto' },
      samples: {
        x: Float64Array.from([120, 280]),
        y: Float64Array.from([250, 350]),
        t: Float64Array.from([0, 16]),
      },
      createdAt: { ms: 1_700_000_000_000, counter: 0 },
      pressureMode: 'none',
    } satisfies StrokeData;
    const shaped = shapeSamples(
      { kind: SHAPE_KIND.rectangle, params: [200, 300, 160, 100, 0] },
      raw,
    );
    if (shaped === null) throw new Error('no rectangle');
    return { ...shaped, style: withLineStyle(withFill(shaped.style, true), 'dashed') };
  }

  /** Ballpoint ink along y = 500 from x 100 to 400, in `look`. */
  function inkLine(look: LineStyle): StrokeData {
    const xs = Array.from({ length: 31 }, (_, i) => 100 + 10 * i);
    const raw = {
      algorithmVersion: 1,
      tool: TOOL.ballpoint,
      style: { color: '#191820FF', width: 2, stabiliser: 0, dashed: false, nibAngle: 'auto' },
      samples: {
        x: Float64Array.from(xs),
        y: Float64Array.from(xs, () => 500),
        t: Float64Array.from(xs, (_, i) => i * 16),
      },
      createdAt: { ms: 1_700_000_000_100, counter: 0 },
      pressureMode: 'none',
    } satisfies StrokeData;
    return { ...raw, style: withLineStyle(raw.style, look) };
  }

  function erase(rig: Awaited<ReturnType<typeof createRig>>, pts: readonly PointerReading[]): void {
    const eraser = rig.makeTool(createEraser);
    eraser.onPointerUp(pointer([feed(eraser, pts)]));
  }

  it('a stroke-eraser pass inside a fill leaves the shape whole; a pass across its outline erases it', async () => {
    const rig = await createRig();
    try {
      const bytes = encodeStroke(filledRect());
      rig.page.setStroke('rect', bytes, 'seed');
      rig.install.settings.setEraser?.({ mode: 'stroke', highlighterOnly: false, size: 16 });

      // Corner to corner through the middle, at least 30 pt from every edge: the fill is not ink.
      erase(rig, lineReadings(170, 280, 230, 320));
      expect(rig.page.strokeIds()).toEqual(['rect']);
      expect(rig.page.stroke('rect')).toEqual(bytes);
      expect(rig.history.canUndo).toBe(false);

      // Across the top edge: the whole shape goes, fill and all, in one Undo step.
      erase(rig, lineReadings(200, 230, 200, 270));
      expect(rig.page.strokeIds()).toEqual([]);
      rig.history.undo();
      expect(rig.page.stroke('rect')).toEqual(bytes);
    } finally {
      rig.destroy();
    }
  });

  it('a precise-eraser pass inside a fill changes nothing', async () => {
    const rig = await createRig();
    try {
      const bytes = encodeStroke(filledRect());
      rig.page.setStroke('rect', bytes, 'seed');
      rig.install.settings.setEraser?.({ mode: 'precise', highlighterOnly: false, size: 16 });
      erase(rig, lineReadings(170, 280, 230, 320));
      expect(rig.page.strokeIds()).toEqual(['rect']);
      expect(rig.page.stroke('rect')).toEqual(bytes);
      expect(rig.history.canUndo).toBe(false);
    } finally {
      rig.destroy();
    }
  });

  it('precise-erasing a dashed or dotted stroke leaves pieces that keep the style and still draw it', async () => {
    const kit = dashKit();
    if (kit === null) throw new Error('dash kit not loaded');
    for (const look of ['dashed', 'dotted'] as const) {
      const rig = await createRig();
      try {
        const source = inkLine(look);
        rig.page.setStroke('ink', encodeStroke(source), 'seed');
        rig.install.settings.setEraser?.({ mode: 'precise', highlighterOnly: false, size: 16 });
        erase(rig, lineReadings(250, 470, 250, 530));

        const pieces = rig.stored();
        expect(rig.page.stroke('ink'), look).toBeNull();
        expect(pieces.length, look).toBeGreaterThanOrEqual(2);
        for (const piece of pieces) {
          expect(lineStyleOf(piece), look).toBe(look);
          expect(piece.style.dashed, look).toBe(look === 'dashed');
          expect(piece.tool).toBe(TOOL.ballpoint);
          // Each piece still breaks into several marks of its own, not one solid outline.
          const marks = kit.styledOutline(piece);
          const solid = kit.styledOutline({ ...piece, style: withLineStyle(piece.style, 'solid') });
          expect(marks.contours.length, look).toBeGreaterThan(solid.contours.length + 1);
        }
        // One Undo step brings back the original record.
        rig.history.undo();
        expect(rig.page.stroke('ink')).toEqual(encodeStroke(source));
      } finally {
        rig.destroy();
      }
    }
  });
});

// Resets the module graph: keep this block last.
describe('[C6 split] the pen hold-snap before the dash kit loads', () => {
  it('draws the morph solid until the kit lands and dashed after; the stored stroke keeps its dashes either way', async () => {
    // Fresh engine modules, as when the editor opens: the dash kit is not in until this test loads it. The cached
    // `@/ink` mock above survives `resetModules`, so the fresh graph takes the real module.
    vi.doUnmock('@/ink');
    vi.resetModules();
    const ink = await import('@/ink');
    const { createFineliner: freshFineliner } = await import('./pen');
    expect(dashKit()).not.toBeNull();
    expect(ink.dashKit()).toBeNull();
    const rig = await createRig();
    try {
      rig.install.settings.setLineStyle?.(FINELINER_ID, 'dashed');
      const pen = rig.makeTool(freshFineliner);
      const holdSnap = (): { wet: Outline; stored: StrokeData } => {
        const last = feed(pen, rectReadings(200, 200, 160, 100));
        rig.clock.advance(450);
        const wet = rig.wetDraws.at(-1)?.outline;
        pen.onPointerUp(pointer([last]));
        const [stored] = rig.stored();
        if (wet === undefined || stored === undefined) throw new Error('no hold-snap');
        return { wet, stored };
      };

      const before = holdSnap();
      expect(before.stored.shape?.kind).toBe(SHAPE_KIND.rectangle);
      expect(lineStyleOf(before.stored)).toBe('dashed');
      expect(before.wet.contours.length).toBe(ink.outlineStroke(before.stored).contours.length);
      rig.history.undo();
      rig.history.undo();
      expect(rig.page.strokeIds()).toHaveLength(0);

      expect(await ink.loadDashKit()).not.toBeNull();
      const after = holdSnap();
      expect(after.stored.shape?.kind).toBe(SHAPE_KIND.rectangle);
      expect(lineStyleOf(after.stored)).toBe('dashed');
      expect(after.wet.contours.length).toBeGreaterThan(
        ink.outlineStroke(after.stored).contours.length + 1,
      );
    } finally {
      rig.destroy();
    }
  });
});
