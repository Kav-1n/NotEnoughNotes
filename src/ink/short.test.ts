/**
 * The short-stroke rule (B1a review C1): taps, commas and short flicks stay visible for every
 * pen, the outline grows continuously with the stroke's length, and a tap (L = 0) renders
 * exactly as before the rule. See `src/ink/README.md` § Short strokes.
 */
import { describe, expect, it } from 'vitest';
import { outlineStroke } from './outline';
import { penProfile } from './pens';
import type { StrokeData, ToolCode } from './types';
import { boundaryHausdorff, equivarianceBound, makeStroke } from '@/test/ink/fixtures';
import { bodyOutline, filledArea } from '@/test/ink/raster';

const TOOLS: readonly ToolCode[] = [1, 2, 3, 4];
const PRESSURES = [0.2, 0.5, 1] as const;
const COUNTS = [2, 3, 4, 5, 6, 7, 8] as const;

/** The spec's widths: 0.5–16 for every pen, and 24 for the highlighter too. */
function widths(tool: ToolCode): number[] {
  return tool === 4 ? [0.5, 1, 2, 4, 8, 16, 24] : [0.5, 1, 2, 4, 8, 16];
}

/** The spec's length sweep: 1/64 steps up to 4 pt, then 0.25 steps up to 40 pt. */
function sweep(): number[] {
  const out: number[] = [];
  for (let i = 0; i <= 256; i++) out.push(i / 64);
  for (let i = 17; i <= 160; i++) out.push(i / 4);
  return out;
}

/** A straight stroke of length `L` in direction `dir` with `n` evenly spaced samples. */
function straight(tool: ToolCode, width: number, L: number, n: number, p: number, dir = 0) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < n; i++) {
    xs.push(100 + (Math.cos(dir) * L * i) / (n - 1));
    ys.push(100 + (Math.sin(dir) * L * i) / (n - 1));
  }
  return makeStroke({ tool, style: { width }, x: xs, y: ys, pressure: xs.map(() => p) });
}

/** FNV-1a (32 bit) over the exact bits of every outline coordinate, in order. */
function digest(strokes: Iterable<StrokeData>): string {
  let h = 0x811c9dc5;
  const view = new DataView(new ArrayBuffer(8));
  const mix = (byte: number): void => {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const s of strokes) {
    const pts = outlineStroke(s).points;
    view.setUint32(0, pts.length);
    for (let b = 0; b < 4; b++) mix(view.getUint8(b));
    for (const v of pts) {
      view.setFloat64(0, v);
      for (let b = 0; b < 8; b++) mix(view.getUint8(b));
    }
  }
  return h.toString(16).padStart(8, '0');
}

/** Every tap of the visibility grid: L = 0 with 1–8 coincident samples. */
function* taps(): Generator<StrokeData> {
  for (const tool of TOOLS) {
    for (const w of widths(tool)) {
      for (const p of PRESSURES) {
        for (const n of [1, ...COUNTS]) {
          yield makeStroke({
            tool,
            style: { width: w },
            x: Array.from({ length: n }, () => 100),
            y: Array.from({ length: n }, () => 100),
            pressure: Array.from({ length: n }, () => p),
          });
        }
      }
    }
  }
}

/** Fewer scanlines than the default keep the sweep fast; area error stays well under 1 %. */
const SCANLINES = 120;

function worstRatio(tool: ToolCode, dir: number, counts: readonly number[], Ls: number[]) {
  let worst = Infinity;
  let at = '';
  for (const w of widths(tool)) {
    for (const p of PRESSURES) {
      for (const n of counts) {
        const a0 = filledArea(outlineStroke(straight(tool, w, 0, n, p, dir)), SCANLINES);
        for (const L of Ls) {
          const r = filledArea(outlineStroke(straight(tool, w, L, n, p, dir)), SCANLINES) / a0;
          if (r < worst) {
            worst = r;
            at = `w=${String(w)} p=${String(p)} n=${String(n)} L=${String(L)}`;
          }
        }
      }
    }
  }
  return { worst, at };
}

