/**
 * TrOCR detokenisation (B10 item 10): the SentencePiece vocabulary of the model's `tokenizer.json`, decoded the way
 * its `Metaspace` decoder does (`▁` → space, the first token's `▁` dropped); special tokens and ids outside the
 * vocabulary are skipped. Pure: runs in the recognition worker and in unit tests.
 */

/** Text from generated token ids. */
export interface Detokenizer {
  readonly vocabSize: number;
  decode(ids: readonly number[]): string;
}

const DEFAULT_REPLACEMENT = '\u2581';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Pieces by id: a Unigram `[piece, score][]` list or a `piece → id` map (BPE, WordPiece). */
function piecesOf(vocab: unknown): string[] | null {
  if (Array.isArray(vocab)) {
    const pieces: string[] = [];
    for (const entry of vocab) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string') return null;
      pieces.push(entry[0]);
    }
    return pieces;
  }
  if (isRecord(vocab)) {
    // Sparse until every id is placed: a gap decodes to nothing.
    const pieces: (string | undefined)[] = [];
    for (const [piece, id] of Object.entries(vocab)) {
      if (typeof id !== 'number' || !Number.isInteger(id) || id < 0) return null;
      pieces[id] = piece;
    }
    return Array.from(pieces, (piece) => piece ?? '');
  }
  return null;
}

/**
 * Parses a Hugging Face `tokenizer.json`. Returns `null` when the model vocabulary is missing or malformed, or the
 * decoder is not `Metaspace` (the only one TrOCR's SentencePiece tokenizer uses).
 */
export function parseTokenizer(json: unknown): Detokenizer | null {
  if (!isRecord(json) || !isRecord(json.model)) return null;
  const pieces = piecesOf(json.model.vocab);
  if (pieces === null || pieces.length === 0) return null;
  const decoder = json.decoder;
  if (!isRecord(decoder) || decoder.type !== 'Metaspace') return null;
  const replacement =
    typeof decoder.replacement === 'string' && decoder.replacement.length > 0
      ? decoder.replacement
      : DEFAULT_REPLACEMENT;
  // `prepend_scheme` (tokenizers 0.14+) or the older `add_prefix_space`: either way the first token's marker is
  // the space the encoder prepended.
  const stripFirst =
    typeof decoder.prepend_scheme === 'string'
      ? decoder.prepend_scheme !== 'never'
      : decoder.add_prefix_space !== false;
  const specials = new Set<number>();
  if (Array.isArray(json.added_tokens)) {
    for (const token of json.added_tokens) {
      if (isRecord(token) && token.special === true && typeof token.id === 'number') {
        specials.add(token.id);
      }
    }
  }
  return {
    vocabSize: pieces.length,
    decode(ids) {
      let out = '';
      let first = true;
      for (const id of ids) {
        if (specials.has(id)) continue;
        const piece = pieces[id];
        if (piece === undefined) continue;
        const text = piece.split(replacement).join(first && stripFirst ? '' : ' ');
        first = false;
        out += text;
      }
      return out;
    },
  };
}
