/**
 * Pure draw-and-hold shape snap state machine (SHP-1, ADR-0006 §4, ADR-0002 §7;
 * B3 items 3 & 4; B3-fix rulings 1, 7, 16).
 *
 * - Reads drift (`snapDriftPt`), morph (`snapMorphMs`) and angle tolerance (`angleLockToleranceDeg`)
 *   from `INPUT_CONFIG`; delay and enabled switch come from synced prefs via the engine-private
 *   `gesturePrefs` channel.
 * - Relative adjust (ruling 1): records the pointer and fit at snap; moves within `snapDriftPt`
 *   (including pressure/tilt-only moves) leave the fit unchanged. Beyond `snapDriftPt`, applies the
 *   delta since snap in the shape's local rotated frame (anchoring the opposite side for rectangle
 *   and ellipse, scaling about the centroid for triangle/polygon, end-point rule for line/polyline).
 * - Visible morph (ruling 7): resamples raw and fitted shape to the same count by arc length,
 *   aligns start and direction, and interpolates by `progress` over `snapMorphMs`. Under reduced
 *   motion, draws the final shape once with no ticks.
 * - Size gate (HF3): a recognised fit replaces the stroke only when `holdSnapAllowed` passes, so
 *   letters and words never snap; sizes are measured on screen through `screenScale` (camera zoom).
 */
import {
  SHAPE_KIND,
  isValidShape,
  recognizeShape,
  shapeSamples,
  snapAngle,
  straightLine,
  type Point,
  type PointColumns,
  type ShapeFit,
  type StrokeData,
} from '@/ink';
import { scheduleClockTimer, type Clock, type TimerCancel } from '@/lib/clock';
import { INPUT_CONFIG } from '../input/config';
import { holdSnapAllowed } from './holdGate';
// region C3
// The arrow kit is a lazy chunk (ruling 3): while `arrowKit()` is null every C3 path below is off
// and the hold behaves exactly as before C3.
import { arrowKit, type ArrowKit, type ArrowParts } from '@/ink';

/**
 * C3: the stroke width each hold-detected arrow was sized for, so `adjustFit` rebuilds its heads at
 * the same size (an arrow fit from anywhere else keeps its barbs through `moveArrowVertex`). Its
 * presence also marks the fit as an arrow for the HF3 gate.
 */
const arrowWidths = new WeakMap<ShapeFit, number>();

/**
 * C3 item 4: the hold adjust of an arrow. The shaft's last vertex (with every tip copy) follows
 * `pointer − snapPoint`; a one-segment shaft locks to `targets` under the angle lock; the heads are
 * rebuilt at the snap's stroke width.
 */
function adjustArrow(
  kit: ArrowKit,
  base: ShapeFit,
  parts: ArrowParts,
  snapPoint: Point,
  pointer: Point,
  targets: readonly number[] | null,
  tolRad: number,
): ShapeFit {
  const shaft = parts.shaft.params;
  const last = shaft.length / 2 - 1;
  const x0 = shaft[0] ?? 0;
  const y0 = shaft[1] ?? 0;
  let x = (shaft[2 * last] ?? 0) + pointer.x - snapPoint.x;
  let y = (shaft[2 * last + 1] ?? 0) + pointer.y - snapPoint.y;
  const len = Math.hypot(x - x0, y - y0);
  if (last === 1 && targets !== null && len > 0) {
    const angle = snapAngle(Math.atan2(y - y0, x - x0), targets, tolRad);
    x = x0 + Math.cos(angle) * len;
    y = y0 + Math.sin(angle) * len;
  }
  const width = arrowWidths.get(base);
  if (width === undefined) {
    return kit.moveArrowVertex(base, last, { x, y });
  }
  const moved = [...shaft];
  moved[2 * last] = Math.fround(x);
  moved[2 * last + 1] = Math.fround(y);
  const next = kit.withArrowheads(
    { kind: last === 1 ? SHAPE_KIND.line : SHAPE_KIND.polyline, params: Object.freeze(moved) },
    parts.heads,
    width,
  );
  arrowWidths.set(next, width);
  return next;
}
// endregion C3

