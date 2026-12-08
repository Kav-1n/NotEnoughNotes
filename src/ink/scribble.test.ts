/**
 * Scribble-to-erase (B12 item 5, PRD `INK-6`, ADR-0006 §4): every `SCRIBBLE_CONFIG` threshold on both sides of its
 * boundary, the target rules, and a seeded handwriting corpus (print, cursive, math, CJK-like strokes, loops,
 * hatching and diagrams) that must never erase, while dense scribbles over words erase only the words they cross.
 */
import { describe, expect, it } from 'vitest';
import { inflate, intersects, type Rect } from '@/lib/pure/geometry';
import { INK_SEED, makeStroke } from '@/test/ink/fixtures';
import { mulberry32 } from '@/test/ink/shapeCorpus';
import { strokeBounds } from './hit';
import { outlineStroke, strokeSpine } from './outline';
import {
  findScribbleEraseTargets,
  isScribbleStroke,
  SCRIBBLE_CONFIG,
  SCRIBBLE_TOOLS,
  type ScribbleCandidate,
  type ScribbleConfig,
} from './scribble';
import { TOOL, type ShapeFit, type StrokeData, type ToolCode } from './types';

type P = readonly [number, number];

/** The defaults with the length rule off, to isolate the reversal rules. */
const NO_RATIO: ScribbleConfig = { ...SCRIBBLE_CONFIG, minPathDiagRatio: 0 };

function at<T>(a: readonly T[], i: number): T {
  const v = a[i];
  if (v === undefined) throw new Error(`no item ${String(i)}`);
  return v;
}

interface PolyOptions {
  readonly tool?: ToolCode | undefined;
  readonly times?: readonly number[] | undefined;
  readonly width?: number | undefined;
  readonly shape?: ShapeFit | undefined;
}

/** A stroke with one sample at each point, `times` in ms (40 ms apart by default). */
function poly(points: readonly P[], o: PolyOptions = {}): StrokeData {
  return makeStroke({
    tool: o.tool ?? TOOL.ballpoint,
    style: { width: o.width ?? 2 },
    x: points.map((p) => p[0]),
    y: points.map((p) => p[1]),
    t: o.times ?? points.map((_, i) => i * 40),
    ...(o.shape === undefined ? {} : { shape: o.shape }),
  });
}

/** Straight segments through `keys` sampled every `step` pt, the times running linearly between `times`. */
function dense(keys: readonly P[], times: readonly number[], step = 2): { pts: P[]; t: number[] } {
  const pts: P[] = [at(keys, 0)];
  const t: number[] = [at(times, 0)];
  for (let i = 1; i < keys.length; i++) {
    const [ax, ay] = at(keys, i - 1);
    const [bx, by] = at(keys, i);
    const t0 = at(times, i - 1);
    const t1 = at(times, i);
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= n; k++) {
      pts.push(k === n ? [bx, by] : [ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
      t.push(t0 + ((t1 - t0) * k) / n);
    }
  }
  return { pts, t };
}

/** A densely sampled stroke through `keys`, `ms` per segment. */
function through(keys: readonly P[], ms = 40, o: PolyOptions = {}): StrokeData {
  const { pts, t } = dense(
    keys,
    keys.map((_, i) => i * ms),
  );
  return poly(pts, { ...o, times: t });
}

function line(a: P, b: P, tool: ToolCode = TOOL.ballpoint): StrokeData {
  return through([a, b], Math.max(8, Math.hypot(b[0] - a[0], b[1] - a[1]) * 4), { tool });
}

/** A polyline from `start`, first heading `heading` (degrees, y down), `legs` long, turning by each angle. */
function turnPath(
  start: P,
  heading: number,
  legs: readonly number[],
  turns: readonly number[],
): P[] {
  const out: P[] = [start];
  let [x, y] = start;
  let h = heading;
  legs.forEach((len, i) => {
    x += len * Math.cos((h * Math.PI) / 180);
    y += len * Math.sin((h * Math.PI) / 180);
    out.push([x, y]);
    h += turns[i] ?? 0;
  });
  return out;
}

/** A zigzag of `legs` straight legs `len` long, from (0, 0) eastwards, turning `turn`° each way in turn. */
function zigzag(legs: number, len = 200, turn = 178): P[] {
  return turnPath(
    [0, 0],
    0,
    Array.from({ length: legs }, () => len),
    Array.from({ length: legs - 1 }, (_, i) => (i % 2 === 0 ? turn : -turn)),
  );
}

/** Spine length over the bounds diagonal (rule 2's ratio). */
function ratioOf(stroke: StrokeData): number {
  const s = strokeSpine(stroke);
  let len = 0;
  for (let i = 1; i < s.x.length; i++) {
    len += Math.hypot((s.x[i] ?? 0) - (s.x[i - 1] ?? 0), (s.y[i] ?? 0) - (s.y[i - 1] ?? 0));
  }
  const b = strokeBounds(stroke);
  return len / Math.hypot(b.w, b.h);
}

/** The heading turn in degrees at spine point `i` (positions snapped as stored). */
function turnAt(stroke: StrokeData, i: number): number {
  const s = strokeSpine(stroke);
  const ax = (s.x[i] ?? 0) - (s.x[i - 1] ?? 0);
  const ay = (s.y[i] ?? 0) - (s.y[i - 1] ?? 0);
  const bx = (s.x[i + 1] ?? 0) - (s.x[i] ?? 0);
  const by = (s.y[i + 1] ?? 0) - (s.y[i] ?? 0);
  const cos = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by));
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

/** The scribble's erase targets among `targets` (ids `t0`, `t1`, … in order). */
function erase(
  scribble: StrokeData,
  targets: readonly StrokeData[],
  config?: ScribbleConfig,
): string[] {
  const candidates: ScribbleCandidate[] = targets.map((stroke, i) => ({
    id: `t${String(i)}`,
    stroke,
  }));
  return findScribbleEraseTargets(
    { stroke: scribble, outline: outlineStroke(scribble), bounds: strokeBounds(scribble) },
    candidates,
    config,
  );
}

