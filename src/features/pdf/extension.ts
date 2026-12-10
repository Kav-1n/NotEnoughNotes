/**
 * The `b7.pdf` engine extension (B7 items 1, 4, 6 and 10): the raster window (visible ±2 pages), missing-blob and
 * locked-page badges, finger and mouse taps on PDF links, the editor's outline source and the editor's PDF actions
 * (`notebook.share`, `export.pages`, `pdf.insertPages`). One instance per engine; it never touches ink input: every
 * piece of work runs off the pointer path (taps arrive after the contact ends, the window on the next frame).
 */
import type {
  EngineExtension,
  EngineExtensionContext,
  EngineExtensionFactory,
  PageRecord,
  Point,
  TapEvent,
} from '@/engine';
import type { Scheduler } from '@/lib/scheduler';
import { t } from '@/ui/strings';
import { pdfTargetOf } from './background';
import type { PdfDocs, PdfDocStatus } from './docs';
import { insertPdfPages, type PdfInsertDeps } from './insert';
import { linkAt, nearestPageFor, type PdfLinks } from './links';
import { createPdfOutlineProvider, type PdfOutlineHub } from './outline';
import type { RasterService } from './raster';
import {
  bindPdfState,
  createPdfEditorState,
  type MutablePdfEditorState,
  type PdfBadge,
  type PdfBadgeKind,
  type PdfClientRect,
} from './state';
import '@/ui/strings/registerEditor';

/** What the export host opens (`pageIds: null` = the whole notebook). */
export interface OpenExportRequest {
  readonly notebookIds: readonly string[];
  readonly pageIds: readonly string[] | null;
  readonly currentPageId: string | null;
  readonly source: 'editor' | 'library';
  /** The editor's selection (`selection.shareImage`, C2): one cropped PNG, SVG or PDF file of it. */
  readonly selection?:
    | {
        readonly pageId: string;
        readonly strokeIds: readonly string[];
        readonly itemIds: readonly string[];
        readonly bounds: {
          readonly x: number;
          readonly y: number;
          readonly w: number;
          readonly h: number;
        };
      }
    | null
    | undefined;
  /** `SelectionApi.renderSelection`, for the selection's PNG. */
  readonly renderSelection?:
    ((ids: readonly string[], scale: number) => Promise<Blob>) | null | undefined;
}

export type OpenExport = (request: OpenExportRequest) => void;

/** Frame scheduling (a seam for tests): runs `cb` before the next paint; returns a cancel. */
export type FrameScheduler = (cb: () => void) => () => void;

export interface PdfExtensionDeps {
  readonly raster: RasterService;
  readonly docs: PdfDocs;
  readonly links: PdfLinks;
  readonly outlines: PdfOutlineHub;
  readonly scheduler: Pick<Scheduler, 'enqueue'>;
  readonly insert: PdfInsertDeps;
  readonly openExport: OpenExport;
  readonly frame?: FrameScheduler;
}

const animationFrame: FrameScheduler = (cb) => {
  if (typeof requestAnimationFrame !== 'function') {
    const id = setTimeout(cb, 16);
    return () => {
      clearTimeout(id);
    };
  }
  const id = requestAnimationFrame(() => {
    cb();
  });
  return () => {
    cancelAnimationFrame(id);
  };
};

