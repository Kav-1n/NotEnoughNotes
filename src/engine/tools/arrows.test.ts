/**
 * C3 items 4 and 5 through the real tools: draw-and-hold (`createDrawHold`, fake clock, 240 Hz traces from the HF3
 * corpus generator) and the Shape tool's commit.
 *
 * - HF3 gate (the brief): an arrow passes exactly when its shaft would; heads never count. Held arrows with 1-, 2- and
 *   3-segment shafts of segments of at least 64 px at zoom 1 snap; the same arrows at half size stay as written; every
 *   non-arrow stroke gives the same result as without arrow detection, so polylines the gate rejects today (4
 *   segments, or 3 with one under 64 px) are still rejected, and the HF3 handwriting corpus never snaps.
 * - Heads are sized from the stroke width on both paths: clamp(6 + 4 × width, 10, 48) pt within 0.01.
 * - The wet stroke the hold shows (with and without the morph) is the stroke the pen commits.
 * - The arrow kit is a lazy chunk (ruling 3): until `loadArrowKit()` resolves, both paths behave exactly as before C3.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  SHAPE_KIND,
  arrowKit,
  decodeStroke,
  loadArrowKit,
  outlineStroke,
  recognizeShape,
  shapeSamples,
  type Outline,
  type PointerReading,
  type ShapeFit,
  type StrokeData,
  type StrokeStyle,
} from '@/ink';
import { parseArrow, withArrowheads } from '@/ink/shapes/arrow';
import { createNotebookHistory, type PageAccessor } from '@/model';
import { DEFAULT_GESTURES } from '@/model/prefs';
import { createFakeClock } from '@/test/data/fakeClock';
import { HLC, makeStroke, style as penStyle } from '@/test/ink/fixtures';
import {
  DELIBERATE_SHAPES,
  HANDWRITING,
  SHAPE_VARIANTS,
  UNDERLINE,
  UNITS_PER_X_HEIGHT,
  WRITING_VARIANTS,
  X_HEIGHTS_PX,
  ZOOMS,
  trace,
  type HoldAt,
  type Trace,
} from '@/test/ink/handwritingCorpus';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createPageDocs } from '../layout/docs';
import type { HistoryMeta, ToolContext, ToolPointer } from '../types';
import { createBallpoint } from './ballpoint';
import { adjustFit, createDrawHold } from './drawHold';
import { holdSnapAllowed } from './holdGate';
import { createShapeTool } from './shape';

const HOLD_MS = 1000;
/** Page origin of every stroke, pt. */
const ORIGIN = 120;
const END = Object.freeze({ start: false, end: true });
const NONE = Object.freeze({ start: false, end: false });
const WIDTHS = [0.5, 2, 8, 20] as const;

/**
 * The arrow kit is a lazy chunk (ruling 3). The first describe runs before it loads; every other
 * describe loads it first (vitest runs a file's suites in order, each file in a fresh module graph).
 */
function withArrowKit(): void {
  beforeAll(async () => {
    expect(await loadArrowKit()).not.toBeNull();
  });
}

type Vertex = readonly [number, number];

/** The head length the brief expects for `width`: clamp(6 + 4 × width, 10, 48) pt. */
function expectedHead(width: number): number {
  return Math.min(48, Math.max(10, 6 + 4 * width));
}

function at(params: readonly number[], i: number): { x: number; y: number } {
  return { x: params[2 * i] ?? Number.NaN, y: params[2 * i + 1] ?? Number.NaN };
}

/** Lengths of every head's two barbs, read off the codec form (`[T, L, T, R, T]` / `[S, R', S, L', S]`). */
function barbLengths(fit: ShapeFit): number[] {
  const parts = parseArrow(fit);
  if (parts === null) return [];
  const p = fit.params;
  const n = p.length / 2;
  const d = (a: number, b: number): number => {
    const u = at(p, a);
    const v = at(p, b);
    return Math.hypot(u.x - v.x, u.y - v.y);
  };
  const out: number[] = [];
  if (parts.heads.start) out.push(d(0, 1), d(0, 3));
  if (parts.heads.end) out.push(d(n - 1, n - 2), d(n - 1, n - 4));
  return out;
}

