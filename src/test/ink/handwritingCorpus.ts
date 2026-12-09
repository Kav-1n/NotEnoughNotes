/**
 * HF3 corpus for the draw-and-hold snap gate: handwriting that must never snap, deliberate shapes that must still
 * snap, and highlighter strokes that must stay as drawn.
 *
 * Source: the glyph walker (`trace`, formerly `glyph`), `arc` and the table (c) strokes are copied from the HF3
 * investigation's model script, part (c) (`/home/kav1nraavii/.gemini/antigravity-cli/brain/
 * d4b39bf1-080e-441f-a295-8f5722781a55/scratch/dotted/o1.test.ts`, lines 461-542; summary in `o1.md` table (c)).
 * Changes from the original: typed, the scale is a parameter (the original drew at 1 pt per glyph unit), tremor is
 * in CSS px, an optional hold (the pen resting while the hand trembles on) is inserted at the end or the middle, and
 * an optional uniform jitter is added for the highlighter case. The PRNG is the repo's `mulberry32`, identical to the
 * one the script used.
 *
 * Units: glyphs are drawn in glyph units with an x-height of 8 units (as in the investigation); ascenders, capitals
 * and digits are 16 units tall (2 × the x-height). Deliberate shapes are drawn directly in CSS px (scale 1).
 * `trace` returns on-screen CSS px; a test divides by the camera zoom to get page pt.
 */
import { mulberry32 } from './shapeCorpus';

export type Vertex = readonly [number, number];

export interface CorpusStroke {
  readonly name: string;
  readonly vs: readonly Vertex[];
}

const D = Math.PI / 180;

/** Points on a circular arc from `a0` to `a1` (radians), `n` segments (from the investigation). */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number, n = 48): Vertex[] {
  return ellipseArc(cx, cy, r, r, a0, a1, n);
}

/** Points on an elliptical arc from `a0` to `a1` (radians), `n` segments. */
export function ellipseArc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  a0: number,
  a1: number,
  n = 48,
): Vertex[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as const;
  });
}

/** The investigation's table (c) strokes, verbatim (x-height 8 units, y grows downward). */
export const TABLE_C_STROKES: readonly CorpusStroke[] = Object.freeze([
  {
    name: 'l (down-stroke)',
    vs: [
      [0, 0],
      [0.8, 12],
    ],
  },
  {
    name: 'underline',
    vs: [
      [0, 0],
      [40, 0.6],
    ],
  },
  {
    name: 'v',
    vs: [
      [0, 0],
      [3, 8],
      [6, 0],
    ],
  },
  {
    name: 'w',
    vs: [
      [0, 0],
      [2, 8],
      [4, 2],
      [6, 8],
      [8, 0],
    ],
  },
  {
    name: 'z',
    vs: [
      [0, 0],
      [7, 0],
      [0, 8],
      [7, 8],
    ],
  },
  {
    name: 'L (table c)',
    vs: [
      [0, 0],
      [0, 10],
      [6, 10],
    ],
  },
  {
    name: '7 (table c)',
    vs: [
      [0, 0],
      [7, 0],
      [2.5, 10],
    ],
  },
  {
    name: 'check mark',
    vs: [
      [0, 4],
      [2.5, 7],
      [8, 0],
    ],
  },
  { name: 'o', vs: arc(4, 4, 4, -90 * D, 285 * D) },
  { name: 'c', vs: arc(4, 4, 4, -45 * D, -315 * D) },
  { name: 'e', vs: [[0.5, 4], [7.5, 4], ...arc(4, 4, 3.5, 0, -300 * D)] },
  { name: 'u', vs: [[0, 0], [0, 5], ...arc(3.5, 5, 3.5, 180 * D, 0), [7, 0]] },
  {
    name: 'cursive ll loops',
    vs: Array.from({ length: 97 }, (_, i) => {
      const th = (i / 96) * 4 * Math.PI;
      return [2.5 * th - 4 * Math.sin(th), -4 * Math.cos(th)] as const;
    }),
  },
  {
    name: 's',
    vs: [...arc(4, 2.5, 2.5, -20 * D, -270 * D, 24), ...arc(4, 7.5, 2.5, -90 * D, 160 * D, 24)],
  },
]);

