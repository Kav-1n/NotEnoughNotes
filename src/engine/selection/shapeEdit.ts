/** Shape vertex editing (B3s item 9, SHP-2 editing): nodes, snapping to 0/45/90 degrees, and the vertex-drag claim. */
import {
  decodeStroke,
  encodeStroke,
  shapeSamples,
  SHAPE_KIND,
  snapAngle,
  type ShapeFit,
} from '@/ink';
import type { Point } from '@/lib/pure/geometry';
import type { PointerClaim, ToolPointer } from '../types';
import { PAN_SLOP_PT } from './constants';
import type { SelectionController } from './state';
import type { SelectionEnv } from './index';
// region C3
import { arrowKit } from '@/ink';

/** C3 item 6: an arrow's shaft (at least one head), else null; null until the kit loads. */
function arrowShaft(fit: ShapeFit): ShapeFit | null {
  const parts = arrowKit()?.parseArrow(fit) ?? null;
  return parts !== null && (parts.heads.start || parts.heads.end) ? parts.shaft : null;
}
// endregion C3

/** Visible node diameter in pt (the hit zone is 44 x 44 pt). */
export const NODE_SIZE_PT = 12;
export const NODE_ZONE_PT = 44;
/** Snap tolerance in degrees. */
export const SNAP_TOLERANCE_DEG = 5;

const EIGHTHS: readonly number[] = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);

/** Shapes whose vertices are editable (ellipses get the transform box only). */
export function isNodeEditable(fit: ShapeFit | null): fit is ShapeFit {
  return fit !== null && fit.kind !== SHAPE_KIND.ellipse;
}

function vertexList(fit: ShapeFit): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < fit.params.length; i += 2) {
    out.push({ x: fit.params[i] ?? 0, y: fit.params[i + 1] ?? 0 });
  }
  return out;
}

function rectCorners(fit: ShapeFit): Point[] {
  const [cx = 0, cy = 0, w = 0, h = 0, th = 0] = fit.params;
  const u = { x: Math.cos(th), y: Math.sin(th) };
  const v = { x: -Math.sin(th), y: Math.cos(th) };
  const at = (a: number, b: number): Point => ({
    x: cx + (u.x * w * a + v.x * h * b) / 2,
    y: cy + (u.y * w * a + v.y * h * b) / 2,
  });
  return [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
}

/** The editable vertices in order (a rectangle yields its four corners). */
export function shapeNodes(fit: ShapeFit): Point[] {
  // region C3
  // An arrow's nodes are its shaft vertices: heads follow their tips, never edited on their own.
  const shaft = arrowShaft(fit);
  if (shaft !== null) {
    return vertexList(shaft);
  }
  // endregion C3
  if (fit.kind === SHAPE_KIND.ellipse) {
    return [];
  }
  return fit.kind === SHAPE_KIND.rectangle ? rectCorners(fit) : vertexList(fit);
}

/** Snaps the edge `anchor`→`to` to a multiple of 45 degrees; returns the point and whether it snapped. */
export function snapEdge(anchor: Point, to: Point): { point: Point; snapped: boolean } {
  const dx = to.x - anchor.x;
  const dy = to.y - anchor.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) {
    return { point: to, snapped: false };
  }
  const angle = Math.atan2(dy, dx);
  const snapped = snapAngle(
    angle,
    [...EIGHTHS, ...EIGHTHS.map((a) => a - 2 * Math.PI)],
    (SNAP_TOLERANCE_DEG * Math.PI) / 180,
  );
  if (snapped === angle) {
    return { point: to, snapped: false };
  }
  return {
    point: { x: anchor.x + Math.cos(snapped) * len, y: anchor.y + Math.sin(snapped) * len },
    snapped: true,
  };
}

export interface NodeMove {
  readonly fit: ShapeFit;
  /** Dashed guide from the neighbour vertex through the snapped node, when the edge snapped. */
  readonly guide: readonly [Point, Point] | null;
}

/** The fit with node `index` moved to `to`. Vertex shapes snap against the previous vertex (next, for the first). */
export function moveNode(fit: ShapeFit, index: number, to: Point, snap = true): NodeMove | null {
  // region C3
  const kit = arrowKit();
  const shaft = arrowShaft(fit);
  if (kit !== null && shaft !== null) {
    const verts = vertexList(shaft);
    if (!Number.isInteger(index) || index < 0 || index >= verts.length) {
      return null;
    }
    const neighbour = verts[index > 0 ? index - 1 : 1];
    let point = to;
    let guide: NodeMove['guide'] = null;
    if (snap && neighbour !== undefined) {
      const s = snapEdge(neighbour, to);
      point = s.point;
      guide = s.snapped ? [neighbour, s.point] : null;
    }
    return { fit: kit.moveArrowVertex(fit, index, point), guide };
  }
  // endregion C3
  if (fit.kind === SHAPE_KIND.rectangle) {
    const corners = rectCorners(fit);
    const opposite = corners[(index + 2) % 4];
    if (opposite === undefined) {
      return null;
    }
    const th = fit.params[4] ?? 0;
    const u = { x: Math.cos(th), y: Math.sin(th) };
    const v = { x: -Math.sin(th), y: Math.cos(th) };
    const d = { x: to.x - opposite.x, y: to.y - opposite.y };
    const w = Math.abs(d.x * u.x + d.y * u.y);
    const h = Math.abs(d.x * v.x + d.y * v.y);
    return {
      fit: { kind: fit.kind, params: [(to.x + opposite.x) / 2, (to.y + opposite.y) / 2, w, h, th] },
      guide: null,
    };
  }
  const verts = vertexList(fit);
  if (index < 0 || index >= verts.length) {
    return null;
  }
  const neighbour = verts[index > 0 ? index - 1 : 1];
  let point = to;
  let guide: NodeMove['guide'] = null;
  if (snap && neighbour !== undefined) {
    const s = snapEdge(neighbour, to);
    point = s.point;
    guide = s.snapped ? [neighbour, s.point] : null;
  }
  verts[index] = point;
  return { fit: { kind: fit.kind, params: verts.flatMap((p) => [p.x, p.y]) }, guide };
}

