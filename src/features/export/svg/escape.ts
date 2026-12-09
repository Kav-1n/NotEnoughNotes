/**
 * Safe text and `data:` URIs for the SVG writer (C2 deliverable 7, S1 §4). Every string from a notebook goes through
 * `escapeXml`; every embedded file goes through `dataUri`, which only writes the image and font types the export
 * carries. Worker code: no DOM.
 */

// XML 1.0 forbids these code points anywhere in a document (TAB, LF and CR stay).
// eslint-disable-next-line no-control-regex -- the pattern exists to strip control characters XML forbids
const XML_ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
const ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** `value` without XML-illegal characters and with `& < > " '` escaped: safe in text and quoted attributes. */
export function escapeXml(value: string): string {
  return value.replace(XML_ILLEGAL, '').replace(/[&<>"']/g, (c) => ENTITIES[c] ?? '');
}

/** The only types an export embeds; anything else, HTML and SVG documents included, is refused. */
const DATA_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'font/woff',
  'font/woff2',
  'font/ttf',
  'font/otf',
]);

export function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** A base64 `data:` URI of an allowed type; throws for any other type. */
export function dataUri(type: string, bytes: Uint8Array): string {
  if (!DATA_TYPES.has(type)) throw new Error(`The SVG export does not embed ${type}`);
  return `data:${type};base64,${base64(bytes)}`;
}