describe('short strokes (C1)', () => {
  it.each(TOOLS)(
    '[C1a] tool %i: every short straight stroke covers >= 0.7 x its tap area (horizontal)',
    (tool) => {
      const { worst, at } = worstRatio(tool, 0, COUNTS, sweep());
      expect(worst, at).toBeGreaterThanOrEqual(0.7);
    },
    300_000,
  );

  it.each(TOOLS)(
    '[C1a] tool %i: the same at -45° and 90° (2, 5 and 8 samples, every 4th length)',
    (tool) => {
      const Ls = sweep().filter((_, i) => i % 4 === 0);
      for (const dir of [-Math.PI / 4, Math.PI / 2]) {
        const { worst, at } = worstRatio(tool, dir, [2, 5, 8], Ls);
        expect(worst, `dir=${String(dir)} ${at}`).toBeGreaterThanOrEqual(0.7);
      }
    },
    300_000,
  );

  it.each(TOOLS)(
    '[C1b] tool %i: neighbouring lengths stay within step + the equivariance bound',
    (tool) => {
      const Ls = sweep();
      for (const w of widths(tool)) {
        // Polygon sampling: boundaryHausdorff is within step / 2 of the exact value. Scaled with
        // the width (the bound grows with it too) to keep the sweep fast.
        const sampling = Math.max(0.1, w / 20);
        for (const n of [2, 3, 8]) {
          let prev = outlineStroke(straight(tool, w, 0, n, 0.5)).points;
          for (let i = 1; i < Ls.length; i++) {
            const L = Ls[i] ?? 0;
            const step = L - (Ls[i - 1] ?? 0);
            const s = straight(tool, w, L, n, 0.5);
            const cur = outlineStroke(s).points;
            const d = boundaryHausdorff(prev, cur, sampling);
            const limit = step + equivarianceBound(s) + sampling / 2;
            expect(d, `w=${String(w)} n=${String(n)} L=${String(L)}`).toBeLessThanOrEqual(limit);
            prev = cur;
          }
        }
      }
    },
    300_000,
  );

  it('[C1d] taps (L = 0) render bit for bit as before the rule', () => {
    // Digest of the same grid computed at the pre-rule commit 1a5ddfa.
    expect(digest(taps())).toBe(TAPS_DIGEST);
  });

  it('[C1] the short range is documented per pen and is 0 for round pens', () => {
    expect(penProfile(1, 4).shortRange).toBe(0);
    expect(penProfile(3, 4).shortRange).toBe(0);
    expect(penProfile(4, 4).shortRange).toBe(4);
    // Fountain: twice the taper length, at least four widths (the nib's full sweep).
    expect(penProfile(2, 1).shortRange).toBe(4);
    expect(penProfile(2, 4).shortRange).toBe(16);
    expect(penProfile(2, 16).shortRange).toBe(64);
  });
});

const TAPS_DIGEST = '35098e35';

/** The pencil's C1 rows (B1p spec, No-vanish): widths 1–8 pt, a tap and 0.5–3 pt strokes. */
const PENCIL_WIDTHS = [1, 2, 4, 8] as const;
const PENCIL_LENGTHS = Array.from({ length: 11 }, (_, i) => 0.5 + i / 4);

/** Scanlines for the pencil rows: at least 8 across the smallest grain hole of these widths. */
const PENCIL_SCANLINES = 400;

describe('short pencil strokes (C1, B1p)', () => {
  it('[C1a] tool 5: body area >= 0.7 x the tap body, filled area >= 0.5 x the body (grain)', () => {
    // Per width: the smallest stroke body over its tap body, and the smallest filled share.
    const worst = new Map<number, { body: number; fill: number }>();
    for (const w of PENCIL_WIDTHS) {
      const row = { body: Infinity, fill: Infinity };
      worst.set(w, row);
      for (const p of PRESSURES) {
        for (const dir of [0, -Math.PI / 4]) {
          for (const n of [1, 2, 5, 8]) {
            const tap = outlineStroke(
              n === 1
                ? makeStroke({ tool: 5, style: { width: w }, x: [100], y: [100], pressure: [p] })
                : straight(5, w, 0, n, p, dir),
            );
            const a0 = filledArea(bodyOutline(tap), PENCIL_SCANLINES);
            const rows: [number, ReturnType<typeof outlineStroke>][] = [[0, tap]];
            if (n > 1) {
              for (const L of PENCIL_LENGTHS) {
                rows.push([L, outlineStroke(straight(5, w, L, n, p, dir))]);
              }
            }
            for (const [L, o] of rows) {
              const at = `w=${String(w)} p=${String(p)} dir=${dir.toFixed(2)} n=${String(n)} L=${String(L)}`;
              const body = filledArea(bodyOutline(o), PENCIL_SCANLINES);
              const fill = filledArea(o, PENCIL_SCANLINES) / body;
              expect(body / a0, at).toBeGreaterThanOrEqual(0.7);
              expect(fill, at).toBeGreaterThanOrEqual(0.5);
              if (L > 0) row.body = Math.min(row.body, body / a0);
              row.fill = Math.min(row.fill, fill);
            }
          }
        }
      }
    }
    // At 1 pt upright holes can fit (capsule radius up to 0.081 pt), but these short 0° and −45°
    // strokes at (100, 100) hit no hole cell, so the 1 pt row stays solid; 8 pt shows grain.
    expect(worst.get(1)?.fill).toBe(1);
    expect(worst.get(8)?.fill).toBeLessThan(1);
  }, 300_000);
});
