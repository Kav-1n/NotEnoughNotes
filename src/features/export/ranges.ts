/**
 * Custom page ranges of the export sheet (B7 item 10, `09-export.md` §4): lists such as `1–3, 5` of 1-based page
 * numbers. Hyphens and en, em or figure dashes all mark a span; commas, semicolons or spaces separate parts; a reversed
 * span (`5-3`) counts as written the other way round. Pure; never throws.
 */

const SPAN = /^(\d+)\s*[-‐‑‒–—−]\s*(\d+)$/;
const SINGLE = /^\d+$/;
/** Longest input parsed (a range field never needs more). */
export const MAX_RANGE_INPUT = 1000;

function page(digits: string, max: number): number | null {
  if (digits.length > 9) return null;
  const n = Number(digits);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null;
}

/**
 * The sorted, unique pages `text` names out of `1..max`, or null when it names none or any part is malformed or out of
 * range.
 */
export function parseRange(text: string, max: number): number[] | null {
  if (!Number.isInteger(max) || max < 1 || text.length > MAX_RANGE_INPUT) return null;
  // Spaces around a dash belong to the span; other runs of spaces separate parts.
  const normalised = text.trim().replace(/\s*([-‐‑‒–—−])\s*/g, '$1');
  const parts = normalised.split(/[\s,;]+/).filter((p) => p !== '');
  if (parts.length === 0) return null;
  const pages = new Set<number>();
  for (const part of parts) {
    const span = SPAN.exec(part);
    if (span !== null) {
      const a = page(span[1] ?? '', max);
      const b = page(span[2] ?? '', max);
      if (a === null || b === null) return null;
      for (let n = Math.min(a, b); n <= Math.max(a, b); n++) pages.add(n);
      continue;
    }
    if (!SINGLE.test(part)) return null;
    const n = page(part, max);
    if (n === null) return null;
    pages.add(n);
  }
  return [...pages].sort((x, y) => x - y);
}

/** `[1, 2, 3, 5]` → `1–3, 5` (en dashes; the inverse of `parseRange` for sorted, unique pages). */
export function formatRange(pages: readonly number[]): string {
  const sorted = [...new Set(pages)].filter((n) => Number.isInteger(n)).sort((a, b) => a - b);
  const out: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    const start = sorted[i] ?? 0;
    let end = start;
    while (sorted[i + 1] === end + 1) {
      end++;
      i++;
    }
    out.push(start === end ? String(start) : `${String(start)}–${String(end)}`);
    i++;
  }
  return out.join(', ');
}
