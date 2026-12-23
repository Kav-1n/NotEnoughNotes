/**
 * Text processing shared by indexing, queries, snippets and find highlights (ADR-0005 §5, B10 item 2).
 * Pure: no DOM, no storage. Safe in the `search` worker, the in-process fallback and the main thread.
 */
import { SNIPPET_WIDTH } from './constants';
import type { TextRange } from './types';

/** Letters and numbers: the fallback word pattern and the re-split after normalisation. */
const WORD_RE = /[\p{L}\p{N}]+/gu;
/**
 * The words of text outside the dictionary scripts: runs of what UAX #29 keeps inside a word (alphabetic characters,
 * which include letters, letter numbers, circled letters and many marks; decimal digits; combining marks). Other
 * numbers (`²`, `½`, `①`) stand alone and are not word-like, as with `Intl.Segmenter`.
 */
const RUN_RE = /[\p{Alphabetic}\p{Nd}\p{M}]+/gu;
/**
 * Scripts whose words `Intl.Segmenter` (ICU) finds with a dictionary or breaks apart from neighbouring letters:
 * ideographs (Chinese, Tangut, Nushu, Khitan), kana, Hangul, Thai, Lao, Khmer and Burmese, by script extension so
 * that the prolonged sound mark and CJK punctuation count, plus the CJK symbol, enclosed and compatibility blocks
 * whose NFKD yields such letters. Text holding any of them takes the Segmenter path; other text splits into
 * `RUN_RE` runs, which yields the same terms (ICU never breaks inside such a run) several times faster.
 */
const DICTIONARY_RE =
  /[\p{Ideographic}\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}\u3000-\u303f\u3190-\u319f\u3200-\u33ff\u{1f200}-\u{1f2ff}]/u;
const MARKS_RE = /\p{M}+/gu;
/**
 * ICU reports a word that ends in joining punctuation followed by combining marks or format characters (`a_\u0301`,
 * Hebrew `ו'\u0301`) as not word-like, although `a_` and `a_\u0301b` are words. A segment that ends in punctuation and
 * such marks therefore still yields its letters, as the `RUN_RE` path gives them, so a stray mark never drops a word;
 * punctuation alone yields no terms either way.
 */
const TRAILING_MARKS_RE = /[^\p{L}\p{N}\p{M}\p{Cf}][\p{M}\p{Cf}]+$/u;
const FINAL_SIGMA_RE = /ς/gu;
// eslint-disable-next-line no-control-regex -- ASCII range test, not a control-character match
const NON_ASCII_RE = /[^\u0000-\u007f]/u;

interface WordSegment {
  readonly segment: string;
  readonly index: number;
  readonly isWordLike?: boolean | undefined;
}

interface WordSegmenter {
  segment(input: string): Iterable<WordSegment>;
}

let cachedSegmenter: WordSegmenter | null | undefined;
let segmenterOverride: WordSegmenter | null | undefined;

function segmenter(): WordSegmenter | null {
  if (segmenterOverride !== undefined) return segmenterOverride;
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  try {
    cachedSegmenter =
      typeof Intl === 'object' && typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter(undefined, { granularity: 'word' })
        : null;
  } catch {
    cachedSegmenter = null;
  }
  return cachedSegmenter;
}

/**
 * Test seam: `null` forces the regex fallback (an engine without `Intl.Segmenter`), `undefined` restores the default.
 */
export function setSegmenterForTests(value: WordSegmenter | null | undefined): void {
  aloneCache.clear();
  segmenterOverride = value;
}

/**
 * NFKD, combining marks removed, lower case (a second pass keeps it idempotent for case maps that add marks), final
 * sigma folded to sigma: lower-casing picks `ς` from context, which a word split at an apostrophe would change.
 */
export function normalizeWord(word: string): string {
  const once = word.normalize('NFKD').replace(MARKS_RE, '').toLowerCase();
  if (!NON_ASCII_RE.test(once)) return once;
  return once.normalize('NFKD').replace(MARKS_RE, '').replace(FINAL_SIGMA_RE, 'σ');
}

/** A word of the source text with its UTF-16 offsets and its normalised terms. */
export interface SourceWord {
  readonly start: number;
  readonly end: number;
  readonly terms: readonly string[];
}

