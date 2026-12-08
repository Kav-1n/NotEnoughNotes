import { createEngine } from '@/engine';
import { createActionRegistry } from '@/engine/actions';
import { BALLPOINT_ID, createBallpoint } from '@/engine/tools/ballpoint';
import { engineRuntime } from '@/engine/core/engine';
import type { DiagnosticsSnapshot } from '@/engine/diagnostics/diagnostics';
import { probeCanvases } from '@/engine/diagnostics/probe';
import {
  createBackgroundRegistry,
  createEngineExtensionRegistry,
  createItemKindRegistry,
  createStrokeFilterRegistry,
  createToolRegistry,
} from '@/engine/registries';
import { parseTrace, replayTrace, type NenTrace } from '@/engine/traces/trace';
import { monotonicNow, systemClock } from '@/lib/clock';
import { createIdFactory } from '@/lib/ids';
import { createFrameSource, createScheduler } from '@/lib/scheduler';
import { createOriginRegistry, notebookDocId, notebookOf, prefsOf } from '@/model';
import { createWebBridge } from '@/platform';
import { createDocBroadcast, createDocStore, loadDevice, openLocalStore } from '@/storage';

interface HarnessTrace {
  start(): void;
  stop(): NenTrace | null;
  replay(trace: unknown, paced?: boolean): Promise<number>;
}

declare global {
  interface NenHarnessHooks {
    trace?: HarnessTrace;
    probe?: (x: number, y: number) => ReturnType<typeof probe>;
    diagnostics?: () => DiagnosticsSnapshot;
    snapshot?: ReturnType<typeof createEngine>['getSnapshot'];
    strokeIds?: () => string[];
  }
}

function probe(container: HTMLElement, x: number, y: number) {
  const layers = [
    ...container.querySelectorAll<HTMLCanvasElement>('canvas.base, canvas.ink, canvas.wet'),
  ];
  const rank = (canvas: HTMLCanvasElement) =>
    canvas.classList.contains('wet') ? 2 : canvas.classList.contains('ink') ? 1 : 0;
  layers.sort((a, b) => rank(a) - rank(b));
  return probeCanvases(layers, x, y);
}

let webBridge: ReturnType<typeof createWebBridge> | undefined;

export async function mountHarness(
  container: HTMLElement,
  hooks: NenHarnessHooks,
  signal: AbortSignal,
) {
  const signalAborted = () => signal.aborted;
  const pages = new URLSearchParams(window.location.search).get('pages') === '100' ? 100 : 1;
  const notebookId = pages === 1 ? 'ink-harness' : 'ink-harness-100';
  const nbId = notebookDocId(notebookId);
  const clock = systemClock;
  const ids = createIdFactory();
  const frames = createFrameSource();
  const scheduler = createScheduler({ clock, frames });
  const origins = createOriginRegistry();
  const store = await openLocalStore({
    name: 'nen-ink-harness',
    indexedDB: window.indexedDB,
    clock,
  });
  if (signalAborted()) {
    store.close();
    return;
  }
  const device = await loadDevice(store, { clock, ids });
  const broadcast = createDocBroadcast('nen-ink-harness');
  const docs = createDocStore({
    store,
    scheduler,
    hlc: device.hlc,
    clock,
    frames,
    broadcast,
    origins,
  });
  const model = {
    origins,
    hlc: device.hlc,
    clock,
    ids,
    deviceId: device.deviceId,
    isReadOnly: (id: Parameters<typeof docs.isReadOnly>[0]) => docs.isReadOnly(id),
  };
  const notebookDoc = await docs.open(nbId);
  const notebook = notebookOf(notebookDoc, model);
  if (notebook.pages.list().length === 0) {
    notebook.ensureMeta({}, 'seed');
    for (let i = 0; i < pages; i += 1) {
      notebook.pages.create({ id: `${notebookId}-page-${String(i + 1)}` }, 'seed');
    }
  }
  docs.release(nbId);
  const prefsDoc = await docs.open('prefs');
  const bridge = (webBridge ??= createWebBridge());
  let penSeen = false;
  // The engine core imports no tool (B1b-fix ruling 1.6): the harness registers the ballpoint it draws with.
  const tools = createToolRegistry();
  tools.register(BALLPOINT_ID, createBallpoint);
  const engine = createEngine({
    container,
    notebookId,
    clock,
    ids,
    hlc: device.hlc,
    docs,
    model,
    scheduler,
    bridge,
    prefs: prefsOf(prefsDoc, model),
    actions: createActionRegistry(),
    tools,
    backgrounds: createBackgroundRegistry(),
    items: createItemKindRegistry(),
    strokeFilters: createStrokeFilterRegistry(),
    extensions: createEngineExtensionRegistry(),
    device: {
      oneFingerMode: 'scroll',
      palm: {},
      hoverPreview: true,
      handedness: 'right',
      get penSeen() {
        return penSeen;
      },
      markPenSeen() {
        penSeen = true;
      },
      subscribe: () => () => undefined,
      edgeProtection: 'none',
    },
    strings: {
      pageUnavailable: 'Page unavailable',
      undo: 'Undo',
      redo: 'Redo',
      ballpoint: 'Pen',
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
    announce: () => undefined,
  });
  function dispose(): void {
    void (async () => {
      try {
        await engine.destroy();
        docs.release('prefs');
        await docs.flush();
      } finally {
        docs.destroy();
        broadcast.close();
        store.close();
      }
    })().catch((error: unknown) => {
      console.error('[harness] cleanup failed', error);
    });
  }
  if (signal.aborted) {
    dispose();
    return;
  }
  signal.addEventListener('abort', dispose, { once: true });
  const runtime = engineRuntime(engine);
  if (!runtime) throw new Error('Missing harness engine runtime');
  try {
    await engine.mount();
  } catch (error) {
    signal.removeEventListener('abort', dispose);
    dispose();
    throw error;
  }
  if (signalAborted()) return;
  runtime.diagnostics.setEnabled(true);
  hooks.trace = {
    start() {
      runtime.trace.start();
    },
    stop: () => runtime.trace.stop(),
    replay(input, paced) {
      const router = runtime.router();
      const viewport = container.querySelector('.viewport');
      if (!router || !viewport) return Promise.reject(new Error('Harness editor is closed'));
      const { left, top } = viewport.getBoundingClientRect();
      return replayTrace(parseTrace(input), {
        origin: { left, top, t0: monotonicNow(clock) },
        inject: (event) => {
          router.inject(event);
        },
        ...(paced
          ? { wait: (ms) => new Promise<void>((resolve) => window.setTimeout(resolve, ms)) }
          : {}),
      });
    },
  };
  hooks.probe = (x, y) => probe(container, x, y);
  hooks.diagnostics = () => runtime.diagnostics.snapshot();
  hooks.snapshot = (topic) => engine.getSnapshot(topic);
  hooks.strokeIds = () => {
    const id = runtime.pages.currentId();
    return id === null ? [] : (runtime.pages.page(id)?.strokeIds() ?? []);
  };
}