/** Points on a circle every `step` pt, from `from`° through `sweep`° (y down, 0° east). */
function circle(cx: number, cy: number, r: number, from = 0, sweep = 360, step = 2): P[] {
  const n = Math.max(8, Math.ceil(((Math.abs(sweep) / 360) * 2 * Math.PI * r) / step));
  return Array.from({ length: n + 1 }, (_, k) => {
    const a = ((from + (sweep * k) / n) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  });
}

/** A scribble of `legs` near-vertical legs `height` tall, `pitch` apart, from (x0, y0); 40 ms per leg. */
function vzig(
  o: { legs?: number; pitch?: number; height?: number; tool?: ToolCode } = {},
): StrokeData {
  const legs = o.legs ?? 8;
  const pitch = o.pitch ?? 6;
  const h = o.height ?? 100;
  const keys = Array.from(
    { length: legs + 1 },
    (_, i) => [i * pitch, i % 2 === 0 ? 0 : h] as const,
  );
  return through(keys, 40, { tool: o.tool });
}

describe('[INK-6] SCRIBBLE_CONFIG', () => {
  it('holds the ADR-0006 §4 thresholds, frozen', () => {
    expect(SCRIBBLE_CONFIG).toEqual({
      minReversals: 3,
      turnAngleDeg: 150,
      windowMs: 700,
      minPathDiagRatio: 4,
      boxInflatePt: 4,
      targetOverlapRatio: 0.5,
    });
    expect(Object.isFrozen(SCRIBBLE_CONFIG)).toBe(true);
  });

  it('allows the ballpoint, fountain pen, fineliner and pencil only', () => {
    expect([...SCRIBBLE_TOOLS].sort()).toEqual([
      TOOL.ballpoint,
      TOOL.fountain,
      TOOL.fineliner,
      TOOL.pencil,
    ]);
  });
});

describe('[INK-6] isScribbleStroke', () => {
  const five = zigzag(5);

  it('accepts a zigzag from each scribble pen, never from the highlighter or tape', () => {
    for (const tool of [TOOL.ballpoint, TOOL.fountain, TOOL.fineliner, TOOL.pencil]) {
      expect(isScribbleStroke(poly(five, { tool }))).toBe(true);
    }
    for (const tool of [TOOL.highlighter, TOOL.tape]) {
      expect(isScribbleStroke(poly(five, { tool }))).toBe(false);
    }
  });

  it('skips a stroke snapped to a shape', () => {
    expect(isScribbleStroke(poly(five, { shape: { kind: 2, params: five.flat() } }))).toBe(false);
  });

  it('needs at least four spine points', () => {
    const three = poly(zigzag(2));
    expect(isScribbleStroke(three, { ...NO_RATIO, minReversals: 1 })).toBe(false);
    expect(isScribbleStroke(poly(zigzag(3)), { ...NO_RATIO, minReversals: 1 })).toBe(true);
  });

  it('counts a turn of more than turnAngleDeg as a reversal (±0.1°)', () => {
    const legs = [200, 200, 200, 200, 200, 200];
    const times = [0, 50, 100, 150, 200, 250, 300];
    const turning = (deg: number) =>
      poly(turnPath([0, 0], 0, legs, [178, -178, deg, -178, 178]), { times });
    const sharp = turning(150.1);
    const blunt = turning(149.9);
    expect(turnAt(sharp, 3)).toBeGreaterThan(150);
    expect(turnAt(sharp, 3)).toBeLessThan(150.2);
    expect(turnAt(blunt, 3)).toBeLessThan(150);
    expect(turnAt(blunt, 3)).toBeGreaterThan(149.8);
    expect(ratioOf(blunt)).toBeGreaterThan(4);
    expect(isScribbleStroke(sharp)).toBe(true);
    expect(isScribbleStroke(blunt)).toBe(false);
    const turn = turnAt(sharp, 3);
    expect(isScribbleStroke(sharp, { ...SCRIBBLE_CONFIG, turnAngleDeg: turn - 0.1 })).toBe(true);
    expect(isScribbleStroke(sharp, { ...SCRIBBLE_CONFIG, turnAngleDeg: turn + 0.1 })).toBe(false);
  });

  it('needs minReversals reversals in one back-and-forth run', () => {
    const two = poly(zigzag(3));
    const three = poly(zigzag(4));
    expect(isScribbleStroke(two, NO_RATIO)).toBe(false);
    expect(isScribbleStroke(two, { ...NO_RATIO, minReversals: 2 })).toBe(true);
    expect(isScribbleStroke(three, NO_RATIO)).toBe(true);
    expect(isScribbleStroke(three, { ...NO_RATIO, minReversals: 4 })).toBe(false);
  });

  it('needs the reversals within windowMs (±1 ms)', () => {
    // Reversals at 100, 400, 100 + w and 400 + w ms: both runs of three span exactly w.
    const timed = (w: number) => poly(five, { times: [0, 100, 400, 100 + w, 400 + w, 500 + w] });
    expect(isScribbleStroke(timed(699))).toBe(true);
    expect(isScribbleStroke(timed(700))).toBe(true);
    expect(isScribbleStroke(timed(701))).toBe(false);
    expect(isScribbleStroke(timed(701), { ...SCRIBBLE_CONFIG, windowMs: 701 })).toBe(true);
    expect(isScribbleStroke(timed(700), { ...SCRIBBLE_CONFIG, windowMs: 699 })).toBe(false);
  });

  it('needs a path minPathDiagRatio times its bounds diagonal (±0.01)', () => {
    // A lead-in of length d before the zigzag lowers the ratio as d grows.
    const led = (d: number) =>
      poly([[0, -d], ...five], { times: [0, 60, 110, 160, 210, 260, 310] });
    const near = (target: number) => {
      let lo = 0;
      let hi = 800;
      for (let i = 0; i < 50; i++) {
        const mid = (lo + hi) / 2;
        if (ratioOf(led(mid)) > target) lo = mid;
        else hi = mid;
      }
      return led(lo);
    };
    const above = near(4.0075);
    const below = near(3.9925);
    expect(ratioOf(above)).toBeGreaterThan(4.005);
    expect(ratioOf(above)).toBeLessThan(4.01);
    expect(ratioOf(below)).toBeGreaterThan(3.99);
    expect(ratioOf(below)).toBeLessThan(3.995);
    expect(isScribbleStroke(above)).toBe(true);
    expect(isScribbleStroke(below)).toBe(false);
    const r = ratioOf(above);
    expect(isScribbleStroke(above, { ...SCRIBBLE_CONFIG, minPathDiagRatio: r - 0.01 })).toBe(true);
    expect(isScribbleStroke(above, { ...SCRIBBLE_CONFIG, minPathDiagRatio: r + 0.01 })).toBe(false);
  });

  it('rejects round arches (cursive m and n) but accepts slightly rounded scribble tips', () => {
    expect(isScribbleStroke(meander(2, 40, 12))).toBe(true);
    expect(isScribbleStroke(meander(5, 40, 12))).toBe(false);
  });

  it('rejects loops that keep turning one way (coils, cursive l and e)', () => {
    const c = coil(8);
    expect(ratioOf(c)).toBeGreaterThan(4);
    expect(isScribbleStroke(c)).toBe(false);
  });

  it('needs near-straight legs between the reversals', () => {
    expect(isScribbleStroke(curly(2))).toBe(true);
    expect(isScribbleStroke(curly(7))).toBe(false);
  });
});

/** Vertical legs joined by semicircular tips of radius `r`, `span` pt tall overall, `ms` per leg. */
function meander(r: number, span: number, legs: number, ms = 30): StrokeData {
  const pts: P[] = [];
  const t: number[] = [];
  const leg = span - 2 * r;
  for (let i = 0; i < legs; i++) {
    const x = i * 2 * r;
    const down = i % 2 === 0;
    const n = Math.max(2, Math.ceil(leg));
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      pts.push([x, down ? r + leg * f : span - r - leg * f]);
      t.push(i * ms + 0.6 * ms * f);
    }
    if (i === legs - 1) break;
    const cy = down ? span - r : r;
    const m = Math.max(6, Math.ceil((Math.PI * r) / 0.5));
    for (let k = 1; k < m; k++) {
      const a = (Math.PI * k) / m;
      pts.push([x + r - r * Math.cos(a), cy + (down ? 1 : -1) * r * Math.sin(a)]);
      t.push(i * ms + 0.6 * ms + (0.4 * ms * k) / m);
    }
  }
  return poly(pts, { times: t });
}

/** A coil of `loops` loops that all turn the same way (a prolate cycloid), 4 ms per point. */
function coil(loops: number, r = 12, advance = 8): StrokeData {
  const per = 64;
  const pts = Array.from({ length: loops * per + 1 }, (_, k) => {
    const a = (2 * Math.PI * k) / per;
    return [(advance * a) / (2 * Math.PI) - r * Math.sin(a), -r * Math.cos(a)] as const;
  });
  return poly(pts, { times: pts.map((_, i) => i * 4) });
}

/** A zigzag of eight 60 pt legs, each with a full loop of radius `curl` at its middle. */
function curly(curl: number): StrokeData {
  const pts: P[] = [[0, 0]];
  for (let i = 0; i < 8; i++) {
    const a: P = [i * 6, i % 2 === 0 ? 0 : 60];
    const b: P = [(i + 1) * 6, i % 2 === 0 ? 60 : 0];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const hx = (b[0] - a[0]) / len;
    const hy = (b[1] - a[1]) / len;
    const half = (k: number, n: number, from: P, to: P) => {
      for (let j = 1; j <= n; j++) {
        pts.push([from[0] + ((to[0] - from[0]) * j) / n, from[1] + ((to[1] - from[1]) * j) / n]);
      }
      return k;
    };
    const mid: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    half(0, 15, a, mid);
    // The loop: centre to the left of the heading, starting and ending at `mid`, leaving along the heading.
    const cx = mid[0] - hy * curl;
    const cy = mid[1] + hx * curl;
    const a0 = Math.atan2(mid[1] - cy, mid[0] - cx);
    const dir = -Math.sin(a0) * hx + Math.cos(a0) * hy > 0 ? 1 : -1;
    const m = Math.max(12, Math.ceil((2 * Math.PI * curl) / 0.5));
    for (let j = 1; j <= m; j++) {
      const ang = a0 + (dir * 2 * Math.PI * j) / m;
      pts.push([cx + curl * Math.cos(ang), cy + curl * Math.sin(ang)]);
    }
    half(0, 15, mid, b);
  }
  return poly(pts, { times: pts.map((_, i) => i * 1.5) });
}

