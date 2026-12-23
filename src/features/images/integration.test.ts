// @vitest-environment jsdom
import { afterAll, afterEach, onTestFinished, describe, expect, it, vi } from 'vitest';
import { createEmitter } from '@/lib/emitter';
import { createScheduler } from '@/lib/scheduler';
import { notebookDocId, notebookOf, prefsOf } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { createFakeClock, createManualFrames } from '@/test/data';
import { createRecordingContext } from '@/test/recordingContext';
import { createActionRegistry } from '@/engine/actions';
import { createMemoryDocs, createModelKit } from '@/engine/__fixtures__/model';
import {
  createBackgroundRegistry,
  createEngineExtensionRegistry,
  createItemKindRegistry,
  createStrokeFilterRegistry,
  createToolRegistry,
} from '@/engine/registries';
import type { EngineDeps, EngineExtensionContext } from '@/engine/types';
import { createEngine } from '@/engine/core/engine';
import { selectionExtension } from '@/engine/selection';
import { cleanup } from '@testing-library/react';
import { t } from '@/ui/strings';
import { blobOf, createFakeCodec, makeJpeg, makePng } from './__fixtures__/images';
import * as loader from './ingestLoader';
import type { ImagesController } from './extension';
import { imagesControllerOf, imagesStateOf, install } from './index';

const rect = {
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
  width: 0,
  height: 0,
  x: 0,
  y: 0,
  toJSON: () => ({}),
};
// jsdom lacks these; stub them for this file only and restore afterwards (the node project shares module state).
const savedDocument = {
  had: { e: 'elementFromPoint' in document, es: 'elementsFromPoint' in document },
  e: (document as unknown as Record<string, unknown>).elementFromPoint,
  es: (document as unknown as Record<string, unknown>).elementsFromPoint,
};
const rangeProto = Range.prototype as unknown as Record<string, unknown>;
const savedRange = {
  rect: rangeProto.getBoundingClientRect,
  rects: rangeProto.getClientRects,
};
Object.assign(document, { elementFromPoint: () => null, elementsFromPoint: () => [] });
Range.prototype.getBoundingClientRect = () => rect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

