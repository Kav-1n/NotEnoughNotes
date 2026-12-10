/** Transform helpers (B3s items 4 and 5). */
import { bakeTransform, encodeStroke, INK_ALGORITHM_VERSION, TOOL, type StrokeData } from '@/ink';
import { IDENTITY, multiplyMatrix, type Matrix } from '@/lib/pure/geometry';
import type { PointerClaim, SelectionGuide, ToolPointer } from '../types';
import { PAN_SLOP_PT, ROTATE_SNAP_DEG } from './constants';
import {
  collectSnapCandidates,
  MIN_RESIZE_SCALE,
  snapBoxCornerResize,
  snapBoxEdgeResize,
  snapBoxMove,
  snapThresholdPt,
  type SnapCandidates,
} from './guides';
import { applyMatrixToSelection, commitDuplicateAtDelta } from './ops';
import type { GuidesUpdate, SelectionController } from './state';
import { selectionStrings } from './strings';
import type { SelectionEnv } from './index';

const SAMPLES = 24;

/** A deterministic set of `n` pen strokes plus a similarity matrix, for the bake measure (no timing assertion). */
export function transformMeasureFixture(n: number): {
  readonly strokes: readonly StrokeData[];
  readonly matrix: Matrix;
} {
  const strokes: StrokeData[] = [];
  for (let i = 0; i < n; i += 1) {
    const x0 = (i % 40) * 12;
    const y0 = Math.floor(i / 40) * 12;
    const x = new Float64Array(SAMPLES);
    const y = new Float64Array(SAMPLES);
    const t = new Float64Array(SAMPLES);
    const pressure = new Float64Array(SAMPLES);
    for (let k = 0; k < SAMPLES; k += 1) {
      x[k] = x0 + k * 0.5;
      y[k] = y0 + Math.sin(k / 3) * 3;
      t[k] = k * 8;
      pressure[k] = 0.5;
    }
    strokes.push({
      tool: TOOL.ballpoint,
      style: { color: '#1B1B1FFF', width: 2, stabiliser: 0, dashed: false, nibAngle: 'auto' },
      algorithmVersion: INK_ALGORITHM_VERSION,
      createdAt: { ms: 1_700_000_000_000 + i, counter: 0 },
      pressureMode: 'measured',
      samples: { x, y, t, pressure },
    });
  }
  const c = Math.cos(0.3) * 1.1;
  const s = Math.sin(0.3) * 1.1;
  return { strokes, matrix: [c, s, -s, c, 40, 25] };
}

/** Bakes `m` into every stroke and re-encodes it (what the release of a transform writes). */
export function bakeAll(strokes: readonly StrokeData[], m: Matrix): Uint8Array[] {
  return strokes.map((s) => encodeStroke(bakeTransform(s, m)));
}

// ---------------------------------------------------------------------------------------------------------------
// The transform box claim (B3s item 4)
// ---------------------------------------------------------------------------------------------------------------

/** 44×44 pt hit zone around each handle. */
export const HANDLE_ZONE_PT = 44;
/** Distance of the rotate handle above the box's top edge, in client px. */
export const ROTATE_HANDLE_OFFSET_PX = 36;

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate' | 'move';

interface Pt {
  x: number;
  y: number;
}

export function translateMatrix(dx: number, dy: number): Matrix {
  return [1, 0, 0, 1, dx, dy];
}

/** Scale `kx`, `ky` about `anchor` (page pt). */
export function scaleAbout(kx: number, ky: number, anchor: Pt): Matrix {
  return [kx, 0, 0, ky, anchor.x - kx * anchor.x, anchor.y - ky * anchor.y];
}

export function rotateAbout(rad: number, c: Pt): Matrix {
  const cs = Math.cos(rad);
  const sn = Math.sin(rad);
  return [cs, sn, -sn, cs, c.x - cs * c.x + sn * c.y, c.y - sn * c.x - cs * c.y];
}

/** Snaps `deg` to 0/90/180/270 (and their multiples of 360) within `ROTATE_SNAP_DEG`. */
export function snapRotationDeg(deg: number): number {
  const nearest = Math.round(deg / 90) * 90 || 0;
  return Math.abs(deg - nearest) <= ROTATE_SNAP_DEG ? nearest + 0 : deg;
}

