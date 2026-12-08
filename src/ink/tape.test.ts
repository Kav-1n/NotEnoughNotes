/**
 * The tape (tool 6, B1p): a flat-capped band of constant width that ignores pressure and tilt,
 * a round dot for a tap, the revealed-strip rule (`isTapeRevealed`, `TAPE_REVEALED_ALPHA`), the
 * tape contrast table of `docs/notes/B1p.md` recomputed number by number, and the tape goldens.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { contrastRatio, resolveInkColor, splitInkHex } from './color';
import { INK_ALGORITHM_VERSION, outlineStroke, strokeSpine } from './outline';
import { TAPE_REVEALED_ALPHA, isTapeRevealed, maxFootprintRadius } from './pens';
import { HALF_PI } from './quant';
import { TOOL, type PressureMode, type StrokeData, type ToolCode } from './types';
import { INK_TOKENS, PAPER_TOKENS } from '@/test/ink/designTokens';
import { INK_SEED, makeStroke, style, tapeGoldenStrokes } from '@/test/ink/fixtures';
import { filledArea } from '@/test/ink/raster';
import { TAPE_GOLDEN } from '@/test/ink/tapeGolden';

/** Run count of the tape property (seeded with `INK_SEED`). */
const TAPE_RUNS = 500;

/**
 * Random tape strokes: width 0.25–48 pt, 1–40 readings anywhere in ±200 pt (zigzags, repeats
 * and taps included) with any pressure, altitude, azimuth, pressure mode and stabiliser.
 */
const tapeStrokeArb: fc.Arbitrary<StrokeData> = fc
  .record({
    width: fc.integer({ min: 1, max: 192 }).map((v) => v / 4),
    stabiliser: fc.constantFrom(0, 0, 30, 100),
    mode: fc.constantFrom<PressureMode>('measured', 'measured', 'simulated', 'none'),
    angles: fc.boolean(),
    readings: fc.array(
      fc.record({
        x: fc.double({ min: -200, max: 200, noNaN: true }),
        y: fc.double({ min: -200, max: 200, noNaN: true }),
        p: fc.double({ min: 0, max: 1, noNaN: true }),
        alt: fc.double({ min: 0, max: HALF_PI, noNaN: true }),
        az: fc.double({ min: 0, max: 6.28, noNaN: true }),
      }),
      { minLength: 1, maxLength: 40 },
    ),
  })
  .map((o) =>
    makeStroke({
      tool: TOOL.tape,
      style: { width: o.width, stabiliser: o.stabiliser },
      x: o.readings.map((r) => r.x),
      y: o.readings.map((r) => r.y),
      pressureMode: o.mode,
      ...(o.mode === 'measured' ? { pressure: o.readings.map((r) => r.p) } : {}),
      ...(o.angles
        ? { altitude: o.readings.map((r) => r.alt), azimuth: o.readings.map((r) => r.az) }
        : {}),
    }),
  );

/** A straight tape along y = 0 from x = 0 to x = `length`, sampled every 2 pt. */
function straightTape(width: number, length: number, pressure: (i: number) => number): StrokeData {
  const n = Math.round(length / 2) + 1;
  const idx = Array.from({ length: n }, (_, i) => i);
  return makeStroke({
    tool: TOOL.tape,
    style: { width },
    x: idx.map((i) => (i * length) / (n - 1)),
    y: idx.map(() => 0),
    pressure: idx.map(pressure),
    altitude: idx.map((i) => (i % 5) * 0.3),
    azimuth: idx.map((i) => i * 0.2),
  });
}