const DEG_TO_RAD = Math.PI / 180;
const PEN_LOCK_ANGLES = Object.freeze([
  0,
  Math.PI / 4,
  Math.PI / 2,
  (3 * Math.PI) / 4,
  Math.PI,
  -Math.PI / 4,
  -Math.PI / 2,
  (-3 * Math.PI) / 4,
]);
const HIGHLIGHTER_LOCK_ANGLES = Object.freeze([0, Math.PI / 2]);

export type DrawHoldMode = 'shape' | 'straight';

export interface DrawHoldOptions {
  readonly mode: DrawHoldMode;
  readonly clock: Clock;
  readonly enabled: boolean;
  readonly delayMs: number;
  readonly angleLock: boolean;
  readonly reducedMotion: boolean;
  readonly canSnap?: () => boolean;
  /** CSS px per page pt (the camera zoom) for the HF3 size gate, read when the hold fires; default 1. */
  readonly screenScale?: () => number;
  readonly getPoints: () => PointColumns;
  readonly getRawStroke: () => StrokeData;
  // region C3
  /**
   * C3: the stroke's width (pt). When set, a held pen stroke drawn as an arrow snaps to one, heads
   * sized from this width; when absent, no arrow is detected.
   */
  readonly strokeWidth?: number;
  // endregion C3
  readonly onSnap: (fit: ShapeFit, wetStroke: StrokeData, at: number) => void;
  readonly onAdjust: (fit: ShapeFit, wetStroke: StrokeData, morphProgress: number) => void;
}

export interface DrawHoldController {
  readonly snapped: boolean;
  readonly fit: ShapeFit | null;
  readonly snappedStroke: StrokeData | null;
  readonly morphProgress: number;
  onPoint(at: Point, t: number): void;
  cancel(): void;
}

/** Resamples a 2D polyline to `count` evenly spaced points by arc length. */
function resampleByArcLength(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  count: number,
): { readonly x: Float64Array; readonly y: Float64Array } {
  const n = Math.min(xs.length, ys.length);
  const outX = new Float64Array(count);
  const outY = new Float64Array(count);
  if (n === 0 || count === 0) return { x: outX, y: outY };
  if (n === 1 || count === 1) {
    outX.fill(xs[0] ?? 0);
    outY.fill(ys[0] ?? 0);
    return { x: outX, y: outY };
  }
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    cum[i] =
      (cum[i - 1] ?? 0) +
      Math.hypot((xs[i] ?? 0) - (xs[i - 1] ?? 0), (ys[i] ?? 0) - (ys[i - 1] ?? 0));
  }
  const total = cum[n - 1] ?? 0;
  if (total <= 1e-9) {
    outX.fill(xs[0] ?? 0);
    outY.fill(ys[0] ?? 0);
    return { x: outX, y: outY };
  }
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const dist = (k / (count - 1)) * total;
    while (seg < n - 2 && (cum[seg + 1] ?? 0) < dist) {
      seg += 1;
    }
    const d0 = cum[seg] ?? 0;
    const d1 = cum[seg + 1] ?? d0;
    const u = d1 > d0 ? (dist - d0) / (d1 - d0) : 0;
    const x0 = xs[seg] ?? 0;
    const y0 = ys[seg] ?? 0;
    const x1 = xs[seg + 1] ?? x0;
    const y1 = ys[seg + 1] ?? y0;
    outX[k] = x0 + (x1 - x0) * u;
    outY[k] = y0 + (y1 - y0) * u;
  }
  return { x: outX, y: outY };
}

/**
 * Interpolates a wet stroke from `raw` to `target` at `progress` ∈ [0, 1] (B3-fix ruling 7).
 * Resamples both strokes to the same count by arc length, aligns start and direction so closed
 * or open strokes morph smoothly without twisting, and blends coordinates linearly.
 */
