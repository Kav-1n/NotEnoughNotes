/**
 * Adaptive ink colour (B1a §7; ADR-0002 §7 as amended (A4 F11); `docs/design/tokens.md` §2).
 * Strokes store their light-paper colour; dark paper adapts it at render time through these
 * pure functions. The palettes are copied from the design tokens (never imported: ink code
 * stays free of `@/design`); `color.test.ts` asserts exact parity with `INK_TOKENS`.
 *
 * The custom-colour rule is a faithful port of `adapt_custom_ink` in
 * `docs/design/tools/contrast.py`: Python's half-to-even `round`, floored float `%`, `**`
 * powers (not `cbrt`), 24 bisection steps and the 1e-6 gamut epsilon.
 */

/** Paper brightness class: `white`, `ivory`, `lavenderMist` are light; `dark`, `oled` dark. */
export type PaperMode = 'light' | 'dark';
/** Which adaptation applies. */
export type InkRole = 'pen' | 'highlighter';
/** Canvas blend for highlighters. */
export type HighlighterBlend = 'multiply' | 'screen';

/** A curated pen (`tokens.md` §2.2). */
export interface PenSwatch {
  readonly id: string;
  readonly light: string;
  readonly dark: string;
}

/** An Okabe-Ito preset pen (`tokens.md` §2.3). */
export interface OkabeItoSwatch extends PenSwatch {
  readonly canonical: string;
}

/** A curated highlighter (`tokens.md` §2.4). */
export type HighlighterSwatch = PenSwatch;

/** How a highlighter composites under ink on one paper tone. */
export interface HighlighterCompositeSpec {
  readonly blend: HighlighterBlend;
  readonly alpha: number;
}

function swatches<T extends PenSwatch>(list: readonly T[]): readonly T[] {
  return Object.freeze(list.map((s) => Object.freeze(s)));
}

/** The 12 curated pens, light (stored) and dark (adapted). */
export const PEN_PALETTE: readonly PenSwatch[] = swatches([
  { id: 'obsidian', light: '#191820', dark: '#F4F2FA' },
  { id: 'graphite', light: '#544F66', dark: '#B8B2CC' },
  { id: 'lavender', light: '#7151B8', dark: '#BCA5F2' },
  { id: 'indigo', light: '#3D4DB7', dark: '#94A6FA' },
  { id: 'cobalt', light: '#1D5EC4', dark: '#7BB4FF' },
  { id: 'teal', light: '#0E7278', dark: '#5AD4DC' },
  { id: 'forest', light: '#1B7547', dark: '#64D99B' },
  { id: 'ochre', light: '#8D5900', dark: '#F5BE58' },
  { id: 'sienna', light: '#B54516', dark: '#FA9368' },
  { id: 'crimson', light: '#BD2B45', dark: '#FA7A90' },
  { id: 'plum', light: '#962B78', dark: '#EC8DCF' },
  { id: 'espresso', light: '#6A4632', dark: '#D5A88F' },
]);

/** The 8 Okabe-Ito pens with their canonical chart colours. */
export const OKABE_ITO_PALETTE: readonly OkabeItoSwatch[] = swatches([
  { id: 'black', canonical: '#000000', light: '#14131A', dark: '#F4F2FA' },
  { id: 'orange', canonical: '#E69F00', light: '#9A5B00', dark: '#F2AE30' },
  { id: 'skyBlue', canonical: '#56B4E9', light: '#1B6B9B', dark: '#6EC4F5' },
  { id: 'bluishGreen', canonical: '#009E73', light: '#007857', dark: '#38CCA0' },
  { id: 'yellow', canonical: '#F0E442', light: '#7D6F00', dark: '#F0E442' },
  { id: 'blue', canonical: '#0072B2', light: '#00649E', dark: '#62B3EB' },
  { id: 'vermilion', canonical: '#D55E00', light: '#B84900', dark: '#F58642' },
  { id: 'reddishPurple', canonical: '#CC79A7', light: '#994C78', dark: '#E395C2' },
]);

