/**
 * The seeded arrow corpus (C3 item 3, tests). One-stroke arrows the way a hand draws them: the
 * shaft, a barb out, back to (near) the tip, the other barb; a start head is drawn first, from a
 * barb end. Straight, bent (2–3 segments, drawn like `shapeCorpus` polylines) and two-headed
 * arrows point at 8 angles (±6°), with
 * random size, barb lengths (0.8–1.25×) and angles (22°–42°), and the same hand model as
 * `shapeCorpus` (samples every 1.5 pt, Gaussian jitter, low-frequency wobble). The near-miss
 * set holds strokes that must not read as arrows: check marks, `V`, zigzags, hooked underlines,
 * `k`, `K`, `4` and `≥`. Every number in `docs/notes/C3.md` is reproducible from the seed.
 */
import { mulberry32, type CorpusNoise, type Pt } from './shapeCorpus';

export type ArrowCategory = 'straight' | 'bent' | 'two-headed';

export const ARROW_CATEGORIES: readonly ArrowCategory[] = ['straight', 'bent', 'two-headed'];

/** The directions the arrows point, degrees (y down, so 90 points down the page). */
export const ARROW_ANGLES_DEG: readonly number[] = [0, 45, 90, 135, 180, 225, 270, 315];

export interface ArrowItem {
  readonly category: ArrowCategory;
  readonly angleDeg: number;
  readonly heads: { readonly start: boolean; readonly end: boolean };
  /** The ideal shaft vertices, start to end. */
  readonly shaft: readonly Pt[];
  readonly x: Float64Array;
  readonly y: Float64Array;
}

export type NearMissClass =
  'check' | 'v' | 'zigzag' | 'hooked-underline' | 'k' | 'K' | 'four' | 'geq';

export const NEAR_MISS_CLASSES: readonly NearMissClass[] = [
  'check',
  'v',
  'zigzag',
  'hooked-underline',
  'k',
  'K',
  'four',
  'geq',
];

export interface NearMissItem {
  readonly kind: NearMissClass;
  readonly x: Float64Array;
  readonly y: Float64Array;
}

interface Rng {
  readonly u: () => number;
  readonly range: (lo: number, hi: number) => number;
  readonly gauss: () => number;
  readonly int: (lo: number, hi: number) => number;
  readonly sign: () => 1 | -1;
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
    sign: () => (u() < 0.5 ? -1 : 1),
  };
}

const DEG = Math.PI / 180;

function at(pts: readonly Pt[], i: number): Pt {
  return pts[i] ?? { x: 0, y: 0 };
}

function polylineLength(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    s += Math.hypot(at(pts, i).x - at(pts, i - 1).x, at(pts, i).y - at(pts, i - 1).y);
  }
  return s;
}

function pointAtLength(pts: readonly Pt[], s: number): Pt {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = at(pts, i - 1);
    const b = at(pts, i);
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + d >= s && d > 0) {
      const u = (s - acc) / d;
      return { x: a.x + u * (b.x - a.x), y: a.y + u * (b.y - a.y) };
    }
    acc += d;
  }
  return at(pts, pts.length - 1);
}

function diagonal(pts: readonly Pt[]): number {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

/** `shapeCorpus`'s hand model for an open path. */
function handDraw(r: Rng, pts: readonly Pt[], noise: CorpusNoise): Pt[] {
  const size = diagonal(pts);
  const travel = polylineLength(pts);
  const n = Math.max(2, Math.ceil(travel / 1.5) + 1);
  const f1 = r.range(0.5, 2.5);
  const f2 = r.range(0.5, 2.5);
  const p1 = r.range(0, 2 * Math.PI);
  const p2 = r.range(0, 2 * Math.PI);
  const amp = noise.wobble * size;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const s = (travel * i) / (n - 1);
    const q = pointAtLength(pts, s);
    const u = s / Math.max(travel, 1e-9);
    out.push({
      x: q.x + amp * Math.sin(2 * Math.PI * f1 * u + p1) + noise.jitter * size * r.gauss(),
      y: q.y + amp * Math.sin(2 * Math.PI * f2 * u + p2) + noise.jitter * size * r.gauss(),
    });
  }
  return out;
}