describe('[INK-6] findScribbleEraseTargets', () => {
  const scribble = vzig();
  /** A horizontal line at `y` across the scribble (x −10 … 58 by default). */
  const across = (y: number, x0 = -10, x1 = 58) => line([x0, y], [x1, y]);
  /** A short line inside the inflated box that no leg touches. */
  const beside = line([51, 45], [51, 55]);

  it('erases a stroke the scribble crosses between its tips', () => {
    expect(erase(scribble, [across(50)])).toEqual(['t0']);
  });

  it('erases nothing for a stroke that is not scribble-shaped, or without candidates', () => {
    expect(erase(line([0, 50], [48, 50]), [across(50)])).toEqual([]);
    expect(erase(scribble, [])).toEqual([]);
  });

  it('needs the inks to touch', () => {
    expect(erase(scribble, [beside])).toEqual([]);
  });

  it('returns every stroke it erases, in candidate order', () => {
    expect(erase(scribble, [across(70), beside, across(30)])).toEqual(['t0', 't2']);
  });

  it('erases a stroke at least targetOverlapRatio inside the box inflated by boxInflatePt (±0.01)', () => {
    const sb = strokeBounds(scribble);
    const right = sb.x + sb.w;
    const target = across(50, 20, 80);
    const tb = strokeBounds(target);
    // The target's left end and its height lie inside the box, so the share inside grows with the inflation.
    const share = (right + SCRIBBLE_CONFIG.boxInflatePt - tb.x) / tb.w;
    expect(share).toBeGreaterThan(0.5);
    const withRatio = (targetOverlapRatio: number) =>
      erase(scribble, [target], { ...SCRIBBLE_CONFIG, targetOverlapRatio });
    expect(withRatio(share - 0.01)).toEqual(['t0']);
    expect(withRatio(share + 0.01)).toEqual([]);
    const half = tb.x + tb.w / 2 - right;
    const withInflation = (boxInflatePt: number) =>
      erase(scribble, [target], { ...SCRIBBLE_CONFIG, boxInflatePt });
    expect(withInflation(half + 0.01)).toEqual(['t0']);
    expect(withInflation(half - 0.01)).toEqual([]);
  });

  it('puts the default boundary at half the bounds inside a 4 pt box (±0.01 pt)', () => {
    const sb = strokeBounds(scribble);
    const right = sb.x + sb.w;
    // The target's bounds are centred on (20 + end) / 2: half lies inside once the box reaches that centre.
    const centredAt = (out: number) =>
      across(50, 20, Math.ceil(64 * (2 * (right + out) - 20)) / 64);
    const centre = (s: StrokeData) => {
      const b = strokeBounds(s);
      return b.x + b.w / 2 - right;
    };
    const inside = centredAt(3.991);
    const outside = centredAt(4.001);
    expect(centre(inside)).toBeGreaterThanOrEqual(3.99);
    expect(centre(inside)).toBeLessThan(4);
    expect(centre(outside)).toBeGreaterThan(4);
    expect(centre(outside)).toBeLessThanOrEqual(4.01);
    expect(erase(scribble, [inside])).toEqual(['t0']);
    expect(erase(scribble, [outside])).toEqual([]);
  });

  it('keeps a stroke the scribble reaches only at its turning tips', () => {
    expect(erase(scribble, [across(100), across(50)])).toEqual(['t1']);
  });

  it('erases nothing when most tips land on strokes it keeps (hatching a band)', () => {
    expect(erase(scribble, [across(0), across(100), across(50)])).toEqual([]);
  });

  it('keeps a closed stroke holding the scribble it shades, but erases an open one', () => {
    // Hatching inside a circle, its tips on the circle at the top and 15 pt past it at the bottom (more than the
    // tip distance, both inks and the slack, so the open stroke is crossed mid-leg).
    const keys = Array.from({ length: 9 }, (_, k) => {
      const x = 26 + 6 * k;
      const half = Math.sqrt(40 * 40 - (x - 50) ** 2);
      return [x, k % 2 === 0 ? 50 - half : 50 + half + 15] as const;
    });
    const hatch = through(keys, 50);
    expect(isScribbleStroke(hatch)).toBe(true);
    const ring = through(circle(50, 50, 40), 4);
    const cee = through(circle(50, 50, 40, 45, 270), 4);
    expect(erase(hatch, [ring])).toEqual([]);
    expect(erase(hatch, [cee])).toEqual(['t0']);
  });

  it('keeps a scribble-shaped stroke it crosses (cross-hatching) but erases a plain one', () => {
    const keys = Array.from({ length: 9 }, (_, k) => [k % 2 === 0 ? -4 : 52, 10 + 10 * k] as const);
    const second = through(keys, 40);
    expect(isScribbleStroke(second)).toBe(true);
    expect(erase(second, [scribble])).toEqual([]);
    expect(erase(second, [line([24, 5], [24, 95])])).toEqual(['t0']);
  });

  it('erases with a pencil scribble: its outline is the body, and the grain holes never count (B1p)', () => {
    const pencil = vzig({ tool: TOOL.pencil });
    const outline = outlineStroke(pencil);
    expect(outline.points.length).toBeGreaterThan(0);
    expect(outline.bodyContours).toBe(1);
    expect(erase(pencil, [across(50)])).toEqual(['t0']);
    expect(erase(pencil, [line([-10, 50], [58, 50], TOOL.pencil)])).toEqual(['t0']);
    expect(erase(pencil, [beside])).toEqual([]);
  });

  it('tests a scribble that has no outline by its spine against each target outline', () => {
    const noOutline = { points: new Float64Array(0), contours: new Uint32Array(0) };
    const scribble = vzig();
    const run = (targets: readonly StrokeData[]) =>
      findScribbleEraseTargets(
        { stroke: scribble, outline: noOutline, bounds: strokeBounds(scribble) },
        targets.map((stroke, i) => ({ id: `t${String(i)}`, stroke })),
      );
    expect(run([across(50)])).toEqual(['t0']);
    expect(run([line([-10, 50], [58, 50], TOOL.pencil)])).toEqual(['t0']);
    expect(run([beside])).toEqual([]);
  });

  it('never erases with the highlighter or tape', () => {
    expect(erase(vzig({ tool: TOOL.highlighter }), [across(50)])).toEqual([]);
    expect(erase(vzig({ tool: TOOL.tape }), [across(50)])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The seeded corpus. Glyph keys are in em (baseline 0, x-height −1, capitals and ascenders −1.8, descenders 0.8):
// `[x, y]` on a smooth curve, `[x, y, 1]` at a corner. Pens sample at 240 Hz and slow down in turns.
// ---------------------------------------------------------------------------------------------------------------

type Keys = readonly (readonly number[])[];
type Glyph = readonly Keys[];

const BOWL: Keys = [
  [0.5, -0.75],
  [0.3, -1],
  [0.08, -0.5],
  [0.25, 0],
  [0.48, -0.3],
];
const DOT = (x: number, y: number): Keys => [
  [x, y],
  [x + 0.02, y - 0.02],
];

const PRINT: Readonly<Record<string, Glyph>> = {
  a: [
    [
      [0.5, -0.75],
      [0.3, -1],
      [0.08, -0.6],
      [0.2, -0.02],
      [0.45, -0.25],
      [0.5, -1, 1],
      [0.52, 0],
    ],
  ],
  b: [
    [
      [0.08, -1.8],
      [0.08, 0, 1],
      [0.1, -0.6],
      [0.3, -1],
      [0.5, -0.6],
      [0.35, 0],
      [0.08, -0.1],
    ],
  ],
  c: [
    [
      [0.5, -0.85],
      [0.3, -1],
      [0.08, -0.5],
      [0.3, 0],
      [0.5, -0.15],
    ],
  ],
  d: [
    BOWL,
    [
      [0.5, -1.8],
      [0.5, 0],
    ],
  ],
  e: [
    [
      [0.1, -0.5],
      [0.5, -0.55],
      [0.35, -1],
      [0.08, -0.6],
      [0.2, -0.05],
      [0.5, -0.15],
    ],
  ],
  f: [
    [
      [0.5, -1.7],
      [0.3, -1.8],
      [0.2, -1.5],
      [0.2, 0],
    ],
    [
      [0.05, -1],
      [0.4, -1],
    ],
  ],
  g: [
    BOWL,
    [
      [0.5, -1],
      [0.5, 0.6],
      [0.3, 0.8],
      [0.1, 0.65],
    ],
  ],
  h: [
    [
      [0.08, -1.8],
      [0.08, 0],
    ],
    [
      [0.08, -0.6],
      [0.3, -1],
      [0.5, -0.7],
      [0.5, 0],
    ],
  ],
  i: [
    [
      [0.1, -1],
      [0.1, 0],
    ],
    DOT(0.1, -1.4),
  ],
  j: [
    [
      [0.3, -1],
      [0.3, 0.6],
      [0.15, 0.8],
      [0, 0.6],
    ],
    DOT(0.3, -1.4),
  ],
  k: [
    [
      [0.08, -1.8],
      [0.08, 0],
    ],
    [
      [0.45, -1, 1],
      [0.1, -0.45, 1],
      [0.45, 0],
    ],
  ],
  l: [
    [
      [0.1, -1.8],
      [0.1, 0],
    ],
  ],
  m: [
    [
      [0.05, -1],
      [0.05, 0, 1],
      [0.06, -0.7],
      [0.25, -1],
      [0.4, -0.7],
      [0.4, 0, 1],
      [0.41, -0.7],
      [0.6, -1],
      [0.75, -0.7],
      [0.75, 0],
    ],
  ],
  n: [
    [
      [0.08, -1],
      [0.08, 0, 1],
      [0.09, -0.6],
      [0.3, -1],
      [0.5, -0.7],
      [0.5, 0],
    ],
  ],
  o: [
    [
      [0.3, -1],
      [0.06, -0.5],
      [0.3, 0],
      [0.54, -0.5],
      [0.3, -1],
    ],
  ],
  p: [
    [
      [0.08, -1],
      [0.08, 0.8],
    ],
    [
      [0.08, -0.8],
      [0.3, -1],
      [0.52, -0.5],
      [0.3, 0],
      [0.08, -0.2],
    ],
  ],
  q: [
    BOWL,
    [
      [0.5, -1],
      [0.5, 0.8, 1],
      [0.65, 0.65],
    ],
  ],
  r: [
    [
      [0.08, -1],
      [0.08, 0, 1],
      [0.09, -0.6],
      [0.3, -0.98],
      [0.5, -0.9],
    ],
  ],
  s: [
    [
      [0.5, -0.9],
      [0.3, -1],
      [0.08, -0.75],
      [0.3, -0.5],
      [0.52, -0.25],
      [0.3, 0],
      [0.05, -0.1],
    ],
  ],
  t: [
    [
      [0.25, -1.5],
      [0.25, -0.1],
      [0.4, 0],
    ],
    [
      [0.05, -1],
      [0.48, -1],
    ],
  ],
  u: [
    [
      [0.08, -1],
      [0.08, -0.3],
      [0.28, 0],
      [0.5, -0.3],
      [0.5, -1, 1],
      [0.52, 0],
    ],
  ],
  v: [
    [
      [0, -1],
      [0.3, 0, 1],
      [0.6, -1],
    ],
  ],
  w: [
    [
      [0, -1],
      [0.2, 0, 1],
      [0.4, -0.8, 1],
      [0.6, 0, 1],
      [0.8, -1],
    ],
  ],
  x: [
    [
      [0, -1],
      [0.55, 0],
    ],
    [
      [0.55, -1],
      [0, 0],
    ],
  ],
  y: [
    [
      [0, -1],
      [0.3, 0],
    ],
    [
      [0.6, -1],
      [0.15, 0.8],
    ],
  ],
  z: [
    [
      [0, -1],
      [0.55, -1, 1],
      [0, 0, 1],
      [0.6, 0],
    ],
  ],
  A: [
    [
      [0, 0],
      [0.4, -1.8, 1],
      [0.8, 0],
    ],
    [
      [0.18, -0.7],
      [0.62, -0.7],
    ],
  ],
  E: [
    [
      [0.7, -1.8],
      [0, -1.8, 1],
      [0, 0, 1],
      [0.7, 0],
    ],
    [
      [0, -0.9],
      [0.55, -0.9],
    ],
  ],
  H: [
    [
      [0, -1.8],
      [0, 0],
    ],
    [
      [0.7, -1.8],
      [0.7, 0],
    ],
    [
      [0, -0.9],
      [0.7, -0.9],
    ],
  ],
  I: [
    [
      [0.1, -1.8],
      [0.1, 0],
    ],
  ],
  K: [
    [
      [0, -1.8],
      [0, 0],
    ],
    [
      [0.7, -1.8, 1],
      [0.05, -0.8, 1],
      [0.75, 0],
    ],
  ],
  M: [
    [
      [0, 0],
      [0.05, -1.8, 1],
      [0.45, -0.6, 1],
      [0.85, -1.8, 1],
      [0.9, 0],
    ],
  ],
  N: [
    [
      [0, 0],
      [0, -1.8, 1],
      [0.7, 0, 1],
      [0.7, -1.8],
    ],
  ],
  S: [
    [
      [0.7, -1.6],
      [0.4, -1.8],
      [0.05, -1.4],
      [0.4, -0.9],
      [0.75, -0.4],
      [0.4, 0],
      [0, -0.25],
    ],
  ],
  V: [
    [
      [0, -1.8],
      [0.4, 0, 1],
      [0.8, -1.8],
    ],
  ],
  W: [
    [
      [0, -1.8],
      [0.25, 0, 1],
      [0.5, -1.2, 1],
      [0.75, 0, 1],
      [1, -1.8],
    ],
  ],
  X: [
    [
      [0, -1.8],
      [0.8, 0],
    ],
    [
      [0.8, -1.8],
      [0, 0],
    ],
  ],
  Z: [
    [
      [0, -1.8],
      [0.8, -1.8, 1],
      [0, 0, 1],
      [0.85, 0],
    ],
  ],
  '0': [
    [
      [0.4, -1.8],
      [0.05, -0.9],
      [0.4, 0],
      [0.75, -0.9],
      [0.4, -1.8],
    ],
  ],
  '1': [
    [
      [0.1, -1.5],
      [0.35, -1.8, 1],
      [0.35, 0],
    ],
  ],
  '2': [
    [
      [0.05, -1.4],
      [0.4, -1.8],
      [0.7, -1.4],
      [0.05, 0, 1],
      [0.75, 0],
    ],
  ],
  '3': [
    [
      [0.05, -1.6],
      [0.4, -1.8],
      [0.65, -1.4],
      [0.3, -0.95, 1],
      [0.7, -0.5],
      [0.4, 0],
      [0.05, -0.25],
    ],
  ],
  '4': [
    [
      [0.55, 0],
      [0.55, -1.8, 1],
      [0, -0.5, 1],
      [0.8, -0.5],
    ],
  ],
  '5': [
    [
      [0.7, -1.8],
      [0.1, -1.8, 1],
      [0.05, -1, 1],
      [0.5, -1.1],
      [0.75, -0.5],
      [0.4, 0],
      [0.05, -0.2],
    ],
  ],
  '7': [
    [
      [0, -1.8],
      [0.75, -1.8, 1],
      [0.25, 0],
    ],
  ],
  '8': [
    [
      [0.4, -0.95],
      [0.1, -1.4],
      [0.4, -1.8],
      [0.7, -1.4],
      [0.4, -0.95],
      [0.05, -0.45],
      [0.4, 0],
      [0.75, -0.45],
      [0.4, -0.95],
    ],
  ],
  '.': [DOT(0.1, -0.05)],
  '+': [
    [
      [0, -0.5],
      [0.8, -0.5],
    ],
    [
      [0.4, -0.9],
      [0.4, -0.1],
    ],
  ],
  '−': [
    [
      [0, -0.5],
      [0.8, -0.5],
    ],
  ],
  '=': [
    [
      [0, -0.7],
      [0.8, -0.7],
    ],
    [
      [0, -0.3],
      [0.8, -0.3],
    ],
  ],
  '×': [
    [
      [0.05, -0.85],
      [0.65, -0.15],
    ],
    [
      [0.65, -0.85],
      [0.05, -0.15],
    ],
  ],
  '÷': [
    [
      [0, -0.5],
      [0.8, -0.5],
    ],
    DOT(0.4, -0.85),
    DOT(0.4, -0.15),
  ],
  '∫': [
    [
      [0.6, -2],
      [0.45, -2.1],
      [0.35, -1.8],
      [0.3, 0.2],
      [0.2, 0.5],
      [0.05, 0.4],
    ],
  ],
  '√': [
    [
      [0, -0.6],
      [0.15, -0.7, 1],
      [0.35, 0.2, 1],
      [0.6, -1.9, 1],
      [1.6, -1.9],
    ],
  ],
  π: [
    [
      [0, -1],
      [0.9, -1],
    ],
    [
      [0.25, -1],
      [0.2, 0],
    ],
    [
      [0.65, -1],
      [0.7, 0],
    ],
  ],
  '∞': [
    [
      [0.5, -0.5],
      [0.25, -0.85],
      [0, -0.5],
      [0.25, -0.15],
      [0.5, -0.5],
      [0.75, -0.85],
      [1, -0.5],
      [0.75, -0.15],
      [0.5, -0.5],
    ],
  ],
  '→': [
    [
      [0, -0.5],
      [1.2, -0.5],
    ],
    [
      [0.95, -0.75, 1],
      [1.2, -0.5, 1],
      [0.95, -0.25],
    ],
  ],
  Δ: [
    [
      [0.4, -1.8],
      [0, 0, 1],
      [0.85, 0, 1],
      [0.4, -1.8],
    ],
  ],
  Σ: [
    [
      [0.8, -1.8],
      [0, -1.8, 1],
      [0.5, -0.9, 1],
      [0, 0, 1],
      [0.8, 0],
    ],
  ],
  '(': [
    [
      [0.3, -1.9],
      [0.05, -0.8],
      [0.3, 0.3],
    ],
  ],
  ')': [
    [
      [0, -1.9],
      [0.25, -0.8],
      [0, 0.3],
    ],
  ],
  '²': [
    [
      [0.03, -1.65],
      [0.25, -1.9],
      [0.42, -1.65],
      [0.03, -1, 1],
      [0.45, -1],
    ],
  ],
  十: [
    [
      [0, -0.9],
      [1, -0.9],
    ],
    [
      [0.5, -1.8],
      [0.5, 0.2],
    ],
  ],
  口: [
    [
      [0, -1.6],
      [0, 0],
    ],
    [
      [0, -1.6],
      [0.9, -1.6, 1],
      [0.9, 0],
    ],
    [
      [0, 0],
      [0.9, 0],
    ],
  ],
  田: [
    [
      [0, -1.6],
      [0, 0],
    ],
    [
      [0, -1.6],
      [0.9, -1.6, 1],
      [0.9, 0],
    ],
    [
      [0.45, -1.6],
      [0.45, 0],
    ],
    [
      [0, -0.8],
      [0.9, -0.8],
    ],
    [
      [0, 0],
      [0.9, 0],
    ],
  ],
  木: [
    [
      [0, -1.2],
      [1, -1.2],
    ],
    [
      [0.5, -1.9],
      [0.5, 0.2],
    ],
    [
      [0.5, -1.2],
      [0.05, 0],
    ],
    [
      [0.5, -1.2],
      [0.95, 0],
    ],
  ],
  永: [
    [
      [0.45, -1.9],
      [0.55, -1.75],
    ],
    [
      [0.5, -1.6],
      [0.5, 0, 1],
      [0.35, -0.15],
    ],
    [
      [0.15, -1.1],
      [0.4, -1.1, 1],
      [0.1, -0.4],
    ],
    [
      [0.85, -1.3],
      [0.6, -0.9, 1],
      [1, 0],
    ],
  ],
  乙: [
    [
      [0.1, -1.6],
      [0.8, -1.6, 1],
      [0.1, -0.2, 1],
      [0.3, 0],
      [0.9, 0],
      [0.95, -0.3],
    ],
  ],
  弓: [
    [
      [0.1, -1.7],
      [0.8, -1.7, 1],
      [0.8, -1.2, 1],
      [0.15, -1.2, 1],
      [0.1, -0.6, 1],
      [0.85, -0.6, 1],
      [0.8, 0.1],
      [0.6, 0.2],
    ],
  ],
  あ: [
    [
      [0.1, -1.3],
      [0.8, -1.35],
    ],
    [
      [0.4, -1.7],
      [0.45, -0.1],
    ],
    [
      [0.6, -1],
      [0.35, -0.2],
      [0.1, -0.4],
      [0.4, -0.9],
      [0.9, -0.6],
      [0.75, -0.1],
      [0.5, 0],
    ],
  ],
  の: [
    [
      [0.45, -1.1],
      [0.3, -0.2],
      [0.05, -0.5],
      [0.3, -1.2],
      [0.8, -1],
      [0.85, -0.3],
      [0.55, 0.05],
    ],
  ],
};

/** Joined letters: each starts at its entry (dropped after the first letter) and ends at its exit. */
const CURSIVE: Readonly<Record<string, { readonly keys: Keys; readonly marks?: Glyph }>> = {
  a: {
    keys: [
      [0, 0],
      [0.3, -0.75],
      [0.48, -0.95],
      [0.3, -1],
      [0.1, -0.75],
      [0.12, -0.15],
      [0.32, -0.3],
      [0.5, -1, 1],
      [0.48, -0.2],
      [0.58, 0],
      [0.72, -0.25],
    ],
  },
  c: {
    keys: [
      [0, 0],
      [0.3, -0.75],
      [0.52, -0.9],
      [0.38, -1],
      [0.14, -0.75],
      [0.12, -0.2],
      [0.32, 0],
      [0.6, -0.25],
    ],
  },
  d: {
    keys: [
      [0, 0],
      [0.3, -0.75],
      [0.48, -0.95],
      [0.3, -1],
      [0.1, -0.75],
      [0.12, -0.15],
      [0.32, -0.3],
      [0.52, -1.8, 1],
      [0.5, -0.2],
      [0.6, 0],
      [0.74, -0.25],
    ],
  },
  e: {
    keys: [
      [0, 0],
      [0.3, -0.4],
      [0.42, -0.75],
      [0.3, -0.95],
      [0.14, -0.65],
      [0.16, -0.15],
      [0.34, 0],
      [0.56, -0.25],
    ],
  },
  g: {
    keys: [
      [0, 0],
      [0.3, -0.75],
      [0.48, -0.95],
      [0.3, -1],
      [0.1, -0.75],
      [0.12, -0.15],
      [0.32, -0.3],
      [0.5, -1, 1],
      [0.48, 0.55],
      [0.32, 0.8],
      [0.2, 0.6],
      [0.42, 0.2],
      [0.66, -0.15],
    ],
  },
  h: {
    keys: [
      [0, 0],
      [0.25, -1.1],
      [0.32, -1.6],
      [0.22, -1.8],
      [0.1, -1.55],
      [0.08, 0, 1],
      [0.14, -0.7],
      [0.32, -1],
      [0.48, -0.7],
      [0.48, -0.15],
      [0.6, 0],
      [0.74, -0.25],
    ],
  },
  i: {
    keys: [
      [0, 0],
      [0.14, -1, 1],
      [0.14, -0.15],
      [0.24, 0],
      [0.4, -0.25],
    ],
    marks: [DOT(0.17, -1.45)],
  },
  l: {
    keys: [
      [0, 0],
      [0.26, -0.9],
      [0.32, -1.55],
      [0.22, -1.8],
      [0.12, -1.5],
      [0.12, -0.2],
      [0.24, 0],
      [0.4, -0.25],
    ],
  },
  m: {
    keys: [
      [0, 0],
      [0.12, -1, 1],
      [0.12, 0, 1],
      [0.17, -0.72],
      [0.28, -1],
      [0.39, -0.72],
      [0.4, 0, 1],
      [0.45, -0.72],
      [0.56, -1],
      [0.67, -0.72],
      [0.68, -0.12],
      [0.78, 0],
      [0.9, -0.25],
    ],
  },
  n: {
    keys: [
      [0, 0],
      [0.12, -1, 1],
      [0.12, 0, 1],
      [0.17, -0.72],
      [0.28, -1],
      [0.39, -0.72],
      [0.4, -0.12],
      [0.5, 0],
      [0.62, -0.25],
    ],
  },
  o: {
    keys: [
      [0, 0],
      [0.3, -0.75],
      [0.46, -0.95],
      [0.28, -1],
      [0.1, -0.65],
      [0.2, -0.05],
      [0.4, -0.35],
      [0.46, -0.95],
      [0.6, -0.9],
      [0.72, -0.85],
    ],
  },
  r: {
    keys: [
      [0, 0],
      [0.14, -0.95, 1],
      [0.26, -0.85],
      [0.36, -0.95, 1],
      [0.34, -0.2],
      [0.44, 0],
      [0.58, -0.25],
    ],
  },
  s: {
    keys: [
      [0, 0],
      [0.22, -1, 1],
      [0.36, -0.45],
      [0.26, -0.05],
      [0.08, -0.12, 1],
      [0.3, 0],
      [0.52, -0.25],
    ],
  },
  t: {
    keys: [
      [0, 0],
      [0.16, -1.5, 1],
      [0.13, -0.15],
      [0.23, 0],
      [0.4, -0.25],
    ],
    marks: [
      [
        [-0.05, -1],
        [0.42, -1.02],
      ],
    ],
  },
  u: {
    keys: [
      [0, 0],
      [0.1, -1, 1],
      [0.08, -0.2],
      [0.2, 0],
      [0.36, -0.4],
      [0.44, -1, 1],
      [0.42, -0.15],
      [0.52, 0],
      [0.64, -0.25],
    ],
  },
  v: {
    keys: [
      [0, 0],
      [0.1, -0.9],
      [0.15, -1, 1],
      [0.28, 0, 1],
      [0.42, -1, 1],
      [0.52, -0.95],
      [0.62, -0.9],
    ],
  },
  w: {
    keys: [
      [0, 0],
      [0.1, -1, 1],
      [0.2, 0, 1],
      [0.32, -0.8, 1],
      [0.44, 0, 1],
      [0.56, -1, 1],
      [0.66, -0.95],
      [0.76, -0.9],
    ],
  },
  y: {
    keys: [
      [0, 0],
      [0.1, -1, 1],
      [0.08, -0.2],
      [0.2, 0],
      [0.36, -0.4],
      [0.44, -1, 1],
      [0.42, 0.55],
      [0.28, 0.8],
      [0.16, 0.6],
      [0.42, 0.2],
      [0.64, -0.15],
    ],
  },
};

const CURSIVE_WORDS = [
  'minimum',
  'summer',
  'mummy',
  'common',
  'million',
  'willow',
  'www',
  'vivid',
  'annum',
  'union',
  'swim',
  'mania',
  'venue',
  'hello',
  'all',
  'lemma',
  'minimal',
  'write',
  'more',
  'notes',
  'the',
  'and',
  'in',
  'is',
  'will',
  'every',
  'summary',
  'community',
  'immune',
  'nominal',
  'unanimous',
  'momentum',
  'luminous',
  'terminal',
  'dimension',
  'commission',
  'minutes',
  'annually',
  'wavy',
  'swivel',
  'review',
  'window',
  'vowel',
  'awning',
  'yummy',
  'eleven',
  'level',
  'cello',
  'hill',
];
const PRINT_WORDS = [
  'zigzag',
  'maximum',
  'wizard',
  'jazz',
  'quiz',
  'physics',
  'algebra',
  'wave',
  'mnemonic',
  'mmm',
  'www',
  'mum',
  'menu',
  'when',
  'mix',
  'buzz',
  'fuzzy',
  'kiwi',
  'notes',
  'lemma',
  'proof',
  'graph',
  'MAN',
  'WAVE',
  'NEWS',
  'ZEN',
  'HAVE',
  'SEW',
  'KNEW',
  'MMXV',
  'AMEN',
  'WHEN',
  'MINIMUM',
  'ZZZ',
];
const MATH_TOKENS = [
  'x²+y²=1',
  '∫',
  'a×b',
  '√2',
  'π',
  '∞',
  'Δx→0',
  '(a+b)',
  'Σn²',
  '1+2=3',
  '7÷8',
  '−4',
  '0.5',
  'f(x)',
  'e=mc²',
  '2πr',
  '∫∫',
  'n→∞',
  '8×7',
  'x=y',
];
const CJK_TOKENS = ['十口', '田木', '永乙', '弓あ', 'の十', '木木', '口口口', 'ああ', 'のの', '田'];
const LOOP_WORDS = ['eeee', 'llll', 'lele', 'elle', 'cell', 'eel', 'hello', 'level', 'lee'];
const ARCH_WORDS = [
  'mmmm',
  'nnnn',
  'uuuu',
  'mnmn',
  'minimum',
  'annum',
  'mum',
  'nun',
  'www',
  'vvv',
  'wvw',
];

interface Hand {
  readonly xh: number;
  readonly slant: number;
  readonly narrow: number;
  readonly wobble: number;
  readonly speed: number;
  readonly jitter: number;
  readonly tool: ToolCode;
  readonly width: number;
}

const PENS: readonly ToolCode[] = [TOOL.ballpoint, TOOL.fountain, TOOL.fineliner, TOOL.pencil];

function pick<T>(rng: () => number, items: readonly T[]): T {
  return at(items, Math.floor(rng() * items.length));
}

function gauss(rng: () => number): number {
  return Math.sqrt(-2 * Math.log(Math.max(1e-12, rng()))) * Math.cos(2 * Math.PI * rng());
}

/** A writer: x-height 6–14 pt; `fast` writes narrower, pointier letters at up to 0.9 pt/ms. */
function randomHand(rng: () => number, fast = false): Hand {
  return {
    xh: 6 + rng() * 8,
    slant: -0.1 + rng() * 0.45,
    narrow: fast ? 0.65 + rng() * 0.25 : 0.85 + rng() * 0.3,
    wobble: 0.01 + rng() * 0.03,
    speed: fast ? 0.4 + rng() * 0.5 : 0.12 + rng() * 0.38,
    jitter: 0.04 + rng() * 0.08,
    tool: pick(rng, PENS),
    width: 1 + rng() * 2,
  };
}

/** Uniform Catmull-Rom through each run of smooth keys (a corner ends one run and starts the next). */
function spline(keys: Keys, perUnit: number): P[] {
  const out: P[] = [];
  let run: P[] = [];
  const flush = () => {
    if (run.length === 1 && out.length === 0) out.push(at(run, 0));
    for (let i = 0; i + 1 < run.length; i++) {
      const p1 = at(run, i);
      const p2 = at(run, i + 1);
      const p0 = run[i - 1] ?? ([2 * p1[0] - p2[0], 2 * p1[1] - p2[1]] as const);
      const p3 = run[i + 2] ?? ([2 * p2[0] - p1[0], 2 * p2[1] - p1[1]] as const);
      const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * perUnit));
      for (let k = out.length === 0 ? 0 : 1; k <= n; k++) {
        const u = k / n;
        const u2 = u * u;
        const u3 = u2 * u;
        const f = (a: number, b: number, c: number, d: number) =>
          0.5 *
          (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (3 * b - a - 3 * c + d) * u3);
        out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
      }
    }
  };
  keys.forEach((k, i) => {
    const p: P = [k[0] ?? 0, k[1] ?? 0];
    run.push(p);
    if (k[2] === 1 && i > 0 && i < keys.length - 1) {
      flush();
      run = [p];
    }
  });
  flush();
  return out;
}

/** `path` resampled every `step` along its length, both ends kept. */
function uniform(path: readonly P[], step: number): P[] {
  const out: P[] = [at(path, 0)];
  let carry = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = at(path, i - 1);
    const [bx, by] = at(path, i);
    const seg = Math.hypot(bx - ax, by - ay);
    let d = step - carry;
    while (d <= seg) {
      out.push([ax + ((bx - ax) * d) / seg, ay + ((by - ay) * d) / seg]);
      d += step;
    }
    carry = seg - (d - step);
  }
  const last = at(path, path.length - 1);
  if (carry > 1e-9) out.push(last);
  return out;
}

const SAMPLE_MS = 1000 / 240;

/** A pen moving along `path` (pt): 240 Hz samples, slower in turns, with jitter and a smooth pressure. */
function pen(rng: () => number, path: readonly P[], hand: Hand): StrokeData {
  const pts = uniform(path, 0.25);
  const n = pts.length;
  const time = [0];
  let prev = hand.speed;
  for (let i = 1; i < n; i++) {
    const a = at(pts, Math.max(0, i - 6));
    const b = at(pts, i);
    const c = at(pts, Math.min(n - 1, i + 6));
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const vx = c[0] - b[0];
    const vy = c[1] - b[1];
    const lu = Math.hypot(ux, uy);
    const lv = Math.hypot(vx, vy);
    const turn =
      lu > 0 && lv > 0 ? Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)))) : 0;
    const v = hand.speed * (0.2 + 0.8 * (1 - turn / Math.PI) ** 2);
    const q = at(pts, i - 1);
    time.push(at(time, i - 1) + Math.hypot(b[0] - q[0], b[1] - q[1]) / ((v + prev) / 2));
    prev = v;
  }
  const total = at(time, n - 1);
  const count = Math.max(2, Math.floor(total / SAMPLE_MS) + 1);
  const x: number[] = [];
  const y: number[] = [];
  const t: number[] = [];
  const pressure: number[] = [];
  const phase = rng() * 2 * Math.PI;
  let j = 0;
  for (let k = 0; k < count; k++) {
    const tk = Math.min(total, k * SAMPLE_MS);
    while (j + 2 < n && at(time, j + 1) < tk) j++;
    const t0 = at(time, j);
    const t1 = at(time, Math.min(n - 1, j + 1));
    const f = t1 > t0 ? Math.min(1, (tk - t0) / (t1 - t0)) : 0;
    const a = at(pts, j);
    const b = at(pts, Math.min(n - 1, j + 1));
    x.push(a[0] + (b[0] - a[0]) * f + gauss(rng) * hand.jitter);
    y.push(a[1] + (b[1] - a[1]) * f + gauss(rng) * hand.jitter);
    t.push(k * SAMPLE_MS);
    pressure.push((0.45 + 0.15 * Math.sin(phase + k * 0.07)) * Math.min(1, (k + 1) / 3));
  }
  return makeStroke({ tool: hand.tool, style: { width: hand.width }, x, y, t, pressure });
}