/** The 6 under-ink highlighters. */
export const HIGHLIGHTER_PALETTE: readonly HighlighterSwatch[] = swatches([
  { id: 'yellow', light: '#FCE87A', dark: '#C9A522' },
  { id: 'lavender', light: '#CBB6F7', dark: '#8E6FD4' },
  { id: 'mint', light: '#9BEAC8', dark: '#33A678' },
  { id: 'sky', light: '#9ED5FA', dark: '#398FD1' },
  { id: 'peach', light: '#FBC199', dark: '#CC7241' },
  { id: 'rose', light: '#F8B3CC', dark: '#C45881' },
]);

/** Highlighter compositing per paper tone (`tokens.md` §2.4). */
export const HIGHLIGHTER_COMPOSITE: Readonly<Record<PaperMode, HighlighterCompositeSpec>> =
  Object.freeze({
    light: Object.freeze({ blend: 'multiply', alpha: 0.48 }),
    dark: Object.freeze({ blend: 'screen', alpha: 0.42 }),
  });

/** The `ink.adaptiveRule` token values. */
export const ADAPTIVE_RULE = Object.freeze({
  colorSpace: 'oklch',
  neutralChromaCutoff: 0.035,
  whiteoutLightnessMin: 0.96,
  neutralOutMinL: 0.67,
  neutralOutMaxL: 0.96,
  chromaticOutMinL: 0.74,
  chromaticOutMaxL: 0.9,
  chromaticChromaScale: 0.9,
  minDarkContrast: 4.8,
} as const);

/** §2.5 neutral branch: `L_out = 1.07 − 0.55 · L` (before the clamp). */
export const NEUTRAL_L_INTERCEPT = 1.07;
export const NEUTRAL_L_SLOPE = 0.55;
/** §2.5 neutral branch: output chroma cap. */
export const NEUTRAL_MAX_CHROMA = 0.015;
/** §2.5 neutral branch: below this input chroma the hue is replaced by the lavender cast. */
export const NEUTRAL_HUE_CHROMA_MIN = 0.004;
/** §2.5 neutral branch: the lavender-neutral cast in degrees. */
export const NEUTRAL_CAST_HUE = 290;
/** §2.5 chromatic branch: `0.74 + 0.12 · max(0, 0.72 − L) / 0.72`. */
export const CHROMATIC_LIFT = 0.12;
export const CHROMATIC_LIFT_PIVOT = 0.72;
/** §2.5 step 5: lightness step and ceiling of the contrast loop. */
export const CONTRAST_LOOP_STEP = 0.015;
export const CONTRAST_LOOP_MAX_L = 0.96;
/** §2.5 custom highlighters: `L_out = clamp(L · 0.72, 0.50, 0.68)`. */
export const HIGHLIGHTER_L_SCALE = 0.72;
export const HIGHLIGHTER_MIN_L = 0.5;
export const HIGHLIGHTER_MAX_L = 0.68;
/** `contrast.py`'s gamut epsilon and bisection count. */
export const GAMUT_EPSILON = 1e-6;
export const GAMUT_BISECTION_STEPS = 24;
/** The default dark paper (Night Slate). */
export const DEFAULT_DARK_PAPER = '#222129';

const HEX_RE = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/;

/** Splits `#RRGGBB` or `#RRGGBBAA` (any case) into uppercase `#RRGGBB` and the alpha digits (`''` or `AA`). */
export function splitInkHex(hex: string): { readonly rgb: string; readonly alpha: string } {
  const m = HEX_RE.exec(hex);
  if (m === null) {
    throw new Error(`expected #RRGGBB or #RRGGBBAA, got ${hex}`);
  }
  return { rgb: `#${(m[1] ?? '').toUpperCase()}`, alpha: (m[2] ?? '').toUpperCase() };
}

type Rgb = readonly [number, number, number];

function hexToRgb(rgbHex: string): Rgb {
  return [
    parseInt(rgbHex.slice(1, 3), 16) / 255,
    parseInt(rgbHex.slice(3, 5), 16) / 255,
    parseInt(rgbHex.slice(5, 7), 16) / 255,
  ];
}

