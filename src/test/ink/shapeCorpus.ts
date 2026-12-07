/**
 * The seeded shape corpus (B1a SHP-1/2). Hand-like strokes: dense samples along an ideal
 * shape, random size and rotation, Gaussian jitter, low-frequency wobble, and (closed
 * shapes) a random start, overshoot or a small gap. `runShapeCorpus` reports accuracy per
 * kind; the numbers in `docs/notes/B1a.md` come from it and are reproducible from the seed.
 */
import { recognizeShape, shapeVertices, type RecognizeOptions } from '@/ink/shapes';
import { SHAPE_KIND, type ShapeFit, type ShapeKind } from '@/ink/types';

/** A small seeded PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Rng {
  readonly u: () => number;
  readonly range: (lo: number, hi: number) => number;
  readonly gauss: () => number;
  readonly int: (lo: number, hi: number) => number;
}

function rng(seed: number): Rng {
  const u = mulberry32(seed);
  return {
    u,
    range: (lo, hi) => lo + (hi - lo) * u(),
    gauss: () => {
      const a = Math.max(u(), 1e-12);
      return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * u());
    },
    int: (lo, hi) => lo + Math.floor((hi - lo + 1) * u()),
  };
}

export interface Pt {
  readonly x: number;
  readonly y: number;
}

/** The corpus categories: the expected kind, or `null` for inputs that must not snap. */
export type CorpusCategory =
  | 'line'
  | 'polyline'
  | 'triangle'
  | 'rectangle'
  | 'square'
  | 'ellipse'
  | 'circle'
  | 'polygon-quad'
  | 'polygon-5'
  | 'polygon-6'
  | 'polygon-7'
  | 'polygon-8'
  | 'scribble'
  | 'curve';

export const CORPUS_CATEGORIES: readonly CorpusCategory[] = [
  'line',
  'polyline',
  'triangle',
  'rectangle',
  'square',
  'ellipse',
  'circle',
  'polygon-quad',
  'polygon-5',
  'polygon-6',
  'polygon-7',
  'polygon-8',
  'scribble',
  'curve',
];

export const EXPECTED_KIND: Readonly<Record<CorpusCategory, ShapeKind | null>> = {
  line: SHAPE_KIND.line,
  polyline: SHAPE_KIND.polyline,
  triangle: SHAPE_KIND.triangle,
  rectangle: SHAPE_KIND.rectangle,
  square: SHAPE_KIND.rectangle,
  ellipse: SHAPE_KIND.ellipse,
  circle: SHAPE_KIND.ellipse,
  'polygon-quad': SHAPE_KIND.polygon,
  'polygon-5': SHAPE_KIND.polygon,
  'polygon-6': SHAPE_KIND.polygon,
  'polygon-7': SHAPE_KIND.polygon,
  'polygon-8': SHAPE_KIND.polygon,
  scribble: null,
  curve: null,
};

export interface CorpusItem {
  readonly category: CorpusCategory;
  /** The ideal outline (closed shapes repeat the first point). */
  readonly ideal: readonly Pt[];
  /** A size scale: the ideal's bounding-box diagonal. */
  readonly size: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
}

function polylineLength(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a !== undefined && b !== undefined) s += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return s;
}

/** The point at arc length `s` along `pts` (clamped). */
function pointAtLength(pts: readonly Pt[], s: number): Pt {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a === undefined || b === undefined) continue;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + d >= s && d > 0) {
      const u = (s - acc) / d;
      return { x: a.x + u * (b.x - a.x), y: a.y + u * (b.y - a.y) };
    }
    acc += d;
  }
  return pts[pts.length - 1] ?? { x: 0, y: 0 };
}

