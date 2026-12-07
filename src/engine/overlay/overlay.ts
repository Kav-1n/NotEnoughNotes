/**
 * Screen-space overlay (B1b item 5): a viewport-sized canvas inside `.overlay` that the active tool draws on through
 * `Tool.renderOverlay`. `request()` coalesces to one pass per animation frame; nothing is drawn per pointer event.
 */
import type { Point } from '@/lib/pure/geometry';
import type { Ctx2D, OverlayApi, Tool } from '../types';

export interface OverlayDeps {
  /** The `.overlay` element (screen space, `pointer-events: none` by default). */
  readonly element: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly requestFrame: (cb: () => void) => number;
  readonly cancelFrame: (id: number) => void;
  /** Cached viewport size in CSS px (no layout reads here). */
  size(): { readonly w: number; readonly h: number };
  dpr(): number;
  zoom(): number;
  toOverlay(pageId: string, at: Point): Point | null;
  tool(): Tool | null;
}

export interface Overlay extends OverlayApi {
  /** Draws immediately (used by tests and on resize). */
  flush(): void;
  destroy(): void;
}

export function createOverlay(deps: OverlayDeps): Overlay {
  const { canvas } = deps;
  let ctx: Ctx2D | null = null;
  let frame: number | null = null;
  let dirtyCanvas = false;
  let destroyed = false;

  const context = (): Ctx2D | null => {
    ctx ??= canvas.getContext('2d');
    return ctx;
  };

  const flush = (): void => {
    frame = null;
    if (destroyed) return;
    const tool = deps.tool();
    const { w, h } = deps.size();
    const dpr = deps.dpr();
    const widthPx = Math.max(0, Math.round(w * dpr));
    const heightPx = Math.max(0, Math.round(h * dpr));
    if (tool?.renderOverlay === undefined && !dirtyCanvas) return;
    if (canvas.width !== widthPx || canvas.height !== heightPx) {
      canvas.width = widthPx;
      canvas.height = heightPx;
    }
    const c = context();
    if (c === null) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, widthPx, heightPx);
    dirtyCanvas = false;
    if (tool?.renderOverlay === undefined) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    tool.renderOverlay({
      ctx: c,
      dpr,
      zoom: deps.zoom(),
      toOverlay: (pageId, at) => deps.toOverlay(pageId, at),
    });
    dirtyCanvas = true;
  };

  return {
    element: deps.element,
    request(): void {
      if (destroyed || frame !== null) return;
      frame = deps.requestFrame(flush);
    },
    flush,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      if (frame !== null) deps.cancelFrame(frame);
      frame = null;
      canvas.width = 0;
      canvas.height = 0;
      ctx = null;
    },
  };
}
