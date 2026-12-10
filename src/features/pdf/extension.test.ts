/**
 * The `b7.pdf` engine extension (B7 items 1, 4, 6 and 10) over a scripted editor: the raster window (visible ±1 near,
 * ±2 hot) and missing-blob badges per document status, finger taps on PDF links (internal jumps record a return,
 * external links open the chip), the three editor actions (R7) and a clean destroy.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import type {
  Action,
  ActionContext,
  EngineExtensionContext,
  PageRecord,
  Point,
  TapEvent,
} from '@/engine';
import { t } from '@/ui/strings';
import type { PdfDocs, PdfDocStatus } from './docs';
import {
  createPdfExtension,
  createPdfExtensionInstance,
  linkLabel,
  type OpenExportRequest,
  type PdfExtensionDeps,
  type PdfExtensionHandle,
} from './extension';
import { createPdfHostStore } from './hostStore';
import type { PdfLink, PdfLinks } from './links';
import type { PdfOutlineHub } from './outline';
import type { RasterService, RasterTarget, RasterWindow } from './raster';
import { pdfStateOf } from './state';

/** Pages stack 800 px apart at zoom 1; the overlay shows client y 0–1600 (two pages). */
const PAGE_STRIDE = 800;
const OVERLAY = { left: 0, top: 0, right: 1000, bottom: 1600, width: 1000, height: 1600 };

function pageOf(id: string, pdf?: { blob: string; pageIndex: number }): PageRecord {
  return {
    id,
    order: id,
    size: { w: 612, h: 792 },
    template: null,
    paper: 'white',
    ...(pdf === undefined ? {} : { pdf: { ...pdf, rotation: 0 } }),
  } as unknown as PageRecord;
}

type AnyAction = Action<unknown>;

interface FakeSelection {
  empty: boolean;
  pageId: string | null;
  strokeIds: string[];
  itemIds: string[];
  bounds: { x: number; y: number; w: number; h: number } | null;
}

const NO_SELECTION: FakeSelection = {
  empty: true,
  pageId: null,
  strokeIds: [],
  itemIds: [],
  bounds: null,
};

interface Editor {
  readonly ctx: EngineExtensionContext;
  readonly actions: Map<string, AnyAction>;
  readonly invoke: Mock<(id: string, ctx: ActionContext, args?: unknown) => Promise<boolean>>;
  readonly changed: Mock<() => void>;
  readonly tapHandlers: Set<(tap: TapEvent) => boolean>;
  readonly listenerCount: () => number;
  pages: PageRecord[];
  current: string | null;
  scrollY: number;
  readOnly: boolean;
  hasNotebook: boolean;
  tool: string | null;
  /** What `ctx.selection.get()` answers (the fields `selection.shareImage` reads). */
  selection: FakeSelection;
  readonly renderSelection: Mock<(ids: readonly string[], scale: number) => Promise<Blob>>;
  emitSelection(): void;
  overlay: typeof OVERLAY;
  emitPages(): void;
  emitStatus(): void;
}