describe('tape geometry (B1p)', () => {
  it('constant width: any pressure, tilt and mode give the half-width fround(width)/2 everywhere', () => {
    let points = 0;
    fc.assert(
      fc.property(tapeStrokeArb, (s) => {
        const half = Math.fround(s.style.width) / 2;
        const sp = strokeSpine(s);
        expect(sp.halfWidth.findIndex((h) => h !== half)).toBe(-1);
        // Every outline vertex stays within the footprint radius (1.02 × half, the flat cap's
        // corners) of a spine point: the band never grows past its constant half-width.
        const o = outlineStroke(s);
        const r = maxFootprintRadius(s) * (1 + 1e-12);
        for (let i = 0; i + 1 < o.points.length; i += 2) {
          const x = o.points[i] ?? 0;
          const y = o.points[i + 1] ?? 0;
          let best = Infinity;
          for (let k = 0; k < sp.x.length; k++) {
            best = Math.min(best, Math.hypot(x - (sp.x[k] ?? 0), y - (sp.y[k] ?? 0)));
          }
          expect(best).toBeLessThanOrEqual(r);
          points++;
        }
      }),
      { seed: INK_SEED, numRuns: TAPE_RUNS },
    );
    expect(points).toBeGreaterThan(TAPE_RUNS);
  });

  it('flat caps: a straight tape ends exactly at its spine ends and covers length × width', () => {
    for (const width of [0.5, 2, 12, 24, 48]) {
      const length = 100;
      const s = straightTape(width, length, (i) => (i % 7) / 6);
      const o = outlineStroke(s);
      expect(o.contours).toHaveLength(1);
      expect(o.bodyContours).toBeUndefined();
      let minX = Infinity;
      let maxX = -Infinity;
      let maxY = 0;
      for (let i = 0; i + 1 < o.points.length; i += 2) {
        minX = Math.min(minX, o.points[i] ?? 0);
        maxX = Math.max(maxX, o.points[i] ?? 0);
        maxY = Math.max(maxY, Math.abs(o.points[i + 1] ?? 0));
      }
      // A round cap would reach width / 2 past each end.
      expect(minX).toBeCloseTo(0, 9);
      expect(maxX).toBeCloseTo(length, 9);
      expect(maxY).toBeLessThanOrEqual(0.51 * width * (1 + 1e-12));
      expect(maxY).toBeGreaterThanOrEqual(width / 2);
      const area = filledArea(o, 2000);
      expect(Math.abs(area - length * width)).toBeLessThanOrEqual(0.01 * length * width);
    }
  });

  it('a tape tap is the round dot of the default pens: every vertex at half the width', () => {
    for (const width of [0.5, 2, 12, 48]) {
      for (const pressure of [undefined, [0], [1]]) {
        const o = outlineStroke(
          makeStroke({
            tool: TOOL.tape,
            style: { width },
            x: [5],
            y: [7],
            ...(pressure === undefined ? {} : { pressure }),
          }),
        );
        expect(o.contours).toHaveLength(1);
        expect(o.points.length).toBeGreaterThanOrEqual(16);
        for (let i = 0; i + 1 < o.points.length; i += 2) {
          const r = Math.hypot((o.points[i] ?? 0) - 5, (o.points[i + 1] ?? 0) - 7);
          expect(Math.abs(r - Math.fround(width) / 2)).toBeLessThanOrEqual(1e-9 * width);
        }
      }
    }
  });

  it('golden outlines (algorithmVersion 1) within 1e-9 pt', () => {
    expect(INK_ALGORITHM_VERSION).toBe(1);
    const strokes = tapeGoldenStrokes();
    expect(Object.keys(TAPE_GOLDEN)).toEqual(strokes.map((g) => g.name));
    for (const { name, stroke } of strokes) {
      const got = outlineStroke(stroke).points;
      const want = TAPE_GOLDEN[name] ?? [];
      expect(got.length, name).toBe(want.length);
      let worst = 0;
      for (let i = 0; i < got.length; i++) {
        worst = Math.max(worst, Math.abs((got[i] ?? 0) - (want[i] ?? 0)));
      }
      expect(worst, name).toBeLessThanOrEqual(1e-9);
    }
  });
});

describe('revealed tape strips (B1p)', () => {
  const tape = (color: string, tool: ToolCode = TOOL.tape) => ({ tool, style: style({ color }) });

  it('isTapeRevealed: tool 6 with alpha digits other than FF, in either case', () => {
    expect(isTapeRevealed(tape(`#9373D1${TAPE_REVEALED_ALPHA}`))).toBe(true);
    expect(isTapeRevealed(tape('#9373d14d'))).toBe(true);
    expect(isTapeRevealed(tape('#19182000'))).toBe(true);
    expect(isTapeRevealed(tape('#191820FE'))).toBe(true);
    // Opaque: alpha FF in either case, or no alpha digits.
    expect(isTapeRevealed(tape('#9373D1FF'))).toBe(false);
    expect(isTapeRevealed(tape('#9373D1ff'))).toBe(false);
    expect(isTapeRevealed(tape('#9373D1'))).toBe(false);
    // Malformed colours are not revealed.
    for (const bad of ['', '#', '9373D14D', '#9373D14', '#9373D14D0', '#9373G14D', '#9373D1 4D']) {
      expect(isTapeRevealed(tape(bad)), bad).toBe(false);
    }
    // Only the tape reveals.
    for (const tool of [1, 2, 3, 4, 5] as const) {
      expect(isTapeRevealed(tape('#9373D14D', tool))).toBe(false);
    }
  });

  it('TAPE_REVEALED_ALPHA is two upper-case hex digits, about 30 % opacity', () => {
    expect(TAPE_REVEALED_ALPHA).toMatch(/^[0-9A-F]{2}$/);
    expect(parseInt(TAPE_REVEALED_ALPHA, 16)).toBe(0x4d);
  });
});

