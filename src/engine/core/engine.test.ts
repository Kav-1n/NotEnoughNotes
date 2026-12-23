// @vitest-environment jsdom
import fc from 'fast-check';
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createOutlineBuilder,
  encodeStroke,
  OUTLINE_FILL_RULE,
  strokeBounds,
  TOOL,
  type OutlineBuilder,
} from '@/ink';
import { createEmitter } from '@/lib/emitter';
import { createScheduler } from '@/lib/scheduler';
import { notebookDocId, notebookOf, pageDocId, pageOf, prefsOf } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { createFakeClock, createManualFrames } from '@/test/data';
import { makeStroke } from '@/test/ink/fixtures';
import { createRecordingContext } from '@/test/recordingContext';
import { createActionRegistry } from '../actions';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { installGestures } from '../gestures';
import type { RawPointerKind, Router } from '../input/router';
import { OPEN_RETRY_MS } from '../layout/docs';
import {
  createBackgroundRegistry,
  createEngineExtensionRegistry,
  createItemKindRegistry,
  createStrokeFilterRegistry,
  createToolRegistry,
} from '../registries';
import { SCRATCH_SIDE_PX } from '../render/highlighterScratch';
import { installSelection } from '../selection';
import { installTools } from '../tools';
import type {
  Engine,
  EngineDeps,
  EngineExtensionContext,
  FlatPainter,
  ItemKind,
  Point,
  SelectionApi,
  ToolFactory,
  ToolId,
  ToolPointer,
  ToolRegistry,
  Unsubscribe,
} from '../types';
import { createDefaultToolSettings, DEFAULT_TOOL_ID, emptySelection } from './defaults';
import { createEngine, engineRuntime, type EngineHost } from './engine';

// Stand-ins for the B3, B3s and B12 installs. Like B1b's stubs they install nothing, so the core tests never run a
// tool, selection or gesture implementation (their owners may not edit this file); a test replaces one with
// `mockImplementationOnce` and reads the env the engine hands it.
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

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/**
 * A small pen registered as the default tool (B1b-fix ruling 1.6), so no core test imports a shipped tool: wet ink
 * from the outline builder on every move, one stroke through the stroke-end filters and `pages.edit` on lift.
 */
const fixturePen: ToolFactory = (ctx) => {
  const contacts = new Map<number, { readonly pageId: string; readonly builder: OutlineBuilder }>();
  const draw = (pageId: string, builder: OutlineBuilder, p: ToolPointer) => {
    const { color } = ctx.settings.style(DEFAULT_TOOL_ID);
    const paint = { color, tool: TOOL.ballpoint };
    ctx.wet.draw(pageId, builder.peek(p.predicted), paint, builder.dirtyBounds());
  };
  const drop = (pointerId: number) => {
    contacts.delete(pointerId);
    if (contacts.size === 0) ctx.wet.clear();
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
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      c.builder.push(p.samples);
      try {
        if (c.builder.sampleCount === 0 || ctx.readOnly()) return;
        const { stroke } = c.builder.finish({ createdAt: ctx.hlc.now() });
        const bounds = strokeBounds(stroke);
        if (ctx.strokeEnd.run({ pageId: c.pageId, toolId: DEFAULT_TOOL_ID, data: stroke, bounds }))
          return;
        ctx.pages.edit(c.pageId, ctx.strings.strokeLabel, (page) => {
          page.setStroke(ctx.ids.newId(), encodeStroke(stroke), 'local');
        });
      } finally {
        drop(p.pointerId);
      }
    },
    onPointerCancel(p) {
      drop(p.pointerId);
    },
    cursor: () => ({ css: 'crosshair' }),
    deactivate() {
      contacts.clear();
      ctx.wet.clear();
    },
  };
};

/** A registry whose methods read `this`, as a class instance's do: the engine must call them on the registry. */
class ClassToolRegistry implements ToolRegistry {
  private readonly inner = createToolRegistry();
  register(id: ToolId, factory: ToolFactory): Unsubscribe {
    return this.inner.register(id, factory);
  }
  ids(): ToolId[] {
    return this.inner.ids();
  }
  get(id: ToolId): ToolFactory | undefined {
    return this.inner.get(id);
  }
  subscribe(cb: () => void): Unsubscribe {
    return this.inner.subscribe(cb);
  }
}

interface SetupOptions {
  /** Registers `fixturePen` as the default tool (default `true`). */
  readonly fixture?: boolean;
  /** The tool registry (default `createToolRegistry()`). */
  readonly tools?: ToolRegistry;
}

async function setup(options: SetupOptions = {}) {
  const clock = createFakeClock();
  const frames = createManualFrames();
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, clock);
  const notebookId = 'test-notebook';
  const id = notebookDocId(notebookId);
  const doc = await docs.open(id);
  const notebook = notebookOf(doc, kit.model);
  const page = notebook.pages.create({ id: 'test-page' });
  docs.release(id);
  const container = document.createElement('div');
  document.body.append(container);
  const bridge = createFakeBridge();
  const announce = vi.fn();
  const deviceChanged = createEmitter();
  let edge: EngineDeps['device']['edgeProtection'] = 'bottom';
  const recorder = createRecordingContext();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    recorder as unknown as CanvasRenderingContext2D,
  );
  const tools = options.tools ?? createToolRegistry();
  if (options.fixture !== false) tools.register(DEFAULT_TOOL_ID, fixturePen);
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
    extensions: createEngineExtensionRegistry(),
    strokeFilters: createStrokeFilterRegistry(),
    actions: createActionRegistry(),
    announce,
    device: {
      oneFingerMode: 'scroll',
      palm: {},
      hoverPreview: true,
      handedness: 'right',
      penSeen: false,
      markPenSeen: vi.fn(),
      subscribe: (cb) => deviceChanged.subscribe(cb),
      get edgeProtection() {
        return edge;
      },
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
  const make = (extra: Pick<EngineHost, 'createCanvas'> = {}) =>
    createEngine(deps, {
      ...extra,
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
      measure: () => ({ left: 20, top: 30, width: 600, height: 800 }),
      makePath: () => ({
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        closePath: vi.fn(),
        quadraticCurveTo: vi.fn(),
      }),
    });
  async function mount(engine: ReturnType<typeof make>) {
    const ready = engine.mount();
    for (let i = 0; i < 12; i += 1) {
      await Promise.resolve();
      frames.step();
    }
    await ready;
  }
  return {
    deps,
    docs,
    kit,
    clock,
    id,
    notebook,
    page,
    make,
    mount,
    recorder,
    frames,
    bridge,
    announce,
    setEdge(next: typeof edge) {
      edge = next;
      deviceChanged.emit();
    },
  };
}

interface PathMock {
  readonly moveTo: { readonly mock: { readonly calls: unknown[] } };
  readonly quadraticCurveTo: { readonly mock: { readonly calls: unknown[] } };
}

