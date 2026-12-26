import { monotonicNow, scheduleClockTimer } from '@/lib/clock';
import { createEmitter } from '@/lib/emitter';
import { union } from '@/lib/pure/geometry';
import { createNotebookHistory, notebookDocId, notebookOf } from '@/model';
import { plainBackground } from '../builtin/plainBackground';
import { createCameraModel } from '../camera/camera';
import { SMOOTH_SCROLL_MS } from '../camera/constants';
import { createDiagnostics } from '../diagnostics/diagnostics';
import { installGestures } from '../gestures';
import { createEngineHistory, routeHistory } from '../history/engineHistory';
import { resolveRouterConfig } from '../input/config';
import { minimalPanPinch } from '../input/minimalPanPinch';
import { createRouter, type Router, type RawPointerEvent } from '../input/router';
import { createPageDocs } from '../layout/docs';
import { computeLayout, OPEN_PAGES, PREFETCH_PAGES } from '../layout/layout';
import { createOverlay } from '../overlay/overlay';
import { createTipPulse } from '../overlay/tipPulse';
import { createTileExclusions } from '../render/exclusions';
import { createHighlighterScratch } from '../render/highlighterScratch';
import { layerItems } from '../render/items';
import { createPath2DCache, type PathFactory } from '../render/path2dCache';
import { renderPageToCanvas, renderedPageSize } from '../render/renderPage';
import { createCanvasPool, MAX_CANVAS_SIDE_PX } from '../render/pool';
import { createTileRenderer } from '../render/tileRenderer';
import { createTileManager, pageSnapOffsetPx, type TilePageView } from '../render/tiles';
import { installSelection } from '../selection';
import { createTraceRecorder } from '../traces/trace';
import { installTools } from '../tools';
import type {
  CameraApi,
  CameraState,
  Engine,
  EngineDeps,
  EngineSnapshots,
  EngineToolRegistry,
  EngineTopic,
  FlatPainter,
  GestureEvent,
  HistoryMeta,
  HitTestApi,
  PageBackground,
  PagesApi,
  Point,
  PointerInterceptor,
  Rect,
  StrokeEndFilter,
  Tool,
  ToolContext,
  ToolId,
  Unsubscribe,
  WetInkApi,
} from '../types';
import { createWetLayer } from '../wet/wetLayer';
import {
  createDefaultToolSettings,
  createEngineFrames,
  DEFAULT_TOOL_ID,
  emptySelection,
  type EngineFrames,
} from './defaults';
import { panClearOfBars } from './clearOfBars';
import { createEngineDom } from './dom';
import { createPageView } from './pageView';
import { registerEngineActions } from './registerActions';

const SETTLE_MS = 120;

function getMatchMedia(win: Window): Window['matchMedia'] | undefined {
  // jsdom and older hosts may lack this API despite the DOM declaration.
  return (win as Partial<Window>).matchMedia?.bind(win);
}

export interface EngineHost {
  readonly frames?: EngineFrames;
  readonly makePath?: PathFactory;
  readonly createCanvas?: () => HTMLCanvasElement;
  readonly measure?: (viewport: HTMLElement) => {
    left: number;
    top: number;
    width: number;
    height: number;
  };
}

interface EngineRuntime {
  readonly camera: CameraApi;
  readonly pages: PagesApi;
  readonly diagnostics: ReturnType<typeof createDiagnostics>;
  readonly trace: ReturnType<typeof createTraceRecorder>;
  readonly footer: HTMLElement;
  refreshStorageState(): void;
  /** Refuses every later page write: ink still in flight is dropped (the notebook was purged elsewhere). */
  refuseWrites(): void;
  router(): Router | null;
  tileBytes(): number;
}

const runtimes = new WeakMap<Engine, EngineRuntime>();

export function engineRuntime(engine: Engine): EngineRuntime | undefined {
  return runtimes.get(engine);
}