export function morphStroke(raw: StrokeData, target: StrokeData, progress: number): StrokeData {
  const p = Math.min(1, Math.max(0, progress));
  if (p >= 1) return target;
  if (p <= 0) return raw;

  const count = Math.max(2, Math.min(256, Math.max(raw.samples.x.length, target.samples.x.length)));
  const a = resampleByArcLength(raw.samples.x, raw.samples.y, count);
  const b = resampleByArcLength(target.samples.x, target.samples.y, count);

  const isClosed =
    target.shape !== undefined &&
    target.shape.kind !== SHAPE_KIND.line &&
    target.shape.kind !== SHAPE_KIND.polyline;

  // Align start index (for closed shapes) and direction (forward vs reversed) by min squared error.
  let bestShift = 0;
  let bestReverse = false;
  let bestCost = Number.POSITIVE_INFINITY;
  const maxShift = isClosed ? count - 1 : 1;
  const step = isClosed ? Math.max(1, Math.floor((count - 1) / 32)) : 1;

  for (const rev of [false, true]) {
    for (let shift = 0; shift < maxShift; shift += step) {
      let cost = 0;
      const sampleStride = Math.max(1, Math.floor(count / 24));
      for (let i = 0; i < count; i += sampleStride) {
        const bi = isClosed
          ? rev
            ? (((count - 1 - i + shift) % (count - 1)) + (count - 1)) % (count - 1)
            : (i + shift) % (count - 1)
          : rev
            ? count - 1 - i
            : i;
        const dx = (a.x[i] ?? 0) - (b.x[bi] ?? 0);
        const dy = (a.y[i] ?? 0) - (b.y[bi] ?? 0);
        cost += dx * dx + dy * dy;
      }
      if (cost < bestCost) {
        bestCost = cost;
        bestShift = shift;
        bestReverse = rev;
      }
    }
  }

  const outX = new Float64Array(count);
  const outY = new Float64Array(count);
  const outT = new Float64Array(count);
  const outP = new Float64Array(count);
  const targetP = target.samples.pressure?.[0] ?? 0.5;
  const duration = target.samples.t[target.samples.t.length - 1] ?? 100;

  for (let i = 0; i < count; i++) {
    const bi = isClosed
      ? i === count - 1
        ? bestReverse
          ? (((count - 1 + bestShift) % (count - 1)) + (count - 1)) % (count - 1)
          : bestShift % (count - 1)
        : bestReverse
          ? (((count - 1 - i + bestShift) % (count - 1)) + (count - 1)) % (count - 1)
          : (i + bestShift) % (count - 1)
      : bestReverse
        ? count - 1 - i
        : i;
    const ax = a.x[i] ?? 0;
    const ay = a.y[i] ?? 0;
    const bx = b.x[bi] ?? ax;
    const by = b.y[bi] ?? ay;
    outX[i] = ax + (bx - ax) * p;
    outY[i] = ay + (by - ay) * p;
    outT[i] = (i / (count - 1)) * duration;
    outP[i] = targetP;
  }

  return {
    tool: target.tool,
    style: { ...target.style, stabiliser: 0 },
    algorithmVersion: target.algorithmVersion,
    createdAt: target.createdAt,
    ...(target.audio === undefined ? {} : { audio: target.audio }),
    pressureMode: 'measured',
    samples: {
      x: outX,
      y: outY,
      t: outT,
      pressure: outP,
    },
  };
}

/**
 * Adjusts a box (`rectangle` or `ellipse`) in its local rotated frame by moving the bounding-box
 * corner or edge nearest `snapPoint` by the delta `pointer - snapPoint`, anchoring the opposite side.
 */
