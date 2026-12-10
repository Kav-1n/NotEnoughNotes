/**
 * Wet ink (B1b item 6; ADR-0002 §6). One viewport-sized `canvas.wet` above the pages. Tools draw the live outline in
 * `pointermove` (never in rAF): only the dirty rect from `builder.dirtyBounds()` grown by 1 device px is cleared and
 * refilled, clipped to the owning page. The fill goes through the same `fillOutline` → B1a `traceOutline` path and
 * `OUTLINE_FILL_RULE` as committed tiles (E1), with the colour adapted to the page tone exactly as tiles do.
 */
import { highlighterComposite, splitInkHex, TOOL, type Outline } from '@/ink';
import type { Rect } from '@/lib/pure/geometry';
import type { Ctx2D, WetInkApi, WetPaint } from '../types';
import {
  browserPathFactory,
  fillOutline,
  inkColor,
  type InkTone,
  type PathFactory,
} from '../render/path2dCache';
// region C6
import { fillComposite } from '@/ink';
import { fillPath } from '../render/path2dCache';
// endregion C6

/** Where a page sits in the wet canvas: device px per pt and the page origin in device px. */
export interface WetPlacement {
  readonly scale: number;
  readonly originX: number;
  readonly originY: number;
  readonly size: { readonly w: number; readonly h: number };
  readonly tone: InkTone;
  readonly darkPaperHex?: string;
}

export interface WetLayerDeps {
  /** The wet canvas context (device px, identity transform at rest). */
  readonly ctx: Ctx2D;
  /** The wet canvas size in device px. */
  size(): { readonly widthPx: number; readonly heightPx: number };
  placement(pageId: string): WetPlacement | null;
  readonly makePath?: PathFactory;
  /** Monotonic ms for the wet-draw timing counter (INK-9). */
  readonly now?: () => number;
}

export interface WetLayer extends WetInkApi {
  /** Redraws the last wet outline in full (after a camera or resize change mid-stroke). */
  refresh(): void;
  /** True while wet ink is on the canvas. */
  readonly active: boolean;
  /** Duration of the last `draw` in ms (diagnostics). */
  readonly lastDrawMs: number;
}

interface DeviceBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function toDevice(rect: Rect, p: WetPlacement): DeviceBox {
  return {
    x0: Math.floor(p.originX + rect.x * p.scale) - 1,
    y0: Math.floor(p.originY + rect.y * p.scale) - 1,
    x1: Math.ceil(p.originX + (rect.x + rect.w) * p.scale) + 1,
    y1: Math.ceil(p.originY + (rect.y + rect.h) * p.scale) + 1,
  };
}

function intersect(a: DeviceBox, b: DeviceBox): DeviceBox | null {
  const box = {
    x0: Math.max(a.x0, b.x0),
    y0: Math.max(a.y0, b.y0),
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
  };
  return box.x1 > box.x0 && box.y1 > box.y0 ? box : null;
}

function unionBox(a: DeviceBox | null, b: DeviceBox): DeviceBox {
  if (a === null) return { ...b };
  return {
    x0: Math.min(a.x0, b.x0),
    y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
  };
}

export function createWetLayer(deps: WetLayerDeps): WetLayer {
  const makePath = deps.makePath ?? browserPathFactory;
  const now = deps.now ?? (() => 0);
  /** Device px touched since the last clear. */
  let drawn: DeviceBox | null = null;
  let last: { pageId: string; outline: Outline; paint: WetPaint } | null = null;
  let lastDrawMs = 0;

  function pageBox(p: WetPlacement): DeviceBox {
    const { widthPx, heightPx } = deps.size();
    const page: DeviceBox = {
      x0: Math.round(p.originX),
      y0: Math.round(p.originY),
      x1: Math.round(p.originX + p.size.w * p.scale),
      y1: Math.round(p.originY + p.size.h * p.scale),
    };
    return (
      intersect(page, { x0: 0, y0: 0, x1: widthPx, y1: heightPx }) ?? {
        x0: 0,
        y0: 0,
        x1: 0,
        y1: 0,
      }
    );
  }

  function draw(pageId: string, outline: Outline, paint: WetPaint, dirty: Rect | null): void {
    const t0 = now();
    last = { pageId, outline, paint };
    const p = deps.placement(pageId);
    if (p === null) return;
    const page = pageBox(p);
    let box: DeviceBox | null;
    if (dirty === null) {
      if (drawn !== null) clearBox(drawn);
      drawn = null;
      box = page.x1 > page.x0 ? page : null;
    } else {
      box = intersect(toDevice(dirty, p), page);
    }
    if (box === null) return;
    const ctx = deps.ctx;
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const w = box.x1 - box.x0;
      const h = box.y1 - box.y0;
      ctx.clearRect(box.x0, box.y0, w, h);
      ctx.beginPath();
      ctx.rect(box.x0, box.y0, w, h);
      ctx.clip();
      ctx.setTransform(p.scale, 0, 0, p.scale, p.originX, p.originY);
      const color = inkColor(paint.color, paint.tool, p.tone, p.darkPaperHex);
      if (paint.tool === TOOL.highlighter) {
        // One polygon per stroke, so a single translucent fill never darkens itself.
        const spec = highlighterComposite(p.tone);
        ctx.globalCompositeOperation = spec.blend;
        ctx.globalAlpha = spec.alpha;
        fillOutline(ctx, outline, splitInkHex(color).rgb, makePath);
      } else {
        fillOutline(ctx, outline, color, makePath);
      }
      // region C6
      // The hold-snap Auto-fill wash, above the wet ink like the wet highlighter, composited as tiles do (C6 item 3).
      if (paint.fill !== undefined && paint.fill.length >= 3) {
        const spec = fillComposite(p.tone, color);
        ctx.globalCompositeOperation = spec.blend;
        ctx.globalAlpha = spec.alpha;
        const path = makePath();
        paint.fill.forEach((pt, i) => {
          if (i === 0) path.moveTo(pt.x, pt.y);
          else path.lineTo(pt.x, pt.y);
        });
        path.closePath();
        fillPath(ctx, path, splitInkHex(color).rgb);
      }
      // endregion C6
    } finally {
      ctx.restore();
    }
    drawn = unionBox(drawn, box);
    lastDrawMs = now() - t0;
  }

  function clearBox(box: DeviceBox): void {
    const ctx = deps.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
    ctx.restore();
  }

  return {
    draw,
    clear() {
      if (drawn !== null) clearBox(drawn);
      drawn = null;
      last = null;
    },
    refresh() {
      if (last === null) return;
      draw(last.pageId, last.outline, last.paint, null);
    },
    get active() {
      return drawn !== null;
    },
    get lastDrawMs() {
      return lastDrawMs;
    },
  };
}
