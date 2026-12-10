/**
 * Stroked centrelines (B7f): only the constant-width pens get one; a fineliner is stroked at its width with round
 * caps and joins, a highlighter across its chisel with flat caps and round joins; the stroked region stays within
 * `CENTRELINE_PARITY_PT` of the engine's outline everywhere, measured at both ends and at the sharpest turns it takes;
 * where it would not (a turn the engine chamfers, a curved or wavy highlighter), the stroke keeps its filled outline.
 * Dashed and dotted strokes export the dashes and dots the engine draws.
 */
import { describe, expect, it } from 'vitest';
import {
  TOOL,
  outlineStroke,
  type Outline,
  type StrokeData,
  type StrokeStyle,
  type ToolCode,
} from '@/ink';
import { dashOutline, styledOutline } from '@/ink/dash';
// region C6b
import { SHAPE_KIND, loadArrowKit, shapeSamples, type ShapeFit } from '@/ink';
// Test data only: the arrow fit comes from the real arrow module; the export reads the kit through `arrowKit()`.
import { withArrowheads } from '@/ink/shapes/arrow';
// endregion C6b
import {
  CENTRELINE_CHECK_SPACING_PT,
  CENTRELINE_PARITY_PT,
  centrelineCandidate,
  centrelineDistance,
  strokeCentreline,
  type Centreline,
} from './centreline';
import { ContentWriter } from './content';
import { PolygonRegion, StrokeRegion, outlinePolygons, type InkRegion } from './parity';
import { writeOutlinePath } from './paths';
import { exportInk, highlighterGroupContent, writePens } from './strokes';

type Point = readonly [number, number];

/** Samples along the polyline through `corners`, at most `step` pt apart, every corner kept. */
function sampled(corners: readonly Point[], step: number): Point[] {
  const out: Point[] = corners.slice(0, 1);
  for (let i = 1; i < corners.length; i++) {
    const [ax, ay] = corners[i - 1] ?? [0, 0];
    const [bx, by] = corners[i] ?? [0, 0];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

/** The corner of a two-leg turn and its end: 40 pt legs from (100, 200), the second turned by `deg`. */
function turnEnds(deg: number): { readonly corner: Point; readonly end: Point } {
  const a = (deg * Math.PI) / 180;
  return { corner: [140, 200], end: [140 + 40 * Math.cos(a), 200 + 40 * Math.sin(a)] };
}

/** Samples 1.5 pt apart along a two-leg turn (`turnEnds`). */
function turn(deg: number): Point[] {
  const { corner, end } = turnEnds(deg);
  return sampled([[100, 200], corner, end], 1.5);
}

function stroke(
  tool: ToolCode,
  width: number,
  points: readonly Point[],
  style: Partial<StrokeStyle> = {},
): StrokeData {
  return {
    algorithmVersion: 1,
    tool,
    style: {
      color: '#1F1A2EFF',
      width,
      stabiliser: 0,
      dashed: false,
      nibAngle: 'auto',
      ...style,
    },
    samples: {
      x: Float64Array.from(points, (p) => p[0]),
      y: Float64Array.from(points, (p) => p[1]),
      t: Float64Array.from(points, (_, i) => i * 8),
    },
    createdAt: { ms: 1, counter: 0 },
    pressureMode: 'none',
  };
}

function accepted(s: StrokeData): Centreline {
  const line = strokeCentreline(s);
  if (line === null) throw new Error('expected a centreline');
  return line;
}

/** The stroked region of a centreline, as a PDF `S` paints it. */
function region(line: Centreline): StrokeRegion {
  return new StrokeRegion(line.points, line.lineWidth / 2, line.cap === 1 ? 'round' : 'butt');
}

/**
 * The Hausdorff distance (pt) of the engine's outline and the stroked centreline, on boundary samples 0.05 pt apart
 * within `radius` of `at` only (plus half the spacing): how far apart they lie at an end or at a corner.
 */
function distanceNear(s: StrokeData, line: Centreline, at: Point, radius: number): number {
  const engine = new PolygonRegion(outlinePolygons(outlineStroke(s)));
  const stroked = region(line);
  let worst = 0;
  let seen = 0;
  const towards =
    (other: InkRegion) =>
    (x: number, y: number): boolean => {
      if (Math.hypot(x - at[0], y - at[1]) <= radius) {
        seen++;
        worst = Math.max(worst, other.distance(x, y));
      }
      return true;
    };
  engine.boundary(0.05, towards(stroked));
  stroked.boundary(0.05, towards(engine));
  expect(seen).toBeGreaterThan(50);
  return worst + 0.025;
}

/** The whole distance, on boundary samples 0.05 pt apart (plus half the spacing). */
function distance(s: StrokeData, line: Centreline): number {
  return centrelineDistance(s, line, 0.05) + 0.025;
}

/** The engine outline's extent along the unit direction (ux, uy), measured from `origin`. */
function extent(s: StrokeData, ux: number, uy: number, origin: Point): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const poly of outlinePolygons(outlineStroke(s))) {
    for (let i = 0; i + 1 < poly.length; i += 2) {
      const p = ((poly[i] ?? 0) - origin[0]) * ux + ((poly[i + 1] ?? 0) - origin[1]) * uy;
      lo = Math.min(lo, p);
      hi = Math.max(hi, p);
    }
  }
  return [lo, hi];
}