interface PageRectClient {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function toRect(a: Point, b: Point): PdfClientRect {
  const left = Math.min(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const right = Math.max(a.x, b.x);
  const bottom = Math.max(a.y, b.y);
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

function intersects(a: PageRectClient, b: PageRectClient): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function clip(rect: PdfClientRect, bounds: PageRectClient): PdfClientRect | null {
  const left = Math.max(rect.left, bounds.left);
  const top = Math.max(rect.top, bounds.top);
  const right = Math.min(rect.right, bounds.right);
  const bottom = Math.min(rect.bottom, bounds.bottom);
  if (right <= left || bottom <= top) return null;
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

function badgeKindOf(status: PdfDocStatus): PdfBadgeKind | null {
  switch (status.kind) {
    case 'downloading':
      return 'downloading';
    case 'unavailable':
      return 'unavailable';
    case 'notUploaded':
      return 'notUploaded';
    case 'locked':
      return 'locked';
    default:
      return null;
  }
}

/** The host for `http(s)`, the address for `mailto:`, the number for `tel:`; else the trimmed href. */
export function linkLabel(href: string): string {
  try {
    const url = new URL(href.trim());
    if (url.protocol === 'mailto:' || url.protocol === 'tel:') {
      return decodeURIComponent(url.pathname);
    }
    if (url.host.length > 0) return url.host;
  } catch {
    // Not a URL: show it as written.
  }
  return href.trim();
}

/** Indices of the pages to scan: outward from the current page, stopping once a direction leaves the screen. */
function visibleIndices(
  count: number,
  start: number,
  isVisible: (index: number) => boolean | null,
): number[] {
  const out: number[] = [];
  if (count === 0) return out;
  const origin = Math.min(Math.max(start, 0), count - 1);
  // Up to `GRACE` hidden pages are tolerated next to the origin (the current page can sit just off-screen).
  const GRACE = 2;
  for (const step of [1, -1]) {
    let misses = 0;
    for (let i = step === 1 ? origin : origin - 1; i >= 0 && i < count; i += step) {
      const visible = isVisible(i);
      if (visible === true) {
        out.push(i);
        misses = 0;
        continue;
      }
      misses += 1;
      if (out.length > 0 || misses > GRACE) break;
    }
  }
  return out.sort((a, b) => a - b);
}

function idsAround(
  list: readonly PageRecord[],
  indices: readonly number[],
  radius: number,
): Set<string> {
  const ids = new Set<string>();
  for (const index of indices) {
    for (let i = index - radius; i <= index + radius; i += 1) {
      const page = list[i];
      if (page !== undefined) ids.add(page.id);
    }
  }
  return ids;
}

export interface PdfExtensionHandle extends EngineExtension {
  /** The editor's PDF state (badges, link prompt) for the `b7.pdf` fill. */
  readonly state: MutablePdfEditorState;
  /** Runs the link tap handler (tests and the e2e hook). */
  tap(tap: TapEvent): boolean;
  /** Recomputes the window and badges now (tests). */
  refresh(): void;
}

export function createPdfExtensionInstance(
  ctx: EngineExtensionContext,
  deps: PdfExtensionDeps,
): PdfExtensionHandle {
  const frame = deps.frame ?? animationFrame;
  const controller = new AbortController();
  const state = createPdfEditorState((hash) => deps.docs.unlock(hash, null));
  const unbindState = bindPdfState(ctx.engine, state);
  let cancelFrame: (() => void) | null = null;
  let destroyed = false;

  function pageClientRect(
    page: PageRecord,
    widthPt: number,
    heightPt: number,
  ): PdfClientRect | null {
    const a = ctx.camera.toClient(page.id, { x: 0, y: 0 });
    const b = ctx.camera.toClient(page.id, { x: widthPt, y: heightPt });
    if (a === null || b === null) return null;
    return toRect(a, b);
  }

  function overlayBounds(): PageRectClient {
    const r = ctx.overlay.element.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return r;
    const w = typeof window === 'undefined' ? 0 : window.innerWidth;
    const h = typeof window === 'undefined' ? 0 : window.innerHeight;
    return { left: 0, top: 0, right: w, bottom: h };
  }

  function refresh(): void {
    cancelFrame = null;
    if (destroyed) return;
    const list = ctx.pages.list();
    const bounds = overlayBounds();
    const current = ctx.pages.currentId();
    const start = current === null ? 0 : Math.max(0, ctx.pages.indexOf(current));
    const indices = visibleIndices(list.length, start, (index) => {
      const page = list[index];
      if (page === undefined) return null;
      const box = ctx.pages.bounds(page.id);
      if (box === null) return null;
      const rect = pageClientRect(page, box.w, box.h);
      return rect === null ? null : intersects(rect, bounds);
    });
    const visible = new Set<string>();
    const badges: PdfBadge[] = [];
    for (const index of indices) {
      const page = list[index];
      if (page === undefined) continue;
      visible.add(page.id);
      const target = pdfTargetOf(page);
      if (target === null) continue;
      const status = deps.docs.status(target.hash);
      if (status.kind === 'ready' || status.kind === 'idle') deps.links.load(target);
      const kind = badgeKindOf(status);
      if (kind === null) continue;
      const rect = pageClientRect(page, target.widthPt, target.heightPt);
      const clipped = rect === null ? null : clip(rect, bounds);
      if (clipped === null) continue;
      badges.push({
        pageId: page.id,
        hash: target.hash,
        kind,
        device: status.kind === 'notUploaded' ? status.device : null,
        rect: clipped,
      });
    }
    deps.raster.setWindow({
      visible,
      near: idsAround(list, indices, 1),
      hot: idsAround(list, indices, 2),
    });
    state.setBadges(badges);
  }

  function schedule(): void {
    if (destroyed || cancelFrame !== null) return;
    cancelFrame = frame(refresh);
  }

  function tap(event: TapEvent): boolean {
    if (destroyed || event.pointerType === 'pen' || event.itemId !== null) return false;
    if (ctx.tools.activeId() === 'lasso') return false;
    const record = ctx.pages.record(event.pageId);
    const target = record === null ? null : pdfTargetOf(record);
    if (target === null) return false;
    const links = deps.links.peek(target);
    if (links === null) {
      deps.links.load(target);
      return false;
    }
    const link = linkAt(links, event.at);
    if (link === null) return false;
    if (link.target.kind === 'page') {
      const current = ctx.pages.currentId();
      const pageId = nearestPageFor(
        ctx.pages.list(),
        target.hash,
        link.target.pageIndex,
        current === null ? 0 : ctx.pages.indexOf(current),
      );
      if (pageId === null) return false;
      void ctx.actions.invoke(
        'page.goTo',
        { screen: 'editor', source: 'gesture' },
        { pageId, recordReturn: true },
      );
      return true;
    }
    const a = ctx.camera.toClient(event.pageId, { x: link.rect.x, y: link.rect.y });
    const b = ctx.camera.toClient(event.pageId, {
      x: link.rect.x + link.rect.w,
      y: link.rect.y + link.rect.h,
    });
    const at = ctx.camera.toClient(event.pageId, event.at) ?? { x: 0, y: 0 };
    const anchor = a !== null && b !== null ? toRect(a, b) : toRect(at, at);
    state.setLinkPrompt({ href: link.target.href, label: linkLabel(link.target.href), anchor });
    return true;
  }

  const isReadOnly = (): boolean => ctx.engine.getSnapshot('status').readOnly;
  let lastReadOnly = isReadOnly();
  const hasSelection = (): boolean => {
    const snap = ctx.selection.get();
    return !snap.empty && snap.pageId !== null;
  };
  let lastSelection = hasSelection();

  const offs: (() => void)[] = [
    ctx.selection.registerTapHandler(tap),
    ctx.camera.subscribe(schedule),
    ctx.pages.subscribe(schedule),
    ctx.engine.subscribe('viewport', schedule),
    deps.docs.subscribe(schedule),
    deps.links.subscribe(schedule),
    ctx.engine.subscribe('status', () => {
      const readOnly = isReadOnly();
      if (readOnly !== lastReadOnly) {
        lastReadOnly = readOnly;
        ctx.actions.changed();
      }
    }),
    ctx.actions.register({
      id: 'notebook.share',
      title: t('editor.shareExport'),
      icon: 'share',
      group: 'notebook',
      enabled: () => true,
      run: () => {
        deps.openExport({
          notebookIds: [ctx.notebookId],
          pageIds: null,
          currentPageId: ctx.pages.currentId(),
          source: 'editor',
        });
      },
    }),
    // C2: B3s's More menu shows *Share as image* once this is registered; read-only notebooks keep it (D4).
    ctx.selection.subscribe(() => {
      const next = hasSelection();
      if (next !== lastSelection) {
        lastSelection = next;
        ctx.actions.changed();
      }
    }),
    ctx.actions.register({
      id: 'selection.shareImage',
      title: t('selection.shareImage'),
      icon: 'share',
      group: 'edit',
      enabled: hasSelection,
      run: () => {
        const snap = ctx.selection.get();
        if (snap.empty || snap.pageId === null || snap.bounds === null) return;
        deps.openExport({
          notebookIds: [ctx.notebookId],
          pageIds: null,
          currentPageId: snap.pageId,
          source: 'editor',
          selection: {
            pageId: snap.pageId,
            strokeIds: [...snap.strokeIds],
            itemIds: [...snap.itemIds],
            bounds: { x: snap.bounds.x, y: snap.bounds.y, w: snap.bounds.w, h: snap.bounds.h },
          },
          renderSelection: (ids, scale) => ctx.selection.renderSelection(ids, scale),
        });
      },
    }),
    ctx.actions.register<{ readonly pageIds?: readonly string[] } | undefined>({
      id: 'export.pages',
      title: t('export.title'),
      icon: 'file-text',
      group: 'pages',
      enabled: () => true,
      run: (_actionCtx, args) => {
        const live = new Set(ctx.pages.list().map((page) => page.id));
        const pageIds = (args?.pageIds ?? []).filter((id) => live.has(id));
        if (pageIds.length === 0) return;
        deps.openExport({
          notebookIds: [ctx.notebookId],
          pageIds,
          currentPageId: ctx.pages.currentId(),
          source: 'editor',
        });
      },
    }),
    ctx.actions.register<{ readonly afterPageId?: string } | undefined>({
      id: 'pdf.insertPages',
      title: t('pages.insertPdf'),
      icon: 'file-text',
      group: 'pages',
      enabled: () => !isReadOnly() && ctx.pages.notebook() !== null,
      run: async (_actionCtx, args) => {
        await insertPdfPages(ctx, deps.insert, {
          afterPageId: args?.afterPageId,
          signal: controller.signal,
        });
      },
    }),
  ];

  const provider = createPdfOutlineProvider({
    notebookId: ctx.notebookId,
    pages: ctx.pages,
    docs: deps.docs,
    scheduler: deps.scheduler,
  });
  const detachOutline = deps.outlines.attach(provider);

  const onResize = (): void => {
    schedule();
  };
  if (typeof window !== 'undefined') window.addEventListener('resize', onResize);
  schedule();

  return {
    state,
    tap,
    refresh,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      controller.abort();
      cancelFrame?.();
      cancelFrame = null;
      if (typeof window !== 'undefined') window.removeEventListener('resize', onResize);
      for (const off of offs.reverse()) off();
      detachOutline();
      provider.destroy();
      deps.raster.setWindow(null);
      state.setLinkPrompt(null);
      state.setBadges([]);
      unbindState();
    },
  };
}

/** `services.extensions.register('b7.pdf', createPdfExtension(deps))`. */
export function createPdfExtension(deps: PdfExtensionDeps): EngineExtensionFactory {
  return (ctx) => createPdfExtensionInstance(ctx, deps);
}