/** `shaft` then one head drawn the way a hand draws it: a barb, back to the tip, the other barb (CSS px). */
function arrowPath(shaft: readonly Vertex[], barbPx: number): Vertex[] {
  const t = shaft[shaft.length - 1] ?? [0, 0];
  const p = shaft[shaft.length - 2] ?? [0, 0];
  const len = Math.hypot(p[0] - t[0], p[1] - t[1]);
  const bx = (p[0] - t[0]) / len;
  const by = (p[1] - t[1]) / len;
  const barb = (deg: number): Vertex => {
    const a = (deg * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [t[0] + barbPx * (bx * c - by * s), t[1] + barbPx * (bx * s + by * c)];
  };
  return [...shaft, barb(30), t, barb(-30)];
}

function scaled(vs: readonly Vertex[], k: number): Vertex[] {
  return vs.map(([x, y]) => [x * k, y * k]);
}

/** Shafts whose segments are all between 64 and 128 px: they pass the gate at full size, and fail it at half size. */
const SHAFTS: readonly (readonly [string, readonly Vertex[]])[] = [
  [
    '1-segment',
    [
      [0, 0],
      [100, 0],
    ],
  ],
  [
    '2-segment',
    [
      [0, 0],
      [100, 0],
      [100, 80],
    ],
  ],
  [
    '3-segment',
    [
      [0, 0],
      [100, 0],
      [100, 80],
      [200, 80],
    ],
  ],
];
const BARB_PX = 18;

interface Snap {
  readonly fit: ShapeFit;
  readonly wet: StrokeData;
}

interface Adjust extends Snap {
  readonly progress: number;
}

interface HoldRigOptions {
  /** Stroke width (pt) passed as `strokeWidth`; absent: no arrow detection (the pre-C3 hold). */
  readonly width?: number;
  readonly angleLock?: boolean;
  readonly reducedMotion?: boolean;
}

/** A real draw-and-hold controller at `zoom`, recording every snap, adjust and `getRawStroke` call. */
function holdRig(zoom: number, o: HoldRigOptions = {}) {
  const clock = createFakeClock();
  const xs: number[] = [];
  const ys: number[] = [];
  const ts: number[] = [];
  const snaps: Snap[] = [];
  const adjusts: Adjust[] = [];
  let rawCalls = 0;
  let raw: StrokeData | null = null;
  let lastT = 0;
  const hold = createDrawHold({
    mode: 'shape',
    clock,
    enabled: true,
    delayMs: DEFAULT_GESTURES['snap.delayMs'],
    angleLock: o.angleLock ?? true,
    reducedMotion: o.reducedMotion ?? true,
    screenScale: () => zoom,
    getPoints: () => ({ x: xs, y: ys }),
    getRawStroke: () => {
      rawCalls++;
      raw ??= makeStroke({ x: xs, y: ys, t: ts, style: { width: o.width ?? 2 } });
      return raw;
    },
    ...(o.width === undefined ? {} : { strokeWidth: o.width }),
    onSnap: (fit, wet) => {
      snaps.push({ fit, wet });
    },
    onAdjust: (fit, wet, progress) => {
      adjusts.push({ fit, wet, progress });
    },
  });
  return {
    hold,
    clock,
    snaps,
    adjusts,
    get rawCalls(): number {
      return rawCalls;
    },
    get raw(): StrokeData | null {
      return raw;
    },
    /** Feeds `tr` (CSS px from the page origin) until the hold snaps. */
    draw(tr: Trace): void {
      let prevT = tr.t[0] ?? 0;
      for (let i = 0; i < tr.x.length; i++) {
        const t = tr.t[i] ?? prevT;
        clock.advance(t - prevT);
        prevT = t;
        if (snaps.length > 0) return;
        const x = ORIGIN + (tr.x[i] ?? 0) / zoom;
        const y = ORIGIN + (tr.y[i] ?? 0) / zoom;
        xs.push(x);
        ys.push(y);
        ts.push(t);
        lastT = t;
        hold.onPoint({ x, y }, t);
      }
    },
    /** One pen move to page point (`x`, `y`) 8 ms later. */
    move(x: number, y: number): void {
      clock.advance(8);
      lastT += 8;
      hold.onPoint({ x, y }, lastT);
    },
  };
}

function shapeTrace(vs: readonly Vertex[], variant = 0, holdAt: HoldAt = 'end', seed = 7): Trace {
  const v = SHAPE_VARIANTS[variant] ?? SHAPE_VARIANTS[0];
  return trace(vs, {
    scale: 1,
    speed: v?.speed ?? 250,
    amp: v?.amp ?? 0,
    seed,
    holdAt,
    holdMs: HOLD_MS,
  });
}

/** Shaft vertices in page pt relative to the origin, for comparing with the drawn path. */
function shaftVertices(fit: ShapeFit): Vertex[] {
  const parts = parseArrow(fit);
  const p = parts?.shaft.params ?? [];
  const out: Vertex[] = [];
  for (let i = 0; i + 1 < p.length; i += 2)
    out.push([(p[i] ?? 0) - ORIGIN, (p[i + 1] ?? 0) - ORIGIN]);
  return out;
}

describe('C3 lazy arrow kit (ruling 3): exactly as before C3 until the kit loads', () => {
  it('before loadArrowKit the hold and the Shape tool make no arrow; once it resolves, both do', async () => {
    const LONG: readonly Vertex[] = [
      [0, 0],
      [300, 0],
    ];
    const held = shapeTrace(arrowPath(SHAFTS[0]?.[1] ?? [], BARB_PX));
    const headsOf = (fit: ShapeFit | undefined): unknown =>
      fit === undefined ? NONE : (parseArrow(fit)?.heads ?? NONE);

    expect(arrowKit()).toBeNull();
    // Before: the hold with a stroke width gates the whole stroke as the pre-C3 hold does ...
    const preC3 = holdRig(1);
    preC3.draw(held);
    const before = holdRig(1, { width: 2 });
    before.draw(held);
    expect(before.snaps).toEqual([]);
    expect(before.snaps.map((s) => s.fit)).toEqual(preC3.snaps.map((s) => s.fit));
    expect(before.rawCalls).toBe(preC3.rawCalls);
    // ... and the Shape tool commits what the shape recogniser makes of it, without heads.
    const shapeBefore = drawWithShapeTool(arrowPath(LONG, 24), 2).strokes;
    expect(shapeBefore).toHaveLength(1);
    expect(headsOf(shapeBefore[0]?.shape)).toEqual(NONE);

    const kit = await loadArrowKit();
    expect(kit).not.toBeNull();
    expect(arrowKit()).toBe(kit);
    expect(kit?.parseArrow).toBe(parseArrow);
    // After: the same strokes make arrows.
    const after = holdRig(1, { width: 2 });
    after.draw(held);
    expect(after.snaps).toHaveLength(1);
    expect(headsOf(after.snaps[0]?.fit)).toEqual(END);
    expect(after.rawCalls).toBe(1);
    const shapeAfter = drawWithShapeTool(arrowPath(LONG, 24), 2).strokes;
    expect(shapeAfter).toHaveLength(1);
    expect(headsOf(shapeAfter[0]?.shape)).toEqual(END);
  });
});

describe('C3 hold: arrows pass the HF3 gate exactly when their shaft would', () => {
  withArrowKit();
  for (const [name, shaft] of SHAFTS) {
    it.each(SHAPE_VARIANTS.map((v, i) => [v.label, i] as const))(
      `a held arrow with a ${name} shaft snaps at zoom 1 (%s)`,
      (_label, variant) => {
        const rig = holdRig(1, { width: 2 });
        rig.draw(shapeTrace(arrowPath(shaft, BARB_PX), variant));
        expect(rig.snaps).toHaveLength(1);
        const fit = rig.snaps[0]?.fit;
        if (fit === undefined) throw new Error('no snap');
        const parts = parseArrow(fit);
        expect(parts?.heads).toEqual(END);
        expect(parts?.shaft.kind).toBe(shaft.length === 2 ? SHAPE_KIND.line : SHAPE_KIND.polyline);
        const got = shaftVertices(fit);
        expect(got).toHaveLength(shaft.length);
        got.forEach(([x, y], i) => {
          const [wx, wy] = shaft[i] ?? [0, 0];
          expect(Math.hypot(x - wx, y - wy), `vertex ${String(i)}`).toBeLessThan(8);
        });
        // Canonical: the heads are the ones `withArrowheads` builds for this width.
        expect(fit).toEqual(withArrowheads(parts?.shaft ?? fit, END, 2));
        for (const b of barbLengths(fit)) expect(b).toBeCloseTo(expectedHead(2), 2);
        expect(rig.rawCalls).toBe(1);
      },
    );

    it.each(SHAPE_VARIANTS.map((v, i) => [v.label, i] as const))(
      `the same arrow (${name} shaft) at half size stays as written and never finishes the builder (%s)`,
      (_label, variant) => {
        const rig = holdRig(1, { width: 2 });
        rig.draw(shapeTrace(scaled(arrowPath(shaft, BARB_PX), 0.5), variant));
        expect(rig.snaps).toEqual([]);
        expect(rig.rawCalls).toBe(0);
      },
    );
  }

  it('the gate itself still rejects the half-size shafts and passes the full-size ones', () => {
    for (const [, shaft] of SHAFTS) {
      const fit = (vs: readonly Vertex[]): ShapeFit =>
        vs.length === 2
          ? { kind: SHAPE_KIND.line, params: Object.freeze(vs.flat()) }
          : { kind: SHAPE_KIND.polyline, params: Object.freeze(vs.flat()) };
      const pts = { x: [0], y: [0] };
      expect(holdSnapAllowed(fit(shaft), pts, 1, 'shape')).toBe(true);
      expect(holdSnapAllowed(fit(scaled(shaft, 0.5)), pts, 1, 'shape')).toBe(false);
    }
  });
});

describe('C3 hold: every non-arrow stroke goes through the HF3 gate unchanged', () => {
  withArrowKit();
  const REJECTED: readonly (readonly [string, readonly Vertex[]])[] = [
    [
      '4 segments of 100 / 80 px',
      [
        [0, 0],
        [100, 0],
        [100, 80],
        [200, 80],
        [200, 160],
      ],
    ],
    [
      '3 segments, the middle one 50 px',
      [
        [0, 0],
        [120, 0],
        [120, 50],
        [240, 50],
      ],
    ],
  ];

  for (const [name, vs] of REJECTED) {
    it(`a held polyline of ${name} is rejected today and still is`, () => {
      for (const [vi] of SHAPE_VARIANTS.entries()) {
        const tr = shapeTrace(vs, vi);
        // Today's gate on today's recogniser rejects it (whatever the recogniser makes of it).
        const pts = {
          x: tr.x.map((x) => ORIGIN + x),
          y: tr.y.map((y) => ORIGIN + y),
        };
        const fit = recognizeShape(pts);
        expect(fit === null || !holdSnapAllowed(fit, pts, 1, 'shape')).toBe(true);
        for (const width of [undefined, ...WIDTHS]) {
          const rig = holdRig(1, width === undefined ? {} : { width });
          rig.draw(tr);
          expect(rig.snaps, `variant ${String(vi)}, width ${String(width)}`).toEqual([]);
          expect(rig.rawCalls).toBe(0);
        }
      }
    });
  }

  it('the deliberate shapes of the HF3 corpus snap to the same fit with arrow detection on', () => {
    for (const shape of DELIBERATE_SHAPES) {
      for (const [vi] of SHAPE_VARIANTS.entries()) {
        const tr = shapeTrace(shape.vs, vi, 'end', 31 + vi);
        const before = holdRig(1);
        before.draw(tr);
        const after = holdRig(1, { width: 2 });
        after.draw(tr);
        expect(
          after.snaps.map((s) => s.fit),
          `${shape.name}, variant ${String(vi)}`,
        ).toEqual(before.snaps.map((s) => s.fit));
      }
    }
  });

  it.each(HANDWRITING.map((g, i) => [g.name, g, i] as const))(
    'handwriting never snaps with arrow detection on: %s',
    (_name, glyph, gi) => {
      const xHeights = glyph.name === UNDERLINE ? [12] : X_HEIGHTS_PX;
      const failures: string[] = [];
      for (const zoom of ZOOMS) {
        for (const xh of xHeights) {
          for (const [vi, v] of WRITING_VARIANTS.entries()) {
            for (const holdAt of ['end', 'middle'] as const) {
              const tr = trace(glyph.vs, {
                scale: xh / UNITS_PER_X_HEIGHT,
                speed: v.speed,
                amp: v.amp,
                seed: 900 + gi * 7 + vi,
                holdAt,
                holdMs: HOLD_MS,
              });
              const rig = holdRig(zoom, { width: 2 });
              rig.draw(tr);
              if (rig.snaps.length > 0) {
                failures.push(
                  `x-height ${String(xh)}, zoom ${String(zoom)}, ${v.label}, ${holdAt}`,
                );
              }
            }
          }
        }
      }
      expect(failures).toEqual([]);
    },
  );
});

describe('C3 hold: heads are sized from the stroke width, and the wet stroke is the committed one', () => {
  withArrowKit();
  const LONG: readonly Vertex[] = [
    [0, 0],
    [300, 0],
  ];

  it.each(WIDTHS.map((w) => [w] as const))(
    'width %s: head length clamp(6 + 4w, 10, 48) pt within 0.01',
    (width) => {
      const rig = holdRig(1, { width });
      rig.draw(shapeTrace(arrowPath(LONG, 24)));
      const fit = rig.snaps[0]?.fit;
      if (fit === undefined) throw new Error('no snap');
      const barbs = barbLengths(fit);
      expect(barbs).toHaveLength(2);
      for (const b of barbs) expect(Math.abs(b - expectedHead(width))).toBeLessThanOrEqual(0.01);
    },
  );

  it('reduced motion: the snap draws the committed stroke once', () => {
    const rig = holdRig(1, { width: 8, reducedMotion: true });
    rig.draw(shapeTrace(arrowPath(LONG, 24)));
    const snap = rig.snaps[0];
    const raw = rig.raw;
    if (snap === undefined || raw === null) throw new Error('no snap');
    // The pen tool commits `shapeSamples(hold.fit, raw)` on lift.
    const committed = shapeSamples(rig.hold.fit ?? snap.fit, raw);
    expect(snap.wet).toEqual(committed);
    expect(snap.wet.shape).toEqual(snap.fit);
    expect(rig.adjusts).toEqual([]);
  });

  it('with the morph: the last frame is the committed stroke, heads and all', () => {
    const rig = holdRig(1, { width: 8, reducedMotion: false });
    rig.draw(shapeTrace(arrowPath(LONG, 24)));
    rig.clock.advance(400);
    const snap = rig.snaps[0];
    const last = rig.adjusts.at(-1);
    const raw = rig.raw;
    if (snap === undefined || last === undefined || raw === null) throw new Error('no snap');
    expect(last.progress).toBe(1);
    expect(last.fit).toBe(snap.fit);
    expect(last.wet).toEqual(shapeSamples(snap.fit, raw));
    expect(parseArrow(last.wet.shape ?? snap.fit)?.heads).toEqual(END);
    expect(rig.hold.snappedStroke).toEqual(last.wet);
  });
});

describe('C3 hold: angle lock and the adjust after a snap', () => {
  withArrowKit();
  const tilted = (deg: number): Vertex[] => {
    const a = (deg * Math.PI) / 180;
    return [
      [0, 0],
      [150 * Math.cos(a), 150 * Math.sin(a)],
    ];
  };

  it('a one-segment shaft 3° off locks to 0° under the angle lock, heads rebuilt', () => {
    const rig = holdRig(1, { width: 2, angleLock: true });
    rig.draw(shapeTrace(arrowPath(tilted(3), BARB_PX)));
    const fit = rig.snaps[0]?.fit;
    if (fit === undefined) throw new Error('no snap');
    const parts = parseArrow(fit);
    const [, y0 = 0, , y1 = 1] = parts?.shaft.params ?? [];
    expect(y1).toBe(y0);
    expect(fit).toEqual(withArrowheads(parts?.shaft ?? fit, END, 2));
  });

  it('without the angle lock the shaft keeps its angle', () => {
    const rig = holdRig(1, { width: 2, angleLock: false });
    rig.draw(shapeTrace(arrowPath(tilted(3), BARB_PX)));
    const fit = rig.snaps[0]?.fit;
    if (fit === undefined) throw new Error('no snap');
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = parseArrow(fit)?.shaft.params ?? [];
    expect((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI).toBeCloseTo(3, 0);
  });

  it('moving the pen after the snap moves the tip by the same delta and rebuilds the heads at the width', () => {
    const rig = holdRig(1, { width: 8 });
    rig.draw(shapeTrace(arrowPath(SHAFTS[1]?.[1] ?? [], BARB_PX)));
    const snap = rig.snaps[0];
    const raw = rig.raw;
    if (snap === undefined || raw === null) throw new Error('no snap');
    const before = shaftVertices(snap.fit);
    // The pen rests at the end of the stroke (the second barb); move 30 pt right and 20 pt down from there.
    const lastX = ORIGIN + (arrowPath(SHAFTS[1]?.[1] ?? [], BARB_PX).at(-1)?.[0] ?? 0);
    const lastY = ORIGIN + (arrowPath(SHAFTS[1]?.[1] ?? [], BARB_PX).at(-1)?.[1] ?? 0);
    rig.move(lastX + 15, lastY + 10);
    rig.move(lastX + 30, lastY + 20);
    const fit = rig.hold.fit;
    if (fit === null) throw new Error('no fit');
    const after = shaftVertices(fit);
    expect(after.slice(0, -1)).toEqual(before.slice(0, -1));
    const [bx = 0, by = 0] = before.at(-1) ?? [];
    const [ax = 0, ay = 0] = after.at(-1) ?? [];
    expect(ax - bx).toBeCloseTo(30, 3);
    expect(ay - by).toBeCloseTo(20, 3);
    expect(fit).toEqual(withArrowheads(parseArrow(fit)?.shaft ?? fit, END, 8));
    for (const b of barbLengths(fit)) expect(b).toBeCloseTo(expectedHead(8), 2);
    expect(rig.adjusts.at(-1)?.wet).toEqual(shapeSamples(fit, raw));
  });

  it('adjustFit on an arrow it did not detect carries the heads rigidly (moveArrowVertex)', () => {
    const base = withArrowheads(
      { kind: SHAPE_KIND.line, params: Object.freeze([0, 0, 100, 0]) },
      END,
      2,
    );
    const moved = adjustFit(
      base,
      { x: 100, y: 0 },
      { x: 130, y: 0 },
      {
        mode: 'shape',
        angleLock: false,
      },
    );
    const parts = parseArrow(moved);
    expect(parts?.heads).toEqual(END);
    expect(parts?.shaft.params).toEqual([0, 0, 130, 0]);
    for (const b of barbLengths(moved)) expect(b).toBeCloseTo(expectedHead(2), 2);
  });

  it('adjustFit on a head-less polyline is unchanged: the last vertex follows the pointer', () => {
    const base: ShapeFit = {
      kind: SHAPE_KIND.polyline,
      params: Object.freeze([0, 0, 50, 0, 50, 50]),
    };
    const moved = adjustFit(
      base,
      { x: 50, y: 50 },
      { x: 70, y: 60 },
      {
        mode: 'shape',
        angleLock: true,
      },
    );
    expect(moved.params).toEqual([0, 0, 50, 0, 70, 60]);
  });
});

// ── Shape tool ──────────────────────────────────────────────────────────────────────────────────

function reading(x: number, y: number, t: number): PointerReading {
  return { x, y, t, pressure: 0.5, tiltX: 0, tiltY: 0, twist: 0, buttons: 1, pointerType: 'pen' };
}

function pointer(samples: PointerReading[]): ToolPointer {
  const last = samples.at(-1) ?? reading(0, 0, 0);
  return {
    pointerId: 1,
    pointerType: 'pen',
    pageId: 'p1',
    at: { x: last.x, y: last.y },
    client: { x: last.x, y: last.y },
    samples,
    predicted: [],
    t: last.t,
    buttons: 1,
    twistSeen: false,
    shiftKey: false,
    altKey: false,
  };
}

/** Readings every 2 pt along `vs` (page pt), 4 ms apart. */
function pathReadings(vs: readonly Vertex[]): PointerReading[] {
  const out: PointerReading[] = [];
  let t = 0;
  for (let i = 1; i < vs.length; i++) {
    const [ax, ay] = vs[i - 1] ?? [0, 0];
    const [bx, by] = vs[i] ?? [0, 0];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 2));
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
      const u = k / steps;
      out.push(reading(ORIGIN + ax + (bx - ax) * u, ORIGIN + ay + (by - ay) * u, t));
      t += 4;
    }
  }
  return out;
}

