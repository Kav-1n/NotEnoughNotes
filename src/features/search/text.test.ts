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

  it('keeps the letters of a word that ends in punctuation and a stray combining mark', () => {
    expect(processText('a_\u0947')).toEqual(['a']);
    expect(processText('note_\u0301 two')).toEqual(['note', 'two']);
    expect(processText("ו'\u200c")).toEqual(['ו']);
    // The same on the Intl.Segmenter path, which text in a dictionary script takes.
    expect(processText('東京 a_\u0301')).toEqual(['東京', 'a']);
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

  it('splits text outside the dictionary scripts into the terms Intl.Segmenter gives (fast-check)', () => {
    const reference = new Intl.Segmenter(undefined, { granularity: 'word' });
    // ICU reports a word that ends in joining punctuation followed by combining marks or format characters
    // (`a_\u0301`, Hebrew `ו'\u200c`) as not word-like, although `a_` and `a_\u0301b` are words. B10 keeps the letters
    // of such a word (`a`) rather than drop it over a stray mark, so the reference counts these segments as words too.
    const icuTrailingMarks = /[^\p{L}\p{N}\p{M}\p{Cf}][\p{M}\p{Cf}]+$/u;
    const referenceTerms = (text: string): string[] => {
      const out: string[] = [];
      for (const part of reference.segment(text)) {
        if (part.isWordLike === false && !icuTrailingMarks.test(part.segment)) continue;
        for (const match of normalizeWord(part.segment).matchAll(/[\p{L}\p{N}]+/gu)) {
          out.push(match[0]);
        }
      }
      return out;
    };
    // Latin with accents and ligatures, Greek (with both sigmas), Cyrillic, Arabic, Hebrew, Devanagari, Hangul,
    // digits, other numbers, a circled letter, a combining mark, ZWNJ and the punctuation UAX #29 joins words across
    // (apostrophe, period, comma, colon, underscore).
    const char = fc.constantFrom(
      ...'aZéÉçßøĳﬁǅ΄αβγλΩΣσςжЖщ0129²½①Ⓐسلام٣שלוםनमस्तेहान글 \n\t\'’.,:;-_/()!?"\u0301\u200c'.split(
        '',
      ),
    );
    fc.assert(
      fc.property(fc.array(char, { maxLength: 60 }), (chars) => {
        const text = chars.join('');
        expect(processText(text)).toEqual(referenceTerms(text));
      }),
      { numRuns: 400 },
    );
  });

  it('hands only text in a dictionary script to the segmenter', () => {
    const seen: string[] = [];
    const fake = {
      segment(input: string) {
        seen.push(input);
        return [{ segment: input, index: 0, isWordLike: true }];
      },
    };
    setSegmenterForTests(fake);
    expect(processText('Plain Latin, ελληνικά и кириллица')).toEqual([
      'plain',
      'latin',
      'ελληνικα',
      'и',
      'кириллица',
    ]);
    expect(seen).toEqual([]);
    expect(processText('東京タワー')).toEqual(['東京タワー']);
    expect(processText('ภาษาไทย')).toEqual(['ภาษาไทย']);
    // The segmenter also checks each term alone (`aloneTerms`); it never sees the Latin, Greek or Cyrillic text.
    expect([...new Set(seen)]).toEqual(['東京タワー', 'ภาษาไทย']);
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
        // `㌥` (T14u): normalised to `テシ`, which the segmenter cuts into two words.
        { numRuns: 300, examples: [['㌥'], ['㌕'], ['㏬'], ['嬨〻礼']] },
      );
    }
  });
});

/** Every code point of the ranges ICU's dictionary segmenters or NFKD make risky (T14u). */
function riskyCharacters(): string[] {
  const ranges: readonly (readonly [number, number])[] = [
    [0x3300, 0x33ff], // CJK compatibility squares
    [0xf900, 0xfaff], // CJK compatibility ideographs
    [0x3200, 0x32ff], // enclosed and parenthesised CJK
    [0xff00, 0xffef], // halfwidth and fullwidth forms
    [0x3131, 0x318e], // Hangul compatibility jamo
    [0x3005, 0x3007], // iteration mark, closing mark, zero
    [0x3040, 0x30ff], // kana, with the voiced marks
    [0x0e00, 0x0e7f], // Thai
    [0x0e80, 0x0eff], // Lao
    [0x1780, 0x17ff], // Khmer
    [0x1000, 0x109f], // Myanmar
    [0x2e80, 0x2fdf], // CJK and Kangxi radicals
    [0x1f200, 0x1f2ff], // enclosed ideographic supplement
  ];
  const out: string[] = [];
  for (const [low, high] of ranges) {
    for (let code = low; code <= high; code++) out.push(String.fromCodePoint(code));
  }
  return out;
}

