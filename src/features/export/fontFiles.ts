/**
 * Font files for the export (B7 item 9, ADR-0005 §3): B5's four faces, keyed by B5's `fontFileKey` (the WOFF2 file
 * the app shows), with the bytes taken from the same face's fontsource WOFF (1.0) file. `@pdf-lib/fontkit` 1.1.1
 * subsets of WOFF2 fonts keep no outlines (their glyphs come out empty, and composite glyphs such as "i" throw), while
 * its WOFF subsets match the source outlines. Each file is a lazy `?inline` chunk: the service worker precaches
 * JavaScript but not `.woff`, so exports work offline, and a file loads only when an export needs it. Main thread.
 * Licences: Inter, Newsreader, JetBrains Mono and Patrick Hand are SIL Open Font License 1.1 (fontsource 5.3.1).
 */
import { fontFileKey, type NoteFace } from '@/features/text';

type InlineFont = () => Promise<{ readonly default: string }>;

/** The WOFF data URI loader of every font file the export can embed, by `fontFileKey`. */
export const FONT_FILE_LOADERS: Readonly<Record<string, InlineFont>> = Object.freeze({
  '@fontsource/inter/files/inter-latin-400-normal.woff2': () =>
    import('@fontsource/inter/files/inter-latin-400-normal.woff?inline'),
  '@fontsource/inter/files/inter-latin-400-italic.woff2': () =>
    import('@fontsource/inter/files/inter-latin-400-italic.woff?inline'),
  '@fontsource/inter/files/inter-latin-700-normal.woff2': () =>
    import('@fontsource/inter/files/inter-latin-700-normal.woff?inline'),
  '@fontsource/inter/files/inter-latin-700-italic.woff2': () =>
    import('@fontsource/inter/files/inter-latin-700-italic.woff?inline'),
  '@fontsource/newsreader/files/newsreader-latin-400-normal.woff2': () =>
    import('@fontsource/newsreader/files/newsreader-latin-400-normal.woff?inline'),
  '@fontsource/newsreader/files/newsreader-latin-400-italic.woff2': () =>
    import('@fontsource/newsreader/files/newsreader-latin-400-italic.woff?inline'),
  '@fontsource/newsreader/files/newsreader-latin-700-normal.woff2': () =>
    import('@fontsource/newsreader/files/newsreader-latin-700-normal.woff?inline'),
  '@fontsource/newsreader/files/newsreader-latin-700-italic.woff2': () =>
    import('@fontsource/newsreader/files/newsreader-latin-700-italic.woff?inline'),
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2': () =>
    import('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff?inline'),
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-italic.woff2': () =>
    import('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-italic.woff?inline'),
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2': () =>
    import('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff?inline'),
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-italic.woff2': () =>
    import('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-italic.woff?inline'),
  '@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2': () =>
    import('@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff?inline'),
});

/** The bytes of a `data:` URI (base64 or percent-encoded). */
export function dataUriBytes(uri: string): ArrayBuffer {
  const comma = uri.indexOf(',');
  if (!uri.startsWith('data:') || comma < 0) throw new Error('not a data URI');
  const meta = uri.slice(5, comma);
  const body = uri.slice(comma + 1);
  if (meta.endsWith(';base64')) {
    const binary = atob(body);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out.buffer;
  }
  // Percent-encoded: each `%XX` is one byte, any other character is its UTF-8 bytes.
  const encoder = new TextEncoder();
  const bytes: number[] = [];
  for (let i = 0; i < body.length;) {
    const hex = body.slice(i + 1, i + 3);
    if (body[i] === '%' && /^[0-9a-f]{2}$/i.test(hex)) {
      bytes.push(Number.parseInt(hex, 16));
      i += 3;
      continue;
    }
    const char = String.fromCodePoint(body.codePointAt(i) ?? 0);
    bytes.push(...encoder.encode(char));
    i += char.length;
  }
  return new Uint8Array(bytes).buffer;
}

/** Loads the bytes of the font file a `fontFileKey` names; null when the key is unknown. */
export type FontFetch = (key: string) => Promise<ArrayBuffer> | null;

/** CSS families of the faces as the app loads them (B5's `FACE_FONT`), for canvas rasters of uncovered runs. */
const CSS_FAMILY: Readonly<Record<string, string>> = Object.freeze({
  inter: "'Inter Variable', 'Inter', sans-serif",
  newsreader: "'Newsreader Variable', 'Newsreader', serif",
  'jetbrains-mono': "'JetBrains Mono Variable', 'JetBrains Mono', monospace",
  'patrick-hand': "'Patrick Hand', cursive",
});

const KEY_RE = /^@fontsource\/([a-z-]+)\/files\/[a-z-]+-latin-(400|700)-(normal|italic)\.woff2$/;

/** The canvas `font` shorthand for a run of `fontKey` at `sizePx` (sans-serif for an unknown key). */
export function cssFontOf(fontKey: string, sizePx: number): string {
  const m = KEY_RE.exec(fontKey);
  const family = (m?.[1] !== undefined ? CSS_FAMILY[m[1]] : undefined) ?? 'sans-serif';
  const weight = m?.[2] ?? '400';
  const style = m?.[3] === 'italic' ? 'italic ' : '';
  return `${style}${weight} ${String(Math.max(1, sizePx))}px ${family}`;
}

const defaultFetch: FontFetch = (key) => {
  const loader = FONT_FILE_LOADERS[key];
  return loader === undefined ? null : loader().then((mod) => dataUriBytes(mod.default));
};

export interface FontFiles {
  /** A fresh copy of the file's bytes (plans transfer their buffers); null when the key is unknown or unreachable. */
  bytes(key: string): Promise<Uint8Array<ArrayBuffer> | null>;
  /** B5's `ExportEnv.fontBytes`. Rejects when the file is unreachable. */
  faceBytes(face: string, weight: number, style: 'normal' | 'italic'): Promise<ArrayBuffer>;
}

function asFace(face: string): NoteFace {
  return face === 'newsreader' || face === 'jetbrains-mono' || face === 'patrick-hand'
    ? face
    : 'inter';
}

/** A session cache of font file bytes (`fetchFont` is a test seam). */
export function createFontFiles(fetchFont: FontFetch = defaultFetch): FontFiles {
  const cache = new Map<string, Promise<ArrayBuffer>>();
  function load(key: string): Promise<ArrayBuffer> | null {
    let pending = cache.get(key);
    if (pending === undefined) {
      const loaded = fetchFont(key);
      if (loaded === null) return null;
      pending = loaded;
      cache.set(key, pending);
      // A failed load is retried by the next export.
      pending.catch(() => cache.delete(key));
    }
    return pending;
  }
  return {
    async bytes(key) {
      const pending = load(key);
      if (pending === null) return null;
      try {
        return new Uint8Array((await pending).slice(0));
      } catch {
        return null;
      }
    },
    async faceBytes(face, weight, style) {
      const key = fontFileKey(asFace(face), weight >= 600 ? 700 : 400, style);
      const pending = load(key);
      if (pending === null) throw new Error(`no font file for ${key}`);
      return (await pending).slice(0);
    },
  };
}