function fakeEditor(pages: PageRecord[]): Editor {
  const actions = new Map<string, AnyAction>();
  const tapHandlers = new Set<(tap: TapEvent) => boolean>();
  const pageListeners = new Set<() => void>();
  const cameraListeners = new Set<() => void>();
  const selectionListeners = new Set<() => void>();
  const engineListeners = new Map<string, Set<() => void>>();
  const listen = (set: Set<() => void>, cb: () => void): (() => void) => {
    set.add(cb);
    return () => {
      set.delete(cb);
    };
  };
  const editor: Editor = {
    ctx: null as unknown as EngineExtensionContext,
    actions,
    invoke: vi.fn((_id: string, _ctx: ActionContext, _args?: unknown) => Promise.resolve(true)),
    changed: vi.fn(),
    tapHandlers,
    listenerCount: () =>
      pageListeners.size +
      cameraListeners.size +
      selectionListeners.size +
      [...engineListeners.values()].reduce((sum, set) => sum + set.size, 0),
    pages,
    current: pages[0]?.id ?? null,
    scrollY: 0,
    readOnly: false,
    hasNotebook: true,
    tool: null,
    selection: { ...NO_SELECTION },
    renderSelection: vi.fn((_ids: readonly string[], _scale: number) =>
      Promise.resolve(new Blob(['png'], { type: 'image/png' })),
    ),
    emitSelection: () => {
      for (const cb of [...selectionListeners]) cb();
    },
    overlay: OVERLAY,
    emitPages: () => {
      for (const cb of [...pageListeners]) cb();
    },
    emitStatus: () => {
      for (const cb of [...(engineListeners.get('status') ?? [])]) cb();
    },
  };
  const indexOf = (id: string): number => editor.pages.findIndex((page) => page.id === id);
  const ctx = {
    notebookId: 'nb',
    engine: {
      getSnapshot: (_key: 'status') => ({ readOnly: editor.readOnly }),
      subscribe: (key: string, cb: () => void) => {
        let set = engineListeners.get(key);
        if (set === undefined) {
          set = new Set();
          engineListeners.set(key, set);
        }
        return listen(set, cb);
      },
    },
    tools: { activeId: () => editor.tool },
    actions: {
      register: (action: AnyAction) => {
        actions.set(action.id, action);
        return () => {
          actions.delete(action.id);
        };
      },
      invoke: editor.invoke,
      changed: editor.changed,
    },
    camera: {
      toClient: (pageId: string, at: Point): Point | null => {
        const index = indexOf(pageId);
        return index < 0 ? null : { x: 50 + at.x, y: index * PAGE_STRIDE - editor.scrollY + at.y };
      },
      subscribe: (cb: () => void) => listen(cameraListeners, cb),
    },
    pages: {
      list: () => editor.pages,
      record: (id: string) => editor.pages[indexOf(id)] ?? null,
      indexOf,
      currentId: () => editor.current,
      notebook: () => (editor.hasNotebook ? {} : null),
      bounds: (id: string) => {
        const index = indexOf(id);
        return index < 0 ? null : { x: 0, y: index * PAGE_STRIDE, w: 612, h: 792 };
      },
      subscribe: (cb: () => void) => listen(pageListeners, cb),
    },
    overlay: { element: { getBoundingClientRect: () => editor.overlay } },
    selection: {
      get: () => editor.selection,
      subscribe: (cb: () => void) => listen(selectionListeners, cb),
      renderSelection: (ids: readonly string[], scale: number) =>
        editor.renderSelection(ids, scale),
      registerTapHandler: (handler: (tap: TapEvent) => boolean) => {
        tapHandlers.add(handler);
        return () => {
          tapHandlers.delete(handler);
        };
      },
    },
  };
  return Object.assign(editor, { ctx: ctx as unknown as EngineExtensionContext });
}

interface Harness {
  readonly editor: Editor;
  readonly ext: PdfExtensionHandle;
  readonly deps: PdfExtensionDeps;
  readonly statuses: Map<string, PdfDocStatus>;
  readonly links: Map<string, readonly PdfLink[]>;
  readonly setWindow: Mock<(window: RasterWindow | null) => void>;
  readonly load: Mock<(target: RasterTarget) => void>;
  readonly openExport: Mock<(request: OpenExportRequest) => void>;
  readonly detachOutline: Mock<() => void>;
  readonly pickFiles: Mock<(opts: { accept: string[]; multiple: boolean }) => Promise<File[]>>;
  readonly frames: (() => void)[];
  emitDocs(hash: string): void;
  flushFrames(): void;
}

function harness(pages: PageRecord[], options: { readonly manualFrames?: boolean } = {}): Harness {
  const editor = fakeEditor(pages);
  const statuses = new Map<string, PdfDocStatus>();
  const links = new Map<string, readonly PdfLink[]>();
  const docListeners = new Set<(hash: string) => void>();
  const setWindow = vi.fn((_window: RasterWindow | null) => undefined);
  const load = vi.fn((_target: RasterTarget) => undefined);
  const openExport = vi.fn((_request: OpenExportRequest) => undefined);
  const detachOutline = vi.fn(() => undefined);
  const pickFiles = vi.fn((_opts: { accept: string[]; multiple: boolean }) =>
    Promise.resolve<File[]>([]),
  );
  const frames: (() => void)[] = [];
  const docs = {
    status: (hash: string) => statuses.get(hash) ?? { kind: 'idle' },
    canRetry: () => false,
    subscribe: (listener: (hash: string) => void) => {
      docListeners.add(listener);
      return () => {
        docListeners.delete(listener);
      };
    },
    unlock: () => Promise.resolve(false),
  } as unknown as PdfDocs;
  const pdfLinks: PdfLinks = {
    peek: (target) => links.get(target.pageId) ?? null,
    load,
    subscribe: () => () => undefined,
    destroy: () => undefined,
  };
  const outlines: PdfOutlineHub = { attach: () => detachOutline, destroy: () => undefined };
  const deps: PdfExtensionDeps = {
    raster: { setWindow } as unknown as RasterService,
    docs,
    links: pdfLinks,
    outlines,
    scheduler: { enqueue: () => Promise.resolve() },
    insert: {
      bridge: { pickFiles },
      blobStore: { put: () => Promise.resolve('unused') },
      scheduler: { enqueue: () => Promise.resolve() },
      idle: { registerBlocker: () => () => undefined },
      host: createPdfHostStore(),
    },
    openExport,
    ...(options.manualFrames === false
      ? {}
      : {
          frame: (cb: () => void) => {
            frames.push(cb);
            return () => {
              const at = frames.indexOf(cb);
              if (at >= 0) frames.splice(at, 1);
            };
          },
        }),
  };
  const ext = createPdfExtensionInstance(editor.ctx, deps);
  return {
    editor,
    ext,
    deps,
    statuses,
    links,
    setWindow,
    load,
    openExport,
    detachOutline,
    pickFiles,
    frames,
    emitDocs: (hash) => {
      for (const listener of [...docListeners]) listener(hash);
    },
    flushFrames: () => {
      for (const cb of frames.splice(0)) cb();
    },
  };
}