function adjustBoxInLocalFrame(
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  theta: number,
  snapPoint: Point,
  pointer: Point,
  minHalf: number,
): { readonly cx: number; readonly cy: number; readonly hw: number; readonly hh: number } {
  const cos = Math.cos(-theta);
  const sin = Math.sin(-theta);
  const sx = (snapPoint.x - cx) * cos - (snapPoint.y - cy) * sin;
  const sy = (snapPoint.x - cx) * sin + (snapPoint.y - cy) * cos;
  const px = (pointer.x - cx) * cos - (pointer.y - cy) * sin;
  const py = (pointer.x - cx) * sin + (pointer.y - cy) * cos;
  const dx = px - sx;
  const dy = py - sy;

  const dLeft = Math.abs(sx - -hw);
  const dRight = Math.abs(sx - hw);
  const dTop = Math.abs(sy - -hh);
  const dBottom = Math.abs(sy - hh);

  const minXDist = Math.min(dLeft, dRight);
  const minYDist = Math.min(dTop, dBottom);
  const nearX = minXDist <= 0.35 * hw;
  const nearY = minYDist <= 0.35 * hh;

  let left = -hw;
  let right = hw;
  let top = -hh;
  let bottom = hh;

  if (nearX && nearY) {
    // Corner drag: move both nearest edges, anchor opposite corner.
    if (dLeft <= dRight) {
      left = Math.min(right - 2 * minHalf, left + dx);
    } else {
      right = Math.max(left + 2 * minHalf, right + dx);
    }
    if (dTop <= dBottom) {
      top = Math.min(bottom - 2 * minHalf, top + dy);
    } else {
      bottom = Math.max(top + 2 * minHalf, bottom + dy);
    }
  } else if (minXDist <= minYDist) {
    // Vertical edge drag: only delta along its normal (x) applies.
    if (dLeft <= dRight) {
      left = Math.min(right - 2 * minHalf, left + dx);
    } else {
      right = Math.max(left + 2 * minHalf, right + dx);
    }
  } else {
    // Horizontal edge drag: only delta along its normal (y) applies.
    if (dTop <= dBottom) {
      top = Math.min(bottom - 2 * minHalf, top + dy);
    } else {
      bottom = Math.max(top + 2 * minHalf, bottom + dy);
    }
  }

  const newHw = Math.max(minHalf, (right - left) / 2);
  const newHh = Math.max(minHalf, (bottom - top) / 2);
  const lcx = (left + right) / 2;
  const lcy = (top + bottom) / 2;
  const cosF = Math.cos(theta);
  const sinF = Math.sin(theta);

  return {
    cx: cx + lcx * cosF - lcy * sinF,
    cy: cy + lcx * sinF + lcy * cosF,
    hw: newHw,
    hh: newHh,
  };
}

/**
 * Relative adjust of a recognised `ShapeFit` from `(base, snapPoint)` to `pointer` (B3-fix ruling 1).
 * A zero delta (or within `snapDriftPt` when called by `createDrawHold`) returns `base` unchanged.
 */
export function adjustFit(
  base: ShapeFit,
  snapPoint: Point,
  pointer: Point,
  options: { readonly mode: DrawHoldMode; readonly angleLock: boolean },
): ShapeFit {
  const angleTolRad = INPUT_CONFIG.angleLockToleranceDeg.value * DEG_TO_RAD;
  const p = base.params;
  switch (base.kind) {
    case SHAPE_KIND.line: {
      const x0 = p[0] ?? 0;
      const y0 = p[1] ?? 0;
      const dx = pointer.x - x0;
      const dy = pointer.y - y0;
      const len = Math.hypot(dx, dy);
      if (len < 1e-3) return base;
      let angle = Math.atan2(dy, dx);
      if (options.angleLock) {
        const targets =
          options.mode === 'straight' ? [0, Math.PI / 2, Math.PI, -Math.PI / 2] : PEN_LOCK_ANGLES;
        angle = snapAngle(angle, targets, angleTolRad);
      }
      const x1 = x0 + Math.cos(angle) * len;
      const y1 = y0 + Math.sin(angle) * len;
      return {
        kind: SHAPE_KIND.line,
        params: Object.freeze([x0, y0, x1, y1].map(Math.fround)),
      };
    }
    case SHAPE_KIND.rectangle: {
      const cx = p[0] ?? 0;
      const cy = p[1] ?? 0;
      const w = p[2] ?? 0;
      const h = p[3] ?? 0;
      const theta = p[4] ?? 0;
      const next = adjustBoxInLocalFrame(cx, cy, w / 2, h / 2, theta, snapPoint, pointer, 2);
      return {
        kind: SHAPE_KIND.rectangle,
        params: Object.freeze([next.cx, next.cy, next.hw * 2, next.hh * 2, theta].map(Math.fround)),
      };
    }
    case SHAPE_KIND.ellipse: {
      const cx = p[0] ?? 0;
      const cy = p[1] ?? 0;
      const rx = p[2] ?? 0;
      const ry = p[3] ?? 0;
      const theta = p[4] ?? 0;
      const next = adjustBoxInLocalFrame(cx, cy, rx, ry, theta, snapPoint, pointer, 2);
      return {
        kind: SHAPE_KIND.ellipse,
        params: Object.freeze([next.cx, next.cy, next.hw, next.hh, theta].map(Math.fround)),
      };
    }
    case SHAPE_KIND.polyline: {
      // region C3
      const kit = arrowKit();
      const arrow = kit === null ? null : kit.parseArrow(base);
      if (kit !== null && arrow !== null && (arrow.heads.start || arrow.heads.end)) {
        const targets = options.angleLock ? PEN_LOCK_ANGLES : null;
        return adjustArrow(kit, base, arrow, snapPoint, pointer, targets, angleTolRad);
      }
      // endregion C3
      if (p.length < 4) return base;
      const next = [...p];
      next[next.length - 2] = Math.fround(pointer.x);
      next[next.length - 1] = Math.fround(pointer.y);
      return { kind: SHAPE_KIND.polyline, params: Object.freeze(next) };
    }
    case SHAPE_KIND.triangle:
    case SHAPE_KIND.polygon: {
      if (p.length < 6) return base;
      let cx = 0;
      let cy = 0;
      const count = p.length / 2;
      for (let i = 0; i < p.length; i += 2) {
        cx += p[i] ?? 0;
        cy += p[i + 1] ?? 0;
      }
      cx /= count;
      cy /= count;
      const snapDist = Math.hypot(snapPoint.x - cx, snapPoint.y - cy);
      if (snapDist < 1) return base;
      const curDist = Math.hypot(pointer.x - cx, pointer.y - cy);
      if (curDist < 1) return base;
      const scale = curDist / snapDist;
      const next: number[] = [];
      for (let i = 0; i < p.length; i += 2) {
        next.push(
          Math.fround(cx + ((p[i] ?? 0) - cx) * scale),
          Math.fround(cy + ((p[i + 1] ?? 0) - cy) * scale),
        );
      }
      return { kind: base.kind, params: Object.freeze(next) };
    }
  }
}