/** The table (c) underline (40 units = 5 x-heights): handwriting at an x-height of 12 px, a line above that. */
export const UNDERLINE = 'underline';

/** HF3 additions: an ascender, digits 1, 4, 7 and capitals as single strokes, 16 units tall (2 × the x-height). */
export const CAPITALS_AND_DIGITS: readonly CorpusStroke[] = Object.freeze([
  {
    name: 'l (ascender)',
    vs: [
      [0, 0],
      [1, 16],
    ],
  },
  {
    name: '1',
    vs: [
      [-3, 3],
      [0, 0],
      [0, 16],
    ],
  },
  {
    name: '4',
    vs: [
      [6, 16],
      [6, 0],
      [0, 11],
      [10, 11],
    ],
  },
  {
    name: '7',
    vs: [
      [0, 0],
      [10, 0],
      [4, 16],
    ],
  },
  {
    name: 'A',
    vs: [
      [0, 16],
      [5, 0],
      [10, 16],
    ],
  },
  // D: the stem down, then the bowl from the foot round to the top of the stem (a closed loop).
  { name: 'D', vs: [[0, 0], [0, 16], ...ellipseArc(0, 8, 9, 8, 90 * D, -90 * D, 32).slice(1)] },
  {
    name: 'L',
    vs: [
      [0, 0],
      [0, 16],
      [10, 16],
    ],
  },
  {
    name: 'M',
    vs: [
      [0, 16],
      [0, 0],
      [6, 10],
      [12, 0],
      [12, 16],
    ],
  },
  {
    name: 'N',
    vs: [
      [0, 16],
      [0, 0],
      [11, 16],
      [11, 0],
    ],
  },
  // O: counter-clockwise from the top with a 15° overshoot, 12 × 16 units.
  { name: 'O', vs: ellipseArc(6, 8, 6, 8, -90 * D, -465 * D, 64) },
  {
    name: 'V',
    vs: [
      [0, 0],
      [6, 16],
      [12, 0],
    ],
  },
  {
    name: 'W',
    vs: [
      [0, 0],
      [3.5, 16],
      [7, 4],
      [10.5, 16],
      [14, 0],
    ],
  },
  {
    name: 'Z',
    vs: [
      [0, 0],
      [11, 0],
      [0, 16],
      [11, 16],
    ],
  },
]);

/** Every handwriting stroke: table (c) plus the capitals and digits. */
export const HANDWRITING: readonly CorpusStroke[] = Object.freeze([
  ...TABLE_C_STROKES,
  ...CAPITALS_AND_DIGITS,
]);

/** On-screen x-heights, CSS px. */
export const X_HEIGHTS_PX = Object.freeze([12, 18, 26]);
/** Glyph units per x-height. */
export const UNITS_PER_X_HEIGHT = 8;
/** Camera zooms of the acceptance corpus. */
export const ZOOMS = Object.freeze([0.5, 1, 1.79, 2.5]);

export interface WritingVariant {
  readonly label: string;
  /** Glyph units per second (handwriting) or CSS px per second (deliberate shapes). */
  readonly speed: number;
  /** Tremor amplitude, CSS px (9.3 Hz horizontally, 11.1 Hz vertically). */
  readonly amp: number;
}

/** The investigation's three variants for handwriting. */
export const WRITING_VARIANTS: readonly WritingVariant[] = Object.freeze([
  { label: 'clean, 20 u/s', speed: 20, amp: 0 },
  { label: 'tremor 0.1 px, 20 u/s', speed: 20, amp: 0.1 },
  { label: 'tremor 0.2 px, 8 u/s', speed: 8, amp: 0.2 },
]);

