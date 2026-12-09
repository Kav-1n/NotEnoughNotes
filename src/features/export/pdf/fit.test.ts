/**
 * Smooth stroked centrelines (B7f, coordinator decision B): `fitCentreline` writes a spine as lines and cubic Béziers
 * within `eps` of it both ways, keeps a sharp corner sharp, joins its other segments along one tangent and gives the
 * same bytes for the same spine; `engineCentre` is the centre the engine draws through its kept points. The checks are
 * independent of the fitter: they parse the written path, flatten it finely and measure exact point-to-segment
 * distances on samples 0.01 pt apart.
 */
import { describe, expect, it } from 'vitest';
import {
  FIT_FLATNESS_PT,
  engineCentre,
  fitCentreline,
  type FitOptions,
  type FittedPath,
} from './fit';
import { OUTLINE_EPSILON_PT } from './paths';

type Point = readonly [number, number];
type Line = readonly [Point, Point];
type Cubic = readonly [Point, Point, Point, Point];
/** A written segment: a line [p0, p1] or a cubic [p0, c1, c2, p3]. */
type Seg = Line | Cubic;

const EPS = OUTLINE_EPSILON_PT;

/** The segments of a written path (`m`, then `l` and `c`). */
function parse(parts: readonly string[]): Seg[] {
  const segs: Seg[] = [];
  let at: Point | null = null;
  for (const part of parts) {
    const tokens = part.split(' ');
    const op = tokens.pop();
    const v = tokens.map(Number);
    expect(v.every(Number.isFinite)).toBe(true);
    const pt = (i: number): Point => [v[2 * i] ?? NaN, v[2 * i + 1] ?? NaN];
    if (op === 'm') {
      expect(at).toBeNull();
      expect(v).toHaveLength(2);
      at = pt(0);
      continue;
    }
    if (at === null) throw new Error('the path does not start with m');
    if (op === 'l') {
      expect(v).toHaveLength(2);
      segs.push([at, pt(0)]);
      at = pt(0);
    } else if (op === 'c') {
      expect(v).toHaveLength(6);
      segs.push([at, pt(0), pt(1), pt(2)]);
      at = pt(2);
    } else {
      throw new Error(`unexpected operator ${String(op)}`);
    }
  }
  return segs;
}

function bezier(c: Cubic, t: number): Point {
  const s = 1 - t;
  const b0 = s * s * s;
  const b1 = 3 * s * s * t;
  const b2 = 3 * s * t * t;
  const b3 = t * t * t;
  return [
    b0 * c[0][0] + b1 * c[1][0] + b2 * c[2][0] + b3 * c[3][0],
    b0 * c[0][1] + b1 * c[1][1] + b2 * c[2][1] + b3 * c[3][1],
  ];
}

/** The written path flattened finely (x, y pairs): 400 chords per cubic. */
function dense(segs: readonly Seg[]): number[] {
  const out: number[] = [];
  for (const seg of segs) {
    if (out.length === 0) out.push(seg[0][0], seg[0][1]);
    if (seg.length === 2) {
      out.push(seg[1][0], seg[1][1]);
      continue;
    }
    for (let k = 1; k <= 400; k++) out.push(...bezier(seg, k / 400));
  }
  return out;
}

function dist2ToSegment(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / len2)) : 0;
  const ex = x0 + t * dx - px;
  const ey = y0 + t * dy - py;
  return ex * ex + ey * ey;
}

/**
 * How far (pt) the polyline `a` strays from the polyline `b` (x, y pairs): the largest distance from a point of `a`,
 * sampled at most 0.01 pt apart, to the nearest point of `b`, exactly; Infinity when a sample has no point of `b`
 * within 1 pt. `b` is cut into pieces at most 0.5 pt long, filed in a grid of 1 pt cells, and each sample looks at the
 * 3 × 3 cells around it, which hold every piece that comes within 1 pt of it.
 */