/** Keys (em) wobbled, splined and placed with the hand's size, slant and width at (ox, oy). */
function place(rng: () => number, keys: Keys, ox: number, oy: number, hand: Hand): P[] {
  const wobbled = keys.map((k) => [
    (k[0] ?? 0) + gauss(rng) * hand.wobble,
    (k[1] ?? 0) + gauss(rng) * hand.wobble,
    k[2] ?? 0,
  ]);
  return spline(wobbled, 24).map(
    ([x, y]) => [ox + hand.xh * (hand.narrow * x - hand.slant * y), oy + hand.xh * y] as const,
  );
}

/** A word as key lists in em, in drawing order, with its advance. */
function wordKeys(text: string, cursive: boolean): { strokes: Keys[]; width: number } {
  const strokes: Keys[] = [];
  let x = 0;
  if (cursive) {
    const word: (readonly number[])[] = [];
    const marks: Keys[] = [];
    Array.from(text).forEach((ch, i) => {
      const letter = CURSIVE[ch];
      if (letter === undefined) return;
      letter.keys.forEach((k, j) => {
        if (i > 0 && j === 0) return;
        word.push([(k[0] ?? 0) + x, k[1] ?? 0, ...(k[2] === 1 ? [1] : [])]);
      });
      for (const mark of letter.marks ?? [])
        marks.push(mark.map((k) => [(k[0] ?? 0) + x, k[1] ?? 0]));
      x += at(letter.keys, letter.keys.length - 1)[0] ?? 0;
    });
    strokes.push(word, ...marks);
    return { strokes, width: x };
  }
  for (const ch of text) {
    const glyph = PRINT[ch];
    if (glyph === undefined) continue;
    let right = 0;
    for (const s of glyph) {
      strokes.push(s.map((k) => [(k[0] ?? 0) + x, k[1] ?? 0, ...(k[2] === 1 ? [1] : [])]));
      for (const k of s) right = Math.max(right, k[0] ?? 0);
    }
    x += right + 0.18;
  }
  return { strokes, width: x };
}