function lastWindow(h: Harness): { visible: string[]; near: string[]; hot: string[] } | null {
  const win = h.setWindow.mock.calls.at(-1)?.[0] ?? null;
  if (win === null) return null;
  return { visible: [...win.visible], near: [...win.near], hot: [...win.hot] };
}

function tapOn(pageId: string, at: Point, extra: Partial<TapEvent> = {}): TapEvent {
  return { pageId, at, pointerType: 'touch', itemId: null, strokeId: null, ...extra };
}

const LINKS_P1: readonly PdfLink[] = [
  { rect: { x: 68, y: 130, w: 192, h: 30 }, target: { kind: 'page', pageIndex: 2 } },
  {
    rect: { x: 68, y: 170, w: 162, h: 30 },
    target: { kind: 'url', href: 'https://example.com/docs' },
  },
  { rect: { x: 300, y: 300, w: 40, h: 20 }, target: { kind: 'page', pageIndex: 9 } },
];

function sixPages(): PageRecord[] {
  return [
    pageOf('p1', { blob: 'h', pageIndex: 0 }),
    pageOf('p2', { blob: 'h', pageIndex: 1 }),
    pageOf('p3'),
    pageOf('p4', { blob: 'h', pageIndex: 2 }),
    pageOf('p5', { blob: 'g', pageIndex: 0 }),
    pageOf('p6', { blob: 'h', pageIndex: 2 }),
  ];
}

afterEach(() => {
  vi.useRealTimers();
});

describe('linkLabel', () => {
  it('names the host, the mail address or the number, else the trimmed text', () => {
    expect(linkLabel(' https://example.com/docs?q=1 ')).toBe('example.com');
    expect(linkLabel('http://sub.example.org:8080/x')).toBe('sub.example.org:8080');
    expect(linkLabel('mailto:kav%20in@example.com')).toBe('kav in@example.com');
    expect(linkLabel('tel:+1%20555%200100')).toBe('+1 555 0100');
    expect(linkLabel('  not a url  ')).toBe('not a url');
    expect(linkLabel('file:///etc/hosts')).toBe('file:///etc/hosts');
  });
});