describe('idempotence over the risky scripts (T14u)', () => {
  const risky = riskyCharacters();
  const other = "aZéß0129αжسلامשלוםनमस्ते글 .,'_\u0301".split('');

  function expectIdempotent(text: string): void {
    const once = processText(text);
    expect(processText(once.join(' ')), JSON.stringify(text)).toEqual(once);
  }

  it('is idempotent for every risky character alone, with both tokenizer paths', () => {
    for (const fallback of [false, true]) {
      setSegmenterForTests(fallback ? null : undefined);
      for (const ch of risky) expectIdempotent(ch);
    }
  });

  it('is idempotent for risky characters mixed with the other scripts (fixed seed)', () => {
    const mixed = fc.array(fc.oneof(fc.constantFrom(...risky), fc.constantFrom(...other)), {
      maxLength: 12,
    });
    for (const fallback of [false, true]) {
      setSegmenterForTests(fallback ? null : undefined);
      fc.assert(
        fc.property(mixed, (chars) => {
          expectIdempotent(chars.join(''));
        }),
        { numRuns: 3000, seed: 20261210 },
      );
    }
  });

  it('gives a compatibility character the terms of its normalised form', () => {
    expect(processText('㌥')).toEqual(processText('テシ'));
    expect(processText('㌥')).toEqual(['テ', 'シ']);
    expect(processText('嬨〻礼')).toEqual(processText(processText('嬨〻礼').join(' ')));
  });

  it('keeps the offsets on the original text for a compatibility character', () => {
    expect(sourceWords('x ㌥ y')).toEqual([
      { start: 0, end: 1, terms: ['x'] },
      { start: 2, end: 3, terms: ['テ', 'シ'] },
      { start: 4, end: 5, terms: ['y'] },
    ]);
  });
});

describe('splitting a normalised word again (T14u)', () => {
  /** A segmenter that cuts the inputs in `cuts` into the given parts and leaves any other input as one word. */
  function cutting(cuts: Readonly<Record<string, readonly string[]>>) {
    return {
      segment(input: string) {
        let index = 0;
        return (cuts[input] ?? [input]).map((segment) => {
          const part = { segment, index, isWordLike: true };
          index += segment.length;
          return part;
        });
      },
    };
  }

  it('cuts a part again until each part segments to itself', () => {
    // `㌕` normalises to `キロクラム`; no real input needing a second cut is known, hence the stand-in segmenter.
    setSegmenterForTests(cutting({ キロクラム: ['キロ', 'クラム'], クラム: ['ク', 'ラム'] }));
    const once = processText('㌕');
    expect(once).toEqual(['キロ', 'ク', 'ラム']);
    expect(processText(once.join(' '))).toEqual(once);
  });

  it('keeps the cut in context of a word that normalisation leaves alone', () => {
    // As a dictionary segmenter may: one word inside the text, two words when it stands alone.
    setSegmenterForTests(cutting({ '漢字 x': ['漢字', ' ', 'x'], 漢字: ['漢', '字'] }));
    expect(sourceWords('漢字 x')[0]?.terms).toEqual(['漢字']);
  });
});

describe('snippets', () => {
  it('highlights a compatibility character for a query typed in any form (T14u)', () => {
    const text = 'Maß: 5 ㌥ gelten';
    for (const query of ['㌥', 'デシ', 'テシ', 'テ', 'シ']) {
      const terms = new Set(processText(query));
      const ranges = matchRanges(text, terms);
      expect(
        ranges.map((r) => text.slice(r.start, r.end)),
        query,
      ).toEqual(['㌥']);
    }
    expect(makeSnippet(text, new Set(processText('デシ'))).ranges).toHaveLength(1);
  });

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

  it('marks every whole match inside the window and none past it', () => {
    const text = 'alpha '.repeat(100);
    const { snippet, ranges } = makeSnippet(text, new Set(['alpha']), 60);
    expect(snippet).toBe(`${'alpha '.repeat(9)}alpha…`);
    expect(ranges).toHaveLength(10);
    expect(ranges[9]).toEqual({ start: 54, end: 59 });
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
