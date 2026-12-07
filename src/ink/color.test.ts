import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ADAPTIVE_GOLDEN, ADAPTIVE_GOLDEN_PAPERS } from '@/test/ink/adaptiveGolden';
import { INK_TOKENS, PAPER_TOKENS } from '@/test/ink/designTokens';
import {
  ADAPTIVE_RULE,
  DEFAULT_DARK_PAPER,
  HIGHLIGHTER_COMPOSITE,
  HIGHLIGHTER_PALETTE,
  OKABE_ITO_PALETTE,
  PEN_PALETTE,
  adaptCustomInk,
  contrastRatio,
  highlighterComposite,
  pyMod,
  resolveHighlighterInk,
  resolveInkColor,
  resolvePenInk,
  roundHalfEven,
  splitInkHex,
  srgbToOklch,
} from './color';

const SEED = 0x1b1a;

/**
 * Inputs where the TypeScript port differs from `contrast.py` (libm vs V8 transcendental
 * functions in the last ulp). Each differs by at most 1 in one channel; the reason is recorded.
 */
const GOLDEN_EXCEPTIONS: readonly { input: string; paper: string; reason: string }[] = [];

function goldenInput(i: number): string {
  const d = (v: number): string => v.toString(16).toUpperCase().repeat(2);
  return `#${d((i >> 8) & 15)}${d((i >> 4) & 15)}${d(i & 15)}`;
}

function golden(paperIndex: number, i: number): string {
  const row = ADAPTIVE_GOLDEN[paperIndex]?.[i >> 3] ?? '';
  return `#${row.slice((i & 7) * 6, (i & 7) * 6 + 6)}`;
}

function channels(hex: string): number[] {
  return [1, 3, 5].map((o) => parseInt(hex.slice(o, o + 2), 16));
}

const hexArb = fc
  .tuple(
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 0, max: 255 }),
    fc.integer({ min: 0, max: 255 }),
  )
  .map(
    ([r, g, b]) =>
      `#${[r, g, b].map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join('')}`,
  );

