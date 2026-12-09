/**
 * HF5 corpus: scribble to erase at slow speeds, through the editor's path. Every stroke is built by the pen's
 * `createOutlineBuilder` (default pen: ballpoint, width 2, stabiliser 0) from timed 240 Hz readings while a real
 * draw-and-hold controller watches it (a snapped stroke commits as a shape and never reaches the filter), then
 * decided as the `'scribble'` filter decides: `isScribbleStroke`, the page strokes whose bounds meet the inflated
 * box, `findScribbleEraseTargets`.
 *
 * What HF5 found (docs/notes/HF5.md): the window is the only time rule (three alternating reversals, so two passes,
 * within `windowMs`), and it is also all that keeps slow narrow zigzag writing (w, v, W, M) and slow hatching in an
 * open shape from erasing the ink under them. So the window stays at the 700 ms of the 2026-12-09 release, and this
 * corpus holds the shipped config to it: nothing in the false-positive groups may erase that 700 ms leaves.
 *
 * `npx vitest run src/engine/gestures/scribbleSpeedCorpus.test.ts --mode hf5-report` prints the note's tables.
 */
import { describe, expect, it } from 'vitest';
import {
  createOutlineBuilder,
  findScribbleEraseTargets,
  isScribbleStroke,
  outlineStroke,
  SCRIBBLE_CONFIG,
  strokeBounds,
  TOOL,
  type ScribbleConfig,
  type StrokeData,
} from '@/ink';
import { inflate, intersects } from '@/lib/pure/geometry';
import { DEFAULT_GESTURES } from '@/model/prefs';
import { createFakeClock } from '@/test/data/fakeClock';
import { HLC, makeStroke, style } from '@/test/ink/fixtures';
import {
  HANDWRITING,
  UNITS_PER_X_HEIGHT,
  type CorpusStroke,
  type Vertex,
} from '@/test/ink/handwritingCorpus';
import {
  circlePath,
  dot,
  glyphBox,
  hatchZigzag,
  line,
  scribbleStroke,
  sweepWord,
  SWEEP_LENGTHS_PT,
  SWEEP_ORIENTATIONS,
  SWEEP_PASS_MS,
  SWEEP_PASSES,
  walk,
  waveWord,
  writeGlyph,
  ZIGZAG_WRITING,
  type ScribbleSpec,
  type TimedPoint,
} from '@/test/ink/scribbleSpeedCorpus';
import { createDrawHold } from '../tools/drawHold';
import { SCRIBBLE_FILTER_CONFIG } from './scribbleFilter';

/** The window of the 2026-12-09 release: the reference every false-positive group is held to. */
const RELEASE: ScribbleConfig = Object.freeze({ ...SCRIBBLE_CONFIG, windowMs: 700 });
/** What the editor's `'scribble'` filter uses. */
const SHIPPED: ScribbleConfig = SCRIBBLE_FILTER_CONFIG;

function windowed(windowMs: number): ScribbleConfig {
  return Object.freeze({ ...SCRIBBLE_CONFIG, windowMs });
}

/** A small value-based seed, so a run gets the same stroke whatever grid it is part of. */
function seedOf(...parts: readonly number[]): number {
  return parts.reduce((h, p) => (Math.imul(h, 31) + Math.round(p * 10)) | 0, 17) >>> 0;
}

interface PenStroke {
  readonly data: StrokeData;
  /** Draw-and-hold snapped it: it commits as a shape and never reaches the stroke-end filters. */
  readonly snapped: boolean;
}

