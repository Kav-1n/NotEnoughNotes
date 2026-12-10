/**
 * HF4a (2026-12-09): no white cuts inside pen strokes. Kavin's Ballpoint at 203 % on an iPad Air
 * (dpr 2) showed thin paper-coloured cuts right across the line every few millimetres, on stems,
 * turns and crossings, while writing and after the lift, at any speed. The outline's left and
 * right edges crossed over where the input backtracked or zigzagged by less than the stroke's
 * half-width, and the nonzero fill left those crossings empty. The fixes are Changes 9 to 13 in
 * `freehand/outline.ts` (with the reference vector `core.ts` passes); `docs/notes/HF4a.md` has the
 * causes. The harness (`neck.ts`, `neckCases.ts`) is adapted from the HF4 investigation's
 * `dotlib.ts`, `beads.test.ts` and `measure.test.ts`.
 *
 * The matrix (`neckCases.ts`): zoom 1.27, 1.79, 2.03 and 4; fractional or whole-CSS-px
 * coordinates (σ 0.05 pt noise either way); 2.5, 10, 40, 80 and 160 pt/s; tremor 0 to 0.3 pt;
 * 240, 120 and 60 Hz; stabiliser 0, 10 and 20: 1440 cells per pen and width, fed to the real
 * builder in 60 Hz batches and measured on the app's nonzero fill at dpr 2. The default run takes
 * every 31st cell (47 per pen and width; 31 is prime to every dimension's size, and the first
 * test checks that every value of each dimension appears), which takes 1 to 15 s per pen and
 * width on a loaded server. `NECK_FULL=1` runs all 1440 cells (1 to 10 min per pen and width)
 * and reports the residual cells below as failures; the Fountain test always takes the subset.
 *
 * Per cell:
 * - necks: no cross-section of the ink along the clean spine narrower than half the local
 *   nominal width (the HF4 report's definition);
 * - holes: no enclosed paper-coloured region that reaches more than 0.75 device pixel inside the
 *   ideal stroke;
 * - cuts: at most 2 paper-coloured device pixels in the inner half of the ideal stroke (and one
 *   device pixel inside its edge). A cut across the stroke also shows as a neck.
 *
 * On 68f6943 (before HF4a) the default subset fails every Ballpoint and Fineliner test (2 to 5
 * cells each), the Pencil test (1 cell) and the wet ink test (3 prefixes), and each direct case at
 * the end leaves 12 to 306 spine points bare. Over the full matrix the base fails 508 of the 8640
 * Ballpoint and Fineliner cells (38 to 132 per pen and width, necks down to 29 % of the width) and
 * HF4a leaves 31 (0 to 10 per pen and width), 22 of them at 400 % zoom: notches of 3 to 12 device
 * pixels at a tremor apex or a staircase corner, 7 enclosed pockets of 1 to 2 pixels (most where
 * the end cap meets a side) and one section at 49 % of the width. `docs/notes/HF4a.md` lists them.
 */
import { describe, expect, it } from 'vitest';
import { createOutlineBuilder } from '@/ink/builder';
import { pointRadius } from '@/ink/core';
import { outlineStroke, spineCore, type Outline } from '@/ink/outline';
import type { PointerReading } from '@/ink/sample';
import { TOOL, type ToolCode } from '@/ink/types';
import { HLC, style } from './fixtures';
import {
  buildCase,
  caseReadings,
  cleanSpine,
  measureCase,
  penReading,
  tracedSpine,
  type NeckCase,
  type NeckResult,
} from './neckCases';
import { bodyOutline, windingField } from './raster';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const FULL = env?.NECK_FULL === '1';
/** Every `STRIDE`th cell of the matrix (31 is prime to 4, 2, 5, 4, 3 and 3). */
const STRIDE = FULL ? 1 : 31;
/** Per test: CI runs at load 20 to 30 with coverage, about 6 times slower than a plain run. */
const TIMEOUT = FULL ? 1_800_000 : 300_000;

const ZOOMS = [1.27, 1.79, 2.03, 4];
const SPEEDS = [2.5, 10, 40, 80, 160];
const AMPS = [0, 0.1, 0.2, 0.3];
const HZS = [240, 120, 60];
const STABS = [0, 10, 20];

/** The matrix cells for one pen and width, seeds 1 to 1440 in this order; every `stride`th one. */
function cells(tool: ToolCode, width: number, stride = STRIDE): NeckCase[] {
  const out: NeckCase[] = [];
  let seed = 1;
  for (const zoom of ZOOMS)
    for (const whole of [false, true])
      for (const speed of SPEEDS)
        for (const amp of AMPS)
          for (const hz of HZS)
            for (const stabiliser of STABS) {
              if ((seed - 1) % stride === 0) {
                out.push({ tool, width, zoom, speed, amp, whole, hz, stabiliser, seed });
              }
              seed++;
            }
  return out;
}

