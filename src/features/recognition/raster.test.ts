import { describe, expect, it } from 'vitest';
import type { Outline, StrokeData } from '@/ink';
import { makeStroke } from '@/test/ink/fixtures';
import { RASTER_PADDING_RATIO } from './constants';
import {
  DEFAULT_PREPROCESS,
  drawLine,
  lineOutlines,
  lineTransform,
  preprocessSpecOf,
  toPixelTensor,
  unionRect,
  type LineTransform,
  type RasterContext,
} from './raster';

/** TrOCR-small-handwritten's `preprocessor_config.json`. */
const TROCR_PREPROCESSOR = {
  do_normalize: true,
  do_rescale: true,
  do_resize: true,
  image_mean: [0.5, 0.5, 0.5],
  image_processor_type: 'ViTImageProcessor',
  image_std: [0.5, 0.5, 0.5],
  processor_class: 'TrOCRProcessor',
  resample: 3,
  rescale_factor: 0.00392156862745098,
  size: { height: 384, width: 384 },
};

describe('preprocessSpecOf', () => {
  it("reads TrOCR's preprocessor config", () => {
    const spec = preprocessSpecOf(TROCR_PREPROCESSOR);
    expect(spec).not.toBeNull();
    expect(spec?.width).toBe(384);
    expect(spec?.height).toBe(384);
    expect(spec?.rescale).toBeCloseTo(1 / 255, 12);
    expect(spec?.mean).toEqual([0.5, 0.5, 0.5]);
    expect(spec?.std).toEqual([0.5, 0.5, 0.5]);
  });

  it('takes one number as both sides and defaults what is missing', () => {
    expect(preprocessSpecOf({ size: 224 })).toEqual({
      ...DEFAULT_PREPROCESS,
      width: 224,
      height: 224,
    });
    expect(preprocessSpecOf({})).toEqual(DEFAULT_PREPROCESS);
    expect(preprocessSpecOf({ size: { width: 0, height: 'x' }, image_mean: [1, 2] })).toEqual(
      DEFAULT_PREPROCESS,
    );
  });

  it('honours do_rescale and do_normalize turned off', () => {
    const spec = preprocessSpecOf({
      ...TROCR_PREPROCESSOR,
      do_rescale: false,
      do_normalize: false,
    });
    expect(spec?.rescale).toBe(1);
    expect(spec?.mean).toEqual([0, 0, 0]);
    expect(spec?.std).toEqual([1, 1, 1]);
  });

  it('rejects a non-object or a zero std', () => {
    expect(preprocessSpecOf(null)).toBeNull();
    expect(preprocessSpecOf([1, 2, 3])).toBeNull();
    expect(preprocessSpecOf('config')).toBeNull();
    expect(preprocessSpecOf({ image_std: [0.5, 0, 0.5] })).toBeNull();
  });
});

function apply(t: LineTransform, x: number, y: number): [number, number] {
  return [x * t.sx + t.tx, y * t.sy + t.ty];
}

describe('lineTransform', () => {
  it('maps the ink box inside the image with the padding on every side', () => {
    const box = { x: 10, y: 20, w: 100, h: 20 };
    const t = lineTransform(box, 384, 384);
    const pad = box.h * RASTER_PADDING_RATIO;
    const [left, top] = apply(t, box.x, box.y);
    const [right, bottom] = apply(t, box.x + box.w, box.y + box.h);
    expect(left).toBeCloseTo(pad * t.sx, 9);
    expect(top).toBeCloseTo(pad * t.sy, 9);
    expect(384 - right).toBeCloseTo(pad * t.sx, 9);
    expect(384 - bottom).toBeCloseTo(pad * t.sy, 9);
    // Stretched like TrOCR's resize: each axis on its own scale.
    expect(t.sx).toBeCloseTo(384 / (box.w + 2 * pad), 9);
    expect(t.sy).toBeCloseTo(384 / (box.h + 2 * pad), 9);
  });

  it('gives a dash a tenth of its width as height, centred', () => {
    const t = lineTransform({ x: 0, y: 50, w: 100, h: 0 }, 384, 384);
    const [, y] = apply(t, 0, 50);
    expect(y).toBeCloseTo(192, 9);
    expect(t.sy).toBeCloseTo(384 / (10 + 2 * 10 * RASTER_PADDING_RATIO), 9);
  });

  it('keeps a dot at least 1 pt square, centred', () => {
    const t = lineTransform({ x: 5, y: 7, w: 0, h: 0 }, 384, 384);
    const [x, y] = apply(t, 5, 7);
    expect(x).toBeCloseTo(192, 9);
    expect(y).toBeCloseTo(192, 9);
    expect(Number.isFinite(t.sx) && Number.isFinite(t.sy)).toBe(true);
  });
});

describe('unionRect', () => {
  it('unites rectangles, or gives null for none', () => {
    expect(unionRect([])).toBeNull();
    expect(
      unionRect([
        { x: 10, y: 10, w: 5, h: 5 },
        { x: -2, y: 12, w: 4, h: 10 },
      ]),
    ).toEqual({ x: -2, y: 10, w: 17, h: 12 });
  });
});