/** The Shape tool on a minimal context: one page, the given pen width and angle lock; records committed bytes. */
function drawWithShapeTool(
  vs: readonly Vertex[],
  width: number,
  angleLock = true,
): { readonly strokes: StrokeData[]; readonly labels: string[] } {
  const style: StrokeStyle = penStyle({ width });
  const strokes: StrokeData[] = [];
  const labels: string[] = [];
  const ctx = {
    overlay: { request: () => undefined },
    settings: {
      activePenType: () => 'ballpoint',
      activePenStyle: () => style,
      style: () => style,
      snapshot: () => ({ shapeAngleLock: angleLock }),
      isToolLocked: () => true,
      returnToPrevious: () => undefined,
      hoverPreview: () => false,
    },
    hlc: { now: () => HLC },
    wet: { draw: () => undefined, clear: () => undefined },
    readOnly: () => false,
    strings: { shapeLabel: 'Shape', strokeLabel: 'Stroke' },
    pages: {
      edit: (
        _pageId: string,
        label: string,
        fn: (page: { setStroke(id: string, bytes: Uint8Array, origin: string): void }) => void,
      ) => {
        labels.push(label);
        fn({
          setStroke: (_id, bytes) => {
            const decoded = decodeStroke(bytes);
            if (!decoded.ok) throw new Error(`stored bytes do not decode: ${decoded.reason}`);
            strokes.push(decoded.stroke);
          },
        });
      },
    },
    ids: { newId: () => `s${String(strokes.length + 1)}` },
    recordingClock: undefined,
  } as unknown as ToolContext;
  const tool = createShapeTool(ctx);
  const readings = pathReadings(vs);
  const first = readings.slice(0, 1);
  tool.onPointerDown(pointer(first));
  for (let i = 1; i < readings.length - 1; i += 8) {
    tool.onPointerMove(pointer(readings.slice(i, Math.min(readings.length - 1, i + 8))));
  }
  tool.onPointerUp(pointer(readings.slice(-1)));
  return { strokes, labels };
}