function diagonal(pts: readonly Pt[]): number {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

function ellipsePoints(cx: number, cy: number, rx: number, ry: number, th: number): Pt[] {
  const out: Pt[] = [];
  const steps = 256;
  for (let i = 0; i <= steps; i++) {
    const phi = (2 * Math.PI * (i % steps)) / steps;
    const u = rx * Math.cos(phi);
    const v = ry * Math.sin(phi);
    out.push({
      x: cx + u * Math.cos(th) - v * Math.sin(th),
      y: cy + u * Math.sin(th) + v * Math.cos(th),
    });
  }
  return out;
}

function rotate(pts: readonly Pt[], th: number, ox: number, oy: number): Pt[] {
  const c = Math.cos(th);
  const s = Math.sin(th);
  return pts.map((p) => ({ x: ox + p.x * c - p.y * s, y: oy + p.x * s + p.y * c }));
}

function closeRing(pts: readonly Pt[]): Pt[] {
  const first = pts[0];
  return first === undefined ? [] : [...pts, first];
}

function regularPolygon(r: Rng, k: number, radius: number): Pt[] {
  const phase = r.range(0, 2 * Math.PI);
  const out: Pt[] = [];
  for (let i = 0; i < k; i++) {
    const a = phase + (2 * Math.PI * i) / k + r.range(-0.08, 0.08);
    const rr = radius * r.range(0.92, 1.08);
    out.push({ x: rr * Math.cos(a), y: rr * Math.sin(a) });
  }
  return closeRing(out);
}

/** The ideal shape for a category (page pt), before noise. */
function idealShape(r: Rng, cat: CorpusCategory): { pts: Pt[]; closed: boolean } {
  const ox = r.range(-500, 500);
  const oy = r.range(-500, 500);
  const th = r.range(-Math.PI, Math.PI);
  switch (cat) {
    case 'line': {
      const len = r.range(40, 320);
      return {
        pts: rotate(
          [
            { x: 0, y: 0 },
            { x: len, y: 0 },
          ],
          th,
          ox,
          oy,
        ),
        closed: false,
      };
    }
    case 'polyline': {
      for (;;) {
        const segs = r.int(2, 3);
        const pts: Pt[] = [{ x: 0, y: 0 }];
        let dir = 0;
        for (let i = 0; i < segs; i++) {
          if (i > 0)
            dir += (r.u() < 0.5 ? -1 : 1) * r.range((45 * Math.PI) / 180, (130 * Math.PI) / 180);
          const len = r.range(60, 200);
          const p = pts[pts.length - 1] ?? { x: 0, y: 0 };
          pts.push({ x: p.x + len * Math.cos(dir), y: p.y + len * Math.sin(dir) });
        }
        const a = pts[0] ?? { x: 0, y: 0 };
        const b = pts[pts.length - 1] ?? { x: 0, y: 0 };
        if (Math.hypot(b.x - a.x, b.y - a.y) > 0.45 * diagonal(pts)) {
          return { pts: rotate(pts, th, ox, oy), closed: false };
        }
      }
    }
    case 'triangle': {
      for (;;) {
        const pts = [0, 1, 2].map(() => ({ x: r.range(0, 260), y: r.range(0, 260) }));
        const ang = pts.map((p, i) => {
          const a = pts[(i + 2) % 3] ?? p;
          const b = pts[(i + 1) % 3] ?? p;
          const v1 = Math.atan2(a.y - p.y, a.x - p.x);
          const v2 = Math.atan2(b.y - p.y, b.x - p.x);
          let d = Math.abs(v1 - v2);
          if (d > Math.PI) d = 2 * Math.PI - d;
          return d;
        });
        if (Math.min(...ang) >= (30 * Math.PI) / 180 && diagonal(pts) > 80) {
          return { pts: rotate(closeRing(pts), th, ox, oy), closed: true };
        }
      }
    }
    case 'rectangle':
    case 'square': {
      const w = r.range(60, 300);
      const h = cat === 'square' ? w : w * r.range(0.3, 0.8);
      const pts = closeRing([
        { x: -w / 2, y: -h / 2 },
        { x: w / 2, y: -h / 2 },
        { x: w / 2, y: h / 2 },
        { x: -w / 2, y: h / 2 },
      ]);
      return { pts: rotate(pts, th, ox, oy), closed: true };
    }
    case 'ellipse':
    case 'circle': {
      const rx = r.range(30, 160);
      const ry = cat === 'circle' ? rx : rx * r.range(0.35, 0.8);
      return { pts: ellipsePoints(ox, oy, rx, ry, th), closed: true };
    }
    case 'polygon-quad': {
      const w = r.range(80, 260);
      const h = r.range(60, 200);
      const pts =
        r.u() < 0.5
          ? // parallelogram, 50–65° corner
            ((): Pt[] => {
              const sk = h / Math.tan(r.range((50 * Math.PI) / 180, (65 * Math.PI) / 180));
              return [
                { x: 0, y: 0 },
                { x: w, y: 0 },
                { x: w + sk, y: h },
                { x: sk, y: h },
              ];
            })()
          : // trapezoid (top shorter), 50–65° base angles
            ((): Pt[] => {
              const inset = h / Math.tan(r.range((50 * Math.PI) / 180, (65 * Math.PI) / 180));
              const base = 2 * inset + r.range(40, 160);
              return [
                { x: 0, y: h },
                { x: base, y: h },
                { x: base - inset, y: 0 },
                { x: inset, y: 0 },
              ];
            })();
      return { pts: rotate(closeRing(pts), th, ox, oy), closed: true };
    }
    case 'polygon-5':
    case 'polygon-6':
    case 'polygon-7':
    case 'polygon-8': {
      const k = Number(cat.slice(-1));
      return { pts: rotate(regularPolygon(r, k, r.range(50, 150)), 0, ox, oy), closed: true };
    }
    case 'scribble': {
      // Back-and-forth zigzags with reversals (a crossing-out).
      const pts: Pt[] = [];
      const reversals = r.int(4, 9);
      const amp = r.range(30, 120);
      for (let i = 0; i <= reversals; i++) {
        pts.push({ x: i * r.range(4, 14), y: (i % 2 === 0 ? 0 : amp) + r.range(-10, 10) });
      }
      return { pts: rotate(pts, th, ox, oy), closed: false };
    }
    case 'curve': {
      // An open arc of 120–250° or an S curve.
      const rad = r.range(40, 160);
      const sweep = r.range((120 * Math.PI) / 180, (250 * Math.PI) / 180);
      const pts: Pt[] = [];
      const steps = 128;
      const s = r.u() < 0.5;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        if (s) {
          pts.push({ x: u * 2 * rad, y: (rad / 2) * Math.sin(2 * Math.PI * u) });
        } else {
          pts.push({ x: rad * Math.cos(u * sweep), y: rad * Math.sin(u * sweep) });
        }
      }
      return { pts: rotate(pts, th, ox, oy), closed: false };
    }
  }
}

