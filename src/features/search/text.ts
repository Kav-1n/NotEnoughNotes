/**
 * Text processing shared by indexing, queries, snippets and find highlights (ADR-0005 §5, B10 item 2).
 * Pure: no DOM, no storage. Safe in the `search` worker, the in-process fallback and the main thread.
 */
import { SNIPPET_WIDTH } from './constants';
import type { TextRange } from './types';

/** Letters and numbers: the fallback word pattern and the re-split after normalisation. */
const WORD_RE = /[\p{L}\p{N}]+/gu;
const MARKS_RE = /\p{M}+/gu;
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
  segmenterOverride = value;
}

/** NFKD, combining marks removed, lower case (a second pass keeps it idempotent for case maps that add marks). */
export function normalizeWord(word: string): string {
  const once = word.normalize('NFKD').replace(MARKS_RE, '').toLowerCase();
  if (!NON_ASCII_RE.test(once)) return once;
  return once.normalize('NFKD').replace(MARKS_RE, '');
}

/** A word of the source text with its UTF-16 offsets and its normalised terms. */
export interface SourceWord {
  readonly start: number;
  readonly end: number;
  readonly terms: readonly string[];
}

/**
 * Splits `text` into word-like segments with their offsets (`Intl.Segmenter`, else `/[\p{L}\p{N}]+/gu`). Each
 * segment carries the terms it yields after normalisation (NFKD can split one segment into several terms, `½` → `1`,
 * `2`; and segments such as `can't` split at the apostrophe).
 */
export function sourceWords(text: string): SourceWord[] {
  const words: SourceWord[] = [];
  const seg = segmenter();
  if (seg !== null) {
    for (const part of seg.segment(text)) {
      if (part.isWordLike === false) continue;
      const terms = termsOf(part.segment);
      if (terms.length > 0) {
        words.push({ start: part.index, end: part.index + part.segment.length, terms });
      }
    }
    return words;
  }
  for (const match of text.matchAll(WORD_RE)) {
    const terms = termsOf(match[0]);
    if (terms.length > 0) {
      words.push({ start: match.index, end: match.index + match[0].length, terms });
    }
  }
  return words;
}

function termsOf(segment: string): string[] {
  const normalized = normalizeWord(segment);
  const terms: string[] = [];
  for (const match of normalized.matchAll(WORD_RE)) terms.push(match[0]);
  return terms;
}

/**
 * The one tokenizer for indexing and queries: word-like segments, NFKD, marks removed, lower case. Total (never
 * throws) and idempotent: `processText(processText(s).join(' '))` equals `processText(s)`.
 */
export function processText(text: string): string[] {
  const out: string[] = [];
  for (const word of sourceWords(text)) {
    for (const term of word.terms) out.push(term);
  }
  return out;
}

/** Characters of context a snippet keeps around its first match (recorded in docs/notes/B10.md). */
export { SNIPPET_WIDTH };
const ELLIPSIS = '…';

/** Ranges of `text` whose words yield a term in `terms`, in order. */
export function matchRanges(text: string, terms: ReadonlySet<string>): TextRange[] {
  const ranges: TextRange[] = [];
  if (terms.size === 0 || text.length === 0) return ranges;
  for (const word of sourceWords(text)) {
    if (word.terms.some((term) => terms.has(term))) {
      ranges.push({ start: word.start, end: word.end });
    }
  }
  return ranges;
}

/**
 * A single-line snippet of `text` around its first match: at most `width` characters of source text (plus ellipses),
 * whitespace collapsed, with the match ranges re-based on the snippet. Every returned range lies inside the snippet.
 */
export function makeSnippet(
  text: string,
  terms: ReadonlySet<string>,
  width: number = SNIPPET_WIDTH,
): { readonly snippet: string; readonly ranges: readonly TextRange[] } {
  const ranges = matchRanges(text, terms);
  const first = ranges[0];
  let start = 0;
  if (first !== undefined && text.length > width) {
    const lead = Math.floor(width / 3);
    start = Math.max(0, Math.min(first.start - lead, text.length - width));
    // Start at a word boundary when one is near.
    if (start > 0) {
      const space = text.lastIndexOf(' ', start);
      if (space >= 0 && start - space < 12) start = space + 1;
    }
  }
  const end = Math.min(text.length, start + width);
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
