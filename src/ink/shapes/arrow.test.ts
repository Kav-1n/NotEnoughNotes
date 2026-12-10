import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
  ARROW_CONFIG,
  arrowEndDirections,
  arrowHeadRanges,
  detectArrow,
  lockArrowShaft,
  moveArrowVertex,
  parseArrow,
  recognizeWithArrows,
  withArrowheads,
  type ArrowHeads,
} from './arrow';
import { arrowKit, loadArrowKit } from './arrowKit';
import { recognizeShape, shapeVertices } from './index';
import { decodeStroke, encodeStroke } from '../codec';
import { isValidShape } from '../stroke';
import { bakeTransform } from '../transform';
import { SHAPE_KIND, type ShapeFit } from '../types';
import {
  ARROW_ANGLES_DEG,
  ARROW_CATEGORIES,
  NEAR_MISS_CLASSES,
  arrowCorpus,
  nearMissCorpus,
} from '@/test/ink/arrowCorpus';
import { INK_SEED, makeStroke } from '@/test/ink/fixtures';
import { DEFAULT_NOISE, shapeCorpus } from '@/test/ink/shapeCorpus';

function fcRuns(defaultRuns: number): number {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  const raw = env?.NEN_FC_RUNS;
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : defaultRuns;
}

/** The log, read off `globalThis` (the ink project's types have no DOM or Node). */
const host = globalThis as unknown as { console: { info(...parts: unknown[]): void } };

const RUNS = { seed: INK_SEED, numRuns: fcRuns(100) };
const PROPERTY_TIMEOUT_MS = Math.max(60_000, RUNS.numRuns * 120);
const NOISY = { jitter: 0.008, wobble: 0.02 };
const END: ArrowHeads = { start: false, end: true };
const START: ArrowHeads = { start: true, end: false };
const BOTH: ArrowHeads = { start: true, end: true };
const NONE: ArrowHeads = { start: false, end: false };
const DEG = Math.PI / 180;

interface P {
  readonly x: number;
  readonly y: number;
}

function line(x0: number, y0: number, x1: number, y1: number): ShapeFit {
  return { kind: SHAPE_KIND.line, params: [x0, y0, x1, y1].map(Math.fround) };
}

function poly(...xy: number[]): ShapeFit {
  return {
    kind: xy.length === 4 ? SHAPE_KIND.line : SHAPE_KIND.polyline,
    params: xy.map(Math.fround),
  };
}

function pts(fit: ShapeFit): P[] {
  const out: P[] = [];
  for (let i = 0; i + 1 < fit.params.length; i += 2) {
    out.push({ x: fit.params[i] ?? NaN, y: fit.params[i + 1] ?? NaN });
  }
  return out;
}

const NOWHERE: P = { x: Number.NaN, y: Number.NaN };
const dist = (a: P | undefined, b: P | undefined): number =>
  Math.hypot((a ?? NOWHERE).x - (b ?? NOWHERE).x, (a ?? NOWHERE).y - (b ?? NOWHERE).y);

/** The expected barb ends for a head at `tip` whose end segment runs to `inward`. */
function expectedBarbs(tip: P, inward: P, width: number): { l: P; r: P; h: number } {
  const seg = Math.hypot(inward.x - tip.x, inward.y - tip.y);
  const h = Math.min(Math.min(48, Math.max(10, 6 + 4 * width)), 0.4 * seg);
  const bx = (inward.x - tip.x) / seg;
  const by = (inward.y - tip.y) / seg;
  const rot = (a: number): P => ({
    x: tip.x + h * (bx * Math.cos(a) - by * Math.sin(a)),
    y: tip.y + h * (bx * Math.sin(a) + by * Math.cos(a)),
  });
  return { l: rot(30 * DEG), r: rot(-30 * DEG), h };
}

describe('loadArrowKit and arrowKit: the lazy arrow chunk (ruling 3)', () => {
  it('calls share one import; a failed one resolves null without throwing, and the next call loads the kit', async () => {
    vi.doMock('./arrow', () => {
      throw new Error('offline');
    });
    expect(arrowKit()).toBeNull();
    const failed = loadArrowKit();
    expect(loadArrowKit()).toBe(failed);
    expect(await failed).toBeNull();
    expect(arrowKit()).toBeNull();

    vi.doUnmock('./arrow');
    const kit = await loadArrowKit();
    expect(kit).not.toBeNull();
    expect(kit?.parseArrow).toBe(parseArrow);
    expect(kit?.ARROW_CONFIG).toBe(ARROW_CONFIG);
    expect(arrowKit()).toBe(kit);
    expect(await loadArrowKit()).toBe(kit);
  });
});

