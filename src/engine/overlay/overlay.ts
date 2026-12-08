/**
 * Screen-space overlay (B1b item 5): a viewport-sized canvas inside `.overlay` that the active tool draws on through
 * `Tool.renderOverlay`. `request()` coalesces to one pass per animation frame; nothing is drawn per pointer event.
 */
import type { Point } from '@/lib/pure/geometry';
import type { Ctx2D, OverlayApi, Tool } from '../types';

/** Idle time (ms) before releasing an inactive overlay canvas backing store (B3-fix2 ruling 1). */
export const OVERLAY_RELEASE_IDLE_MS = 1500;

export interface OverlayDeps {
  /** The `.overlay` element (screen space, `pointer-events: none` by default). */
  readonly element: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly requestFrame: (cb: () => void) => number;
  readonly cancelFrame: (id: number) => void;
  /** Optional timer hooks for idle canvas release; default to `globalThis.setTimeout`/`clearTimeout`. */
  readonly setTimer?: (cb: () => void, ms: number) => unknown;
  readonly clearTimer?: (id: unknown) => void;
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
  const scheduleTimer =
    deps.setTimer ?? ((cb: () => void, ms: number): unknown => globalThis.setTimeout(cb, ms));
  const cancelTimer =
    deps.clearTimer ??
    ((id: unknown): void => {
      globalThis.clearTimeout(id as ReturnType<typeof setTimeout>);
    });
  let ctx: Ctx2D | null = null;
  let frame: number | null = null;
  let releaseTimer: unknown = null;
  let dirtyCanvas = false;
  let destroyed = false;

  const cancelRelease = (): void => {
    if (releaseTimer !== null) {
      cancelTimer(releaseTimer);
      releaseTimer = null;
    }
  };

  const scheduleRelease = (): void => {
    if (releaseTimer !== null || (canvas.width === 0 && canvas.height === 0)) return;
    releaseTimer = scheduleTimer(() => {
      releaseTimer = null;
      if (destroyed) return;
      canvas.width = 0;
      canvas.height = 0;
      ctx = null;
      dirtyCanvas = false;
    }, OVERLAY_RELEASE_IDLE_MS);
  };

  const context = (): Ctx2D | null => {
    ctx ??= canvas.getContext('2d');
    return ctx;
  };

  const flush = (): void => {
    frame = null;
    if (destroyed) return;
    const tool = deps.tool();
    const active = tool?.renderOverlay !== undefined && (tool.overlayActive?.() ?? true);
    if (!active) {
      if (dirtyCanvas) {
        const c = context();
        if (c !== null) {
          c.setTransform(1, 0, 0, 1, 0, 0);
          c.clearRect(0, 0, canvas.width, canvas.height);
        }
        dirtyCanvas = false;
      }
      scheduleRelease();
      return;
    }

    cancelRelease();
    const { w, h } = deps.size();
    const dpr = deps.dpr();
    const widthPx = Math.max(0, Math.round(w * dpr));
    const heightPx = Math.max(0, Math.round(h * dpr));
    if (canvas.width !== widthPx || canvas.height !== heightPx) {
      canvas.width = widthPx;
      canvas.height = heightPx;
    }
    const c = context();
    if (c === null) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, widthPx, heightPx);
    dirtyCanvas = false;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    tool.renderOverlay?.({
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
      cancelRelease();
      if (frame !== null) deps.cancelFrame(frame);
      frame = null;
      canvas.width = 0;
      canvas.height = 0;
      ctx = null;
    },
  };
}
