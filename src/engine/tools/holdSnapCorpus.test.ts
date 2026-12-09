/**
 * HF3 acceptance corpus for the draw-and-hold snap gate, run through the real `createDrawHold` controller with a
 * fake clock at 240 Hz. Every stroke is drawn at zooms 0.5, 1, 1.79 and 2.5 (`ZOOMS`): on screen it has the same size
 * at every zoom (handwriting is a property of the hand), so in page pt it is divided by the zoom.
 *
 * - Handwriting never snaps: table (c) of the HF3 investigation plus an ascender, digits 1, 4, 7 and capitals A, D,
 *   L, M, N, O, V, W, Z as single strokes, at on-screen x-heights 12, 18 and 26 px, clean and with 0.1 / 0.2 px
 *   tremor, the pen resting 1 s at the end or at the middle (`snap.delayMs` is 450 ms).
 * - Deliberate shapes still snap when held at the end: lines of 80 and 160 px at 0°, 5°, 30°, 45° and 90°, a 100 × 50
 *   rectangle, a 70 × 70 square, a 70 px circle, a 120 × 50 ellipse and a triangle with 80 px sides.
 * - The highlighter (straight mode) straightens a held 120 px stroke with 0.5 px jitter, and never a held circle,
 *   zigzag, check mark or a stroke under the line floor.
 *
 * The underline of table (c) is 5 x-heights long: 60 px at an x-height of 12 px (handwriting, never snaps) but 90 and
 * 130 px at 18 and 26 px, the size of a deliberate line, so there it must snap as a line (see docs/notes/HF3.md).
 */
import { describe, expect, it } from 'vitest';
import { SHAPE_KIND, type ShapeFit } from '@/ink';
import { DEFAULT_GESTURES } from '@/model/prefs';
import { createFakeClock } from '@/test/data/fakeClock';
import { makeStroke } from '@/test/ink/fixtures';
import {
  DELIBERATE_SHAPES,
  HANDWRITING,
  HIGHLIGHTER_NEVER,
  HIGHLIGHTER_STRAIGHT,
  SHAPE_VARIANTS,
  UNDERLINE,
  UNITS_PER_X_HEIGHT,
  WRITING_VARIANTS,
  X_HEIGHTS_PX,
  ZOOMS,
  trace,
  type CorpusStroke,
  type HoldAt,
  type Trace,
} from '@/test/ink/handwritingCorpus';
import { createDrawHold, type DrawHoldMode } from './drawHold';

/** Long enough that the timer fires even when tremor moves the anchor once early in the rest. */
const HOLD_MS = 1000;
/** Page origin of every stroke, pt. */
const ORIGIN = 120;

const KIND_NAME: Readonly<Record<number, string>> = Object.freeze(
  Object.fromEntries(Object.entries(SHAPE_KIND).map(([name, code]) => [code, name])),
);

function kindName(fit: ShapeFit): string {
  return KIND_NAME[fit.kind] ?? `kind ${String(fit.kind)}`;
}

/** Feeds `tr` (CSS px) at `zoom` to a real draw-and-hold controller and returns every fit it snapped to. */
function runHold(tr: Trace, zoom: number, mode: DrawHoldMode): ShapeFit[] {
  const clock = createFakeClock();
  const xs: number[] = [];
  const ys: number[] = [];
  const ts: number[] = [];
  const snaps: ShapeFit[] = [];
  const hold = createDrawHold({
    mode,
    clock,
    enabled: true,
    delayMs: DEFAULT_GESTURES['snap.delayMs'],
    angleLock: true,
    reducedMotion: true,
    screenScale: () => zoom,
    getPoints: () => ({ x: xs, y: ys }),
    getRawStroke: () => makeStroke({ x: xs, y: ys, t: ts }),
    onSnap: (fit) => {
      snaps.push(fit);
    },
    onAdjust: () => undefined,
  });
  let prevT = tr.t[0] ?? 0;
  for (let i = 0; i < tr.x.length; i++) {
    const t = tr.t[i] ?? prevT;
    clock.advance(t - prevT);
    prevT = t;
    if (snaps.length > 0) break;
    const x = ORIGIN + (tr.x[i] ?? 0) / zoom;
    const y = ORIGIN + (tr.y[i] ?? 0) / zoom;
    xs.push(x);
    ys.push(y);
    ts.push(t);
    hold.onPoint({ x, y }, t);
  }
  // Lift: the pen tool cancels the hold on pointer up.
  hold.cancel();
  return snaps;
}

interface HandwritingRun {
  readonly label: string;
  readonly snaps: ShapeFit[];
}

