/**
 * Splits a measured run's text over its line boxes (B7 item 9): B5 measures one box per line fragment of a run, not
 * the text in each, so the exporter refills the boxes greedily by advance width, breaking after whitespace where it
 * can and inside a word where it must; the last box takes the rest. Shared by the worker and the main-thread raster
 * fallback, so both place the same characters in the same box. Pure.
 */

/** Width slack per box, in pt (sub-pixel layout and kerning differences). */
export const BOX_SLACK_PT = 0.75;

/** `measure(s)` gives the advance width of `s` in pt. Returns one string per box. */
export function splitRunText(
  text: string,
  widths: readonly number[],
  measure: (s: string) => number,
): string[] {
  if (widths.length <= 1) return [text];
  const chars = Array.from(text);
  const out: string[] = [];
  let at = 0;
  for (let b = 0; b < widths.length; b++) {
    if (b === widths.length - 1) {
      out.push(chars.slice(at).join(''));
      break;
    }
    const limit = (widths[b] ?? 0) + BOX_SLACK_PT;
    let end = at;
    let lastBreak = -1;
    while (end < chars.length) {
      const next = chars.slice(at, end + 1).join('');
      // Trailing whitespace never pushes a line over (browsers hang it).
      if (measure(next.trimEnd()) > limit && end > at) break;
      if (/\s/.test(chars[end] ?? '')) lastBreak = end + 1;
      end++;
    }
    if (end < chars.length && lastBreak > at) end = lastBreak;
    out.push(chars.slice(at, end).join(''));
    at = end;
  }
  return out;
}