function label(c: NeckCase, m: NeckResult): string {
  const at = (p: [number, number] | null): string => p?.map((v) => v.toFixed(2)).join(',') ?? '-';
  return (
    `seed ${String(c.seed)} z${String(c.zoom)} ${c.whole ? 'whole' : 'frac'} ${String(c.speed)} pt/s ` +
    `tremor ${String(c.amp)} ${String(c.hz)} Hz ` +
    `stab ${String(c.stabiliser)}: necks ${String(m.necks)} (min ${m.minRatio.toFixed(2)} at ${m.minAt.toFixed(1)} pt), ` +
    `holes ${String(m.holes)} at ${at(m.firstHole)}, cuts ${String(m.cutRegions)} (${String(m.cutPixels)} px) at ${at(m.firstCut)}`
  );
}

interface Measured {
  readonly c: NeckCase;
  readonly m: NeckResult;
}

function measureAll(list: readonly NeckCase[]): Measured[] {
  return list.map((c) => {
    const b = buildCase(c, caseReadings(c));
    return { c, m: measureCase(c, b.finished.outline, b.finished.stroke, cleanSpine(c)) };
  });
}

/** Cells with a neck, a hole or more than 2 cut pixels. */
function badCells(list: readonly NeckCase[]): string[] {
  return measureAll(list)
    .filter(({ m }) => m.necks > 0 || m.holes > 0 || m.cutPixels > 2)
    .map(({ c, m }) => label(c, m));
}

/**
 * The Fountain's necks and holes per seed of the default subset (every 31st cell) on 68f6943
 * (seeds not listed had none), measured with this file's harness. The Fountain's nominal width
 * follows the direction of each noisy kept point, so its sections are compared with the base rather
 * than with zero. Over the full matrix 68f6943 has necks in 54 of the 1440 cells and HF4a in 17;
 * 6 of those have more necks than the base (sections at 36 to 48 % of the nominal width, no cut
 * across): `docs/notes/HF4a.md` lists them.
 */
const FOUNTAIN_BASE: Readonly<Record<number, readonly [necks: number, holes: number]>> = {
  1086: [1, 0],
  1148: [1, 1],
  1303: [1, 0],
  1396: [1, 0],
};

