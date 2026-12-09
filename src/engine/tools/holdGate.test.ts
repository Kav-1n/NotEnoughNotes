import { describe, expect, it } from 'vitest';
import { SHAPE_KIND, type PointColumns, type ShapeFit, type ShapeKind } from '@/ink';
import {
  HOLD_SNAP_GATE,
  closedExtent,
  holdSnapAllowed,
  nearlyStraight,
  strokeStraightness,
} from './holdGate';

const ZOOMS = [0.5, 1, 1.79, 2.5];

function fit(kind: ShapeKind, params: number[]): ShapeFit {
  return { kind, params: Object.freeze(params) };
}

function cols(pts: readonly (readonly [number, number])[]): PointColumns {
  return { x: pts.map((p) => p[0]), y: pts.map((p) => p[1]) };
}

/** `n + 1` points from (x0, y0) to (x1, y1). */
function segment(x0: number, y0: number, x1: number, y1: number, n = 40): [number, number][] {
  return Array.from({ length: n + 1 }, (_, i) => [
    x0 + ((x1 - x0) * i) / n,
    y0 + ((y1 - y0) * i) / n,
  ]);
}

/** A polyline through `vs`, `n` points per segment, scaled by `s`. */
function poly(vs: readonly (readonly [number, number])[], s = 1, n = 20): PointColumns {
  const out: [number, number][] = [];
  for (let i = 1; i < vs.length; i++) {
    const a = vs[i - 1] ?? [0, 0];
    const b = vs[i] ?? [0, 0];
    const part = segment(a[0] * s, a[1] * s, b[0] * s, b[1] * s, n);
    out.push(...(i === 1 ? part : part.slice(1)));
  }
  return cols(out);
}

const NO_POINTS: PointColumns = { x: [], y: [] };

describe('HF3 HOLD_SNAP_GATE', () => {
  it('is frozen, with lines and polyline segments above the tallest letter stroke and closed floors in order', () => {
    expect(Object.isFrozen(HOLD_SNAP_GATE)).toBe(true);
    // The tallest letter stroke: a capital at 2 × the 26 px x-height, about 55 px with a 20° slant.
    expect(HOLD_SNAP_GATE.lineMinPx).toBeGreaterThan(55);
    expect(HOLD_SNAP_GATE.lineMinPx).toBeLessThan(80);
    expect(HOLD_SNAP_GATE.polylineMinSegmentPx).toBeGreaterThanOrEqual(HOLD_SNAP_GATE.lineMinPx);
    expect(HOLD_SNAP_GATE.polylineMaxSegments).toBe(3);
    // A capital O or D is 52 px tall; a 70 px circle snaps.
    expect(HOLD_SNAP_GATE.closedMinLongPx).toBeGreaterThan(52);
    expect(HOLD_SNAP_GATE.closedMinLongPx).toBeLessThanOrEqual(70);
    // Above the largest x-height, below the 50 px short side of a box or ellipse around a word.
    expect(HOLD_SNAP_GATE.closedMinShortPx).toBeGreaterThan(26);
    expect(HOLD_SNAP_GATE.closedMinShortPx).toBeLessThan(50);
  });
});

