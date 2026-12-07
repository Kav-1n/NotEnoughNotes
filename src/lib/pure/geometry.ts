/**
 * Shared plain geometry types and helpers for `ink`, `model` and `engine` (A4 wave-1 table).
 * Pure ES2023: no DOM, no Node, no module-level mutable state. Coordinates are page points
 * (pt), y pointing down.
 */

/** A point in page space. */
export interface Point {
  x: number;
  y: number;
}

/** An axis-aligned rectangle: top-left corner `x`, `y` and a non-negative size `w`, `h`. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A 2D affine matrix `[a, b, c, d, e, f]` mapping x' = a·x + c·y + e, y' = b·x + d·y + f (the
 * `DOMMatrix` / canvas `setTransform` order).
 */
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

/** Removes a listener or subscription. */
export type Unsubscribe = () => void;

/** The identity matrix. */
export const IDENTITY: Matrix = Object.freeze([1, 0, 0, 1, 0, 0] as const);

/** Applies `m` to `p`. */
export function applyMatrix(m: Matrix, p: Point): Point {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

/** Returns `a × b`: the matrix that applies `b` first, then `a` (like `DOMMatrix.multiply`). */
export function multiplyMatrix(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

/** The determinant of the linear part (`a·d − b·c`); negative for reflections. */
export function determinant(m: Matrix): number {
  return m[0] * m[3] - m[1] * m[2];
}

/** The inverse of `m`, or `null` when `m` is singular or not finite. */
export function invertMatrix(m: Matrix): Matrix | null {
  const det = determinant(m);
  if (det === 0 || !Number.isFinite(det)) {
    return null;
  }
  const [a, b, c, d, e, f] = m;
  const inv: Matrix = [
    d / det,
    -b / det,
    -c / det,
    a / det,
    (c * f - d * e) / det,
    (b * e - a * f) / det,
  ];
  return inv.every(Number.isFinite) ? inv : null;
}

/**
 * The size from `lo` to `hi`, rounded up so that `lo + span(lo, hi) >= hi` holds in floating
 * point. Plain `hi - lo` can round down by one ulp, which would leave `hi` just outside a rect
 * built as `{ x: lo, w: hi - lo }`. Non-finite inputs return `hi - lo` unchanged.
 */
export function span(lo: number, hi: number): number {
  let w = hi - lo;
  if (!Number.isFinite(w)) {
    return w;
  }
  let step = Math.max(Number.MIN_VALUE, Math.max(Math.abs(hi), Math.abs(w)) * Number.EPSILON);
  while (lo + w < hi) {
    w += step;
    step *= 2;
  }
  return w;
}

/** The smallest rectangle containing both `a` and `b`. */
export function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: span(x, Math.max(a.x + a.w, b.x + b.w)),
    h: span(y, Math.max(a.y + a.h, b.y + b.h)),
  };
}

/** `r` grown by `by` on every side (a negative `by` shrinks it, never below zero size). */
export function inflate(r: Rect, by: number): Rect {
  const w = Math.max(0, r.w + 2 * by);
  const h = Math.max(0, r.h + 2 * by);
  return { x: r.x + r.w / 2 - w / 2, y: r.y + r.h / 2 - h / 2, w, h };
}

/** True when the closed rectangles `a` and `b` share at least one point. */
export function intersects(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

/** True when `p` lies inside or on the edge of `r`. */
export function containsPoint(r: Rect, p: Point): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/** The bounding box of `points`, or `null` when there are none. */
export function fromPoints(points: readonly Point[]): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  if (minX > maxX) {
    return null;
  }
  return { x: minX, y: minY, w: span(minX, maxX), h: span(minY, maxY) };
}
