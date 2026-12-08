/** Box style (`TextItemRecord.style`, ADR-0003 §2). Parsing never throws; writes spread the raw object (D3). */
export type NoteFace = 'inter' | 'newsreader' | 'jetbrains-mono' | 'patrick-hand';
export const NOTE_FACES: readonly NoteFace[] = [
  'inter',
  'newsreader',
  'jetbrains-mono',
  'patrick-hand',
];

export interface TextBoxStyle {
  readonly v: 1;
  readonly face: NoteFace;
  /** Base size in pt. */
  readonly size: number;
  /** Stored (light paper) hex. */
  readonly color: string;
}

export const MIN_SIZE_PT = 12;
export const MAX_SIZE_PT = 36;
/** Fallback per item 16: Inter, 17 pt, PEN_PALETTE obsidian (light hex). */
export const DEFAULT_TEXT_STYLE: TextBoxStyle = { v: 1, face: 'inter', size: 17, color: '#191820' };

export const FACE_VAR: Readonly<Record<NoteFace, string>> = {
  inter: 'var(--font-note-sans)',
  newsreader: 'var(--font-note-serif)',
  'jetbrains-mono': 'var(--font-note-mono)',
  'patrick-hand': 'var(--font-note-hand)',
};

/**
 * The concrete `@font-face` family per face, for `document.fonts.load()` (it resolves no `var(...)`). A test checks
 * each against `src/design/fonts.css` and the first family of its `--font-note-*` token.
 */
export const FACE_FONT: Readonly<Record<NoteFace, string>> = {
  inter: "'Inter Variable'",
  newsreader: "'Newsreader Variable'",
  'jetbrains-mono': "'JetBrains Mono Variable'",
  'patrick-hand': "'Patrick Hand'",
};

const HEX = /^#[0-9a-fA-F]{6}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function isNoteFace(v: unknown): v is NoteFace {
  return typeof v === 'string' && (NOTE_FACES as readonly string[]).includes(v);
}

export function clampSize(n: number): number {
  return Math.min(MAX_SIZE_PT, Math.max(MIN_SIZE_PT, n));
}

export interface ParsedTextStyle {
  readonly style: TextBoxStyle;
  /** A stored `v` above 1: written by a newer app; the box is static only (item 6). */
  readonly locked: boolean;
}

export function parseTextStyle(
  raw: unknown,
  fallback: TextBoxStyle = DEFAULT_TEXT_STYLE,
): ParsedTextStyle {
  if (!isRecord(raw)) return { style: fallback, locked: false };
  const v = raw.v;
  const locked = typeof v === 'number' && Number.isFinite(v) && v > 1;
  const size =
    typeof raw.size === 'number' && Number.isFinite(raw.size) ? clampSize(raw.size) : fallback.size;
  const color =
    typeof raw.color === 'string' && HEX.test(raw.color) ? raw.color.toUpperCase() : fallback.color;
  return {
    style: { v: 1, face: isNoteFace(raw.face) ? raw.face : fallback.face, size, color },
    locked,
  };
}

/** Pref `textDefaults` (JSON LWW, `unknown`): same shape; never throws. */
export function parseTextDefaults(raw: unknown): TextBoxStyle {
  return parseTextStyle(raw, DEFAULT_TEXT_STYLE).style;
}

/** D3: spread the raw stored object; replace only a non-object value with a full style. */
export function writeTextStyle(
  raw: unknown,
  patch: Partial<Omit<TextBoxStyle, 'v'>>,
): Record<string, unknown> {
  if (!isRecord(raw)) return { ...DEFAULT_TEXT_STYLE, ...patch };
  return { ...raw, ...patch };
}