function deviation(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const pieces: number[] = [];
  const cells = new Map<number, number[]>();
  const key = (cx: number, cy: number): number => (cx + 50_000) * 100_000 + (cy + 50_000);
  const file = (x0: number, y0: number, x1: number, y1: number): void => {
    const at = pieces.length;
    pieces.push(x0, y0, x1, y1);
    for (let cx = Math.floor(Math.min(x0, x1)); cx <= Math.floor(Math.max(x0, x1)); cx++) {
      for (let cy = Math.floor(Math.min(y0, y1)); cy <= Math.floor(Math.max(y0, y1)); cy++) {
        const list = cells.get(key(cx, cy));
        if (list === undefined) cells.set(key(cx, cy), [at]);
        else list.push(at);
      }
    }
  };
  if (b.length === 2) file(b[0] ?? 0, b[1] ?? 0, b[0] ?? 0, b[1] ?? 0);
  for (let i = 0; i + 3 < b.length; i += 2) {
    const x0 = b[i] ?? 0;
    const y0 = b[i + 1] ?? 0;
    const x1 = b[i + 2] ?? 0;
    const y1 = b[i + 3] ?? 0;
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.5));
    for (let k = 0; k < n; k++) {
      file(
        x0 + ((x1 - x0) * k) / n,
        y0 + ((y1 - y0) * k) / n,
        x0 + ((x1 - x0) * (k + 1)) / n,
        y0 + ((y1 - y0) * (k + 1)) / n,
      );
    }
  }
  const nearest = (x: number, y: number): number => {
    let best = Infinity;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (const p of cells.get(key(i, j)) ?? []) {
          best = Math.min(
            best,
            dist2ToSegment(
              x,
              y,
              pieces[p] ?? 0,
              pieces[p + 1] ?? 0,
              pieces[p + 2] ?? 0,
              pieces[p + 3] ?? 0,
            ),
          );
        }
      }
    }
    return best <= 1 ? Math.sqrt(best) : Infinity;
  };
  let worst = a.length >= 2 ? nearest(a[0] ?? 0, a[1] ?? 0) : 0;
  for (let i = 0; i + 3 < a.length; i += 2) {
    const x0 = a[i] ?? 0;
    const y0 = a[i + 1] ?? 0;
    const x1 = a[i + 2] ?? 0;
    const y1 = a[i + 3] ?? 0;
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.01));
    for (let k = 1; k <= n; k++) {
      worst = Math.max(worst, nearest(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n));
    }
  }
  return worst;
}

function direction(from: Point, to: Point): Point | null {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  return dx === 0 && dy === 0 ? null : [dx, dy];
}

/** The direction a segment leaves its first point along (its first control point that differs from it). */
function leaving(seg: Seg): Point {
  for (let i = 1; i < seg.length; i++) {
    const d = direction(seg[0], seg[i] ?? seg[0]);
    if (d !== null) return d;
  }
  throw new Error('a segment of zero length');
}

/** The direction a segment joins its last point along. */
function joining(seg: Seg): Point {
  const end = seg.length === 2 ? seg[1] : seg[3];
  for (let i = seg.length - 2; i >= 0; i--) {
    const d = direction(seg[i] ?? end, end);
    if (d !== null) return d;
  }
  throw new Error('a segment of zero length');
}

/** The angle (degrees) between two directions. */
function angle(u: Point, v: Point): number {
  return (
    (Math.atan2(Math.abs(u[0] * v[1] - u[1] * v[0]), u[0] * v[0] + u[1] * v[1]) * 180) / Math.PI
  );
}

/** How far (degrees) the path turns where each segment meets the next. */
function turns(segs: readonly Seg[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < segs.length; i++) {
    const before = segs[i - 1];
    const after = segs[i];
    if (before !== undefined && after !== undefined)
      out.push(angle(joining(before), leaving(after)));
  }
  return out;
}

/**
 * Fits `spine` and checks the result: the written path as flattened (what the PDF strokes and the parity check
 * measures) lies within eps of the spine and the spine within eps of it, and the true curve lies within the
 * flattening tolerance of that.
 */
function fitChecked(
  spine: ArrayLike<number>,
  flat = false,
): { readonly fitted: FittedPath; readonly segs: Seg[] } {
  const fitted = fitCentreline(Float64Array.from(spine), { eps: EPS, flat });
  if (fitted === null) throw new Error('expected a path');
  const segs = parse(fitted.parts);
  const curve = dense(segs);
  expect(deviation(fitted.points, spine)).toBeLessThanOrEqual(EPS + 1e-9);
  expect(deviation(spine, fitted.points)).toBeLessThanOrEqual(EPS + 1e-9);
  expect(deviation(fitted.points, curve)).toBeLessThanOrEqual(FIT_FLATNESS_PT + 1e-3);
  expect(deviation(curve, fitted.points)).toBeLessThanOrEqual(FIT_FLATNESS_PT + 1e-3);
  expect(deviation(curve, spine)).toBeLessThanOrEqual(EPS + FIT_FLATNESS_PT + 1e-3);
  expect(deviation(spine, curve)).toBeLessThanOrEqual(EPS + FIT_FLATNESS_PT + 1e-3);
  return { fitted, segs };
}

/** Samples along the polyline through `corners` (x, y pairs out), at most `step` pt apart, every corner kept. */
function sampled(corners: readonly Point[], step: number): number[] {
  const first = corners[0];
  const out: number[] = first === undefined ? [] : [first[0], first[1]];
  for (let i = 1; i < corners.length; i++) {
    const [ax, ay] = corners[i - 1] ?? [0, 0];
    const [bx, by] = corners[i] ?? [0, 0];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= n; k++) out.push(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
  }
  return out;
}

/** Samples of a curve (x, y pairs) at `count` + 1 parameters from 0 to 1. */
function curve(count: number, at: (t: number) => Point): number[] {
  const out: number[] = [];
  for (let k = 0; k <= count; k++) out.push(...at(k / count));
  return out;
}

