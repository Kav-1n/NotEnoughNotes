/**
 * Single source-of-truth list of npm packages excluded from NotEnoughNotes (ADR-0005 §1 & §10).
 * Shared by both `scripts/eslint-plugin-nen/index.js` and `scripts/check-deps.ts`.
 */
export const EXCLUDED_EXACT_PACKAGES = new Set([
  'mupdf',
  'tldraw',
  'texify',
  'myscript',
  'lamejs',
  'waveform-data',
  'lunr',
  '@huggingface/transformers',
  'y-prosemirror',
  'y-indexeddb',
  '@tiptap/react',
  '@tiptap/extension-collaboration',
  'happy-dom',
  'eslint-plugin-jsx-a11y',
  '@types/rbush',
]);

export const EXCLUDED_SCOPED_PREFIXES = ['@tldraw/'];

/**
 * Returns `true` if `pkgName` (a bare package name such as `lamejs`, `@tiptap/react`, or `@tldraw/editor`)
 * is banned by ADR-0005 §1 / §10.
 * @param {string} pkgName
 * @returns {boolean}
 */
export function isExcludedPackage(pkgName) {
  if (EXCLUDED_EXACT_PACKAGES.has(pkgName)) {
    return true;
  }
  return EXCLUDED_SCOPED_PREFIXES.some((prefix) => pkgName.startsWith(prefix));
}
