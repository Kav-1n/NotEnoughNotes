/**
 * The outline refit's fallback (B7g): a contour the fitter cannot write (it returns null or throws), or whose written
 * path does not keep the contour's area (turned inside out, or collapsed), is written by the B7f writer, byte for byte,
 * and the other contours are still refit. `keepsArea` is the check against such a fault.
 */
import { describe, expect, it, vi } from 'vitest';
import { TOOL, outlineStroke, type Outline, type StrokeData } from '@/ink';
import { fitCentreline } from './fit';
import type * as Fit from './fit';
import { keepsArea, writeOutlinePath } from './paths';

vi.mock(import('./fit'), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, fitCentreline: vi.fn(actual.fitCentreline) };
});

const { fitCentreline: realFit } = await vi.importActual<typeof Fit>('./fit');

function stroke(width: number, x: readonly number[], y: readonly number[]): StrokeData {
  return {
    algorithmVersion: 1,
    tool: TOOL.ballpoint,
    style: { color: '#1f6f50ff', width, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    samples: {
      x: Float64Array.from(x),
      y: Float64Array.from(y),
      t: Float64Array.from({ length: x.length }, (_, i) => i * 4),
    },
    createdAt: { ms: 1, counter: 0 },
    pressureMode: 'none',
  };
}

/** A ballpoint loop of radius `r` pt round (150, 150), `width` pt wide, sampled about 1 pt apart. */
function loop(r: number, width: number): Outline {
  const x: number[] = [];
  const y: number[] = [];
  const n = Math.ceil(2.2 * Math.PI * r);
  for (let i = 0; i <= n; i++) {
    const a = (2.2 * Math.PI * i) / n;
    x.push(150 + r * Math.cos(a));
    y.push(150 + r * Math.sin(a));
  }
  return outlineStroke(stroke(width, x, y));
}

function write(outline: Outline, refit = true): string[] {
  const parts: string[] = [];
  writeOutlinePath(outline, parts, { refit });
  return parts;
}

/** The two outlines' contours as one outline. */
function joined(a: Outline, b: Outline): Outline {
  const points = new Float64Array(a.points.length + b.points.length);
  points.set(a.points);
  points.set(b.points, a.points.length);
  return { points, contours: Uint32Array.of(0, a.points.length / 2) };
}

/** The closed polygon `p` (x, y pairs) the other way round. */
function reversed(p: Float64Array): Float64Array {
  const out = new Float64Array(p.length);
  for (let i = 0; i < p.length; i += 2) {
    out[p.length - 2 - i] = p[i] ?? 0;
    out[p.length - 1 - i] = p[i + 1] ?? 0;
  }
  return out;
}

/** A circle of radius `r` round (100, 100), counter-clockwise in `n` points. */
function circle(r: number, n = 400): Float64Array {
  const out = new Float64Array(2 * n);
  for (let i = 0; i < n; i++) {
    out[2 * i] = 100 + r * Math.cos((2 * Math.PI * i) / n);
    out[2 * i + 1] = 100 + r * Math.sin((2 * Math.PI * i) / n);
  }
  return out;
}

/** Faults the fitter could show, each with what it returns for a spine. */
const FAULTS: readonly (readonly [
  string,
  (spine: Float64Array, options: Fit.FitOptions) => Fit.FittedPath | null,
])[] = [
  ['returns null', () => null],
  [
    'throws',
    () => {
      throw new Error('the fitter failed');
    },
  ],
  ['writes the contour turned inside out', (spine, options) => realFit(reversed(spine), options)],
  [
    'collapses the contour to a point',
    (spine, options) => {
      const fit = realFit(spine, options);
      return fit === null
        ? null
        : { parts: fit.parts, points: new Float64Array(fit.points.length).fill(150) };
    },
  ],
];

describe('the outline refit’s fallback (B7g)', () => {
  it.each(FAULTS)(
    'writes the B7f writer’s bytes for a contour when the fitter %s',
    (_name, fault) => {
      const outline = loop(10, 3);
      expect(outline.contours).toHaveLength(1);
      const b7f = write(outline, false);
      expect(write(outline)).not.toEqual(b7f);
      vi.mocked(fitCentreline).mockClear();
      vi.mocked(fitCentreline).mockImplementationOnce(fault);
      expect(write(outline)).toEqual(b7f);
      expect(fitCentreline).toHaveBeenCalledTimes(1);
    },
  );

  it('falls back for one contour and still refits the next', () => {
    const first = loop(10, 3);
    const second = loop(20, 2);
    const both = joined(first, second);
    vi.mocked(fitCentreline).mockImplementationOnce(() => {
      throw new Error('the fitter failed');
    });
    expect(write(both)).toEqual([...write(first, false), ...write(second)]);
  });

  it('falls back on a small contour too, which it writes both ways', () => {
    // A ballpoint dot: under `OUTLINE_REFIT_SMALL_PT` across, refit shorter than the B7f writer writes it.
    const dot = outlineStroke(stroke(3, [100], [100]));
    const b7f = write(dot, false);
    expect(write(dot)).not.toEqual(b7f);
    vi.mocked(fitCentreline).mockImplementationOnce(() => {
      throw new Error('the fitter failed');
    });
    expect(write(dot)).toEqual(b7f);
  });
});

describe('keepsArea', () => {
  const spine = circle(10);

  it('accepts the contour itself, moved, or followed within ε', () => {
    expect(keepsArea(spine, spine, 0.3)).toBe(true);
    expect(
      keepsArea(
        spine,
        spine.map((v, i) => (i % 2 === 0 ? v + 0.2 : v - 0.1)),
        0.3,
      ),
    ).toBe(true);
    expect(keepsArea(spine, circle(10.25), 0.3)).toBe(true);
    expect(keepsArea(spine, circle(9.75, 37), 0.3)).toBe(true);
  });

  it('refuses the contour turned inside out, collapsed, or grown past ε', () => {
    expect(keepsArea(spine, reversed(spine), 0.3)).toBe(false);
    expect(keepsArea(spine, new Float64Array(spine.length).fill(100), 0.3)).toBe(false);
    expect(keepsArea(spine, circle(10.5), 0.3)).toBe(false);
    expect(keepsArea(spine, circle(9.5), 0.3)).toBe(false);
  });
});