describe('withArrowheads (golden params)', () => {
  const shafts: [string, ShapeFit][] = [
    ['horizontal', line(100, 200, 400, 200)],
    ['diagonal', line(50, 60, 250.5, 270.25)],
    ['3-vertex', poly(0, 0, 200, 40, 380, 300)],
  ];
  for (const [name, shaft] of shafts) {
    for (const width of [0.5, 2, 8, 20]) {
      it(`${name} shaft, width ${String(width)}: [T, L, T, R, T], head clamp(6 + 4w, 10, 48) pt`, () => {
        const arrow = withArrowheads(shaft, END, width);
        expect(arrow.kind).toBe(SHAPE_KIND.polyline);
        const vs = pts(arrow);
        const sv = pts(shaft);
        expect(vs).toHaveLength(sv.length + 4);
        const tip = sv[sv.length - 1] ?? NOWHERE;
        const inward = sv[sv.length - 2] ?? NOWHERE;
        const [t0, l, t1, r, t2] = vs.slice(-5);
        for (const t of [t0, t1, t2]) {
          expect(Object.is(t?.x, tip.x) && Object.is(t?.y, tip.y)).toBe(true);
        }
        const want = expectedBarbs(tip, inward, width);
        expect(want.h).toBeCloseTo(Math.min(48, Math.max(10, 6 + 4 * width)), 10);
        expect(l?.x).toBeCloseTo(want.l.x, 4);
        expect(l?.y).toBeCloseTo(want.l.y, 4);
        expect(r?.x).toBeCloseTo(want.r.x, 4);
        expect(r?.y).toBeCloseTo(want.r.y, 4);
        expect(Math.abs(dist(l, tip) - want.h)).toBeLessThan(0.01);
        expect(Math.abs(dist(r, tip) - want.h)).toBeLessThan(0.01);
        for (const v of arrow.params) {
          expect(Object.is(v, Math.fround(v))).toBe(true);
        }
      });
    }
  }

  it('golden literals: a horizontal two-headed arrow of width 2 has 14 pt barbs at ±30°', () => {
    const arrow = withArrowheads(line(0, 0, 200, 0), BOTH, 2);
    const c = Math.fround(200 - 14 * Math.cos(30 * DEG));
    const s = Math.fround(14 * Math.cos(30 * DEG));
    expect(arrow.params).toEqual([
      0,
      0,
      s,
      -7,
      0,
      0,
      s,
      7,
      0,
      0,
      200,
      0,
      c,
      -7,
      200,
      0,
      c,
      7,
      200,
      0,
    ]);
  });

  it("start head [S, R', S, L', S] is the reversed shaft's end head, reversed", () => {
    const a = pts(withArrowheads(poly(0, 0, 200, 40, 380, 300), START, 2));
    const b = pts(withArrowheads(poly(380, 300, 200, 40, 0, 0), END, 2)).reverse();
    expect(a).toEqual(b);
  });

  it('caps the head at 40 % of the adjacent segment', () => {
    const vs = pts(withArrowheads(poly(0, 0, 300, 0, 300, 30), END, 8));
    const tip = { x: 300, y: 30 };
    expect(dist(vs[vs.length - 4], tip)).toBeCloseTo(12, 4);
    expect(dist(vs[vs.length - 2], tip)).toBeCloseTo(12, 4);
  });

  it('keeps a shaft shorter than minShaftPt bare and heads one at minShaftPt', () => {
    expect(withArrowheads(line(0, 0, 19.5, 0), END, 2)).toEqual(line(0, 0, 19.5, 0));
    expect(parseArrow(withArrowheads(line(0, 0, 20, 0), END, 2))?.heads).toEqual(END);
    expect(ARROW_CONFIG.minShaftPt).toBe(20);
  });

  it('keeps the shaft bare when the arrow would pass 127 vertices', () => {
    const zig = (n: number): ShapeFit =>
      poly(...Array.from({ length: n }, (_, i) => [i * 10, i % 2 === 0 ? 0 : 10]).flat());
    expect(pts(withArrowheads(zig(123), END, 2))).toHaveLength(127);
    expect(withArrowheads(zig(124), END, 2)).toEqual(zig(124));
    expect(withArrowheads(zig(120), BOTH, 2)).toEqual(zig(120));
  });

  it('no heads, other kinds or a non-finite width return the bare shaft', () => {
    const arrow = withArrowheads(line(0, 0, 100, 0), BOTH, 2);
    expect(withArrowheads(arrow, { start: false, end: false }, 2)).toEqual(line(0, 0, 100, 0));
    const tri: ShapeFit = { kind: SHAPE_KIND.triangle, params: [0, 0, 10, 0, 0, 10] };
    expect(withArrowheads(tri, END, 2)).toBe(tri);
    expect(withArrowheads(line(0, 0, 100, 0), END, Number.NaN)).toEqual(line(0, 0, 100, 0));
  });

  it('a zero-length end segment is skipped: the head points along the last real segment', () => {
    const stub = poly(0, 0, 100, 0, 100, 0);
    const parsed = parseArrow(withArrowheads(stub, END, 2));
    expect(parsed?.heads).toEqual(END);
    expect(parsed?.shaft).toEqual(stub);
    expect(pts(withArrowheads(stub, END, 2)).slice(-5)).toEqual(
      pts(withArrowheads(line(0, 0, 100, 0), END, 2)).slice(-5),
    );
  });

  it('refuses a lone start head on a shaft that returns to its start (it would read as an end head)', () => {
    const loop = poly(0, 0, 0, 40, 0, 0);
    expect(withArrowheads(loop, START, 2)).toEqual(loop);
    expect(parseArrow(withArrowheads(loop, END, 2))).toEqual({ shaft: loop, heads: END });
    expect(parseArrow(withArrowheads(loop, BOTH, 2))).toEqual({ shaft: loop, heads: BOTH });
  });

  it('re-heading an arrow replaces its heads', () => {
    const a = withArrowheads(line(0, 0, 200, 0), BOTH, 2);
    expect(withArrowheads(a, END, 8)).toEqual(withArrowheads(line(0, 0, 200, 0), END, 8));
  });
});