function rotateAbout(pts: readonly Pt[], th: number, o: Pt): Pt[] {
  const c = Math.cos(th);
  const s = Math.sin(th);
  return pts.map((p) => ({
    x: o.x + (p.x - o.x) * c - (p.y - o.y) * s,
    y: o.y + (p.x - o.x) * s + (p.y - o.y) * c,
  }));
}

const unit = (from: Pt, to: Pt): Pt => {
  const d = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return { x: (to.x - from.x) / d, y: (to.y - from.y) / d };
};

const turn = (v: Pt, a: number): Pt => ({
  x: v.x * Math.cos(a) - v.y * Math.sin(a),
  y: v.x * Math.sin(a) + v.y * Math.cos(a),
});

/**
 * A drawn head at `tip` whose shaft comes in from `inward`: `[L, T2, R]`, drawn after the tip —
 * barb out to `L`, back to `T2` near the tip, out to `R` on the other side.
 */
function drawnHead(r: Rng, tip: Pt, inward: Pt): Pt[] {
  const back = unit(tip, inward);
  const seg = Math.hypot(inward.x - tip.x, inward.y - tip.y);
  const b = Math.max(10, r.range(0.12, 0.3) * seg);
  const b1 = b * r.range(0.8, 1.25);
  const b2 = b * r.range(0.8, 1.25);
  const side = r.sign();
  const u1 = turn(back, side * r.range(22, 42) * DEG);
  const u2 = turn(back, -side * r.range(22, 42) * DEG);
  const left = { x: tip.x + b1 * u1.x, y: tip.y + b1 * u1.y };
  const along = r.range(0, 0.15) * b1;
  const across = r.range(-0.08, 0.08) * b1;
  const t2 = {
    x: tip.x + along * u1.x - across * u1.y,
    y: tip.y + along * u1.y + across * u1.x,
  };
  const right = { x: t2.x + b2 * u2.x, y: t2.y + b2 * u2.y };
  return [left, t2, right];
}

function idealShaft(r: Rng, category: ArrowCategory, angle: number): Pt[] {
  const origin = { x: r.range(100, 600), y: r.range(100, 600) };
  if (category !== 'bent') {
    const len = category === 'straight' ? r.range(60, 300) : r.range(80, 300);
    return [origin, { x: origin.x + len * Math.cos(angle), y: origin.y + len * Math.sin(angle) }];
  }
  const segments = r.int(2, 3);
  for (;;) {
    // Bent shafts are drawn like `shapeCorpus` polylines (the shaft refit is B1a's recogniser):
    // turns of 45°–130°, segments of 60–200 pt, ends more than 0.45 × the diagonal apart.
    const pts: Pt[] = [origin];
    let heading = 0;
    for (let i = 0; i < segments; i++) {
      if (i > 0) heading += r.sign() * r.range(45, 130) * DEG;
      const len = r.range(60, 200);
      const p = at(pts, pts.length - 1);
      pts.push({ x: p.x + len * Math.cos(heading), y: p.y + len * Math.sin(heading) });
    }
    const a = at(pts, 0);
    const b = at(pts, pts.length - 1);
    if (Math.hypot(b.x - a.x, b.y - a.y) > 0.45 * diagonal(pts)) {
      // Turn the whole shaft so its last segment points at `angle`.
      return rotateAbout(pts, angle - heading, origin);
    }
  }
}

/** `countPerCell` arrows per category and angle, deterministic for a seed. */
export function arrowCorpus(seed: number, countPerCell: number, noise: CorpusNoise): ArrowItem[] {
  const out: ArrowItem[] = [];
  ARROW_CATEGORIES.forEach((category, ci) => {
    ARROW_ANGLES_DEG.forEach((angleDeg, ai) => {
      const r = rng(seed * 1000 + 100 + ci * 10 + ai);
      for (let i = 0; i < countPerCell; i++) {
        const angle = (angleDeg + r.range(-6, 6)) * DEG;
        const shaft = idealShaft(r, category, angle);
        const n = shaft.length;
        const path: Pt[] = [];
        if (category === 'two-headed') {
          // Drawn first: from a barb end to near the tip, the other barb, then the tip.
          const [l, t2, rr] = drawnHead(r, at(shaft, 0), at(shaft, 1));
          path.push(rr ?? at(shaft, 0), t2 ?? at(shaft, 0), l ?? at(shaft, 0));
        }
        path.push(...shaft);
        path.push(...drawnHead(r, at(shaft, n - 1), at(shaft, n - 2)));
        const drawn = handDraw(r, path, noise);
        out.push({
          category,
          angleDeg,
          heads: { start: category === 'two-headed', end: true },
          shaft,
          x: Float64Array.from(drawn, (p) => p.x),
          y: Float64Array.from(drawn, (p) => p.y),
        });
      }
    });
  });
  return out;
}