describe('toPixelTensor', () => {
  it('maps white to 1 and black to -1 in channel planes', () => {
    const spec = { ...DEFAULT_PREPROCESS, width: 2, height: 1 };
    const rgba = Uint8ClampedArray.of(255, 255, 255, 255, 0, 0, 0, 255);
    expect(Array.from(toPixelTensor(rgba, spec))).toEqual([1, -1, 1, -1, 1, -1]);
  });

  it('applies the rescale and per-channel mean and std', () => {
    const spec = { width: 1, height: 1, rescale: 1, mean: [0, 5, 10], std: [1, 2, 4] } as const;
    expect(Array.from(toPixelTensor([10, 25, 50, 255], spec))).toEqual([10, 10, 10]);
  });

  it('has the [3, height, width] size of the spec', () => {
    const rgba = new Uint8ClampedArray(384 * 384 * 4).fill(255);
    const out = toPixelTensor(rgba);
    expect(out).toHaveLength(3 * 384 * 384);
    expect(out.every((v) => v === 1)).toBe(true);
  });
});

type Call = readonly [string, ...unknown[]];

/** A 2D context that records what is drawn, with the fill style at each fill. */
function recordingContext(): RasterContext & { calls: Call[] } {
  const calls: Call[] = [];
  const ctx = {
    calls,
    fillStyle: '' as unknown,
    setTransform: (...args: number[]) => calls.push(['setTransform', ...args]),
    fillRect: (...args: number[]) => calls.push(['fillRect', ctx.fillStyle, ...args]),
    beginPath: () => calls.push(['beginPath']),
    fill: (rule?: string) => calls.push(['fill', ctx.fillStyle, rule]),
    moveTo: (x: number, y: number) => calls.push(['moveTo', x, y]),
    lineTo: (x: number, y: number) => calls.push(['lineTo', x, y]),
    quadraticCurveTo: (...args: number[]) => calls.push(['quadraticCurveTo', ...args]),
    closePath: () => calls.push(['closePath']),
  };
  return ctx;
}

function square(x: number, y: number, size: number): Float64Array {
  return Float64Array.of(x, y, x + size, y, x + size, y + size, x, y + size);
}

describe('drawLine', () => {
  const a: Outline = { points: square(0, 0, 10), contours: Uint32Array.of(0) };
  const b: Outline = { points: square(30, 5, 10), contours: Uint32Array.of(0) };

  it('fills white, then each outline black in its own nonzero path, and resets the transform', () => {
    const ctx = recordingContext();
    const box = drawLine(ctx, [a, b], 384, 384);
    expect(box).toEqual({ x: 0, y: 0, w: 40, h: 15 });
    const t = lineTransform({ x: 0, y: 0, w: 40, h: 15 }, 384, 384);
    const names = ctx.calls.map((c) => c[0]);
    expect(ctx.calls[0]).toEqual(['setTransform', 1, 0, 0, 1, 0, 0]);
    expect(ctx.calls[1]).toEqual(['fillRect', '#ffffff', 0, 0, 384, 384]);
    expect(ctx.calls[2]).toEqual(['setTransform', t.sx, 0, 0, t.sy, t.tx, t.ty]);
    expect(names.filter((n) => n === 'beginPath')).toHaveLength(2);
    expect(ctx.calls.filter((c) => c[0] === 'fill')).toEqual([
      ['fill', '#000000', 'nonzero'],
      ['fill', '#000000', 'nonzero'],
    ]);
    expect(ctx.calls.at(-1)).toEqual(['setTransform', 1, 0, 0, 1, 0, 0]);
    // Every outline's path starts after its own beginPath and ends with its own fill.
    const firstFill = names.indexOf('fill');
    expect(names.slice(3, firstFill).filter((n) => n === 'moveTo')).toHaveLength(1);
  });

  it("draws a pencil's body without its grain holes", () => {
    const pencil: Outline = {
      points: Float64Array.from([...square(0, 0, 20), ...square(5, 5, 2)]),
      contours: Uint32Array.of(0, 4),
      bodyContours: 1,
    };
    const ctx = recordingContext();
    drawLine(ctx, [pencil], 384, 384);
    expect(ctx.calls.filter((c) => c[0] === 'moveTo')).toHaveLength(1);
    expect(ctx.calls.filter((c) => c[0] === 'closePath')).toHaveLength(1);
  });

  it('returns null and leaves the image white without ink', () => {
    for (const outlines of [[], [{ points: new Float64Array(0), contours: new Uint32Array(0) }]]) {
      const ctx = recordingContext();
      expect(drawLine(ctx, outlines, 384, 384)).toBeNull();
      expect(ctx.calls).toEqual([
        ['setTransform', 1, 0, 0, 1, 0, 0],
        ['fillRect', '#ffffff', 0, 0, 384, 384],
      ]);
    }
  });
});

describe('lineOutlines', () => {
  it('outlines drawn strokes and skips those the renderer rejects', () => {
    const good = makeStroke({ x: [0, 10, 20, 30], y: [0, 2, 0, 2] });
    const unsupported = { ...good, algorithmVersion: 99 } as StrokeData;
    const outlines = lineOutlines([good, unsupported]);
    expect(outlines).toHaveLength(1);
    expect(outlines[0]?.points.length).toBeGreaterThan(0);
  });
});