const PAGE = { tone: 'light', darkPaperHex: '#222129' } as const;

/** The page content `writePens` writes for the strokes (highlighters left out). */
function pens(strokes: readonly StrokeData[]): string {
  const w = new ContentWriter();
  writePens(w, strokes, PAGE, 'asShown', { alpha: () => '/A1' });
  return new TextDecoder().decode(w.bytes());
}

/**
 * The pen content of one stroke filled with the engine's `styledOutline` (C6): the production outline and path
 * writer on one `ContentWriter`, wrapped in the gs, rg and f operators `writePens` uses for a filled outline.
 */
function styled(s: StrokeData): string {
  const w = new ContentWriter();
  const parts: string[] = [];
  writeOutlinePath(styledOutline(s), parts, { bodyOnly: true });
  w.gs('/A1');
  w.fill(exportInk(s, PAGE.tone, PAGE.darkPaperHex, 'asShown').rgb);
  for (const p of parts) w.op(p);
  w.op('f');
  return new TextDecoder().decode(w.bytes());
}

/** The highlighter group's content for the strokes ('' when there is none). */
function group(strokes: readonly StrokeData[]): string {
  const bytes = highlighterGroupContent(strokes, PAGE, 'asShown');
  return bytes === null ? '' : new TextDecoder().decode(bytes);
}

function count(text: string, pattern: RegExp): number {
  return [...text.matchAll(pattern)].length;
}

const STRAIGHT = sampled(
  [
    [50, 50],
    [250, 110],
  ],
  2,
);

const FLAT = sampled(
  [
    [100, 300],
    [200, 300],
  ],
  2,
);

describe('centrelineCandidate', () => {
  it('gives only the constant-width pens a centreline: the fineliner and the highlighter', () => {
    expect(centrelineCandidate(stroke(TOOL.fineliner, 2, STRAIGHT))).not.toBeNull();
    expect(centrelineCandidate(stroke(TOOL.highlighter, 16, STRAIGHT))).not.toBeNull();
    for (const tool of [TOOL.ballpoint, TOOL.fountain, TOOL.pencil, TOOL.tape]) {
      expect(centrelineCandidate(stroke(tool, 2, STRAIGHT))).toBeNull();
    }
  });

  it('leaves dots, strokes shorter than a coordinate step and short highlighter strokes to their outlines', () => {
    const dots = [
      stroke(TOOL.fineliner, 2, [[100, 100]]),
      stroke(TOOL.fineliner, 2, [
        [100, 100],
        [100, 100],
      ]),
      // Both ends round to the same 0.1 pt coordinate.
      stroke(TOOL.fineliner, 2, [
        [100, 100],
        [100.04, 100],
      ]),
      // Shorter than its width (the highlighter's short range): the tap's chisel ends.
      stroke(
        TOOL.highlighter,
        16,
        sampled(
          [
            [100, 300],
            [105, 300],
          ],
          1,
        ),
      ),
    ];
    for (const dot of dots) expect(centrelineCandidate(dot)).toBeNull();
    // A tiny stroke that does reach a second coordinate is a short line.
    expect(
      centrelineCandidate(
        stroke(TOOL.fineliner, 2, [
          [100, 100],
          [100.2, 100],
        ]),
      )?.points,
    ).toEqual(Float64Array.of(100, 100, 100.2, 100));
    // They still draw, as their filled outlines.
    const fineliners = dots.filter((d) => d.tool === TOOL.fineliner);
    expect(count(pens(fineliners), /^f$/gm)).toBe(fineliners.length);
    expect(count(group(dots), /^f$/gm)).toBe(1);
    expect(pens(dots)).not.toMatch(/^S$/m);
    expect(group(dots)).not.toMatch(/^S$/m);
  });
});

