/**
 * HF4a fidelity (2026-12-09): the neck fix must not change clean writing. Each corpus stroke goes
 * through the real builder (readings at 240 Hz in 60 Hz batches, as the app feeds them) and is
 * compared with its outline before HF4a (`hf4aBaseOutlines.ts`, generated on 68f6943 by this file
 * with `HF4A_WRITE_BASE=<path>`), on the app's nonzero fill at zoom 2.03 and dpr 2:
 * - the ink that changes (device pixels inked in one outline and not the other) stays at or
 *   under 5 % of the ink before HF4a (measured: at most 1.9 %), except the 16 pt Highlighter's k,
 *   which may change up to 7 % (measured: 6.2 %, all of it added at the corner): the outline
 *   used to offset a sharp corner along the unnormalised lerp of its two directions, which
 *   pinched the chisel there to about half its width, and Change 10 keeps the corner full;
 * - dots and i-dots keep their size (area within 2 %);
 * - a right-angle turn and a V stay as sharp (the outer corner's reach within 0.5 pt);
 * - ends and the fountain pen's tapers keep their length (the reach past each end within 0.5 pt).
 */
import { describe, expect, it } from 'vitest';
import { createOutlineBuilder } from '@/ink/builder';
import type { Outline } from '@/ink/outline';
import type { PointerReading } from '@/ink/sample';
import { TOOL, type ToolCode } from '@/ink/types';
import { HF4A_BASE } from './hf4aBaseOutlines';
import { HLC, style } from './fixtures';
import { CoverageField } from './neck';
import { penReading } from './neckCases';

type Pt = readonly [number, number];

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const SCALE = 2.03 * 2;

function arc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  a0: number,
  a1: number,
  n: number,
): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as const;
  });
}

/** The polyline resampled every `step` pt (both ends kept). */
function resample(points: readonly Pt[], step = 0.6): Pt[] {
  const out: Pt[] = [];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1] ?? [0, 0];
    const [bx, by] = points[i] ?? [0, 0];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = i === 1 ? 0 : 1; k <= n; k++)
      out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out.length > 0 ? out : [...points];
}

interface Case {
  readonly name: string;
  readonly tool: ToolCode;
  readonly width: number;
  readonly points: readonly Pt[];
}

/** "Kavin" in cursive-free print, 20 pt ascenders, baseline y = 60: stems, a bowl, a V, a retrace and an arch. */
function kavin(): Pt[][] {
  const o = 20;
  return [
    resample([
      [o, 40],
      [o, 60],
    ]),
    resample([
      [o + 9, 42],
      [o + 1, 52],
      [o + 9, 60],
    ]),
    resample([
      ...arc(o + 15.5, 55, 3.5, 5, -0.1 * Math.PI, -1.9 * Math.PI, 30),
      [o + 19, 50],
      [o + 19, 60],
    ]),
    resample([
      [o + 23, 50],
      [o + 26, 60],
      [o + 29, 50],
    ]),
    resample([
      [o + 32, 50],
      [o + 32, 60],
    ]),
    [[o + 32, 46]],
    resample([
      [o + 36, 50],
      [o + 36, 60],
      [o + 36, 54],
      ...arc(o + 39.5, 54, 3.5, 4, Math.PI, 2 * Math.PI, 16),
      [o + 43, 60],
    ]),
  ];
}

const CASES: readonly Case[] = [
  ...(
    [
      ['Ballpoint', TOOL.ballpoint, 2],
      ['Fineliner', TOOL.fineliner, 2],
      ['Fountain', TOOL.fountain, 2.5],
      ['Highlighter', TOOL.highlighter, 16],
    ] as const
  ).flatMap(([pen, tool, width]) =>
    kavin().map((points, n) => ({
      name: `${pen} ${String(width)} Kavin ${String(n)}`,
      tool,
      width,
      points,
    })),
  ),
  ...(
    [
      ['Ballpoint', TOOL.ballpoint, 2],
      ['Fineliner', TOOL.fineliner, 2],
      ['Fountain', TOOL.fountain, 2.5],
    ] as const
  ).flatMap(([pen, tool, width]) => [
    { name: `${pen} ${String(width)} tap`, tool, width, points: [[40, 40]] as Pt[] },
    {
      name: `${pen} ${String(width)} i-dot dab`,
      tool,
      width,
      points: [
        [40, 40],
        [40.2, 40.1],
        [40.3, 40.1],
      ] as Pt[],
    },
    {
      name: `${pen} ${String(width)} right angle`,
      tool,
      width,
      points: resample([
        [10, 10],
        [30, 10],
        [30, 30],
      ]),
    },
    {
      name: `${pen} ${String(width)} V`,
      tool,
      width,
      points: resample([
        [10, 10],
        [20, 30],
        [30, 10],
      ]),
    },
    {
      name: `${pen} ${String(width)} line`,
      tool,
      width,
      points: resample([
        [10, 10],
        [40, 10],
      ]),
    },
  ]),
];

function readings(points: readonly Pt[]): PointerReading[] {
  return points.map(([x, y], i) =>
    penReading(x, y, 1000 + (i * 1000) / 240, 0.3 + 0.2 * Math.sin(i / 9)),
  );
}

function build(c: Case): Outline {
  const b = createOutlineBuilder({
    tool: c.tool,
    style: style({ width: c.width, stabiliser: 0 }),
    pointerType: 'pen',
    twistSeen: false,
  });
  const r = readings(c.points);
  for (let i = 0; i < r.length; i += 4) b.push(r.slice(i, i + 4));
  return b.finish({ createdAt: HLC }).outline;
}