const HANDLE_POINTS: Record<Exclude<HandleId, 'rotate' | 'move'>, readonly [number, number]> = {
  nw: [0, 0],
  n: [0.5, 0],
  ne: [1, 0],
  e: [1, 0.5],
  se: [1, 1],
  s: [0.5, 1],
  sw: [0, 1],
  w: [0, 0.5],
};

const OPPOSITE: Record<Exclude<HandleId, 'rotate' | 'move'>, readonly [number, number]> = {
  nw: [1, 1],
  n: [0.5, 1],
  ne: [0, 1],
  e: [0, 0.5],
  se: [0, 0],
  s: [0.5, 0],
  sw: [1, 0],
  w: [1, 0.5],
};

/** The handle (or `'move'` inside the box) under a client point; `null` outside. `box` is in client px. */
export function hitHandle(
  box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  client: Pt,
  withHandles: boolean,
): HandleId | null {
  // Zones shrink on small boxes (never past a third of a side) so the middle always stays a move zone.
  const halfX = Math.min(HANDLE_ZONE_PT / 2, box.w / 3);
  const halfY = Math.min(HANDLE_ZONE_PT / 2, box.h / 3);
  const near = (px: number, py: number): boolean =>
    Math.abs(client.x - px) <= halfX && Math.abs(client.y - py) <= halfY;
  if (withHandles) {
    if (near(box.x + box.w / 2, box.y - ROTATE_HANDLE_OFFSET_PX)) return 'rotate';
    for (const id of ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'] as const) {
      const [fx, fy] = HANDLE_POINTS[id];
      if (near(box.x + fx * box.w, box.y + fy * box.h)) return id;
    }
  }
  const inside =
    client.x >= box.x &&
    client.x <= box.x + box.w &&
    client.y >= box.y &&
    client.y <= box.y + box.h;
  return inside ? 'move' : null;
}