/** Deliberate shapes are drawn faster, at 250 px/s, clean and with the same tremors. */
export const SHAPE_VARIANTS: readonly WritingVariant[] = Object.freeze([
  { label: 'clean, 250 px/s', speed: 250, amp: 0 },
  { label: 'tremor 0.1 px, 250 px/s', speed: 250, amp: 0.1 },
  { label: 'tremor 0.2 px, 120 px/s', speed: 120, amp: 0.2 },
]);

export type HoldAt = 'end' | 'middle' | 'none';

export interface TraceOptions {
  /** CSS px per glyph unit (1 for shapes drawn in px). */
  readonly scale: number;
  /** Units per second. */
  readonly speed: number;
  /** Tremor amplitude, CSS px. */
  readonly amp: number;
  readonly seed: number;
  /** Where the pen rests: at the end (then lifts), at the middle of the path (then goes on and lifts), or never. */
  readonly holdAt: HoldAt;
  /** Length of the rest, ms. */
  readonly holdMs: number;
  /** Uniform jitter in [-jitter, jitter] CSS px on every sample (default 0). */
  readonly jitter?: number;
}

/** A timed stroke in CSS px and ms, sampled at `SAMPLE_HZ`. */
export interface Trace {
  readonly x: readonly number[];
  readonly y: readonly number[];
  readonly t: readonly number[];
}

export const SAMPLE_HZ = 240;

function vertexAt(vs: readonly Vertex[], i: number): Vertex {
  const v = vs[i];
  if (v === undefined) throw new RangeError(`vertex ${String(i)} is outside the polyline`);
  return v;
}

/**
 * Walks the polyline `vs` at `speed` units per second, sampled at 240 Hz, plus a 9.3 / 11.1 Hz tremor of `amp` px
 * (the investigation's `glyph`), with the pen resting `holdMs` at the end or the middle while the tremor goes on.
 */