function baseOf(name: string): Outline {
  const base = HF4A_BASE[name];
  if (!base) throw new Error(`no base outline for ${name}`);
  return { points: Float64Array.from(base.points), contours: Uint32Array.from(base.contours) };
}

/** Device pixels inked (coverage ≥ 0.5) in `a`, in `b`, and in exactly one of them. */
function inkDiff(a: Outline, b: Outline): { a: number; b: number; changed: number } {
  const ca = new CoverageField(a, SCALE, 2);
  const cb = new CoverageField(b, SCALE, 2);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const o of [a, b]) {
    for (let i = 0; i < o.points.length; i += 2) {
      x0 = Math.min(x0, o.points[i] ?? 0);
      x1 = Math.max(x1, o.points[i] ?? 0);
      y0 = Math.min(y0, o.points[i + 1] ?? 0);
      y1 = Math.max(y1, o.points[i + 1] ?? 0);
    }
  }
  let na = 0;
  let nb = 0;
  let changed = 0;
  for (let j = Math.floor(y0 * SCALE) - 1; j <= Math.ceil(y1 * SCALE) + 1; j++) {
    for (let i = Math.floor(x0 * SCALE) - 1; i <= Math.ceil(x1 * SCALE) + 1; i++) {
      const ia = ca.pixel(i, j) >= 0.5;
      const ib = cb.pixel(i, j) >= 0.5;
      if (ia) na++;
      if (ib) nb++;
      if (ia !== ib) changed++;
    }
  }
  return { a: na, b: nb, changed };
}

/** How far the outline reaches from `p` along the unit direction `u` (pt). */
function reach(o: Outline, p: Pt, u: Pt): number {
  let best = -Infinity;
  for (let i = 0; i < o.points.length; i += 2) {
    best = Math.max(
      best,
      ((o.points[i] ?? 0) - p[0]) * u[0] + ((o.points[i + 1] ?? 0) - p[1]) * u[1],
    );
  }
  return best;
}

const R2 = Math.SQRT1_2;

/** Corner and end probes per case suffix: anchor point and outward direction. */
const PROBES: Readonly<Record<string, readonly (readonly [string, Pt, Pt])[]>> = {
  'right angle': [
    ['outer corner', [30, 10], [R2, -R2]],
    ['start', [10, 10], [-1, 0]],
    ['end', [30, 30], [0, 1]],
  ],
  V: [
    ['apex', [20, 30], [0, 1]],
    ['start', [10, 10], [0, -1]],
    ['end', [30, 10], [0, -1]],
  ],
  line: [
    ['start', [10, 10], [-1, 0]],
    ['end', [40, 10], [1, 0]],
  ],
};

const write = env?.HF4A_WRITE_BASE;

describe('HF4a fidelity: clean writing keeps its ink, dots, corners and ends', () => {
  if (write) {
    it('writes the base outlines', () => {
      const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } })
        .process;
      const fs = proc?.getBuiltinModule?.('node:fs') as {
        writeFileSync(p: string, d: string): void;
      };
      const lines = CASES.map((c) => {
        const o = build(c);
        const pts = Array.from(o.points, (v) => String(Number(v.toPrecision(9)))).join(', ');
        return `  ${JSON.stringify(c.name)}: { points: [${pts}], contours: [${Array.from(o.contours).join(', ')}] },`;
      });
      fs.writeFileSync(
        write,
        [
          '/**',
          ' * Outlines of the HF4a fidelity corpus (`hf4aFidelity.test.ts`) before HF4a: built on 68f6943 by that',
          ' * test with `HF4A_WRITE_BASE`, vertices rounded to 9 significant digits. Do not regenerate after HF4a.',
          ' */',
          'export const HF4A_BASE: Readonly<',
          '  Record<string, { readonly points: readonly number[]; readonly contours: readonly number[] }>',
          '> = {',
          ...lines,
          '};',
          '',
        ].join('\n'),
      );
    });
    return;
  }

  it('the ink that changes stays at or under 5 % of the ink before HF4a (the Highlighter k 7 %)', () => {
    const report: string[] = [];
    for (const c of CASES) {
      const d = inkDiff(baseOf(c.name), build(c));
      const limit = c.name === 'Highlighter 16 Kavin 1' ? 0.07 : 0.05;
      if (d.changed > limit * d.a)
        report.push(`${c.name}: ${String(d.changed)} of ${String(d.a)} px changed`);
    }
    expect(report).toEqual([]);
  });

  it('dots and i-dots keep their size', () => {
    for (const c of CASES.filter((k) => k.name.endsWith('tap') || k.name.endsWith('dab'))) {
      const d = inkDiff(baseOf(c.name), build(c));
      expect(Math.abs(d.b - d.a) / d.a, c.name).toBeLessThanOrEqual(0.02);
    }
  });

  it('a right angle and a V stay sharp, and ends and tapers keep their length (0.5 pt)', () => {
    for (const c of CASES) {
      const kind = Object.keys(PROBES).find((k) => c.name.endsWith(` ${k}`));
      if (!kind) continue;
      const head = build(c);
      const base = baseOf(c.name);
      for (const [what, p, u] of PROBES[kind] ?? []) {
        expect(
          Math.abs(reach(head, p, u) - reach(base, p, u)),
          `${c.name} ${what}`,
        ).toBeLessThanOrEqual(0.5);
      }
    }
  });
});