/** Noise settings: jitter σ and wobble amplitude as fractions of the shape's diagonal. */
export interface CorpusNoise {
  readonly jitter: number;
  readonly wobble: number;
}

export const DEFAULT_NOISE: CorpusNoise = { jitter: 0.004, wobble: 0.01 };

/** Draws one hand-like stroke along `pts`. */
function handDraw(r: Rng, pts: readonly Pt[], closed: boolean, noise: CorpusNoise): Pt[] {
  const size = diagonal(pts);
  const len = polylineLength(pts);
  const start = closed ? r.range(0, len) : 0;
  // Closed: overshoot up to 8% of the perimeter, or stop up to 3% short.
  const travel = closed ? len * (1 + r.range(-0.03, 0.08)) : len;
  const spacing = 1.5;
  const n = Math.max(2, Math.ceil(travel / spacing) + 1);
  const f1 = r.range(0.5, 2.5);
  const f2 = r.range(0.5, 2.5);
  const p1 = r.range(0, 2 * Math.PI);
  const p2 = r.range(0, 2 * Math.PI);
  const amp = noise.wobble * size;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const s = (travel * i) / (n - 1);
    const q = pointAtLength(pts, closed ? (start + s) % len : s);
    const u = s / Math.max(travel, 1e-9);
    out.push({
      x: q.x + amp * Math.sin(2 * Math.PI * f1 * u + p1) + noise.jitter * size * r.gauss(),
      y: q.y + amp * Math.sin(2 * Math.PI * f2 * u + p2) + noise.jitter * size * r.gauss(),
    });
  }
  return out;
}

/** `count` items per category, deterministic for a seed. */
export function shapeCorpus(
  seed: number,
  count: number,
  noise: CorpusNoise = DEFAULT_NOISE,
): CorpusItem[] {
  const out: CorpusItem[] = [];
  CORPUS_CATEGORIES.forEach((category, ci) => {
    const r = rng(seed * 1000 + ci);
    for (let i = 0; i < count; i++) {
      const { pts, closed } = idealShape(r, category);
      const drawn = handDraw(r, pts, closed, noise);
      out.push({
        category,
        ideal: pts,
        size: diagonal(pts),
        x: Float64Array.from(drawn, (p) => p.x),
        y: Float64Array.from(drawn, (p) => p.y),
      });
    }
  });
  return out;
}