export function createDrawHold(options: DrawHoldOptions): DrawHoldController {
  const driftPt = INPUT_CONFIG.snapDriftPt.value;
  const morphMs = options.reducedMotion ? 0 : INPUT_CONFIG.snapMorphMs.value;
  const angleTolRad = INPUT_CONFIG.angleLockToleranceDeg.value * DEG_TO_RAD;

  let anchor: Point | null = null;
  let lastPoint: Point | null = null;
  let snapPoint: Point | null = null;
  let snapFit: ShapeFit | null = null;
  let snapRaw: StrokeData | null = null;
  let timer: TimerCancel | null = null;
  let morphTimer: TimerCancel | null = null;
  let snapped = false;
  let currentFit: ShapeFit | null = null;
  let currentStroke: StrokeData | null = null;
  let morphProgress = 0;
  let snapStartT = 0;
  let deadZoneExited = false;
  let cancelled = false;

  function clearTimers(): void {
    timer?.();
    timer = null;
    morphTimer?.();
    morphTimer = null;
  }

  function recognize(pts: PointColumns): ShapeFit | null {
    if (options.mode === 'straight') {
      return straightLine(pts, HIGHLIGHTER_LOCK_ANGLES, angleTolRad);
    }
    // region C3
    const kit = arrowKit();
    if (options.strokeWidth !== undefined && kit !== null) {
      const width = options.strokeWidth;
      const arrow = kit.detectArrow(pts, width);
      if (arrow !== null) {
        const fit = options.angleLock
          ? kit.lockArrowShaft(arrow, PEN_LOCK_ANGLES, angleTolRad, width)
          : arrow;
        arrowWidths.set(fit, width);
        return fit;
      }
    }
    // endregion C3
    const fit = recognizeShape(pts);
    if (fit === null) return null;
    if (fit.kind === SHAPE_KIND.line && options.angleLock) {
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = fit.params;
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len > 0) {
        const snappedAngle = snapAngle(Math.atan2(y1 - y0, x1 - x0), PEN_LOCK_ANGLES, angleTolRad);
        return {
          kind: SHAPE_KIND.line,
          params: Object.freeze(
            [x0, y0, x0 + Math.cos(snappedAngle) * len, y0 + Math.sin(snappedAngle) * len].map(
              Math.fround,
            ),
          ),
        };
      }
    }
    return fit;
  }

  function armTimer(atTime: number): void {
    timer?.();
    timer = null;
    if (!options.enabled || snapped || cancelled) return;
    timer = scheduleClockTimer(options.clock, options.delayMs, () => {
      timer = null;
      if (cancelled || snapped || !options.enabled) return;
      if (options.canSnap && !options.canSnap()) return;
      const pts = options.getPoints();
      const fit = recognize(pts);
      // Nit 16: validate fit BEFORE finishing the builder so a null result never leaves a finished builder.
      if (fit === null || !isValidShape(fit)) return;
      // HF3: only clear shapes bigger than handwriting snap on hold; letters and words stay as written.
      // region C3
      // C3: an arrow passes exactly when its shaft would (heads never count); every other fit is
      // gated as before. The builder is finished only once the gate passes (Nit 16).
      const arrowParts = arrowWidths.has(fit) ? (arrowKit()?.parseArrow(fit) ?? null) : null;
      const gated = arrowParts === null ? fit : arrowParts.shaft;
      if (!holdSnapAllowed(gated, pts, options.screenScale?.() ?? 1, options.mode)) return;
      const raw = options.getRawStroke();
      const regenerated = shapeSamples(fit, raw);
      // endregion C3
      if (regenerated === null) return;
      snapped = true;
      deadZoneExited = false;
      snapFit = fit;
      snapPoint = lastPoint ?? anchor ?? { x: 0, y: 0 };
      snapRaw = raw;
      currentFit = fit;
      currentStroke = regenerated;
      snapStartT = options.clock.now();
      morphProgress = morphMs <= 0 ? 1 : 0;
      const initialWet = morphMs <= 0 ? regenerated : morphStroke(raw, regenerated, 0);
      options.onSnap(fit, initialWet, atTime + options.delayMs);
      if (morphMs > 0) {
        const tickMorph = (): void => {
          if (cancelled || currentFit === null || currentStroke === null || snapRaw === null) {
            return;
          }
          const elapsed = options.clock.now() - snapStartT;
          morphProgress = Math.min(1, elapsed / morphMs);
          const wet = morphStroke(snapRaw, currentStroke, morphProgress);
          options.onAdjust(currentFit, wet, morphProgress);
          if (morphProgress < 1) {
            morphTimer = scheduleClockTimer(options.clock, 16, tickMorph);
          } else {
            morphTimer = null;
          }
        };
        morphTimer = scheduleClockTimer(options.clock, 16, tickMorph);
      }
    });
  }

  return {
    get snapped() {
      return snapped;
    },
    get fit() {
      return currentFit;
    },
    get snappedStroke() {
      return currentStroke;
    },
    get morphProgress() {
      return morphProgress;
    },
    onPoint(at: Point, t: number): void {
      if (cancelled || !options.enabled) return;
      lastPoint = at;
      if (snapped && snapFit !== null && snapPoint !== null) {
        // B3-fix2 ruling 2: latch dead zone until pointer first leaves snapDriftPt.
        if (!deadZoneExited) {
          if (Math.hypot(at.x - snapPoint.x, at.y - snapPoint.y) <= driftPt) {
            return;
          }
          deadZoneExited = true;
        }
        const adjusted = adjustFit(snapFit, snapPoint, at, {
          mode: options.mode,
          angleLock: options.angleLock,
        });
        const raw = snapRaw ?? options.getRawStroke();
        const regenerated = shapeSamples(adjusted, raw);
        if (regenerated !== null) {
          currentFit = adjusted;
          currentStroke = regenerated;
          morphProgress = 1;
          morphTimer?.();
          morphTimer = null;
          options.onAdjust(adjusted, regenerated, 1);
        }
        return;
      }
      if (anchor === null) {
        anchor = at;
        armTimer(t);
        return;
      }
      const dist = Math.hypot(at.x - anchor.x, at.y - anchor.y);
      if (dist > driftPt) {
        anchor = at;
        armTimer(t);
      }
    },
    cancel(): void {
      cancelled = true;
      clearTimers();
    },
  };
}