interface Placed {
  readonly id: string;
  readonly stroke: StrokeData;
  readonly bounds: Rect;
}

/** A page that runs every new stroke through the detector as the engine filter does. */
class Page {
  readonly placed: Placed[] = [];
  readonly erases: string[] = [];
  scribbleShaped = 0;
  strokes = 0;
  private next = 0;

  /**
   * Draws a stroke and returns its id and the ids it erased (removed from the page). A scribble that erases is
   * consumed, as the engine's stroke filter does; any other stroke stays on the page.
   */
  draw(stroke: StrokeData, label: string): { id: string; erased: string[] } {
    const bounds = strokeBounds(stroke);
    const near = inflate(bounds, SCRIBBLE_CONFIG.boxInflatePt);
    const candidates = this.placed.filter((p) => intersects(p.bounds, near));
    const erased = findScribbleEraseTargets(
      { stroke, outline: outlineStroke(stroke), bounds },
      candidates,
    );
    for (const gone of erased) {
      this.placed.splice(
        this.placed.findIndex((p) => p.id === gone),
        1,
      );
    }
    const id = `${label}#${String(this.next++)}`;
    if (erased.length === 0) this.placed.push({ id, stroke, bounds });
    this.strokes++;
    if (isScribbleStroke(stroke)) this.scribbleShaped++;
    if (erased.length > 0) this.erases.push(`${id} erased ${erased.join(', ')}`);
    return { id, erased };
  }
}

