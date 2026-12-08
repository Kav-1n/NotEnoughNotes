import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createOutlineBuilder } from './builder';
import { highlighterComposite } from './color';
import { strokeBounds } from './hit';
import {
  INK_ALGORITHM_VERSION,
  OUTLINE_FILL_RULE,
  outlineBounds,
  outlineStroke,
  strokeSpine,
  traceOutline,
  vertexBounds,
  type Outline,
  type PathSink,
} from './outline';
import { maxFootprintRadius } from './pens';
import { TWO_PI } from './quant';
import type { StrokeData, ToolCode } from './types';
import {
  HLC,
  INK_SEED,
  goldenStrokes,
  makeStroke,
  reading,
  readingsArb,
  strokeArb,
  style,
  styleArb,
  toolArb,
} from '@/test/ink/fixtures';
import { OUTLINE_GOLDEN } from '@/test/ink/outlineGolden';

const RUNS = { seed: INK_SEED, numRuns: 300 };

function allFinite(a: Float64Array): boolean {
  return a.every((v) => Number.isFinite(v));
}

/** Seeded uniform [0, 1) (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(next: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(TWO_PI * next());
}

describe('outline invariants (ADR-0007 §4)', () => {
  const builtArb = fc
    .record({
      tool: toolArb,
      style: styleArb,
      readings: readingsArb({ angles: true, twist: true, wild: true, maxLength: 60 }),
    })
    .map(({ tool, style: st, readings }) => {
      const b = createOutlineBuilder({ tool, style: st, pointerType: 'pen', twistSeen: true });
      b.push(readings);
      return b.finish({ createdAt: HLC }).stroke;
    });

  function checkInvariants(s: StrokeData): void {
    const outline = outlineStroke(s);
    expect(allFinite(outline.points)).toBe(true);
    const spine = strokeSpine(s);
    for (const plane of [spine.x, spine.y, spine.t, spine.pressure, spine.halfWidth]) {
      expect(allFinite(plane)).toBe(true);
    }
    // Outline ⊆ strokeBounds.
    const box = strokeBounds(s);
    const ob = outlineBounds(outline);
    if (ob !== null) {
      expect(ob.x).toBeGreaterThanOrEqual(box.x - 1e-9);
      expect(ob.y).toBeGreaterThanOrEqual(box.y - 1e-9);
      expect(ob.x + ob.w).toBeLessThanOrEqual(box.x + box.w + 1e-9);
      expect(ob.y + ob.h).toBeLessThanOrEqual(box.y + box.h + 1e-9);
    }
    // Filtered spine ⊆ the raw bounding box (raw positions snap to the 1/64 pt grid first).
    const rb = vertexBounds(
      Float64Array.from(Array.from(s.samples.x).flatMap((x, i) => [x, s.samples.y[i] ?? 0])),
      0,
      s.samples.x.length,
    );
    if (rb === null) throw new Error('empty stroke');
    const half = 1 / 128;
    for (let i = 0; i < spine.x.length; i++) {
      expect(spine.x[i]).toBeGreaterThanOrEqual(rb.x - half);
      expect(spine.x[i]).toBeLessThanOrEqual(rb.x + rb.w + half);
      expect(spine.y[i]).toBeGreaterThanOrEqual(rb.y - half);
      expect(spine.y[i]).toBeLessThanOrEqual(rb.y + rb.h + half);
    }
  }

  // About one stroke in five is a pencil (B1p) whose random segments, up to 20,000 pt long, hold
  // tens of thousands of grain holes: about 4 s for the 300 runs without coverage on the build
  // server, several times that with coverage under load.
  it('[ADR-0007] no NaN or infinity; outline ⊆ strokeBounds; spine ⊆ raw bounds (arbitrary strokes)', () => {
    fc.assert(fc.property(strokeArb, checkInvariants), RUNS);
  }, 120_000);

  it('[ADR-0007] the same for builder strokes with duplicates, zero pressure and extreme angles', () => {
    fc.assert(fc.property(builtArb, checkInvariants), RUNS);
  });

  it('[ADR-0007] dots, zero-length strokes and extreme planes', () => {
    const cases: StrokeData[] = [];
    for (const tool of [1, 2, 3, 4] as ToolCode[]) {
      cases.push(makeStroke({ tool, x: [5], y: [5] }));
      cases.push(makeStroke({ tool, x: [5, 5, 5], y: [5, 5, 5], pressure: [0, 1, 0] }));
      cases.push(
        makeStroke({
          tool,
          style: { width: 0.25 },
          x: [0, 0.01, 0.02, 1e4],
          y: [0, 0, 0, -1e4],
          t: [0, 0, 0, 0],
          pressure: [0, 0, 1, 1],
          altitude: [0, 0, Math.PI / 2, Math.PI / 2],
          azimuth: [0, TWO_PI - 1e-9, Math.PI, 0],
          twist: [0, TWO_PI - 1e-9, 1, 2],
        }),
      );
      cases.push(
        makeStroke({
          tool,
          style: { width: 40, stabiliser: 100, nibAngle: 179.99 },
          x: [0, 1, 0, 1, 0],
          y: [0, 0, 0, 0, 0],
          t: [0, 1e9, 1e9, 2e9, 2e9],
          pressureMode: 'simulated',
        }),
      );
    }
    for (const s of cases) {
      checkInvariants(s);
      const outline = outlineStroke(s);
      expect(outline.points.length).toBeGreaterThan(0);
      expect(Array.from(outline.contours)).toEqual([0]);
    }
  });
});

describe('golden outlines (algorithmVersion 1)', () => {
  it('locks every pen within 1e-9 pt', () => {
    expect(INK_ALGORITHM_VERSION).toBe(1);
    const strokes = goldenStrokes();
    expect(Object.keys(OUTLINE_GOLDEN)).toEqual(strokes.map((g) => g.name));
    for (const { name, stroke } of strokes) {
      const got = outlineStroke(stroke).points;
      const want = OUTLINE_GOLDEN[name] ?? [];
      expect(got.length, name).toBe(want.length);
      let worst = 0;
      for (let i = 0; i < got.length; i++) {
        worst = Math.max(worst, Math.abs((got[i] ?? 0) - (want[i] ?? 0)));
      }
      expect(worst, name).toBeLessThanOrEqual(1e-9);
    }
  });
});

describe('outlineStroke, strokeSpine and traceOutline', () => {
  it('draws every valid tool (pencil and tape since B1p) and throws on bad input', () => {
    const pencil = makeStroke({ tool: 5, x: [0, 10], y: [0, 0] });
    expect(outlineStroke(pencil).points.length).toBeGreaterThan(0);
    expect(outlineStroke(pencil).bodyContours).toBe(1);
    const tape = makeStroke({ tool: 6, x: [0, 10], y: [0, 0] });
    expect(outlineStroke(tape).contours).toHaveLength(1);
    expect(outlineStroke(tape).bodyContours).toBeUndefined();
    expect(() => outlineStroke({ ...pencil, tool: 7 as ToolCode })).toThrow(/tool/);
    expect(() => outlineStroke({ ...pencil, algorithmVersion: 2 })).toThrow(/algorithmVersion/);
    expect(() => outlineStroke({ ...pencil, pressureMode: 'measured' })).toThrow();
    expect(() => strokeSpine({ ...pencil, tool: 9 as ToolCode })).toThrow(/tool/);
  });

  it('strokeSpine reports grid-snapped time, effective pressure and half-widths per sample', () => {
    const s = makeStroke({
      x: [0, 10, 10, 30],
      y: [0, 0, 0, 0],
      t: [100, 108.1, 108.2, 120],
      pressure: [0.2, 0.4, 0.6, 1],
    });
    const spine = strokeSpine(s);
    expect(Array.from(spine.t)).toEqual([0, 8, 8.25, 20]);
    expect(Array.from(spine.pressure)).toEqual([51 / 255, 102 / 255, 153 / 255, 1]);
    // The duplicate merges into one kept point: the last reading wins.
    expect(spine.halfWidth[1]).toBe(spine.halfWidth[2]);
    expect(spine.halfWidth[2]).toBeCloseTo(1 * (0.6 + 0.4 * (153 / 255)), 12);
  });

  it(`traces midpoint quadratics, closes each contour and fills with ${OUTLINE_FILL_RULE}`, () => {
    const calls: string[] = [];
    const sink: PathSink = {
      moveTo: (x, y) => calls.push(`M${String(x)},${String(y)}`),
      lineTo: (x, y) => calls.push(`L${String(x)},${String(y)}`),
      quadraticCurveTo: (a, b, x, y) =>
        calls.push(`Q${String(a)},${String(b)},${String(x)},${String(y)}`),
      closePath: () => calls.push('Z'),
    };
    const square: Outline = {
      points: Float64Array.of(0, 0, 2, 0, 2, 2, 0, 2),
      contours: Uint32Array.of(0),
    };
    traceOutline(square, sink);
    expect(calls).toEqual(['M0,1', 'Q0,0,1,0', 'Q2,0,2,1', 'Q2,2,1,2', 'Q0,2,0,1', 'Z']);
    calls.length = 0;
    traceOutline(
      { points: Float64Array.of(0, 0, 4, 0, 9, 9, 8, 8, 7, 9), contours: Uint32Array.of(0, 2) },
      sink,
    );
    expect(calls).toEqual([
      'M0,0',
      'L4,0',
      'Z',
      'M8,9',
      'Q9,9,8.5,8.5',
      'Q8,8,7.5,8.5',
      'Q7,9,8,9',
      'Z',
    ]);
    calls.length = 0;
    traceOutline({ points: new Float64Array(0), contours: Uint32Array.of(0) }, sink);
    expect(calls).toEqual([]);
    expect(OUTLINE_FILL_RULE).toBe('nonzero');
    expect(vertexBounds(square.points, 3, 1)).toBeNull();
    expect(vertexBounds(square.points, -5, 99)).toEqual({ x: 0, y: 0, w: 2, h: 2 });
  });
});

describe('pens (PRD INK-1 to INK-3)', () => {
  // Right along y = 0, then down along x = 45 (stabiliser 0: the spine is the samples).
  const xs = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 45, 45, 45, 45, 45, 45, 45, 45, 45];
  const ys = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 15, 20, 25, 30, 35, 40, 45];
  const ramp = xs.map((_, i) => i / (xs.length - 1));
  const W = 8;
  const spineOf = (
    tool: ToolCode,
    nibAngle: number | 'auto' = 'auto',
  ): ReturnType<typeof strokeSpine> =>
    strokeSpine(makeStroke({ tool, style: { width: W, nibAngle }, x: xs, y: ys, pressure: ramp }));
  const horizontal = [2, 3, 4, 5, 6, 7, 8];
  const vertical = [11, 12, 13, 14, 15, 16, 17];

  it('[INK-1] four distinct width profiles', () => {
    const ball = spineOf(1);
    const fountain = spineOf(2, 0);
    const fine = spineOf(3);
    const high = spineOf(4, 90);
    for (let i = 0; i < xs.length; i++) {
      const p = ball.pressure[i] ?? 0;
      // Ballpoint: base × (0.6 + 0.4p).
      expect(ball.halfWidth[i]).toBeCloseTo((W / 2) * (0.6 + 0.4 * p), 12);
      // Fineliner: constant.
      expect(fine.halfWidth[i]).toBe(W / 2);
    }
    for (const i of horizontal) {
      const p = fountain.pressure[i] ?? 0;
      // Fountain, horizontal nib: along the nib 0.35, across it 1.0, × (0.7 + 0.3p).
      expect(fountain.halfWidth[i]).toBeCloseTo((W / 2) * 0.35 * (0.7 + 0.3 * p), 12);
      // Highlighter, vertical long side: a horizontal stroke is the full width.
      expect(high.halfWidth[i]).toBeCloseTo(W / 2, 12);
    }
    for (const i of vertical) {
      const p = fountain.pressure[i] ?? 0;
      expect(fountain.halfWidth[i]).toBeCloseTo((W / 2) * (0.7 + 0.3 * p), 12);
      expect(high.halfWidth[i]).toBeCloseTo(W / 6, 12);
    }
    // Pairwise distinct.
    const profiles = [ball, fountain, fine, high].map((s) => Array.from(s.halfWidth).join());
    expect(new Set(profiles).size).toBe(4);
  });

  it('[INK-1] a pen at pressure 0 is simulated: 0.5 at the start, wider slow, thinner fast', () => {
    const run = (speed: number): ReturnType<typeof strokeSpine> => {
      const b = createOutlineBuilder({
        tool: 1,
        style: style({ width: W }),
        pointerType: 'pen',
        twistSeen: false,
      });
      b.push(
        Array.from({ length: 40 }, (_, i) => reading(i * speed * 8, 0, i * 8, { pressure: 0 })),
      );
      const { stroke } = b.finish({ createdAt: HLC });
      expect(stroke.pressureMode).toBe('simulated');
      return strokeSpine(stroke);
    };
    const slow = run(0.02);
    const fast = run(1);
    expect(slow.pressure[0]).toBe(128 / 255);
    expect(fast.pressure[0]).toBe(128 / 255);
    // Target 0.65 − 0.3 × min(1, v / 0.5): 0.638 at 0.02 pt/ms, 0.35 at 1 pt/ms.
    expect(slow.pressure[39]).toBeCloseTo(0.65 - 0.3 * (0.02 / 0.5), 2);
    expect(fast.pressure[39]).toBeCloseTo(0.35, 2);
    expect(slow.halfWidth[39] ?? 0).toBeGreaterThan(fast.halfWidth[39] ?? 0);
    // Touch draws the same simulated profile.
    const b = createOutlineBuilder({
      tool: 1,
      style: style({ width: W }),
      pointerType: 'touch',
      twistSeen: false,
    });
    b.push(
      Array.from({ length: 40 }, (_, i) =>
        reading(i * 8, 0, i * 8, { pointerType: 'touch', pressure: 0 }),
      ),
    );
    expect(Array.from(strokeSpine(b.finish({ createdAt: HLC }).stroke).pressure)).toEqual(
      Array.from(fast.pressure),
    );
  });

  it('[INK-2] lateral variance of a jittery line falls across stabiliser 0/25/50/75/100', () => {
    const next = rng(INK_SEED);
    const n = 240;
    const x = Array.from({ length: n }, (_, i) => 2 * i);
    const y = Array.from({ length: n }, () => 100 + 1.5 * gaussian(next));
    const t = Array.from({ length: n }, (_, i) => 8 * i);
    const variance = (stabiliser: number): number => {
      const spine = strokeSpine(
        makeStroke({ style: { stabiliser }, x, y, t, pressureMode: 'none' }),
      );
      const tail = Array.from(spine.y).slice(20);
      const mean = tail.reduce((a, b) => a + b, 0) / tail.length;
      return tail.reduce((a, b) => a + (b - mean) ** 2, 0) / tail.length;
    };
    const v = [0, 25, 50, 75, 100].map(variance);
    for (let i = 1; i < v.length; i++) {
      expect(v[i] ?? 0).toBeLessThan(v[i - 1] ?? 0);
    }
    expect(v[4] ?? 0).toBeLessThan((v[0] ?? 0) / 3);
  });

  it('[INK-2] predicted samples never reach finish()', () => {
    fc.assert(
      fc.property(toolArb, readingsArb({ maxLength: 30 }), (tool, readings) => {
        const plain = createOutlineBuilder({
          tool,
          style: style(),
          pointerType: 'pen',
          twistSeen: false,
        });
        plain.push(readings);
        const peeking = createOutlineBuilder({
          tool,
          style: style(),
          pointerType: 'pen',
          twistSeen: false,
        });
        for (const r of readings) {
          peeking.push([r]);
          peeking.peek([
            { ...r, x: r.x + 40, t: r.t + 8 },
            { ...r, x: r.x + 80, t: r.t + 16 },
          ]);
        }
        const a = plain.finish({ createdAt: HLC });
        const b = peeking.finish({ createdAt: HLC });
        expect(b.stroke).toEqual(a.stroke);
        expect(b.outline.points).toEqual(a.outline.points);
      }),
      { seed: INK_SEED, numRuns: 100 },
    );
  });

  /** The long-side direction of a highlighter dot (corner 0 → corner 1), modulo π. */
  function chiselAngle(points: Float64Array): number {
    const a = Math.atan2((points[1] ?? 0) - (points[7] ?? 0), (points[0] ?? 0) - (points[6] ?? 0));
    return ((a % Math.PI) + Math.PI) % Math.PI;
  }

  it('[INK-3] twist rotates the highlighter chisel by exactly the twist angle', () => {
    const step = TWO_PI / 256;
    const dot = (twist: number): Float64Array =>
      outlineStroke(makeStroke({ tool: 4, style: { width: 12 }, x: [50], y: [60], twist: [twist] }))
        .points;
    const base = dot(0);
    // Long side vertical by default.
    expect(chiselAngle(base)).toBeCloseTo(Math.PI / 2, 12);
    for (const k of [1, 13, 32, 64, 100, 200]) {
      const tau = k * step;
      const turned = dot(tau);
      expect(chiselAngle(turned)).toBeCloseTo(
        (((Math.PI / 2 + tau) % Math.PI) + Math.PI) % Math.PI,
        12,
      );
      // Every vertex is the untwisted one rotated by τ about the centre.
      const c = Math.cos(tau);
      const s = Math.sin(tau);
      for (let i = 0; i < base.length; i += 2) {
        const dx = (base[i] ?? 0) - 50;
        const dy = (base[i + 1] ?? 0) - 60;
        expect(turned[i]).toBeCloseTo(50 + dx * c - dy * s, 9);
        expect(turned[i + 1]).toBeCloseTo(60 + dx * s + dy * c, 9);
      }
      // Along a horizontal stroke the sweep follows the twisted chisel.
      const spine = strokeSpine(
        makeStroke({
          tool: 4,
          style: { width: 12 },
          x: [0, 10, 20],
          y: [0, 0, 0],
          twist: [tau, tau, tau],
        }),
      );
      const theta = -Math.PI / 2 + tau;
      expect(spine.halfWidth[2]).toBeCloseTo(
        6 * Math.abs(Math.sin(theta)) + 2 * Math.abs(Math.cos(theta)),
        12,
      );
    }
    // An explicit nib angle ignores twist.
    const fixed = outlineStroke(
      makeStroke({
        tool: 4,
        style: { width: 12, nibAngle: 90 },
        x: [50],
        y: [60],
        twist: [32 * step],
      }),
    ).points;
    expect(Array.from(fixed)).toEqual(Array.from(base));
  });

  it('[INK-3] the automatic fountain nib follows the barrel: a right-handed grip gives a rising edge', () => {
    const across = (azimuth: number, dx: number, dy: number): number => {
      const n = 12;
      const spine = strokeSpine(
        makeStroke({
          tool: 2,
          style: { width: W },
          x: Array.from({ length: n }, (_, i) => i * dx),
          y: Array.from({ length: n }, (_, i) => i * dy),
          pressure: Array.from({ length: n }, () => 1),
          altitude: Array.from({ length: n }, () => 0.9),
          azimuth: Array.from({ length: n }, () => azimuth),
        }),
      );
      return spine.halfWidth[n - 1] ?? 0;
    };
    // Barrel toward the lower right (azimuth π/4, y-down): the edge runs lower-left to upper-right.
    const right = Math.PI / 4;
    expect(across(right, 4, -4)).toBeCloseTo((W / 2) * 0.35, 9); // rising stroke: hairline
    expect(across(right, 4, 4)).toBeCloseTo(W / 2, 9); // falling stroke: full width
    // Turn the barrel a quarter (a left-handed grip): the thick and thin directions swap.
    const left = (3 * Math.PI) / 4;
    expect(across(left, 4, 4)).toBeCloseTo((W / 2) * 0.35, 9);
    expect(across(left, 4, -4)).toBeCloseTo(W / 2, 9);
    // Twist turns the edge with the barrel roll: a quarter turn swaps them again.
    const rolled = strokeSpine(
      makeStroke({
        tool: 2,
        style: { width: W },
        x: Array.from({ length: 12 }, (_, i) => i * 4),
        y: Array.from({ length: 12 }, (_, i) => -i * 4),
        pressure: Array.from({ length: 12 }, () => 1),
        altitude: Array.from({ length: 12 }, () => 0.9),
        azimuth: Array.from({ length: 12 }, () => right),
        twist: Array.from({ length: 12 }, () => Math.PI / 2),
      }),
    );
    expect(rolled.halfWidth[11]).toBeCloseTo(W / 2, 9);
  });

  it('[INK-3] the highlighter composites per paper tone', () => {
    expect(highlighterComposite('light')).toEqual({ blend: 'multiply', alpha: 0.48 });
    expect(highlighterComposite('dark')).toEqual({ blend: 'screen', alpha: 0.42 });
  });

  it('maxFootprintRadius bounds every half-width of every pen', () => {
    fc.assert(
      fc.property(strokeArb, (s) => {
        const r = maxFootprintRadius(s);
        for (const h of strokeSpine(s).halfWidth) {
          expect(h).toBeLessThanOrEqual(r);
        }
      }),
      { seed: INK_SEED, numRuns: 100 },
    );
  });
});