describe('C3 Shape tool: a stroke drawn as an arrow commits as one (item 5)', () => {
  withArrowKit();
  const LONG: readonly Vertex[] = [
    [0, 0],
    [300, 0],
  ];

  it.each(WIDTHS.map((w) => [w] as const))(
    'width %s: one arrow, head length clamp(6 + 4w, 10, 48) pt within 0.01',
    (width) => {
      const { strokes, labels } = drawWithShapeTool(arrowPath(LONG, 24), width);
      expect(strokes).toHaveLength(1);
      expect(labels).toEqual(['Shape']);
      const fit = strokes[0]?.shape;
      if (fit === undefined) throw new Error('no shape');
      expect(parseArrow(fit)?.heads).toEqual(END);
      const barbs = barbLengths(fit);
      expect(barbs).toHaveLength(2);
      for (const b of barbs) expect(Math.abs(b - expectedHead(width))).toBeLessThanOrEqual(0.01);
    },
  );

  it('a two-headed arrow with a bent shaft commits both heads', () => {
    const shaft = SHAFTS[1]?.[1] ?? [];
    const head = arrowPath(shaft, BARB_PX);
    // Start head first: barb, back to the start, other barb, back to the start, then the shaft.
    const reversed = arrowPath([...shaft].reverse(), BARB_PX)
      .slice(shaft.length)
      .reverse();
    const both: Vertex[] = [...reversed, ...head];
    const { strokes } = drawWithShapeTool(both, 2);
    const fit = strokes[0]?.shape;
    if (fit === undefined) throw new Error('no shape');
    expect(parseArrow(fit)?.heads).toEqual({ start: true, end: true });
    expect(shaftVertices(fit)).toHaveLength(3);
  });

  it('the shape angle lock straightens a one-segment shaft; without it the angle stays', () => {
    const a = (4 * Math.PI) / 180;
    const vs: Vertex[] = [
      [0, 0],
      [200 * Math.cos(a), 200 * Math.sin(a)],
    ];
    const locked = drawWithShapeTool(arrowPath(vs, 20), 2, true).strokes[0]?.shape;
    const free = drawWithShapeTool(arrowPath(vs, 20), 2, false).strokes[0]?.shape;
    if (locked === undefined || free === undefined) throw new Error('no shape');
    const [, ly0 = 0, , ly1 = 1] = parseArrow(locked)?.shaft.params ?? [];
    expect(ly1).toBe(ly0);
    const [fx0 = 0, fy0 = 0, fx1 = 0, fy1 = 0] = parseArrow(free)?.shaft.params ?? [];
    expect((Math.atan2(fy1 - fy0, fx1 - fx0) * 180) / Math.PI).toBeCloseTo(4, 0);
  });

  it('a plain line and a rectangle still commit as before (no heads)', () => {
    const line = drawWithShapeTool(LONG, 2).strokes[0]?.shape;
    expect(line?.kind).toBe(SHAPE_KIND.line);
    const rect = drawWithShapeTool(
      [
        [0, 0],
        [200, 0],
        [200, 100],
        [0, 100],
        [0, 0],
      ],
      2,
    ).strokes[0]?.shape;
    expect(rect?.kind).toBe(SHAPE_KIND.rectangle);
  });
});