function drawPointer(router: Router, point: Point) {
  return (kind: RawPointerKind, t: number, offset: number, buttons: number): void => {
    const sample = {
      x: point.x + offset,
      y: point.y + offset,
      t,
      buttons,
      pressure: 0.5,
      tiltX: 0,
      tiltY: 0,
      twist: 0,
    };
    router.inject({
      ...sample,
      kind,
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
  };
}

/** Lets document opens and their callbacks settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

describe('engine integration', () => {
  it('mounts immutable snapshots, maps coordinates, and releases documents and actions on destroy', async () => {
    const s = await setup();
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    if (!runtime) throw new Error('Missing engine runtime');
    const point = runtime.camera.toClient(s.page.id, { x: 42, y: 51 });
    if (!point) throw new Error('Missing page position');
    const mapped = runtime.pages.pageAt(point);
    expect(mapped?.pageId).toBe(s.page.id);
    expect(mapped?.at.x).toBeCloseTo(42, 5);
    expect(mapped?.at.y).toBeCloseTo(51, 5);
    expect(runtime.pages.page(s.page.id)?.meta()).toBeNull();
    expect(runtime.tileBytes()).toBeGreaterThan(0);
    expect(engine.getSnapshot('status')).toMatchObject({ mounted: true, localEditCount: 0 });
    expect(engine.getSnapshot('page')).toBe(engine.getSnapshot('page'));
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 500 }), fc.integer({ min: 1, max: 700 }), (x, y) => {
        const client = runtime.camera.toClient(s.page.id, { x, y });
        if (!client) return false;
        const hit = runtime.pages.pageAt(client);
        return (
          hit?.pageId === s.page.id &&
          Math.abs(hit.at.x - x) < 0.01 &&
          Math.abs(hit.at.y - y) < 0.01
        );
      }),
    );
    s.setEdge('all');
    expect(s.bridge.edgeDeferrals).toEqual(['bottom', 'all']);
    await engine.destroy();
    await engine.destroy();
    expect(s.bridge.edgeDeferrals).toEqual(['bottom', 'all', 'none']);
    expect(runtime.router()?.liveTokens).toBe(0);
    expect(runtime.tileBytes()).toBe(0);
    expect(s.deps.actions.list()).toHaveLength(0);
    expect(s.docs.refCount(s.id)).toBe(0);
    expect(s.docs.refCount(pageDocId(s.page.id))).toBe(0);
    expect(s.deps.container.childElementCount).toBe(0);
  });

  it('destroy frees the highlighter scratch and every pooled canvas (ruling 12)', async () => {
    const s = await setup();
    const made: HTMLCanvasElement[] = [];
    const engine = s.make({
      createCanvas: () => {
        const canvas = document.createElement('canvas');
        made.push(canvas);
        return canvas;
      },
    });
    // A highlighter stroke makes the tile renderer allocate its 512 × 512 scratch canvas.
    const doc = await s.docs.open(pageDocId(s.page.id));
    pageOf(doc, s.kit.model).setStroke(
      'marked',
      encodeStroke(makeStroke({ x: [10, 90], y: [60, 60], tool: TOOL.highlighter })),
    );
    s.docs.release(pageDocId(s.page.id));
    await s.mount(engine);
    s.frames.flushAll();
    expect(made.some((c) => c.width === SCRATCH_SIDE_PX && c.height === SCRATCH_SIDE_PX)).toBe(
      true,
    );
    await engine.destroy();
    expect(made.filter((c) => c.width !== 0 || c.height !== 0)).toEqual([]);
  });

  it('pans once for two reveals of an on-screen rect within one frame', async () => {
    const s = await setup();
    const engine = s.make();
    await s.mount(engine);
    s.frames.flushAll();
    const camera = engineRuntime(engine)?.camera;
    if (!camera) throw new Error('Engine did not start');
    // The viewport spans y 30 to 830, so this rect is 70 px below it.
    const rect = { x: 100, y: 880, w: 1, h: 20 };
    const before = camera.state().topPt;
    camera.reveal(rect, { measuredOnScreen: true });
    const once = camera.state().topPt;
    expect(once).toBeGreaterThan(before);
    camera.reveal(rect, { measuredOnScreen: true });
    expect(camera.state().topPt).toBe(once);
    // After a frame the same numbers are a new measurement, so they pan again.
    s.frames.flushAll();
    camera.reveal(rect, { measuredOnScreen: true });
    expect(camera.state().topPt).toBeGreaterThan(once);
    await engine.destroy();
  });

  it('commits one stroke, undoes and redoes it, and refuses a read-only edit', async () => {
    const s = await setup();
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    const router = runtime?.router();
    const point = runtime?.camera.toClient(s.page.id, { x: 42, y: 51 });
    if (!runtime || !router || !point) throw new Error('Engine did not start');
    const event = drawPointer(router, point);
    event('down', 0, 0, 1);
    event('move', 20, 10, 1);
    expect(s.recorder.calls('fill').at(-1)?.args[1]).toBe(OUTLINE_FILL_RULE);
    const callsBeforeUp = s.recorder.calls('fill').length;
    const wetPath = s.recorder.calls('fill').at(-1)?.args[0] as PathMock;
    event('up', 20, 10, 0);
    expect(s.recorder.calls('fill').length).toBeGreaterThan(callsBeforeUp);
    const committedPath = s.recorder.calls('fill').at(-1)?.args[0] as PathMock;
    // E1: the committed stroke is drawn with the same outline as its wet preview.
    expect(committedPath.moveTo.mock.calls).toEqual(wetPath.moveTo.mock.calls);
    expect(committedPath.quadraticCurveTo.mock.calls).toEqual(wetPath.quadraticCurveTo.mock.calls);
    expect(s.recorder.calls('fill').at(-1)?.args[1]).toBe(OUTLINE_FILL_RULE);
    const page = runtime.pages.page(s.page.id);
    expect(page?.strokeIds()).toHaveLength(1);
    expect(engine.getSnapshot('history').canUndo).toBe(true);
    const strokeId = page?.strokeIds()[0];
    if (!strokeId) throw new Error('Stroke did not commit');
    const first = runtime.pages.excludeFromTiles(s.page.id, [strokeId]);
    const second = runtime.pages.excludeFromTiles(s.page.id, [strokeId]);
    const fills = s.recorder.calls('fill').length;
    s.frames.flushAll();
    expect(s.recorder.calls('fill')).toHaveLength(fills);
    first();
    s.frames.flushAll();
    expect(s.recorder.calls('fill')).toHaveLength(fills);
    second();
    s.frames.flushAll();
    expect(s.recorder.calls('fill').length).toBeGreaterThan(fills);
    const context = { screen: 'editor', source: 'toolbar' } as const;
    await s.deps.actions.invoke('history.undo', context);
    expect(page.strokeIds()).toHaveLength(0);
    await s.deps.actions.invoke('history.redo', context);
    expect(page.strokeIds()).toHaveLength(1);
    s.docs.readOnly.add(s.id);
    const edit = vi.fn();
    expect(runtime.pages.edit(s.page.id, 'Edit', edit)).toBeNull();
    expect(edit).not.toHaveBeenCalled();
    expect(s.announce).toHaveBeenCalledTimes(2);
    await engine.destroy();
  });

  it('stops at the first filter that consumes a stroke and clears wet ink without writing', async () => {
    const s = await setup();
    const seen: string[] = [];
    const first = vi.fn(() => {
      seen.push('first');
      return false;
    });
    const consume = vi.fn(() => {
      seen.push('consume');
      return true;
    });
    const last = vi.fn(() => true);
    s.deps.strokeFilters.register('first', () => ({ onStrokeEnd: first }));
    s.deps.strokeFilters.register('consume', () => ({ onStrokeEnd: consume }));
    s.deps.strokeFilters.register('last', () => ({ onStrokeEnd: last }));
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    const router = runtime?.router();
    const point = runtime?.camera.toClient(s.page.id, { x: 42, y: 51 });
    if (!runtime || !router || !point) throw new Error('Engine did not start');
    const event = drawPointer(router, point);
    event('down', 0, 0, 1);
    event('move', 20, 10, 1);
    s.recorder.reset();
    event('up', 40, 20, 0);
    expect(seen).toEqual(['first', 'consume']);
    expect(last).not.toHaveBeenCalled();
    expect(runtime.pages.page(s.page.id)?.strokeIds()).toEqual([]);
    expect(engine.getSnapshot('history').canUndo).toBe(false);
    expect(s.recorder.calls('fill')).toHaveLength(0);
    expect(s.recorder.calls('clearRect')).toHaveLength(1);
    await engine.destroy();
  });

  it('draws remote updates in tiles without touching wet ink or local history', async () => {
    const s = await setup();
    const engine = s.make();
    await s.mount(engine);
    const pageId = pageDocId(s.page.id);
    const local = s.docs.docs.get(pageId);
    if (!local) throw new Error('Missing local page doc');
    const peer = new Y.Doc({ guid: pageId });
    const page = pageOf(peer, s.deps.model);
    page.ensureMeta({ notebookId: s.deps.notebookId });
    const stamp = { ms: s.deps.clock.now() + 100, counter: 1 };
    page.setStroke(
      'remote-stroke',
      encodeStroke({ ...makeStroke({ x: [10, 20], y: [20, 30] }), createdAt: stamp }),
    );
    const observe = vi.spyOn(s.deps.hlc, 'observe');
    s.recorder.reset();
    Y.applyUpdateV2(local, Y.encodeStateAsUpdateV2(peer), 'tab');
    expect(s.recorder.calls('fill')).toHaveLength(0);
    expect(observe).toHaveBeenCalledWith(stamp);
    expect(engine.getSnapshot('history').canUndo).toBe(false);
    expect(engine.getSnapshot('status').localEditCount).toBe(0);
    s.frames.flushAll();
    expect(s.recorder.calls('fill')).not.toHaveLength(0);
    peer.destroy();
    await engine.destroy();
  });

  it('keeps DOM item hosts in z-order and unmounts them before removing the elements', async () => {
    const s = await setup();
    const unmounted: string[] = [];
    const toneChanged = vi.fn();
    s.deps.items.register({
      kind: 'test-kind',
      layer: 'dom',
      bounds: (item) => item.frame,
      hitTest: () => true,
      transform: () => ({}),
      exportPart: () => Promise.reject(new Error('Unused in this test')),
      mount(el, item, env) {
        const unsubscribe = env.subscribe(() => {
          toneChanged();
        });
        return {
          update: () => undefined,
          unmount() {
            expect(el.isConnected).toBe(true);
            unmounted.push(item.id);
            unsubscribe();
          },
        };
      },
    });
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    const frame = { x: 10, y: 20, w: 20, h: 10, rot: 0 };
    runtime?.pages.edit(s.page.id, 'Items', (page) => {
      page.createItem({ kind: 'test-kind', id: 'front', frame, z: 'b' });
      page.createItem({ kind: 'test-kind', id: 'back', frame, z: 'a' });
    });
    const hosts = s.deps.container.querySelectorAll<HTMLElement>('.text-layer > [data-item-id]');
    expect([...hosts].map((host) => host.dataset.itemId)).toEqual(['back', 'front']);
    s.notebook.pages.update(s.page.id, { paper: 'dark' });
    expect(toneChanged).toHaveBeenCalledTimes(2);
    s.docs.readOnly.add(s.id);
    runtime?.refreshStorageState();
    expect(engine.getSnapshot('status').readOnly).toBe(true);
    expect(toneChanged).toHaveBeenCalledTimes(4);
    await engine.destroy();
    expect(unmounted.sort()).toEqual(['back', 'front']);
  });

  it('hides an excluded DOM item host until its last exclusion ends, and makes a host hidden while excluded (C2b)', async () => {
    const s = await setup();
    s.deps.items.register({
      kind: 'test-kind',
      layer: 'dom',
      bounds: (item) => item.frame,
      hitTest: () => true,
      transform: () => ({}),
      exportPart: () => Promise.reject(new Error('Unused in this test')),
      mount: () => ({ update: () => undefined, unmount: () => undefined }),
    });
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    if (!runtime) throw new Error('Missing engine runtime');
    const frame = { x: 10, y: 20, w: 20, h: 10, rot: 0 };
    runtime.pages.edit(s.page.id, 'Items', (page) => {
      page.createItem({ kind: 'test-kind', id: 'moved', frame, z: 'a' });
      page.createItem({ kind: 'test-kind', id: 'still', frame, z: 'b' });
    });
    const visibility = (id: string) =>
      s.deps.container.querySelector<HTMLElement>(`.text-layer > [data-item-id="${id}"]`)?.style
        .visibility;
    expect(visibility('moved')).toBe('');
    s.frames.flushAll();
    s.recorder.reset();
    // A transform preview and an ink replay can hold the same item.
    const preview = runtime.pages.excludeFromTiles(s.page.id, ['moved', 'added']);
    const replay = runtime.pages.excludeFromTiles(s.page.id, ['moved']);
    expect(visibility('moved')).toBe('hidden');
    expect(visibility('still')).toBe('');
    // Tiles never draw a DOM item, so leaving one out repaints no tile.
    s.frames.flushAll();
    expect(s.recorder.calls()).toHaveLength(0);
    // An item that appears while excluded (an undo, a remote edit) gets a hidden host.
    runtime.pages.edit(s.page.id, 'Items', (page) => {
      page.createItem({ kind: 'test-kind', id: 'added', frame, z: 'c' });
    });
    expect(visibility('added')).toBe('hidden');
    preview();
    expect(visibility('added')).toBe('');
    expect(visibility('moved')).toBe('hidden');
    replay();
    expect(visibility('moved')).toBe('');
    await engine.destroy();
  });

  it('prefetches two DOM pages, opens six lookahead docs, and releases both when scrolling away', async () => {
    const s = await setup();
    for (let i = 1; i < 20; i += 1) s.notebook.pages.create({ id: `page-${String(i)}` });
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    if (!runtime) throw new Error('Missing engine runtime');
    s.frames.flushAll({ maxFrames: 30 });
    expect(s.deps.container.querySelectorAll('.page')).toHaveLength(3);
    expect(runtime.pages.page('page-6')).not.toBeNull();
    expect(runtime.pages.page('page-7')).toBeNull();
    runtime.pages.scrollToPage('page-19');
    for (let i = 0; i < 12; i += 1) {
      await Promise.resolve();
      s.frames.step();
    }
    s.frames.flushAll({ maxFrames: 30 });
    expect(runtime.pages.currentId()).toBe('page-19');
    expect(s.deps.container.querySelectorAll('.page')).toHaveLength(3);
    expect(s.docs.refCount(pageDocId(s.page.id))).toBe(0);
    await engine.destroy();
    expect(s.docs.refCount(pageDocId('page-19'))).toBe(0);
  });

  it('finishes mounting without waiting for an offscreen page document', async () => {
    const s = await setup();
    const other = s.notebook.pages.create({ id: 'held-page' });
    const release = s.docs.hold(pageDocId(other.id));
    const engine = s.make();
    let ready = false;
    const pending = engine.mount().then(() => {
      ready = true;
    });
    try {
      for (let i = 0; i < 12; i += 1) {
        await Promise.resolve();
        s.frames.step();
      }
      expect(ready).toBe(true);
    } finally {
      release();
      await pending;
      await engine.destroy();
    }
  });

  it('balances an interrupted mount and mounts a new engine in the same container', async () => {
    const s = await setup();
    const first = s.make();
    const starting = first.mount();
    const stopping = first.destroy();
    const second = s.make();
    await s.mount(second);
    await Promise.all([starting, stopping]);
    expect(s.docs.refCount(s.id)).toBeGreaterThan(0);
    expect(s.deps.container.querySelectorAll('.viewport')).toHaveLength(1);
    await second.destroy();
    expect(s.docs.refCount(s.id)).toBe(0);
  });

  it('isolates extension failures, exposes the empty selection, and cleans up in reverse order', async () => {
    const s = await setup();
    const calls: string[] = [];
    let context: EngineExtensionContext | undefined;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    s.deps.extensions.register('first', (ctx) => {
      context = ctx;
      calls.push('first');
      return {
        destroy() {
          calls.push('destroy first');
        },
      };
    });
    s.deps.extensions.register('broken', () => {
      throw new Error('extension failed');
    });
    s.deps.extensions.register('last', () => {
      calls.push('last');
      return {
        destroy() {
          calls.push('destroy last');
        },
      };
    });
    const engine = s.make();
    await s.mount(engine);
    expect(context?.selection.get().empty).toBe(true);
    const tap = vi.fn();
    context?.selection.registerTapHandler(tap)();
    const paste = vi.fn(() => Promise.resolve());
    context?.selection.registerPasteSource({ id: 'test', accepts: () => true, paste })();
    expect(tap).not.toHaveBeenCalled();
    expect(paste).not.toHaveBeenCalled();
    expect(calls).toEqual(['first', 'last']);
    await engine.destroy();
    expect(calls).toEqual(['first', 'last', 'destroy last', 'destroy first']);
  });

  it('refuses pen input with a notice when the page document did not open, so no ink is drawn and lost', async () => {
    const s = await setup();
    s.docs.fail(pageDocId(s.page.id));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    const router = runtime?.router();
    const point = runtime?.camera.toClient(s.page.id, { x: 42, y: 51 });
    if (!runtime || !router || !point) throw new Error('Engine did not start');
    const fills = s.recorder.calls('fill').length;
    const event = drawPointer(router, point);
    event('down', 0, 0, 1);
    event('move', 20, 10, 1);
    event('up', 40, 20, 0);
    expect(s.recorder.calls('fill')).toHaveLength(fills);
    expect(s.announce).toHaveBeenCalledWith('Page unavailable');
    expect(engine.getSnapshot('status')).toMatchObject({ pageUnavailable: true });
    expect(router.liveTokens).toBe(0);
    await engine.destroy();
  });

  it('warns only drawing contacts about an unopened page, until that page opens (B1b-fix ruling 8)', async () => {
    const s = await setup();
    const other = s.notebook.pages.create({ id: 'other-page' });
    const releaseOther = s.docs.hold(pageDocId(other.id));
    const id = pageDocId(s.page.id);
    s.docs.fail(id);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    const router = runtime?.router();
    const point = runtime?.camera.toClient(s.page.id, { x: 42, y: 51 });
    if (!runtime || !router || !point) throw new Error('Engine did not start');
    const unavailable = () => engine.getSnapshot('status').pageUnavailable;
    // A middle-button pan, a right click and a finger on the page are no attempt to write: no notice.
    const { x, y } = point;
    const middle = rawPointer(router, 'mouse', 2, 1);
    middle('down', 0, x, y, 4);
    middle('move', 10, x + 30, y, 4);
    middle('up', 20, x + 30, y, 0);
    const right = rawPointer(router, 'mouse', 3, 2);
    right('down', 30, x, y, 2);
    right('up', 40, x, y, 0);
    const finger = rawPointer(router, 'touch', 4);
    finger('down', 50, x, y, 1);
    finger('up', 60, x, y, 0);
    expect(s.announce).not.toHaveBeenCalledWith('Page unavailable');
    expect(unavailable()).toBe(false);
    // A pen gets the notice, and the failed page retries at once.
    const open = vi.spyOn(s.docs, 'open');
    const pen = drawPointer(router, point);
    pen('down', 100, 0, 1);
    pen('up', 120, 10, 0);
    pen('down', 200, 0, 1);
    pen('up', 220, 10, 0);
    expect(s.announce.mock.calls.filter(([m]) => m === 'Page unavailable')).toHaveLength(1);
    expect(unavailable()).toBe(true);
    expect(open.mock.calls.filter(([doc]) => doc === id)).toHaveLength(1);
    // Another page opening leaves the notice up.
    releaseOther();
    await settle();
    expect(runtime.pages.page(other.id)).not.toBeNull();
    expect(unavailable()).toBe(true);
    // The page opening on a backoff retry takes it down.
    s.docs.fail(id, 0);
    s.clock.advance(OPEN_RETRY_MS);
    await settle();
    expect(runtime.pages.page(s.page.id)).not.toBeNull();
    expect(unavailable()).toBe(false);
    await engine.destroy();
  });

  it('takes the notice down when the page leaves the screen and retries it when it is current again', async () => {
    const s = await setup();
    s.notebook.pages.create({ id: 'middle-page' });
    s.notebook.pages.create({ id: 'last-page' });
    const id = pageDocId(s.page.id);
    s.docs.fail(id);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    const router = runtime?.router();
    const point = runtime?.camera.toClient(s.page.id, { x: 42, y: 51 });
    if (!runtime || !router || !point) throw new Error('Engine did not start');
    const pen = drawPointer(router, point);
    pen('down', 0, 0, 1);
    pen('up', 20, 10, 0);
    expect(engine.getSnapshot('status').pageUnavailable).toBe(true);
    const step = async () => {
      for (let i = 0; i < 12; i += 1) {
        await Promise.resolve();
        s.frames.step();
      }
    };
    runtime.pages.scrollToPage('middle-page');
    await step();
    expect(runtime.pages.currentId()).toBe('middle-page');
    expect(engine.getSnapshot('status').pageUnavailable).toBe(false);
    const open = vi.spyOn(s.docs, 'open');
    runtime.pages.scrollToPage(s.page.id);
    await step();
    expect(runtime.pages.currentId()).toBe(s.page.id);
    expect(open.mock.calls.filter(([doc]) => doc === id)).toHaveLength(1);
    // Becoming current again is no attempt to write: the notice stays down.
    expect(engine.getSnapshot('status').pageUnavailable).toBe(false);
    await engine.destroy();
  });

  it('drops in-flight ink instead of committing it once writes are refused (purged elsewhere)', async () => {
    const s = await setup();
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    const router = runtime?.router();
    const point = runtime?.camera.toClient(s.page.id, { x: 42, y: 51 });
    if (!runtime || !router || !point) throw new Error('Engine did not start');
    const event = drawPointer(router, point);
    event('down', 0, 0, 1);
    for (let i = 1; i <= 12; i += 1) event('move', i * 20, i * 4, 1);
    runtime.refuseWrites();
    await engine.destroy();
    const doc = await s.docs.open(pageDocId(s.page.id));
    expect(pageOf(doc, s.kit.model).strokeIds()).toHaveLength(0);
    s.docs.release(pageDocId(s.page.id));
    expect(engine.getSnapshot('status').localEditCount).toBe(0);
  });
});

describe('active tool (B1b-fix ruling 1)', () => {
  function startedRouter(s: Awaited<ReturnType<typeof setup>>, engine: Engine) {
    const runtime = engineRuntime(engine);
    const router = runtime?.router();
    const point = runtime?.camera.toClient(s.page.id, { x: 42, y: 51 });
    if (!runtime || !router || !point) throw new Error('Engine did not start');
    return { runtime, router, event: drawPointer(router, point) };
  }

  it('keeps the tool an install restored and builds it once, with the installed settings and selection', async () => {
    const s = await setup({ fixture: false });
    const fallback = vi.fn(fixturePen);
    const restored = vi.fn(fixturePen);
    s.deps.tools.register(DEFAULT_TOOL_ID, fallback);
    const settings = createDefaultToolSettings();
    const selection: SelectionApi = { ...emptySelection };
    const seen: unknown[] = [];
    vi.mocked(installTools).mockImplementationOnce((env) => {
      env.tools.register('restored', restored);
      seen.push(env.tools.activeId(), env.tools.select('missing'), env.tools.select('restored'));
      seen.push(env.tools.activeId());
      return { settings, destroy: () => undefined };
    });
    vi.mocked(installSelection).mockImplementationOnce(() => ({
      selection,
      destroy: () => undefined,
    }));
    const engine = s.make();
    await s.mount(engine);
    expect(seen).toEqual([null, false, true, 'restored']);
    expect(engine.getSnapshot('tool').activeId).toBe('restored');
    expect(fallback).not.toHaveBeenCalled();
    expect(restored).toHaveBeenCalledTimes(1);
    expect(restored.mock.lastCall?.[0].settings).toBe(settings);
    expect(restored.mock.lastCall?.[0].selection).toBe(selection);
    const { runtime, event } = startedRouter(s, engine);
    event('down', 0, 0, 1);
    event('move', 20, 10, 1);
    event('up', 40, 20, 0);
    expect(runtime.pages.page(s.page.id)?.strokeIds()).toHaveLength(1);
    await engine.destroy();
  });

  it('selects the default tool only once the installs and extensions have run', async () => {
    const s = await setup();
    const during: (ToolId | null)[] = [];
    s.deps.extensions.register('probe', (ctx) => {
      during.push(ctx.tools.activeId());
      return { destroy: () => undefined };
    });
    const engine = s.make();
    await s.mount(engine);
    expect(during).toEqual([null]);
    expect(engine.getSnapshot('tool').activeId).toBe(DEFAULT_TOOL_ID);
    await engine.destroy();
  });

  it('keeps a tool an extension selected while the engine mounted', async () => {
    const s = await setup();
    s.deps.tools.register('other', fixturePen);
    s.deps.extensions.register('chooser', (ctx) => {
      ctx.tools.select('other');
      return { destroy: () => undefined };
    });
    const engine = s.make();
    await s.mount(engine);
    expect(engine.getSnapshot('tool').activeId).toBe('other');
    await engine.destroy();
  });

  it('hands one tool registry, with the active tool, to every install env and extension context', async () => {
    const registry = new ClassToolRegistry();
    const s = await setup({ tools: registry });
    let extensionTools: EngineExtensionContext['tools'] | undefined;
    s.deps.extensions.register('probe', (ctx) => {
      extensionTools = ctx.tools;
      return { destroy: () => undefined };
    });
    const engine = s.make();
    await s.mount(engine);
    const tools = vi.mocked(installTools).mock.lastCall?.[0].tools;
    if (tools === undefined) throw new Error('installTools did not run');
    const apis = [
      tools,
      vi.mocked(installSelection).mock.lastCall?.[0].tools,
      vi.mocked(installGestures).mock.lastCall?.[0].tools,
      extensionTools,
    ];
    for (const api of apis) expect(api).toBe(tools);
    // The registry methods reach the registry itself (its methods read `this`).
    const changed = vi.fn();
    const unsubscribe = tools.subscribe(changed);
    const unregister = tools.register('other', fixturePen);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(tools.ids()).toEqual([DEFAULT_TOOL_ID, 'other']);
    expect(tools.get('other')).toBe(fixturePen);
    expect(registry.get('other')).toBe(fixturePen);
    let next: ToolId = 'other';
    for (const api of apis) {
      expect(api?.select(next)).toBe(true);
      expect(api?.activeId()).toBe(next);
      expect(engine.getSnapshot('tool').activeId).toBe(next);
      next = next === 'other' ? DEFAULT_TOOL_ID : 'other';
    }
    unregister();
    expect(changed).toHaveBeenCalledTimes(2);
    expect(registry.get('other')).toBeUndefined();
    unsubscribe();
    await engine.destroy();
  });

  it('leaves no tool active without a default factory, ignores pen input, and offers the pen once one registers', async () => {
    const s = await setup({ fixture: false });
    const engine = s.make();
    await s.mount(engine);
    const { runtime, router, event } = startedRouter(s, engine);
    expect(engine.getSnapshot('tool').activeId).toBeNull();
    const context = { screen: 'editor', source: 'toolbar' } as const;
    const pen = s.deps.actions.get('tool.select:ballpoint');
    expect(pen?.enabled(context)).toBe(false);
    const fills = s.recorder.calls('fill').length;
    event('down', 0, 0, 1);
    event('move', 20, 10, 1);
    event('up', 40, 20, 0);
    expect(s.recorder.calls('fill')).toHaveLength(fills);
    expect(runtime.pages.page(s.page.id)?.strokeIds()).toEqual([]);
    expect(router.liveTokens).toBe(0);
    const changed = vi.fn();
    const unsubscribe = s.deps.actions.subscribe(changed);
    s.deps.tools.register(DEFAULT_TOOL_ID, fixturePen);
    expect(changed).toHaveBeenCalled();
    expect(pen?.enabled(context)).toBe(true);
    expect(await s.deps.actions.invoke('tool.select:ballpoint', context)).toBe(true);
    expect(engine.getSnapshot('tool').activeId).toBe(DEFAULT_TOOL_ID);
    expect(pen?.checked?.(context)).toBe(true);
    unsubscribe();
    await engine.destroy();
  });

  it('falls back to the default when a restored tool fails to start, and keeps the active tool on a failed select', async () => {
    const s = await setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    s.deps.tools.register('broken', () => {
      throw new Error('tool failed');
    });
    vi.mocked(installTools).mockImplementationOnce((env) => {
      env.tools.select('broken');
      return null;
    });
    const engine = s.make();
    await s.mount(engine);
    expect(engine.getSnapshot('tool').activeId).toBe(DEFAULT_TOOL_ID);
    expect(error).toHaveBeenCalledWith(
      '[engine] tool failed to start',
      'broken',
      expect.any(Error),
    );
    const tools = vi.mocked(installTools).mock.lastCall?.[0].tools;
    expect(tools?.select('broken')).toBe(false);
    expect(tools?.activeId()).toBe(DEFAULT_TOOL_ID);
    await engine.destroy();
  });
});

describe('renderSelection (B1b-fix ruling 3)', () => {
  /** Two pages on screen, the top one current, and stroke `picked` on the lower one. */
  async function twoPages(selection?: SelectionApi, kinds: readonly ItemKind[] = []) {
    const s = await setup();
    for (const kind of kinds) s.deps.items.register(kind);
    s.notebook.pages.create({ id: 'lower' });
    if (selection) {
      vi.mocked(installSelection).mockImplementationOnce(() => ({
        selection,
        destroy: () => undefined,
      }));
    }
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    const env = vi.mocked(installSelection).mock.lastCall?.[0];
    if (!runtime || !env) throw new Error('Engine did not start');
    const render = (ids: readonly string[], scale: number) => env.renderSelection(ids, scale);
    // Zoom out about the viewport's top-left corner: the top page stays current and the lower page comes on screen.
    runtime.camera.setZoom(runtime.camera.fitWidthZoom() * 0.5, { x: 20, y: 30 });
    for (let i = 0; i < 12; i += 1) {
      await Promise.resolve();
      s.frames.step();
    }
    s.frames.flushAll({ maxFrames: 30 });
    expect(runtime.pages.currentId()).toBe(s.page.id);
    expect(runtime.camera.toClient('lower', { x: 0, y: 0 })?.y).toBeLessThan(30 + 800);
    const written = runtime.pages.edit('lower', 'Stroke', (page) => {
      page.setStroke('picked', encodeStroke(makeStroke({ x: [10, 40], y: [20, 50] })));
    });
    expect(written).not.toBeNull();
    return { s, engine, render, runtime };
  }

  /** `toBlob` that holds the callback, as a browser does while it encodes. */
  function holdEncodes() {
    const encodes: { canvas: HTMLCanvasElement; done: BlobCallback }[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      done: BlobCallback,
    ) {
      encodes.push({ canvas: this, done });
    });
    return encodes;
  }

  it("renders the selection's page, not the current one, and frees the canvas only once encoded", async () => {
    const owned: SelectionApi = {
      ...emptySelection,
      get: () => ({
        ...emptySelection.get(),
        empty: false,
        pageId: 'lower',
        strokeIds: ['picked'],
        itemIds: [],
      }),
    };
    const { s, engine, render } = await twoPages(owned);
    const encodes = holdEncodes();
    s.recorder.reset();
    const image = render(['picked'], 2);
    const encode = encodes[0];
    if (encode === undefined) throw new Error('The image was not encoded');
    // The lower page's stroke was drawn, and the canvas keeps its pixels while `toBlob` reads them.
    expect(s.recorder.calls('fill').length).toBeGreaterThan(0);
    expect(encode.canvas.width).toBeGreaterThan(0);
    expect(encode.canvas.height).toBeGreaterThan(0);
    encode.done(new Blob(['png'], { type: 'image/png' }));
    await expect(image).resolves.toBeInstanceOf(Blob);
    expect([encode.canvas.width, encode.canvas.height]).toEqual([0, 0]);
    await engine.destroy();
  });

  it('finds the open page that holds the ids when the selection names no page', async () => {
    const { s, engine, render } = await twoPages();
    const encodes = holdEncodes();
    s.recorder.reset();
    const image = render(['picked'], 1);
    expect(s.recorder.calls('fill').length).toBeGreaterThan(0);
    const encode = encodes[0];
    if (encode === undefined) throw new Error('The image was not encoded');
    expect(encode.canvas.width).toBeGreaterThan(0);
    encode.done(null);
    await expect(image).rejects.toThrow('Unable to encode the selection image');
    expect([encode.canvas.width, encode.canvas.height]).toEqual([0, 0]);
    await engine.destroy();
  });

  it('frees the canvas and rejects when encoding throws', async () => {
    const { engine, render } = await twoPages();
    const canvases: HTMLCanvasElement[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      canvases.push(this);
      throw new Error('The canvas is tainted');
    });
    await expect(render(['picked'], 1)).rejects.toThrow('The canvas is tainted');
    expect(canvases.map((canvas) => [canvas.width, canvas.height])).toEqual([[0, 0]]);
    await engine.destroy();
  });

  /** A DOM-layer kind, as typed text is, with the given flat render (C2b). */
  function domKind(kind: string, flatRender?: ItemKind['flatRender']): ItemKind {
    return {
      kind,
      layer: 'dom',
      bounds: (item) => item.frame,
      hitTest: () => true,
      transform: () => ({}),
      exportPart: () => Promise.reject(new Error('Unused in this test')),
      mount: () => ({ update: () => undefined, unmount: () => undefined }),
      ...(flatRender && { flatRender }),
    };
  }

  function addItem(
    runtime: NonNullable<ReturnType<typeof engineRuntime>>,
    kind: string,
    id: string,
    z: string,
  ): void {
    runtime.pages.edit('lower', 'Items', (page) => {
      page.createItem({ kind, id, frame: { x: 30, y: 40, w: 100, h: 30, rot: 0 }, z });
    });
  }

  it('draws a DOM item over the ink once its flat render is prepared, in page pt at the image scale (C2b)', async () => {
    let ready: (paint: FlatPainter | null) => void = () => undefined;
    const prepare = vi.fn<NonNullable<ItemKind['flatRender']>>(
      () =>
        new Promise((resolve) => {
          ready = resolve;
        }),
    );
    const { s, engine, render, runtime } = await twoPages(undefined, [domKind('note', prepare)]);
    addItem(runtime, 'note', 'typed', 'a');
    const encodes = holdEncodes();
    s.recorder.reset();
    const image = render(['picked', 'typed'], 2);
    await settle();
    // The text is laid out (fonts loaded) first: nothing is drawn or encoded yet.
    expect(prepare).toHaveBeenCalledTimes(1);
    const [item, env] = prepare.mock.calls[0] ?? [];
    expect(item?.id).toBe('typed');
    expect(env?.pageSize).toEqual(s.notebook.pages.get('lower')?.size);
    expect(typeof env?.page.textFragment).toBe('function');
    expect(encodes).toHaveLength(0);
    expect(s.recorder.calls('fill')).toHaveLength(0);
    const scales: number[] = [];
    ready((ctx) => {
      scales.push(ctx.getTransform().a);
      ctx.fillText('typed', 0, 0);
    });
    await vi.waitFor(() => {
      expect(encodes).toHaveLength(1);
    });
    expect(scales).toEqual([2]);
    // Ink first, the text over it, then the encode.
    const order = s.recorder.calls().map((c) => c.method);
    expect(order.lastIndexOf('fill')).toBeGreaterThan(-1);
    expect(order.indexOf('fillText')).toBeGreaterThan(order.lastIndexOf('fill'));
    const encode = encodes[0];
    if (encode === undefined) throw new Error('The image was not encoded');
    encode.done(new Blob(['png'], { type: 'image/png' }));
    await expect(image).resolves.toBeInstanceOf(Blob);
    expect([encode.canvas.width, encode.canvas.height]).toEqual([0, 0]);
    await engine.destroy();
  });

  it('rejects without drawing or encoding when a flat render fails, synchronously or not (C2b)', async () => {
    const { s, engine, render, runtime } = await twoPages(undefined, [
      domKind('late', () => Promise.reject(new Error('Text layout failed'))),
      domKind('throws', () => {
        throw new Error('Text kind broke');
      }),
    ]);
    addItem(runtime, 'late', 'a', 'a');
    addItem(runtime, 'throws', 'b', 'b');
    const encodes = holdEncodes();
    s.recorder.reset();
    await expect(render(['picked', 'a'], 1)).rejects.toThrow('Text layout failed');
    await expect(render(['picked', 'b'], 1)).rejects.toThrow('Text kind broke');
    expect(encodes).toHaveLength(0);
    expect(s.recorder.calls('fill')).toHaveLength(0);
    await engine.destroy();
  });

  it('draws only the ink when the DOM items have nothing to draw or no flat render (C2b)', async () => {
    const empty = vi.fn(() => Promise.resolve(null));
    const { s, engine, render, runtime } = await twoPages(undefined, [
      domKind('empty', empty),
      domKind('plain'),
    ]);
    addItem(runtime, 'empty', 'a', 'a');
    addItem(runtime, 'plain', 'b', 'b');
    const encodes = holdEncodes();
    s.recorder.reset();
    const image = render(['picked', 'a', 'b'], 1);
    await vi.waitFor(() => {
      expect(encodes).toHaveLength(1);
    });
    expect(empty).toHaveBeenCalledTimes(1);
    expect(s.recorder.calls('fill').length).toBeGreaterThan(0);
    encodes[0]?.done(new Blob(['png'], { type: 'image/png' }));
    await expect(image).resolves.toBeInstanceOf(Blob);
    await engine.destroy();
  });
});