function nearMissPath(r: Rng, kind: NearMissClass): Pt[] {
  const h = r.range(20, 120);
  const w = h * r.range(0.6, 1.2);
  switch (kind) {
    case 'check':
      return [
        { x: 0, y: 0 },
        { x: 0.35 * h, y: 0.35 * h },
        { x: h, y: -0.6 * h },
      ];
    case 'v':
      return [
        { x: 0, y: 0 },
        { x: w / 2, y: h },
        { x: w, y: 0 },
      ];
    case 'zigzag': {
      const k = r.int(3, 6);
      const step = r.range(8, 40);
      const amp = r.range(15, 60);
      return Array.from({ length: k + 1 }, (_, i) => ({ x: i * step, y: i % 2 === 0 ? 0 : amp }));
    }
    case 'hooked-underline': {
      const len = r.range(80, 300);
      const hook = r.range(6, 24);
      const a = r.sign() * r.range(110, 175) * DEG;
      return [
        { x: 0, y: 0 },
        { x: len, y: 0 },
        { x: len + hook * Math.cos(a), y: hook * Math.sin(a) },
      ];
    }
    case 'k':
      return [
        { x: 0, y: 0 },
        { x: 0, y: h },
        { x: 0, y: 0.6 * h },
        { x: 0.45 * h, y: 0.3 * h },
        { x: 0.02 * h, y: 0.62 * h },
        { x: 0.5 * h, y: h },
      ];
    case 'K':
      return [
        { x: 0, y: 0 },
        { x: 0, y: h },
        { x: 0, y: 0.5 * h },
        { x: 0.6 * h, y: 0 },
        { x: 0.03 * h, y: 0.52 * h },
        { x: 0.6 * h, y: h },
      ];
    case 'four':
      return r.u() < 0.5
        ? [
            { x: 0.7 * w, y: 0 },
            { x: 0, y: 0.65 * h },
            { x: w, y: 0.65 * h },
            { x: 0.7 * w, y: 0.65 * h },
            { x: 0.7 * w, y: h },
          ]
        : [
            { x: 0.6 * w, y: 0 },
            { x: 0, y: 0.65 * h },
            { x: 0.75 * w, y: 0.65 * h },
            { x: 0.75 * w, y: 0.05 * h },
            { x: 0.75 * w, y: h },
          ];
    case 'geq':
      return r.u() < 0.5
        ? [
            { x: 0, y: 0 },
            { x: w, y: 0.3 * h },
            { x: 0, y: 0.6 * h },
            { x: 0.05 * w, y: h },
            { x: w, y: h },
          ]
        : [
            { x: 0, y: 0 },
            { x: w, y: 0.3 * h },
            { x: 0, y: 0.6 * h },
            { x: w, y: 0.62 * h },
          ];
  }
}

/** `countPerClass` near-miss strokes per class (random size, rotation ±20°), deterministic. */
export function nearMissCorpus(
  seed: number,
  countPerClass: number,
  noise: CorpusNoise,
): NearMissItem[] {
  const out: NearMissItem[] = [];
  NEAR_MISS_CLASSES.forEach((kind, ki) => {
    const r = rng(seed * 1000 + 500 + ki);
    for (let i = 0; i < countPerClass; i++) {
      const origin = { x: r.range(100, 600), y: r.range(100, 600) };
      const ideal = nearMissPath(r, kind).map((p) => ({ x: origin.x + p.x, y: origin.y + p.y }));
      const drawn = handDraw(r, rotateAbout(ideal, r.range(-0.35, 0.35), origin), noise);
      out.push({
        kind,
        x: Float64Array.from(drawn, (p) => p.x),
        y: Float64Array.from(drawn, (p) => p.y),
      });
    }
  });
  return out;
}
