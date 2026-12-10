/**
 * Closed-shape fill (C6 item 2): which strokes draw a fill, the polygon they paint, the composite on each paper tone
 * and the `filled` key on a style.
 */
import { describe, expect, it } from 'vitest';
import { highlighterComposite } from './color';
import { canFill, fillComposite, fillPolygon, isFilled, SHAPE_FILL_ALPHA, withFill } from './fill';
import { shapeVertices } from './shapes';
import { SHAPE_KIND, TOOL, type ShapeFit, type StrokeData, type ToolCode } from './types';
import { makeStroke, style } from '@/test/ink/fixtures';

const TOOLS: readonly ToolCode[] = [1, 2, 3, 4, 5, 6];
const FILLABLE_TOOLS: readonly ToolCode[] = [
  TOOL.ballpoint,
  TOOL.fountain,
  TOOL.fineliner,
  TOOL.pencil,
];

/** One valid fit per kind (page pt, radians). */
const FITS: Readonly<Record<number, ShapeFit>> = {
  [SHAPE_KIND.line]: { kind: SHAPE_KIND.line, params: [10, 10, 110, 10] },
  [SHAPE_KIND.polyline]: { kind: SHAPE_KIND.polyline, params: [10, 10, 60, 40, 110, 10] },
  [SHAPE_KIND.triangle]: { kind: SHAPE_KIND.triangle, params: [10, 100, 60, 10, 110, 100] },
  [SHAPE_KIND.rectangle]: { kind: SHAPE_KIND.rectangle, params: [60, 60, 100, 50, 0] },
  [SHAPE_KIND.ellipse]: { kind: SHAPE_KIND.ellipse, params: [60, 60, 40, 25, 0.3] },
  [SHAPE_KIND.polygon]: {
    kind: SHAPE_KIND.polygon,
    params: [10, 10, 90, 10, 110, 60, 60, 100, 10, 60],
  },
};

const CLOSED_KINDS = [
  SHAPE_KIND.triangle,
  SHAPE_KIND.rectangle,
  SHAPE_KIND.ellipse,
  SHAPE_KIND.polygon,
] as const;

function shapeStroke(tool: ToolCode, fit: ShapeFit | undefined, filled: boolean): StrokeData {
  return makeStroke({
    tool,
    style: filled ? { filled: true } : {},
    x: [10, 60, 110],
    y: [10, 60, 10],
    ...(fit === undefined ? {} : { shape: fit }),
  });
}

describe('canFill and isFilled', () => {
  it('fill only closed kinds (triangle, rectangle, ellipse, polygon) drawn with tools 1, 2, 3 and 5', () => {
    for (const tool of TOOLS) {
      for (const kind of Object.values(SHAPE_KIND)) {
        const fit = FITS[kind];
        expect(fit).toBeDefined();
        const expected =
          FILLABLE_TOOLS.includes(tool) && (CLOSED_KINDS as readonly number[]).includes(kind);
        const where = `tool ${String(tool)} kind ${String(kind)}`;
        expect(canFill(shapeStroke(tool, fit, false)), where).toBe(expected);
        expect(isFilled(shapeStroke(tool, fit, true)), where).toBe(expected);
        // Without the bit nothing draws a fill.
        expect(isFilled(shapeStroke(tool, fit, false))).toBe(false);
      }
    }
  });

  it('never fills a freehand stroke, even with the bit set', () => {
    for (const tool of TOOLS) {
      expect(canFill(shapeStroke(tool, undefined, true))).toBe(false);
      expect(isFilled(shapeStroke(tool, undefined, true))).toBe(false);
    }
  });

  it('treats an out-of-range kind as not fillable', () => {
    const odd = { kind: 9, params: [0, 0, 1, 1] } as unknown as ShapeFit;
    expect(canFill({ tool: 1, shape: odd })).toBe(false);
    const zero = { kind: 0, params: [] } as unknown as ShapeFit;
    expect(canFill({ tool: 1, shape: zero })).toBe(false);
  });
});