/** The node under `client` (44 x 44 pt zones around each node), else null. */
export function hitNode(
  env: SelectionEnv,
  ctrl: SelectionController,
  client: Point,
): number | null {
  const sel = ctrl.api.get();
  if (sel.empty || sel.pageId === null || !isNodeEditable(sel.shape) || env.status.readOnly()) {
    return null;
  }
  const nodes = shapeNodes(sel.shape);
  let best: number | null = null;
  let bestD = Infinity;
  nodes.forEach((n, i) => {
    const c = env.camera.toClient(sel.pageId ?? '', n);
    if (c === null) {
      return;
    }
    const half = NODE_ZONE_PT / 2;
    const d = Math.hypot(c.x - client.x, c.y - client.y);
    if (Math.abs(c.x - client.x) <= half && Math.abs(c.y - client.y) <= half && d < bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

/** Writes a vertex move in one run, or nothing when the new fit has no valid samples. */
function commitShapeMove(
  env: SelectionEnv,
  ctrl: SelectionController,
  move: NodeMove,
  label: string,
  announce: (message: string) => void,
  failed: string,
): void {
  const sel = ctrl.api.get();
  const strokeId = sel.strokeIds[0];
  if (sel.pageId === null || strokeId === undefined) {
    return;
  }
  const { pageId } = sel;
  // Compute first: a null result (invalid fit, non-finite duration) leaves the stroke alone, no write, no history.
  const bytes = env.pages.page(pageId)?.stroke(strokeId) ?? null;
  const decoded = bytes === null ? null : decodeStroke(bytes);
  const next = decoded?.ok === true ? shapeSamples(move.fit, decoded.stroke) : null;
  if (next === null) {
    announce(failed);
    return;
  }
  env.pages.edit(pageId, label, (page) => {
    page.setStroke(strokeId, encodeStroke(next));
    return true;
  });
  ctrl.refresh();
}

export interface ShapeClaimText {
  readonly label: string;
  readonly failed: string;
  /** Announced when a tap arms a node (WCAG 2.5.7). */
  readonly prompt: string;
}

const isTap = (a: Point, b: Point): boolean => Math.hypot(a.x - b.x, a.y - b.y) < PAN_SLOP_PT;

/**
 * Claim for a vertex drag. Release rewrites the stroke under the same id in one run, or writes nothing. A tap (no
 * drag) arms the node instead: the next tap on the page moves it there (WCAG 2.5.7 single-pointer alternative).
 */
export function startShapeClaim(
  env: SelectionEnv,
  ctrl: SelectionController,
  index: number,
  down: ToolPointer,
  text: ShapeClaimText,
  announce: (message: string) => void,
): PointerClaim {
  const { shape } = ctrl.api.get();
  let last: NodeMove | null = null;
  let dragged = false;
  ctrl.setPhase('shape');
  let ended = false;
  const finish = (): void => {
    ended = true;
    ctrl.setActiveCancel(null);
    ctrl.setShapeDraft(null);
    ctrl.setPhase('idle');
  };
  ctrl.setActiveCancel(() => {
    if (!ended) finish();
  });
  return {
    onPointerMove(p: ToolPointer) {
      if (shape === null || ended) {
        return;
      }
      if (!isTap(down.client, p.client)) {
        dragged = true;
      }
      if (!dragged) {
        return;
      }
      last = moveNode(shape, index, p.at);
      ctrl.setShapeDraft(last);
      env.overlay.request();
    },
    onPointerUp() {
      if (ended) return;
      const move = last;
      finish();
      if (!dragged || move === null) {
        armVertex(ctrl, index, text.prompt, announce);
        return;
      }
      commitShapeMove(env, ctrl, move, text.label, announce, text.failed);
    },
    onPointerCancel() {
      if (!ended) finish();
    },
  };
}

function armVertex(
  ctrl: SelectionController,
  index: number,
  prompt: string,
  announce: (message: string) => void,
): void {
  ctrl.setPhase('shape');
  ctrl.setArmedVertex(index);
  ctrl.setActiveCancel(() => {
    ctrl.setPhase('idle');
  });
  announce(prompt);
}

/** The claim while a node is armed: a tap on the selection's page places it, a drag only disarms. */
export function startVertexPlaceClaim(
  env: SelectionEnv,
  ctrl: SelectionController,
  down: ToolPointer,
  text: ShapeClaimText,
  announce: (message: string) => void,
): PointerClaim {
  let moved = false;
  return {
    onPointerMove(p: ToolPointer) {
      if (!isTap(down.client, p.client)) {
        moved = true;
      }
    },
    onPointerUp(p: ToolPointer) {
      const index = ctrl.armedVertex();
      const sel = ctrl.api.get();
      if (index === null || ctrl.phase() !== 'shape') {
        return;
      }
      ctrl.setActiveCancel(null);
      ctrl.setPhase('idle');
      if (moved || sel.shape === null || p.pageId !== sel.pageId) {
        return;
      }
      const move = moveNode(sel.shape, index, p.at);
      if (move !== null) {
        commitShapeMove(env, ctrl, move, text.label, announce, text.failed);
      }
    },
    onPointerCancel() {
      // A cancelled contact leaves the node armed; Escape (selection.cancel) disarms it.
    },
  };
}
