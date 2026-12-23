// @vitest-environment jsdom
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOutlineBuilder, TOOL, type OutlineBuilder } from '@/ink';
import { createEmitter } from '@/lib/emitter';
import type { Rect } from '@/lib/pure/geometry';
import { createScheduler, type Task } from '@/lib/scheduler';
import { notebookDocId, notebookOf, prefsOf } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { createFakeClock, createManualFrames } from '@/test/data';
import { createRecordingContext } from '@/test/recordingContext';
import { createActionRegistry } from '../actions';
import { createCameraModel } from '../camera/camera';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { computeLayout } from '../layout/layout';
import {
  createBackgroundRegistry,
  createEngineExtensionRegistry,
  createItemKindRegistry,
  createStrokeFilterRegistry,
  createToolRegistry,
} from '../registries';
import { createCanvasPool, type PoolCanvasElement } from '../render/pool';
import type { TileRenderer, TileSource } from '../render/tileRenderer';
import { createTileManager, type TileLayer, type TilePageHost } from '../render/tiles';
import type { EngineDeps, PageRecord, ToolFactory, ToolPointer } from '../types';
import { DEFAULT_TOOL_ID } from './defaults';
import { createEngine, engineRuntime } from './engine';

vi.mock(import('../tools'), async (importOriginal) => ({
  ...(await importOriginal()),
  installTools: vi.fn(() => null),
}));
vi.mock(import('../selection'), async (importOriginal) => ({
  ...(await importOriginal()),
  installSelection: vi.fn(() => null),
}));
vi.mock(import('../gestures'), async (importOriginal) => ({
  ...(await importOriginal()),
  installGestures: vi.fn(() => null),
}));

const originalDpr = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  if (originalDpr) {
    Object.defineProperty(window, 'devicePixelRatio', originalDpr);
  } else {
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
  }
});

const VIEWPORTS = [
  { width: 1180, height: 820, dpr: 2, label: '1180x820@2x' },
  { width: 820, height: 1180, dpr: 2, label: '820x1180@2x' },
  { width: 1366, height: 1024, dpr: 2, label: '1366x1024@2x' },
  { width: 1024, height: 768, dpr: 2, label: '1024x768@2x' },
  { width: 744, height: 1133, dpr: 2, label: '744x1133@2x' },
  { width: 1180, height: 820, dpr: 1, label: '1180x820@1x' },
] as const;

const PAGE_SIZES = [
  { name: 'Letter', size: { w: 612, h: 792 } },
  { name: 'A4', size: { w: 595, h: 842 } },
] as const;

const ZOOMS = ['fit', 1.37, 2.4142] as const;

const wetPen: ToolFactory = (ctx) => {
  const contacts = new Map<number, { readonly pageId: string; readonly builder: OutlineBuilder }>();
  const draw = (pageId: string, builder: OutlineBuilder, p: ToolPointer) => {
    const { color } = ctx.settings.style(DEFAULT_TOOL_ID);
    ctx.wet.draw(pageId, builder.peek(p.predicted), { color, tool: TOOL.ballpoint }, null);
  };
  return {
    onPointerDown(p) {
      const builder = createOutlineBuilder({
        tool: TOOL.ballpoint,
        style: ctx.settings.style(DEFAULT_TOOL_ID),
        pointerType: p.pointerType,
        twistSeen: p.twistSeen,
      });
      contacts.set(p.pointerId, { pageId: p.pageId, builder });
      builder.push(p.samples);
      draw(p.pageId, builder, p);
    },
    onPointerMove(p) {
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      c.builder.push(p.samples);
      draw(c.pageId, c.builder, p);
    },
    onPointerUp(p) {
      contacts.delete(p.pointerId);
      ctx.wet.clear();
    },
    onPointerCancel(p) {
      contacts.delete(p.pointerId);
      ctx.wet.clear();
    },
    cursor: () => ({ css: 'crosshair' }),
    deactivate() {
      contacts.clear();
      ctx.wet.clear();
    },
  };
};

interface FakeCanvas extends PoolCanvasElement {
  readonly serial: number;
}