/** Python 3's `round` (ties to even). */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** Python's float `%` (the result takes the divisor's sign). */
export function pyMod(x: number, m: number): number {
  const r = x % m;
  if (r === 0) return m < 0 ? -0 : 0;
  return r < 0 !== m < 0 ? r + m : r;
}

function channel(v: number): string {
  const b = Math.max(0, Math.min(255, roundHalfEven(v * 255)));
  return b.toString(16).toUpperCase().padStart(2, '0');
}

function rgbToHex(rgb: Rgb): string {
  return `#${channel(rgb[0])}${channel(rgb[1])}${channel(rgb[2])}`;
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(c: number): number {
  const v = Math.max(0, Math.min(1, c));
  return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
}

/** WCAG relative luminance of `#RRGGBB`. */
export function relativeLuminance(rgbHex: string): number {
  const [r, g, b] = hexToRgb(splitInkHex(rgbHex).rgb).map(srgbToLinear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two colours (alpha ignored). */
export function contrastRatio(a: string, b: string): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

function signedCbrt(v: number): number {
  const r = Math.abs(v) ** (1 / 3);
  return v < 0 || Object.is(v, -0) ? -r : r;
}

/** `#RRGGBB` → OKLCH (L 0–1, C ≥ 0, H in [0, 360)), as `contrast.py`'s `rgb_to_oklch`. */
export function srgbToOklch(rgbHex: string): readonly [number, number, number] {
  const [r, g, b] = hexToRgb(splitInkHex(rgbHex).rgb).map(srgbToLinear) as [number, number, number];
  const l_ = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m_ = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s_ = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l = signedCbrt(l_);
  const m = signedCbrt(m_);
  const s = signedCbrt(s_);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  const H = pyMod(Math.atan2(B, A) * RAD_TO_DEG, 360);
  return [L, C, H];
}

function oklchToLinRgb(L: number, C: number, H: number): Rgb {
  const rad = H * DEG_TO_RAD;
  const a = C * Math.cos(rad);
  const b = C * Math.sin(rad);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function inGamut(c: Rgb): boolean {
  const e = GAMUT_EPSILON;
  return c[0] >= -e && c[0] <= 1 + e && c[1] >= -e && c[1] <= 1 + e && c[2] >= -e && c[2] <= 1 + e;
}

/** OKLCH → uppercase `#RRGGBB`, bisecting chroma into the sRGB gamut (L and H kept). */
export function oklchToHexClamped(L: number, C: number, H: number): string {
  let rgb = oklchToLinRgb(L, C, H);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < GAMUT_BISECTION_STEPS; i++) {
      const mid = (lo + hi) * 0.5;
      if (inGamut(oklchToLinRgb(L, mid, H))) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    rgb = oklchToLinRgb(L, lo, H);
  }
  return rgbToHex([linearToSrgb(rgb[0]), linearToSrgb(rgb[1]), linearToSrgb(rgb[2])]);
}

function withAlpha(rgbHex: string, alpha: string): string {
  return rgbHex + alpha;
}

/**
 * §2.5 without the LUT (`contrast.py`'s `adapt_custom_ink`): the white-out, neutral and
 * chromatic branches, the gamut clamp and the contrast loop against `darkPaperHex`.
 */
export function adaptCustomInk(storedHex: string, darkPaperHex = DEFAULT_DARK_PAPER): string {
  const { rgb, alpha } = splitInkHex(storedHex);
  const paper = splitInkHex(darkPaperHex).rgb;
  const R = ADAPTIVE_RULE;
  const [L, C, H] = srgbToOklch(rgb);
  let lOut: number;
  let cOut: number;
  let hOut: number;
  if (C < R.neutralChromaCutoff) {
    if (L >= R.whiteoutLightnessMin) {
      return withAlpha(paper, alpha);
    }
    lOut = Math.max(
      R.neutralOutMinL,
      Math.min(R.neutralOutMaxL, NEUTRAL_L_INTERCEPT - NEUTRAL_L_SLOPE * L),
    );
    cOut = Math.min(C, NEUTRAL_MAX_CHROMA);
    hOut = C > NEUTRAL_HUE_CHROMA_MIN ? H : NEUTRAL_CAST_HUE;
  } else {
    lOut = Math.min(
      R.chromaticOutMaxL,
      Math.max(
        L,
        R.chromaticOutMinL +
          (CHROMATIC_LIFT * Math.max(0, CHROMATIC_LIFT_PIVOT - L)) / CHROMATIC_LIFT_PIVOT,
      ),
    );
    cOut = C * R.chromaticChromaScale;
    hOut = H;
  }
  let out = oklchToHexClamped(lOut, cOut, hOut);
  while (contrastRatio(out, paper) < R.minDarkContrast && lOut < CONTRAST_LOOP_MAX_L) {
    lOut = Math.min(CONTRAST_LOOP_MAX_L, lOut + CONTRAST_LOOP_STEP);
    out = oklchToHexClamped(lOut, cOut, hOut);
  }
  return withAlpha(out, alpha);
}

const PEN_LUT: ReadonlyMap<string, string> = new Map(
  [...PEN_PALETTE, ...OKABE_ITO_PALETTE].map((s) => [s.light, s.dark]),
);
const HIGHLIGHTER_LUT: ReadonlyMap<string, string> = new Map(
  HIGHLIGHTER_PALETTE.map((s) => [s.light, s.dark]),
);

/**
 * §2.5 `resolvePenInk`: light paper returns the stored colour (uppercased); dark paper uses
 * the curated LUT (12 pens and 8 Okabe-Ito, keyed on RGB), else `adaptCustomInk`. Accepts
 * `#RRGGBB` or `#RRGGBBAA`; alpha passes through.
 */
export function resolvePenInk(
  storedHex: string,
  paperMode: PaperMode,
  darkPaperHex = DEFAULT_DARK_PAPER,
): string {
  const { rgb, alpha } = splitInkHex(storedHex);
  if (paperMode === 'light') {
    return withAlpha(rgb, alpha);
  }
  const curated = PEN_LUT.get(rgb);
  return curated !== undefined
    ? withAlpha(curated, alpha)
    : adaptCustomInk(storedHex, darkPaperHex);
}

/**
 * Highlighter colour: light paper returns the stored colour; dark paper uses the 6-entry LUT,
 * else the custom highlighter rule (`L · 0.72` clamped to 0.50–0.68, hue and chroma kept,
 * chroma gamut-clamped). Alpha passes through.
 */
export function resolveHighlighterInk(storedHex: string, paperMode: PaperMode): string {
  const { rgb, alpha } = splitInkHex(storedHex);
  if (paperMode === 'light') {
    return withAlpha(rgb, alpha);
  }
  const curated = HIGHLIGHTER_LUT.get(rgb);
  if (curated !== undefined) {
    return withAlpha(curated, alpha);
  }
  const [L, C, H] = srgbToOklch(rgb);
  const lOut = Math.max(HIGHLIGHTER_MIN_L, Math.min(HIGHLIGHTER_MAX_L, L * HIGHLIGHTER_L_SCALE));
  return withAlpha(oklchToHexClamped(lOut, C, H), alpha);
}

/** `tokens.md` §2.1's `resolveInkColor`: dispatches on the role (light paper: identity). */
export function resolveInkColor(
  storedHex: string,
  paperMode: PaperMode,
  role: InkRole,
  darkPaperHex = DEFAULT_DARK_PAPER,
): string {
  return role === 'highlighter'
    ? resolveHighlighterInk(storedHex, paperMode)
    : resolvePenInk(storedHex, paperMode, darkPaperHex);
}

/** The blend and alpha a highlighter layer uses on a paper tone. */
export function highlighterComposite(tone: PaperMode): HighlighterCompositeSpec {
  return HIGHLIGHTER_COMPOSITE[tone];
}