describe('HF4a: no necks, holes or cuts across the stroke (matrix, nonzero fill, dpr 2)', () => {
  it('the default subset covers every value of each dimension', () => {
    const list = cells(TOOL.ballpoint, 2);
    expect(new Set(list.map((c) => c.zoom)).size).toBe(ZOOMS.length);
    expect(new Set(list.map((c) => c.whole)).size).toBe(2);
    expect(new Set(list.map((c) => c.speed)).size).toBe(SPEEDS.length);
    expect(new Set(list.map((c) => c.amp)).size).toBe(AMPS.length);
    expect(new Set(list.map((c) => c.hz)).size).toBe(HZS.length);
    expect(new Set(list.map((c) => c.stabiliser)).size).toBe(STABS.length);
  });

  for (const [name, tool] of [
    ['Ballpoint', TOOL.ballpoint],
    ['Fineliner', TOOL.fineliner],
  ] as const) {
    for (const width of [1, 2, 4]) {
      it(
        `${name} ${String(width)} pt`,
        () => {
          expect(badCells(cells(tool, width))).toEqual([]);
        },
        TIMEOUT,
      );
    }
  }

  it(
    'Fountain 2.5 pt: no more necks than 68f6943 in any subset cell (its width follows the direction)',
    () => {
      const worse = measureAll(cells(TOOL.fountain, 2.5, 31))
        .filter(({ c, m }) => m.necks > (FOUNTAIN_BASE[c.seed] ?? [0, 0])[0])
        .map(
          ({ c, m }) => `${label(c, m)}; 68f6943 had ${String(FOUNTAIN_BASE[c.seed] ?? [0, 0])}`,
        );
      expect(worse).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'Highlighter 16 pt: no necks (the chisel is not a disc sweep, so cuts are not measured)',
    () => {
      // Every 186th cell (8, two per zoom): a 16 pt stroke takes about 5 s per cell to measure.
      const necked = measureAll(cells(TOOL.highlighter, 16, STRIDE * 6))
        .filter(({ m }) => m.necks > 0)
        .map(({ c, m }) => label(c, m));
      expect(necked).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'the Pencil 2 pt body: no necks or holes (its grain is cut out of the body, not measured)',
    () => {
      const bad = measureAll(cells(TOOL.pencil, 2))
        .filter(({ m }) => m.necks > 0 || m.holes > 0)
        .map(({ c, m }) => label(c, m));
      expect(bad).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'the wet ink while writing has no necks, holes or cuts either (peek with a predicted batch)',
    () => {
      const bad: string[] = [];
      for (const c of cells(TOOL.ballpoint, 2, STRIDE * 3)) {
        const readings = caseReadings(c);
        const fractions = [0.3, 0.55, 0.8];
        const built = buildCase(c, readings, fractions);
        const batch = Math.max(1, Math.round(c.hz / 60));
        fractions.forEach((f, n) => {
          const mark = Math.floor(f * readings.length);
          const end = Math.min(readings.length, (Math.floor(mark / batch) + 1) * batch);
          const prefix = buildCase(c, readings.slice(0, end)).finished.stroke;
          const wet = built.wet[n];
          if (!wet) throw new Error('missing wet outline');
          const m = measureCase(c, wet, prefix, cleanSpine(c, end));
          if (m.necks > 0 || m.holes > 0 || m.cutPixels > 2)
            bad.push(`wet ${String(f)}: ${label(c, m)}`);
        });
      }
      expect(bad).toEqual([]);
    },
    TIMEOUT,
  );
});

/** Readings along a polyline of (x, y) pt at `speed` pt/s, steady pressure. */
function along(points: readonly (readonly [number, number])[], speed = 10): PointerReading[] {
  const out: PointerReading[] = [];
  let t = 1000;
  let prev = points[0];
  for (const p of points) {
    if (prev) t += (Math.hypot(p[0] - prev[0], p[1] - prev[1]) / speed) * 1000;
    out.push(penReading(p[0], p[1], t, 0.3));
    prev = p;
  }
  return out;
}

/** Samples every `step` pt of the polyline, inclusive of both ends. */
function densify(points: readonly (readonly [number, number])[], step: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1] ?? [0, 0];
    const [bx, by] = points[i] ?? [0, 0];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = i === 1 ? 0 : 1; k <= n; k++)
      out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

/** Points on the traced kept spine (1.5 pt and the end caps skipped) whose half-radius disc is not fully inked. */
function bareSpine(outline: Outline, stroke: Parameters<typeof spineCore>[0]): string[] {
  const core = spineCore(stroke);
  const K = core.K;
  const hw = Array.from({ length: K }, (_, k) => pointRadius(core, k));
  const sp = tracedSpine(core.kx.slice(0, K), core.ky.slice(0, K), hw);
  const wind = windingField(stroke.tool === TOOL.pencil ? bodyOutline(outline) : outline);
  const bare: string[] = [];
  let run = 0;
  const total = sp.x.reduce(
    (acc, x, i) =>
      i === 0 ? 0 : acc + Math.hypot(x - (sp.x[i - 1] ?? 0), (sp.y[i] ?? 0) - (sp.y[i - 1] ?? 0)),
    0,
  );
  for (let i = 0; i < sp.x.length; i++) {
    if (i > 0)
      run += Math.hypot((sp.x[i] ?? 0) - (sp.x[i - 1] ?? 0), (sp.y[i] ?? 0) - (sp.y[i - 1] ?? 0));
    const h = sp.hw[i] ?? 0;
    const skip = Math.max(1.5, 2 * h);
    if (run < skip || run > total - skip) continue;
    const x = sp.x[i] ?? 0;
    const y = sp.y[i] ?? 0;
    for (let a = 0; a <= 8; a++) {
      const r = a === 8 ? 0 : h / 2;
      const px = x + r * Math.cos((a * Math.PI) / 4);
      const py = y + r * Math.sin((a * Math.PI) / 4);
      if (wind(px, py) === 0) {
        bare.push(`${px.toFixed(3)},${py.toFixed(3)}`);
        break;
      }
    }
  }
  return bare;
}

function sameBits(a: Float64Array, b: Float64Array): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}

type Pen = readonly [name: string, tool: ToolCode, width: number];

/**
 * Inputs that turn back within the stroke's width, each with the pens on which 68f6943 left part of
 * the spine bare (its outline crossed itself there). On 68f6943 the same inputs did not cut the
 * other pens, and a clean backtrack, staircase or hairpin cut no pen (they need the matrix's noise),
 * so the matrix above carries those.
 */
const DIRECT: readonly (readonly [
  string,
  readonly (readonly [number, number])[],
  readonly Pen[],
])[] = [
  [
    'a lateral zigzag smaller than the half-width',
    Array.from({ length: 60 }, (_, i) => [10 + i * 0.2, 10 + (i % 2) * 0.3] as const),
    [
      ['Ballpoint', TOOL.ballpoint, 1],
      ['Ballpoint', TOOL.ballpoint, 2],
      ['Pencil', TOOL.pencil, 2],
    ],
  ],
  [
    'a right-angle turn followed by a short reversal',
    densify(
      [
        [10, 10],
        [16, 10],
        [16, 16],
        [16, 15.5],
        [16.4, 22],
      ],
      0.1,
    ),
    [
      ['Ballpoint', TOOL.ballpoint, 1],
      ['Ballpoint', TOOL.ballpoint, 4],
    ],
  ],
];

describe('HF4a: input that turns back within the width keeps the spine inked', () => {
  for (const [name, points, pens] of DIRECT) {
    for (const [pen, tool, width] of pens) {
      it(`${name}: ${pen} ${String(width)} pt; outlineStroke equals finish() (E1)`, () => {
        const b = createOutlineBuilder({
          tool,
          style: style({ width, stabiliser: 0 }),
          pointerType: 'pen',
          twistSeen: false,
        });
        const readings = along(points);
        for (let i = 0; i < readings.length; i += 4) b.push(readings.slice(i, i + 4));
        const done = b.finish({ createdAt: HLC });
        expect(bareSpine(done.outline, done.stroke)).toEqual([]);
        expect(sameBits(outlineStroke(done.stroke).points, done.outline.points)).toBe(true);
      });
    }
  }
});