function* handwritingRuns(
  glyph: CorpusStroke,
  glyphIndex: number,
  mode: DrawHoldMode,
  holds: readonly HoldAt[],
  xHeights: readonly number[] = X_HEIGHTS_PX,
): Generator<HandwritingRun> {
  for (const zoom of ZOOMS) {
    for (const xh of xHeights) {
      for (const [vi, v] of WRITING_VARIANTS.entries()) {
        for (const holdAt of holds) {
          const tr = trace(glyph.vs, {
            scale: xh / UNITS_PER_X_HEIGHT,
            speed: v.speed,
            amp: v.amp,
            seed: 900 + glyphIndex * 7 + vi,
            holdAt,
            holdMs: HOLD_MS,
          });
          yield {
            label: `${glyph.name}: x-height ${String(xh)} px, zoom ${String(zoom)}, ${v.label}, hold at ${holdAt}`,
            snaps: runHold(tr, zoom, mode),
          };
        }
      }
    }
  }
}

function snapFailures(runs: Iterable<HandwritingRun>): string[] {
  const out: string[] = [];
  for (const r of runs) {
    if (r.snaps.length > 0) out.push(`${r.label} → snapped to ${r.snaps.map(kindName).join(', ')}`);
  }
  return out;
}

describe('HF3 hold snap: handwriting never snaps (pen, shape mode)', () => {
  it.each(HANDWRITING.map((g, i) => [g.name, g, i] as const))('%s', (_name, glyph, gi) => {
    const xHeights = glyph.name === UNDERLINE ? [12] : X_HEIGHTS_PX;
    expect(snapFailures(handwritingRuns(glyph, gi, 'shape', ['end', 'middle'], xHeights))).toEqual(
      [],
    );
  });
});

describe('HF3 hold snap: handwriting is never straightened (highlighter, straight mode)', () => {
  it.each(HANDWRITING.map((g, i) => [g.name, g, i] as const))('%s', (_name, glyph, gi) => {
    const xHeights = glyph.name === UNDERLINE ? [12] : X_HEIGHTS_PX;
    expect(
      snapFailures(handwritingRuns(glyph, gi, 'straight', ['end', 'middle'], xHeights)),
    ).toEqual([]);
  });
});

describe('HF3 hold snap: deliberate shapes still snap when held at the end', () => {
  it.each(DELIBERATE_SHAPES.map((s, i) => [s.name, s, i] as const))('%s', (_name, shape, si) => {
    const failures: string[] = [];
    for (const zoom of ZOOMS) {
      for (const [vi, v] of SHAPE_VARIANTS.entries()) {
        const tr = trace(shape.vs, {
          scale: 1,
          speed: v.speed,
          amp: v.amp,
          seed: 2000 + si * 7 + vi,
          holdAt: 'end',
          holdMs: HOLD_MS,
        });
        const snaps = runHold(tr, zoom, 'shape');
        const label = `${shape.name}: zoom ${String(zoom)}, ${v.label}`;
        const [fit] = snaps;
        if (fit === undefined) failures.push(`${label} → no snap`);
        else if (!shape.kinds.includes(kindName(fit) as (typeof shape.kinds)[number])) {
          failures.push(`${label} → snapped to ${kindName(fit)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('the underline of table (c) at x-heights 18 and 26 px (90 and 130 px) is a deliberate line and snaps', () => {
    const gi = HANDWRITING.findIndex((g) => g.name === UNDERLINE);
    const glyph = HANDWRITING[gi];
    if (glyph === undefined) throw new Error('missing underline');
    const failures: string[] = [];
    for (const r of handwritingRuns(glyph, gi, 'shape', ['end'], [18, 26])) {
      if (r.snaps.length !== 1 || r.snaps[0]?.kind !== SHAPE_KIND.line) {
        failures.push(`${r.label} → ${r.snaps.map(kindName).join(', ') || 'no snap'}`);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe('HF3 hold snap: highlighter straight mode', () => {
  const runCase = (c: (typeof HIGHLIGHTER_STRAIGHT)[number], ci: number): string[] => {
    const out: string[] = [];
    for (const zoom of ZOOMS) {
      for (const [vi, v] of SHAPE_VARIANTS.entries()) {
        const tr = trace(c.vs, {
          scale: 1,
          speed: v.speed,
          amp: v.amp,
          seed: 3000 + ci * 7 + vi,
          holdAt: 'end',
          holdMs: HOLD_MS,
          jitter: c.jitter,
        });
        const snaps = runHold(tr, zoom, 'straight');
        out.push(
          `${c.name}: zoom ${String(zoom)}, ${v.label} → ${snaps.map(kindName).join(', ') || 'none'}`,
        );
      }
    }
    return out;
  };

  it.each(HIGHLIGHTER_STRAIGHT.map((c, i) => [c.name, c, i] as const))(
    'straightens %s',
    (_name, c, ci) => {
      const results = runCase(c, ci);
      expect(results.filter((r) => !r.endsWith('→ line'))).toEqual([]);
    },
  );

  it.each(HIGHLIGHTER_NEVER.map((c, i) => [c.name, c, i] as const))(
    'never straightens a %s',
    (_name, c, ci) => {
      const results = runCase(c, ci + 10);
      expect(results.filter((r) => !r.endsWith('→ none'))).toEqual([]);
    },
  );
});
