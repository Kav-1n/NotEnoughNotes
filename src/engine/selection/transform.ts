/** Transform helpers (B3s items 4 and 5). */
import { bakeTransform, encodeStroke, INK_ALGORITHM_VERSION, TOOL, type StrokeData } from '@/ink';
import type { Matrix } from '@/lib/pure/geometry';

const SAMPLES = 24;

/** A deterministic set of `n` pen strokes plus a similarity matrix, for the bake measure (no timing assertion). */
export function transformMeasureFixture(n: number): {
  readonly strokes: readonly StrokeData[];
  readonly matrix: Matrix;
} {
  const strokes: StrokeData[] = [];
  for (let i = 0; i < n; i += 1) {
    const x0 = (i % 40) * 12;
    const y0 = Math.floor(i / 40) * 12;
    const x = new Float64Array(SAMPLES);
    const y = new Float64Array(SAMPLES);
    const t = new Float64Array(SAMPLES);
    const pressure = new Float64Array(SAMPLES);
    for (let k = 0; k < SAMPLES; k += 1) {
      x[k] = x0 + k * 0.5;
      y[k] = y0 + Math.sin(k / 3) * 3;
      t[k] = k * 8;
      pressure[k] = 0.5;
    }
    strokes.push({
      tool: TOOL.ballpoint,
      style: { color: '#1B1B1FFF', width: 2, stabiliser: 0, dashed: false, nibAngle: 'auto' },
      algorithmVersion: INK_ALGORITHM_VERSION,
      createdAt: { ms: 1_700_000_000_000 + i, counter: 0 },
      pressureMode: 'measured',
      samples: { x, y, t, pressure },
    });
  }
  const c = Math.cos(0.3) * 1.1;
  const s = Math.sin(0.3) * 1.1;
  return { strokes, matrix: [c, s, -s, c, 40, 25] };
}

/** Bakes `m` into every stroke and re-encodes it (what the release of a transform writes). */
export function bakeAll(strokes: readonly StrokeData[], m: Matrix): Uint8Array[] {
  return strokes.map((s) => encodeStroke(bakeTransform(s, m)));
}