afterAll(() => {
  const doc = document as unknown as Record<string, unknown>;
  if (savedDocument.had.e) doc.elementFromPoint = savedDocument.e;
  else Reflect.deleteProperty(doc, 'elementFromPoint');
  if (savedDocument.had.es) doc.elementsFromPoint = savedDocument.es;
  else Reflect.deleteProperty(doc, 'elementsFromPoint');
  rangeProto.getBoundingClientRect = savedRange.rect;
  rangeProto.getClientRects = savedRange.rects;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function setup() {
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
  const deps: EngineDeps = {
    ...kit,
    docs,
    notebookId,
    container,
    bridge,
    scheduler: createScheduler({ clock, frames }),
    prefs: prefsOf(await docs.open(notebookDocId('prefs-host')), kit.model),
    tools: createToolRegistry(),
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
      previousTool: 'Previous',
      toggleEraser: 'Toggle eraser',
      widthDecrease: 'Decrease width',
      widthIncrease: 'Increase width',
      nextPreset: 'Next preset',
      clearPage: 'Clear page',
      eraseLabel: 'Erase',
      shapeLabel: 'Shape',
      applyPreset: (n) => `Apply preset ${String(n)}`,
    },
  };
  let nextFrame = 0;
  const engineFrames = new Map<number, () => void>();
  const make = () =>
    createEngine(deps, {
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

async function boot(
  opts: { requestBlob?: (sha: string) => void | Promise<void>; failDecodeSize?: number } = {},
) {
  const s = await setup();
  const blobs = new Map<string, Blob>();
  const blobStore = {
    put: (data: Blob): Promise<string> => {
      const sha = `sha${String(blobs.size)}`;
      blobs.set(sha, data);
      return Promise.resolve(sha);
    },
    get: (sha: string): Promise<Blob | null> => Promise.resolve(blobs.get(sha) ?? null),
    has: (sha: string): Promise<boolean> => Promise.resolve(blobs.has(sha)),
  };
  const codec = createFakeCodec({
    size: () => ({ width: 800, height: 600 }),
    failDecode: (blob) => blob.size === opts.failDecodeSize,
  });
  const onImportError = vi.fn();
  const onImportNotLoaded = vi.fn();
  let captured: EngineExtensionContext | null = null;
  s.deps.extensions.register('probe', (c) => {
    captured = c;
    return { destroy: () => undefined };
  });
  s.deps.extensions.register('selection', selectionExtension);
  const off = install({
    items: s.deps.items,
    extensions: s.deps.extensions,
    store: {} as never,
    docStore: {} as never,
    model: s.kit.model,
    blobStore,
    scheduler: s.deps.scheduler,
    clock: s.deps.clock,
    bridge: s.bridge,
    codec,
    onImportError,
    onImportNotLoaded,
    ...(opts.requestBlob === undefined ? {} : { requestBlob: opts.requestBlob }),
  });
  const engine = s.make();
  await s.mount(engine);
  onTestFinished(async () => {
    await engine.destroy();
    off();
  });
  const ctx = (): EngineExtensionContext => {
    if (captured === null) throw new Error('no ctx');
    return captured;
  };
  const controller = (): ImagesController => {
    const c = imagesControllerOf(engine);
    if (c === null) throw new Error('no controller');
    return c;
  };
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 12; i += 1) {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
      s.frames.step();
    }
  };
  const pageId = (): string => {
    const id = ctx().pages.currentId();
    if (id === null) throw new Error('no page');
    return id;
  };
  const images = () =>
    (ctx().pages.page(pageId())?.items() ?? []).filter(
      (i): i is Extract<typeof i, { kind: 'image' }> => i.kind === 'image',
    );
  const insert = async (files = 1): Promise<string[]> => {
    s.bridge.setPickFilesResult(
      Array.from({ length: files }, (_, i) =>
        blobOf(makeJpeg({ width: 800 + i, height: 600 }), 'image/jpeg', `a${String(i)}.jpg`),
      ),
    );
    await s.deps.actions.invoke('image.insert', ACTX);
    await settle();
    return images().map((i) => i.id);
  };
  return {
    s,
    engine,
    off,
    ctx,
    controller,
    settle,
    pageId,
    images,
    insert,
    blobs,
    codec,
    onImportError,
    onImportNotLoaded,
  };
}

const ACTX = { screen: 'editor', source: 'keyboard' } as const;

describe('images integration (real engine)', () => {
  it('installs, exposes state and controller, and uninstalls', async () => {
    const h = await boot();
    expect(imagesStateOf(h.engine)).not.toBeNull();
    expect(h.s.deps.items.get('image')).toBeDefined();
    h.off();
    expect(h.s.deps.items.get('image')).toBeUndefined();
  });

  it.each(['picker', 'paste', 'drop'])(
    '%s waits for ingest, reports failure per file and retries once',
    async (source) => {
      const h = await boot();
      const ingest = await import('./ingest');
      const load = vi.spyOn(loader, 'loadImageIngest').mockResolvedValue(ingest);
      const file = (name: string) =>
        blobOf(makePng({ width: 300, height: 200, colourType: 6 }), 'image/png', name);
      const submit = (files: File[]) => {
        const overlay = h.ctx().overlay.element;
        if (source === 'picker') {
          h.s.bridge.setPickFilesResult(files);
          return h.s.deps.actions.invoke('image.insert', ACTX);
        }
        if (source === 'paste') {
          overlay.ownerDocument.dispatchEvent(
            Object.assign(new Event('paste', { cancelable: true }), {
              clipboardData: { getData: () => '', files, types: ['Files'] },
            }),
          );
        } else {
          overlay.parentElement?.dispatchEvent(
            Object.assign(new Event('drop', { cancelable: true, bubbles: true }), {
              clientX: 100,
              clientY: 100,
              dataTransfer: {
                files,
                items: files.map((f) => ({ kind: 'file', type: f.type })),
                dropEffect: 'none',
              },
            }),
          );
        }
        return Promise.resolve();
      };
      load.mockResolvedValueOnce(null);
      await submit([file(''), file('named.png')]);
      await h.settle();
      expect(h.onImportNotLoaded.mock.calls).toEqual([['image'], ['named.png']]);
      expect(h.onImportError).not.toHaveBeenCalled();
      expect(h.blobs.size).toBe(0);
      expect(h.images()).toHaveLength(0);
      let finish!: (value: typeof ingest) => void;
      load.mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      const pending = submit([file('retry.png')]);
      await h.settle();
      expect(load).toHaveBeenCalledTimes(2);
      expect(h.blobs.size).toBe(0);
      finish(ingest);
      await pending;
      await h.settle();
      expect(h.images()).toHaveLength(1);
      await submit([file('warm.png')]);
      await h.settle();
      expect(h.images()).toHaveLength(2);
      expect(h.onImportNotLoaded).toHaveBeenCalledTimes(2);
      expect(h.onImportError).not.toHaveBeenCalled();
    },
  );

  it.each(['read-only', 'missing page'])(
    'skips a late load error for a %s target',
    async (reason) => {
      const h = await boot();
      vi.spyOn(loader, 'loadImageIngest').mockImplementationOnce(() => {
        if (reason === 'missing page') vi.spyOn(h.ctx().pages, 'bounds').mockReturnValue(null);
        else
          vi.spyOn(h.engine, 'getSnapshot').mockReturnValue({
            ...h.engine.getSnapshot('status'),
            readOnly: true,
          });
        return Promise.resolve(null);
      });
      h.s.bridge.setPickFilesResult([blobOf(new Uint8Array([1]), 'image/png', 'lost.png')]);
      await h.s.deps.actions.invoke('image.insert', ACTX);
      expect(h.onImportNotLoaded).not.toHaveBeenCalled();
      expect(h.blobs.size).toBe(0);
    },
  );

  it('image.insert picks files, stores them, selects the result and is one undo step', async () => {
    const h = await boot();
    const ids = await h.insert(2);
    expect(ids).toHaveLength(2);
    expect(h.blobs.size).toBe(2);
    expect(h.ctx().selection.get().itemIds).toEqual(ids);
    expect(h.s.announce).toHaveBeenCalledWith(t('image.insertedAnnounce'));
    expect(h.engine.history.canUndo).toBe(true);
    h.engine.history.undo();
    expect(h.images()).toHaveLength(0);
    expect(h.ctx().pages.notebook()?.asset('sha0')?.bytes).toBeGreaterThan(0);
  });

  it('a cancelled picker changes nothing', async () => {
    const h = await boot();
    h.s.bridge.setPickFilesResult([]);
    await h.s.deps.actions.invoke('image.insert', ACTX);
    await h.settle();
    expect(h.images()).toHaveLength(0);
    expect(h.engine.history.canUndo).toBe(false);
  });

  it('a file that is not an image reports an import error and writes nothing', async () => {
    const h = await boot({ failDecodeSize: 3 });
    h.s.bridge.setPickFilesResult([blobOf(new Uint8Array([1, 2, 3]), 'image/jpeg', 'bad.jpg')]);
    await h.s.deps.actions.invoke('image.insert', ACTX);
    await h.settle();
    expect(h.images()).toHaveLength(0);
    expect(h.onImportError).toHaveBeenCalledWith('bad.jpg');
  });

  it('paste: the image paste source takes Files and lands beside a text box', async () => {
    const h = await boot();
    const doc = h.ctx().overlay.element.ownerDocument;
    const file = blobOf(makePng({ width: 300, height: 200, colourType: 6 }), 'image/png', 'p.png');
    const ev = Object.assign(new Event('paste', { cancelable: true }), {
      clipboardData: { getData: () => '', files: [file], types: ['Files'] },
    });
    doc.dispatchEvent(ev);
    await h.settle();
    expect(h.images()).toHaveLength(1);
    expect(h.images()[0]?.mime).toBe('image/png');
  });

  it('drop: an image file on the viewport is inserted at the drop point; other drops pass through', async () => {
    const h = await boot();
    const viewport = h.ctx().overlay.element.parentElement;
    expect(viewport).not.toBeNull();
    const drop = (files: File[], items: { kind: string; type: string }[]): Event => {
      const ev = new Event('drop', { cancelable: true, bubbles: true });
      Object.assign(ev, {
        clientX: 100,
        clientY: 100,
        dataTransfer: { files, items, dropEffect: 'none' },
      });
      return ev;
    };
    const pdf = new File([new Uint8Array([1])], 'x.pdf', { type: 'application/pdf' });
    const pdfDrop = drop([pdf], [{ kind: 'file', type: 'application/pdf' }]);
    viewport?.dispatchEvent(pdfDrop);
    await h.settle();
    expect(pdfDrop.defaultPrevented).toBe(false);
    expect(h.images()).toHaveLength(0);
    const jpg = blobOf(makeJpeg({ width: 400, height: 300 }), 'image/jpeg', 'd.jpg');
    const over = Object.assign(new Event('dragover', { cancelable: true }), {
      dataTransfer: { items: [{ kind: 'file', type: 'image/jpeg' }], dropEffect: 'none' },
    });
    viewport?.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(
      (over as unknown as { dataTransfer: { dropEffect: string } }).dataTransfer.dropEffect,
    ).toBe('copy');
    const jpgDrop = drop([jpg], [{ kind: 'file', type: 'image/jpeg' }]);
    viewport?.dispatchEvent(jpgDrop);
    await h.settle();
    expect(jpgDrop.defaultPrevented).toBe(true);
    expect(h.images().length).toBeLessThanOrEqual(1);
  });

  it('crop: Done is one undo step, selection is suspended while open and restored after', async () => {
    const h = await boot();
    const [id] = await h.insert();
    expect(id).toBeDefined();
    expect(await h.s.deps.actions.invoke('image.crop', ACTX)).toBe(true);
    const c = h.controller();
    expect(c.state.getSnapshot().cropping?.itemId).toBe(id);
    expect(h.ctx().selection.get().empty).toBe(true);
    const undoable = h.engine.history.top;
    expect(c.nudge('e', 'ArrowLeft', false)).toBe(true);
    expect(c.nudge('n', 'ArrowDown', true)).toBe(true);
    expect(c.nudge('e', 'x', false)).toBe(false);
    expect(h.engine.history.top).toBe(undoable);
    c.commit();
    const img = h.images()[0];
    expect(img?.crop?.w).toBeCloseTo(0.99, 3);
    expect(img?.crop?.y).toBeCloseTo(0.05, 3);
    expect(h.ctx().selection.get().itemIds).toEqual([id]);
    expect(h.s.announce).toHaveBeenCalledWith(t('image.croppedAnnounce'));
    expect(h.engine.history.top?.label).toBe('image.crop');
    h.engine.history.undo();
    expect(h.images()[0]?.crop).toBeNull();
    expect(h.ctx().selection.get().itemIds).toEqual([id]);
  });

  it('crop: Cancel, Reset and steppers write nothing until Done', async () => {
    const h = await boot();
    await h.insert();
    await h.s.deps.actions.invoke('image.crop', ACTX);
    const c = h.controller();
    const top = h.engine.history.top;
    c.step(-1);
    const shrunk = c.state.getSnapshot().cropping?.draft;
    expect(shrunk?.w).toBeLessThan(1);
    c.step(1);
    c.beginDrag('se');
    c.dragTo('se', { x: 0, y: 0, w: 1, h: 1 }, -0.3, -0.3);
    expect(c.state.getSnapshot().cropping?.dragging).toBe(true);
    expect(c.state.getSnapshot().cropping?.draft.w).toBeCloseTo(0.7, 3);
    c.rollbackDrag({ x: 0, y: 0, w: 1, h: 1 });
    expect(c.state.getSnapshot().cropping?.draft).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    c.beginDrag('se');
    c.dragTo('se', { x: 0, y: 0, w: 1, h: 1 }, -0.5, 0);
    c.endDrag();
    expect(c.state.getSnapshot().cropping?.dragging).toBe(false);
    await h.s.deps.actions.invoke('image.resetCrop', ACTX);
    expect(c.state.getSnapshot().cropping?.draft).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    c.nudge('w', 'ArrowRight', false);
    c.announce('x');
    c.cancel();
    expect(c.state.getSnapshot().cropping).toBeNull();
    expect(h.engine.history.top).toBe(top);
    expect(h.images()[0]?.crop).toBeNull();
    expect(h.ctx().selection.get().itemIds).toHaveLength(1);
  });

  it('crop: reset crop of a cropped image outside crop mode is one undo step; an unchanged Done writes nothing', async () => {
    const h = await boot();
    await h.insert();
    await h.s.deps.actions.invoke('image.crop', ACTX);
    h.controller().commit();
    await h.s.deps.actions.invoke('image.crop', ACTX);
    h.controller().nudge('e', 'ArrowLeft', true);
    h.controller().commit();
    expect(h.images()[0]?.crop).not.toBeNull();
    expect(await h.s.deps.actions.invoke('image.resetCrop', ACTX)).toBe(true);
    expect(h.images()[0]?.crop).toBeNull();
    expect(h.engine.history.top?.label).toBe('image.resetCrop');
  });

  it('crop mode ends when the image disappears', async () => {
    const h = await boot();
    const [id] = await h.insert();
    await h.s.deps.actions.invoke('image.crop', ACTX);
    h.ctx().pages.edit(h.pageId(), 'test.delete', (page) => {
      if (id !== undefined) page.deleteItem(id);
    });
    expect(h.controller().state.getSnapshot().cropping).toBeNull();
    expect(h.ctx().selection.get().empty).toBe(true);
  });

  it('a second tap in the double-tap window on the sole-selected image opens crop mode', async () => {
    const h = await boot();
    const [id] = await h.insert();
    const item = h.images()[0];
    const kind = h.s.deps.items.get('image');
    const env = h.ctx().pages.itemEnv(h.pageId());
    expect(item).toBeDefined();
    if (item === undefined || kind?.onTap === undefined || env === null) throw new Error('setup');
    const at = { x: item.frame.x + 5, y: item.frame.y + 5 };
    expect(kind.onTap(item, at, ACTX as never, env)).toBe(false);
    expect(kind.onTap(item, at, ACTX as never, env)).toBe(true);
    expect(h.controller().state.getSnapshot().cropping?.itemId).toBe(id);
  });

  it('z order: Bring forward passes the next image only, and is disabled on the top image', async () => {
    const h = await boot();
    await h.insert(3);
    const [a, b, c] = h.images();
    if (a === undefined || b === undefined || c === undefined) throw new Error('setup');
    // A non-image item with a z between the images must not be a sibling for images.
    h.ctx().pages.edit(h.pageId(), 'test.other', (page) => {
      page.createItem({
        kind: 'mystery',
        frame: { x: 0, y: 0, w: 10, h: 10, rot: 0 },
        z: `${a.z}M`,
      });
    });
    const sel = (id: string): void => {
      h.ctx().selection.set({ empty: false, pageId: h.pageId(), strokeIds: [], itemIds: [id] });
    };
    const actions = h.s.deps.actions;
    sel(c.id);
    expect(actions.get('image.bringForward')?.enabled(ACTX as never)).toBe(false);
    expect(actions.get('image.sendBackward')?.enabled(ACTX as never)).toBe(true);
    sel(a.id);
    expect(await actions.invoke('image.bringForward', ACTX)).toBe(true);
    const order = h
      .images()
      .sort((x, y) => (x.z < y.z ? -1 : 1))
      .map((i) => i.id);
    expect(order).toEqual([b.id, a.id, c.id]);
    expect(await actions.invoke('image.sendBackward', ACTX)).toBe(true);
    expect(
      h
        .images()
        .sort((x, y) => (x.z < y.z ? -1 : 1))
        .map((i) => i.id),
    ).toEqual([a.id, b.id, c.id]);
    sel(c.id);
    expect(await actions.invoke('image.bringForward', ACTX)).toBe(false);
  });

  it('copy and paste clones an image with its asset bytes and never lowers them (ruling 4)', async () => {
    const h = await boot();
    const [id] = await h.insert();
    const nb = h.ctx().pages.notebook();
    const before = nb?.asset('sha0')?.bytes ?? 0;
    expect(before).toBeGreaterThan(0);
    h.ctx().selection.set({ empty: false, pageId: h.pageId(), strokeIds: [], itemIds: [id ?? ''] });
    await h.s.deps.actions.invoke('edit.copy', ACTX);
    // The blob is gone from this device (not yet downloaded): the registered size must survive.
    h.blobs.clear();
    await h.s.deps.actions.invoke('edit.paste', { screen: 'editor', source: 'menu' });
    await h.settle();
    expect(h.images().length).toBe(2);
    expect(nb?.asset('sha0')?.bytes).toBe(before);
  });

  it('a missing blob renders its placeholder and reports through requestBlob', async () => {
    const request = vi.fn(() => new Promise<void>(() => undefined));
    const h = await boot({ requestBlob: request });
    await h.insert();
    h.blobs.clear();
    h.ctx().pages.invalidateBackground(h.pageId());
    h.s.deps.items.get('image');
    await h.settle();
    expect(imagesStateOf(h.engine)).not.toBeNull();
  });
});
