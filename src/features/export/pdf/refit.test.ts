/**
 * The outline refit (B7g, `writeOutlinePath`): each contour of a filled outline is written again with cubic Béziers as
 * a closed path. Every refit contour lies within ε of the spine it was fitted to and within `OUTLINE_REFIT_PARITY_PT`
 * of the engine's outline, for every pen and shape; the contours the refit does not take (pencil grain holes, a small
 * contour the B7f writer writes in fewer bytes) keep the B7f writer's bytes and winding; the fill stays nonzero; and
 * the same outline gives the same bytes.
 */
import { describe, expect, it } from 'vitest';
import { TOOL, outlineStroke, type Outline, type StrokeData, type ToolCode } from '@/ink';
import { strokeCentreline } from './centreline';
import { ContentWriter } from './content';
import { FIT_FLATNESS_PT } from './fit';
import { PolygonRegion, StrokeRegion, outlinePolygons, regionDistance } from './parity';
import {
  OUTLINE_EPSILON_PT,
  OUTLINE_REFIT_BOUND_PT,
  OUTLINE_REFIT_FLATNESS_PT,
  OUTLINE_REFIT_MIN_VERTICES,
  OUTLINE_REFIT_PARITY_PT,
  OUTLINE_REFIT_SMALL_PT,
  OUTLINE_REFIT_TOLERANCE_PT,
  flattenContour,
  writeOutlinePath,
} from './paths';
import { writePens } from './strokes';

/** Sample spacing (pt) of the distance checks; each adds half of it to what it measures. */
const SPACING_PT = 0.02;

/** The B7f writer's own bound against the engine's outline (`FILLED_PARITY_PT` in inkParity.test.ts). */
const B7F_PARITY_PT = 0.45;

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

/** A line 300 pt long waving 6 pt either side of it five times, in 240 samples, with pressure. */
function wave(): Raw {
  const x: number[] = [];
  const y: number[] = [];
  const p: number[] = [];
  for (let i = 0; i < 240; i++) {
    const s = i / 239;
    x.push(100 + 300 * s);
    y.push(200 + 6 * Math.sin(10 * Math.PI * s));
    p.push(0.3 + 0.4 * Math.sin(Math.PI * s));
  }
  return { x, y, p };
}

/** A written path's contours: its parts from each `m` to its `h`. */
function contoursOf(parts: readonly string[]): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  for (const part of parts) {
    current.push(part);
    if (part === 'h') {
      out.push(current);
      current = [];
    }
  }
  expect(current).toEqual([]);
  return out;
}

/** Contour `c` alone. */
function single(outline: Outline, c: number): Outline {
  const total = outline.points.length / 2;
  const start = outline.contours[c] ?? 0;
  const end = c + 1 < outline.contours.length ? (outline.contours[c + 1] ?? total) : total;
  return { points: outline.points.subarray(2 * start, 2 * end), contours: Uint32Array.of(0) };
}

/** Contour `c` as the B7f writer writes it. */
function b7fParts(outline: Outline, c: number): string[] {
  const parts: string[] = [];
  writeOutlinePath(single(outline, c), parts, { refit: false });
  return parts;
}

/** The outline's path as `writeOutlinePath` writes it. */
function write(outline: Outline, options: { bodyOnly?: boolean; refit?: boolean } = {}): string[] {
  const parts: string[] = [];
  writeOutlinePath(outline, parts, options);
  return parts;
}

/** The bytes `parts` take in a content stream, one operator per line. */
function size(parts: readonly string[]): number {
  return parts.reduce((sum, part) => sum + part.length + 1, 0);
}