describe('HF2: exact float64 tile alignment (camera + layout + tile manager)', () => {
  for (const vp of VIEWPORTS) {
    for (const ps of PAGE_SIZES) {
      it(`${vp.label} on ${ps.name}: settled scale === zoom*dpr and every tile aligns within 1e-6 device px`, () => {
        const pageRecord: PageRecord = {
          id: 'p1',
          order: 'a',
          size: ps.size,
          template: null,
          paper: 'white',
          bookmarked: false,
          createdAt: { ms: 1, counter: 0 },
        };
        const layout = computeLayout([pageRecord]);
        const page = layout.get('p1');
        if (!page) throw new Error('Missing laid-out page');

        const camera = createCameraModel();
        camera.setExtent(layout);
        camera.setViewport({ width: vp.width, height: vp.height, dpr: vp.dpr });

        let serial = 0;
        const pool = createCanvasPool<FakeCanvas>({
          createCanvas: () => ({
            serial: serial++,
            width: 0,
            height: 0,
            getContext: () => ({}) as CanvasRenderingContext2D,
          }),
        });
        const tasks: Task[] = [];
        const placed = new Map<FakeCanvas, { layer: TileLayer; rect: Rect }>();
        const host: TilePageHost<FakeCanvas> = {
          place: (canvas, layer, rect) => placed.set(canvas, { layer, rect }),
          remove: (canvas) => placed.delete(canvas),
        };
        const renderer: TileRenderer = {
          renderBase: () => 'done',
          renderInk: () => undefined,
          appendInk: () => undefined,
          destroy: () => undefined,
        };
        const src: TileSource = {
          pageId: 'p1',
          page: pageRecord,
          tone: 'light',
          background: null,
          strokes: () => [],
          path: () => null,
          canvasItems: () => [],
          itemEnv: null,
          isExcluded: () => false,
        };
        const tiles = createTileManager<FakeCanvas>({
          pool,
          renderer,
          scheduler: {
            enqueue: (task) => {
              tasks.push(task);
              return new Promise<void>(() => undefined);
            },
          },
          source: () => src,
          host: () => host,
        });

        const drain = () => {
          let guard = 0;
          while (tasks.length > 0 && guard++ < 1000) {
            const task = tasks[0];
            if (!task) break;
            if (!task.run({ timeRemaining: () => 8 })) tasks.shift();
          }
        };

        for (const targetZoom of ZOOMS) {
          if (targetZoom === 'fit') camera.fitWidth();
          else camera.setZoom(targetZoom);

          const zoom = camera.view().zoom;
          const expectedScale = zoom * vp.dpr;
          const { x: tx, y: ty } = camera.translatePx();

          tiles.update({
            zoom,
            dpr: vp.dpr,
            settled: true,
            pages: [
              {
                pageId: 'p1',
                size: { w: page.rect.w, h: page.rect.h },
                origin: { x: page.rect.x, y: page.rect.y },
                visible: { x: 0, y: 0, w: page.rect.w, h: page.rect.h },
                margin: null,
              },
            ],
          });
          drain();

          expect(tiles.scale()).toBeCloseTo(expectedScale, 12);
          expect(placed.size).toBeGreaterThan(0);

          for (const [canvas, { rect }] of placed) {
            const devLeft = (tx + (page.rect.x + rect.x) * zoom) * vp.dpr;
            const devTop = (ty + (page.rect.y + rect.y) * zoom) * vp.dpr;
            const devWidth = rect.w * zoom * vp.dpr;
            const devHeight = rect.h * zoom * vp.dpr;

            expect(Math.abs(devLeft - Math.round(devLeft))).toBeLessThan(1e-6);
            expect(Math.abs(devTop - Math.round(devTop))).toBeLessThan(1e-6);
            expect(Math.abs(devWidth - canvas.width)).toBeLessThan(1e-6);
            expect(Math.abs(devHeight - canvas.height)).toBeLessThan(1e-6);
          }

          // Also verify fractional pan keeps every tile aligned to whole device pixels.
          camera.panBy(17.3, 29.7);
          const { x: ptx, y: pty } = camera.translatePx();
          for (const [, { rect }] of placed) {
            const devLeft = (ptx + (page.rect.x + rect.x) * zoom) * vp.dpr;
            const devTop = (pty + (page.rect.y + rect.y) * zoom) * vp.dpr;
            expect(Math.abs(devLeft - Math.round(devLeft))).toBeLessThan(1e-6);
            expect(Math.abs(devTop - Math.round(devTop))).toBeLessThan(1e-6);
          }
        }

        tiles.destroy();
      });
    }
  }
});