/** Feeds timed readings (page pt) to the pen's builder and a draw-and-hold controller at zoom 1. */
function pen(points: readonly TimedPoint[]): PenStroke {
  const builder = createOutlineBuilder({
    tool: TOOL.ballpoint,
    style: style({ stabiliser: 0 }),
    pointerType: 'pen',
    twistSeen: false,
  });
  const clock = createFakeClock();
  const xs: number[] = [];
  const ys: number[] = [];
  const ts: number[] = [];
  // An object, not a `let`: the hold flips it from inside `clock.advance`, which control-flow analysis cannot see.
  const state = { snapped: false };
  const hold = createDrawHold({
    mode: 'shape',
    clock,
    enabled: DEFAULT_GESTURES['snap.enabled'],
    delayMs: DEFAULT_GESTURES['snap.delayMs'],
    angleLock: true,
    reducedMotion: true,
    screenScale: () => 1,
    getPoints: () => ({ x: xs, y: ys }),
    getRawStroke: () => makeStroke({ x: xs, y: ys, t: ts }),
    onSnap: () => {
      state.snapped = true;
    },
    onAdjust: () => undefined,
  });
  let prevT = points[0]?.t ?? 0;
  for (const p of points) {
    clock.advance(p.t - prevT);
    prevT = p.t;
    if (state.snapped) break;
    builder.push([
      {
        x: p.x,
        y: p.y,
        t: p.t,
        pressure: p.pressure,
        tiltX: 0,
        tiltY: 0,
        twist: 0,
        buttons: 1,
        pointerType: 'pen',
      },
    ]);
    xs.push(p.x);
    ys.push(p.y);
    ts.push(p.t);
    hold.onPoint({ x: p.x, y: p.y }, p.t);
  }
  hold.cancel();
  return { data: builder.finish({ createdAt: HLC }).stroke, snapped: state.snapped };
}

type Ink = readonly (readonly TimedPoint[])[];

/** The ink already on the page, as pen strokes keyed `s0`, `s1`, … */
function inkPage(ink: Ink): Map<string, StrokeData> {
  return new Map(ink.map((pts, i) => [`s${String(i)}`, pen(pts).data] as const));
}

/** The ids the `'scribble'` filter erases for `stroke` on a page holding `page`, under `cfg`. */
function erased(
  stroke: PenStroke,
  page: ReadonlyMap<string, StrokeData>,
  cfg: ScribbleConfig,
): string[] {
  if (stroke.snapped || !isScribbleStroke(stroke.data, cfg)) return [];
  const bounds = strokeBounds(stroke.data);
  const box = inflate(bounds, cfg.boxInflatePt);
  const candidates = [...page]
    .filter(([, s]) => intersects(strokeBounds(s), box))
    .map(([id, s]) => ({ id, stroke: s }));
  if (candidates.length === 0) return [];
  return findScribbleEraseTargets(
    { stroke: stroke.data, outline: outlineStroke(stroke.data), bounds },
    candidates,
    cfg,
  );
}

/** The shortest window (ms) that makes `data` scribble-shaped, or Infinity when no window does. */
function minWindow(data: StrokeData): number {
  if (!isScribbleStroke(data, windowed(1e9))) return Infinity;
  let lo = 0;
  let hi = 60_000;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (isScribbleStroke(data, windowed(mid))) hi = mid;
    else lo = mid;
  }
  return hi;
}

// ---------------------------------------------------------------------------------------------------------------
// The sweep: deliberate scribbles over a written word.

interface SweepCell {
  readonly label: string;
  readonly spec: ScribbleSpec;
  readonly scribble: PenStroke;
  /** The written word the scribble crosses, id `w`. */
  readonly page: ReadonlyMap<string, StrokeData>;
}

/** A sweep cell by its indices in the `SWEEP_*` lists (its seed comes from them, so the note's table reproduces). */
function sweepCell(o: number, l: number, n: number, d: number): SweepCell {
  const orientation = SWEEP_ORIENTATIONS[o] ?? SWEEP_ORIENTATIONS[0];
  const spec: ScribbleSpec = {
    passes: SWEEP_PASSES[n] ?? 6,
    passMs: SWEEP_PASS_MS[d] ?? 150,
    lengthPt: SWEEP_LENGTHS_PT[l] ?? 24,
    angleDeg: orientation.angleDeg,
    seed: 5000 + ((o * 7 + l) * 11 + n) * 13 + d,
    cx: 200,
    cy: 200,
  };
  return {
    label: `${orientation.label} ${String(spec.lengthPt)} pt × ${String(spec.passes)} passes × ${String(spec.passMs)} ms`,
    spec,
    scribble: pen(scribbleStroke(spec)),
    page: new Map([['w', pen(sweepWord(spec, spec.seed + 1)).data]]),
  };
}

function indexIn(list: readonly number[], value: number): number {
  const i = list.indexOf(value);
  if (i < 0) throw new Error(`${String(value)} is not in the sweep`);
  return i;
}

