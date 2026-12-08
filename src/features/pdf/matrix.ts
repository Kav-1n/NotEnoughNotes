/** 2D affine matrices as pdf.js stores them: `[a, b, c, d, e, f]` maps `(x, y)` to `(ax + cy + e, bx + dy + f)`. */
export type Matrix = readonly [number, number, number, number, number, number];

/** `m1 × m2` (pdf.js `Util.transform`): applies `m2` first, then `m1`. */
export function multiply(m1: readonly number[], m2: readonly number[]): Matrix {
  const [a1 = 1, b1 = 0, c1 = 0, d1 = 1, e1 = 0, f1 = 0] = m1;
  const [a2 = 1, b2 = 0, c2 = 0, d2 = 1, e2 = 0, f2 = 0] = m2;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

export function applyMatrix(m: readonly number[], x: number, y: number): [number, number] {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = m;
  return [a * x + c * y + e, b * x + d * y + f];
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The axis-aligned box around `points`, clamped to `[0, w] × [0, h]`; `null` when nothing is finite. */
export function boundsOf(
  points: readonly (readonly [number, number])[],
  clamp?: { readonly w: number; readonly h: number },
): Box | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  if (!(x1 >= x0 && y1 >= y0)) return null;
  if (clamp !== undefined) {
    const w = Math.max(0, clamp.w);
    const h = Math.max(0, clamp.h);
    x0 = Math.min(Math.max(x0, 0), w);
    x1 = Math.min(Math.max(x1, 0), w);
    y0 = Math.min(Math.max(y0, 0), h);
    y1 = Math.min(Math.max(y1, 0), h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