describe('parseArrow', () => {
  it('reads both canonical forms, alone and together', () => {
    const shaft = poly(0, 0, 200, 40, 380, 300);
    for (const heads of [END, START, BOTH]) {
      const parsed = parseArrow(withArrowheads(shaft, heads, 2));
      expect(parsed?.heads).toEqual(heads);
      expect(parsed?.shaft).toEqual(shaft);
    }
    expect(parseArrow(withArrowheads(line(0, 0, 100, 0), BOTH, 2))?.shaft).toEqual(
      line(0, 0, 100, 0),
    );
  });

  it('a line or plain polyline has no heads and is its own shaft', () => {
    const l = line(0, 0, 10, 10);
    expect(parseArrow(l)).toEqual({ shaft: l, heads: { start: false, end: false } });
    const p = poly(0, 0, 10, 10, 20, 0, 30, 10, 40, 0, 50, 10);
    expect(parseArrow(p)).toEqual({ shaft: p, heads: { start: false, end: false } });
  });

  it('a tip copy one ulp off is not a head (and -0 is not 0)', () => {
    const params = withArrowheads(line(0, 0, 200, 0), END, 2).params.slice();
    const n = params.length;
    // The middle tip copy's x, one f32 ulp up from 200.
    params[n - 6] = Math.fround(200 + 2 ** -16);
    expect(params[n - 6]).not.toBe(200);
    expect(parseArrow({ kind: SHAPE_KIND.polyline, params })?.heads).toEqual({
      start: false,
      end: false,
    });
    const zero = withArrowheads(line(100, 0, 0, 0), END, 2).params.slice();
    zero[zero.length - 2] = -0;
    expect(parseArrow({ kind: SHAPE_KIND.polyline, params: zero })?.heads.end).toBe(false);
  });

  it('a barb on its tip is not a head', () => {
    expect(parseArrow(poly(0, 0, 50, 0, 50, 0, 50, 0, 40, 5, 50, 0))?.heads.end).toBe(false);
  });

  it('every other kind is null', () => {
    for (const kind of [
      SHAPE_KIND.triangle,
      SHAPE_KIND.rectangle,
      SHAPE_KIND.ellipse,
      SHAPE_KIND.polygon,
    ]) {
      expect(parseArrow({ kind, params: [0, 0, 10, 0, 0, 10, 5, 5] })).toBeNull();
    }
  });
});

