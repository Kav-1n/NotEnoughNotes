/**
 * Font files for the export (B7 item 9, ADR-0005 §3): the static fontsource WOFF2 files of B5's four faces, keyed by
 * B5's `fontFileKey`. Vite turns each `?url` import into a hashed asset URL that the service worker precaches, so
 * exports work offline; the bytes are fetched on the first export and cached for the session. Main thread.
 * Licences: Inter, Newsreader, JetBrains Mono and Patrick Hand are SIL Open Font License 1.1 (fontsource 5.3.1).
 */
import interItalic400 from '@fontsource/inter/files/inter-latin-400-italic.woff2?url';
import interNormal400 from '@fontsource/inter/files/inter-latin-400-normal.woff2?url';
import interItalic700 from '@fontsource/inter/files/inter-latin-700-italic.woff2?url';
import interNormal700 from '@fontsource/inter/files/inter-latin-700-normal.woff2?url';
import monoItalic400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-italic.woff2?url';
import monoNormal400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url';
import monoItalic700 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-italic.woff2?url';
import monoNormal700 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2?url';
import serifItalic400 from '@fontsource/newsreader/files/newsreader-latin-400-italic.woff2?url';
import serifNormal400 from '@fontsource/newsreader/files/newsreader-latin-400-normal.woff2?url';
import serifItalic700 from '@fontsource/newsreader/files/newsreader-latin-700-italic.woff2?url';
import serifNormal700 from '@fontsource/newsreader/files/newsreader-latin-700-normal.woff2?url';
import handNormal400 from '@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2?url';
import { fontFileKey, type NoteFace } from '@/features/text';

/** Asset URL of every font file the export can embed, by `fontFileKey`. */
export const FONT_FILE_URLS: Readonly<Record<string, string>> = Object.freeze({
  '@fontsource/inter/files/inter-latin-400-normal.woff2': interNormal400,
  '@fontsource/inter/files/inter-latin-400-italic.woff2': interItalic400,
  '@fontsource/inter/files/inter-latin-700-normal.woff2': interNormal700,
  '@fontsource/inter/files/inter-latin-700-italic.woff2': interItalic700,
  '@fontsource/newsreader/files/newsreader-latin-400-normal.woff2': serifNormal400,
  '@fontsource/newsreader/files/newsreader-latin-400-italic.woff2': serifItalic400,
  '@fontsource/newsreader/files/newsreader-latin-700-normal.woff2': serifNormal700,
  '@fontsource/newsreader/files/newsreader-latin-700-italic.woff2': serifItalic700,
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2': monoNormal400,
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-italic.woff2': monoItalic400,
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2': monoNormal700,
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-italic.woff2': monoItalic700,
  '@fontsource/patrick-hand/files/patrick-hand-latin-400-normal.woff2': handNormal400,
});

export type FontFetch = (url: string) => Promise<ArrayBuffer>;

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

const defaultFetch: FontFetch = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`font ${url}: HTTP ${String(res.status)}`);
  return res.arrayBuffer();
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
    const url = FONT_FILE_URLS[key];
    if (url === undefined) return null;
    let pending = cache.get(key);
    if (pending === undefined) {
      pending = fetchFont(url);
      cache.set(key, pending);
      // A failed fetch is retried by the next export.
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