async function mountEngine(
  vp: { readonly width: number; readonly height: number; readonly dpr: number },
  pageSize: { readonly w: number; readonly h: number },
) {
  Object.defineProperty(window, 'devicePixelRatio', { value: vp.dpr, configurable: true });
  const clock = createFakeClock();
  const frames = createManualFrames();
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, clock);
  const notebookId = 'align-nb';
  const nbDocId = notebookDocId(notebookId);
  const doc = await docs.open(nbDocId);
  const notebook = notebookOf(doc, kit.model);
  const page = notebook.pages.create({ id: 'p1', size: pageSize });
  docs.release(nbDocId);

  const container = document.createElement('div');
  document.body.append(container);

  const wetRecorder = createRecordingContext();
  const tileRecorder = createRecordingContext();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return (this.classList.contains('wet')
      ? wetRecorder
      : tileRecorder) as unknown as CanvasRenderingContext2D;
  });

  const tools = createToolRegistry();
  tools.register(DEFAULT_TOOL_ID, wetPen);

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
    announce: vi.fn(),
    device: {
      oneFingerMode: 'scroll',
      palm: {},
      hoverPreview: true,
      handedness: 'right',
      penSeen: false,
      markPenSeen: vi.fn(),
      subscribe: () => createEmitter().subscribe(() => undefined),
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
      pageLabel: (index, total) => `${String(index)} / ${String(total)}`,
      undoAnnounce: (label) => `Undid ${label}`,
      redoAnnounce: (label) => `Redid ${label}`,
      historyTyping: 'typing',
      pen: 'Pen',
      fountain: 'Fountain',
      fineliner: 'Fineliner',
      highlighter: 'Highlighter',
      eraser: 'Eraser',
      shapes: 'Shapes',
      previousTool: 'Previous',
      toggleEraser: 'Eraser',
      widthDecrease: 'Thinner',
      widthIncrease: 'Thicker',
      nextPreset: 'Next',
      clearPage: 'Clear',
      eraseLabel: 'Erase',
      shapeLabel: 'Shape',
      applyPreset: (n) => `Preset ${String(n)}`,
    },
  };

  let nextFrame = 0;
  const engineFrames = new Map<number, () => void>();
  const engine = createEngine(deps, {
    frames: {
      request(cb) {
        const id = ++nextFrame;
        const unsubscribe = frames.request(() => {
          engineFrames.delete(id);
          cb(clock.monotonic());
        });
        engineFrames.set(id, unsubscribe);
        return id;
      },
      cancel(id) {
        engineFrames.get(id)?.();
        engineFrames.delete(id);
      },
    },
    measure: () => ({ left: 0, top: 0, width: vp.width, height: vp.height }),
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

  function settleView(): void {
    frames.flushAll();
    clock.advance(200);
    frames.flushAll();
  }

  return { engine, container, page, clock, wetRecorder, tileRecorder, settleView };
}

function parseTranslatePx(transform: string): { readonly x: number; readonly y: number } {
  const m = /translate\(\s*([^,)]+)px(?:\s*,\s*([^)]+)px)?\s*\)/.exec(transform.trim());
  if (!m) throw new Error(`Unexpected translate transform: ${transform}`);
  return {
    x: Number.parseFloat(m[1] ?? '0'),
    y: m[2] !== undefined ? Number.parseFloat(m[2]) : 0,
  };
}

function parseTilePlacement(canvas: HTMLCanvasElement): {
  readonly x: number;
  readonly y: number;
  readonly sx: number;
  readonly sy: number;
} {
  const t = canvas.style.transform.trim();
  if (t !== '') {
    const pos = parseTranslatePx(t);
    const sm = /scale\(\s*([^,)]+)(?:\s*,\s*([^)]+))?\s*\)/.exec(t);
    if (!sm) throw new Error(`Unexpected tile scale transform: ${t}`);
    const sx = Number.parseFloat(sm[1] ?? '1');
    const sy = sm[2] !== undefined ? Number.parseFloat(sm[2]) : sx;
    return { x: pos.x, y: pos.y, sx, sy };
  }
  const w = Number.parseFloat(canvas.style.width);
  const h = Number.parseFloat(canvas.style.height);
  return {
    x: Number.parseFloat(canvas.style.left),
    y: Number.parseFloat(canvas.style.top),
    sx: canvas.width > 0 ? w / canvas.width : 1,
    sy: canvas.height > 0 ? h / canvas.height : 1,
  };
}

