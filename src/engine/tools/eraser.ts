/**
 * Stroke and precise erasers (INK-5, ADR-0002 §8, B3 item 5).
 *
 * One history entry per gesture via `ctx.history.group(label)`: `run` per move batch,
 * `end(meta)` on lift, `cancel()` on palm (E3). Supports P1 "Highlighter only" and
 * "Return to previous tool after lifting". Ignores holds, never calls `strokeEnd`.
 */
import { TOOL, encodeStroke, preciseErase, type Point } from '@/ink';
import { HistoryBusyError, type HistoryGroup } from '@/model';
import { tapeShield, type OrderedStroke } from '../tape/shield'; // B3x: named exception 3
import type { CancelReason, HistoryMeta, Tool, ToolContext, ToolFactory } from '../types';
import { createHoverPreview } from './hover';
import { DEFAULT_ERASER_OPTIONS, DEFAULT_HOVER_PREVIEW } from './prefs';

export const ERASER_ID = 'eraser';

interface EraserContact {
  readonly pointerId: number;
  readonly pageId: string;
  readonly group: HistoryGroup<HistoryMeta>;
  readonly shieldedIds: Set<string>; // B3x: ink shielded by covered tape earlier in this gesture
  lastAt: Point;
  erasedAny: boolean;
}

export const createEraser: ToolFactory = (ctx: ToolContext): Tool => {
  let active: EraserContact | null = null;
  const hover = createHoverPreview(() => {
    ctx.overlay.request();
  });

  function eraseSegment(c: EraserContact, path: readonly Point[]): void {
    if (path.length === 0 || ctx.readOnly()) return;
    const page = ctx.pages.page(c.pageId);
    if (page === null) return;
    const opts = ctx.settings.snapshot().eraser ?? DEFAULT_ERASER_OPTIONS;
    const radius = opts.size / 2;
    const hitIds = ctx.hit.strokesTouching(c.pageId, path, radius);
    if (hitIds.length === 0) return;

    const toDelete: string[] = [];
    const toReplace: { readonly id: string; readonly pieces: Uint8Array[] }[] = [];
    let allowedIds: Set<string> | null = null; // B3x

    for (const id of hitIds) {
      const stroke = ctx.hit.stroke(c.pageId, id);
      if (stroke === null) continue;
      if (opts.highlighterOnly && stroke.tool !== TOOL.highlighter) continue;
      // region B3x
      // B3x named exception 3: tapeShield check goes here.
      if (allowedIds === null) {
        const ordered: OrderedStroke[] = [];
        for (const sid of page.strokeIds()) {
          const s = ctx.hit.stroke(c.pageId, sid);
          if (s !== null) ordered.push({ id: sid, stroke: s });
        }
        allowedIds = new Set(tapeShield(ordered, hitIds, path, radius));
        for (const hid of hitIds) {
          if (!allowedIds.has(hid)) c.shieldedIds.add(hid);
        }
      }
      if (!allowedIds.has(id) || c.shieldedIds.has(id)) continue;
      // endregion B3x
      if (opts.mode === 'stroke') {
        toDelete.push(id);
      } else {
        const pieces = preciseErase(stroke, path, radius);
        if (pieces !== null) {
          toReplace.push({ id, pieces: pieces.map((piece) => encodeStroke(piece)) });
        }
      }
    }

    if (toDelete.length === 0 && toReplace.length === 0) return;

    c.group.run(() => {
      for (const id of toDelete) {
        page.deleteStroke(id, 'local');
      }
      for (const entry of toReplace) {
        page.deleteStroke(entry.id, 'local');
        for (const bytes of entry.pieces) {
          page.setStroke(ctx.ids.newId(), bytes, 'local');
        }
      }
    });
    c.erasedAny = true;
  }

  return {
    onPointerDown(p) {
      hover.clear();
      if (active !== null || ctx.readOnly()) return;
      const page = ctx.pages.page(p.pageId);
      if (page === null) return;
      let group: HistoryGroup<HistoryMeta>;
      try {
        group = ctx.history.group(ctx.strings.eraseLabel);
      } catch (error) {
        if (error instanceof HistoryBusyError) return;
        throw error;
      }
      const pts: Point[] =
        p.samples.length > 0 ? p.samples.map((s) => ({ x: s.x, y: s.y })) : [p.at];
      active = {
        pointerId: p.pointerId,
        pageId: p.pageId,
        group,
        shieldedIds: new Set(),
        lastAt: pts[pts.length - 1] ?? p.at,
        erasedAny: false,
      };
      eraseSegment(active, pts);
    },
    onPointerMove(p) {
      if (active?.pointerId !== p.pointerId) return;
      const pts: Point[] = [active.lastAt];
      if (p.samples.length > 0) {
        for (const s of p.samples) pts.push({ x: s.x, y: s.y });
      } else {
        pts.push(p.at);
      }
      active.lastAt = pts[pts.length - 1] ?? p.at;
      eraseSegment(active, pts);
    },
    onPointerUp(p) {
      if (active?.pointerId !== p.pointerId) return;
      const c = active;
      active = null;
      const pts: Point[] = [c.lastAt];
      if (p.samples.length > 0) {
        for (const s of p.samples) pts.push({ x: s.x, y: s.y });
      } else {
        pts.push(p.at);
      }
      eraseSegment(c, pts);
      if (c.erasedAny) {
        c.group.end(ctx.meta(c.pageId));
      } else {
        c.group.cancel();
      }
      const opts = ctx.settings.snapshot().eraser ?? DEFAULT_ERASER_OPTIONS;
      if (opts.autoDeselect) {
        ctx.settings.returnToPrevious?.();
      }
    },
    onPointerCancel(p, _reason: CancelReason) {
      if (active?.pointerId !== p.pointerId) return;
      const c = active;
      active = null;
      c.group.cancel();
    },
    onHover(p) {
      if (active !== null) {
        hover.clear();
        return;
      }
      hover.update(p);
    },
    overlayActive: () => hover.active() && (ctx.settings.hoverPreview?.() ?? DEFAULT_HOVER_PREVIEW),
    renderOverlay(o) {
      const opts = ctx.settings.snapshot().eraser ?? DEFAULT_ERASER_OPTIONS;
      hover.render(o, ctx.settings.hoverPreview?.() ?? DEFAULT_HOVER_PREVIEW, {
        kind: 'eraser',
        diameterPt: opts.size,
      });
    },
    cursor: () => ({
      css: 'crosshair',
      hoverRadiusPt: (ctx.settings.snapshot().eraser ?? DEFAULT_ERASER_OPTIONS).size / 2,
    }),
    deactivate() {
      if (active !== null) {
        active.group.cancel();
        active = null;
      }
      hover.clear();
    },
  };
};
