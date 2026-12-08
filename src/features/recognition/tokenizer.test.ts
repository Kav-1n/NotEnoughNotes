import { describe, expect, it } from 'vitest';
import { parseTokenizer } from './tokenizer';

/** A tokenizer.json shaped like TrOCR's: a Unigram vocabulary, special added tokens, a Metaspace decoder. */
function trocrLike(decoder: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    added_tokens: [
      { id: 0, content: '<s>', special: true },
      { id: 1, content: '<pad>', special: true },
      { id: 2, content: '</s>', special: true },
      { id: 3, content: '<unk>', special: true },
      { id: 9, content: '<mask>', special: true },
    ],
    model: {
      type: 'Unigram',
      unk_id: 3,
      vocab: [
        ['<s>', 0],
        ['<pad>', 0],
        ['</s>', 0],
        ['<unk>', 0],
        ['▁Hello', -1],
        [',', -2],
        ['▁wor', -3],
        ['ld', -4],
        ['▁', -5],
        ['<mask>', 0],
      ],
    },
    decoder: {
      type: 'Metaspace',
      replacement: '▁',
      prepend_scheme: 'always',
      split: true,
      ...decoder,
    },
  };
}

describe('parseTokenizer', () => {
  it('joins pieces, turns markers into spaces and drops the first one', () => {
    const tokenizer = parseTokenizer(trocrLike());
    expect(tokenizer?.vocabSize).toBe(10);
    expect(tokenizer?.decode([4, 5, 6, 7])).toBe('Hello, world');
    expect(tokenizer?.decode([6, 7, 8, 4])).toBe('world  Hello');
    expect(tokenizer?.decode([])).toBe('');
  });

  it('skips special tokens and ids outside the vocabulary', () => {
    const tokenizer = parseTokenizer(trocrLike());
    expect(tokenizer?.decode([2, 0, 4, 3, 99, -1, 6, 7, 9, 1, 2])).toBe('Hello world');
  });

  it('keeps the first marker when nothing was prepended', () => {
    expect(parseTokenizer(trocrLike({ prepend_scheme: 'never' }))?.decode([4, 6])).toBe(
      ' Hello wor',
    );
    const legacy = trocrLike({ prepend_scheme: undefined, add_prefix_space: false });
    expect(parseTokenizer(legacy)?.decode([4, 6])).toBe(' Hello wor');
    const legacyDefault = trocrLike({ prepend_scheme: undefined });
    expect(parseTokenizer(legacyDefault)?.decode([4, 6])).toBe('Hello wor');
  });

  it('reads a piece-to-id map vocabulary', () => {
    const json = trocrLike();
    json.model = { type: 'BPE', vocab: { '▁One': 1, '▁two': 0, s: 2 } };
    json.added_tokens = [];
    const tokenizer = parseTokenizer(json);
    expect(tokenizer?.vocabSize).toBe(3);
    expect(tokenizer?.decode([1, 0, 2])).toBe('One twos');
  });

  it('rejects malformed files and other decoders', () => {
    expect(parseTokenizer(null)).toBeNull();
    expect(parseTokenizer('tokenizer')).toBeNull();
    expect(parseTokenizer({ decoder: { type: 'Metaspace' } })).toBeNull();
    expect(parseTokenizer(trocrLike({ type: 'ByteLevel' }))).toBeNull();
    const noDecoder = trocrLike();
    delete noDecoder.decoder;
    expect(parseTokenizer(noDecoder)).toBeNull();
    const badVocab = trocrLike();
    badVocab.model = {
      vocab: [
        ['ok', 0],
        [1, 0],
      ],
    };
    expect(parseTokenizer(badVocab)).toBeNull();
    const badIds = trocrLike();
    badIds.model = { vocab: { a: 0, b: -1 } };
    expect(parseTokenizer(badIds)).toBeNull();
    const empty = trocrLike();
    empty.model = { vocab: [] };
    expect(parseTokenizer(empty)).toBeNull();
  });
});
