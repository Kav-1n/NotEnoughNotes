/**
 * Export file names (B7 item 9): `<notebook title> – <yyyy-mm-dd>.pdf`, sanitised so every platform accepts them: no
 * path separators, reserved characters or control characters, no leading or trailing dots or spaces, at most
 * `MAX_TITLE_CHARS` characters of title. Pure.
 */

/** Longest title kept in a file name, in code points. */
export const MAX_TITLE_CHARS = 100;

/** Path separators and the characters Windows, macOS and iOS reserve in names. */
const RESERVED = new Set(['/', '\\', ':', '*', '?', '"', '<', '>', '|']);

/** Controls (C0, DEL, C1), line and paragraph separators, bidi marks and overrides, and the reserved characters. */
function isForbidden(char: string): boolean {
  const cp = char.codePointAt(0) ?? 0;
  return (
    cp <= 0x1f ||
    (cp >= 0x7f && cp <= 0x9f) ||
    cp === 0x2028 ||
    cp === 0x2029 ||
    cp === 0x200e ||
    cp === 0x200f ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2066 && cp <= 0x2069) ||
    RESERVED.has(char)
  );
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** The local calendar date of `ms` as `yyyy-mm-dd`. */
export function isoDay(ms: number): string {
  const d = new Date(Number.isFinite(ms) ? ms : 0);
  return `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** `title` made safe for a file name; `fallback` when nothing printable is left. */
export function sanitizeTitle(title: string, fallback: string): string {
  const cleaned = Array.from(title.normalize('NFC'), (char) => (isForbidden(char) ? ' ' : char))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const chars = Array.from(cleaned);
  const short =
    chars.length > MAX_TITLE_CHARS
      ? chars
          .slice(0, MAX_TITLE_CHARS)
          .join('')
          .replace(/[.\s]+$/, '')
      : cleaned;
  return short === '' ? fallback : short;
}

/** `<title> – <yyyy-mm-dd>.<ext>`. */
export function exportFileName(
  title: string,
  dateMs: number,
  fallback: string,
  ext: 'pdf' | 'nen' | 'svg' | 'png' = 'pdf',
): string {
  return `${sanitizeTitle(title, sanitizeTitle(fallback, 'Notebook'))} – ${isoDay(dateMs)}.${ext}`;
}