/** A sweep cell by value: `H` horizontal legs, `V` vertical, `S` slanted 60°. */
function cellOf(
  orientation: 'H' | 'V' | 'S',
  lengthPt: number,
  passes: number,
  passMs: number,
): SweepCell {
  return sweepCell(
    SWEEP_ORIENTATIONS.findIndex((x) => x.label === orientation),
    indexIn(SWEEP_LENGTHS_PT, lengthPt),
    indexIn(SWEEP_PASSES, passes),
    indexIn(SWEEP_PASS_MS, passMs),
  );
}

/** Every cell of the H and V sweep with 24 or 48 pt legs and 6 or 8 passes, at the given pass durations. */
function denseCells(passMs: readonly number[]): SweepCell[] {
  const out: SweepCell[] = [];
  for (const o of ['H', 'V'] as const) {
    for (const l of [24, 48]) {
      for (const n of [6, 8]) {
        for (const d of passMs) out.push(cellOf(o, l, n, d));
      }
    }
  }
  return out;
}

describe('HF5 sweep: deliberate scribbles over a written word', () => {
  it('fast scribbles erase it: passes of 150 and 250 ms, 6 or 8 of them, 24 or 48 pt, horizontal or vertical', () => {
    const missed = denseCells([150, 250])
      .filter((c) => !erased(c.scribble, c.page, SHIPPED).includes('w'))
      .map((c) => c.label);
    expect(missed).toEqual([]);
  });

  it('the window spans two passes: the shortest window that accepts a scribble is 1.6 to 2.2 times its pass', () => {
    const off = denseCells([350, 500, 700, 900, 1200])
      .map((c) => ({ c, w: minWindow(c.scribble.data) }))
      .filter(({ c, w }) => !(w >= 1.6 * c.spec.passMs && w <= 2.2 * c.spec.passMs))
      .map(({ c, w }) => `${c.label}: ${String(w)} ms`);
    expect(off).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The false-positive corpus: strokes that must never erase more than the 700 ms window does.

interface FpScene {
  readonly name: string;
  readonly page: () => Ink;
}

interface FpRun {
  readonly label: string;
  readonly stroke: readonly TimedPoint[];
  readonly scenes: readonly FpScene[];
}

/** `run, scene` labels where `next` erases a stroke that `ref` leaves. */
function newErases(
  runs: Iterable<FpRun>,
  next: ScribbleConfig,
  ref: ScribbleConfig = RELEASE,
): string[] {
  const out: string[] = [];
  for (const r of runs) {
    const s = pen(r.stroke);
    if (s.snapped || !isScribbleStroke(s.data, next)) continue;
    for (const scene of r.scenes) {
      const page = inkPage(scene.page());
      const before = new Set(erased(s, page, ref));
      if (erased(s, page, next).some((id) => !before.has(id)))
        out.push(`${r.label}, ${scene.name}`);
    }
  }
  return out;
}

/** `run, scene` labels where `cfg` erases anything. */
function erasures(runs: Iterable<FpRun>, cfg: ScribbleConfig): string[] {
  const out: string[] = [];
  for (const r of runs) {
    const s = pen(r.stroke);
    if (s.snapped || !isScribbleStroke(s.data, cfg)) continue;
    for (const scene of r.scenes) {
      if (erased(s, inkPage(scene.page()), cfg).length > 0) out.push(`${r.label}, ${scene.name}`);
    }
  }
  return out;
}

// a) Handwriting over and next to ink, slow to fast.

/** Writing speeds, glyph units per second (8 units per x-height; HF3 calls 20 normal and 8 slow). */
const WRITE_SPEEDS = Object.freeze([48, 30, 20, 15, 10, 5]);
const WRITE_X_HEIGHTS = Object.freeze([12, 18, 26]);
/** HF3's glyphs are never scribble-shaped at any window up to 2 s (the report), so the guard gives them fewer runs. */
const HF3_WRITE_SPEEDS = Object.freeze([30, 10, 5]);
const HF3_X_HEIGHTS = Object.freeze([12, 26]);

const GLYPHS: readonly (readonly [string, CorpusStroke, number])[] = [
  ...HANDWRITING.map((g, i) => [g.name, g, i] as const),
  ...ZIGZAG_WRITING.map((g, i) => [g.name, g, 100 + i] as const),
];

function glyph(name: string): readonly [CorpusStroke, number] {
  const found = GLYPHS.find(([n]) => n === name);
  if (!found) throw new Error(`no glyph ${name}`);
  return [found[1], found[2]];
}

/** `glyph` written over a word, over small marks, between two words, and across an underline and a strike-through. */
function* handwritingRuns(
  glyph: CorpusStroke,
  gi: number,
  speeds: readonly number[],
  xHeights: readonly number[],
): Generator<FpRun> {
  const gb = glyphBox(glyph);
  for (const xh of xHeights) {
    const k = xh / UNITS_PER_X_HEIGHT;
    const ox = 300;
    const oy = 300;
    const box = {
      x: ox + gb.x * k,
      y: oy + gb.y * k,
      w: Math.max(gb.w * k, 2),
      h: Math.max(gb.h * k, 2),
    };
    const midY = box.y + box.h / 2;
    const third = box.x + box.w / 3;
    const twoThirds = box.x + (2 * box.w) / 3;
    for (const speed of speeds) {
      const seed = seedOf(9, gi, xh, speed);
      const amp = (gi + speed) % 2 === 0 ? 0.1 : 0.2;
      const scenes: FpScene[] = [
        {
          name: 'over a word',
          page: () => [waveWord(box.x, box.x + box.w, midY, Math.min(xh, box.h), seed + 1)],
        },
        {
          name: 'over a dot, a dash and a tick',
          page: () => [
            dot(box.x + box.w / 2, midY, seed + 2),
            line([third - 2, midY], [third + 2, midY], 60, seed + 3),
            line([twoThirds - 1, midY - 1.5], [twoThirds + 1, midY + 1.5], 60, seed + 4),
          ],
        },
        {
          name: 'between two words',
          page: () => [
            waveWord(box.x - 2.5 * xh, box.x + 1, midY, xh, seed + 5),
            waveWord(box.x + box.w - 1, box.x + box.w + 2.5 * xh, midY, xh, seed + 6),
          ],
        },
        {
          name: 'across an underline and a strike-through',
          page: () => [
            line(
              [box.x - 30, box.y + box.h + 2],
              [box.x + box.w + 30, box.y + box.h + 2],
              150,
              seed + 7,
            ),
            line([box.x - 30, midY], [box.x + box.w + 30, midY], 150, seed + 8),
          ],
        },
      ];
      yield {
        label: `${glyph.name}, x-height ${String(xh)} pt, ${String(speed)} u/s`,
        stroke: writeGlyph(glyph, ox, oy, xh, speed, amp, seed, amp),
        scenes,
      };
    }
  }
}

// b) Hatching and shading over and inside closed shapes and over handwriting.

/** Page centre of the hatching, strike-through and circling scenes, pt. */
const C = 300;

/** A hatched region in its own frame (hatching legs run along y), centred on (C, C). */
interface LocalRegion {
  readonly top: (x: number) => number;
  readonly bottom: (x: number) => number;
  readonly x0: number;
  readonly x1: number;
}

interface Region {
  readonly name: string;
  readonly ink: (seed: number) => Ink;
  readonly angles: readonly number[];
  readonly local: (angleDeg: number) => LocalRegion;
}

function disc(r: number): LocalRegion {
  const half = (x: number) => Math.sqrt(Math.max(0, r * r - x * x));
  return { top: (x) => -half(x), bottom: half, x0: -r + 1.5, x1: r - 1.5 };
}

function rect(w: number, h: number, angleDeg: number): LocalRegion {
  const [a, b] = angleDeg === 0 ? [w, h] : [h, w];
  return { top: () => -b / 2, bottom: () => b / 2, x0: -a / 2 + 1, x1: a / 2 - 1 };
}

function boxInk(w: number, h: number, seed: number): readonly TimedPoint[] {
  const l = C - w / 2;
  const r = C + w / 2;
  const t = C - h / 2;
  const b = C + h / 2;
  return walk(
    [
      [l, t],
      [r, t],
      [r, b],
      [l, b],
      [l, t],
      [l + 4, t],
    ],
    150,
    0.1,
    seed,
    0.1,
  );
}

const REGIONS: readonly Region[] = [
  {
    name: 'inside a circle r 20',
    ink: (seed) => [walk(circlePath(C, C, 20, -90, 370), 150, 0.1, seed, 0.1)],
    angles: [0, 45, 120],
    local: () => disc(20),
  },
  {
    name: 'inside a circle r 32 holding a label',
    ink: (seed) => [
      walk(circlePath(C, C, 32, -90, 370), 150, 0.1, seed, 0.1),
      waveWord(C - 12, C + 12, C, 10, seed + 1),
    ],
    angles: [0, 45],
    local: () => disc(32),
  },
  {
    name: 'inside an open circle r 24 (gap 80°)',
    ink: (seed) => [walk(circlePath(C, C, 24, 40, 280), 150, 0.1, seed, 0.1)],
    angles: [0, 90],
    local: () => disc(24),
  },
  {
    name: 'inside a box 44 × 28',
    ink: (seed) => [boxInk(44, 28, seed)],
    angles: [0, 90],
    local: (a) => rect(44, 28, a),
  },
  {
    name: 'inside a box 60 × 36 holding a label',
    ink: (seed) => [boxInk(60, 36, seed), waveWord(C - 14, C + 14, C, 10, seed + 1)],
    angles: [0, 90],
    local: (a) => rect(60, 36, a),
  },
  {
    name: 'inside a triangle',
    ink: (seed) => [
      walk(
        [
          [C - 30, C + 20],
          [C + 30, C + 20],
          [C, C - 30],
          [C - 30, C + 20],
          [C - 26, C + 20],
        ],
        150,
        0.1,
        seed,
        0.1,
      ),
    ],
    angles: [0],
    local: () => ({ top: (x) => -30 + (50 * Math.abs(x)) / 30, bottom: () => 20, x0: -27, x1: 27 }),
  },
  {
    name: 'in the band between two lines, over a word',
    ink: (seed) => [
      line([C - 60, C - 15], [C + 60, C - 15], 150, seed),
      line([C - 60, C + 15], [C + 60, C + 15], 150, seed + 1),
      waveWord(C - 20, C + 20, C, 10, seed + 2),
    ],
    angles: [0],
    local: () => ({ top: () => -15, bottom: () => 15, x0: -40, x1: 40 }),
  },
  {
    name: 'cross-hatching a hatched box 44 × 28',
    ink: (seed) => [
      boxInk(44, 28, seed),
      walk(
        hatchZigzag(
          () => -14,
          () => 14,
          -21,
          21,
          3,
          0,
          0,
          C,
          C,
        ),
        200,
        0.1,
        seed + 1,
        0.1,
      ),
    ],
    angles: [90],
    local: (a) => rect(44, 28, a),
  },
];

const HATCH_SPEEDS = Object.freeze([30, 50, 80, 120, 200]);
const HATCH_PITCHES = Object.freeze([2.5, 4]);
/** How far the hatching tips go past the region's edge, pt (negative: they stop short of it). */
const HATCH_OVERS = Object.freeze([-1, 0.5, 2.5]);

interface HatchGrid {
  readonly angles?: readonly number[];
  readonly speeds: readonly number[];
  readonly pitches: readonly number[];
  readonly overs: readonly number[];
}

function* hatchingRuns(region: Region, ri: number, grid: HatchGrid): Generator<FpRun> {
  for (const angle of grid.angles ?? region.angles) {
    const lr = region.local(angle);
    for (const pitch of grid.pitches) {
      for (const over of grid.overs) {
        for (const speed of grid.speeds) {
          const seed = seedOf(30, ri, angle, pitch, over, speed);
          yield {
            label: `hatching ${region.name}, ${String(angle)}°, pitch ${String(pitch)}, tips ${String(over)} pt past the edge, ${String(speed)} pt/s`,
            stroke: walk(
              hatchZigzag(lr.top, lr.bottom, lr.x0, lr.x1, pitch, over, angle, C, C),
              speed,
              0.15,
              seed,
              0.1,
            ),
            scenes: [{ name: 'over the existing ink', page: () => region.ink(seed + 7) }],
          };
        }
      }
    }
  }
}

const FULL_HATCH_GRID: HatchGrid = {
  speeds: HATCH_SPEEDS,
  pitches: HATCH_PITCHES,
  overs: HATCH_OVERS,
};

// c) Strike-throughs and underlines.

function* strikeRuns(): Generator<FpRun> {
  for (const xh of [12, 18]) {
    const x0 = C - 30;
    const x1 = C + 30;
    const y = C;
    const under = y + 0.6 * xh;
    for (const v of [30, 60, 120, 250]) {
      const seed = seedOf(40, xh, v);
      const word: FpScene = {
        name: 'over a word',
        page: () => [waveWord(x0, x1, y, xh, seed + 1)],
      };
      const tag = `x-height ${String(xh)} pt, ${String(v)} pt/s`;
      const strokes: readonly (readonly [string, readonly Vertex[]])[] = [
        [
          'single strike-through',
          [
            [x0 - 6, y],
            [x1 + 6, y],
          ],
        ],
        [
          'double strike-through in one stroke',
          [
            [x0 - 6, y - 2],
            [x1 + 6, y - 2],
            [x1 + 4, y + 2],
            [x0 - 6, y + 2],
          ],
        ],
        [
          'strike-through, there and back twice in one stroke',
          [
            [x0 - 6, y - 2],
            [x1 + 6, y - 2],
            [x0 - 4, y],
            [x1 + 6, y + 2],
          ],
        ],
        [
          'single underline',
          [
            [x0 - 4, under],
            [x1 + 4, under],
          ],
        ],
        [
          'double underline in one stroke',
          [
            [x0 - 4, under],
            [x1 + 4, under],
            [x1 + 2, under + 3],
            [x0 - 4, under + 3],
          ],
        ],
        [
          'wavy underline',
          Array.from({ length: 61 }, (_, i): Vertex => [
            x0 - 4 + i * 1.1,
            under + 1.5 * Math.sin(i * 0.9),
          ]),
        ],
      ];
      for (const [name, vs] of strokes) {
        yield { label: `${name}, ${tag}`, stroke: walk(vs, v, 0.15, seed, 0.1), scenes: [word] };
      }
      yield {
        label: `double strike-through, second stroke, ${tag}`,
        stroke: line([x0 - 6, y + 2], [x1 + 6, y + 2], v, seed + 3),
        scenes: [
          {
            name: 'over a word and its first strike',
            page: () => [
              waveWord(x0, x1, y, xh, seed + 1),
              line([x0 - 6, y - 2], [x1 + 6, y - 2], v, seed + 4),
            ],
          },
        ],
      };
    }
  }
}

// d) Circling and arrows over ink.

function* circleArrowRuns(): Generator<FpRun> {
  for (const xh of [12, 18]) {
    for (const v of [40, 80, 160, 300]) {
      const seed = seedOf(50, xh, v);
      const tag = `x-height ${String(xh)} pt, ${String(v)} pt/s`;
      const word: FpScene = {
        name: 'over a word',
        page: () => [waveWord(C - 30, C + 30, C, xh, seed + 1)],
      };
      for (const turns of [1, 1.15, 1.3]) {
        const vs: Vertex[] = [];
        const n = Math.ceil(96 * turns);
        for (let i = 0; i <= n; i++) {
          const a = ((-100 + (360 * turns * i) / n) * Math.PI) / 180;
          vs.push([C + 38 * Math.cos(a), C + (xh + 4) * Math.sin(a)]);
        }
        yield {
          label: `circling, ${String(turns)} turns, ${tag}`,
          stroke: walk(vs, v, 0.15, seed, 0.1),
          scenes: [word],
        };
      }
      for (const barb of [20, 30, 40]) {
        for (const [name, from, tip] of [
          ['long arrow across a word', [C - 50, C + 20], [C + 40, C - 10]],
          ['short arrow over a word', [C - 15, C + 4], [C + 15, C - 4]],
        ] as const) {
          const len = Math.hypot(tip[0] - from[0], tip[1] - from[1]);
          const ux = (tip[0] - from[0]) / len;
          const uy = (tip[1] - from[1]) / len;
          const barbEnd = (sign: number): Vertex => {
            const a = (sign * barb * Math.PI) / 180;
            const bx = -(ux * Math.cos(a) - uy * Math.sin(a));
            const by = -(ux * Math.sin(a) + uy * Math.cos(a));
            return [tip[0] + 8 * bx, tip[1] + 8 * by];
          };
          yield {
            label: `${name}, head in the same stroke, barbs ${String(barb)}°, ${tag}`,
            stroke: walk([from, tip, barbEnd(1), tip, barbEnd(-1)], v, 0.15, seed + barb, 0.1),
            scenes: [word],
          };
          yield {
            label: `${name}, head as one V stroke, barbs ${String(barb)}°, ${tag}`,
            stroke: walk([barbEnd(1), tip, barbEnd(-1)], v, 0.15, seed + barb + 1, 0.1),
            scenes: [
              {
                name: 'over a word and the shaft',
                page: () => [
                  waveWord(C - 30, C + 30, C, xh, seed + 1),
                  line(from, tip, 150, seed + 2),
                ],
              },
            ],
          };
        }
      }
    }
  }
}

describe('HF5 false positives: the shipped window erases nothing the 700 ms window leaves', () => {
  it.each(GLYPHS)('a) handwriting: %s over and next to ink, slow to fast', (_name, g, gi) => {
    const hf3 = gi < 100;
    const runs = hf3
      ? handwritingRuns(g, gi, HF3_WRITE_SPEEDS, HF3_X_HEIGHTS)
      : handwritingRuns(g, gi, WRITE_SPEEDS, WRITE_X_HEIGHTS);
    expect(newErases(runs, SHIPPED)).toEqual([]);
  });

  it.each(REGIONS.map((r, i) => [r.name, r, i] as const))(
    'b) slow to fast hatching %s',
    (_name, region, ri) => {
      expect(newErases(hatchingRuns(region, ri, FULL_HATCH_GRID), SHIPPED)).toEqual([]);
    },
  );

  it('c) strike-throughs and underlines erase nothing', () => {
    expect(erasures(strikeRuns(), SHIPPED)).toEqual([]);
  });

  it('d) circling and arrows erase nothing', () => {
    expect(erasures(circleArrowRuns(), SHIPPED)).toEqual([]);
  });
});

describe('HF5: why the window stays at 700 ms', () => {
  /** Only the `over a word` scene of each run. */
  const overAWord = (runs: Iterable<FpRun>): FpRun[] =>
    [...runs].map((r) => ({ ...r, scenes: r.scenes.filter((s) => s.name === 'over a word') }));

  it('750 ms would already erase a word written over with joined W at 33 u/s or joined M at 48 u/s', () => {
    const runs = overAWord([
      ...handwritingRuns(...glyph('WWW (joined)'), [33], [12, 18, 26]),
      ...handwritingRuns(...glyph('MMM (joined)'), [48], [26]),
    ]);
    expect(newErases(runs, windowed(750))).toEqual([
      'WWW (joined), x-height 12 pt, 33 u/s, over a word',
      'WWW (joined), x-height 18 pt, 33 u/s, over a word',
      'WWW (joined), x-height 26 pt, 33 u/s, over a word',
      'MMM (joined), x-height 26 pt, 48 u/s, over a word',
    ]);
  });

  it('the 1,550 ms that passes of 750 ms need would erase an open circle under hatching at 80 pt/s', () => {
    const openCircle = REGIONS.findIndex((r) => r.name.startsWith('inside an open circle'));
    const region = REGIONS[openCircle];
    if (!region) throw new Error('no open circle');
    const runs = hatchingRuns(region, openCircle, {
      angles: [90],
      speeds: [80],
      pitches: [2.5, 4],
      overs: [0.5, 2.5],
    });
    const hatch = 'hatching inside an open circle r 24 (gap 80°), 90°';
    expect(newErases(runs, windowed(1550))).toEqual([
      `${hatch}, pitch 2.5, tips 2.5 pt past the edge, 80 pt/s, over the existing ink`,
      `${hatch}, pitch 4, tips 0.5 pt past the edge, 80 pt/s, over the existing ink`,
      `${hatch}, pitch 4, tips 2.5 pt past the edge, 80 pt/s, over the existing ink`,
    ]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The note's tables, printed on demand (`--mode hf5-report`); skipped in every normal run.

const REPORT_WINDOWS = Object.freeze([700, 750, 800, 900, 1000, 1200, 1500, 1550, 1600, 2000]);
const REPORT_WRITE_SPEEDS = Object.freeze([60, 48, 40, 33, 30, 24, 20, 15, 12, 10, 8, 5]);

/** Per window: runs (run × scene) in which the stroke erases anything, and in which it erases what 700 ms leaves. */
function tallyWindows(runs: Iterable<FpRun>): {
  runs: number;
  erasing: number[];
  fresh: number[];
  labels: string[];
} {
  const configs = REPORT_WINDOWS.map(windowed);
  const t = {
    runs: 0,
    erasing: configs.map(() => 0),
    fresh: configs.map(() => 0),
    labels: [] as string[],
  };
  for (const r of runs) {
    const s = pen(r.stroke);
    const shaped = configs.map((cfg) => !s.snapped && isScribbleStroke(s.data, cfg));
    for (const scene of r.scenes) {
      t.runs++;
      if (!shaped.some(Boolean)) continue;
      const page = inkPage(scene.page());
      const sets = configs.map((cfg, i) => (shaped[i] === true ? erased(s, page, cfg) : []));
      const base = new Set(sets[0]);
      sets.forEach((ids, i) => {
        if (ids.length > 0) t.erasing[i] = (t.erasing[i] ?? 0) + 1;
        if (ids.some((id) => !base.has(id))) {
          t.fresh[i] = (t.fresh[i] ?? 0) + 1;
          t.labels.push(`${String(REPORT_WINDOWS[i])}: ${r.label}, ${scene.name}`);
        } else if (i === 0 && ids.length > 0) {
          t.labels.push(`700 (base): ${r.label}, ${scene.name}`);
        }
      });
    }
  }
  return t;
}

describe.runIf(import.meta.env.MODE === 'hf5-report')('HF5 report', () => {
  it('the sweep: E erases with 700 ms, else the shortest window that accepts the scribble, — never', () => {
    const rows: string[] = [];
    for (let o = 0; o < SWEEP_ORIENTATIONS.length; o++) {
      for (let l = 0; l < SWEEP_LENGTHS_PT.length; l++) {
        for (let n = 0; n < SWEEP_PASSES.length; n++) {
          const cells = SWEEP_PASS_MS.map((_, d) => sweepCell(o, l, n, d));
          const shown = cells.map((c) => {
            if (c.scribble.snapped) return 'snap';
            if (erased(c.scribble, c.page, RELEASE).includes('w')) return 'E';
            const w = minWindow(c.scribble.data);
            return Number.isFinite(w) ? String(w) : '—';
          });
          rows.push(
            `SWEEP\t${cells[0]?.label.replace(/ × \d+ ms$/, '') ?? ''}\t${shown.join('\t')}`,
          );
        }
      }
    }
    console.log(`SWEEP\tcell\t${SWEEP_PASS_MS.join('\t')}\n${rows.join('\n')}`);
    expect(rows.length).toBeGreaterThan(0);
  }, 1_200_000);

  it('the false-positive groups per window', () => {
    const groups: readonly (readonly [string, () => Iterable<FpRun>])[] = [
      [
        'a) HF3 handwriting',
        () =>
          GLYPHS.filter(([, , gi]) => gi < 100).flatMap(([, g, gi]) => [
            ...handwritingRuns(g, gi, REPORT_WRITE_SPEEDS, WRITE_X_HEIGHTS),
          ]),
      ],
      [
        'a) zigzag letters and words',
        () =>
          GLYPHS.filter(([, , gi]) => gi >= 100).flatMap(([, g, gi]) => [
            ...handwritingRuns(g, gi, REPORT_WRITE_SPEEDS, WRITE_X_HEIGHTS),
          ]),
      ],
      [
        'b) hatching and shading',
        () => REGIONS.flatMap((r, ri) => [...hatchingRuns(r, ri, FULL_HATCH_GRID)]),
      ],
      ['c) strike-throughs and underlines', strikeRuns],
      ['d) circling and arrows', circleArrowRuns],
    ];
    const lines: string[] = [
      `FP\tgroup\truns\t${REPORT_WINDOWS.map((w) => `${String(w)} erasing/new`).join('\t')}`,
    ];
    const labels: string[] = [];
    for (const [name, runs] of groups) {
      const t = tallyWindows(runs());
      lines.push(
        `FP\t${name}\t${String(t.runs)}\t${t.erasing.map((e, i) => `${String(e)}/${String(t.fresh[i] ?? 0)}`).join('\t')}`,
      );
      labels.push(...t.labels.map((l) => `FPL\t${name}\t${l}`));
    }
    console.log([...lines, ...labels].join('\n'));
    expect(lines.length).toBe(groups.length + 1);
  }, 1_200_000);
});