describe('color', () => {
  it('[F11] palettes equal INK_TOKENS exactly', () => {
    expect(PEN_PALETTE.map((p) => p.id)).toEqual(Object.keys(INK_TOKENS.pen));
    for (const p of PEN_PALETTE) {
      const t = INK_TOKENS.pen[p.id as keyof typeof INK_TOKENS.pen];
      expect({ light: p.light, dark: p.dark }).toEqual({ light: t.light, dark: t.dark });
    }
    expect(OKABE_ITO_PALETTE.map((p) => p.id)).toEqual(Object.keys(INK_TOKENS.okabeIto));
    for (const p of OKABE_ITO_PALETTE) {
      const t = INK_TOKENS.okabeIto[p.id as keyof typeof INK_TOKENS.okabeIto];
      expect({ canonical: p.canonical, light: p.light, dark: p.dark }).toEqual({
        canonical: t.canonical,
        light: t.light,
        dark: t.dark,
      });
    }
    expect(HIGHLIGHTER_PALETTE.map((p) => p.id)).toEqual(Object.keys(INK_TOKENS.highlighter));
    for (const p of HIGHLIGHTER_PALETTE) {
      const t = INK_TOKENS.highlighter[p.id as keyof typeof INK_TOKENS.highlighter];
      expect({ light: p.light, dark: p.dark }).toEqual({ light: t.light, dark: t.dark });
      expect(t.lightAlpha).toBe(HIGHLIGHTER_COMPOSITE.light.alpha);
      expect(t.lightBlend).toBe(HIGHLIGHTER_COMPOSITE.light.blend);
      expect(t.darkAlpha).toBe(HIGHLIGHTER_COMPOSITE.dark.alpha);
      expect(t.darkBlend).toBe(HIGHLIGHTER_COMPOSITE.dark.blend);
    }
    expect(ADAPTIVE_RULE).toEqual(INK_TOKENS.adaptiveRule);
    expect(DEFAULT_DARK_PAPER).toBe(PAPER_TOKENS.dark.surface);
    expect(ADAPTIVE_GOLDEN_PAPERS).toEqual([PAPER_TOKENS.dark.surface, PAPER_TOKENS.oled.surface]);
  });

  it('[INK-4] all 8,192 golden entries match contrast.py', () => {
    expect(ADAPTIVE_GOLDEN).toHaveLength(2);
    let checked = 0;
    for (let p = 0; p < 2; p++) {
      const paper = ADAPTIVE_GOLDEN_PAPERS[p] ?? '';
      for (let i = 0; i < 4096; i++) {
        const input = goldenInput(i);
        const want = golden(p, i);
        const got = adaptCustomInk(input, paper);
        const exception = GOLDEN_EXCEPTIONS.find((e) => e.input === input && e.paper === paper);
        if (exception === undefined) {
          expect(got, `${input} on ${paper}`).toBe(want);
        } else {
          const d = channels(got).map((v, k) => Math.abs(v - (channels(want)[k] ?? 0)));
          expect(d.filter((v) => v > 0).length).toBeLessThanOrEqual(1);
          expect(Math.max(...d)).toBeLessThanOrEqual(1);
        }
        checked++;
      }
    }
    expect(checked).toBe(8192);
  });

  it('[INK-4] the §2.5 worked examples', () => {
    const cases: [string, string, number, number][] = [
      ['#000000', '#F2F2F2', 14.24, 18.76],
      ['#6E6A7D', '#B6B4BF', 7.79, 10.27],
      ['#9373D1', '#B99EF5', 7.04, 9.27],
      ['#2563EB', '#8CB3FF', 7.6, 10.01],
      ['#059669', '#64C89D', 7.81, 10.29],
      ['#EAB308', '#E6B438', 8.31, 10.95],
      ['#BE123C', '#FF9097', 7.35, 9.69],
    ];
    for (const [input, out, onSlate, onBlack] of cases) {
      expect(resolvePenInk(input, 'dark')).toBe(out);
      expect(contrastRatio(out, '#222129')).toBeCloseTo(onSlate, 2);
      expect(contrastRatio(out, '#000000')).toBeCloseTo(onBlack, 2);
    }
    expect(GOLDEN_EXCEPTIONS.filter((e) => cases.some((c) => c[0] === e.input))).toEqual([]);
  });

  it('[INK-4] curated LUT, white-out, alpha pass-through and identity on light paper', () => {
    for (const p of [...PEN_PALETTE, ...OKABE_ITO_PALETTE]) {
      expect(resolvePenInk(p.light, 'dark')).toBe(p.dark);
      expect(resolvePenInk(`${p.light}80`, 'dark', '#000000')).toBe(`${p.dark}80`);
      expect(resolveInkColor(p.light.toLowerCase(), 'light', 'pen')).toBe(p.light);
    }
    for (const h of HIGHLIGHTER_PALETTE) {
      expect(resolveHighlighterInk(h.light, 'dark')).toBe(h.dark);
      expect(resolveInkColor(`${h.light}FF`, 'dark', 'highlighter')).toBe(`${h.dark}FF`);
      expect(resolveInkColor(h.light, 'light', 'highlighter')).toBe(h.light);
    }
    expect(resolvePenInk('#FFFFFFFF', 'dark')).toBe('#222129FF');
    expect(resolvePenInk('#FAFAFA', 'dark', '#000000')).toBe('#000000');
    expect(resolveInkColor('#ffffff', 'dark', 'pen', '#000000')).toBe('#000000');
    expect(() => splitInkHex('#FFF')).toThrow();
    expect(highlighterComposite('light')).toEqual({ blend: 'multiply', alpha: 0.48 });
    expect(highlighterComposite('dark')).toEqual({ blend: 'screen', alpha: 0.42 });
  });

  it('[INK-4] deterministic and never mutates the stored colour', () => {
    fc.assert(
      fc.property(
        hexArb,
        fc.constantFrom<'pen' | 'highlighter'>('pen', 'highlighter'),
        (hex, role) => {
          const stored = `${hex}CC`;
          const copy = stored.slice();
          const a = resolveInkColor(stored, 'dark', role);
          const b = resolveInkColor(stored, 'dark', role);
          expect(a).toBe(b);
          expect(stored).toBe(copy);
          expect(resolveInkColor(stored, 'light', role)).toBe(stored);
          expect(a).toMatch(/^#[0-9A-F]{8}$/);
        },
      ),
      { seed: SEED, numRuns: 300 },
    );
  });

  it('[INK-4] custom pens reach 4.5:1 on both dark papers outside the white-out domain; hue kept', () => {
    fc.assert(
      fc.property(hexArb, (hex) => {
        const [L, C, H] = srgbToOklch(hex);
        const whiteout =
          C < ADAPTIVE_RULE.neutralChromaCutoff && L >= ADAPTIVE_RULE.whiteoutLightnessMin;
        for (const paper of ['#222129', '#000000']) {
          const out = adaptCustomInk(hex, paper);
          if (whiteout) {
            expect(out).toBe(paper);
            continue;
          }
          expect(contrastRatio(out, paper)).toBeGreaterThanOrEqual(4.5);
          const [, C2, H2] = srgbToOklch(out);
          // Hue tolerance: 8° for inks whose output chroma is ≥ 0.03 (8-bit rounding moves the
          // hue of low-chroma colours more; neutrals get the 290° cast by design).
          if (C >= ADAPTIVE_RULE.neutralChromaCutoff && C2 >= 0.03) {
            const dh = Math.abs(pyMod(H2 - H + 180, 360) - 180);
            expect(dh).toBeLessThanOrEqual(8);
          }
        }
      }),
      { seed: SEED, numRuns: 400 },
    );
  });

  it('custom highlighters follow the §2.5 note', () => {
    const out = resolveHighlighterInk('#FF0000', 'dark');
    const [L] = srgbToOklch(out);
    expect(L).toBeGreaterThanOrEqual(0.49);
    expect(L).toBeLessThanOrEqual(0.69);
    expect(resolveHighlighterInk('#000000', 'dark')).toBe(resolveHighlighterInk('#000000', 'dark'));
  });

  it('Python numerics: half-to-even round and floored %', () => {
    expect([0.5, 1.5, 2.5, 2.4, 2.6, -0.5].map(roundHalfEven)).toEqual([0, 2, 2, 2, 3, 0]);
    expect(pyMod(-30, 360)).toBe(330);
    expect(pyMod(370, 360)).toBe(10);
    expect(Object.is(pyMod(-360, 360), 0)).toBe(true);
    expect(pyMod(30, -360)).toBe(-330);
  });

  it('reports curated LUT pairs below 4.5:1 (none expected)', () => {
    const low: string[] = [];
    for (const paper of [PAPER_TOKENS.dark.surface, PAPER_TOKENS.oled.surface]) {
      for (const p of [...PEN_PALETTE, ...OKABE_ITO_PALETTE]) {
        if (contrastRatio(p.dark, paper) < 4.5) low.push(`${p.id} on ${paper}`);
      }
    }
    for (const paper of [
      PAPER_TOKENS.white.surface,
      PAPER_TOKENS.ivory.surface,
      PAPER_TOKENS.lavenderMist.surface,
    ]) {
      for (const p of [...PEN_PALETTE, ...OKABE_ITO_PALETTE]) {
        if (contrastRatio(p.light, paper) < 4.5) low.push(`${p.id} on ${paper}`);
      }
    }
    expect(low).toEqual([]);
  });
});
