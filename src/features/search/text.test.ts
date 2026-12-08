import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SNIPPET_WIDTH,
  makeSnippet,
  matchRanges,
  normalizeWord,
  processText,
  setSegmenterForTests,
  sourceWords,
} from './text';

afterEach(() => {
  setSegmenterForTests(undefined);
});

describe('processText', () => {
  it('folds accents, ligatures and case', () => {
    expect(processText('Équipe CAFÉ naïve')).toEqual(['equipe', 'cafe', 'naive']);
    expect(processText('ﬁsh ﬂour')).toEqual(['fish', 'flour']);
    expect(normalizeWord('Ångström')).toBe('angstrom');
  });

  it('keeps numbers and splits punctuation', () => {
    expect(processText('Meeting 2026-12-08, room #4: agenda.')).toEqual([
      'meeting',
      '2026',
      '12',
      '08',
      'room',
      '4',
      'agenda',
    ]);
  });

  it('falls back to the letter/number pattern without Intl.Segmenter', () => {
    setSegmenterForTests(null);
    expect(processText('Équipe ﬁsh, 42 cats!')).toEqual(['equipe', 'fish', '42', 'cats']);
    const words = sourceWords('ab  cd');
    expect(words.map((w) => [w.start, w.end])).toEqual([
      [0, 2],
      [4, 6],
    ]);
  });

  it('returns nothing for whitespace and symbols only', () => {
    expect(processText('   \n\t ')).toEqual([]);
    expect(processText('!!! ??? …')).toEqual([]);
    expect(processText('')).toEqual([]);
  });

  it('is total and idempotent (fast-check)', () => {
    for (const fallback of [false, true]) {
      setSegmenterForTests(fallback ? null : undefined);
      fc.assert(
        fc.property(fc.string({ unit: 'binary', maxLength: 80 }), (text) => {
          const once = processText(text);
          expect(processText(once.join(' '))).toEqual(once);
          for (const term of once) expect(term.length).toBeGreaterThan(0);
        }),
        { numRuns: 300 },
      );
    }
  });
});

describe('snippets', () => {
  it('finds ranges of matching words', () => {
    const text = 'The Café opens at nine; café owners agree.';
    expect(matchRanges(text, new Set(['cafe']))).toEqual([
      { start: 4, end: 8 },
      { start: 24, end: 28 },
    ]);
    expect(matchRanges(text, new Set())).toEqual([]);
  });

  it('keeps short text whole and collapses whitespace', () => {
    const { snippet, ranges } = makeSnippet('alpha\n\n  beta   gamma', new Set(['beta']));
    expect(snippet).toBe('alpha beta gamma');
    expect(ranges).toEqual([{ start: 6, end: 10 }]);
  });

  it('centres long text on the first match with ellipses', () => {
    const filler = 'word '.repeat(60);
    const text = `${filler}needle in the haystack ${filler}`;
    const { snippet, ranges } = makeSnippet(text, new Set(['needle']));
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
    expect(snippet.length).toBeLessThanOrEqual(SNIPPET_WIDTH + 2);
    const first = ranges[0];
    expect(first).toBeDefined();
    if (first !== undefined) expect(snippet.slice(first.start, first.end)).toBe('needle');
  });

  it('every range lies inside its snippet and covers a match (fast-check)', () => {
    const word = fc.constantFrom('alpha', 'Beta', 'gämma', 'delta', '42', 'x');
    const sep = fc.constantFrom(' ', '  ', '\n', ', ', '\t');
    const textArb = fc
      .array(fc.tuple(word, sep), { maxLength: 120 })
      .map((parts) => parts.map(([w, s]) => w + s).join(''));
    fc.assert(
      fc.property(textArb, fc.subarray(['alpha', 'beta', 'gamma', '42']), (text, terms) => {
        const set = new Set(terms);
        const { snippet, ranges } = makeSnippet(text, set, 60);
        for (const range of ranges) {
          expect(range.start).toBeGreaterThanOrEqual(0);
          expect(range.end).toBeLessThanOrEqual(snippet.length);
          expect(range.end).toBeGreaterThan(range.start);
          expect(processText(snippet.slice(range.start, range.end)).some((t) => set.has(t))).toBe(
            true,
          );
        }
      }),
      { numRuns: 200 },
    );
  });
});
