/**
 * Lasso tool and its pointer claim (B3s item 2). While the lasso tool is active the selection interceptor claims
 * every down on a page, so the tool's own pointer handlers only run if the claim is refused. The path is shared with
 * the tool's overlay through a per-`SelectionApi` session.
 */
import { INPUT_CONFIG } from '../input/config';
import type {
  CancelReason,
  CursorSpec,
  OverlayContext,
  PointerClaim,
  SelectionApi,
  Tool,
  ToolContext,
  ToolPointer,
} from '../types';
import { lassoHits } from './ops';
import { controllerFor, type SelectionController } from './state';
import type { SelectionEnv } from './index';

interface LassoSession {
  pageId: string | null;
  path: { x: number; y: number }[];
  /** Selection to restore if the gesture is cancelled. */
  before: unknown;
}

const sessions = new WeakMap<SelectionApi, LassoSession>();

function sessionFor(api: SelectionApi): LassoSession {
  let s = sessions.get(api);
  if (s === undefined) {
    s = { pageId: null, path: [], before: null };
    sessions.set(api, s);
  }
  return s;
}

const SLOP_PT = INPUT_CONFIG.panSlopPt.value;

function pathLength(path: readonly { x: number; y: number }[]): number {
  let sum = 0;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1];
    const b = path[i];
    if (a !== undefined && b !== undefined) {
      sum += Math.hypot(b.x - a.x, b.y - a.y);
    }
  }
  return sum;
}

/** The claim for one lasso contact; `onTap` runs for a path shorter than the pan slop. */
export function startLassoClaim(
  env: SelectionEnv,
  ctrl: SelectionController,
  p: ToolPointer,
  onTap: (p: ToolPointer) => void,
): PointerClaim {
  const session = sessionFor(ctrl.api);
  session.pageId = p.pageId;
  session.path = [{ x: p.at.x, y: p.at.y }];
  session.before = ctrl.api.toMeta();
  ctrl.setPhase('lasso');
  env.overlay.request();
  let ended = false;
  const finish = (): void => {
    ended = true;
    ctrl.setActiveCancel(null);
    session.pageId = null;
    session.path = [];
    env.overlay.request();
  };
  const abort = (): void => {
    if (ended) return;
    finish();
    ctrl.setPhase('idle');
    ctrl.api.restore(session.before);
  };
  ctrl.setActiveCancel(abort);
  return {
    onPointerMove(q) {
      if (ended) return;
      session.path.push({ x: q.at.x, y: q.at.y });
      env.overlay.request();
    },
    onPointerUp(q) {
      if (ended) return;
      session.path.push({ x: q.at.x, y: q.at.y });
      const path = session.path;
      const pageId = session.pageId ?? q.pageId;
      const short = pathLength(path) < SLOP_PT;
      finish();
      ctrl.setPhase('idle');
      if (short) {
        onTap(q);
        return;
      }
      const { strokeIds, itemIds } = lassoHits(env, pageId, path, ctrl.filters());
      if (strokeIds.length + itemIds.length === 0) {
        ctrl.api.clear();
      } else {
        ctrl.api.set({ empty: false, pageId, strokeIds, itemIds });
      }
    },
    onPointerCancel(_q: ToolPointer, _reason: CancelReason) {
      abort();
    },
  };
}

export function lassoToolFactory(ctx: ToolContext): Tool {
  const ctrl = controllerFor(ctx.selection);
  ctrl?.setLassoActive(true);
  const cursor: CursorSpec = { css: 'crosshair' };
  return {
    onPointerDown: () => undefined,
    onPointerMove: () => undefined,
    onPointerUp: () => undefined,
    onPointerCancel: () => undefined,
    cursor: () => cursor,
    renderOverlay(o: OverlayContext) {
      const s = sessions.get(ctx.selection);
      if (s === undefined || s.pageId === null || s.path.length < 2) {
        return;
      }
      const pts = s.path.map((pt) => o.toOverlay(s.pageId ?? '', pt));
      const c = o.ctx;
      c.save();
      c.setLineDash([6, 4]);
      c.lineWidth = 1.5;
      c.lineJoin = 'round';
      c.strokeStyle = overlayAccent(ctx);
      c.beginPath();
      let started = false;
      for (const pt of pts) {
        if (pt === null) {
          continue;
        }
        if (started) {
          c.lineTo(pt.x, pt.y);
        } else {
          c.moveTo(pt.x, pt.y);
          started = true;
        }
      }
      c.stroke();
      c.restore();
    },
    deactivate() {
      ctrl?.setLassoActive(false);
      sessions.delete(ctx.selection);
    },
  };
}

function overlayAccent(ctx: ToolContext): string {
  const root = ctx.overlay.element.ownerDocument.documentElement;
  const v = ctx.overlay.element.ownerDocument.defaultView
    ?.getComputedStyle(root)
    .getPropertyValue('--border-accent')
    .trim();
  return v !== undefined && v !== '' ? v : '#9373D1';
}