describe('the raster window and badges', () => {
  it('renders the visible pages, keeps ±1 near and ±2 hot, and loads links of shown documents', () => {
    const h = harness(sixPages());
    expect(h.frames).toHaveLength(1);
    h.flushFrames();
    expect(lastWindow(h)).toEqual({
      visible: ['p1', 'p2'],
      near: ['p1', 'p2', 'p3'],
      hot: ['p1', 'p2', 'p3', 'p4'],
    });
    expect(h.load.mock.calls.map(([target]) => target.pageId)).toEqual(['p1', 'p2']);
    expect(h.ext.state.getSnapshot().badges).toEqual([]);

    h.editor.scrollY = 2 * PAGE_STRIDE + 400;
    h.editor.current = 'p4';
    h.ext.refresh();
    expect(lastWindow(h)?.visible).toEqual(['p3', 'p4', 'p5']);
    expect(lastWindow(h)?.hot).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
  });

  it('finds the screen when the current page sits just off it', () => {
    const h = harness(sixPages());
    h.editor.scrollY = PAGE_STRIDE;
    h.editor.current = 'p1';
    h.ext.refresh();
    expect(lastWindow(h)?.visible).toEqual(['p2', 'p3']);
  });

  it('labels each visible page whose document cannot draw, clipped to the screen', () => {
    const h = harness(sixPages());
    h.statuses.set('h', { kind: 'notUploaded', device: 'Kavin’s iPad', at: 0 });
    h.editor.scrollY = 400;
    h.ext.refresh();
    const badges = h.ext.state.getSnapshot().badges;
    expect(badges.map((badge) => [badge.pageId, badge.kind, badge.device])).toEqual([
      ['p1', 'notUploaded', 'Kavin’s iPad'],
      ['p2', 'notUploaded', 'Kavin’s iPad'],
    ]);
    expect(badges[0]?.rect).toEqual({
      left: 50,
      top: 0,
      right: 662,
      bottom: 392,
      width: 612,
      height: 392,
    });
    expect(h.load).not.toHaveBeenCalled();

    const shown: readonly (readonly [string, PdfDocStatus])[] = [
      ['downloading', { kind: 'downloading' }],
      ['unavailable', { kind: 'unavailable', at: 0 }],
      ['locked', { kind: 'locked' }],
    ];
    for (const [kind, status] of shown) {
      h.statuses.set('h', status);
      h.ext.refresh();
      expect(h.ext.state.getSnapshot().badges.map((badge) => badge.kind)).toEqual([kind, kind]);
    }
    for (const status of [{ kind: 'ready' }, { kind: 'invalid', at: 0 }] as const) {
      h.statuses.set('h', status);
      h.ext.refresh();
      expect(h.ext.state.getSnapshot().badges).toEqual([]);
    }
  });

  it('shows nothing while the overlay has no size outside a browser', () => {
    const h = harness(sixPages());
    h.editor.overlay = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    h.ext.refresh();
    expect(lastWindow(h)?.visible).toEqual([]);
  });

  it('coalesces page, camera, document and viewport changes into one frame', () => {
    const h = harness(sixPages());
    h.flushFrames();
    h.editor.emitPages();
    h.emitDocs('h');
    h.editor.emitPages();
    expect(h.frames).toHaveLength(1);
    h.flushFrames();
    expect(h.setWindow).toHaveBeenCalledTimes(2);
  });

  it('waits for the next frame by timer when there is no requestAnimationFrame', () => {
    vi.useFakeTimers();
    const h = harness(sixPages(), { manualFrames: false });
    expect(h.setWindow).not.toHaveBeenCalled();
    vi.advanceTimersByTime(16);
    expect(h.setWindow).toHaveBeenCalledTimes(1);
    h.editor.emitPages();
    h.ext.destroy();
    vi.advanceTimersByTime(32);
    expect(h.setWindow.mock.calls.at(-1)?.[0]).toBeNull();
    expect(h.setWindow).toHaveBeenCalledTimes(2);
  });
});

describe('taps on PDF links', () => {
  it('jumps to the nearest page showing the linked PDF page and records a return', () => {
    const h = harness(sixPages());
    h.links.set('p1', LINKS_P1);
    h.editor.current = 'p1';
    expect(
      [...h.editor.tapHandlers].some((handler) => handler(tapOn('p1', { x: 164, y: 145 }))),
    ).toBe(true);
    expect(h.editor.invoke).toHaveBeenCalledWith(
      'page.goTo',
      { screen: 'editor', source: 'gesture' },
      { pageId: 'p4', recordReturn: true },
    );

    h.editor.current = 'p6';
    expect(h.ext.tap(tapOn('p1', { x: 164, y: 145 }))).toBe(true);
    expect(h.editor.invoke.mock.calls.at(-1)?.[2]).toEqual({ pageId: 'p6', recordReturn: true });
  });

  it('opens the link chip over an external link, labelled with its host', () => {
    const h = harness(sixPages());
    h.links.set('p1', LINKS_P1);
    expect(h.ext.tap(tapOn('p1', { x: 149, y: 185 }, { pointerType: 'mouse' }))).toBe(true);
    expect(h.ext.state.getSnapshot().linkPrompt).toEqual({
      href: 'https://example.com/docs',
      label: 'example.com',
      anchor: { left: 118, top: 170, right: 280, bottom: 200, width: 162, height: 30 },
    });
    h.ext.state.closeLinkPrompt();
    expect(h.ext.state.getSnapshot().linkPrompt).toBeNull();
    expect(h.editor.invoke).not.toHaveBeenCalled();
  });

  it('loads the page’s links on the first tap and lets it through', () => {
    const h = harness(sixPages());
    h.load.mockClear();
    expect(h.ext.tap(tapOn('p2', { x: 10, y: 10 }))).toBe(false);
    expect(h.load.mock.calls.map(([target]) => [target.pageId, target.hash])).toEqual([
      ['p2', 'h'],
    ]);
  });

  it('lets pen taps, item taps, lasso taps, misses and dead links through', () => {
    const h = harness(sixPages());
    h.links.set('p1', LINKS_P1);
    const inside = { x: 164, y: 145 };
    expect(h.ext.tap(tapOn('p1', inside, { pointerType: 'pen' }))).toBe(false);
    expect(h.ext.tap(tapOn('p1', inside, { itemId: 'img-1' }))).toBe(false);
    expect(h.ext.tap(tapOn('p3', inside))).toBe(false);
    expect(h.ext.tap(tapOn('gone', inside))).toBe(false);
    expect(h.ext.tap(tapOn('p1', { x: 500, y: 600 }))).toBe(false);
    expect(h.ext.tap(tapOn('p1', { x: 310, y: 310 }))).toBe(false);
    h.editor.tool = 'lasso';
    expect(h.ext.tap(tapOn('p1', inside))).toBe(false);
    expect(h.editor.invoke).not.toHaveBeenCalled();
    expect(h.ext.state.getSnapshot().linkPrompt).toBeNull();
  });
});

