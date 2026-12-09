/**
 * Ink parity over a handwriting corpus (B7f): every fineliner and highlighter stroke the export strokes as a
 * centreline lies within `CENTRELINE_PARITY_PT` of the engine's outline (on boundary samples, and for a few strokes on
 * a grid, which also sees a pocket the boundary samples cannot), most of them get one, and every outline the export
 * fills instead (the fallback, and the other pens) lies within `FILLED_PARITY_PT` of the engine's outline.
 */
import { describe, expect, it } from 'vitest';
import { TOOL, outlineStroke, type StrokeData, type ToolCode } from '@/ink';
import {
  CENTRELINE_PARITY_PT,
  centrelineCandidate,
  centrelineDistance,
  strokeCentreline,
  type Centreline,
} from './centreline';
import { PolygonRegion, StrokeRegion, outlinePolygons, regionDistance } from './parity';
import { writeOutlinePath } from './paths';

/**
 * How far (pt) a filled outline as written may lie from the engine's: the simplification's 0.3 pt, the 0.1 pt
 * coordinate step, and what the trace-keeping rule lets through between its check points (worst measured 0.414 pt, a
 * width-16 fineliner turning 120°).
 */
const FILLED_PARITY_PT = 0.45;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Raw {
  readonly x: readonly number[];
  readonly y: readonly number[];
  readonly p?: readonly number[];
}

function make(tool: ToolCode, width: number, raw: Raw): StrokeData {
  const n = raw.x.length;
  return {
    algorithmVersion: 1,
    tool,
    style: { color: '#1f6f50ff', width, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    samples: {
      x: Float64Array.from(raw.x),
      y: Float64Array.from(raw.y),
      t: Float64Array.from({ length: n }, (_, i) => i * 4),
      ...(raw.p ? { pressure: Float64Array.from(raw.p) } : {}),
    },
    createdAt: { ms: 1, counter: 0 },
    pressureMode: raw.p ? 'measured' : 'none',
  };
}

/** A cursive word: `loops` slanted loops over `width` × `height` pt in `n` samples, with pressure. */
function word(random: () => number, n: number, loops: number, width: number, height: number): Raw {
  const x: number[] = [];
  const y: number[] = [];
  const p: number[] = [];
  const phase = random() * Math.PI * 2;
  const slant = 0.2 + random() * 0.15;
  for (let i = 0; i < n; i++) {
    const s = i / (n - 1);
    const rise = 0.5 - 0.5 * Math.cos(2 * Math.PI * loops * s);
    const up = height * rise * (0.75 + 0.25 * Math.sin(phase + 5 * s));
    x.push(100 + width * s + slant * up + 1.2 * Math.sin(2 * Math.PI * loops * s + phase));
    y.push(200 - up);
    p.push(Math.max(0, Math.min(1, 0.3 + 0.45 * Math.sin(Math.PI * s) + 0.1 * (random() - 0.5))));
  }
  return { x, y, p };
}

/** Samples at most `step` pt apart along the polyline through `points`. */
function polyline(points: readonly (readonly [number, number])[], step: number): Raw {
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, ay] = points[i] ?? [0, 0];
    const [bx, by] = points[i + 1] ?? [0, 0];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
      x.push(ax + ((bx - ax) * k) / steps);
      y.push(ay + ((by - ay) * k) / steps);
    }
  }
  return { x, y };
}

/** Two 40 pt legs, the second turned by `deg`. */
function corner(deg: number): Raw {
  const a = (deg * Math.PI) / 180;
  return polyline(
    [
      [100, 200],
      [140, 200],
      [140 + 40 * Math.cos(a), 200 + 40 * Math.sin(a)],
    ],
    1.5,
  );
}

function arc(cx: number, cy: number, r: number, a0: number, a1: number, step: number): Raw {
  const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / step));
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    x.push(cx + r * Math.cos(a));
    y.push(cy + r * Math.sin(a));
  }
  return { x, y };
}

/** A straight line that curls back at its end. */
function hook(): Raw {
  const line = polyline(
    [
      [100, 200],
      [200, 200],
    ],
    1,
  );
  const curl = arc(200, 198.5, 1.5, Math.PI / 2, -Math.PI, 0.5);
  return { x: [...line.x, ...curl.x.slice(1)], y: [...line.y, ...curl.y.slice(1)] };
}