// ---------------------------------------------------------------------------------------------
// Tape contrast table (B1p spec, Hand-off extras).

/** An 8-bit sRGB colour over another at opacity `a`, rounded per channel (`#RRGGBB`). */
function blend(top: string, under: string, a: number): string {
  const channels = (hex: string): number[] => {
    const rgb = splitInkHex(hex).rgb;
    return [1, 3, 5].map((i) => parseInt(rgb.slice(i, i + 2), 16));
  };
  const t = channels(top);
  const u = channels(under);
  const c = t.map((v, i) => Math.round(v * a + (u[i] ?? 0) * (1 - a)));
  return `#${c.map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join('')}`;
}

/**
 * One row per paper and `ink.pen.*` colour (token order): the tape colour after
 * `resolveInkColor` (role pen), the revealed strip (the tape at `TAPE_REVEALED_ALPHA` over the
 * paper), the contrast of Obsidian ink over the strip, and of Obsidian ink seen through it.
 */
const TAPE_CONTRAST: readonly (readonly [string, string, string, string, string, string])[] = [
  ['white', 'obsidian', '#191820', '#BAB9BC', '9.02', '9.02'],
  ['white', 'graphite', '#544F66', '#CBCAD1', '10.82', '8.77'],
  ['white', 'lavender', '#7151B8', '#D4CAEA', '11.26', '8.54'],
  ['white', 'indigo', '#3D4DB7', '#C4C9E9', '10.80', '8.65'],
  ['white', 'cobalt', '#1D5EC4', '#BBCEED', '11.04', '8.54'],
  ['white', 'teal', '#0E7278', '#B6D4D6', '11.21', '8.52'],
  ['white', 'forest', '#1B7547', '#BAD5C7', '11.26', '8.55'],
  ['white', 'ochre', '#8D5900', '#DDCDB2', '11.28', '8.60'],
  ['white', 'sienna', '#B54516', '#E9C7B9', '11.18', '8.49'],
  ['white', 'crimson', '#BD2B45', '#EBBFC7', '10.74', '8.43'],
  ['white', 'plum', '#962B78', '#DFBFD6', '10.53', '8.60'],
  ['white', 'espresso', '#6A4632', '#D2C7C1', '10.63', '8.84'],
  ['ivory', 'obsidian', '#191820', '#B6B3B0', '8.44', '8.44'],
  ['ivory', 'graphite', '#544F66', '#C8C4C5', '10.19', '8.26'],
  ['ivory', 'lavender', '#7151B8', '#D1C4DE', '10.61', '8.05'],
  ['ivory', 'indigo', '#3D4DB7', '#C1C3DD', '10.16', '8.14'],
  ['ivory', 'cobalt', '#1D5EC4', '#B7C8E1', '10.36', '8.02'],
  ['ivory', 'teal', '#0E7278', '#B3CECA', '10.56', '8.02'],
  ['ivory', 'forest', '#1B7547', '#B7CFBC', '10.62', '8.06'],
  ['ivory', 'ochre', '#8D5900', '#D9C7A6', '10.62', '8.10'],
  ['ivory', 'sienna', '#B54516', '#E5C1AD', '10.53', '8.00'],
  ['ivory', 'crimson', '#BD2B45', '#E8B9BB', '10.13', '7.95'],
  ['ivory', 'plum', '#962B78', '#DCB9CA', '9.92', '8.11'],
  ['ivory', 'espresso', '#6A4632', '#CFC1B5', '10.02', '8.33'],
  ['lavenderMist', 'obsidian', '#191820', '#B3B0BA', '8.25', '8.25'],
  ['lavenderMist', 'graphite', '#544F66', '#C4C1CF', '9.96', '8.07'],
  ['lavenderMist', 'lavender', '#7151B8', '#CDC1E7', '10.38', '7.87'],
  ['lavenderMist', 'indigo', '#3D4DB7', '#BDC0E7', '9.94', '7.97'],
  ['lavenderMist', 'cobalt', '#1D5EC4', '#B4C5EB', '10.17', '7.87'],
  ['lavenderMist', 'teal', '#0E7278', '#AFCBD4', '10.32', '7.84'],
  ['lavenderMist', 'forest', '#1B7547', '#B3CCC5', '10.36', '7.87'],
  ['lavenderMist', 'ochre', '#8D5900', '#D6C4B0', '10.38', '7.92'],
  ['lavenderMist', 'sienna', '#B54516', '#E2BEB7', '10.30', '7.82'],
  ['lavenderMist', 'crimson', '#BD2B45', '#E4B6C5', '9.89', '7.76'],
  ['lavenderMist', 'plum', '#962B78', '#D8B6D4', '9.69', '7.92'],
  ['lavenderMist', 'espresso', '#6A4632', '#CBBEBF', '9.77', '8.13'],
  ['dark', 'obsidian', '#F4F2FA', '#616068', '5.60', '5.60'],
  ['dark', 'graphite', '#B8B2CC', '#4F4D5A', '7.45', '6.30'],
  ['dark', 'lavender', '#BCA5F2', '#514966', '7.59', '6.31'],
  ['dark', 'indigo', '#94A6FA', '#444968', '7.89', '6.42'],
  ['dark', 'cobalt', '#7BB4FF', '#3D4D6A', '7.67', '6.33'],
  ['dark', 'teal', '#5AD4DC', '#33575F', '7.09', '6.11'],
  ['dark', 'forest', '#64D99B', '#36594B', '7.04', '6.06'],
  ['dark', 'ochre', '#F5BE58', '#625037', '6.95', '6.09'],
  ['dark', 'sienna', '#FA9368', '#63433C', '7.89', '6.39'],
  ['dark', 'crimson', '#FA7A90', '#633C48', '8.34', '6.50'],
  ['dark', 'plum', '#EC8DCF', '#5F425B', '7.83', '6.38'],
  ['dark', 'espresso', '#D5A88F', '#584A48', '7.61', '6.34'],
  ['oled', 'obsidian', '#F4F2FA', '#4A494B', '8.07', '8.07'],
  ['oled', 'graphite', '#B8B2CC', '#38363E', '10.72', '9.06'],
  ['oled', 'lavender', '#BCA5F2', '#393249', '10.96', '9.13'],
  ['oled', 'indigo', '#94A6FA', '#2D324B', '11.34', '9.23'],
  ['oled', 'cobalt', '#7BB4FF', '#25364D', '11.05', '9.11'],
  ['oled', 'teal', '#5AD4DC', '#1B4042', '10.18', '8.77'],
  ['oled', 'forest', '#64D99B', '#1E422F', '10.09', '8.69'],
  ['oled', 'ochre', '#F5BE58', '#4A391B', '10.00', '8.76'],
  ['oled', 'sienna', '#FA9368', '#4B2C1F', '11.27', '9.13'],
  ['oled', 'crimson', '#FA7A90', '#4B252B', '11.84', '9.23'],
  ['oled', 'plum', '#EC8DCF', '#472B3F', '11.23', '9.15'],
  ['oled', 'espresso', '#D5A88F', '#40332B', '10.96', '9.14'],
];