/** A written contour flattened (each cubic in 200 steps), closed: its first point again at the end. */
function flattened(parts: readonly string[]): Float64Array {
  const points: number[] = [];
  let x = 0;
  let y = 0;
  for (const part of parts) {
    const fields = part.split(' ');
    const op = fields.pop();
    const v = fields.map(Number);
    if (op === 'm' || op === 'l') {
      x = v[0] ?? 0;
      y = v[1] ?? 0;
      points.push(x, y);
    } else if (op === 'c') {
      const [x1 = 0, y1 = 0, x2 = 0, y2 = 0, x3 = 0, y3 = 0] = v;
      for (let k = 1; k <= 200; k++) {
        const s = k / 200;
        const u = 1 - s;
        points.push(
          u * u * u * x + 3 * u * u * s * x1 + 3 * u * s * s * x2 + s * s * s * x3,
          u * u * u * y + 3 * u * u * s * y1 + 3 * u * s * s * y2 + s * s * s * y3,
        );
      }
      x = x3;
      y = y3;
    } else if (op === 'h') {
      points.push(points[0] ?? 0, points[1] ?? 0);
    } else {
      throw new Error(`unexpected operator in ${part}`);
    }
  }
  return Float64Array.from(points);
}

/** The polyline `p` (x, y pairs) with each of its segments split into steps of at most 0.1 pt. */
function densified(p: Float64Array): Float64Array {
  const out: number[] = [p[0] ?? 0, p[1] ?? 0];
  for (let i = 2; i + 1 < p.length; i += 2) {
    const ax = p[i - 2] ?? 0;
    const ay = p[i - 1] ?? 0;
    const bx = p[i] ?? 0;
    const by = p[i + 1] ?? 0;
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.1));
    for (let k = 1; k <= steps; k++) {
      out.push(ax + ((bx - ax) * k) / steps, ay + ((by - ay) * k) / steps);
    }
  }
  return Float64Array.from(out);
}

/** The lines (`l`) of a written contour, in order, each as its start and end: x0, y0, x1, y1. */
function linesOf(parts: readonly string[]): (readonly [number, number, number, number])[] {
  const out: (readonly [number, number, number, number])[] = [];
  let x = 0;
  let y = 0;
  for (const part of parts) {
    const fields = part.split(' ');
    const op = fields.pop();
    if (op === 'h') continue;
    const v = fields.map(Number);
    const nx = v[v.length - 2] ?? 0;
    const ny = v[v.length - 1] ?? 0;
    if (op === 'l') out.push([x, y, nx, ny]);
    x = nx;
    y = ny;
  }
  return out;
}

/** The polygon `p` (x, y pairs) closed: its first point again at the end. */
function closedRing(p: Float64Array): Float64Array {
  const out = new Float64Array(p.length + 2);
  out.set(p);
  out[p.length] = p[0] ?? 0;
  out[p.length + 1] = p[1] ?? 0;
  return out;
}

/** The Hausdorff distance (pt) of two polylines, on samples `SPACING_PT` apart, plus half the spacing. */
function curveDistance(a: Float64Array, b: Float64Array): number {
  return (
    regionDistance(new StrokeRegion(a, 0, 'round'), new StrokeRegion(b, 0, 'round'), SPACING_PT) +
    SPACING_PT / 2
  );
}

/** The signed area of a closed polygon (x, y pairs, the shoelace formula). */
function signedArea(p: Float64Array): number {
  let sum = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    sum += (p[2 * i] ?? 0) * (p[2 * j + 1] ?? 0) - (p[2 * j] ?? 0) * (p[2 * i + 1] ?? 0);
  }
  return sum / 2;
}

/** How one contour was written. */
interface Written {
  /** Refit, rather than the B7f writer's bytes. */
  readonly refit: boolean;
  /** Its bytes, and the B7f writer's for it. */
  readonly bytes: number;
  readonly b7f: number;
  /** Its vertices' box diagonal (pt). */
  readonly diagonal: number;
}

/**
 * Writes the outline and reports each contour, checking it on the way: a refit contour lies within ε (and the
 * flattening) of its spine both ways, within `OUTLINE_REFIT_BOUND_PT` (and the measuring) of the engine's outline both
 * ways, and so within `OUTLINE_REFIT_PARITY_PT`; any other contour is the B7f writer's bytes, within that writer's own
 * bound.
 */