/** Raw touch or mouse events for the router, as `drawPointer` builds pen events (client px). */
function rawPointer(router: Router, pointerType: 'touch' | 'mouse', pointerId: number, button = 0) {
  return (kind: RawPointerKind, t: number, x: number, y: number, buttons: number): void => {
    const sample = {
      x,
      y,
      t,
      buttons,
      pressure: buttons === 0 ? 0 : 0.5,
      tiltX: 0,
      tiltY: 0,
      twist: 0,
    };
    router.inject({
      ...sample,
      kind,
      pointerType,
      pointerId,
      button,
      width: 1,
      height: 1,
      shiftKey: false,
      altKey: false,
      samples: [sample],
      predicted: [],
    });
  };
}

describe('camera direction (B1b-fix ruling 5)', () => {
  async function scrollable() {
    const s = await setup();
    for (let i = 1; i < 6; i += 1) s.notebook.pages.create({ id: `page-${String(i)}` });
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    const router = runtime?.router();
    if (!runtime || !router) throw new Error('Engine did not start');
    // Where the first page's top-left corner shows on screen: it moves the way the content moves.
    const top = () => runtime.camera.toClient(s.page.id, { x: 0, y: 0 })?.y ?? Number.NaN;
    const frame = () =>
      s.frames.step((ms) => {
        s.clock.advance(ms);
      });
    return { s, engine, runtime, router, top, frame };
  }

  it('moves the content with two fingers and keeps a fling going the same way, without zooming', async () => {
    const { engine, runtime, router, top, frame } = await scrollable();
    const zoom = runtime.camera.zoom();
    const fitWidth = runtime.camera.isFitWidth();
    const start = top();
    const a = rawPointer(router, 'touch', 21);
    const b = rawPointer(router, 'touch', 22);
    a('down', 0, 200, 600, 1);
    b('down', 1, 320, 600, 1);
    // Interleaved per-finger moves, 20 px up every 8 ms. The gesture starts at the first move (centroid 590) and
    // follows the centroid to 400: the content goes 190 px up with the fingers (the view scrolls down).
    for (let i = 1; i <= 10; i += 1) {
      a('move', i * 8, 200, 600 - i * 20, 1);
      b('move', i * 8 + 1, 320, 600 - i * 20, 1);
    }
    expect(Math.abs(top() - (start - 190))).toBeLessThanOrEqual(1);
    a('up', 82, 200, 400, 0);
    b('up', 83, 320, 400, 0);
    const lifted = top();
    for (let i = 0; i < 4; i += 1) frame();
    // The fling carries on upwards.
    expect(top()).toBeLessThan(lifted - 10);
    expect(runtime.camera.zoom()).toBe(zoom);
    expect(runtime.camera.isFitWidth()).toBe(fitWidth);
    await engine.destroy();
  });

  it('moves the content with a middle-button drag, and a wheel keeps the platform direction', async () => {
    const { s, engine, runtime, router, top } = await scrollable();
    const zoom = runtime.camera.zoom();
    const start = top();
    const m = rawPointer(router, 'mouse', 31, 1);
    m('down', 0, 300, 500, 4);
    m('move', 10, 300, 450, 4);
    m('move', 20, 300, 380, 4);
    m('up', 30, 300, 380, 0);
    expect(Math.abs(top() - (start - 120))).toBeLessThanOrEqual(1);
    const viewport = s.deps.container.querySelector('.viewport');
    if (!viewport) throw new Error('Missing viewport');
    const dragged = top();
    viewport.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: 40,
        clientX: 300,
        clientY: 380,
        bubbles: true,
        cancelable: true,
      }),
    );
    // A positive wheel delta scrolls down, so the content goes up.
    expect(Math.abs(top() - (dragged - 40))).toBeLessThanOrEqual(1);
    expect(runtime.camera.zoom()).toBe(zoom);
    await engine.destroy();
  });
});

