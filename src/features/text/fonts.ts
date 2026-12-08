import type { NoteFace } from './style';

const PKG: Readonly<Record<NoteFace, string>> = {
  inter: 'inter',
  newsreader: 'newsreader',
  'jetbrains-mono': 'jetbrains-mono',
  'patrick-hand': 'patrick-hand',
};

/** Normalises to the static fontsource file B7 imports through `?url` (Patrick Hand ships 400 normal only). */
export function fontFileKey(face: NoteFace, weight: 400 | 700, style: 'normal' | 'italic'): string {
  const pkg = PKG[face];
  const w = face === 'patrick-hand' ? 400 : weight;
  const s = face === 'patrick-hand' ? 'normal' : style;
  return `@fontsource/${pkg}/files/${pkg}-latin-${String(w)}-${s}.woff2`;
}