/** Receives each word in order; returning `false` stops the walk. */
type WordVisitor = (start: number, end: number, terms: readonly string[]) => boolean;

function isAscii(run: string): boolean {
  for (let i = 0; i < run.length; i++) {
    if (run.charCodeAt(i) > 0x7f) return false;
  }
  return true;
}

/**
 * Walks the words of `text` with their offsets and the terms each yields after normalisation, which re-splits a word
 * at whatever is not a letter or number (the segment `can't` yields `can`, `t`). Text outside the dictionary scripts
 * splits into `RUN_RE` runs (an ASCII run is its own lower-case term); other text into `Intl.Segmenter` word-like
 * segments (else `/[\p{L}\p{N}]+/gu`).
 */
function forEachWord(text: string, visit: WordVisitor): void {
  if (!DICTIONARY_RE.test(text)) {
    for (const match of text.matchAll(RUN_RE)) {
      const run = match[0];
      const terms = isAscii(run) ? [run.toLowerCase()] : termsOf(run);
      if (terms.length > 0 && !visit(match.index, match.index + run.length, terms)) return;
    }
    return;
  }
  const seg = segmenter();
  if (seg !== null) {
    for (const part of seg.segment(text)) {
      if (part.isWordLike === false && !TRAILING_MARKS_RE.test(part.segment)) continue;
      const terms = aloneTerms(seg, termsOf(part.segment));
      if (terms.length > 0 && !visit(part.index, part.index + part.segment.length, terms)) return;
    }
    return;
  }
  for (const match of text.matchAll(WORD_RE)) {
    const terms = termsOf(match[0]);
    if (terms.length > 0 && !visit(match.index, match.index + match[0].length, terms)) return;
  }
}

/** The words of `text` with their UTF-16 offsets and terms (see `forEachWord`). */
export function sourceWords(text: string): SourceWord[] {
  const words: SourceWord[] = [];
  forEachWord(text, (start, end, terms) => {
    words.push({ start, end, terms });
    return true;
  });
  return words;
}

/**
 * The terms of a word after normalisation. Normalisation can make text the segmenter splits (`㌥` becomes `テシ`, which
 * ICU's dictionary cuts into `テ` and `シ`), so a word that normalisation changed and that now holds a dictionary
 * script is segmented again, until each part segments to itself: `processText` stays idempotent. A word that
 * normalisation leaves alone keeps the segmenter's own cut.
 */
function termsOf(segment: string): string[] {
  const normalized = normalizeWord(segment);
  const terms: string[] = [];
  if (normalized !== segment && DICTIONARY_RE.test(normalized)) {
    const seg = segmenter();
    if (seg !== null) {
      resplit(seg, normalized, terms);
      return terms;
    }
  }
  for (const match of normalized.matchAll(WORD_RE)) terms.push(match[0]);
  return terms;
}

/** Terms already checked by `aloneTerms` (cleared when full; the answer depends on the segmenter, so it is cleared with it). */
const aloneCache = new Map<string, boolean>();
const ALONE_CACHE_MAX = 4096;

/**
 * Drops a term that the segmenter does not call a word when it stands alone. In context ICU keeps an iteration mark
 * (`々`, `〻`) as a word-like segment beside ideographs, but `processText` meets the term alone, where it is not
 * word-like and would vanish: keeping it would break idempotence.
 */
function aloneTerms(seg: WordSegmenter, terms: string[]): string[] {
  return terms.filter((term) => {
    let alone = aloneCache.get(term);
    if (alone === undefined) {
      alone = false;
      for (const part of seg.segment(term)) {
        if (part.isWordLike !== false || TRAILING_MARKS_RE.test(part.segment)) alone = true;
      }
      if (aloneCache.size >= ALONE_CACHE_MAX) aloneCache.clear();
      aloneCache.set(term, alone);
    }
    return alone;
  });
}

/** Pushes the terms of `word` (already normalised), cutting it where the segmenter does, recursively. */
function resplit(seg: WordSegmenter, word: string, terms: string[]): void {
  const parts: string[] = [];
  for (const part of seg.segment(word)) {
    if (part.isWordLike === false && !TRAILING_MARKS_RE.test(part.segment)) continue;
    parts.push(part.segment);
  }
  for (const part of parts) {
    const normalized = normalizeWord(part);
    if (parts.length > 1 && normalized.length < word.length) resplit(seg, normalized, terms);
    else for (const match of normalized.matchAll(WORD_RE)) terms.push(match[0]);
  }
}