describe('strokeCentreline', () => {
  it('strokes a straight fineliner at its width with round caps and joins, its ends where the engine’s caps end', () => {
    const s = stroke(TOOL.fineliner, 4, STRAIGHT);
    const line = accepted(s);
    expect(line.lineWidth).toBe(4);
    expect(line.cap).toBe(1);
    // A straight line simplifies to its two ends.
    expect(line.points).toEqual(Float64Array.of(50, 50, 250, 110));
    expect(line.parts).toEqual(['50 50 m', '250 110 l']);

    // The engine's round caps reach the half-width (2 pt) beyond both ends, as `1 J` does.
    const length = Math.hypot(200, 60);
    const [back, ahead] = extent(s, 200 / length, 60 / length, [50, 50]);
    expect(Math.abs(back + 2)).toBeLessThan(0.05);
    expect(Math.abs(ahead - length - 2)).toBeLessThan(0.05);
    const [left, right] = extent(s, -60 / length, 200 / length, [50, 50]);
    expect(Math.abs(left + 2)).toBeLessThan(0.01);
    expect(Math.abs(right - 2)).toBeLessThan(0.01);
    expect(distance(s, line)).toBeLessThan(0.1);
    expect(distanceNear(s, line, [50, 50], 4)).toBeLessThan(0.1);
    expect(distanceNear(s, line, [250, 110], 4)).toBeLessThan(0.1);

    const content = pens([s]);
    expect(content).toMatch(/^4 w$/m);
    expect(content).toMatch(/^1 J$/m);
    expect(content).toMatch(/^1 j$/m);
    expect(content).toMatch(/^50 50 m\n250 110 l\nS$/m);
    expect(content).not.toMatch(/^f$/m);
  });

  it('strokes a curved fineliner as a few smooth cubics within the bound', () => {
    // A half circle of radius 20, sampled about 1.5 pt apart: the engine draws it smooth, and so does the PDF.
    const arc = Array.from({ length: 43 }, (_, i): Point => {
      const a = Math.PI * (i / 42);
      return [200 + 20 * Math.cos(a), 200 - 20 * Math.sin(a)];
    });
    const s = stroke(TOOL.fineliner, 1.5, arc);
    const line = accepted(s);
    expect(line.parts[0]).toBe('220 200 m');
    expect(line.parts.at(-1)).toMatch(/ 180 200 c$/);
    expect(line.parts.slice(1).every((part) => part.endsWith(' c'))).toBe(true);
    expect(line.parts.length).toBeLessThanOrEqual(4);
    expect(distance(s, line)).toBeLessThanOrEqual(CENTRELINE_PARITY_PT);
    expect(pens([s])).toMatch(/^1\.5 w\n1 J\n1 j\n220 200 m\n.+ c\n/m);
  });

  it('strokes a flat highlighter across its chisel with flat caps and round joins, inside the group', () => {
    const s = stroke(TOOL.highlighter, 16, FLAT, { color: '#FFE066FF' });
    const line = accepted(s);
    expect(line.lineWidth).toBe(16);
    expect(line.cap).toBe(0);
    // The flat caps face the first and the last kept segment, which the engine's centre runs along to its middle:
    // those half segments stay whole, written at 0.01 pt.
    expect(line.points).toEqual(Float64Array.of(100, 300, 101, 300, 199, 300, 200, 300));
    expect(line.parts).toEqual(['100 300 m', '101 300 l', '199 300 l', '200 300 l']);
    // The engine's flat caps sit at the end points, as `0 J` does; the chisel reaches about 8 pt either side.
    const [start, end] = extent(s, 1, 0, [0, 0]);
    expect(start).toBeCloseTo(100, 3);
    expect(end).toBeCloseTo(200, 3);
    const [top, bottom] = extent(s, 0, 1, [0, 300]);
    expect(Math.abs(top + 8)).toBeLessThan(0.1);
    expect(Math.abs(bottom - 8)).toBeLessThan(0.1);
    expect(distance(s, line)).toBeLessThan(0.15);
    expect(distanceNear(s, line, [100, 300], 10)).toBeLessThan(0.15);
    expect(distanceNear(s, line, [200, 300], 10)).toBeLessThan(0.15);

    const content = group([s]);
    expect(content).toMatch(/^16 w$/m);
    expect(content).toMatch(/^1 j$/m);
    expect(content).toMatch(/ l\nS$/m);
    // Flat caps are the default (`0 J`), so no cap is written.
    expect(content).not.toMatch(/ J$/m);
    expect(content).not.toMatch(/^f$/m);
    // The pens leave highlighters to the group.
    expect(pens([s])).toBe('');
  });

  it.each([
    [170, 1.5],
    [170, 4],
    [170, 16],
    [150, 1.5],
    [150, 4],
    [120, 1.5],
    [90, 0.5],
  ])(
    'keeps a fineliner turning %s° at width %s within the bound, at both ends and at the corner',
    (deg, width) => {
      const s = stroke(TOOL.fineliner, width, turn(deg));
      const line = accepted(s);
      const { corner, end } = turnEnds(deg);
      const near = Math.max(4, 2 * width);
      expect(distance(s, line)).toBeLessThanOrEqual(CENTRELINE_PARITY_PT);
      expect(distanceNear(s, line, [100, 200], near)).toBeLessThanOrEqual(CENTRELINE_PARITY_PT);
      expect(distanceNear(s, line, corner, near)).toBeLessThanOrEqual(CENTRELINE_PARITY_PT);
      expect(distanceNear(s, line, end, near)).toBeLessThanOrEqual(CENTRELINE_PARITY_PT);
    },
  );

  it.each([
    [3, 16],
    [10, 16],
    [-10, 16],
    [10, 10],
    [20, 6],
  ])(
    'keeps a highlighter turning %s° at width %s within the bound, at both ends and at the corner',
    (deg, width) => {
      const s = stroke(TOOL.highlighter, width, turn(deg));
      const line = accepted(s);
      expect(line.cap).toBe(0);
      const { corner, end } = turnEnds(deg);
      expect(distance(s, line)).toBeLessThanOrEqual(CENTRELINE_PARITY_PT);
      expect(distanceNear(s, line, [100, 200], 10)).toBeLessThanOrEqual(CENTRELINE_PARITY_PT);
      expect(distanceNear(s, line, corner, 10)).toBeLessThanOrEqual(CENTRELINE_PARITY_PT);
      expect(distanceNear(s, line, end, 10)).toBeLessThanOrEqual(CENTRELINE_PARITY_PT);
    },
  );

  it('accepts the centreline of a thin right angle, whose chamfer is within the check (HF4a)', () => {
    // Since HF4a the engine offsets a right angle's outline along the bisector of the turn, so its chamfer is smaller
    // than before (about 0.34 pt from the round join at 1.5 pt, was 0.44 pt): within the check, so it exports as a line.
    const s = stroke(TOOL.fineliner, 1.5, turn(90));
    const line = accepted(s);
    const allowed = CENTRELINE_PARITY_PT - CENTRELINE_CHECK_SPACING_PT / 2;
    expect(distanceNear(s, line, turnEnds(90).corner, 4)).toBeLessThanOrEqual(allowed);
    expect(distanceNear(s, line, [100, 200], 4)).toBeLessThan(0.1);
  });

  it('keeps the filled outline where the engine chamfers a turn wider than the bound allows', () => {
    // The engine caps only turns of more than 90°: it chamfers the outside of a right angle, which the round join of a
    // stroked centreline overshoots by more than the bound at 4 pt (about 0.58 pt since HF4a's bisector offset, was
    // 1.05 pt). At 3 pt the overshoot is about 0.47 pt since HF4a (was 0.86 pt), no longer over the bound, so 3 pt left
    // this list, and 1.5 pt has its own test above.
    for (const width of [4]) {
      const s = stroke(TOOL.fineliner, width, turn(90));
      const candidate = centrelineCandidate(s);
      expect(candidate).not.toBeNull();
      if (candidate === null) continue;
      const allowed =
        width < 3 ? CENTRELINE_PARITY_PT - CENTRELINE_CHECK_SPACING_PT / 2 : CENTRELINE_PARITY_PT;
      expect(distanceNear(s, candidate, turnEnds(90).corner, 4)).toBeGreaterThan(allowed);
      expect(distanceNear(s, candidate, [100, 200], 4)).toBeLessThan(0.1);
      expect(strokeCentreline(s)).toBeNull();
      const content = pens([s]);
      expect(count(content, /^f$/gm)).toBe(1);
      expect(content).not.toMatch(/^S$/m);
    }
  });

  it('keeps the filled outline of curved, turning and wavy steep highlighter strokes', () => {
    const arc = Array.from({ length: 49 }, (_, i): Point => {
      const a = Math.PI + (Math.PI / 2) * (i / 48);
      return [200 + 60 * Math.cos(a), 300 + 60 * Math.sin(a)];
    });
    const corner = sampled(
      [
        [100, 300],
        [200, 300],
        [200, 400],
      ],
      2,
    );
    const wavy = Array.from({ length: 41 }, (_, i): Point => {
      const s = i / 40;
      return [100 + 3 * Math.sin(4 * Math.PI * s), 300 + 100 * s];
    });
    // The chisel's half-width follows the direction: a turn of 20° at width 16 (30° at width 6) changes it too much.
    const strokes = [
      ...[arc, corner, wavy, turn(20)].map((points) => stroke(TOOL.highlighter, 16, points)),
      stroke(TOOL.highlighter, 6, turn(30)),
    ];
    for (const s of strokes) {
      const candidate = centrelineCandidate(s);
      expect(candidate).not.toBeNull();
      if (candidate !== null) expect(distance(s, candidate)).toBeGreaterThan(CENTRELINE_PARITY_PT);
      expect(strokeCentreline(s)).toBeNull();
    }
    const content = group(strokes);
    expect(count(content, /^f$/gm)).toBe(strokes.length);
    expect(content).not.toMatch(/^S$/m);

    // A straight steep or diagonal highlighter keeps one half-width, so it is stroked.
    for (const end of [
      [100, 400],
      [170, 370],
    ] as const) {
      const s = stroke(TOOL.highlighter, 16, sampled([[100, 300], end], 2));
      expect(distance(s, accepted(s))).toBeLessThan(0.15);
    }
  });

  it('keeps the filled outline when the engine draws nothing to compare with', () => {
    const empty: Outline = { points: new Float64Array(0), contours: new Uint32Array(0) };
    const s = stroke(TOOL.fineliner, 2, STRAIGHT);
    expect(strokeCentreline(s, empty)).toBeNull();
    expect(strokeCentreline(s, outlineStroke(s))).toEqual(strokeCentreline(s));
  });
});

