/**
 * Fonts in the export worker (B7 item 9, ADR-0005 §3): the note fonts' WOFF files (`fontFiles.ts` says why not
 * WOFF2), parsed once for coverage checks and embedded as subsets only when a run uses them. Worker code.
 *
 * `@pdf-lib/fontkit` 1.1.1 subsets cannot be written by `@cantoo/pdf-lib` 2.11.1 as they come: the subset has an
 * `encode` method, so pdf-lib calls `subset.encode()` without the stream it expects and fontkit throws (`Cannot read
 * properties of undefined (reading 'pos')`). `subsetSafeFontkit` hides `encode` and leaves pdf-lib on the
 * `encodeStream` path, which keeps the source outlines and gives the same bytes every time.
 */
import fontkit from '@pdf-lib/fontkit';
import type { PDFDocument, PDFFont } from '@cantoo/pdf-lib';

type PdfLibFontkit = Parameters<PDFDocument['registerFontkit']>[0];
type FontkitFont = ReturnType<typeof fontkit.create>;

/** The fontkit pdf-lib registers: subsets expose `includeGlyph`, `cff` and `encodeStream` only. */
export const subsetSafeFontkit: PdfLibFontkit = {
  create(data: Uint8Array, postscriptName?: string) {
    const font = fontkit.create(data, postscriptName);
    const createSubset = font.createSubset.bind(font);
    font.createSubset = () => {
      const subset = createSubset();
      const safe = {
        includeGlyph: (glyph: Parameters<typeof subset.includeGlyph>[0]) =>
          subset.includeGlyph(glyph),
        get cff(): unknown {
          return (subset as unknown as { readonly cff?: unknown }).cff;
        },
        encodeStream: () => subset.encodeStream(),
      };
      return safe;
    };
    return font;
  },
};

/** Codepoints that need no glyph (controls and line breaks; spaces are drawn). */
function needsGlyph(cp: number): boolean {
  return cp >= 0x20 && cp !== 0x7f && !(cp >= 0x80 && cp < 0xa0) && cp !== 0x2028 && cp !== 0x2029;
}

/** The drawable text of a run (controls and line separators dropped). */
export function drawableText(text: string): string {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp === 0x09) out += ' ';
    else if (needsGlyph(cp)) out += ch;
  }
  return out;
}

export interface ExportFont {
  /** True when the font has a glyph for every drawable character of `text`. */
  covers(text: string): boolean;
  /** The embedded subset, created on first use. */
  embed(): Promise<PDFFont>;
}

/** Fonts by key for one document; a font whose bytes do not parse is treated as absent. */
export class ExportFonts {
  private readonly doc: PDFDocument;
  private readonly bytes: ReadonlyMap<string, Uint8Array>;
  private readonly parsed = new Map<string, FontkitFont | null>();
  private readonly embedded = new Map<string, Promise<PDFFont>>();

  constructor(doc: PDFDocument, bytes: ReadonlyMap<string, Uint8Array>) {
    this.doc = doc;
    this.bytes = bytes;
  }

  get(key: string): ExportFont | null {
    const font = this.parse(key);
    if (font === null) return null;
    return {
      covers: (text) => {
        for (const ch of text) {
          const cp = ch.codePointAt(0) ?? 0;
          if (needsGlyph(cp) && !font.hasGlyphForCodePoint(cp)) return false;
        }
        return true;
      },
      embed: () => {
        let pending = this.embedded.get(key);
        if (pending === undefined) {
          pending = this.doc.embedFont(this.bytes.get(key) ?? new Uint8Array(), { subset: true });
          this.embedded.set(key, pending);
        }
        return pending;
      },
    };
  }

  private parse(key: string): FontkitFont | null {
    const cached = this.parsed.get(key);
    if (cached !== undefined) return cached;
    const bytes = this.bytes.get(key);
    let font: FontkitFont | null = null;
    if (bytes !== undefined) {
      try {
        font = fontkit.create(bytes);
      } catch {
        font = null;
      }
    }
    this.parsed.set(key, font);
    return font;
  }
}