function yieldsAny(wordTerms: readonly string[], terms: ReadonlySet<string>): boolean {
  for (const term of wordTerms) {
    if (terms.has(term)) return true;
  }
  return false;
}

/**
 * The one tokenizer for indexing and queries: word-like segments, NFKD, marks removed, lower case. Total (never
 * throws) and idempotent: `processText(processText(s).join(' '))` equals `processText(s)`.
 */
export function processText(text: string): string[] {
  const out: string[] = [];
  forEachWord(text, (_start, _end, terms) => {
    for (const term of terms) out.push(term);
    return true;
  });
  return out;
}

/** Characters of context a snippet keeps around its first match (recorded in docs/notes/B10.md). */
export { SNIPPET_WIDTH };
const ELLIPSIS = '…';

/** Ranges of `text` whose words yield a term in `terms`, in order. */
export function matchRanges(text: string, terms: ReadonlySet<string>): TextRange[] {
  const ranges: TextRange[] = [];
  if (terms.size === 0 || text.length === 0) return ranges;
  forEachWord(text, (start, end, wordTerms) => {
    if (yieldsAny(wordTerms, terms)) ranges.push({ start, end });
    return true;
  });
  return ranges;
}

/** Where a snippet of `width` characters starts so that it shows the match at `matchStart`. */
function snippetStart(text: string, matchStart: number, width: number): number {
  if (text.length <= width) return 0;
  const lead = Math.floor(width / 3);
  let start = Math.max(0, Math.min(matchStart - lead, text.length - width));
  // Start at a word boundary when one is near.
  if (start > 0) {
    const space = text.lastIndexOf(' ', start);
    if (space >= 0 && start - space < 12) start = space + 1;
  }
  return start;
}

/**
 * A single-line snippet of `text` around its first match: at most `width` characters of source text (plus ellipses),
 * whitespace collapsed, with the match ranges re-based on the snippet. Every returned range lies inside the snippet.
 * The word walk stops at the end of the snippet: a query builds a snippet for every hit it returns.
 */
export function makeSnippet(
  text: string,
  terms: ReadonlySet<string>,
  width: number = SNIPPET_WIDTH,
): { readonly snippet: string; readonly ranges: readonly TextRange[] } {
  const ranges: TextRange[] = [];
  let start = 0;
  let end = Math.min(text.length, width);
  if (terms.size > 0 && text.length > 0) {
    let found = false;
    forEachWord(text, (wordStart, wordEnd, wordTerms) => {
      if (found && wordStart >= end) return false;
      if (!yieldsAny(wordTerms, terms)) return true;
      if (!found) {
        // The first match sets the window; no match lies before it, so the window starts at or before it.
        found = true;
        start = snippetStart(text, wordStart, width);
        end = Math.min(text.length, start + width);
      }
      if (wordEnd <= end) ranges.push({ start: wordStart, end: wordEnd });
      return true;
    });
  }
  const prefix = start > 0 ? ELLIPSIS : '';
  const suffix = end < text.length ? ELLIPSIS : '';
  // Collapse whitespace while keeping a map from source offsets to snippet offsets.
  let snippet = prefix;
  const offsetMap = new Array<number>(end - start + 1);
  let lastWasSpace = true;
  for (let i = start; i < end; i++) {
    offsetMap[i - start] = snippet.length;
    const ch = text.charCodeAt(i);
    const isSpace = ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 12 || ch === 11;
    if (isSpace) {
      if (!lastWasSpace) snippet += ' ';
      lastWasSpace = true;
    } else {
      snippet += text[i] ?? '';
      lastWasSpace = false;
    }
  }
  offsetMap[end - start] = snippet.length;
  if (snippet.endsWith(' ')) snippet = snippet.slice(0, -1);
  snippet += suffix;
  const rebased: TextRange[] = [];
  for (const range of ranges) {
    if (range.start < start || range.end > end) continue;
    const rs = offsetMap[range.start - start] ?? 0;
    const re = offsetMap[range.end - start] ?? rs;
    if (re > rs) rebased.push({ start: rs, end: re });
  }
  return { snippet, ranges: rebased };
}