describe('editor actions (R7)', () => {
  it('opens the export host for the whole notebook from Share & export', async () => {
    const h = harness(sixPages());
    h.editor.current = 'p2';
    const share = h.editor.actions.get('notebook.share');
    expect(share?.enabled({ screen: 'editor', source: 'toolbar' })).toBe(true);
    await share?.run({ screen: 'editor', source: 'toolbar' }, undefined);
    expect(h.openExport).toHaveBeenCalledWith({
      notebookIds: ['nb'],
      pageIds: null,
      currentPageId: 'p2',
      source: 'editor',
    });
  });

  it('exports only the requested pages that still exist', async () => {
    const h = harness(sixPages());
    const exportPages = h.editor.actions.get('export.pages');
    const menu: ActionContext = { screen: 'editor', source: 'menu' };
    expect(exportPages?.enabled(menu)).toBe(true);
    await exportPages?.run(menu, { pageIds: ['p3', 'gone', 'p1'] });
    expect(h.openExport).toHaveBeenLastCalledWith({
      notebookIds: ['nb'],
      pageIds: ['p3', 'p1'],
      currentPageId: 'p1',
      source: 'editor',
    });
    await exportPages?.run(menu, { pageIds: ['gone'] });
    await exportPages?.run(menu, undefined);
    expect(h.openExport).toHaveBeenCalledTimes(1);
  });

  it('offers Insert PDF only while the notebook is writable, and picks one PDF', async () => {
    const h = harness(sixPages());
    const insert = h.editor.actions.get('pdf.insertPages');
    const menu: ActionContext = { screen: 'editor', source: 'menu' };
    expect(insert?.enabled(menu)).toBe(true);
    await insert?.run(menu, { afterPageId: 'p2' });
    expect(h.pickFiles).toHaveBeenCalledWith({
      accept: ['application/pdf', '.pdf'],
      multiple: false,
    });

    h.editor.emitStatus();
    expect(h.editor.changed).not.toHaveBeenCalled();
    h.editor.readOnly = true;
    h.editor.emitStatus();
    expect(h.editor.changed).toHaveBeenCalledTimes(1);
    expect(insert?.enabled(menu)).toBe(false);
    h.editor.readOnly = false;
    h.editor.hasNotebook = false;
    expect(insert?.enabled(menu)).toBe(false);
  });
});