describe('moveArrowVertex', () => {
  const arrow = withArrowheads(poly(0, 0, 200, 0, 200, 200), BOTH, 2);

  it('moving the end tip moves every copy and carries the head with its segment', () => {
    const moved = moveArrowVertex(arrow, 2, { x: 400, y: 0 });
    const parsed = parseArrow(moved);
    expect(parsed?.heads).toEqual(BOTH);
    expect(parsed?.shaft).toEqual(poly(0, 0, 200, 0, 400, 0));
    const vs = pts(moved);
    const [l, , r] = vs.slice(-4);
    // The end segment turned from pointing down to pointing right: the barbs turned with it.
    const want = expectedBarbs({ x: 400, y: 0 }, { x: 200, y: 0 }, 2);
    expect(l?.x).toBeCloseTo(want.l.x, 3);
    expect(l?.y).toBeCloseTo(want.l.y, 3);
    expect(r?.x).toBeCloseTo(want.r.x, 3);
    expect(r?.y).toBeCloseTo(want.r.y, 3);
    // The start head did not move.
    expect(vs.slice(0, 5)).toEqual(pts(arrow).slice(0, 5));
  });

  it('moving the start tip moves its copies; an inner vertex leaves unchanged end segments exact', () => {
    const start = moveArrowVertex(arrow, 0, { x: 0, y: -50 });
    expect(parseArrow(start)?.shaft).toEqual(poly(0, -50, 200, 0, 200, 200));
    expect(parseArrow(start)?.heads).toEqual(BOTH);
    const straight = withArrowheads(poly(0, 0, 100, 0, 200, 0, 300, 0), BOTH, 2);
    expect(moveArrowVertex(straight, 1, { x: 100, y: 0 })).toEqual(straight);
    const bent = moveArrowVertex(straight, 1, { x: 100, y: 50 });
    expect(parseArrow(bent)?.shaft).toEqual(poly(0, 0, 100, 50, 200, 0, 300, 0));
    // The end segment (200,0)→(300,0) is unchanged: the end head is bit-identical.
    expect(pts(bent).slice(-5)).toEqual(pts(straight).slice(-5));
  });

  it('shrinks a head to 40 % of a shorter segment, never grows it back', () => {
    const short = moveArrowVertex(withArrowheads(line(0, 0, 200, 0), END, 8), 1, { x: 30, y: 0 });
    const vs = pts(short);
    expect(dist(vs[vs.length - 4], { x: 30, y: 0 })).toBeCloseTo(12, 3);
    const long = pts(moveArrowVertex(short, 1, { x: 300, y: 0 }));
    expect(dist(long[long.length - 4], { x: 300, y: 0 })).toBeCloseTo(12, 3);
  });

  it('a line stays a line; a bad index or kind returns the fit', () => {
    expect(moveArrowVertex(line(0, 0, 10, 0), 1, { x: 20, y: 5 })).toEqual(line(0, 0, 20, 5));
    expect(moveArrowVertex(arrow, 3, { x: 1, y: 1 })).toBe(arrow);
    expect(moveArrowVertex(arrow, -1, { x: 1, y: 1 })).toBe(arrow);
    expect(moveArrowVertex(arrow, 0.5, { x: 1, y: 1 })).toBe(arrow);
    const tri: ShapeFit = { kind: SHAPE_KIND.triangle, params: [0, 0, 10, 0, 0, 10] };
    expect(moveArrowVertex(tri, 0, { x: 1, y: 1 })).toBe(tri);
  });

  it('drops a head whose barbs would land on the tip (f32 spacing passes the head length)', () => {
    const a = withArrowheads(line(0, 0, 200, 0), END, 2);
    const far = moveArrowVertex(a, 1, { x: 2 ** 30, y: 2 ** 30 });
    expect(parseArrow(far)).toEqual({ shaft: line(0, 0, 2 ** 30, 2 ** 30), heads: NONE });
  });

  it('refuses a move that would make the form ambiguous', () => {
    const a = withArrowheads(poly(0, 0, 0, 40, 60, 40), START, 2);
    expect(moveArrowVertex(a, 2, { x: 0, y: 0 })).toBe(a);
  });
});