describe('fillPolygon', () => {
  it('returns the closed vertices of each closed kind, first vertex repeated at the end', () => {
    for (const kind of CLOSED_KINDS) {
      const fit = FITS[kind];
      if (fit === undefined) throw new Error('missing fit');
      const poly = fillPolygon(shapeStroke(TOOL.ballpoint, fit, true));
      expect(poly).not.toBeNull();
      if (poly === null) return;
      expect(poly).toEqual(shapeVertices(fit));
      expect(poly.length).toBeGreaterThanOrEqual(4);
      expect(poly[0]).toEqual(poly[poly.length - 1]);
    }
  });

  it('a rectangle paints its four corners', () => {
    const poly = fillPolygon(shapeStroke(TOOL.fineliner, FITS[SHAPE_KIND.rectangle], true));
    expect(poly?.map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([
      [10, 35],
      [110, 35],
      [110, 85],
      [10, 85],
      [10, 35],
    ]);
  });

  it('is null for unfilled, open, freehand, unfillable and invalid strokes', () => {
    expect(fillPolygon(shapeStroke(TOOL.ballpoint, FITS[SHAPE_KIND.rectangle], false))).toBeNull();
    expect(fillPolygon(shapeStroke(TOOL.ballpoint, FITS[SHAPE_KIND.line], true))).toBeNull();
    expect(fillPolygon(shapeStroke(TOOL.ballpoint, FITS[SHAPE_KIND.polyline], true))).toBeNull();
    expect(fillPolygon(shapeStroke(TOOL.ballpoint, undefined, true))).toBeNull();
    expect(fillPolygon(shapeStroke(TOOL.highlighter, FITS[SHAPE_KIND.rectangle], true))).toBeNull();
    expect(fillPolygon(shapeStroke(TOOL.tape, FITS[SHAPE_KIND.ellipse], true))).toBeNull();
    // A fit that fails isValidShape has no vertices.
    const broken: ShapeFit = { kind: SHAPE_KIND.rectangle, params: [0, 0, Number.NaN, 10, 0] };
    expect(fillPolygon(shapeStroke(TOOL.ballpoint, broken, true))).toBeNull();
  });
});

describe('fillComposite', () => {
  it('blends like the highlighter on each paper tone: multiply on light, screen on dark', () => {
    expect(fillComposite('light').blend).toBe(highlighterComposite('light').blend);
    expect(fillComposite('light').blend).toBe('multiply');
    expect(fillComposite('dark').blend).toBe(highlighterComposite('dark').blend);
    expect(fillComposite('dark').blend).toBe('screen');
  });

  it('paints at SHAPE_FILL_ALPHA times the colour alpha', () => {
    expect(SHAPE_FILL_ALPHA).toBe(0.18);
    expect(fillComposite('light').alpha).toBe(SHAPE_FILL_ALPHA);
    expect(fillComposite('dark', '#9373D1').alpha).toBe(SHAPE_FILL_ALPHA);
    expect(fillComposite('light', '#9373D1FF').alpha).toBeCloseTo(SHAPE_FILL_ALPHA, 12);
    expect(fillComposite('light', '#11223380').alpha).toBeCloseTo(
      (SHAPE_FILL_ALPHA * 128) / 255,
      12,
    );
    expect(fillComposite('dark', '#11223300').alpha).toBe(0);
  });

  it('counts a malformed colour as opaque', () => {
    expect(fillComposite('light', 'lavender').alpha).toBe(SHAPE_FILL_ALPHA);
    expect(fillComposite('dark', '#12345').alpha).toBe(SHAPE_FILL_ALPHA);
  });
});

describe('withFill', () => {
  it('adds the key when turning the fill on and returns the same style when already on', () => {
    const base = style();
    const on = withFill(base, true);
    expect(on).toEqual({ ...base, filled: true });
    expect(withFill(on, true)).toBe(on);
    // The input is never mutated.
    expect('filled' in base).toBe(false);
  });

  it('omits the key when turning the fill off and returns the same style when already off', () => {
    const on = style({ filled: true });
    const off = withFill(on, false);
    expect('filled' in off).toBe(false);
    expect(off).toEqual(style());
    expect(withFill(off, false)).toBe(off);
    expect(on.filled).toBe(true);
  });

  it('keeps every other key, the line style bits included', () => {
    const s = style({ dashed: false, dotted: true, width: 7, color: '#9373D1FF' });
    expect(withFill(s, true)).toEqual({ ...s, filled: true });
    expect(withFill(withFill(s, true), false)).toEqual(s);
  });
});