/** A highlighter swipe `len` pt long at `angleDeg`, waving `wave` pt with `noise`, in `n` samples. */
function swipe(
  random: () => number,
  len: number,
  n: number,
  angleDeg = 0,
  wave = 1.5,
  noise = 0.3,
): Raw {
  const x: number[] = [];
  const y: number[] = [];
  const p: number[] = [];
  const phase = random() * Math.PI * 2;
  const a = (angleDeg * Math.PI) / 180;
  for (let i = 0; i < n; i++) {
    const s = i / (n - 1);
    const u = len * s;
    const v = wave * Math.sin(2 * Math.PI * s + phase) + noise * (random() - 0.5);
    x.push(100 + u * Math.cos(a) - v * Math.sin(a));
    y.push(300 + u * Math.sin(a) + v * Math.cos(a));
    p.push(0.5 + 0.1 * (random() - 0.5));
  }
  return { x, y, p };
}

/** The polygons a written path fills (`m`, `l`, `c` flattened in 32 steps, `h`). */
function opsPolygons(parts: readonly string[]): Float64Array[] {
  const polys: Float64Array[] = [];
  let cur: number[] = [];
  let x = 0;
  let y = 0;
  const flush = (): void => {
    if (cur.length >= 6) polys.push(Float64Array.from(cur));
    cur = [];
  };
  for (const part of parts) {
    const t = part.split(' ');
    const op = t[t.length - 1];
    const v = t.slice(0, -1).map(Number);
    if (op === 'm') {
      flush();
      x = v[0] ?? 0;
      y = v[1] ?? 0;
      cur = [x, y];
    } else if (op === 'l') {
      x = v[0] ?? 0;
      y = v[1] ?? 0;
      cur.push(x, y);
    } else if (op === 'c') {
      const [x1 = 0, y1 = 0, x2 = 0, y2 = 0, x3 = 0, y3 = 0] = v;
      for (let k = 1; k <= 32; k++) {
        const s = k / 32;
        const u = 1 - s;
        cur.push(
          u * u * u * x + 3 * u * u * s * x1 + 3 * u * s * s * x2 + s * s * s * x3,
          u * u * u * y + 3 * u * u * s * y1 + 3 * u * s * s * y2 + s * s * s * y3,
        );
      }
      x = x3;
      y = y3;
    } else if (op === 'h') {
      flush();
    }
  }
  flush();
  return polys;
}

function stroked(line: Centreline): StrokeRegion {
  return new StrokeRegion(line.points, line.lineWidth / 2, line.cap === 1 ? 'round' : 'butt');
}

/** The centreline's distance on boundary samples 0.05 pt apart, plus half the spacing. */
function boundaryDistance(stroke: StrokeData, line: Centreline): number {
  return centrelineDistance(stroke, line, 0.05) + 0.025;
}

/**
 * The Hausdorff distance on a grid `g` pt apart over both regions: every grid point inside one region and outside the
 * other, with its distance to the other. It sees pockets (a hole in one region the other fills), which boundary
 * samples cannot.
 */
function gridDistance(stroke: StrokeData, line: Centreline, g: number): number {
  const engine = new PolygonRegion(outlinePolygons(outlineStroke(stroke)));
  const region = stroked(line);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x: number, y: number): boolean => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    return true;
  };
  engine.boundary(1, grow);
  region.boundary(1, grow);
  let worst = 0;
  for (let x = minX - 1; x <= maxX + 1; x += g) {
    for (let y = minY - 1; y <= maxY + 1; y += g) {
      const inEngine = engine.winding(x, y) !== 0;
      const toLine = region.distance(x, y);
      if (toLine === 0 && !inEngine) worst = Math.max(worst, engine.distance(x, y));
      else if (inEngine && toLine > 0) worst = Math.max(worst, toLine);
    }
  }
  return worst;
}

/** The filled outline as the export writes it, against the engine's (0.05 pt samples plus half the spacing). */
function filledDistance(stroke: StrokeData): number {
  const outline = outlineStroke(stroke);
  const parts: string[] = [];
  writeOutlinePath(outline, parts, { bodyOnly: true });
  return (
    regionDistance(
      new PolygonRegion(outlinePolygons(outline)),
      new PolygonRegion(opsPolygons(parts)),
      0.05,
    ) + 0.025
  );
}

// The corpus: 40 cursive words, then 40 single letters, from one seeded stream.
const corpus = mulberry32(7);
const WORDS = Array.from({ length: 40 }, () =>
  word(corpus, 48, 2 + Math.floor(corpus() * 3), 14 + corpus() * 8, 7 + corpus() * 5),
);
const LETTERS = Array.from({ length: 40 }, () =>
  word(corpus, 16, 1, 5 + corpus() * 3, 7 + corpus() * 5),
);
const swipes = mulberry32(11);
const SWIPES = Array.from({ length: 40 }, () => swipe(swipes, 115, 48));
const FLAT = Array.from({ length: 10 }, () => swipe(swipes, 100, 40, 0, 0, 0));