function written(outline: Outline, bodyOnly = false): Written[] {
  const contours = contoursOf(write(outline, { bodyOnly }));
  const count =
    bodyOnly && outline.bodyContours !== undefined ? outline.bodyContours : outline.contours.length;
  expect(contours).toHaveLength(count);
  return contours.map((contour, c) => {
    const alone = single(outline, c);
    const b7f = b7fParts(outline, c);
    const refit = contour.join('\n') !== b7f.join('\n');
    const curve = flattened(contour);
    const engine = closedRing(outlinePolygons(alone, 0.01)[0] ?? new Float64Array(0));
    const parity = curveDistance(engine, curve);
    if (refit) {
      const spine = closedRing(
        flattenContour(alone.points, 0, alone.points.length / 2, OUTLINE_REFIT_FLATNESS_PT),
      );
      expect(curveDistance(spine, curve)).toBeLessThanOrEqual(
        OUTLINE_EPSILON_PT + FIT_FLATNESS_PT + SPACING_PT,
      );
      // The engine's path flattened within 0.01 pt, and the measuring.
      expect(parity).toBeLessThanOrEqual(OUTLINE_REFIT_BOUND_PT + 0.01 + SPACING_PT);
      expect(parity).toBeLessThanOrEqual(OUTLINE_REFIT_PARITY_PT);
    } else {
      expect(parity).toBeLessThanOrEqual(B7F_PARITY_PT);
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < alone.points.length; i += 2) {
      minX = Math.min(minX, alone.points[i] ?? 0);
      maxX = Math.max(maxX, alone.points[i] ?? 0);
      minY = Math.min(minY, alone.points[i + 1] ?? 0);
      maxY = Math.max(maxY, alone.points[i + 1] ?? 0);
    }
    return {
      refit,
      bytes: size(contour),
      b7f: size(b7f),
      diagonal: Math.hypot(maxX - minX, maxY - minY),
    };
  });
}

const corpus = mulberry32(7);
const WORDS = Array.from({ length: 24 }, () =>
  word(corpus, 48, 2 + Math.floor(corpus() * 3), 14 + corpus() * 8, 7 + corpus() * 5),
);
const SELF_CROSSING = arc(150, 150, 10, 0, 2.2 * Math.PI, 1);

/** Shapes and pens, each written with every contour refit. */
const SHAPES: readonly (readonly [string, StrokeData])[] = [
  ['a dot', make(TOOL.ballpoint, 1, { x: [100], y: [100] })],
  ['a wide dot', make(TOOL.ballpoint, 12, { x: [100], y: [100] })],
  ['two points', make(TOOL.ballpoint, 1, { x: [100, 130], y: [100, 100] })],
  ['coincident points', make(TOOL.ballpoint, 3, { x: [100, 100, 100], y: [100, 100, 100] })],
  ['a sharp V (160°)', make(TOOL.ballpoint, 2, corner(160))],
  ['a sharper V (175°)', make(TOOL.ballpoint, 2, corner(175))],
  [
    'a backtrack',
    make(
      TOOL.ballpoint,
      2,
      polyline(
        [
          [100, 200],
          [160, 200],
          [120, 200.5],
        ],
        1,
      ),
    ),
  ],
  ['small loops', make(TOOL.ballpoint, 1.5, arc(150, 150, 3, 0, 2.4 * Math.PI, 0.6))],
  ['a closed loop', make(TOOL.ballpoint, 2, arc(150, 150, 10, 0, 2 * Math.PI, 1))],
  ['a long wavy line', make(TOOL.ballpoint, 2, wave())],
  ['the ballpoint’s swell (a word with pressure)', make(TOOL.ballpoint, 2, WORDS[0] ?? wave())],
  ['the fountain nib at a V', make(TOOL.fountain, 2.5, corner(160))],
  ['the fountain nib (a word)', make(TOOL.fountain, 2.5, WORDS[1] ?? wave())],
  ['the pencil body (a loop)', make(TOOL.pencil, 2, arc(150, 150, 10, 0, 2.2 * Math.PI, 1))],
  ['the pencil body (a word)', make(TOOL.pencil, 2, WORDS[2] ?? wave())],
];