/** The live matrix (page pt) for dragging `handle` from `start` to `at` around `bounds` (page pt). */
export function dragMatrix(
  handle: HandleId,
  bounds: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  start: Pt,
  at: Pt,
): { matrix: Matrix; angleDeg: number | null } {
  if (handle === 'move') {
    return { matrix: translateMatrix(at.x - start.x, at.y - start.y), angleDeg: null };
  }
  const centre = { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
  if (handle === 'rotate') {
    const raw =
      ((Math.atan2(at.y - centre.y, at.x - centre.x) -
        Math.atan2(start.y - centre.y, start.x - centre.x)) *
        180) /
      Math.PI;
    const deg = snapRotationDeg((((raw % 360) + 540) % 360) - 180);
    return { matrix: rotateAbout((deg * Math.PI) / 180, centre), angleDeg: deg };
  }
  const [ox, oy] = OPPOSITE[handle];
  const anchor = { x: bounds.x + ox * bounds.w, y: bounds.y + oy * bounds.h };
  const MIN = 0.05;
  if (handle === 'e' || handle === 'w') {
    const k = (at.x - anchor.x) / (start.x - anchor.x || 1);
    return { matrix: scaleAbout(Math.max(MIN, k), 1, anchor), angleDeg: null };
  }
  if (handle === 'n' || handle === 's') {
    const k = (at.y - anchor.y) / (start.y - anchor.y || 1);
    return { matrix: scaleAbout(1, Math.max(MIN, k), anchor), angleDeg: null };
  }
  const k =
    Math.hypot(at.x - anchor.x, at.y - anchor.y) /
    (Math.hypot(start.x - anchor.x, start.y - anchor.y) || 1);
  return { matrix: scaleAbout(Math.max(MIN, k), Math.max(MIN, k), anchor), angleDeg: null };
}

/** The selection's box in client px, or `null` when there is no selection or the page is not laid out. */
export function clientBox(
  env: SelectionEnv,
  ctrl: SelectionController,
): { x: number; y: number; w: number; h: number } | null {
  const sel = ctrl.api.get();
  if (sel.empty || sel.bounds === null || sel.pageId === null) return null;
  const a = env.camera.toClient(sel.pageId, { x: sel.bounds.x, y: sel.bounds.y });
  const z = env.camera.toClient(sel.pageId, {
    x: sel.bounds.x + sel.bounds.w,
    y: sel.bounds.y + sel.bounds.h,
  });
  if (a === null || z === null) return null;
  return {
    x: Math.min(a.x, z.x),
    y: Math.min(a.y, z.y),
    w: Math.abs(z.x - a.x),
    h: Math.abs(z.y - a.y),
  };
}

/**
 * A claim for a down on the box or a handle. The matrix is tracked from the first move; the preview image is lifted
 * asynchronously and never blocks tracking. Release bakes once; any cancel reverts with no history.
 */
export function startTransformClaim(
  env: SelectionEnv,
  ctrl: SelectionController,
  handle: HandleId,
  p: ToolPointer,
  label: string,
): PointerClaim {
  const sel = ctrl.api.get();
  const { pageId, bounds } = sel;
  if (pageId === null || bounds === null) {
    return {
      onPointerMove: () => undefined,
      onPointerUp: () => undefined,
      onPointerCancel: () => undefined,
    };
  }
  const start = { x: p.at.x, y: p.at.y };
  const startClient = { x: p.client.x, y: p.client.y };
  const duplicating = handle === 'move' && p.altKey && !env.status.readOnly();
  const size = env.pages.record(pageId)?.size ?? { w: 1, h: 1 };
  let candidates: SnapCandidates | null | undefined;
  let matrix: Matrix = IDENTITY;
  let angleDeg: number | null = null;
  let image: string | null = null;
  let unexclude: (() => void) | null = null;
  let moved = false;
  let done = false;
  ctrl.setPhase('transform');
  const publish = (guidesUpdate?: GuidesUpdate): void => {
    ctrl.setPreview({ matrix, angleDeg, image, pageSize: size }, guidesUpdate);
  };
  const ids = [...sel.strokeIds, ...sel.itemIds];
  const scale = Math.min(
    2,
    Math.max(0.5, (env.camera.zoom() || 1) * (globalThis.devicePixelRatio || 1)),
  );
  env.renderSelection(ids, scale).then(
    (blob) => {
      if (done) return;
      image = URL.createObjectURL(blob);
      if (!duplicating) {
        unexclude = env.excludeFromTiles(pageId, ids);
      }
      publish();
    },
    () => {
      // The preview is cosmetic: tracking and the bake continue without it.
    },
  );
  const cleanup = (): void => {
    done = true;
    ctrl.setActiveCancel(null);
    unexclude?.();
    unexclude = null;
    if (image !== null) URL.revokeObjectURL(image);
    image = null;
    ctrl.setPreview(null, { pageId: null, guides: [] });
    ctrl.setPhase('idle');
  };
  ctrl.setActiveCancel(() => {
    if (!done) cleanup();
  });
  const checkMoved = (q: ToolPointer): void => {
    if (
      !moved &&
      (Math.hypot(q.client.x - startClient.x, q.client.y - startClient.y) >= PAN_SLOP_PT ||
        Math.hypot(q.at.x - start.x, q.at.y - start.y) >= PAN_SLOP_PT)
    ) {
      moved = true;
    }
  };
  const getCandidates = (): SnapCandidates | null => {
    if (candidates !== undefined) return candidates;
    candidates =
      handle !== 'rotate' && env.device?.smartGuides !== false
        ? collectSnapCandidates({
            pageId,
            startBox: bounds,
            pages: env.pages,
            hit: env.hit,
            items: env.items,
            excludeStrokeIds: sel.strokeIds,
            excludeItemIds: sel.itemIds,
            includeStartBox: duplicating,
          })
        : null;
    return candidates;
  };
  const computeStep = (
    q: ToolPointer,
  ): {
    readonly matrix: Matrix;
    readonly angleDeg: number | null;
    readonly dx: number;
    readonly dy: number;
    readonly guides: readonly SelectionGuide[];
    readonly point: Pt;
  } => {
    const raw = dragMatrix(handle, bounds, start, q.at);
    const rawDx = q.at.x - start.x;
    const rawDy = q.at.y - start.y;
    if (!moved || handle === 'rotate' || env.device?.smartGuides === false) {
      return {
        matrix: raw.matrix,
        angleDeg: raw.angleDeg,
        dx: rawDx,
        dy: rawDy,
        guides: [],
        point: q.at,
      };
    }
    const cands = getCandidates();
    const suspended = handle === 'move' ? q.shiftKey : q.altKey;
    if (cands === null || suspended) {
      return {
        matrix: raw.matrix,
        angleDeg: raw.angleDeg,
        dx: rawDx,
        dy: rawDy,
        guides: [],
        point: q.at,
      };
    }
    const thresholdPt = snapThresholdPt(env.camera.zoom());
    if (handle === 'move') {
      const rawBox = { x: bounds.x + rawDx, y: bounds.y + rawDy, w: bounds.w, h: bounds.h };
      const snapped = snapBoxMove(rawBox, cands, thresholdPt);
      const dx = rawDx + snapped.dx;
      const dy = rawDy + snapped.dy;
      return {
        matrix: translateMatrix(dx, dy),
        angleDeg: null,
        dx,
        dy,
        guides: snapped.guides,
        point: { x: start.x + dx, y: start.y + dy },
      };
    }
    const [ox, oy] = OPPOSITE[handle];
    const anchor = { x: bounds.x + ox * bounds.w, y: bounds.y + oy * bounds.h };
    if (handle === 'e' || handle === 'w' || handle === 'n' || handle === 's') {
      const rawW = raw.matrix[0] * bounds.w;
      const rawH = raw.matrix[3] * bounds.h;
      const rawBox = {
        x: ox === 0 ? anchor.x : anchor.x - rawW,
        y: oy === 0 ? anchor.y : anchor.y - rawH,
        w: rawW,
        h: rawH,
      };
      const minSizePt =
        handle === 'e' || handle === 'w'
          ? MIN_RESIZE_SCALE * bounds.w
          : MIN_RESIZE_SCALE * bounds.h;
      const snapped = snapBoxEdgeResize(rawBox, handle, cands, thresholdPt, minSizePt);
      if (snapped.guides.length === 0) {
        return {
          matrix: raw.matrix,
          angleDeg: null,
          dx: rawDx,
          dy: rawDy,
          guides: [],
          point: q.at,
        };
      }
      const nextKx = handle === 'e' || handle === 'w' ? snapped.box.w / (bounds.w || 1) : 1;
      const nextKy = handle === 'n' || handle === 's' ? snapped.box.h / (bounds.h || 1) : 1;
      const pt: Pt = {
        x: handle === 'e' ? snapped.box.x + snapped.box.w : handle === 'w' ? snapped.box.x : q.at.x,
        y: handle === 's' ? snapped.box.y + snapped.box.h : handle === 'n' ? snapped.box.y : q.at.y,
      };
      return {
        matrix: scaleAbout(
          Math.max(MIN_RESIZE_SCALE, nextKx),
          Math.max(MIN_RESIZE_SCALE, nextKy),
          anchor,
        ),
        angleDeg: null,
        dx: rawDx,
        dy: rawDy,
        guides: snapped.guides,
        point: pt,
      };
    }
    const snapped = snapBoxCornerResize(bounds, handle, raw.matrix[0], cands, thresholdPt);
    if (snapped.guides.length === 0) {
      return {
        matrix: raw.matrix,
        angleDeg: null,
        dx: rawDx,
        dy: rawDy,
        guides: [],
        point: q.at,
      };
    }
    return {
      matrix: scaleAbout(snapped.scale, snapped.scale, anchor),
      angleDeg: null,
      dx: rawDx,
      dy: rawDy,
      guides: snapped.guides,
      point: {
        x: ox === 0 ? snapped.box.x + snapped.box.w : snapped.box.x,
        y: oy === 0 ? snapped.box.y + snapped.box.h : snapped.box.y,
      },
    };
  };
  return {
    onPointerMove(q) {
      if (done) return;
      checkMoved(q);
      const step = computeStep(q);
      matrix = step.matrix;
      angleDeg = step.angleDeg;
      publish({ pageId, guides: step.guides, point: step.point });
    },
    onPointerUp(q) {
      if (done) return;
      checkMoved(q);
      const step = computeStep(q);
      const final = step.matrix;
      cleanup();
      if (duplicating) {
        if (!moved) return;
        if (Math.hypot(step.dx, step.dy) < 1e-6) return;
        void commitDuplicateAtDelta(
          env,
          ctrl,
          step.dx,
          step.dy,
          selectionStrings(env.strings).duplicateLabel,
        );
        return;
      }
      const identity = final.every((v, i) => Math.abs(v - (IDENTITY[i] ?? 0)) < 1e-9);
      if (!identity) {
        applyMatrixToSelection(env, ctrl, multiplyMatrix(IDENTITY, final), label);
      }
    },
    onPointerCancel() {
      if (!done) cleanup();
    },
  };
}