// ── Pen tool: hold-to-snap commit, Undo and the wet stroke ──────────────────────────────────────

/** The ballpoint on a real page document and `NotebookHistory`; records every wet outline it draws. */
async function penRig(width: number) {
  const clock = createFakeClock(1000);
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, clock);
  const history = createNotebookHistory<HistoryMeta>({ docs, origins: kit.model.origins });
  const pageDocs = createPageDocs({
    docs,
    model: kit.model,
    history,
    onOpened: () => undefined,
    onClosing: () => undefined,
  });
  pageDocs.setWanted(['p1']);
  const opened = await pageDocs.opened('p1');
  if (!opened) throw new Error('page p1 did not open');
  const page: PageAccessor = opened;
  const style: StrokeStyle = penStyle({ width });
  const wet: Outline[] = [];
  const ctx = {
    overlay: { request: () => undefined },
    hlc: kit.hlc,
    clock,
    ids: kit.ids,
    recordingClock: undefined,
    camera: { zoom: () => 1, reducedMotion: true },
    settings: {
      style: () => style,
      snapshot: () => ({ shapeAngleLock: true }),
      hoverPreview: () => false,
    },
    wet: {
      draw: (_pageId: string, outline: Outline) => {
        wet.push(outline);
      },
      clear: () => undefined,
    },
    haptic: () => undefined,
    emitGesture: () => undefined,
    strokeEnd: { run: () => false },
    readOnly: () => false,
    strings: { strokeLabel: 'Stroke', shapeLabel: 'Shape' },
    pages: {
      edit: <T>(id: string, label: string, fn: (p: PageAccessor) => T) => {
        if (history.busy) return null;
        return {
          value: history.run(label, { pageId: id, camera: null, selection: null }, () => {
            if (page.meta() === null) page.ensureMeta({ notebookId: 'nb1', pageId: id });
            return fn(page);
          }),
        };
      },
    },
  } as unknown as ToolContext;
  const read = (id: string): StrokeData => {
    const r = decodeStroke(page.stroke(id) ?? new Uint8Array());
    if (!r.ok) throw new Error(`${id}: decode failed (${r.reason})`);
    return r.stroke;
  };
  return { clock, history, page, wet, read, pen: createBallpoint(ctx) };
}