describe('arrowHeadRanges, arrowEndDirections and lockArrowShaft', () => {
  it('arrowHeadRanges covers each head along shapeVertices', () => {
    const arrow = withArrowheads(line(0, 0, 200, 0), BOTH, 2);
    const ranges = arrowHeadRanges(arrow);
    expect(ranges).toHaveLength(2);
    const vs = shapeVertices(arrow);
    let total = 0;
    for (let i = 1; i < vs.length; i++) {
      total += dist(vs[i - 1], vs[i]);
    }
    expect(ranges[0]?.[0]).toBe(0);
    expect(ranges[0]?.[1]).toBeCloseTo(56, 3);
    expect(ranges[1]?.[0]).toBeCloseTo(total - 56, 3);
    expect(ranges[1]?.[1]).toBeCloseTo(total, 6);
    expect(arrowHeadRanges(withArrowheads(line(0, 0, 200, 0), END, 2))).toHaveLength(1);
    expect(arrowHeadRanges(line(0, 0, 200, 0))).toEqual([]);
    expect(arrowHeadRanges({ kind: SHAPE_KIND.ellipse, params: [0, 0, 1, 1, 0] })).toEqual([]);
  });

  it('arrowEndDirections points out of each end', () => {
    const d = arrowEndDirections(withArrowheads(poly(0, 0, 100, 0, 100, 100), BOTH, 2));
    expect(d?.start.x).toBeCloseTo(-1, 10);
    expect(d?.start.y).toBeCloseTo(0, 10);
    expect(d?.end.x).toBeCloseTo(0, 10);
    expect(d?.end.y).toBeCloseTo(1, 10);
    expect(arrowEndDirections(poly(5, 5, 5, 5, 5, 5))).toBeNull();
    expect(arrowEndDirections({ kind: SHAPE_KIND.ellipse, params: [0, 0, 1, 1, 0] })).toBeNull();
  });

  it('lockArrowShaft turns a one-segment shaft onto a lock angle and rebuilds its heads', () => {
    const targets = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    const locked = lockArrowShaft(withArrowheads(line(0, 0, 200, 8), END, 2), targets, 5 * DEG, 2);
    const parsed = parseArrow(locked);
    expect(parsed?.heads).toEqual(END);
    expect(parsed?.shaft.params[3]).toBeCloseTo(0, 4);
    expect(parsed?.shaft.params[2]).toBeCloseTo(Math.hypot(200, 8), 3);
    expect(locked).toEqual(withArrowheads(parsed?.shaft ?? line(0, 0, 1, 1), END, 2));
    // Out of tolerance, a bent shaft or a head-less line: unchanged.
    const steep = withArrowheads(line(0, 0, 200, 60), END, 2);
    expect(lockArrowShaft(steep, targets, 5 * DEG, 2)).toBe(steep);
    const bent = withArrowheads(poly(0, 0, 100, 3, 200, 100), END, 2);
    expect(lockArrowShaft(bent, targets, 5 * DEG, 2)).toBe(bent);
    const plain = line(0, 0, 200, 8);
    expect(lockArrowShaft(plain, targets, 5 * DEG, 2)).toBe(plain);
  });
});

/** Samples every `step` pt along `path`. */
function along(
  path: readonly (readonly [number, number])[],
  step = 1,
): { x: number[]; y: number[] } {
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1] ?? [0, 0];
    const [bx, by] = path[i] ?? [0, 0];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let j = 0; j < n; j++) {
      x.push(ax + ((bx - ax) * j) / n);
      y.push(ay + ((by - ay) * j) / n);
    }
  }
  const last = path[path.length - 1] ?? [0, 0];
  x.push(last[0]);
  y.push(last[1]);
  return { x, y };
}