describe('history restore (B1b-fix ruling 6)', () => {
  async function sixPages() {
    const s = await setup();
    for (let i = 1; i < 6; i += 1) s.notebook.pages.create({ id: `page-${String(i)}` });
    let extensionHistory: EngineExtensionContext['history'] | undefined;
    s.deps.extensions.register('probe', (ctx) => {
      extensionHistory = ctx.history;
      return { destroy: () => undefined };
    });
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    if (!runtime) throw new Error('Engine did not start');
    const settle = async () => {
      for (let i = 0; i < 12; i += 1) {
        await Promise.resolve();
        s.frames.step();
      }
      s.frames.flushAll({ maxFrames: 30 });
    };
    await settle();
    /** Zooms in about the viewport centre and jumps to `pageId`: earlier pages leave the screen. */
    const zoomAndGo = async (pageId: string) => {
      runtime.camera.setZoom(runtime.camera.fitWidthZoom() * 1.5);
      runtime.pages.scrollToPage(pageId);
      await settle();
    };
    const pageTop = (pageId: string) => runtime.camera.toClient(pageId, { x: 0, y: 0 })?.y;
    return {
      s,
      engine,
      runtime,
      settle,
      zoomAndGo,
      pageTop,
      extensionHistory: () => extensionHistory,
    };
  }

  it('hands out a history whose undo and redo restore and announce, never changing zoom', async () => {
    const { s, engine, runtime, zoomAndGo, pageTop, extensionHistory } = await sixPages();
    // One history for the engine, the tools, the installs and the extensions (ruling 6.4).
    expect(vi.mocked(installTools).mock.lastCall?.[0].history).toBe(engine.history);
    expect(extensionHistory()).toBe(engine.history);
    const written = runtime.pages.edit(s.page.id, 'Stroke', (page) => {
      page.setStroke('s1', encodeStroke(makeStroke({ x: [10, 40], y: [20, 50] })));
    });
    expect(written).not.toBeNull();
    await zoomAndGo('page-4');
    expect(runtime.pages.currentId()).toBe('page-4');
    const zoom = runtime.camera.zoom();
    expect(runtime.camera.isFitWidth()).toBe(false);

    // The first page is off screen: undo jumps to it at the current zoom (its stored camera top, the page top).
    expect(engine.history.undo()?.label).toBe('Stroke');
    expect(runtime.pages.page(s.page.id)?.stroke('s1')).toBeNull();
    expect(s.announce).toHaveBeenLastCalledWith('Undid Stroke');
    expect(runtime.pages.currentId()).toBe(s.page.id);
    expect(runtime.camera.zoom()).toBe(zoom);
    expect(runtime.camera.isFitWidth()).toBe(false);

    // The page is on screen now: redo leaves the camera where it is.
    runtime.camera.panBy(0, 120);
    const before = pageTop(s.page.id);
    expect(engine.history.redo()?.label).toBe('Stroke');
    expect(runtime.pages.page(s.page.id)?.stroke('s1')).not.toBeNull();
    expect(s.announce).toHaveBeenLastCalledWith('Redid Stroke');
    expect(pageTop(s.page.id)).toBe(before);
    expect(runtime.camera.zoom()).toBe(zoom);
    expect(s.announce).toHaveBeenCalledTimes(2);
    await engine.destroy();
  });

  it("restores an unlabeled typing entry's page from its doc id and announces it as typing", async () => {
    const { s, engine, runtime, zoomAndGo } = await sixPages();
    const textOrigin = { plugin: 'text-editor' };
    s.kit.model.origins.registerText(textOrigin);
    const doc = await s.docs.open(pageDocId('page-1'));
    // Typing outside `run()`: the entry has no label and no meta (B5's text entries).
    doc.transact(() => {
      doc.getMap('strokes').set('typed', encodeStroke(makeStroke({ x: [10, 40], y: [20, 50] })));
    }, textOrigin);
    expect(engine.history.top).toMatchObject({ label: '', meta: undefined });
    await zoomAndGo('page-5');
    const zoom = runtime.camera.zoom();
    expect(engine.history.undo()?.label).toBe('');
    expect(doc.getMap('strokes').has('typed')).toBe(false);
    expect(s.announce).toHaveBeenLastCalledWith('Undid typing');
    expect(runtime.pages.currentId()).toBe('page-1');
    expect(runtime.camera.zoom()).toBe(zoom);
    expect(engine.history.redo()).not.toBeNull();
    expect(s.announce).toHaveBeenLastCalledWith('Redid typing');
    expect(runtime.pages.currentId()).toBe('page-1');
    s.docs.release(pageDocId('page-1'));
    await engine.destroy();
  });
});

describe('pages.hold (B3s-fix ruling 1)', () => {
  it('opens a far page on demand, keeps it open while held and closes it on the last release', async () => {
    const s = await setup();
    for (let i = 1; i < 20; i += 1) s.notebook.pages.create({ id: `page-${String(i)}` });
    const engine = s.make();
    await s.mount(engine);
    const runtime = engineRuntime(engine);
    if (!runtime) throw new Error('Engine did not start');
    const far = 'page-18';
    expect(runtime.pages.page(far)).toBeNull();
    const first = runtime.pages.hold(far);
    const second = runtime.pages.hold(far);
    const accessor = await first.ready;
    expect(accessor).not.toBeNull();
    expect(await second.ready).toBe(accessor);
    expect(runtime.pages.page(far)).toBe(accessor);
    first.release();
    first.release();
    expect(runtime.pages.page(far)).toBe(accessor);
    second.release();
    expect(runtime.pages.page(far)).toBeNull();
    const none = runtime.pages.hold('no-such-page');
    expect(await none.ready).toBeNull();
    expect(() => {
      none.release();
    }).not.toThrow();
  });
});
