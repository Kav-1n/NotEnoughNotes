/**
 * Hover preview for pens, highlighter, shape tool and eraser (ADR-0006 §4, B3 item 8).
 *
 * Draws the nib footprint at the current width and colour (or eraser ring at eraser size) on
 * the overlay canvas when `DeviceSettings.hoverPreview` is true; clears on `onHover(null)`
 * and pen-down.
 */
import type { OverlayContext, Point, ToolPointer } from '../types';

export interface HoverStyle {
  readonly kind: 'nib' | 'eraser';
  readonly diameterPt: number;
  readonly color?: string;
}

export interface HoverPreview {
  update(p: ToolPointer | null): void;
  clear(): void;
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
    render(o: OverlayContext, enabled: boolean, style: HoverStyle): void {
      if (!enabled || state === null) return;
      const pos = o.toOverlay(state.pageId, state.at);
      if (pos === null) return;
      const radiusPx = Math.max(1.5, (style.diameterPt * o.zoom) / 2);
      const { ctx } = o;
      ctx.save();
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radiusPx, 0, Math.PI * 2);
      if (style.kind === 'eraser') {
        ctx.strokeStyle = 'rgba(25, 24, 32, 0.7)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, Math.max(0.5, radiusPx - 1.25), 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.fillStyle = style.color ?? '#191820FF';
        ctx.globalAlpha = 0.35;
        ctx.fill();
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = style.color ?? '#191820FF';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    },
  };
}
