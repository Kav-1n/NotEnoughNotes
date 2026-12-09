import { encodeStroke } from '../../src/ink/codec/index.ts';
import type { StrokeData } from '../../src/ink/types.ts';

/**
 * Handwritten words for B10's recognition tests: lower-case pen strokes (polylines at 8 ms sample steps, 0.5
 * pressure), encoded by the app's own stroke codec so a test can seed them into a page document. The geometry is
 * fixed on purpose: baseline at `y0`, x-height 10 pt, ascenders 20 pt, y down, a 2 pt gap between letters and 8 pt
 * for a space. TrOCR-small reads these exact shapes ("world", "tea", "dots", "hello world" in the B10 Node check), so
 * keep the scale at 1.
 */
type Pt = readonly [number, number];

const X = 10;

function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 24): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as const;
  });
}

function line(x0: number, y0: number, x1: number, y1: number, n = 10): Pt[] {
  return Array.from(
    { length: n + 1 },
    (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n] as const,
  );
}

interface Glyph {
  readonly w: number;
  readonly strokes: (o: number) => Pt[][];
}

const GLYPHS: Readonly<Record<string, Glyph>> = {
  a: {
    w: 9,
    strokes: (o) => [
      [
        ...arc(o + 3.5, -5, 3.5, 5, -0.1 * Math.PI, -1.9 * Math.PI, 30),
        ...line(o + 7, -X, o + 7, 0, 6),
      ],
    ],
  },
  c: { w: 7, strokes: (o) => [arc(o + 3.5, -5, 3.5, 5, -0.25 * Math.PI, -1.75 * Math.PI, 24)] },
  d: {
    w: 9,
    strokes: (o) => [
      arc(o + 3.5, -5, 3.5, 5, -0.1 * Math.PI, -1.9 * Math.PI, 30),
      line(o + 7, -2 * X, o + 7, 0),
    ],
  },
  e: {
    w: 8,
    strokes: (o) => [
      [...line(o, -5, o + 7, -5, 6), ...arc(o + 3.5, -5, 3.5, 5, 0, -1.75 * Math.PI, 30)],
    ],
  },
  h: {
    w: 8,
    strokes: (o) => [
      [
        ...line(o, -2 * X, o, 0),
        ...line(o, 0, o, -6),
        ...arc(o + 3.5, -6, 3.5, 4, Math.PI, 2 * Math.PI),
        ...line(o + 7, -6, o + 7, 0),
      ],
    ],
  },
  l: { w: 3, strokes: (o) => [line(o + 1, -2 * X, o + 1, 0)] },
  o: { w: 8, strokes: (o) => [arc(o + 3.5, -5, 3.5, 5, -Math.PI / 2, 1.5 * Math.PI, 32)] },
  r: {
    w: 6,
    strokes: (o) => [
      [
        ...line(o, -X, o, 0, 6),
        ...line(o, 0, o, -6, 4),
        ...arc(o + 3.5, -6, 3.5, 4, Math.PI, 1.6 * Math.PI, 10),
      ],
    ],
  },
  s: {
    w: 7,
    strokes: (o) => [
      [
        ...arc(o + 3, -7.5, 3, 2.5, -0.1 * Math.PI, -1.5 * Math.PI, 14),
        ...arc(o + 3, -2.5, 3, 2.5, -0.5 * Math.PI, 0.9 * Math.PI, 14),
      ],
    ],
  },
  t: { w: 6, strokes: (o) => [line(o + 2, -17, o + 2, 0), line(o, -X, o + 5, -X, 5)] },
  w: {
    w: 11,
    strokes: (o) => [
      [
        ...line(o, -X, o + 2.5, 0, 6),
        ...line(o + 2.5, 0, o + 5, -X, 6),
        ...line(o + 5, -X, o + 7.5, 0, 6),
        ...line(o + 7.5, 0, o + 10, -X, 6),
      ],
    ],
  },
};

/** The letters `wordStrokes` can write. */
export const HANDWRITING_LETTERS = Object.keys(GLYPHS).join('');

/** `text` written as pen strokes with its baseline at (`x0`, `y0`) in page pt. */
export function wordStrokes(text: string, x0 = 100, y0 = 200): StrokeData[] {
  const strokes: StrokeData[] = [];
  let x = x0;
  for (const ch of text) {
    if (ch === ' ') {
      x += 8;
      continue;
    }
    const glyph = GLYPHS[ch];
    if (!glyph) throw new Error(`No handwriting glyph for ${JSON.stringify(ch)}`);
    for (const points of glyph.strokes(x)) {
      strokes.push({
        tool: 1,
        style: { color: '#191820FF', width: 2, stabiliser: 0, dashed: false, nibAngle: 'auto' },
        algorithmVersion: 1,
        createdAt: { ms: 1_765_000_000_000, counter: strokes.length },
        pressureMode: 'measured',
        samples: {
          x: Float64Array.from(points, (p) => p[0]),
          y: Float64Array.from(points, (p) => p[1] + y0),
          t: Float64Array.from(points, (_, i) => i * 8),
          pressure: Float64Array.from(points, () => 0.5),
        },
      });
    }
    x += glyph.w + 2;
  }
  return strokes;
}

/** `wordStrokes` encoded by the app's codec, as plain arrays a test can pass into `page.evaluate`. */
export function wordBytes(text: string, x0 = 100, y0 = 200): number[][] {
  return wordStrokes(text, x0, y0).map((stroke) => [...encodeStroke(stroke)]);
}