export function trace(vs: readonly Vertex[], o: TraceOptions): Trace {
  const u = mulberry32(o.seed);
  const p1 = u() * 6.283;
  const p2 = u() * 6.283;
  const cum = [0];
  for (let i = 1; i < vs.length; i++) {
    const a = vertexAt(vs, i - 1);
    const b = vertexAt(vs, i);
    cum.push((cum[i - 1] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[cum.length - 1] ?? 0;
  const n = Math.max(2, Math.ceil((total / o.speed) * SAMPLE_HZ) + 1);
  const holdSamples = o.holdAt === 'none' ? 0 : Math.ceil((o.holdMs / 1000) * SAMPLE_HZ);
  let holdIndex = n - 1;
  if (o.holdAt === 'middle') {
    holdIndex = Math.min(n - 1, Math.ceil(((total / 2) * SAMPLE_HZ) / o.speed));
  }
  const jitter = o.jitter ?? 0;
  const xs: number[] = [];
  const ys: number[] = [];
  const ts: number[] = [];
  let seg = 1;
  let k = 0;
  const emit = (d: number): void => {
    while (seg < vs.length - 1 && (cum[seg] ?? 0) < d) seg++;
    const a = vertexAt(vs, seg - 1);
    const b = vertexAt(vs, seg);
    const len = (cum[seg] ?? 0) - (cum[seg - 1] ?? 0);
    const f = len > 0 ? (d - (cum[seg - 1] ?? 0)) / len : 0;
    const t = k / SAMPLE_HZ;
    const jx = jitter > 0 ? (u() * 2 - 1) * jitter : 0;
    const jy = jitter > 0 ? (u() * 2 - 1) * jitter : 0;
    xs.push(
      o.scale * (a[0] + f * (b[0] - a[0])) + o.amp * Math.sin(2 * Math.PI * 9.3 * t + p1) + jx,
    );
    ys.push(
      o.scale * (a[1] + f * (b[1] - a[1])) + o.amp * Math.sin(2 * Math.PI * 11.1 * t + p2) + jy,
    );
    ts.push(t * 1000);
    k++;
  };
  for (let i = 0; i < n; i++) {
    const d = Math.min(total, (i * o.speed) / SAMPLE_HZ);
    emit(d);
    if (i === holdIndex) {
      for (let h = 0; h < holdSamples; h++) emit(d);
    }
  }
  return { x: xs, y: ys, t: ts };
}

export type ExpectedKind = 'line' | 'rectangle' | 'ellipse' | 'triangle';

export interface DeliberateShape extends CorpusStroke {
  /** Kinds the recogniser may return for it. */
  readonly kinds: readonly ExpectedKind[];
}

function line(lengthPx: number, angleDeg: number): Vertex[] {
  return [
    [0, 0],
    [lengthPx * Math.cos(angleDeg * D), lengthPx * Math.sin(angleDeg * D)],
  ];
}

/** Deliberate shapes in CSS px that must still snap on hold (pen). */
export const DELIBERATE_SHAPES: readonly DeliberateShape[] = Object.freeze([
  ...[80, 160].flatMap((len) =>
    [0, 5, 30, 45, 90].map((deg): DeliberateShape => ({
      name: `line ${String(len)} px at ${String(deg)}°`,
      vs: line(len, deg),
      kinds: ['line'],
    })),
  ),
  {
    name: 'rectangle 100 × 50 px',
    vs: [
      [0, 0],
      [100, 0],
      [100, 50],
      [0, 50],
      [0, 0],
      [4, 0],
    ],
    kinds: ['rectangle'],
  },
  {
    name: 'square 70 × 70 px',
    vs: [
      [0, 0],
      [70, 0],
      [70, 70],
      [0, 70],
      [0, 0],
      [4, 0],
    ],
    kinds: ['rectangle'],
  },
  { name: 'circle 70 px', vs: arc(35, 35, 35, -90 * D, 280 * D, 72), kinds: ['ellipse'] },
  {
    name: 'ellipse 120 × 50 px (circling a word)',
    vs: ellipseArc(60, 25, 60, 25, -90 * D, 280 * D, 72),
    kinds: ['ellipse'],
  },
  {
    name: 'triangle, 80 px sides',
    vs: [
      [0, 69.28],
      [40, 0],
      [80, 69.28],
      [0, 69.28],
      [2, 65.8],
    ],
    kinds: ['triangle'],
  },
]);

export interface HighlighterCase extends CorpusStroke {
  readonly jitter: number;
}

/** Highlighter strokes (CSS px) that must straighten on hold: 120 px with 0.5 px jitter. */
export const HIGHLIGHTER_STRAIGHT: readonly HighlighterCase[] = Object.freeze(
  [0, 30, 90].map((deg): HighlighterCase => ({
    name: `highlighter 120 px at ${String(deg)}°, 0.5 px jitter`,
    vs: line(120, deg),
    jitter: 0.5,
  })),
);

/** Highlighter strokes (CSS px) that must stay as drawn even when held. */
export const HIGHLIGHTER_NEVER: readonly HighlighterCase[] = Object.freeze([
  { name: 'held circle 70 px', vs: arc(35, 35, 35, -90 * D, 280 * D, 72), jitter: 0 },
  {
    name: 'zigzag scribble 120 px',
    vs: [
      [0, 0],
      [15, 25],
      [30, 0],
      [45, 25],
      [60, 0],
      [75, 25],
      [90, 0],
      [105, 25],
      [120, 0],
    ],
    jitter: 0,
  },
  {
    name: 'check mark 95 px',
    vs: [
      [0, 40],
      [25, 65],
      [95, 0],
    ],
    jitter: 0,
  },
  { name: 'straight 56 px (under the line floor)', vs: line(56, 0), jitter: 0.5 },
  { name: 'straight 40 px at 90° (under the line floor)', vs: line(40, 90), jitter: 0 },
]);