describe('C3 pen: a held arrow commits raw ink, then the arrow, under one id (A4 F7)', () => {
  withArrowKit();
  const LONG: readonly Vertex[] = [
    [0, 0],
    [300, 0],
  ];

  it.each(WIDTHS.map((w) => [w] as const))(
    'width %s: heads sized from the width, wet equals committed (E1), the first Undo restores the raw ink',
    async (width) => {
      const rig = await penRig(width);
      const readings = pathReadings(arrowPath(LONG, 24));
      rig.pen.onPointerDown(pointer(readings.slice(0, 1)));
      for (let i = 1; i < readings.length; i += 8) {
        rig.pen.onPointerMove(pointer(readings.slice(i, i + 8)));
      }
      rig.clock.advance(DEFAULT_GESTURES['snap.delayMs'] + 50);
      const lastWet = rig.wet.at(-1);
      rig.pen.onPointerUp(pointer(readings.slice(-1)));

      const ids = rig.page.strokeIds();
      expect(ids).toHaveLength(1);
      const id = ids[0] ?? '';
      const arrow = rig.read(id);
      const fit = arrow.shape;
      if (fit === undefined || lastWet === undefined) throw new Error('no snapped arrow');
      expect(parseArrow(fit)?.heads).toEqual(END);
      const barbs = barbLengths(fit);
      expect(barbs).toHaveLength(2);
      for (const b of barbs) expect(Math.abs(b - expectedHead(width))).toBeLessThanOrEqual(0.01);

      const committed = outlineStroke(arrow);
      expect(Array.from(lastWet.contours)).toEqual(Array.from(committed.contours));
      expect(lastWet.points.length).toBe(committed.points.length);
      let worst = 0;
      lastWet.points.forEach((v, i) => {
        worst = Math.max(worst, Math.abs(v - (committed.points[i] ?? Number.NaN)));
      });
      expect(worst).toBeLessThanOrEqual(0.15);

      expect(rig.history.undo()).not.toBeNull();
      expect(rig.page.strokeIds()).toEqual([id]);
      expect(rig.read(id).shape).toBeUndefined();
      expect(rig.history.undo()).not.toBeNull();
      expect(rig.page.strokeIds()).toHaveLength(0);
      rig.history.redo();
      rig.history.redo();
      expect(rig.read(id).shape).toEqual(fit);
    },
  );
});