describe('writeOutlinePath with the refit (B7g)', () => {
  it('holds its bound to the sum it is made of, inside the parity bound', () => {
    expect(OUTLINE_REFIT_BOUND_PT).toBeCloseTo(
      OUTLINE_EPSILON_PT + OUTLINE_REFIT_FLATNESS_PT + FIT_FLATNESS_PT,
      12,
    );
    expect(OUTLINE_REFIT_BOUND_PT).toBeLessThanOrEqual(OUTLINE_REFIT_PARITY_PT);
  });

  it('keeps the refit’s tolerance at 0.2 pt, not the 0.3 pt reserve, and no looser than ε', () => {
    // No bound or size guard notices a looser tolerance: the fitter clamps it to ε, and a looser fit only saves bytes.
    // Taking the 0.3 pt reserve is the coordinator's decision, so it has to change this pin.
    expect(OUTLINE_REFIT_TOLERANCE_PT).toBe(0.2);
    expect(OUTLINE_REFIT_TOLERANCE_PT).toBeLessThanOrEqual(OUTLINE_EPSILON_PT);
  });

  it.each(SHAPES)(
    'refits %s within ε of its spine and the parity bound of the engine, in fewer bytes',
    { timeout: 30_000 },
    (_name, stroke) => {
      const report = written(outlineStroke(stroke), true);
      expect(report.length).toBeGreaterThanOrEqual(1);
      expect(report.every((contour) => contour.refit)).toBe(true);
      const bytes = report.reduce((sum, contour) => sum + contour.bytes, 0);
      const b7f = report.reduce((sum, contour) => sum + contour.b7f, 0);
      expect(bytes).toBeLessThan(b7f);
    },
  );

  it.each([
    ['fineliner', TOOL.fineliner],
    ['highlighter', TOOL.highlighter],
  ] as const)(
    'refits the %s’s fallback, a wide stroke turning 120° that keeps its filled outline',
    { timeout: 30_000 },
    (_name, tool) => {
      const stroke = make(tool, 16, corner(120));
      expect(strokeCentreline(stroke)).toBeNull();
      const report = written(outlineStroke(stroke));
      expect(report).toHaveLength(1);
      expect(report[0]?.refit).toBe(true);
      expect(report[0]?.bytes).toBeLessThan(report[0]?.b7f ?? 0);
    },
  );

  it(
    'keeps the pencil’s grain holes byte for byte, wound against the body',
    { timeout: 30_000 },
    () => {
      const outline = outlineStroke(
        make(
          TOOL.pencil,
          4,
          polyline(
            [
              [100, 200],
              [200, 210],
            ],
            1,
          ),
        ),
      );
      const body = outline.bodyContours ?? outline.contours.length;
      expect(body).toBe(1);
      expect(outline.contours.length).toBeGreaterThan(body + 2);
      const report = written(outline);
      expect(report[0]?.refit).toBe(true);
      const contours = contoursOf(write(outline));
      const bodyArea = signedArea(flattened(contours[0] ?? []));
      for (let c = body; c < outline.contours.length; c++) {
        expect(single(outline, c).points.length / 2).toBeLessThan(OUTLINE_REFIT_MIN_VERTICES);
        expect(report[c]?.refit).toBe(false);
        expect(contours[c]).toEqual(b7fParts(outline, c));
        expect(Math.sign(signedArea(flattened(contours[c] ?? [])))).toBe(-Math.sign(bodyArea));
      }
      // Without the grain only the body is written.
      expect(write(outline, { bodyOnly: true })).toEqual(contours[0]);
    },
  );

  it(
    'fills a self-crossing stroke by the nonzero rule as the engine does',
    { timeout: 30_000 },
    () => {
      const stroke = make(TOOL.ballpoint, 3, SELF_CROSSING);
      const outline = outlineStroke(stroke);
      written(outline);
      const parts = write(outline);
      const engineRings = outlinePolygons(outline);
      const engine = new PolygonRegion(engineRings);
      const fill = new PolygonRegion(contoursOf(parts).map(flattened));
      const edges = engineRings.map((ring) => new StrokeRegion(closedRing(ring), 0, 'round'));
      let compared = 0;
      let twice = 0;
      for (let x = 136; x <= 164; x += 0.25) {
        for (let y = 136; y <= 164; y += 0.25) {
          // Points nearer an edge than the bound may lie on either side of the written one.
          if (Math.min(...edges.map((edge) => edge.distance(x, y))) <= B7F_PARITY_PT) continue;
          const winding = engine.winding(x, y);
          expect(fill.winding(x, y)).toBe(winding);
          compared++;
          if (Math.abs(winding) >= 2) twice++;
        }
      }
      // The even-odd rule would leave a hole where the stroke crosses itself.
      expect(compared).toBeGreaterThan(1000);
      expect(twice).toBeGreaterThan(20);
      const w = new ContentWriter();
      writePens(w, [stroke], { tone: 'light', darkPaperHex: '#222129' }, 'asShown', {
        alpha: () => '/A1',
      });
      const content = new TextDecoder().decode(w.bytes());
      expect(content).toMatch(/^f$/m);
      expect(content).not.toContain('f*');
    },
  );

  it.each([30, 8])(
    'writes each side of a %s pt ballpoint dash as one line on the engine’s edge, not a bowed lens',
    { timeout: 30_000 },
    (len) => {
      const outline = outlineStroke(
        make(
          TOOL.ballpoint,
          1,
          polyline(
            [
              [100, 200],
              [100 + len, 200],
            ],
            2,
          ),
        ),
      );
      const report = written(outline, true);
      expect(report).toHaveLength(1);
      expect(report[0]?.refit).toBe(true);
      // The engine's edges along the dash, clear of its round caps: a stroke 0.8 pt wide.
      const engine = outlinePolygons(single(outline, 0), 0.01)[0] ?? new Float64Array(0);
      let top = -Infinity;
      let bottom = Infinity;
      for (let i = 0; i + 1 < engine.length; i += 2) {
        const x = engine[i] ?? 0;
        if (x < 101 || x > 99 + len) continue;
        top = Math.max(top, engine[i + 1] ?? 0);
        bottom = Math.min(bottom, engine[i + 1] ?? 0);
      }
      expect(top - bottom).toBeCloseTo(0.8, 2);
      const contour = contoursOf(write(outline, { bodyOnly: true }))[0] ?? [];
      // Each side is lines along its edge, all but the last point or so where it meets a cap. (A corner the fitter
      // finds where the side meets the starting cap may split that side's line in two.)
      const lines = linesOf(contour);
      for (const edge of [top, bottom]) {
        const along = lines
          .filter(([, y0, , y1]) => Math.abs(y0 - edge) <= 0.05 && Math.abs(y1 - edge) <= 0.05)
          .reduce((sum, [x0, , x1]) => sum + Math.abs(x1 - x0), 0);
        expect(along).toBeGreaterThanOrEqual(len - 1);
      }
      // Before the straight runs a cubic from a cap onto a side dipped about 0.19 pt into the dash. (The engine's outline
      // goes once round a dot of radius 0.4 at the dash's end, so the check stops short of that.)
      const points = densified(flattened(contour));
      let checked = 0;
      for (let i = 0; i + 1 < points.length; i += 2) {
        const x = points[i] ?? 0;
        const y = points[i + 1] ?? 0;
        if (x < 100 || x > 99.5 + len) continue;
        expect(Math.min(Math.abs(y - top), Math.abs(y - bottom))).toBeLessThanOrEqual(0.05 + 1e-9);
        checked++;
      }
      expect(checked).toBeGreaterThanOrEqual(15 * len);
    },
  );

  it('gives the same bytes every time, whatever it wrote before', () => {
    const outline = outlineStroke(make(TOOL.ballpoint, 2, WORDS[3] ?? wave()));
    const first = write(outline);
    // A larger outline and a pencil with its grain grow and reuse the fitter's scratch arrays in between.
    write(outlineStroke(make(TOOL.fineliner, 16, wave())));
    write(outlineStroke(make(TOOL.pencil, 4, WORDS[4] ?? wave())));
    expect(write(outline)).toEqual(first);
    const copy: Outline = {
      points: Float64Array.from(outline.points),
      contours: Uint32Array.from(outline.contours),
    };
    expect(write(copy)).toEqual(first);
  });

  it('writes a contour the fitter cannot take as the B7f writer does', () => {
    // Six vertices at one point: nothing for the fitter to write.
    const outline: Outline = { points: new Float64Array(12).fill(10), contours: Uint32Array.of(0) };
    const parts = write(outline);
    expect(parts.length).toBeGreaterThan(0);
    expect(parts).toEqual(b7fParts(outline, 0));
  });

  it(
    'keeps the shorter writing of a small contour, and refits every larger one',
    { timeout: 60_000 },
    () => {
      let small = 0;
      let large = 0;
      let shorter = 0;
      for (const [tool, width] of [
        [TOOL.ballpoint, 1],
        [TOOL.ballpoint, 3],
        [TOOL.fountain, 2.5],
        [TOOL.pencil, 0.5],
        [TOOL.pencil, 2],
        [TOOL.highlighter, 6],
      ] as const) {
        for (const len of [2, 4, 8, 12, 16, 24]) {
          for (const raw of [
            polyline(
              [
                [100, 200],
                [100 + len, 200],
              ],
              1,
            ),
            arc(100, 200, len / 2, 0, Math.PI, 1),
            corner(160),
          ]) {
            for (const contour of written(outlineStroke(make(tool, width, raw)), true)) {
              if (contour.diagonal < OUTLINE_REFIT_SMALL_PT) {
                small++;
                expect(contour.bytes).toBeLessThanOrEqual(contour.b7f);
                if (contour.refit) shorter++;
              } else {
                large++;
                expect(contour.refit).toBe(true);
              }
            }
          }
        }
      }
      expect(small).toBeGreaterThanOrEqual(40);
      expect(large).toBeGreaterThanOrEqual(60);
      // The refit writes most small contours shorter too, and the rule keeps the B7f writer only where it wins.
      expect(shorter).toBeGreaterThan(small / 2);
      expect(shorter).toBeLessThan(small);
    },
  );

  it.each([
    // Pen, tool, width, and the largest share of the B7f writer's bytes. Measured with HF4a's outlines (2026-12-10):
    // 0.727, 0.697, 0.716, 0.568, 0.600; before them (B7g): 0.646, 0.593, 0.652, 0.582, 0.619. HF4a's round caps at
    // sharp reversals and closer points on thin pens cost the refit more than the B7f writer.
    ['ballpoint', TOOL.ballpoint, 2, 0.75],
    ['fountain', TOOL.fountain, 2.5, 0.72],
    ['pencil body', TOOL.pencil, 2, 0.74],
    ['fineliner', TOOL.fineliner, 16, 0.61],
    ['highlighter', TOOL.highlighter, 16, 0.65],
  ] as const)(
    'writes a corpus of words with the %s in fewer bytes than the B7f writer',
    { timeout: 30_000 },
    (_name, tool, width, ratio) => {
      let refit = 0;
      let b7f = 0;
      for (const raw of WORDS) {
        const outline = outlineStroke(make(tool, width, raw));
        refit += size(write(outline, { bodyOnly: true }));
        b7f += size(write(outline, { bodyOnly: true, refit: false }));
      }
      expect(refit).toBeLessThanOrEqual(ratio * b7f);
    },
  );
});
