/**
 * One shared 512 × 512 highlighter scratch canvas per engine (ADR-0002 §6, A4 F15): a tile's highlighter strokes are
 * drawn opaque into it, then composited once onto the base tile with B1a `highlighterComposite(tone)`, so overlapping
 * highlights never darken each other. Skipped entirely when a tile has no highlighter strokes.
 */
import { highlighterComposite } from '@/ink';
import type { Ctx2D } from '../types';
import type { InkTone } from './path2dCache';
import type { PoolCanvasElement } from './pool';

export const SCRATCH_SIDE_PX = 512;

export interface HighlighterScratch {
  /** Clears `w × h` device px at the origin and returns the context (identity transform). */
  begin(widthPx: number, heightPx: number): Ctx2D | null;
  /** Composites the scratch's `w × h` region onto `target` at device px (`x`, `y`). */
  composite(
    target: Ctx2D,
    x: number,
    y: number,
    widthPx: number,
    heightPx: number,
    tone: InkTone,
  ): void;
  destroy(): void;
}

export function createHighlighterScratch(
  createCanvas: () => PoolCanvasElement,
): HighlighterScratch {
  let canvas: PoolCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  return {
    begin(widthPx, heightPx) {
      if (canvas === null) {
        canvas = createCanvas();
        canvas.width = SCRATCH_SIDE_PX;
        canvas.height = SCRATCH_SIDE_PX;
        ctx = canvas.getContext('2d');
      }
      if (ctx === null) return null;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, Math.min(widthPx, SCRATCH_SIDE_PX), Math.min(heightPx, SCRATCH_SIDE_PX));
      return ctx;
    },
    composite(target, x, y, widthPx, heightPx, tone) {
      if (canvas === null) return;
      const spec = highlighterComposite(tone);
      const w = Math.min(widthPx, SCRATCH_SIDE_PX);
      const h = Math.min(heightPx, SCRATCH_SIDE_PX);
      target.save();
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.globalCompositeOperation = spec.blend;
      target.globalAlpha = spec.alpha;
      target.drawImage(canvas as unknown as CanvasImageSource, 0, 0, w, h, x, y, w, h);
      target.restore();
    },
    destroy() {
      if (canvas !== null) {
        canvas.width = 0;
        canvas.height = 0;
      }
      canvas = null;
      ctx = null;
    },
  };
}