describe('HF3 holdSnapAllowed, shape mode (pens)', () => {
  it('lines snap from lineMinPx on screen, at every zoom', () => {
    const g = HOLD_SNAP_GATE;
    for (const zoom of ZOOMS) {
      const long = fit(SHAPE_KIND.line, [10, 10, 10 + g.lineMinPx / zoom, 10]);
      const short = fit(SHAPE_KIND.line, [10, 10, 10 + (g.lineMinPx - 0.5) / zoom, 10]);
      const diagonal = fit(SHAPE_KIND.line, [0, 0, 80 / zoom / Math.SQRT2, 80 / zoom / Math.SQRT2]);
      expect(holdSnapAllowed(long, NO_POINTS, zoom, 'shape')).toBe(true);
      expect(holdSnapAllowed(short, NO_POINTS, zoom, 'shape')).toBe(false);
      expect(holdSnapAllowed(diagonal, NO_POINTS, zoom, 'shape')).toBe(true);
    }
  });

  it('open polylines snap with at most 3 segments, each at least polylineMinSegmentPx', () => {
    const corner = fit(SHAPE_KIND.polyline, [0, 0, 0, 100, 100, 100]);
    const zig3 = fit(SHAPE_KIND.polyline, [0, 0, 80, 40, 160, 0, 240, 40]);
    const zig4 = fit(SHAPE_KIND.polyline, [0, 0, 80, 40, 160, 0, 240, 40, 320, 0]);
    const shortArm = fit(SHAPE_KIND.polyline, [0, 0, 0, 100, 60, 100]);
    for (const zoom of ZOOMS) {
      const scaled = (f: ShapeFit) =>
        fit(
          f.kind,
          f.params.map((v) => v / zoom),
        );
      expect(holdSnapAllowed(scaled(corner), NO_POINTS, zoom, 'shape')).toBe(true);
      expect(holdSnapAllowed(scaled(zig3), NO_POINTS, zoom, 'shape')).toBe(true);
      expect(holdSnapAllowed(scaled(zig4), NO_POINTS, zoom, 'shape')).toBe(false);
      expect(holdSnapAllowed(scaled(shortArm), NO_POINTS, zoom, 'shape')).toBe(false);
    }
    expect(holdSnapAllowed(fit(SHAPE_KIND.polyline, []), NO_POINTS, 1, 'shape')).toBe(false);
  });

  it('closed shapes need closedMinLongPx by closedMinShortPx on screen, whatever their rotation', () => {
    const cases: [string, ShapeFit, boolean][] = [
      ['100 × 50 rectangle', fit(SHAPE_KIND.rectangle, [100, 100, 100, 50, 0.3]), true],
      ['70 × 70 square', fit(SHAPE_KIND.rectangle, [100, 100, 70, 70, 0]), true],
      ['52 × 40 box (a capital)', fit(SHAPE_KIND.rectangle, [100, 100, 52, 40, 0]), false],
      [
        '120 × 30 box (one line of small letters)',
        fit(SHAPE_KIND.rectangle, [100, 100, 120, 30, 0]),
        false,
      ],
      ['70 px circle', fit(SHAPE_KIND.ellipse, [100, 100, 35, 35, 0]), true],
      ['120 × 50 ellipse', fit(SHAPE_KIND.ellipse, [100, 100, 60, 25, 1.2]), true],
      ['capital O, 39 × 52', fit(SHAPE_KIND.ellipse, [100, 100, 19.5, 26, 0]), false],
      ['triangle, 80 px sides', fit(SHAPE_KIND.triangle, [0, 69.28, 40, 0, 80, 69.28]), true],
      ['triangle, 50 px sides', fit(SHAPE_KIND.triangle, [0, 43.3, 25, 0, 50, 43.3]), false],
      [
        'diamond spanning 70 px (49 px sides)',
        fit(SHAPE_KIND.polygon, [35, 0, 70, 35, 35, 70, 0, 35]),
        false,
      ],
      [
        'diamond spanning 100 px (71 px sides)',
        fit(SHAPE_KIND.polygon, [50, 0, 100, 50, 50, 100, 0, 50]),
        true,
      ],
    ];
    for (const zoom of ZOOMS) {
      for (const [name, f, expected] of cases) {
        const scaled =
          f.kind === SHAPE_KIND.rectangle || f.kind === SHAPE_KIND.ellipse
            ? fit(
                f.kind,
                f.params.map((v, i) => (i < 4 ? v / zoom : v)),
              )
            : fit(
                f.kind,
                f.params.map((v) => v / zoom),
              );
        expect(
          holdSnapAllowed(scaled, NO_POINTS, zoom, 'shape'),
          `${name} at zoom ${String(zoom)}`,
        ).toBe(expected);
      }
    }
  });

  it('a non-finite or non-positive zoom counts as 1, and unknown kinds never snap', () => {
    const line = fit(SHAPE_KIND.line, [0, 0, 70, 0]);
    for (const zoom of [Number.NaN, 0, -2, Number.POSITIVE_INFINITY]) {
      expect(holdSnapAllowed(line, NO_POINTS, zoom, 'shape')).toBe(true);
    }
    expect(holdSnapAllowed(fit(99 as ShapeKind, [0, 0, 500, 500]), NO_POINTS, 1, 'shape')).toBe(
      false,
    );
  });
});