/** The strokes the export strokes as centrelines, each checked within the bound. */
function acceptedWithin(tool: ToolCode, width: number, raws: readonly Raw[]): Centreline[] {
  const lines: Centreline[] = [];
  for (const raw of raws) {
    const stroke = make(tool, width, raw);
    const line = strokeCentreline(stroke);
    if (line === null) continue;
    expect(boundaryDistance(stroke, line)).toBeLessThanOrEqual(CENTRELINE_PARITY_PT);
    lines.push(line);
  }
  return lines;
}

describe('centreline parity over a handwriting corpus', () => {
  it.each([
    // Width, then the fewest words and letters (of 40 each) expected as centrelines.
    [0.5, 38, 38],
    [1, 34, 38],
    [1.5, 28, 38],
    [2, 21, 34],
  ])(
    'strokes most fineliner words at width %s as centrelines, each within the bound',
    { timeout: 60_000 },
    (width, words, letters) => {
      expect(acceptedWithin(TOOL.fineliner, width, WORDS).length).toBeGreaterThanOrEqual(words);
      expect(acceptedWithin(TOOL.fineliner, width, LETTERS).length).toBeGreaterThanOrEqual(letters);
    },
  );

  it(
    'strokes highlighter swipes at width 16 as centrelines, each within the bound',
    { timeout: 60_000 },
    () => {
      expect(acceptedWithin(TOOL.highlighter, 16, SWIPES).length).toBeGreaterThanOrEqual(38);
      expect(acceptedWithin(TOOL.highlighter, 16, FLAT)).toHaveLength(FLAT.length);
    },
  );

  it(
    'finds no pocket the boundary samples miss, on a grid over loops, a hook, words and swipes',
    { timeout: 120_000 },
    () => {
      const cases: [StrokeData, number][] = [
        [make(TOOL.fineliner, 2, arc(150, 150, 3, 0, 2.4 * Math.PI, 0.6)), 0.1],
        [make(TOOL.fineliner, 8, arc(150, 150, 10, 0, 2.2 * Math.PI, 1)), 0.1],
        [make(TOOL.fineliner, 4, hook()), 0.1],
        ...WORDS.slice(0, 3).map((raw): [StrokeData, number] => [
          make(TOOL.fineliner, 1.5, raw),
          0.1,
        ]),
        ...SWIPES.slice(0, 2).map((raw): [StrokeData, number] => [
          make(TOOL.highlighter, 16, raw),
          0.25,
        ]),
      ];
      let checked = 0;
      for (const [stroke, g] of cases) {
        const line = strokeCentreline(stroke);
        if (line === null) continue;
        checked++;
        const grid = gridDistance(stroke, line, g);
        // Without a pocket, no grid point lies farther from the other region than the boundary's worst.
        expect(grid).toBeLessThanOrEqual(boundaryDistance(stroke, line) + 1e-9);
        expect(grid).toBeLessThanOrEqual(CENTRELINE_PARITY_PT);
      }
      expect(checked).toBeGreaterThanOrEqual(cases.length - 2);
    },
  );
});

describe('filled outline parity', () => {
  it(
    'keeps every filled outline within its bound: fallbacks, wide and thin strokes, and the other pens',
    { timeout: 120_000 },
    () => {
      const strokes: StrokeData[] = [
        make(
          TOOL.fineliner,
          0.5,
          polyline(
            [
              [50, 50],
              [250, 110],
            ],
            2,
          ),
        ),
        make(TOOL.fineliner, 0.5, corner(90)),
        make(TOOL.fineliner, 1, corner(30)),
        make(TOOL.fineliner, 16, corner(120)),
        make(TOOL.highlighter, 24, FLAT[0] ?? { x: [], y: [] }),
        ...SWIPES.slice(0, 10).flatMap((raw) => [
          make(TOOL.highlighter, 6, raw),
          make(TOOL.highlighter, 24, raw),
        ]),
        ...WORDS.slice(0, 10).flatMap((raw) => [
          make(TOOL.fineliner, 1.5, raw),
          make(TOOL.fineliner, 16, raw),
          make(TOOL.ballpoint, 2, raw),
          make(TOOL.fountain, 2.5, raw),
          make(TOOL.pencil, 2, raw),
        ]),
      ];
      let worst = 0;
      for (const stroke of strokes) worst = Math.max(worst, filledDistance(stroke));
      expect(worst).toBeLessThanOrEqual(FILLED_PARITY_PT);
      // Where a centreline is refused, the fallback is this filled outline.
      expect(centrelineCandidate(make(TOOL.fineliner, 16, corner(120)))).not.toBeNull();
      expect(strokeCentreline(make(TOOL.fineliner, 16, corner(120)))).toBeNull();
    },
  );
});