/** An arc around (cx, cy) of radius r from angle a0 to a1 (radians), about `step` pt between samples. */
function arc(cx: number, cy: number, r: number, a0: number, a1: number, step = 0.5): number[] {
  const n = Math.max(1, Math.ceil((Math.abs(a1 - a0) * r) / step));
  return curve(n, (t) => {
    const a = a0 + (a1 - a0) * t;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
}

/** A prolate cycloid's `loops` loops (x = a·t − b·sin t, y = −b·cos t), samples at most 0.5 pt apart. */
function loops(a: number, b: number, count: number): number[] {
  const span = 2 * Math.PI * count;
  const n = Math.ceil(span / (0.5 / (a + b)));
  return curve(n, (s) => {
    const t = -Math.PI + span * s;
    return [100 + a * t - b * Math.sin(t), 100 - b * Math.cos(t)];
  });
}

/** The largest turn (degrees) where one segment meets the next, or 0 for a single segment. */
function sharpest(segs: readonly Seg[]): number {
  return Math.max(0, ...turns(segs));
}

/** Fits the closed contour `spine` (`closed`, with `options`), or null. */
function fitRing(spine: readonly number[], options: Partial<FitOptions> = {}): FittedPath | null {
  return fitCentreline(Float64Array.from(spine), { eps: EPS, closed: true, ...options });
}

/**
 * Fits the closed contour `spine` and checks the result as `fitChecked` does, against the contour closed (its first
 * point again at the end): the path returns to where it starts, and its flattened and true curves keep to the contour
 * both ways. `seam`: the turn (degrees) where the last segment meets the first.
 */
function ringChecked(
  spine: readonly number[],
  options: Partial<FitOptions> = {},
): { readonly fitted: FittedPath; readonly segs: Seg[]; readonly seam: number } {
  const fitted = fitRing(spine, options);
  if (fitted === null) throw new Error('expected a path');
  const segs = parse(fitted.parts);
  const first = segs[0];
  const last = segs.at(-1);
  if (first === undefined || last === undefined) throw new Error('no segments');
  expect(last.at(-1)).toEqual(first[0]);
  expect([...fitted.points.slice(-2)]).toEqual([...first[0]]);
  const closedSpine = [...spine, spine[0] ?? 0, spine[1] ?? 0];
  const curve = dense(segs);
  expect(deviation(fitted.points, closedSpine)).toBeLessThanOrEqual(EPS + 1e-9);
  expect(deviation(closedSpine, fitted.points)).toBeLessThanOrEqual(EPS + 1e-9);
  expect(deviation(fitted.points, curve)).toBeLessThanOrEqual(FIT_FLATNESS_PT + 1e-3);
  expect(deviation(curve, fitted.points)).toBeLessThanOrEqual(FIT_FLATNESS_PT + 1e-3);
  expect(deviation(curve, closedSpine)).toBeLessThanOrEqual(EPS + FIT_FLATNESS_PT + 1e-3);
  expect(deviation(closedSpine, curve)).toBeLessThanOrEqual(EPS + FIT_FLATNESS_PT + 1e-3);
  return { fitted, segs, seam: angle(joining(last), leaving(first)) };
}

/** A closed curve (x, y pairs, the first point not repeated) at `count` parameters from 0 to 1 (excluded). */
function ring(count: number, at: (t: number) => Point): number[] {
  return curve(count, at).slice(0, -2);
}

/** The regular `sides`-gon of radius `r` around (150, 150) from angle 0, sampled 0.5 pt apart, open at its start. */
function regular(sides: number, r: number): number[] {
  const corners: Point[] = [];
  for (let k = 0; k <= sides; k++) {
    const a = (2 * Math.PI * k) / sides;
    corners.push([150 + r * Math.cos(a), 150 + r * Math.sin(a)]);
  }
  return sampled(corners, 0.5).slice(0, -2);
}

/**
 * A thin stroke's outline: the stadium of half-width `r` around the line from (100, 100) to (100 + `len`, 100), its
 * sides sampled 2 pt apart and its round caps `step` pt apart, open at its start.
 */
function stadium(r: number, len: number, step = 0.05): number[] {
  return [
    ...sampled(
      [
        [100, 100 - r],
        [100 + len, 100 - r],
      ],
      2,
    ).slice(0, -2),
    ...arc(100 + len, 100, r, -Math.PI / 2, Math.PI / 2, step).slice(0, -2),
    ...sampled(
      [
        [100 + len, 100 + r],
        [100, 100 + r],
      ],
      2,
    ).slice(0, -2),
    ...arc(100, 100, r, Math.PI / 2, (3 * Math.PI) / 2, step).slice(0, -2),
  ];
}

/** A ring of radius 30 round (150, 150) with six loops on it, of radius 1.87 pt at their tips. */
function loopedRing(count: number): number[] {
  // z = 30·e^{ia} + 8·e^{7ia}: the curvature at the loops' tips is |30 − 8·49| / (8·7 − 30)² (1.87 pt radius).
  return ring(count, (t) => {
    const a = 2 * Math.PI * t;
    return [
      150 + 30 * Math.cos(a) + 8 * Math.cos(7 * a),
      150 + 30 * Math.sin(a) + 8 * Math.sin(7 * a),
    ];
  });
}

/** A wavy ring: radius 50 ± 3 pt round (150, 150), 24 waves, `count` samples. */
function wavyRing(count: number): number[] {
  return ring(count, (t) => {
    const a = 2 * Math.PI * t;
    const r = 50 + 3 * Math.sin(24 * a);
    return [150 + r * Math.cos(a), 150 + r * Math.sin(a)];
  });
}

/** The length of a segment's chord. */
function chordOf(seg: Seg): number {
  const end = seg.at(-1) ?? seg[0];
  return Math.hypot(end[0] - seg[0][0], end[1] - seg[0][1]);
}

/** The kink a smooth join may show: the 0.1 pt rounding of the control points tilts the shared tangent a little. */
const SMOOTH_DEG = 10;

describe('fitCentreline', () => {
  it('leaves a dot to its outline: no point, one point, repeats, or ends written at one coordinate', () => {
    for (const spine of [[], [10, 10], [10, 10, 10, 10, 10, 10], [10.01, 10, 10.02, 10]]) {
      expect(fitCentreline(Float64Array.from(spine), { eps: EPS })).toBeNull();
    }
    // Flat caps write their ends at 0.01 pt.
    for (const spine of [
      [10, 10, 10, 10],
      [10.001, 10, 10.004, 10],
    ]) {
      expect(fitCentreline(Float64Array.from(spine), { eps: EPS, flat: true })).toBeNull();
    }
    expect(fitChecked([10.01, 10, 10.02, 10], true).fitted.parts).toEqual([
      '10.01 10 m',
      '10.02 10 l',
    ]);
  });

  it('writes two points as one line', () => {
    expect(fitChecked([10, 10, 30, 20]).fitted.parts).toEqual(['10 10 m', '30 20 l']);
    expect(fitChecked([10, 10, 30, 20], true).fitted.parts).toEqual(['10 10 m', '30 20 l']);
  });

  it('writes a straight run as one line, through noise below the tolerance', () => {
    const noisy = sampled(
      [
        [100, 100],
        [300, 100],
      ],
      1,
    ).map((v, i, all) =>
      i % 2 === 1 && i > 1 && i < all.length - 1 ? v + (i % 4 === 1 ? 0.05 : -0.05) : v,
    );
    expect(fitChecked(noisy).fitted.parts).toEqual(['100 100 m', '300 100 l']);
  });

  it('copes with exact repeats and near-coincident points', () => {
    const base = arc(100, 100, 20, 0, Math.PI);
    const spine: number[] = [];
    for (let i = 0; i + 1 < base.length; i += 2) {
      const x = base[i] ?? 0;
      const y = base[i + 1] ?? 0;
      spine.push(x, y, x, y, x + 1e-4, y - 1e-4);
    }
    const { fitted, segs } = fitChecked(spine);
    expect(fitted.parts.join(' ')).not.toMatch(/NaN|Infinity/);
    expect(fitted.points.every(Number.isFinite)).toBe(true);
    expect(fitted.parts[0]).toBe('120 100 m');
    expect(fitted.parts.at(-1)).toMatch(/ 80 100 c$/);
    expect(segs.length).toBeLessThanOrEqual(6);
    expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
  });

  it('keeps a sharp V sharp: two lines meeting at its apex', () => {
    const { fitted, segs } = fitChecked(
      sampled(
        [
          [100, 100],
          [120, 140],
          [140, 100],
        ],
        0.5,
      ),
    );
    expect(fitted.parts).toEqual(['100 100 m', '120 140 l', '140 100 l']);
    // The legs turn by 126.87°.
    expect(turns(segs)).toHaveLength(1);
    expect(turns(segs)[0]).toBeGreaterThanOrEqual(120);
  });

  it('keeps a curved V sharp at its apex and smooth elsewhere', () => {
    // Two arcs of radius 200 meeting at (120, 100 + √7600), where their tangents turn by about 128.3°.
    const apexY = 100 + Math.sqrt(7600);
    const left = arc(300, 100, 200, Math.PI, Math.atan2(apexY - 100, -180));
    const right = arc(-60, 100, 200, Math.atan2(apexY - 100, 180), 0);
    left.splice(-2, 2, 120, apexY);
    right.splice(0, 2);
    const { fitted, segs } = fitChecked([...left, ...right]);
    expect(fitted.parts).toContainEqual(expect.stringMatching(/ 120 187\.2 c$/));
    const t = turns(segs);
    expect(t.filter((v) => v >= 120)).toHaveLength(1);
    expect(t.filter((v) => v < 120).every((v) => v < SMOOTH_DEG)).toBe(true);
  });

  it('keeps a cusp sharp where the stroke doubles back', () => {
    const { fitted, segs } = fitChecked(
      sampled(
        [
          [100, 100],
          [150, 100],
          [110, 103],
        ],
        0.5,
      ),
    );
    expect(fitted.parts).toEqual(['100 100 m', '150 100 l', '110 103 l']);
    // The stroke turns back by 175.71°.
    expect(turns(segs)).toHaveLength(1);
    expect(turns(segs)[0]).toBeGreaterThanOrEqual(170);
  });

  it.each([
    // Radii at the loops' tips: (b − a)² / b.
    [1.46, 5, 2.5],
    [0.5, 2.5, 1.6],
    [0.25, 1.25, 0.8],
  ])(
    'follows four small loops smoothly (a prolate cycloid, a %s, b %s: radius %s pt at the tips)',
    (a, b) => {
      const { segs } = fitChecked(loops(a, b, 4));
      expect(segs.every((seg) => seg.length === 4)).toBe(true);
      expect(segs.length).toBeLessThanOrEqual(16);
      expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
    },
  );

  it('closes a circle where it started, smoothly', () => {
    const circle = arc(100, 100, 10, 0, 2 * Math.PI);
    circle.splice(-2, 2, 110, 100);
    const { fitted, segs } = fitChecked(circle);
    expect(fitted.parts[0]).toBe('110 100 m');
    expect(fitted.parts.at(-1)).toMatch(/ 110 100 c$/);
    expect(segs.length).toBeLessThanOrEqual(6);
    expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
    const first = segs[0];
    const last = segs.at(-1);
    if (first === undefined || last === undefined) throw new Error('no segments');
    expect(angle(joining(last), leaving(first))).toBeLessThan(SMOOTH_DEG);
  });

  it('follows a long wavy line with about two smooth cubics per wave', () => {
    // 300 pt of a sine wave of amplitude 4 pt and wavelength 25 pt (12 waves), samples 0.5 pt apart.
    const wave = curve(600, (t) => [
      100 + 300 * t,
      100 + 4 * Math.sin((2 * Math.PI * 300 * t) / 25),
    ]);
    const { fitted, segs } = fitChecked(wave);
    expect(fitted.parts[0]).toBe('100 100 m');
    expect(fitted.parts.at(-1)).toMatch(/ 400 100 c$/);
    expect(segs.every((seg) => seg.length === 4)).toBe(true);
    expect(segs.length).toBeLessThanOrEqual(30);
    expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
  });

  it('keeps to the spine between its points, not only at them', () => {
    // Seven points 30° apart on a circle of radius 20 pt. The least squares measures only at the points, and a smooth
    // curve through them strays up to 0.68 pt from the chords between them, which are the spine: the check of each
    // written segment splits every such curve, down to the chords.
    const polygon = curve(6, (t) => [
      100 + 20 * Math.cos(Math.PI * t),
      100 + 20 * Math.sin(Math.PI * t),
    ]);
    const { fitted } = fitChecked(polygon);
    expect(fitted.parts).toHaveLength(7);
    expect(fitted.parts.slice(1).every((part) => part.endsWith(' l'))).toBe(true);
  });

  it('writes a quarter circle as one cubic, the same bytes every time', () => {
    const quarter = arc(100, 100, 30, 0, Math.PI / 2);
    const { fitted } = fitChecked(quarter);
    expect(fitted.parts).toEqual(['130 100 m', '130 116.3 116.3 130 100 130 c']);
    expect(fitCentreline(Float64Array.from(quarter), { eps: EPS })).toEqual(fitted);
  });

  describe('with flat caps', () => {
    it('writes the first and the last segment as lines at 0.01 pt, and a straight swipe as lines', () => {
      const swipe = sampled(
        [
          [100.004, 300.006],
          [200.003, 300.002],
        ],
        2,
      );
      expect(fitChecked(swipe, true).fitted.parts).toEqual([
        '100 300.01 m',
        '102 300.01 l',
        '198 300 l',
        '200 300 l',
      ]);
    });

    it('leaves the first segment and joins the last one along their directions', () => {
      const { fitted, segs } = fitChecked(arc(100, 300, 50, Math.PI, 2 * Math.PI, 2), true);
      expect(fitted.parts.slice(0, 2)).toEqual(['50 300 m', '50.04 298.01 l']);
      expect(fitted.parts.at(-2)).toMatch(/ 149\.96 298\.01 c$/);
      expect(fitted.parts.at(-1)).toBe('150 300 l');
      expect(segs.slice(1, -1).every((seg) => seg.length === 4)).toBe(true);
      expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
    });

    it('keeps a straight-mode swipe on the 0.1 pt grid straight', () => {
      // Its points lie up to 0.05 pt off the line.
      const grid = sampled(
        [
          [100, 100],
          [300, 137],
        ],
        2,
      ).map((v) => Math.round(v * 10) / 10);
      expect(fitChecked(grid, true).fitted.parts).toEqual([
        '100 100 m',
        '102 100.4 l',
        '298 136.6 l',
        '300 137 l',
      ]);
    });
  });

  describe('with closed contours (B7g)', () => {
    it('leaves fewer than three different points, or a path written at one point, to the caller', () => {
      for (const spine of [
        [],
        [10, 10],
        [10, 10, 10, 10, 10, 10],
        [10, 10, 20, 10],
        [10, 10, 20, 10, 10, 10],
        [10, 10, 10.02, 10, 10.02, 10.02],
      ]) {
        expect(fitRing(spine)).toBeNull();
      }
    });

    it('closes a circle where it starts, sharing the tangent across the start', () => {
      const circle = arc(100, 100, 10, 0, 2 * Math.PI);
      const { fitted, seam } = ringChecked(circle);
      expect(fitted.parts).toEqual([
        '110 100 m',
        '110 113.1 90 113.1 90 100 c',
        '90 86.9 110 86.9 110 100 c',
      ]);
      expect(seam).toBeLessThan(SMOOTH_DEG);
      // A last point that repeats the first carries nothing.
      expect(fitRing(circle.slice(0, -2))).toEqual(fitted);
    });

    it('shares the direction across the start of a sparsely sampled circle', () => {
      // Samples 3 pt apart: the direction measured on one side only would be 8.6° off on each.
      const { segs, seam } = ringChecked(arc(100, 100, 10, 0, 2 * Math.PI, 3).slice(0, -2));
      expect(segs.every((seg) => seg.length === 4)).toBe(true);
      expect(seam).toBeLessThan(SMOOTH_DEG);
      expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
    });

    it('writes a square as four lines from its first corner', () => {
      const square = (from: Point): number[] =>
        sampled([from, [140, 100], [140, 140], [100, 140], [100, 100], from], 0.5);
      expect(ringChecked(square([100, 100])).fitted.parts).toEqual([
        '100 100 m',
        '140 100 l',
        '140 140 l',
        '100 140 l',
        '100 100 l',
      ]);
      // Started halfway along a side, the path starts at the first corner on its way round.
      expect(ringChecked(square([120, 100])).fitted.parts).toEqual([
        '140 100 m',
        '140 140 l',
        '100 140 l',
        '100 100 l',
        '140 100 l',
      ]);
    });

    it('keeps a straight side’s line on the side, the short line after it into a slight bend a line of its own', () => {
      // The side is 40 pt long, the piece after it 1.5 pt, turning by 7.6°: one line from (100, 100) to the bend's end
      // would keep within eps of both, but would tilt the side by 0.19 pt at (140, 100).
      const { fitted } = ringChecked(
        sampled(
          [
            [100, 100],
            [140, 100],
            [141.5, 100.2],
            [141.5, 140],
            [100, 140],
            [100, 100],
          ],
          0.5,
        ),
      );
      expect(fitted.parts).toEqual([
        '100 100 m',
        '140 100 l',
        '141.5 100.2 l',
        '141.5 140 l',
        '100 140 l',
        '100 100 l',
      ]);
    });

    it('keeps a teardrop’s apex sharp and starts there, smooth round the rest', () => {
      // Its sides leave the apex at 60° to each other and touch a circle of radius 20 pt.
      const touch = (a: number): Point => [100 + 20 * Math.cos(a), 100 + 20 * Math.sin(a)];
      const tear = [
        ...sampled([[100, 60], touch(-Math.PI / 6)], 0.5),
        ...arc(100, 100, 20, -Math.PI / 6, (7 * Math.PI) / 6).slice(2),
        ...sampled([touch((7 * Math.PI) / 6), [100, 60]], 0.5).slice(2),
      ];
      const { fitted, segs, seam } = ringChecked(tear);
      // The straight side is one line, a little past where it touches the circle, which stays within a run's slack.
      expect(fitted.parts.slice(0, 2)).toEqual(['100 60 m', '117.6 90.4 l']);
      expect(fitted.parts.at(-1)).toBe('100 60 l');
      expect(seam).toBeGreaterThanOrEqual(110);
      expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
    });

    it('keeps a cusp sharp where the contour doubles back, and its straight sides lines', () => {
      const { fitted, segs, seam } = ringChecked(
        sampled(
          [
            [100, 100],
            [150, 100],
            [110, 103],
            [100, 100],
          ],
          0.5,
        ),
      );
      // Each side is a straight run, so the return turns by 21° at (110, 103) as the contour does.
      expect(fitted.parts).toEqual(['100 100 m', '150 100 l', '110 103 l', '100 100 l']);
      // It turns back by 175.71° at (150, 100) and by about 163.5° at the start.
      expect(sharpest(segs)).toBeGreaterThanOrEqual(170);
      expect(seam).toBeGreaterThanOrEqual(150);
    });

    it('follows small loops round a ring with smooth cubics, across the start too', () => {
      const { segs, seam } = ringChecked(loopedRing(1000));
      expect(segs.every((seg) => seg.length === 4)).toBe(true);
      expect(segs.length).toBeLessThanOrEqual(40);
      expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
      expect(seam).toBeLessThan(SMOOTH_DEG);
    });

    it('follows a wavy ring with two smooth cubics per wave and a line at each inflection, across the start too', () => {
      const { fitted, segs, seam } = ringChecked(wavyRing(1200));
      expect(fitted.parts[0]).toBe('200 150 m');
      // Where the waves turn from one side to the other the ring keeps within a run's slack of a line for 3.5 pt or so.
      const lines = segs.filter((seg) => seg.length === 2);
      expect(lines.length).toBeGreaterThanOrEqual(40);
      expect(lines.length).toBeLessThanOrEqual(48);
      expect(lines.every((seg) => chordOf(seg) >= 3)).toBe(true);
      expect(segs.length - lines.length).toBeLessThanOrEqual(52);
      expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
      expect(seam).toBeLessThan(SMOOTH_DEG);
    });

    it('rounds a 12-gon, whose vertices turn by 30°, smoothly across its start at a vertex', () => {
      // Sides 2.6 pt long, shorter than a straight run.
      const { fitted, segs, seam } = ringChecked(regular(12, 5));
      expect(fitted.parts[0]).toBe('155 150 m');
      expect(segs.every((seg) => seg.length === 4)).toBe(true);
      expect(segs.length).toBeLessThanOrEqual(12);
      expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
      expect(seam).toBeLessThan(SMOOTH_DEG);
      // Sides 10.4 pt long are straight runs: twelve lines, which turn at the vertices as the contour does.
      const large = ringChecked(regular(12, 20));
      expect(large.fitted.parts[0]).toBe('170 150 m');
      expect(large.segs).toHaveLength(12);
      expect(large.segs.every((seg) => seg.length === 2)).toBe(true);
    });

    it('writes no line round a circle of radius 50, from whose 3 pt chords it strays by more than a run’s slack', () => {
      // A chord 3 pt long strays 0.0225 pt from it.
      const { segs, seam } = ringChecked(arc(100, 100, 50, 0, 2 * Math.PI).slice(0, -2));
      expect(segs.every((seg) => seg.length === 4)).toBe(true);
      expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
      expect(seam).toBeLessThan(SMOOTH_DEG);
    });

    it('writes a feature under a point across, a thin stroke’s round cap, with lines', () => {
      // A dot of radius 0.4 pt: a triangle within 0.3 pt of it.
      expect(
        ringChecked(arc(100, 100, 0.4, 0, 2 * Math.PI, 0.05).slice(0, -2)).fitted.parts,
      ).toEqual(['99.7 100.3 m', '99.8 99.7 l', '100.4 100 l', '99.7 100.3 l']);
      // A stroke 0.5 pt wide: no cubic under a point long.
      const { segs } = ringChecked(stadium(0.25, 60));
      const short = segs.filter((seg) => chordOf(seg) < 1);
      expect(short.length).toBeGreaterThanOrEqual(2);
      expect(short.every((seg) => seg.length === 2)).toBe(true);
    });

    it('writes each straight side of a thin stroke as one line, into its round caps', () => {
      // A stroke 0.8 pt wide: each side runs on until its cap leaves it by a run's slack, and each cap is under a
      // point across, so two lines, which cut its arc by 0.08 pt at most.
      expect(ringChecked(stadium(0.4, 60)).fitted.parts).toEqual([
        '160.4 100 m',
        '160.1 100.4 l',
        '99.9 100.4 l',
        '99.6 100 l',
        '99.9 99.6 l',
        '160.1 99.6 l',
        '160.4 100 l',
      ]);
    });

    it('keeps the straight sides of a wider stroke straight, its caps’ cubics leaving along them', () => {
      // Caps of radius 2 pt: cubics, which would bow a side by up to the fit tolerance if they reached into it.
      const { segs, seam } = ringChecked(stadium(2, 30, 0.1));
      const lines = segs.filter((seg) => seg.length === 2);
      expect(lines).toHaveLength(2);
      expect(lines.every((seg) => chordOf(seg) >= 30)).toBe(true);
      expect(sharpest(segs)).toBeLessThan(SMOOTH_DEG);
      expect(seam).toBeLessThan(SMOOTH_DEG);
      // Between the caps' centres the written path keeps to the sides within the 0.1 pt grid's rounding.
      const curve = dense(segs);
      for (let k = 0; k + 1 < curve.length; k += 2) {
        const x = curve[k] ?? 0;
        const y = curve[k + 1] ?? 0;
        if (x >= 100 && x <= 130) {
          expect(Math.min(Math.abs(y - 98), Math.abs(y - 102))).toBeLessThanOrEqual(0.05 + 1e-9);
        }
      }
    });

    it('ignores flat caps', () => {
      // Off the 0.1 pt grid, where a flat cap would write the start to 0.01 pt.
      const circle = arc(100.04, 100.03, 10, 0, 2 * Math.PI);
      const fitted = fitRing(circle);
      expect(fitted?.parts[0]).toBe('110 100 m');
      expect(fitRing(circle, { flat: true })).toEqual(fitted);
    });

    it('fits by least squares within the tolerance asked for, at most eps', () => {
      const wavy = wavyRing(1200);
      const tight = ringChecked(wavy).fitted;
      const loose = ringChecked(wavy, { tolerance: 0.3 }).fitted;
      expect(loose.parts).not.toEqual(tight.parts);
      expect(fitRing(wavy, { tolerance: 5 })).toEqual(loose);
    });

    it('gives the same bytes every time, whatever it fitted before', () => {
      const wavy = wavyRing(1200);
      const first = fitRing(wavy);
      // Larger contours and an open spine in between grow and reuse the fitter's scratch arrays.
      ringChecked(wavyRing(4000));
      ringChecked(loopedRing(3000));
      fitChecked(arc(100, 100, 30, 0, Math.PI / 2));
      expect(fitRing([...wavy])).toEqual(first);
    });
  });
});

describe('engineCentre', () => {
  const centre = (points: readonly number[]): number[] => [
    ...engineCentre(Float64Array.from(points)),
  ];

  it('runs through the apex of a turn of more than 90°, which the engine caps', () => {
    const v = centre(
      sampled(
        [
          [100, 100],
          [120, 140],
          [140, 100],
        ],
        0.5,
      ),
    );
    const cusp = centre(
      sampled(
        [
          [100, 100],
          [150, 100],
          [110, 103],
        ],
        0.5,
      ),
    );
    const has = (points: readonly number[], x: number, y: number): boolean =>
      points.some((_, i) => i % 2 === 0 && points[i] === x && points[i + 1] === y);
    expect(v.slice(0, 2)).toEqual([100, 100]);
    expect(v.slice(-2)).toEqual([140, 100]);
    expect(has(v, 120, 140)).toBe(true);
    expect(has(cusp, 150, 100)).toBe(true);
    // Just past 90° it caps; at exactly 90° it does not.
    expect(has(centre([0, 0, 10, 0, 9.9, 10]), 10, 0)).toBe(true);
    expect(has(centre([0, 0, 10, 0, 10, 10]), 10, 0)).toBe(false);
  });

  it('cuts a gentler turn as the engine draws it: a quadratic between the segments’ midpoints', () => {
    // Kept points (0, 0), (10, 0), (20, 10): along the first segment to its middle (5, 0), the quadratic with the kept
    // point as its control to (15, 5), which is (5 + 10t, 5t²), then along the last segment.
    const out = centre([0, 0, 10, 0, 20, 10]);
    const expected = [0, 0, 5, 0];
    for (let k = 1; k <= 8; k++) expected.push(5 + (10 * k) / 8, 5 * (k / 8) ** 2);
    expected.push(20, 10);
    expect(out).toHaveLength(expected.length);
    out.forEach((v, i) => {
      expect(v).toBeCloseTo(expected[i] ?? NaN, 12);
    });
    // Its middle lies |P0 + P2 − 2 P1| / 8 = 1.25 pt inside the kept point, and its chords within the flatness.
    expect(out.slice(10, 12)).toEqual([10, 1.25]);
    const exact = curve(1000, (t) => [5 + 10 * t, 5 * t * t]);
    expect(deviation(out.slice(2, -2), exact)).toBeLessThanOrEqual(FIT_FLATNESS_PT + 1e-6);
    expect(deviation(exact, out.slice(2, -2))).toBeLessThanOrEqual(FIT_FLATNESS_PT + 1e-6);
  });

  it('keeps collinear points on their line and merges repeats', () => {
    // Evenly spaced: the segments' midpoints; unevenly spaced: the quadratics' flattening adds points on the line.
    expect(centre([0, 0, 5, 0, 10, 0, 15, 0])).toEqual([0, 0, 2.5, 0, 7.5, 0, 12.5, 0, 15, 0]);
    const uneven = centre([0, 0, 5, 0, 12, 0, 20, 0]);
    const xs = uneven.filter((_, i) => i % 2 === 0);
    expect(uneven.filter((_, i) => i % 2 === 1).every((y) => y === 0)).toBe(true);
    expect(xs.every((x, i) => i === 0 || x > (xs[i - 1] ?? Infinity))).toBe(true);
    expect(xs).toEqual(expect.arrayContaining([0, 2.5, 8.5, 16, 20]));
    expect(xs.at(-1)).toBe(20);
    expect(centre([0, 0, 0, 0, 10, 0, 10, 0, 20, 10])).toEqual(centre([0, 0, 10, 0, 20, 10]));
  });

  it('gives two points, one point and no point back as they are', () => {
    expect(centre([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
    expect(centre([1, 2, 1, 2])).toEqual([1, 2]);
    expect(centre([1, 2])).toEqual([1, 2]);
    expect(centre([])).toEqual([]);
  });
});