function densify(pts: readonly Pt[], step: number): Pt[] {
  const len = polylineLength(pts);
  const n = Math.max(2, Math.ceil(len / step) + 1);
  return Array.from({ length: n }, (_, i) => pointAtLength(pts, (len * i) / (n - 1)));
}

/** Symmetric Hausdorff distance between two polylines (densified to `step`). */
export function polylineHausdorff(a: readonly Pt[], b: readonly Pt[], step = 1): number {
  const da = densify(a, step);
  const db = densify(b, step);
  const one = (p: readonly Pt[], q: readonly Pt[]): number => {
    let worst = 0;
    for (const s of p) {
      let best = Infinity;
      for (const t of q) best = Math.min(best, Math.hypot(s.x - t.x, s.y - t.y));
      worst = Math.max(worst, best);
    }
    return worst;
  };
  return Math.max(one(da, db), one(db, da));
}

export interface CategoryResult {
  readonly total: number;
  /** Recognised as the expected kind (or `null` for scribbles and curves). */
  readonly correct: number;
  /** Correct kind and the fit within 6% of the size (Hausdorff) of the ideal. */
  readonly fitted: number;
  /** Results by kind (`0` for `null`). */
  readonly byKind: Readonly<Record<number, number>>;
}

export interface CorpusReport {
  readonly categories: Readonly<Record<CorpusCategory, CategoryResult>>;
  /** Share of circles and ellipses recognised as a polygon, triangle or rectangle. */
  readonly polygonFalsePositiveRate: number;
  /** Squares whose fit has w = h, of the squares recognised as rectangles. */
  readonly squareRule: { readonly equal: number; readonly of: number };
  /** Circles whose fit has rx = ry, of the circles recognised as ellipses. */
  readonly circleRule: { readonly equal: number; readonly of: number };
}

/** Runs the recogniser (with `options`) on `shapeCorpus(seed, count, noise)`. */
export function runShapeCorpus(
  seed: number,
  count: number,
  noise: CorpusNoise = DEFAULT_NOISE,
  options?: RecognizeOptions,
): CorpusReport {
  const items = shapeCorpus(seed, count, noise);
  const acc = new Map<
    CorpusCategory,
    { total: number; correct: number; fitted: number; byKind: Record<number, number> }
  >();
  for (const c of CORPUS_CATEGORIES) acc.set(c, { total: 0, correct: 0, fitted: 0, byKind: {} });
  let roundTotal = 0;
  let roundPoly = 0;
  const squareRule = { equal: 0, of: 0 };
  const circleRule = { equal: 0, of: 0 };
  for (const item of items) {
    const f: ShapeFit | null = recognizeShape({ x: item.x, y: item.y }, options);
    const a = acc.get(item.category);
    if (a === undefined) continue;
    const kind = f?.kind ?? 0;
    a.total++;
    a.byKind[kind] = (a.byKind[kind] ?? 0) + 1;
    const want = EXPECTED_KIND[item.category];
    if ((f === null && want === null) || (f !== null && f.kind === want)) {
      a.correct++;
      if (f === null || polylineHausdorff(shapeVertices(f), item.ideal, 2) <= 0.06 * item.size) {
        a.fitted++;
      }
    }
    if (item.category === 'ellipse' || item.category === 'circle') {
      roundTotal++;
      if (
        f !== null &&
        (f.kind === SHAPE_KIND.polygon ||
          f.kind === SHAPE_KIND.triangle ||
          f.kind === SHAPE_KIND.rectangle)
      ) {
        roundPoly++;
      }
    }
    if (item.category === 'square' && f?.kind === SHAPE_KIND.rectangle) {
      squareRule.of++;
      if (f.params[2] === f.params[3]) squareRule.equal++;
    }
    if (item.category === 'circle' && f?.kind === SHAPE_KIND.ellipse) {
      circleRule.of++;
      if (f.params[2] === f.params[3]) circleRule.equal++;
    }
  }
  const categories = Object.fromEntries(acc) as Record<CorpusCategory, CategoryResult>;
  return {
    categories,
    polygonFalsePositiveRate: roundTotal > 0 ? roundPoly / roundTotal : 0,
    squareRule,
    circleRule,
  };
}
