/**
 * Hover preview for pens, highlighter, shape tool and eraser (ADR-0006 §4, B3 item 8; B3-fix nit 19).
 *
 * Draws the nib footprint at the current width and colour (or eraser ring at eraser size) on
 * the overlay canvas when `DeviceSettings.hoverPreview` is true; clears on `onHover(null)`
 * and pen-down.
 */
import type { OverlayContext, Point, ToolPointer } from '../types';
import { DEFAULT_PEN_COLOR } from './toolsState';

// src: B3 choice (hover preview visual geometry & contrast rings)
const HOVER_MIN_RADIUS_PX = 1.5;
const ERASER_OUTER_STROKE = 'rgba(25, 24, 32, 0.7)';
const ERASER_INNER_STROKE = 'rgba(255, 255, 255, 0.75)';
const ERASER_OUTER_LINE_WIDTH_PX = 1.5;
const ERASER_INNER_LINE_WIDTH_PX = 1;
const ERASER_INNER_INSET_PX = 1.25;
const NIB_FILL_ALPHA = 0.35;
const NIB_STROKE_ALPHA = 0.85;
const NIB_STROKE_LINE_WIDTH_PX = 1;

export interface HoverStyle {
  readonly kind: 'nib' | 'eraser';
  readonly diameterPt: number;
  readonly color?: string;
}

export interface HoverPreview {
  update(p: ToolPointer | null): void;
  clear(): void;
  active(): boolean;
  render(o: OverlayContext, enabled: boolean, style: HoverStyle): void;
}

export function createHoverPreview(requestOverlay: () => void): HoverPreview {
  let state: { readonly pageId: string; readonly at: Point } | null = null;

  return {
    update(p: ToolPointer | null): void {
      if (p === null) {
        if (state !== null) {
          state = null;
          requestOverlay();
        }
        return;
      }
      state = { pageId: p.pageId, at: p.at };
      requestOverlay();
    },
    clear(): void {
      if (state !== null) {
        state = null;
        requestOverlay();
      }
    },
    active(): boolean {
      return state !== null;
    },
    render(o: OverlayContext, enabled: boolean, style: HoverStyle): void {
      if (!enabled || state === null) return;
      const pos = o.toOverlay(state.pageId, state.at);
      if (pos === null) return;
      const radiusPx = Math.max(HOVER_MIN_RADIUS_PX, (style.diameterPt * o.zoom) / 2);
      const { ctx } = o;
      ctx.save();
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radiusPx, 0, Math.PI * 2);
      if (style.kind === 'eraser') {
        ctx.strokeStyle = ERASER_OUTER_STROKE;
        ctx.lineWidth = ERASER_OUTER_LINE_WIDTH_PX;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, Math.max(0.5, radiusPx - ERASER_INNER_INSET_PX), 0, Math.PI * 2);
        ctx.strokeStyle = ERASER_INNER_STROKE;
        ctx.lineWidth = ERASER_INNER_LINE_WIDTH_PX;
        ctx.stroke();
      } else {
        const nibColor = style.color ?? DEFAULT_PEN_COLOR;
        ctx.fillStyle = nibColor;
        ctx.globalAlpha = NIB_FILL_ALPHA;
        ctx.fill();
        ctx.globalAlpha = NIB_STROKE_ALPHA;
        ctx.strokeStyle = nibColor;
        ctx.lineWidth = NIB_STROKE_LINE_WIDTH_PX;
        ctx.stroke();
      }
      ctx.restore();
    },
  };
}