describe('HF3 closedExtent', () => {
  it('gives the long and short side of every closed kind, and null for open kinds', () => {
    expect(closedExtent(fit(SHAPE_KIND.rectangle, [0, 0, -40, 90, 0.7]))).toEqual({
      long: 90,
      short: 40,
    });
    expect(closedExtent(fit(SHAPE_KIND.ellipse, [0, 0, 60, 25, 0]))).toEqual({
      long: 120,
      short: 50,
    });
    const tri = closedExtent(fit(SHAPE_KIND.triangle, [0, 69.28, 40, 0, 80, 69.28]));
    expect(tri?.long).toBeCloseTo(80, 1);
    expect(tri?.short).toBeCloseTo(69.28, 1);
    const diamond = closedExtent(fit(SHAPE_KIND.polygon, [50, 0, 100, 50, 50, 100, 0, 50]));
    expect(diamond?.long).toBeCloseTo(70.71, 1);
    expect(diamond?.short).toBeCloseTo(70.71, 1);
    expect(closedExtent(fit(SHAPE_KIND.line, [0, 0, 100, 0]))).toBeNull();
    expect(closedExtent(fit(SHAPE_KIND.polyline, [0, 0, 100, 0, 100, 100]))).toBeNull();
  });
});

describe('HF3 straight mode (highlighter)', () => {
  const lineFit = (x1: number, y1: number) => fit(SHAPE_KIND.line, [0, 0, x1, y1]);

  it('measures chord, decimated path and deviation on screen', () => {
    const pts = cols(segment(0, 0, 60, 0, 60));
    for (const zoom of ZOOMS) {
      const s = strokeStraightness(
        { x: Array.from(pts.x, (v) => v / zoom), y: Array.from(pts.y, (v) => v / zoom) },
        zoom,
      );
      expect(s.chordPx).toBeCloseTo(60, 6);
      expect(s.pathPx).toBeCloseTo(60, 6);
      expect(s.maxDeviationPx).toBeCloseTo(0, 6);
    }
    expect(strokeStraightness(NO_POINTS, 1)).toEqual({ chordPx: 0, pathPx: 0, maxDeviationPx: 0 });
  });

  it('a rest at the end (points within a pixel) adds no path', () => {
    const rest: [number, number][] = Array.from({ length: 120 }, (_, i) => [
      120 + 0.4 * Math.sin(i),
      0.4 * Math.cos(i * 1.3),
    ]);
    const pts = cols([...segment(0, 0, 120, 0, 60), ...rest]);
    const s = strokeStraightness(pts, 1);
    expect(s.pathPx / s.chordPx).toBeLessThan(1.02);
    expect(nearlyStraight(pts, 1)).toBe(true);
  });

  it('straightens only long, nearly straight strokes', () => {
    const straight = cols(
      segment(0, 0, 120, 0, 120).map(([x, y], i) => [x, y + 0.5 * Math.sin(i * 2.1)] as const),
    );
    const circle = cols(
      Array.from({ length: 73 }, (_, i) => {
        const a = (i / 72) * 2 * Math.PI;
        return [35 + 35 * Math.cos(a), 35 + 35 * Math.sin(a)] as const;
      }),
    );
    const zigzag = poly([
      [0, 0],
      [15, 25],
      [30, 0],
      [45, 25],
      [60, 0],
      [75, 25],
      [90, 0],
      [105, 25],
      [120, 0],
    ]);
    // A hook at the start: chord / path passes, the deviation does not.
    const hook = poly([
      [0, 0],
      [5, 8],
      [100, -40],
    ]);
    const short = cols(segment(0, 0, 56, 0));
    expect(holdSnapAllowed(lineFit(120, 0), straight, 1, 'straight')).toBe(true);
    expect(holdSnapAllowed(lineFit(120, 0), circle, 1, 'straight')).toBe(false);
    expect(holdSnapAllowed(lineFit(120, 0), zigzag, 1, 'straight')).toBe(false);
    expect(holdSnapAllowed(lineFit(100, -40), hook, 1, 'straight')).toBe(false);
    expect(holdSnapAllowed(lineFit(56, 0), short, 1, 'straight')).toBe(false);
    // The same strokes in page pt at another zoom give the same answers.
    const at = (c: PointColumns, z: number): PointColumns => ({
      x: Array.from(c.x, (v) => v / z),
      y: Array.from(c.y, (v) => v / z),
    });
    expect(holdSnapAllowed(lineFit(120 / 2.5, 0), at(straight, 2.5), 2.5, 'straight')).toBe(true);
    expect(holdSnapAllowed(lineFit(120 / 2.5, 0), at(zigzag, 2.5), 2.5, 'straight')).toBe(false);
    // Straight mode accepts only a line fit.
    expect(
      holdSnapAllowed(fit(SHAPE_KIND.ellipse, [0, 0, 60, 60, 0]), straight, 1, 'straight'),
    ).toBe(false);
  });
});