export function createEngine(deps: EngineDeps, host: EngineHost = {}): Engine {
  const { container, notebookId, docs, model, clock, strings, actions, bridge, device } = deps;
  const win = container.ownerDocument.defaultView ?? window;
  const dom = createEngineDom(container, strings.canvasLabel);
  const now = () => monotonicNow(clock);
  const frames = host.frames ?? createEngineFrames(clock);
  const makeCanvas = host.createCanvas ?? (() => container.ownerDocument.createElement('canvas'));
  const motion = getMatchMedia(win)?.('(prefers-reduced-motion: reduce)');
  const cameraModel = createCameraModel({ reducedMotion: motion?.matches ?? false });
  const nbId = notebookDocId(notebookId);
  let notebook: ReturnType<typeof notebookOf> | null = null;
  let layout = computeLayout([]);
  let origin = { left: 0, top: 0 };
  let wanted: readonly string[] = [];
  let lastCurrentId: string | null = null;
  let destroyed = false;
  let mounted = false;
  let notebookOpened = false;
  let localEditCount = 0;
  let frame: number | null = null;
  let cancelSettle: Unsubscribe | undefined;
  let lastRevision = -1;
  let lastZoom = -1;
  /** The view the DOM shows: the camera can be ahead of it until the next frame draws. */
  let drawnView: { readonly x: number; readonly y: number; readonly zoom: number } | null = null;
  let footerLayout: typeof layout | null = null;
  /** The element in the canvas box that last had the focus, and the one whose focus change is still to be settled. */
  let focused: Element | null = null;
  let focusing: Element | null = null;
  let focusFrame: number | null = null;
  let scrollDropped = false;
  let focusSettling = false;
  /** Set from a Tab keydown until the focus it moves arrives. */
  let tabbing = false;
  /** The focus change still to be settled was made by Tab. */
  let tabbed = false;
  /** The focus is being given back, not moved: the browser's scroll for it is not followed. */
  let returning = false;
  let prefetchPending = false;
  let mountPromise: Promise<void> | undefined;
  let destroyPromise: Promise<void> | undefined;
  let activeId: ToolId | null = null;
  let activeTool: Tool | null = null;
  /** True while the installs and extensions run: a tool selected then is built once they all have (ruling 1.4). */
  let installing = false;
  let router: Router | null = null;
  let interceptor: PointerInterceptor | null = null;
  let selection = emptySelection;
  let settings = createDefaultToolSettings();
  let backgroundByKind = new Map<string, PageBackground>();
  const cleanup: Unsubscribe[] = [];
  const filters: StrokeEndFilter[] = [];
  const filterFactories = deps.strokeFilters.entries();
  const extensionFactories = deps.extensions.entries();
  const signals = createEmitter<EngineTopic>();
  const cameraChanged = createEmitter();
  const pagesChanged = createEmitter();
  const views = new Map<string, ReturnType<typeof createPageView>>();
  const abort = new AbortController();
  const history = createNotebookHistory<HistoryMeta>({ docs, origins: model.origins });
  const paths = createPath2DCache(host.makePath);
  const pool = createCanvasPool({ createCanvas: makeCanvas });
  const renderer = createTileRenderer(createHighlighterScratch(makeCanvas));
  const tiles = createTileManager({
    pool,
    renderer,
    scheduler: deps.scheduler,
    host: (id) => views.get(id)?.dom?.host ?? null,
    source: (id) => views.get(id)?.source() ?? null,
  });
  const diagnostics = createDiagnostics({
    now,
    requestFrame: (cb) => frames.request(cb),
    cancelFrame: (id) => {
      frames.cancel(id);
    },
    tileBytes: () => tiles.bytes(),
  });
  const exclusions = createTileExclusions((pageId, ids) => {
    let bounds: Rect | undefined;
    const view = views.get(pageId);
    for (const id of ids) {
      // A DOM item (a text box) paints no tile, so it repaints none (C2b).
      const rect = view?.tileBounds(id);
      if (rect !== undefined) bounds = bounds === undefined ? rect : union(bounds, rect);
    }
    if (bounds !== undefined) tiles.invalidate(pageId, bounds, 'both');
    // An excluded DOM item (a text box) hides with its tiles (C2b): the transform preview draws it instead.
    view?.syncHidden(ids);
  });

  const readOnly = () => docs.isReadOnly(nbId);
  const current = () => {
    const { y, zoom } = cameraModel.view();
    // An aligned page top can round down by half a device pixel.
    const halfPixel = 0.5 / (zoom * cameraModel.viewport().dpr);
    return layout.pages[layout.indexAtY(y + halfPixel)];
  };
  const toViewport = (pageId: string, at: Point) => {
    const world = layout.toWorld(pageId, at);
    return world === null ? null : cameraModel.toViewport(world);
  };
  const toSnappedViewport = (pageId: string, at: Point): Point | null => {
    const page = layout.get(pageId);
    const p = toViewport(pageId, at);
    if (page === undefined || p === null) return null;
    const { dpr } = cameraModel.viewport();
    const scale = dpr * camera.zoom();
    if (!(scale > 0)) return p;
    return {
      x: p.x + pageSnapOffsetPx(page.rect.x, scale) / dpr,
      y: p.y + pageSnapOffsetPx(page.rect.y, scale) / dpr,
    };
  };
  const clientToWorld = (p: Point) =>
    cameraModel.toWorld({ x: p.x - origin.left, y: p.y - origin.top });
  const cameraState = (): CameraState => {
    const view = cameraModel.view();
    const page = current();
    return {
      pageId: page?.id ?? '',
      topPt: view.y - (page?.rect.y ?? 0),
      xPt: view.x - (page?.rect.x ?? 0),
      zoom: view.zoom,
      fitWidth: cameraModel.isFitWidth(),
    };
  };
  /** Times a contact has stopped the page (PEN-STOP): animations outside the camera model watch it. */
  let holds = 0;
  const camera: CameraApi = {
    get holdCount() {
      return holds;
    },
    state: cameraState,
    zoom: () => cameraModel.view().zoom,
    fitWidthZoom: () => cameraModel.fitWidthZoom(),
    isFitWidth: () => cameraModel.isFitWidth(),
    minZoom: () => cameraModel.minZoom(),
    maxZoom: () => cameraModel.maxZoom(),
    get reducedMotion() {
      return cameraModel.reducedMotion();
    },
    setZoom(zoom, anchor) {
      cameraModel.setZoom(zoom, anchor && { x: anchor.x - origin.left, y: anchor.y - origin.top });
      requestFrame();
    },
    zoomBy(factor, anchor) {
      camera.setZoom(camera.zoom() * factor, anchor);
    },
    fitWidth() {
      cameraModel.fitWidth();
      requestFrame();
    },
    panBy(x, y) {
      cameraModel.panBy(x, y);
      requestFrame();
    },
    restore(state) {
      const bounds = layout.get(state.pageId)?.rect;
      if (bounds === undefined) return;
      cameraModel.restore({
        ...(state.xPt === undefined ? {} : { x: bounds.x + state.xPt }),
        y: bounds.y + state.topPt,
        zoom: state.zoom,
        fitWidth: state.fitWidth,
      });
      requestFrame();
    },
    toClient(pageId, at) {
      const p = toViewport(pageId, at);
      return p === null ? null : { x: p.x + origin.left, y: p.y + origin.top };
    },
    reveal(rect, options) {
      const { width, height } = cameraModel.viewport();
      const vv = win.visualViewport;
      const margin = Math.max(0, options?.marginPx ?? 0);
      const left = Math.max(origin.left, vv?.offsetLeft ?? 0) + margin;
      const top = Math.max(origin.top, vv?.offsetTop ?? 0) + margin;
      const right =
        Math.min(origin.left + width, vv ? vv.offsetLeft + vv.width : Infinity) - margin;
      const bottom =
        Math.min(origin.top + height, vv ? vv.offsetTop + vv.height : Infinity) - margin;
      if (right <= left || bottom <= top) return;
      const { x, y, w, h } = options?.measuredOnScreen === true ? whereNow(rect) : rect;
      const dx = x < left ? x - left : Math.max(0, x + w - right);
      const dy = y < top ? y - top : Math.max(0, y + h - bottom);
      camera.panBy(dx, dy);
    },
    subscribe: (cb) => cameraChanged.subscribe(cb),
  };
  /**
   * A rect measured on screen, moved to where the camera is now, so that a pan that is not drawn yet is not made a
   * second time.
   */
  function whereNow(rect: Rect): Rect {
    if (drawnView === null) return rect;
    const now = cameraModel.view();
    const scale = now.zoom / drawnView.zoom;
    return {
      x: origin.left + (rect.x - origin.left) * scale + (drawnView.x - now.x) * now.zoom,
      y: origin.top + (rect.y - origin.top) * scale + (drawnView.y - now.y) * now.zoom,
      w: rect.w * scale,
      h: rect.h * scale,
    };
  }
  const overlay = createOverlay({
    element: dom.overlay,
    canvas: dom.overlayCanvas,
    requestFrame: (cb) => frames.request(cb),
    cancelFrame: (id) => {
      frames.cancel(id);
    },
    size: () => ({ w: cameraModel.viewport().width, h: cameraModel.viewport().height }),
    dpr: () => cameraModel.viewport().dpr,
    zoom: () => camera.zoom(),
    toOverlay: toSnappedViewport,
    tool: () => activeTool,
  });
  // HF3: without platform haptics, a shape snap shows a lavender ring at the tip (screen space, never ink).
  const tipPulse = createTipPulse({
    host: dom.overlay,
    clock,
    reducedMotion: () => cameraModel.reducedMotion() || (motion?.matches ?? false),
  });

  function background(id: string): PageBackground | null {
    const record = layout.get(id)?.record;
    return record === undefined
      ? null
      : (backgroundByKind.get(record.pdf !== undefined ? 'pdf' : 'template') ?? null);
  }

  let wetLayer: ReturnType<typeof createWetLayer> | undefined;
  const wet: WetInkApi = {
    draw(...args) {
      wetLayer?.draw(...args);
      if (wetLayer) diagnostics.recordWet(wetLayer.lastDrawMs);
    },
    clear: () => wetLayer?.clear(),
  };
  const pages: PagesApi = {
    list: () => layout.pages.map(({ record }) => record),
    record: (id) => layout.get(id)?.record ?? null,
    indexOf: (id) => layout.get(id)?.index ?? -1,
    currentId: () => current()?.id ?? null,
    page: (id) => pageDocs.get(id),
    notebook: () => notebook,
    bounds: (id) => layout.get(id)?.rect ?? null,
    pageAt(p) {
      const result = layout.pageAt(clientToWorld(p));
      return result === null ? null : { pageId: result.page.id, at: result.at };
    },
    scrollToPage(id, options) {
      const page = layout.get(id);
      if (page === undefined) return undefined;
      // Asked for before a wait: no jump once the Pencil has taken the page since, or holds it now (PEN-STOP).
      const since = options?.since;
      if (since !== undefined && (since !== holds || cameraModel.held())) return false;
      cameraModel.scrollTo({ y: page.rect.y }, options?.smooth ? SMOOTH_SCROLL_MS : 0, now());
      requestFrame();
      return true;
    },
    invalidateBackground(id) {
      for (const [pageId, view] of views) {
        if (id !== undefined && id !== pageId) continue;
        view.refreshEnv();
        tiles.invalidate(pageId, null, 'both');
      }
    },
    itemEnv: (id) => views.get(id)?.itemEnv() ?? null,
    edit(id, label, fn) {
      const page = pageDocs.get(id);
      if (writesRefused || page === null || pageDocs.isReadOnly(id) || !layout.get(id)) return null;
      return engineHistory.write(id, label, () => {
        if (page.meta() === null) page.ensureMeta({ notebookId, pageId: id });
        return fn(page);
      });
    },
    excludeFromTiles: (id, ids) => exclusions.exclude(id, ids),
    hold: (id) =>
      layout.get(id) === undefined
        ? { ready: Promise.resolve(null), release: () => undefined }
        : pageDocs.hold(id),
    subscribe: (cb) => pagesChanged.subscribe(cb),
  };
  const hit: HitTestApi = {
    strokesAt: (id, at, tolerance) => views.get(id)?.index.strokesAt(at, tolerance) ?? [],
    strokesInRect: (id, rect) =>
      views
        .get(id)
        ?.index.search(rect)
        .reverse()
        .map((entry) => entry.id) ?? [],
    strokesTouching: (id, path, radius) => views.get(id)?.index.strokesTouching(path, radius) ?? [],
    stroke: (id, stroke) => views.get(id)?.index.get(stroke)?.data ?? null,
    strokeBounds: (id, stroke) => views.get(id)?.index.get(stroke)?.bounds ?? null,
    itemsAt: (id, at, tolerance) => views.get(id)?.itemsAt(at, tolerance) ?? [],
  };
  const meta = (pageId: string | null): HistoryMeta => ({
    pageId,
    camera: cameraState(),
    selection: selection.toMeta(),
  });
  const engineHistory = createEngineHistory({
    history,
    strings,
    announce: (message) => {
      deps.announce(message);
    },
    meta,
    writable: () => !readOnly(),
    onChange: () => {
      emit('history');
    },
    restore(target) {
      if (target.pageId !== null) revealForHistory(target.pageId, target.camera);
      selection.restore(target.selection);
    },
  });
  /** `engine.history` and the history every tool, install and extension sees (ruling 6.4). */
  const routedHistory = routeHistory(history, engineHistory);
  /**
   * Undo/redo never change zoom or `fitWidth` (ADR-0003 §7, ARCH §7.3; B1b-fix ruling 6.2). While any part of the
   * entry's page is on screen the camera stays; otherwise it jumps, at the current zoom, to the stored camera's top
   * when that camera belongs to the page, else to the page's top (and, if the page is beside the view, its left).
   */
  function revealForHistory(pageId: string, stored: CameraState | null): void {
    const rect = layout.get(pageId)?.rect;
    // Never under a Pencil or mouse (PEN-STOP).
    if (rect === undefined || cameraModel.held()) return;
    const { width, height } = cameraModel.viewport();
    const a = cameraModel.toWorld({ x: 0, y: 0 });
    const b = cameraModel.toWorld({ x: width, y: height });
    const offX = rect.x + rect.w <= a.x || rect.x >= b.x;
    const offY = rect.y + rect.h <= a.y || rect.y >= b.y;
    if (!offX && !offY) return;
    const own = stored?.pageId === pageId ? stored : null;
    cameraModel.scrollTo(
      {
        ...(offX ? { x: rect.x + (own?.xPt ?? 0) } : {}),
        y: offY ? rect.y + (own?.topPt ?? 0) : a.y,
      },
      0,
      now(),
    );
    requestFrame();
  }
  /**
   * Pages a drawing contact was refused on because their document is not open (B1b-fix ruling 8). The notice
   * (`status.pageUnavailable`) shows while one is left; each leaves the set when it opens or leaves the screen.
   */
  const unavailablePages = new Set<string>();
  let writesRefused = false;
  const pageDocs = createPageDocs({
    docs,
    model,
    history,
    onOpened(pageId, page) {
      unavailablePages.delete(pageId);
      views.set(
        pageId,
        createPageView({
          engine,
          deps,
          page,
          pageId,
          tiles,
          paths,
          background: () => background(pageId),
          paperVar: dom.paperVar,
          record: () => pages.record(pageId),
          readOnly: () => readOnly() || pageDocs.isReadOnly(pageId),
          isExcluded: (id) => exclusions.isExcluded(pageId, id),
          onChange(local) {
            if (local) localEditCount += 1;
            emit('status');
          },
        }),
      );
      emit('status');
      requestFrame();
    },
    onClosing(id) {
      views.get(id)?.destroy();
      views.delete(id);
      background(id)?.release(id);
      emit('status');
    },
  });

  let snapshots: EngineSnapshots = {
    tool: Object.freeze({ activeId }),
    selection: selection.get(),
    history: engineHistory.snapshot(),
    page: Object.freeze({ index: -1, total: 0, pageId: null }),
    viewport: Object.freeze({ zoom: camera.zoom(), fitWidth: camera.isFitWidth(), topPt: 0 }),
    status: Object.freeze({
      mounted,
      readOnly: readOnly(),
      localEditCount,
      decodeFailures: 0,
      pageUnavailable: false,
    }),
    toolSettings: settings.snapshot(),
    gesture: Object.freeze({ seq: 0, last: null }),
    pull: Object.freeze({ progress: null }),
  };

  function setSnapshot<K extends EngineTopic>(topic: K, value: EngineSnapshots[K]): void {
    const prev = snapshots[topic];
    if (
      Object.entries(value).every(([key, entry]) =>
        Object.is(entry, prev[key as keyof typeof prev]),
      )
    )
      return;
    snapshots = { ...snapshots, [topic]: Object.freeze(value) };
    signals.emit(topic);
    if (
      topic === 'history' ||
      topic === 'tool' ||
      topic === 'page' ||
      topic === 'status' ||
      topic === 'viewport'
    ) {
      actions.changed();
    }
  }

  function emit(topic: EngineTopic): void {
    switch (topic) {
      case 'history':
        setSnapshot(topic, engineHistory.snapshot());
        break;
      case 'selection':
        setSnapshot(topic, selection.get());
        break;
      case 'toolSettings':
        setSnapshot(topic, settings.snapshot());
        break;
      case 'tool':
        setSnapshot(topic, { activeId });
        break;
      case 'page':
        setSnapshot(topic, {
          index: current()?.index ?? -1,
          total: layout.pages.length,
          pageId: pages.currentId(),
        });
        break;
      case 'viewport':
        setSnapshot(topic, {
          zoom: camera.zoom(),
          fitWidth: camera.isFitWidth(),
          topPt: cameraModel.view().y,
        });
        break;
      case 'status':
        setSnapshot(topic, {
          mounted,
          readOnly: readOnly(),
          localEditCount,
          decodeFailures: [...views.values()].reduce((n, v) => n + v.index.decodeFailures, 0),
          pageUnavailable: unavailablePages.size > 0,
        });
        break;
    }
  }

  function emitGesture(event: GestureEvent): void {
    setSnapshot('gesture', {
      seq: snapshots.gesture.seq + 1,
      last: Object.freeze({
        ...event,
        ...(event.detail && { detail: Object.freeze({ ...event.detail }) }),
      }),
    });
  }

  const trace = createTraceRecorder({
    enabled: () => diagnostics.enabled,
    origin: () => origin,
    now,
    isoNow: () => new Date(clock.now()).toISOString(),
    userAgent: () => win.navigator.userAgent,
    viewport: () => ({
      ...cameraModel.viewport(),
      zoom: camera.zoom(),
      fitWidth: camera.isFitWidth(),
      pageId: pages.currentId(),
      topPt: camera.state().topPt,
    }),
  });
  function onPointer(event: RawPointerEvent): void {
    trace.tap(event);
    if (!diagnostics.enabled) return;
    const sample = event.samples.at(-1);
    diagnostics.recordPen({
      pointerType: event.pointerType,
      pressure: event.pressure,
      tiltX: sample?.tiltX ?? 0,
      tiltY: sample?.tiltY ?? 0,
      altitude: sample?.altitudeAngle ?? null,
      azimuth: sample?.azimuthAngle ?? null,
      twist: sample?.twist ?? 0,
      widthPx: event.width,
      heightPx: event.height,
    });
  }

  const toolContext: Omit<ToolContext, 'engine' | 'settings' | 'selection'> = {
    camera,
    pages,
    hit,
    overlay,
    wet,
    history: routedHistory,
    strings,
    ids: deps.ids,
    hlc: deps.hlc,
    clock,
    ...(deps.recordingClock === undefined ? {} : { recordingClock: deps.recordingClock }),
    invalidate: (id, rect) => {
      tiles.invalidate(id, rect, 'both');
    },
    haptic: (kind, at, pageId) => {
      bridge.triggerCanvasHaptic(kind, at);
      if (kind !== 'alignment' || pageId === undefined || bridge.caps.haptics) return;
      const p = toSnappedViewport(pageId, at);
      if (p !== null) tipPulse.show(p);
    },
    strokeEnd: {
      run: (candidate) =>
        filters.some((filter) => {
          try {
            return filter.onStrokeEnd(candidate);
          } catch (error) {
            console.error('[engine] stroke-end filter failed', error);
            return false;
          }
        }),
    },
    emitGesture,
    meta,
    readOnly,
  };

  function select(id: ToolId): boolean {
    if (destroyed) return false;
    if (activeId === id) return true;
    // The core never imports a tool (ruling 1.5): without a registered factory no tool is active and pen input is ignored.
    const factory = deps.tools.get(id);
    if (factory === undefined) return false;
    if (installing) {
      // An install restored a tool before the installed settings and selection exist: `install` builds it after them.
      activeId = id;
      return true;
    }
    let next: Tool;
    try {
      next = factory({ ...toolContext, engine, settings, selection });
    } catch (error) {
      console.error('[engine] tool failed to start', id, error);
      return false;
    }
    router?.endAll();
    activeTool?.deactivate();
    activeTool = next;
    activeId = id;
    dom.viewport.style.cursor = next.cursor().css;
    emit('tool');
    overlay.request();
    return true;
  }

  /** One object for every install env and extension context (ruling 1.3); no spread of `this`-bound methods. */
  const toolsApi: EngineToolRegistry = {
    register: (id, factory) => deps.tools.register(id, factory),
    ids: () => deps.tools.ids(),
    get: (id) => deps.tools.get(id),
    subscribe: (cb) => deps.tools.subscribe(cb),
    activeId: () => activeId,
    select: (id) => select(id),
  };

  function refreshBackgrounds(): void {
    const next = new Map<string, PageBackground>();
    const env = {
      paperVar: dom.paperVar,
      invalidate: (id?: string) => {
        pages.invalidateBackground(id);
      },
    };
    next.set('template', (deps.backgrounds.current('template') ?? plainBackground).create(env));
    const pdf = deps.backgrounds.current('pdf');
    if (pdf !== null) next.set('pdf', pdf.create(env));
    for (const old of backgroundByKind.values()) old.destroy();
    backgroundByKind = next;
    pages.invalidateBackground();
  }

  function refreshLayout(): void {
    const anchor = cameraState();
    const previous = layout;
    layout = computeLayout(notebook?.pages.list() ?? []);
    for (const [id, view] of views) {
      const before = previous.get(id)?.record;
      const after = layout.get(id)?.record;
      if (
        before !== undefined &&
        (after === undefined || (before.pdf === undefined) !== (after.pdf === undefined))
      ) {
        backgroundByKind.get(before.pdf === undefined ? 'template' : 'pdf')?.release(id);
      }
      if (
        before?.paper !== after?.paper ||
        before?.pdf !== after?.pdf ||
        before?.template !== after?.template
      ) {
        view.refreshEnv();
        tiles.invalidate(id, null, 'both');
      }
    }
    cameraModel.setExtent(layout);
    // Under a Pencil or mouse, the page being written on stays put, whichever page is at the top (PEN-STOP).
    const kept = cameraModel.held() ? (router?.heldPageId() ?? anchor.pageId) : undefined;
    const was = kept === undefined ? undefined : previous.get(kept)?.rect;
    const is = kept === undefined ? undefined : layout.get(kept)?.rect;
    if (was && is) cameraModel.shift(is.x - was.x, is.y - was.y);
    else if (layout.get(anchor.pageId)) camera.restore(anchor);
    pagesChanged.emit();
    emit('page');
    emit('status');
    requestFrame();
  }

  function refreshStorageState(): void {
    if (destroyed) return;
    for (const view of views.values()) view.refreshEnv();
    emit('status');
  }

  function updateTiles(settled: boolean, allowPrefetch = false): void {
    const { width, height, dpr } = cameraModel.viewport();
    const top = cameraModel.toWorld({ x: 0, y: 0 });
    const bottom = cameraModel.toWorld({ x: width, y: height });
    const currentPage = current();
    const fallback = currentPage?.index ?? 0;
    const [first, last] = layout.rangeForRows(top.y, bottom.y) ?? [fallback, fallback];
    const next = layout.pages
      .slice(Math.max(0, first - OPEN_PAGES), last + OPEN_PAGES + 1)
      .map(({ id }) => id);
    if (next.length !== wanted.length || next.some((id, i) => id !== wanted[i])) {
      wanted = next;
      pageDocs.setWanted(wanted);
    }
    // A page that failed to open retries when it becomes current (B1b-fix ruling 8).
    const currentId = currentPage?.id ?? null;
    if (currentId !== lastCurrentId) {
      lastCurrentId = currentId;
      if (currentId !== null) pageDocs.retry(currentId);
    }
    if (unavailablePages.size > 0) {
      const before = unavailablePages.size;
      for (const id of unavailablePages) {
        const index = layout.get(id)?.index;
        if (index === undefined || index < first || index > last) unavailablePages.delete(id);
      }
      if (unavailablePages.size !== before) emit('status');
    }
    const pageTiles: TilePageView[] = [];
    let needsPrefetch = false;
    for (const [id, view] of views) {
      const page = layout.get(id);
      if (
        page === undefined ||
        page.index < first - PREFETCH_PAGES ||
        page.index > last + PREFETCH_PAGES
      ) {
        if (view.dom !== null) view.unmount();
        continue;
      }
      const visible = page.index >= first && page.index <= last;
      if (view.dom === null) {
        if (!visible && !allowPrefetch) {
          needsPrefetch = true;
          continue;
        }
        view.mount(
          dom.createPage(
            id,
            strings.pageLabel(page.index + 1, layout.pages.length),
            strings.pageInkLabel,
          ),
        );
      }
      view.dom?.position(page.rect);
      view.dom?.describe(strings.pageLabel(page.index + 1, layout.pages.length), page.record.paper);
      const { x, y, w, h } = page.rect;
      function coverage(margin: number): Rect {
        const mx = (bottom.x - top.x) * margin;
        const my = (bottom.y - top.y) * margin;
        return {
          x: top.x - x - mx,
          y: top.y - y - my,
          w: bottom.x - top.x + 2 * mx,
          h: bottom.y - top.y + 2 * my,
        };
      }
      pageTiles.push({
        pageId: id,
        size: { w, h },
        origin: { x, y },
        visible: visible ? coverage(0) : null,
        margin: coverage(0.5),
      });
    }
    if (needsPrefetch && !prefetchPending) {
      prefetchPending = true;
      void deps.scheduler
        .enqueue(
          {
            lane: 'prefetch',
            label: 'Mount nearby pages',
            run() {
              prefetchPending = false;
              if (!destroyed) updateTiles(false, true);
              return false;
            },
          },
          abort.signal,
        )
        .catch((error: unknown) => {
          if (!abort.signal.aborted) console.error('[engine] page prefetch failed', error);
        });
    }
    tiles.update({
      zoom: camera.zoom(),
      dpr,
      settled,
      pages: pageTiles,
    });
  }

  function drawFrame(time: number): void {
    frame = null;
    if (destroyed) return;
    const moving = cameraModel.step(time);
    const revision = cameraModel.revision();
    if (revision !== lastRevision) {
      lastRevision = revision;
      drawnView = cameraModel.view();
      if (focusing === null) focusSettling = false;
      const { x, y } = cameraModel.translatePx();
      dom.world.style.transform = `translate(${String(x)}px, ${String(y)}px) scale(${String(camera.zoom())})`;
      const zoom = camera.zoom();
      if (zoom !== lastZoom) {
        lastZoom = zoom;
        dom.world.style.setProperty('--nen-zoom', String(zoom));
      }
      if (footerLayout !== layout) {
        footerLayout = layout;
        dom.footer.style.top = `${String(layout.contentBottom)}px`;
        dom.footer.style.left = `${String(-layout.maxPageWidth / 2)}px`;
        dom.footer.style.width = `${String(layout.maxPageWidth)}px`;
      }
      wetLayer?.refresh();
      overlay.request();
      cameraChanged.emit();
      emit('page');
      cancelSettle?.();
      cancelSettle = scheduleClockTimer(clock, SETTLE_MS, () => {
        if (destroyed) return;
        updateTiles(true);
        emit('viewport');
      });
    }
    updateTiles(false);
    if (moving) requestFrame();
  }

  function stopped(): boolean {
    return destroyed;
  }

  function requestFrame(): void {
    if (!destroyed && frame === null) frame = frames.request(drawFrame);
  }

  /**
   * The canvas box is never left scrolled. The browser scrolls it by itself to show a focused control, the caret or a
   * find-in-page match, which would move the page behind the camera's back, so the same move is made as a camera pan.
   * (`overflow: clip` would stop it, but then nothing below the page could be brought into view.) Around a focus change,
   * a scroll is dropped while the camera has moved since the last drawing: the browser measured the old one, and the
   * focus reveal moves the camera instead.
   */
  function panInsteadOfScroll(): void {
    const { scrollLeft, scrollTop } = dom.viewport;
    if (scrollLeft === 0 && scrollTop === 0) return;
    dom.viewport.scrollLeft = 0;
    dom.viewport.scrollTop = 0;
    if (returning) return;
    if (focusSettling && drawnView !== cameraModel.view()) scrollDropped = true;
    else camera.panBy(scrollLeft, scrollTop);
  }

  /**
   * The browser scrolls for focus after `focusin`, and cannot scroll above or left of the box, so what it leaves off
   * screen is brought into view a frame later, once its scroll has been counted. Focus that comes back to the element
   * that last had it, and not by Tab, was given back by the app (Find, a menu, a sheet, the Zoom Box) or by the window:
   * the user did not ask to go there, so the page stays where it is.
   */
  function onFocusIn(event: FocusEvent): void {
    const target = event.target as Element;
    returning = target === focused && !tabbing;
    tabbed = tabbing;
    tabbing = false;
    focused = target;
    focusing = returning ? null : target;
    focusSettling = !returning;
    scrollDropped = false;
    if (focusFrame !== null) frames.cancel(focusFrame);
    focusFrame = frames.request(settleFocus);
  }

  function onTabKey(event: KeyboardEvent): void {
    tabbing = event.type === 'keydown' && event.key === 'Tab' && !event.ctrlKey && !event.metaKey;
  }

  /** The Tab's keyup can be lost (to the browser's own controls, another app), so it does not outlive these. */
  function forgetTab(): void {
    tabbing = false;
  }

  /** WebKit may make its focus scroll before this frame or after it, so the reveal cannot count on either order. */
  function settleFocus(): void {
    focusFrame = null;
    panInsteadOfScroll();
    revealFocused();
    clearFocused();
    focusing = null;
    returning = false;
    // With a pan still to draw, the drawing ends the settling: a browser scroll until then was measured without it.
    if (drawnView === cameraModel.view()) focusSettling = false;
  }

  function revealFocused(): void {
    const target = focusing;
    if (target === null || target !== container.ownerDocument.activeElement) return;
    const { x, y, width: w, height: h, right, bottom } = target.getBoundingClientRect();
    const box = dom.viewport.getBoundingClientRect();
    const shows = right > box.left && x < box.right && bottom > box.top && y < box.bottom;
    if (shows && !scrollDropped) return;
    camera.reveal({ x, y, w, h }, { marginPx: 24, measuredOnScreen: true });
  }

  /**
   * A control reached by Tab is moved out from under the bars (FOCUS-CLEAR). Never under a Pencil or mouse contact,
   * which holds the page.
   */
  function clearFocused(): void {
    const target = focusing;
    if (!tabbed || cameraModel.held()) return;
    if (target === null || target !== container.ownerDocument.activeElement) return;
    const { x, y, width: w, height: h } = target.getBoundingClientRect();
    const at = whereNow({ x, y, w, h });
    const box = dom.viewport.getBoundingClientRect();
    const vv = win.visualViewport;
    panClearOfBars(
      dom.viewport,
      { left: at.x, top: at.y, right: at.x + at.w, bottom: at.y + at.h },
      {
        left: box.left,
        right: box.right,
        top: Math.max(box.top, vv?.offsetTop ?? 0),
        bottom: Math.min(box.bottom, vv ? vv.offsetTop + vv.height : Infinity),
      },
      (dy) => {
        const before = cameraModel.view();
        camera.panBy(0, dy);
        return (cameraModel.view().y - before.y) * before.zoom;
      },
    );
  }

  function measure(): void {
    const { left, top, width, height } =
      host.measure?.(dom.viewport) ?? dom.viewport.getBoundingClientRect();
    origin = { left, top };
    const dpr = win.devicePixelRatio || 1;
    cameraModel.setViewport({ width, height, dpr });
    dom.wet.style.width = `${String(width)}px`;
    dom.wet.style.height = `${String(height)}px`;
    dom.wet.width = Math.ceil(width * dpr);
    dom.wet.height = Math.ceil(height * dpr);
    wetLayer?.refresh();
    overlay.request();
    requestFrame();
  }

  /**
   * The page a selection image is drawn from (ruling 3): the selection's own page, else the open page that holds
   * one of the ids, else the current page.
   */
  function selectionPageId(ids: readonly string[]): string | null {
    const owner = selection.get().pageId;
    if (owner !== null) return owner;
    for (const id of pageDocs.openIds()) {
      const page = pageDocs.get(id);
      if (
        page !== null &&
        ids.some((key) => page.stroke(key) !== null || page.item(key) !== null)
      ) {
        return id;
      }
    }
    return current()?.record.id ?? null;
  }

  function renderSelection(ids: readonly string[], scale: number): Promise<Blob> {
    const pageId = selectionPageId(ids);
    const record = pageId === null ? undefined : layout.get(pageId)?.record;
    const page = record === undefined ? null : pageDocs.get(record.id);
    if (!record || !page || !Number.isFinite(scale) || scale <= 0) {
      return Promise.reject(new Error('Selection requires an open page and a positive scale'));
    }
    const { widthPx, heightPx } = renderedPageSize(record, scale);
    if (Math.max(widthPx, heightPx) > MAX_CANVAS_SIDE_PX) {
      return Promise.reject(new Error('Selection image exceeds the canvas size limit'));
    }
    const wanted = new Set(ids);
    const accessor = {
      ...page,
      strokeIds: () => page.strokeIds().filter((id) => wanted.has(id)),
      items: () => page.items().filter((item) => wanted.has(item.id)),
    };
    const draw = (flat: ReadonlyMap<string, FlatPainter>): Promise<Blob> => {
      const canvas = makeCanvas();
      const scratch = createHighlighterScratch(makeCanvas);
      // The canvas is released once encoded (or on a synchronous failure), never while `toBlob` may still read it.
      const release = () => {
        canvas.width = canvas.height = 0;
      };
      return new Promise<Blob>((resolve, reject) => {
        canvas.width = widthPx;
        canvas.height = heightPx;
        try {
          const ctx = canvas.getContext('2d');
          if (ctx === null) throw new Error('Selection image requires a 2D context');
          const itemEnv = pages.itemEnv(record.id);
          renderPageToCanvas(ctx, record, scale, {
            accessor,
            background: null,
            scratch,
            items: deps.items,
            flat,
            ...(itemEnv && { itemEnv }),
            ...(host.makePath && { makePath: host.makePath }),
          });
          canvas.toBlob((blob) => {
            release();
            if (blob === null) reject(new Error('Unable to encode the selection image'));
            else resolve(blob);
          }, 'image/png');
        } catch (error) {
          release();
          reject(error instanceof Error ? error : new Error(String(error)));
        } finally {
          scratch.destroy();
        }
      });
    };
    // DOM-layer items (typed text) are laid out and their fonts loaded first (C2b), then drawn over the ink; an
    // ink-only selection draws at once, as before. A prepare that fails rejects: no image leaves out its text.
    const prepares: Promise<readonly [string, FlatPainter | null]>[] = [];
    for (const { item, kind } of layerItems(accessor.items(), deps.items).dom) {
      if (kind.flatRender === undefined) continue;
      // A kind that throws before it returns its promise rejects the same way.
      const prepared = new Promise<FlatPainter | null>((resolve) => {
        resolve(kind.flatRender?.(item, { page, pageSize: record.size }) ?? null);
      });
      prepares.push(prepared.then((paint) => [item.id, paint] as const));
    }
    if (prepares.length === 0) return draw(new Map());
    return Promise.all(prepares).then((entries) => {
      const flat = new Map<string, FlatPainter>();
      for (const [id, paint] of entries) if (paint !== null) flat.set(id, paint);
      return draw(flat);
    });
  }

  /**
   * Runs the installs and extensions, then builds the tool one of them selected, else the default (ruling 1.4). A
   * missing default factory leaves no tool active: pen input is ignored and nothing throws.
   */
  function install(): void {
    installing = true;
    try {
      runInstalls();
    } finally {
      installing = false;
    }
    const selected = activeId;
    activeId = null;
    if (selected === null || !select(selected)) select(DEFAULT_TOOL_ID);
  }

  function runInstalls(): void {
    const shared = {
      tools: toolsApi,
      actions,
      history: routedHistory,
      hit,
      overlay,
      camera,
      pages,
      prefs: deps.prefs,
      device,
      ids: deps.ids,
      hlc: deps.hlc,
      clock,
      strings,
      status: { readOnly },
      emit,
    };
    const tools = installTools({ ...shared, wet });
    if (tools !== null) {
      settings = tools.settings;
      cleanup.push(() => {
        tools.destroy();
      });
    }
    const selectionInstall = installSelection({
      ...shared,
      items: deps.items,
      model,
      haptic: (kind, at) => {
        bridge.triggerCanvasHaptic(kind, at);
      },
      excludeFromTiles: (id, ids) => exclusions.exclude(id, ids),
      setPointerInterceptor(fn) {
        interceptor = fn;
        return () => {
          if (interceptor === fn) interceptor = null;
        };
      },
      renderSelection,
    });
    if (selectionInstall !== null) {
      selection = selectionInstall.selection;
      cleanup.push(() => {
        selectionInstall.destroy();
      });
    }
    const gestures = installGestures({
      ...shared,
      bridge,
      scheduler: deps.scheduler,
      announce: (message) => {
        deps.announce(message);
      },
      emitGesture,
      pullRoom: () => cameraModel.roomBelow(),
      setPull: (progress) => {
        setSnapshot('pull', { progress });
      },
      router: {
        reclassifyAsPalm: (id) => router?.reclassifyAsPalm(id),
        setSpacePanActive: (active) => router?.setSpacePanActive(active),
      },
    });
    if (gestures !== null)
      cleanup.push(() => {
        gestures.destroy();
      });
    let dragStart: CameraState | null = null;
    const root = container.ownerDocument.documentElement;
    router = createRouter({
      viewport: dom.viewport,
      window: win,
      clock,
      onVisibility: (cb) => bridge.onVisibility(cb),
      recognizer: gestures?.recognizer ?? minimalPanPinch,
      palm: gestures?.palm ?? null,
      host: {
        tool: () => (readOnly() || history.busy ? null : activeTool),
        interceptor: () => (readOnly() || history.busy ? null : interceptor),
        ownerAt: (x, y, draws = false) => {
          const owner = pages.pageAt({ x, y });
          if (owner === null || readOnly() || pageDocs.get(owner.pageId) !== null) return owner;
          // The page document is not open: refuse the contact before any ink is drawn (never drop a stroke silently).
          // Only a contact that would draw or claim gets the notice, and a failed page retries now (ruling 8).
          if (draws) {
            pageDocs.retry(owner.pageId);
            const first = unavailablePages.size === 0;
            unavailablePages.add(owner.pageId);
            if (first) {
              deps.announce(deps.strings.pageUnavailable);
              emit('status');
            }
          }
          return null;
        },
        toPage: (id, x, y) => layout.toPage(id, clientToWorld({ x, y })) ?? { x: 0, y: 0 },
        config: () => config,
        get caps() {
          return bridge.caps;
        },
        markPenSeen: () => {
          device.markPenSeen();
        },
        setPenActive(active) {
          container.toggleAttribute('data-pen-active', active);
          if (active) {
            container.dataset.penActive = 'true';
            root.dataset.penActive = 'true';
          } else {
            delete root.dataset.penActive;
          }
        },
        beginContact: () => deps.scheduler.beginContact(),
        isCanvasTarget: (target) => target instanceof Node && dom.viewport.contains(target),
        screen: () => ({ width: win.innerWidth, height: win.innerHeight }),
        invoke: (id, point) => {
          void actions.invoke(id, { screen: 'editor', source: 'gesture', point });
        },
        onMoveTimed: (ms, count, predicted) => {
          diagnostics.recordMove(ms, count, predicted);
        },
        tap: onPointer,
        now,
        camera: {
          begin() {
            dragStart = cameraState();
            dom.world.style.willChange = 'transform';
            cameraModel.stopAnimation();
          },
          // The router speaks in content direction (content follows the fingers and the cursor); the camera model
          // moves the camera, so drags and flings are negated here (B1b-fix ruling 5.1). Wheel scrolling below
          // keeps the platform direction.
          dragBy(x, y) {
            cameraModel.dragBy(-x, -y);
            requestFrame();
          },
          zoomAt: (factor, x, y) => {
            camera.zoomBy(factor, { x, y });
          },
          release(x, y) {
            dom.world.style.willChange = '';
            cameraModel.release(-x, -y, now());
            requestFrame();
          },
          scrollBy: (x, y) => {
            camera.panBy(x, y);
          },
          rollback() {
            dom.world.style.willChange = '';
            if (dragStart !== null) camera.restore(dragStart);
          },
          hold() {
            holds += 1;
            cameraModel.hold();
          },
          unhold() {
            cameraModel.unhold(now());
            requestFrame();
          },
        },
      },
    });
    cleanup.push(
      settings.subscribe(() => {
        emit('toolSettings');
      }),
      selection.subscribe(() => {
        emit('selection');
      }),
    );
    emit('toolSettings');
    emit('selection');
    for (const [id, factory] of filterFactories) {
      try {
        filters.push(factory({ ...toolContext, engine, settings, selection }));
      } catch (error) {
        console.error('[engine] stroke-end filter installation failed', id, error);
      }
    }
    for (const [id, factory] of extensionFactories) {
      try {
        const extension = factory({
          ...shared,
          engine,
          notebookId,
          selection,
          items: deps.items,
          model,
          announce: (message) => {
            deps.announce(message);
          },
        });
        cleanup.push(() => {
          extension.destroy();
        });
      } catch (error) {
        console.error('[engine] extension failed', id, error);
      }
    }
  }

  let config = resolveRouterConfig(device.palm, diagnostics.predictionOverride);

  async function mount(): Promise<void> {
    if (destroyed) return;
    container.append(dom.viewport);
    measure();
    const wetContext = dom.wet.getContext('2d');
    if (wetContext !== null) {
      wetLayer = createWetLayer({
        ctx: wetContext,
        size: () => ({ widthPx: dom.wet.width, heightPx: dom.wet.height }),
        ...(host.makePath && { makePath: host.makePath }),
        now,
        placement(id) {
          const page = layout.get(id);
          const placement = toViewport(id, { x: 0, y: 0 });
          if (page === undefined || placement === null) return null;
          const { dpr } = cameraModel.viewport();
          const scale = dpr * camera.zoom();
          const dark = background(id)?.tone(page.record) === 'dark';
          return {
            scale,
            originX: Math.round(dpr * placement.x + pageSnapOffsetPx(page.rect.x, scale)),
            originY: Math.round(dpr * placement.y + pageSnapOffsetPx(page.rect.y, scale)),
            size: page.rect,
            tone: dark ? 'dark' : 'light',
            ...(dark ? { darkPaperHex: dom.paperVar(page.record.paper, '--paper-surface') } : {}),
          };
        },
      });
    }
    const doc = await docs.open(nbId);
    if (abort.signal.aborted) {
      docs.release(nbId);
      return;
    }
    notebookOpened = true;
    notebook = notebookOf(doc, model);
    cleanup.push(history.attach(nbId, doc), notebook.observe(refreshLayout));
    refreshBackgrounds();
    refreshLayout();
    const initialCamera = deps.initial?.camera;
    const initialPage = deps.initial?.pageId ?? initialCamera?.pageId;
    if (initialCamera && initialCamera.pageId === initialPage) camera.restore(initialCamera);
    else if (initialPage) pages.scrollToPage(initialPage);
    // Q1 (R7): the HUD's prediction override re-resolves the router config; the HUD's predict line shows the caps.
    const refreshConfig = () => {
      config = resolveRouterConfig(device.palm, diagnostics.predictionOverride);
      diagnostics.setPredictionCaps(config);
    };
    const refreshDevice = () => {
      refreshConfig();
      bridge.setEdgeDeferral(device.edgeProtection);
    };
    refreshDevice();
    cleanup.push(
      device.subscribe(refreshDevice),
      diagnostics.onPredictionOverride(refreshConfig),
      deps.backgrounds.subscribe(refreshBackgrounds),
      deps.items.subscribe(() => {
        for (const view of views.values()) view.refreshItems();
      }),
    );
    win.addEventListener('resize', measure);
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    resize?.observe(dom.viewport);
    dom.viewport.addEventListener('scroll', panInsteadOfScroll);
    dom.viewport.addEventListener('focusin', onFocusIn);
    win.addEventListener('keydown', onTabKey, true);
    win.addEventListener('keyup', onTabKey, true);
    win.addEventListener('pointerdown', forgetTab, true);
    // Not capturing: only the window's own blur, not the blur of whatever the Tab leaves.
    win.addEventListener('blur', forgetTab);
    win.document.addEventListener('visibilitychange', forgetTab);
    const onMotion = () => {
      cameraModel.setReducedMotion(motion?.matches ?? false);
      requestFrame();
    };
    motion?.addEventListener('change', onMotion);
    cleanup.push(() => {
      win.removeEventListener('resize', measure);
      resize?.disconnect();
      dom.viewport.removeEventListener('scroll', panInsteadOfScroll);
      dom.viewport.removeEventListener('focusin', onFocusIn);
      win.removeEventListener('keydown', onTabKey, true);
      win.removeEventListener('keyup', onTabKey, true);
      win.removeEventListener('pointerdown', forgetTab, true);
      win.removeEventListener('blur', forgetTab);
      win.document.removeEventListener('visibilitychange', forgetTab);
      if (focusFrame !== null) frames.cancel(focusFrame);
      motion?.removeEventListener('change', onMotion);
    });
    updateTiles(true);
    install();
    const { height } = cameraModel.viewport();
    const top = cameraModel.toWorld({ x: 0, y: 0 }).y;
    const bottom = cameraModel.toWorld({ x: 0, y: height }).y;
    const visible = layout.rangeForRows(top, bottom);
    if (visible !== null) {
      await Promise.all(
        layout.pages.slice(visible[0], visible[1] + 1).map(({ id }) => pageDocs.opened(id)),
      );
    }
    if (stopped()) return;
    updateTiles(true);
    await tiles.whenVisibleDrawn();
    if (stopped()) return;
    mounted = true;
    emit('viewport');
    emit('status');
  }

  async function destroy(): Promise<void> {
    destroyed = true;
    abort.abort();
    if (frame !== null) frames.cancel(frame);
    cancelSettle?.();
    router?.destroy();
    activeTool?.deactivate();
    for (const callback of cleanup.reverse()) {
      try {
        callback();
      } catch (error) {
        console.error('[engine] cleanup failed', error);
      }
    }
    for (const filter of filters.reverse()) {
      try {
        filter.destroy?.();
      } catch (error) {
        console.error('[engine] filter cleanup failed', error);
      }
    }
    diagnostics.destroy();
    trace.stop();
    wet.clear();
    dom.wet.width = dom.wet.height = 0;
    overlay.destroy();
    tipPulse.destroy();
    exclusions.clear();
    const closingDocs = pageDocs.destroy();
    tiles.destroy();
    // The highlighter scratch (512 × 512) and the pool's released canvases go with the engine (ruling 12).
    renderer.destroy();
    pool.destroy();
    for (const instance of backgroundByKind.values()) instance.destroy();
    backgroundByKind.clear();
    engineHistory.destroy();
    history.destroy();
    if (notebookOpened) docs.release(nbId);
    bridge.setEdgeDeferral('none');
    delete container.dataset.penActive;
    dom.viewport.remove();
    mounted = false;
    emit('status');
    signals.clear();
    cameraChanged.clear();
    pagesChanged.clear();
    await Promise.all([closingDocs, mountPromise?.catch(() => undefined)]);
  }

  const engine: Engine = {
    mount: () => (mountPromise ??= mount()),
    destroy: () => (destroyPromise ??= destroy()),
    history: routedHistory,
    subscribe: (topic, cb) =>
      signals.subscribe((changed) => {
        if (topic === changed) cb();
      }),
    getSnapshot: (topic) => snapshots[topic],
  };
  cleanup.push(
    ...registerEngineActions({
      actions,
      strings,
      camera,
      pages,
      history: engineHistory,
      enabled: () => !destroyed,
      readOnly,
      activeId: () => activeId,
      select,
      hasTool: (id) => deps.tools.get(id) !== undefined,
    }),
    // `tool.select:ballpoint` is enabled only while a factory is registered for it.
    deps.tools.subscribe(() => {
      actions.changed();
    }),
  );
  runtimes.set(engine, {
    camera,
    pages,
    diagnostics,
    trace,
    footer: dom.footer,
    refreshStorageState,
    refuseWrites() {
      writesRefused = true;
    },
    router: () => router,
    tileBytes: () => tiles.bytes(),
  });
  return engine;
}