describe('detectArrow and recognizeWithArrows', () => {
  const drawnEnd = along([
    [100, 300],
    [400, 300],
    [380, 288],
    [400, 300],
    [380, 312],
  ]);

  it('detects a drawn one-stroke arrow and returns the clean head for the stroke width', () => {
    const fit = detectArrow(drawnEnd, 2);
    const parsed = fit === null ? null : parseArrow(fit);
    expect(parsed?.heads).toEqual(END);
    expect(parsed?.shaft.kind).toBe(SHAPE_KIND.line);
    const vs = pts(fit ?? line(0, 0, 1, 1));
    expect(dist(vs[vs.length - 2], vs[vs.length - 1])).toBeCloseTo(14, 2);
    const wide = pts(detectArrow(drawnEnd, 8) ?? line(0, 0, 1, 1));
    expect(dist(wide[wide.length - 2], wide[wide.length - 1])).toBeCloseTo(38, 2);
  });

  it('a start head is the same test on the reversed stroke', () => {
    const startDrawn = along([
      [120, 312],
      [100, 300],
      [120, 288],
      [100, 300],
      [400, 300],
    ]);
    expect(parseArrow(detectArrow(startDrawn, 2) ?? line(0, 0, 1, 1))?.heads).toEqual(START);
    const both = along([
      [120, 312],
      [100, 300],
      [120, 288],
      [100, 300],
      [400, 300],
      [380, 288],
      [400, 300],
      [380, 312],
    ]);
    expect(parseArrow(detectArrow(both, 2) ?? line(0, 0, 1, 1))?.heads).toEqual(BOTH);
  });

  it('rejects short, empty, out-of-range and plain strokes', () => {
    expect(detectArrow({ x: [], y: [] }, 2)).toBeNull();
    expect(detectArrow({ x: [0, 10], y: [0, 0] }, 2)).toBeNull();
    expect(detectArrow({ x: [0, 100, 2 ** 45], y: [0, 0, 0] }, 2)).toBeNull();
    expect(
      detectArrow(
        along([
          [0, 0],
          [300, 0],
        ]),
        2,
      ),
    ).toBeNull();
    // A head with one barb, and barbs on the same side, are not heads.
    expect(
      detectArrow(
        along([
          [100, 300],
          [400, 300],
          [380, 288],
          [400, 300],
        ]),
        2,
      ),
    ).toBeNull();
    expect(
      detectArrow(
        along([
          [100, 300],
          [400, 300],
          [380, 288],
          [400, 300],
          [384, 292],
        ]),
        2,
      ),
    ).toBeNull();
  });

  it('recognizeWithArrows skips arrows when the kinds have no polyline', () => {
    expect(parseArrow(recognizeWithArrows(drawnEnd, 2) ?? line(0, 0, 1, 1))?.heads).toEqual(END);
    const lineOnly = recognizeWithArrows(drawnEnd, 2, { kinds: [SHAPE_KIND.line] });
    expect(lineOnly).toEqual(recognizeShape(drawnEnd, { kinds: [SHAPE_KIND.line] }));
  });
});