describe('tape contrast table (B1p)', () => {
  it('recomputes every row: Obsidian ink over and through each revealed strip on every paper', () => {
    const a = parseInt(TAPE_REVEALED_ALPHA, 16) / 255;
    const rows: (readonly [string, string, string, string, string, string])[] = [];
    let worst = Infinity;
    for (const [paperId, paper] of Object.entries(PAPER_TOKENS)) {
      const ink = splitInkHex(resolveInkColor('#191820FF', paper.mode, 'pen', paper.surface)).rgb;
      for (const [penId, pen] of Object.entries(INK_TOKENS.pen)) {
        const tapeRgb = splitInkHex(
          resolveInkColor(`${pen.light}FF`, paper.mode, 'pen', paper.surface),
        ).rgb;
        const strip = blend(tapeRgb, paper.surface, a);
        const over = contrastRatio(ink, strip);
        const through = contrastRatio(blend(tapeRgb, ink, a), strip);
        worst = Math.min(worst, over, through);
        rows.push([paperId, penId, tapeRgb, strip, over.toFixed(2), through.toFixed(2)]);
      }
    }
    expect(rows).toEqual(TAPE_CONTRAST);
    // WCAG 2.2 AA for text (4.5 : 1) everywhere; the worst is Obsidian tape on the dark paper.
    expect(worst).toBeGreaterThanOrEqual(4.5);
    expect(worst.toFixed(2)).toBe('5.60');
  });
});