interface Written {
  readonly ids: string[];
  readonly box: Rect;
  readonly baseline: number;
}

interface Layout {
  readonly x0: number;
  readonly y0: number;
  readonly width: number;
  /** Baseline to baseline, in x-heights. */
  readonly lineGap: number;
  /** Word gap range, in x-heights. */
  readonly gap: readonly [number, number];
  /** Share of words written joined up (the rest in print). */
  readonly cursive: number;
}

function union(a: Rect | null, b: Rect): Rect {
  if (a === null) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Writes `tokens` in lines from (x0, y0), each word's strokes in writing order (dots and crosses last). */
function write(
  rng: () => number,
  page: Page,
  tokens: readonly string[],
  hand: Hand,
  layout: Layout,
  label: string,
): Written[] {
  const out: Written[] = [];
  let x = layout.x0;
  let baseline = layout.y0;
  for (const token of tokens) {
    const cursive = Array.from(token).every((ch) => ch in CURSIVE) && rng() < layout.cursive;
    const { strokes, width } = wordKeys(token, cursive);
    const advance = width * hand.xh * hand.narrow;
    if (x > layout.x0 && x + advance > layout.x0 + layout.width) {
      x = layout.x0;
      baseline += layout.lineGap * hand.xh;
    }
    const ids: string[] = [];
    let box: Rect | null = null;
    for (const keys of strokes) {
      const stroke = pen(rng, place(rng, keys, x, baseline, hand), hand);
      ids.push(page.draw(stroke, `${label}:${token}`).id);
      box = union(box, strokeBounds(stroke));
    }
    if (box !== null) out.push({ ids, box, baseline });
    x += advance + (layout.gap[0] + rng() * (layout.gap[1] - layout.gap[0])) * hand.xh;
  }
  return out;
}

/** An underline (straight, double or wavy) under a written word, crossing its descenders. */
function underline(rng: () => number, page: Page, word: Written, hand: Hand): void {
  const y = word.baseline + hand.xh * (0.15 + rng() * 0.25);
  const x0 = word.box.x - hand.xh * 0.1;
  const x1 = word.box.x + word.box.w + hand.xh * 0.1;
  const kind = Math.floor(rng() * 3);
  const flat = { ...hand, speed: hand.speed * 2 };
  if (kind === 2) {
    const n = Math.max(8, Math.ceil((x1 - x0) / 0.5));
    const wave = Array.from({ length: n + 1 }, (_, k) => {
      const x = x0 + ((x1 - x0) * k) / n;
      return [x, y + hand.xh * 0.12 * Math.sin((x - x0) / (hand.xh * 0.12))] as const;
    });
    page.draw(pen(rng, wave, flat), 'underline:wavy');
    return;
  }
  page.draw(
    pen(
      rng,
      [
        [x0, y],
        [x1, y + gauss(rng) * 0.5],
      ],
      flat,
    ),
    'underline',
  );
  if (kind === 1) {
    const y2 = y + hand.xh * 0.25;
    page.draw(
      pen(
        rng,
        [
          [x0, y2],
          [x1, y2 + gauss(rng) * 0.5],
        ],
        flat,
      ),
      'underline:double',
    );
  }
}

function shuffled<T>(rng: () => number, items: readonly T[], n: number): T[] {
  return Array.from({ length: n }, () => pick(rng, items));
}

/** `n` different items (all of them when there are fewer), in random order. */
function sample<T>(rng: () => number, items: readonly T[], n: number): T[] {
  const pool = [...items];
  for (let i = 0; i < Math.min(n, pool.length); i++) {
    const j = i + Math.floor(rng() * (pool.length - i));
    const swap = at(pool, j);
    pool[j] = at(pool, i);
    pool[i] = swap;
  }
  return pool.slice(0, n);
}

/** Rotates points about `c` by `deg`, then moves them by `to`. */
function moved(points: readonly P[], deg: number, to: P): P[] {
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return points.map(([x, y]) => [to[0] + x * cos - y * sin, to[1] + x * sin + y * cos] as const);
}

/**
 * A hatching zigzag between `lo(x)` (top) and `hi(x)` (bottom) over x0 … x1, tips `over()` past the boundary;
 * sharp or rounded tips.
 */
function hatchKeys(
  rng: () => number,
  lo: (x: number) => number,
  hi: (x: number) => number,
  x0: number,
  x1: number,
  pitch: number,
  over: () => number,
): Keys {
  const n = Math.max(3, Math.round((x1 - x0) / pitch));
  const sharp = rng() < 0.6;
  return Array.from({ length: n + 1 }, (_, k) => {
    const x = Math.min(x1, Math.max(x0, x0 + ((x1 - x0) * k) / n + (rng() - 0.5) * pitch * 0.2));
    const y = k % 2 === 0 ? lo(x) - over() : hi(x) + over();
    return sharp ? [x, y, 1] : [x, y];
  });
}

const HATCH_KINDS = [
  'circle',
  'overshoot',
  'rect',
  'triangle',
  'band',
  'curve',
  'venn',
  'lens',
  'diameter',
  'labelled',
  'cross',
  'free',
] as const;

/** One hatching scene: a region drawn, then hatched in one to three zigzags (some cross-hatched). */
function hatchScene(
  rng: () => number,
  page: Page,
  kind: (typeof HATCH_KINDS)[number],
  at0: P,
): void {
  const hand = randomHand(rng);
  const shade: Hand = { ...hand, speed: 0.3 + rng() * 0.9, jitter: 0.05 + rng() * 0.1 };
  const angle = rng() * 180;
  const pitch = 2 + rng() * 4;
  const over = () => Math.max(-1.5, Math.min(2.5, 0.3 + gauss(rng) * 0.8));
  const R = 15 + rng() * 35;
  const outline = (pts: readonly P[], label: string) =>
    page.draw(pen(rng, moved(pts, angle, at0), hand), label);
  const ring = (cx: number, r: number, label: string) => {
    const gap = (rng() - 0.5) * 16;
    outline(circle(cx, 0, r, rng() * 360, 360 + gap, 1), label);
  };
  const disc = (cx: number, r: number) => ({
    lo: (x: number) => -Math.sqrt(Math.max(0, r * r - (x - cx) ** 2)),
    hi: (x: number) => Math.sqrt(Math.max(0, r * r - (x - cx) ** 2)),
  });
  let region: { lo: (x: number) => number; hi: (x: number) => number; x0: number; x1: number };
  switch (kind) {
    case 'circle':
    case 'overshoot':
    case 'labelled': {
      ring(0, R, `hatch:${kind}`);
      if (kind === 'labelled') {
        const small: Hand = { ...hand, xh: 5 + rng() * 3 };
        write(
          rng,
          page,
          [pick(rng, [...CURSIVE_WORDS.slice(0, 12), 'A', 'x', 'B2'])],
          small,
          {
            x0: at0[0] - R * 0.5,
            y0: at0[1] + small.xh * 0.4,
            width: R,
            lineGap: 3,
            gap: [0.6, 0.8],
            cursive: 0.5,
          },
          'label',
        );
      }
      region = { ...disc(0, R), x0: -R + pitch / 2, x1: R - pitch / 2 };
      break;
    }
    case 'rect':
    case 'cross': {
      const w = 30 + rng() * 60;
      const h = 20 + rng() * 40;
      if (rng() < 0.5) {
        outline(
          [
            [-w / 2, -h / 2],
            [w / 2, -h / 2],
          ],
          'rect',
        );
        outline(
          [
            [w / 2, -h / 2],
            [w / 2, h / 2],
          ],
          'rect',
        );
        outline(
          [
            [w / 2, h / 2],
            [-w / 2, h / 2],
          ],
          'rect',
        );
        outline(
          [
            [-w / 2, h / 2],
            [-w / 2, -h / 2],
          ],
          'rect',
        );
      } else {
        outline(
          spline(
            [
              [-w / 2, -h / 2, 1],
              [w / 2, -h / 2, 1],
              [w / 2, h / 2, 1],
              [-w / 2, h / 2, 1],
              [-w / 2, -h / 2 - 1],
            ],
            1,
          ),
          'rect',
        );
      }
      region = { lo: () => -h / 2, hi: () => h / 2, x0: -w / 2 + 1, x1: w / 2 - 1 };
      if (kind === 'cross') {
        const keys = hatchKeys(
          rng,
          () => -w / 2,
          () => w / 2,
          -h / 2 + 1,
          h / 2 - 1,
          pitch,
          over,
        );
        const first = spline(keys, 1).map(([x, y]) => [y, x] as const);
        page.draw(pen(rng, moved(first, angle, at0), shade), 'hatch:cross1');
      }
      break;
    }
    case 'triangle': {
      const b = 30 + rng() * 50;
      const h = 25 + rng() * 40;
      outline(
        spline(
          [
            [0, -h / 2, 1],
            [b / 2, h / 2, 1],
            [-b / 2, h / 2, 1],
            [0, -h / 2],
          ],
          1,
        ),
        'triangle',
      );
      region = {
        lo: (x) => -h / 2 + (h * Math.abs(x)) / (b / 2),
        hi: () => h / 2,
        x0: -b / 2 + 4,
        x1: b / 2 - 4,
      };
      break;
    }
    case 'band': {
      const h = 12 + rng() * 30;
      const len = 60 + rng() * 80;
      outline(
        [
          [-len, -h / 2],
          [len, -h / 2],
        ],
        'band',
      );
      outline(
        [
          [-len, h / 2],
          [len, h / 2],
        ],
        'band',
      );
      const from = -len * 0.6 * rng();
      region = {
        lo: () => -h / 2,
        hi: () => h / 2,
        x0: from,
        x1: from + len * (0.3 + rng() * 0.6),
      };
      break;
    }
    case 'curve': {
      const len = 50 + rng() * 60;
      const h0 = 8 + rng() * 15;
      const h1 = 5 + rng() * 15;
      const curve = (x: number) => -(h0 + h1 * Math.sin((x / len) * Math.PI * (1 + rng() * 0.01)));
      outline(
        [
          [-8, 0],
          [len + 10, 0],
        ],
        'axis',
      );
      outline(
        [
          [0, 8],
          [0, -h0 - h1 - 15],
        ],
        'axis',
      );
      const pts = Array.from(
        { length: 41 },
        (_, k) => [(len * k) / 40, curve((len * k) / 40)] as const,
      );
      outline(pts, 'curve');
      const a = len * 0.1 * rng();
      region = { lo: curve, hi: () => 0, x0: a, x1: a + len * (0.4 + rng() * 0.5) };
      break;
    }
    case 'venn':
    case 'lens': {
      const d = R * (0.7 + rng() * 0.5);
      ring(-d / 2, R, 'venn');
      ring(d / 2, R, 'venn');
      region =
        kind === 'venn'
          ? { ...disc(-d / 2, R), x0: -d / 2 - R + pitch / 2, x1: -d / 2 + R - pitch / 2 }
          : {
              lo: (x) => Math.max(disc(-d / 2, R).lo(x), disc(d / 2, R).lo(x)),
              hi: (x) => Math.min(disc(-d / 2, R).hi(x), disc(d / 2, R).hi(x)),
              x0: d / 2 - R + pitch / 2,
              x1: R - d / 2 - pitch / 2,
            };
      break;
    }
    case 'diameter': {
      ring(0, R, 'diameter');
      outline(
        [
          [-R, 0],
          [R, 0],
        ],
        'diameter',
      );
      region = { lo: disc(0, R).lo, hi: () => 0, x0: -R + pitch, x1: R - pitch };
      break;
    }
    case 'free': {
      region = { lo: () => -15, hi: () => 15, x0: -30, x1: 30 };
      break;
    }
  }
  const parts = 1 + Math.floor(rng() * 3);
  const span = (region.x1 - region.x0) / parts;
  for (let p = 0; p < parts; p++) {
    const from = region.x0 + span * p;
    const bottom = kind === 'overshoot' ? (x: number) => region.hi(x) + 5 + rng() * 4 : region.hi;
    const keys = hatchKeys(rng, region.lo, bottom, from, from + span, pitch, over);
    page.draw(pen(rng, moved(spline(keys, 1), angle, at0), shade), `hatch:${kind}`);
  }
}

const DRAWINGS = ['star', 'resistor', 'ecg', 'checkbox', 'arrow', 'coil', 'spring'] as const;

/** One diagram: stars, a resistor drawn over its wire, a heartbeat trace, ticked boxes, arrows, coils. */
function drawing(rng: () => number, page: Page, kind: (typeof DRAWINGS)[number], o: P): void {
  const hand = randomHand(rng);
  const go = (pts: readonly P[], label: string) =>
    page.draw(
      pen(
        rng,
        pts.map(([x, y]) => [o[0] + x, o[1] + y] as const),
        hand,
      ),
      label,
    );
  switch (kind) {
    case 'star': {
      const r = 15 + rng() * 25;
      const keys = Array.from({ length: 6 }, (_, k) => {
        const a = ((-90 + 144 * k + gauss(rng) * 3) * Math.PI) / 180;
        return [r * Math.cos(a), r * Math.sin(a), 1];
      });
      go(spline(keys, 1), 'star');
      break;
    }
    case 'resistor': {
      const peaks = 4 + Math.floor(rng() * 5);
      const a = 4 + rng() * 5;
      const p = 2 + rng() * 3;
      const half = (peaks * p) / 2 + 6;
      go(
        [
          [-half * 4, 0],
          [half * 4, 0],
        ],
        'wire',
      );
      const keys: (readonly number[])[] = [[-half, 0, 1]];
      for (let k = 0; k < peaks; k++)
        keys.push([-half + 6 + p * (k + 0.5), k % 2 === 0 ? -a : a, 1]);
      keys.push([half - 6, 0, 1], [half, 0]);
      go(spline(keys, 1), 'resistor');
      break;
    }
    case 'ecg': {
      const keys: (readonly number[])[] = [[0, 0]];
      let x = 0;
      for (let beat = 0; beat < 4; beat++) {
        x += 8 + rng() * 6;
        keys.push(
          [x, 0, 1],
          [x + 2, -3, 1],
          [x + 4, 0, 1],
          [x + 6, 0, 1],
          [x + 7, 3, 1],
          [x + 9, -25 - rng() * 10, 1],
          [x + 11, 8, 1],
          [x + 13, 0, 1],
        );
        x += 13;
      }
      go(spline(keys, 1), 'ecg');
      break;
    }
    case 'checkbox': {
      const s = 10 + rng() * 10;
      go(
        spline(
          [
            [0, 0, 1],
            [s, 0, 1],
            [s, s, 1],
            [0, s, 1],
            [0, -1],
          ],
          1,
        ),
        'box',
      );
      go(
        spline(
          [
            [s * 0.2, s * 0.5, 0],
            [s * 0.45, s * 0.85, 1],
            [s * 1.1, -s * 0.3],
          ],
          1,
        ),
        'tick',
      );
      break;
    }
    case 'arrow': {
      const len = 30 + rng() * 60;
      go(
        [
          [0, 0],
          [len, gauss(rng) * 2],
        ],
        'shaft',
      );
      go(
        spline(
          [
            [len - 8, -6, 1],
            [len, 0, 1],
            [len - 8, 6],
          ],
          1,
        ),
        'head',
      );
      break;
    }
    case 'coil':
    case 'spring': {
      const loops = 4 + Math.floor(rng() * 6);
      const r = 4 + rng() * 8;
      const adv = r * (kind === 'coil' ? 0.6 + rng() * 0.6 : 1.5 + rng());
      const per = 32;
      const pts = Array.from({ length: loops * per + 1 }, (_, k) => {
        const a = (2 * Math.PI * k) / per;
        return [(adv * a) / (2 * Math.PI) - r * Math.sin(a), -r * Math.cos(a)] as const;
      });
      go(pts, kind);
      break;
    }
  }
}

/**
 * A dense scribble over `box` as ADR-0006 §4 describes: legs across the word (vertical, horizontal or slanted),
 * 0.08–0.2 of a leg apart (or two sweeps), sharp or rounded tips, 0.3–1.5 pt/ms, and always enough legs for a path
 * five times its diagonal (rule 2 asks for four).
 */
function scribbleOver(rng: () => number, box: Rect, margin: number): StrokeData {
  const b = inflate(box, margin);
  const legsFor = (leg: number) => Math.ceil((5 * Math.hypot(b.w, b.h)) / leg);
  const hand: Hand = {
    xh: 10,
    slant: 0,
    narrow: 1,
    wobble: 0,
    speed: 0.3 + rng() * 1.2,
    jitter: 0.05 + rng() * 0.1,
    tool: pick(rng, PENS),
    width: 1.5 + rng() * 1.5,
  };
  const sharp = rng() < 0.5;
  const kind = rng();
  const keys: (readonly number[])[] = [];
  const wiggle = (v: number) => v + (rng() - 0.5) * 0.1 * v;
  if (kind < 0.55) {
    // Legs top to bottom, sweeping along the word (and back, a third of the time).
    const pitch = b.h * (0.08 + rng() * 0.12);
    const sweeps = rng() < 0.33 ? 2 : 1;
    const n = Math.max(5, Math.round(b.w / pitch), Math.ceil(legsFor(b.h) / sweeps));
    for (let s = 0; s < sweeps; s++) {
      for (let k = 0; k <= n; k++) {
        if (s > 0 && k === 0) continue;
        const f = s === 0 ? k / n : 1 - k / n;
        const top = (keys.length % 2 === 0) === (s === 0);
        const y = top ? b.y + wiggle(1) - 1 : b.y + b.h - wiggle(1) + 1;
        keys.push([b.x + b.w * f + (rng() - 0.5) * pitch * 0.3, y, sharp ? 1 : 0]);
      }
    }
  } else if (kind < 0.85) {
    // Legs along the word, drifting down over it.
    const n = Math.max(5 + Math.floor(rng() * 8), legsFor(b.w));
    for (let k = 0; k <= n; k++) {
      const x = k % 2 === 0 ? b.x : b.x + b.w;
      keys.push([x + (rng() - 0.5) * 2, b.y + (b.h * k) / n, sharp ? 1 : 0]);
    }
  } else {
    // Slanted legs.
    const pitch = b.h * (0.08 + rng() * 0.1);
    const n = Math.max(
      5,
      Math.round((b.w - b.h * 0.5) / pitch),
      legsFor(Math.hypot(b.h * 0.5, b.h)),
    );
    for (let k = 0; k <= n; k++) {
      const x = b.x + ((b.w - b.h * 0.5) * k) / n;
      keys.push(k % 2 === 0 ? [x, b.y + b.h, sharp ? 1 : 0] : [x + b.h * 0.5, b.y, sharp ? 1 : 0]);
    }
  }
  return pen(rng, spline(keys, 1), hand);
}

/** Corpus runs: the seeds and how many of each scene. */
const SEEDS = Array.from({ length: 10 }, (_, i) => INK_SEED + i * 7919);

describe('[INK-6] scribble corpus (seeded)', () => {
  it('never erases while writing paragraphs (print and joined-up, crowded lines, dots, crosses, underlines)', () => {
    let shaped = 0;
    let total = 0;
    for (const seed of SEEDS) {
      const rng = mulberry32(seed);
      const page = new Page();
      for (let block = 0; block < 2; block++) {
        const fast = block === 1;
        const hand = randomHand(rng, fast);
        const words = write(
          rng,
          page,
          shuffled(rng, [...CURSIVE_WORDS, ...PRINT_WORDS], 36),
          hand,
          {
            x0: 20,
            y0: 40 + block * 400,
            width: 400 + rng() * 200,
            lineGap: 1.8 + rng() * 1.2,
            gap: [0.45, 0.8],
            cursive: 0.6,
          },
          fast ? 'fast' : 'text',
        );
        for (const word of words) if (rng() < 0.15) underline(rng, page, word, hand);
      }
      expect(page.erases, `seed ${String(seed)}`).toEqual([]);
      shaped += page.scribbleShaped;
      total += page.strokes;
    }
    // Writing that looks like a scribble is rare (angular "www", "vvv" and fast "mmm"); the target rules keep it.
    expect(shaped / total).toBeLessThan(0.05);
  });

  it('never erases in maths, CJK-like strokes, loops and arch-heavy words', () => {
    for (const seed of SEEDS) {
      const rng = mulberry32(seed + 1);
      const page = new Page();
      const sets: readonly (readonly [readonly string[], number])[] = [
        [MATH_TOKENS, 0],
        [CJK_TOKENS, 0],
        [LOOP_WORDS, 1],
        [ARCH_WORDS, 0.5],
      ];
      sets.forEach(([tokens, cursive], i) => {
        write(
          rng,
          page,
          shuffled(rng, tokens, 18),
          randomHand(rng, i === 3 && rng() < 0.5),
          { x0: 20, y0: 40 + i * 260, width: 420, lineGap: 2 + rng(), gap: [0.4, 0.9], cursive },
          `set${String(i)}`,
        );
      });
      expect(page.erases, `seed ${String(seed)}`).toEqual([]);
    }
  });

  it('never erases while hatching (circles, boxes, bands, curves, Venn diagrams, labels, cross-hatching)', () => {
    let shaped = 0;
    let hatches = 0;
    for (const seed of SEEDS) {
      const rng = mulberry32(seed + 2);
      const page = new Page();
      HATCH_KINDS.forEach((kind, i) => {
        hatchScene(rng, page, kind, [150 + (i % 4) * 250, 150 + Math.floor(i / 4) * 250]);
      });
      for (const p of page.placed) {
        if (!p.id.startsWith('hatch:')) continue;
        hatches++;
        if (isScribbleStroke(p.stroke)) shaped++;
      }
      expect(page.erases, `seed ${String(seed)}`).toEqual([]);
    }
    // Half the hatching is scribble-shaped: the target rules, not the shape test, keep the drawing.
    expect(shaped / hatches).toBeGreaterThan(0.4);
  });

  it('never erases in diagrams (stars, a resistor over its wire, a heartbeat trace, ticks, arrows, coils)', () => {
    for (const seed of SEEDS) {
      const rng = mulberry32(seed + 3);
      const page = new Page();
      DRAWINGS.forEach((kind, i) => {
        drawing(rng, page, kind, [80 + (i % 3) * 200, 80 + Math.floor(i / 3) * 200]);
      });
      expect(page.erases, `seed ${String(seed)}`).toEqual([]);
    }
  });

  it('erases the words a dense scribble crosses, and nothing else', () => {
    let tries = 0;
    let hits = 0;
    let share = 0;
    let shapedWords = 0;
    const strays: string[] = [];
    for (const seed of SEEDS) {
      const rng = mulberry32(seed + 4);
      const page = new Page();
      const hand = randomHand(rng);
      const words = write(
        rng,
        page,
        shuffled(rng, [...CURSIVE_WORDS, ...PRINT_WORDS], 24),
        hand,
        { x0: 20, y0: 40, width: 480, lineGap: 3.4 + rng() * 0.4, gap: [0.9, 1.2], cursive: 0.5 },
        'text',
      );
      expect(page.erases).toEqual([]);
      for (const word of sample(rng, words, 6)) {
        const own = page.placed.filter((p) => word.ids.includes(p.id));
        const shaped = own.filter((p) => isScribbleStroke(p.stroke)).map((p) => p.id);
        const sc = scribbleOver(rng, word.box, hand.xh * 0.15);
        const { erased } = page.draw(sc, 'scribble');
        for (const id of erased) if (!word.ids.includes(id)) strays.push(id);
        // A word that is scribble-shaped itself (an angular "mmm") stays, like hatching being cross-hatched.
        for (const id of shaped) expect(erased).not.toContain(id);
        if (shaped.length > 0) {
          shapedWords++;
          continue;
        }
        tries++;
        if (erased.length > 0) hits++;
        share += erased.length / own.length;
      }
    }
    expect(strays).toEqual([]);
    // Measured on the seeded corpus: 52 of 53 plain words hit, 0.905 of their strokes erased, 7 of 60 words shaped.
    expect(hits / tries).toBeGreaterThanOrEqual(0.95);
    expect(share / tries).toBeGreaterThanOrEqual(0.85);
    expect(shapedWords / (tries + shapedWords)).toBeLessThan(0.2);
  });

  it('never erases with the highlighter or tape, however it scribbles', () => {
    const rng = mulberry32(INK_SEED + 5);
    for (let k = 0; k < 20; k++) {
      const page = new Page();
      const hand = randomHand(rng);
      const [word] = write(
        rng,
        page,
        [pick(rng, CURSIVE_WORDS)],
        hand,
        {
          x0: 20,
          y0: 40,
          width: 400,
          lineGap: 3,
          gap: [1, 1],
          cursive: 1,
        },
        'text',
      );
      if (word === undefined) continue;
      const s = scribbleOver(rng, word.box, 1);
      const tool = k % 2 === 0 ? TOOL.highlighter : TOOL.tape;
      const as = makeStroke({
        tool,
        style: { width: 2 },
        x: [...s.samples.x],
        y: [...s.samples.y],
        t: [...s.samples.t],
      });
      expect(page.draw(as, 'marker').erased).toEqual([]);
    }
  });
});