describe('dashed and dotted strokes', () => {
  it('export the dashes and dots the engine draws', () => {
    for (const [tool, width] of [
      [TOOL.fineliner, 1.5],
      [TOOL.ballpoint, 2],
    ] as const) {
      const solid = pens([stroke(tool, width, turn(150))]);
      expect(pens([stroke(tool, width, turn(150), { dashed: true })])).toBe(
        styled(stroke(tool, width, turn(150), { dashed: true })),
      );
      expect(pens([stroke(tool, width, turn(150), { dashed: true })])).not.toBe(solid);
      expect(
        count(pens([stroke(tool, width, turn(150), { dashed: true })]), / m$/gm),
      ).toBeGreaterThan(1);
      expect(pens([stroke(tool, width, turn(150), { dotted: true })])).toBe(
        styled(stroke(tool, width, turn(150), { dotted: true })),
      );
      expect(pens([stroke(tool, width, turn(150), { dotted: true })])).not.toBe(solid);
      expect(
        count(pens([stroke(tool, width, turn(150), { dotted: true })]), / m$/gm),
      ).toBeGreaterThan(1);
      expect(solid).not.toMatch(/ d$/m);
    }
    const flat = group([stroke(TOOL.highlighter, 16, FLAT)]);
    expect(group([stroke(TOOL.highlighter, 16, FLAT, { dashed: true })])).toBe(flat);
    expect(flat).not.toMatch(/ d$/m);
  });
});

// region C6b
describe('dashed and dotted arrows (C6b T14m)', () => {
  it('export each head whole, as the engine draws it once the arrow kit is in', async () => {
    expect(await loadArrowKit()).not.toBeNull();
    const shaft: ShapeFit = { kind: SHAPE_KIND.line, params: [100, 300, 400, 300] };
    for (const look of [{ dashed: true }, { dotted: true }] as const) {
      const raw = stroke(
        TOOL.ballpoint,
        2.5,
        sampled(
          [
            [100, 300],
            [400, 300],
          ],
          2,
        ),
        look,
      );
      const s = shapeSamples(withArrowheads(shaft, { start: true, end: true }, 2.5), raw);
      expect(s).not.toBeNull();
      if (s === null) continue;
      const out = pens([s]);
      expect(out).toBe(styled(s));
      // One sub-path per head instead of the dashes and dots the heads had.
      expect(count(out, / m$/gm)).toBe(styledOutline(s).contours.length);
      expect(count(out, / m$/gm)).toBeLessThan(dashOutline(s).contours.length);
    }
  });
});
// endregion C6b