describe('Share as image (C2)', () => {
  const menu: ActionContext = { screen: 'editor', source: 'menu' };
  const chosen = (): FakeSelection => ({
    empty: false,
    pageId: 'p2',
    strokeIds: ['s1', 's2'],
    itemIds: ['i1'],
    bounds: { x: 10, y: 20, w: 30, h: 40 },
  });

  it('is enabled only while the selection holds something on a page, read-only included, and says when that flips', () => {
    const h = harness(sixPages());
    const share = h.editor.actions.get('selection.shareImage');
    expect(share).toMatchObject({ title: t('selection.shareImage'), icon: 'share', group: 'edit' });
    expect(share?.enabled(menu)).toBe(false);

    h.editor.selection = chosen();
    h.editor.emitSelection();
    expect(h.editor.changed).toHaveBeenCalledTimes(1);
    expect(share?.enabled(menu)).toBe(true);
    // Another change that keeps a selection (a move, a recolour) does not refresh the actions again.
    h.editor.selection = { ...chosen(), bounds: { x: 50, y: 20, w: 30, h: 40 } };
    h.editor.emitSelection();
    expect(h.editor.changed).toHaveBeenCalledTimes(1);
    // D4: exporting reads the notebook only, so a read-only notebook keeps it.
    h.editor.readOnly = true;
    expect(share?.enabled(menu)).toBe(true);

    h.editor.selection = { ...chosen(), pageId: null };
    expect(share?.enabled(menu)).toBe(false);
    h.editor.selection = { ...NO_SELECTION };
    h.editor.emitSelection();
    expect(h.editor.changed).toHaveBeenCalledTimes(2);
    expect(share?.enabled(menu)).toBe(false);
  });

  it('opens the export sheet with a copy of the selection and the editor’s renderer', async () => {
    const h = harness(sixPages());
    const share = h.editor.actions.get('selection.shareImage');
    const selection = chosen();
    h.editor.selection = selection;
    await share?.run(menu, undefined);
    expect(h.openExport).toHaveBeenCalledTimes(1);
    const request = h.openExport.mock.calls[0]?.[0];
    expect(request).toEqual({
      notebookIds: ['nb'],
      pageIds: null,
      currentPageId: 'p2',
      source: 'editor',
      selection: {
        pageId: 'p2',
        strokeIds: ['s1', 's2'],
        itemIds: ['i1'],
        bounds: { x: 10, y: 20, w: 30, h: 40 },
      },
      renderSelection: expect.any(Function) as unknown,
    });
    // A copy: the sheet keeps what was selected when it opened, whatever the editor does next.
    selection.strokeIds.push('s3');
    if (selection.bounds !== null) selection.bounds.x = 99;
    expect(request?.selection?.strokeIds).toEqual(['s1', 's2']);
    expect(request?.selection?.bounds.x).toBe(10);

    const blob = await request?.renderSelection?.(['s1', 'i1'], 2);
    expect(h.editor.renderSelection).toHaveBeenCalledWith(['s1', 'i1'], 2);
    expect(blob?.type).toBe('image/png');
  });

  it('does nothing when it runs without a selection', async () => {
    const h = harness(sixPages());
    await h.editor.actions.get('selection.shareImage')?.run(menu, undefined);
    h.editor.selection = { ...chosen(), bounds: null };
    await h.editor.actions.get('selection.shareImage')?.run(menu, undefined);
    expect(h.openExport).not.toHaveBeenCalled();
  });
});

describe('destroy', () => {
  it('unregisters everything once and clears the window, badges and link chip', () => {
    const h = harness(sixPages());
    h.statuses.set('h', { kind: 'locked' });
    h.links.set('p1', LINKS_P1);
    h.flushFrames();
    expect(h.ext.state.getSnapshot().badges).toHaveLength(2);
    h.ext.tap(tapOn('p1', { x: 149, y: 185 }));
    expect(h.ext.state.getSnapshot().linkPrompt).not.toBeNull();
    expect(pdfStateOf(h.editor.ctx.engine)).toBe(h.ext.state);
    expect(h.editor.actions.size).toBe(4);
    h.editor.emitPages();
    expect(h.frames).toHaveLength(1);

    h.ext.destroy();
    h.ext.destroy();
    expect(h.frames).toHaveLength(0);
    expect(h.editor.actions.size).toBe(0);
    expect(h.editor.tapHandlers.size).toBe(0);
    expect(h.editor.listenerCount()).toBe(0);
    expect(h.detachOutline).toHaveBeenCalledTimes(1);
    expect(h.setWindow.mock.calls.at(-1)?.[0]).toBeNull();
    expect(h.ext.state.getSnapshot()).toEqual({ badges: [], linkPrompt: null });
    expect(pdfStateOf(h.editor.ctx.engine)).toBeNull();
    expect(h.ext.tap(tapOn('p1', { x: 164, y: 145 }))).toBe(false);
    h.editor.emitPages();
    expect(h.frames).toHaveLength(0);
  });

  it('builds one instance per engine through the factory', () => {
    const editor = fakeEditor(sixPages());
    const h = harness(sixPages());
    const ext = createPdfExtension(h.deps)(editor.ctx);
    expect(pdfStateOf(editor.ctx.engine)).not.toBeNull();
    ext.destroy();
    expect(pdfStateOf(editor.ctx.engine)).toBeNull();
  });
});