describe('fast-check (D3)', () => {
  const coord = fc.double({ min: -2000, max: 2000, noNaN: true }).map(Math.fround);
  // Vertices at least 40 pt apart pairwise: a shaft that revisits a vertex can be ambiguous (see
  // the refusal tests above), and withArrowheads keeps such a shaft bare instead.
  const shaftArb = fc
    .array(fc.tuple(coord, coord), { minLength: 2, maxLength: 6 })
    .filter((vs) =>
      vs.every((v, i) => vs.every((w, j) => j <= i || Math.hypot(v[0] - w[0], v[1] - w[1]) >= 40)),
    )
    .map((vs) => poly(...vs.flat()));
  const headsArb = fc.constantFrom(END, START, BOTH);
  const widthArb = fc.double({ min: 0.25, max: 30, noNaN: true });

  it(
    'parseArrow(withArrowheads(s, h, w)) returns s and h; the valid shape round-trips the codec',
    () => {
      fc.assert(
        fc.property(shaftArb, headsArb, widthArb, (shaft, heads, width) => {
          const arrow = withArrowheads(shaft, heads, width);
          const parsed = parseArrow(arrow);
          expect(parsed?.shaft).toEqual(shaft);
          expect(parsed?.heads).toEqual(heads);
          expect(isValidShape(arrow)).toBe(true);
          const vs = pts(shaft);
          const stroke = makeStroke({ x: vs.map((v) => v.x), y: vs.map((v) => v.y), shape: arrow });
          const bytes = encodeStroke(stroke);
          const decoded = decodeStroke(bytes);
          expect(decoded.ok).toBe(true);
          if (decoded.ok) {
            expect(decoded.stroke.shape).toEqual(arrow);
            expect(encodeStroke(decoded.stroke)).toEqual(bytes);
          }
        }),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it(
    'heads survive bakeTransform under random affine matrices, non-similarities included',
    () => {
      const entry = fc.double({ min: -3, max: 3, noNaN: true });
      const matrixArb = fc
        .tuple(entry, entry, entry, entry, coord, coord)
        .filter(([a, b, c, d]) => Math.abs(a * d - b * c) >= 0.1);
      fc.assert(
        fc.property(shaftArb, headsArb, widthArb, matrixArb, (shaft, heads, width, m) => {
          const arrow = withArrowheads(shaft, heads, width);
          const vs = pts(shaft);
          const stroke = makeStroke({ x: vs.map((v) => v.x), y: vs.map((v) => v.y), shape: arrow });
          const baked = bakeTransform(stroke, m);
          expect(baked.shape).toBeDefined();
          expect(parseArrow(baked.shape ?? line(0, 0, 1, 1))?.heads).toEqual(heads);
        }),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it(
    'moveArrowVertex keeps the form',
    () => {
      fc.assert(
        fc.property(
          shaftArb,
          headsArb,
          widthArb,
          fc.nat(5),
          coord,
          coord,
          (shaft, heads, width, i, x, y) => {
            const arrow = withArrowheads(shaft, heads, width);
            const index = i % pts(shaft).length;
            const moved = moveArrowVertex(arrow, index, { x, y });
            expect(isValidShape(moved)).toBe(true);
            const parsed = parseArrow(moved);
            expect(parsed).not.toBeNull();
            if (moved !== arrow) {
              expect(pts(parsed?.shaft ?? shaft)).toEqual(
                pts(shaft).map((v, k) => (k === index ? { x, y } : v)),
              );
              // No head appears; a head goes only when its barbs would land on its tip.
              expect(!heads.start && parsed?.heads.start === true).toBe(false);
              expect(!heads.end && parsed?.heads.end === true).toBe(false);
            }
          },
        ),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );
});

describe('recognition corpus (src/test/ink/arrowCorpus.ts)', () => {
  const noises = [
    ['DEFAULT_NOISE', DEFAULT_NOISE, 0.9],
    ['noisy', NOISY, 0.8],
  ] as const;

  for (const [name, noise, bar] of noises) {
    it(`${name}: recognizeWithArrows equals recognizeShape on every shapeCorpus item`, () => {
      for (const item of shapeCorpus(INK_SEED, 50, noise)) {
        const samples = { x: item.x, y: item.y };
        expect(recognizeWithArrows(samples, 2), item.category).toEqual(recognizeShape(samples));
        if (item.category === 'scribble' || item.category === 'curve') {
          expect(detectArrow(samples, 2), item.category).toBeNull();
        }
      }
    });

    it(`${name}: at most 2 % arrows on the near-miss set`, () => {
      const items = nearMissCorpus(INK_SEED, 50, noise);
      const perClass = new Map<string, number>(NEAR_MISS_CLASSES.map((k) => [k, 0]));
      let hits = 0;
      for (const item of items) {
        if (detectArrow({ x: item.x, y: item.y }, 2) !== null) {
          hits++;
          perClass.set(item.kind, (perClass.get(item.kind) ?? 0) + 1);
        }
      }
      host.console.info(
        `C3 near-miss ${name}: ${String(hits)}/${String(items.length)}`,
        Object.fromEntries(perClass),
      );
      expect(hits / items.length).toBeLessThanOrEqual(0.02);
    });

    it(`${name}: recall of at least ${String(bar * 100)} % over 3 kinds of arrow at 8 angles`, () => {
      const items = arrowCorpus(INK_SEED, 25, noise);
      const perCategory = new Map<string, number>(ARROW_CATEGORIES.map((k) => [k, 0]));
      const perAngle = new Map<number, number>(ARROW_ANGLES_DEG.map((a) => [a, 0]));
      let ok = 0;
      for (const item of items) {
        const fit = detectArrow({ x: item.x, y: item.y }, 2);
        const heads = fit === null ? null : parseArrow(fit)?.heads;
        if (heads?.start === item.heads.start && heads.end === item.heads.end) {
          ok++;
          perCategory.set(item.category, (perCategory.get(item.category) ?? 0) + 1);
          perAngle.set(item.angleDeg, (perAngle.get(item.angleDeg) ?? 0) + 1);
        }
      }
      host.console.info(
        `C3 recall ${name}: ${String(ok)}/${String(items.length)}`,
        Object.fromEntries(perCategory),
        Object.fromEntries(perAngle),
      );
      expect(ok / items.length).toBeGreaterThanOrEqual(bar);
    });
  }
});