describe('HF2: engine settled tiles and wet placement match exact scale and snapped tile origin', () => {
  for (const vp of VIEWPORTS) {
    for (const ps of PAGE_SIZES) {
      it(`${vp.label} on ${ps.name}: settled tiles render at zoom*dpr and wet placement matches placed tile origin`, async () => {
        const ctx = await mountEngine(vp, ps.size);
        const runtime = engineRuntime(ctx.engine);
        if (!runtime) throw new Error('Missing engine runtime');
        const router = runtime.router();
        if (!router) throw new Error('Missing router');

        try {
          for (const targetZoom of ZOOMS) {
            const tileCallsBefore = ctx.tileRecorder.calls('setTransform').length;
            if (targetZoom === 'fit') runtime.camera.fitWidth();
            else runtime.camera.setZoom(targetZoom);
            ctx.settleView();

            const zoom = runtime.camera.zoom();
            const expectedScale = zoom * vp.dpr;
            const pageRect = runtime.pages.bounds(ctx.page.id);
            if (!pageRect) throw new Error('Missing page bounds');

            // F3: assert the real engine's tile renderer used exact zoom * dpr (catches mutant m1).
            const tileTransforms = ctx.tileRecorder
              .calls('setTransform')
              .slice(tileCallsBefore)
              .map((c) => c.args as number[])
              .filter((args) => args[0] !== 1 || args[3] !== 1 || args[4] !== 0 || args[5] !== 0);
            // The coarse zoom-out layer renders after them, at its own scale.
            if (tileTransforms.length > 0) {
              const exact = (v: number | undefined): boolean =>
                Math.abs((v ?? 0) - expectedScale) < 5e-10;
              expect(tileTransforms.some(([ta, , , td]) => exact(ta) && exact(td))).toBe(true);
            }

            // Read the actual placed tiles from the engine's DOM (no formula recomputation).
            const worldEl = ctx.container.querySelector<HTMLElement>('.world');
            if (!worldEl) throw new Error('Missing .world');
            const { x: tx, y: ty } = parseTranslatePx(worldEl.style.transform);

            const tiles = [...ctx.container.querySelectorAll<HTMLCanvasElement>('canvas.tile')];
            expect(tiles.length).toBeGreaterThan(0);

            let minTileLeftDev = Infinity;
            let minTileTopDev = Infinity;
            for (const tile of tiles) {
              const p = parseTilePlacement(tile);
              // F3: each tile canvas's CSS scale matches 1 / (zoom * dpr).
              expect(1 / p.sx).toBeCloseTo(expectedScale, 4);
              expect(1 / p.sy).toBeCloseTo(expectedScale, 4);

              const devLeft = (tx + (pageRect.x + p.x) * zoom) * vp.dpr;
              const devTop = (ty + (pageRect.y + p.y) * zoom) * vp.dpr;
              if (devLeft < minTileLeftDev) minTileLeftDev = devLeft;
              if (devTop < minTileTopDev) minTileTopDev = devTop;
            }
            expect(Math.abs(minTileLeftDev - Math.round(minTileLeftDev))).toBeLessThan(1e-3);
            expect(Math.abs(minTileTopDev - Math.round(minTileTopDev))).toBeLessThan(1e-3);

            // F4: compare wet layer transform directly against the placed tile (0, 0) origin (catches mutant m3).
            const beforeCalls = ctx.wetRecorder.calls('setTransform').length;
            const client = runtime.camera.toClient(ctx.page.id, { x: 80, y: 80 });
            if (!client) throw new Error('Missing client point');
            const sample = {
              x: client.x,
              y: client.y,
              t: ctx.clock.monotonic(),
              buttons: 1,
              pressure: 0.5,
              tiltX: 0,
              tiltY: 0,
              twist: 0,
            };
            router.inject({
              ...sample,
              kind: 'down',
              pointerType: 'pen',
              pointerId: 1,
              button: 0,
              width: 1,
              height: 1,
              shiftKey: false,
              altKey: false,
              samples: [sample],
              predicted: [],
            });
            router.inject({
              ...sample,
              kind: 'up',
              buttons: 0,
              pointerType: 'pen',
              pointerId: 1,
              button: 0,
              width: 1,
              height: 1,
              shiftKey: false,
              altKey: false,
              samples: [{ ...sample, buttons: 0 }],
              predicted: [],
            });

            const wetTransforms = ctx.wetRecorder
              .calls('setTransform')
              .slice(beforeCalls)
              .map((c) => c.args as number[])
              .filter((args) => args[0] !== 1 || args[3] !== 1 || args[4] !== 0 || args[5] !== 0);
            expect(wetTransforms.length).toBeGreaterThan(0);
            const [a, , , d, e, f] = wetTransforms[wetTransforms.length - 1] ?? [];
            expect(a).toBeCloseTo(expectedScale, 9);
            expect(d).toBeCloseTo(expectedScale, 9);
            expect(Math.abs((e ?? Number.NaN) - Math.round(e ?? Number.NaN))).toBeLessThan(1e-6);
            expect(Math.abs((f ?? Number.NaN) - Math.round(f ?? Number.NaN))).toBeLessThan(1e-6);
            expect(Math.abs((e ?? Number.NaN) - minTileLeftDev)).toBeLessThan(1e-3);
            expect(Math.abs((f ?? Number.NaN) - minTileTopDev)).toBeLessThan(1e-3);
          }
        } finally {
          await ctx.engine.destroy();
        }
      });
    }
  }
});
