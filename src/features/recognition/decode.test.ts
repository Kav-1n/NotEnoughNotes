import { describe, expect, it, vi } from 'vitest';
import { HWR_MAX_TOKENS } from './constants';
import {
  DecodeError,
  argmaxLast,
  decoderSpecOf,
  greedyDecode,
  type SessionLike,
  type TensorFactory,
  type TensorLike,
} from './decode';

interface FakeTensor extends TensorLike {
  readonly tag: string;
}

const tensor = (tag: string, data: unknown, dims: readonly number[]): FakeTensor => ({
  tag,
  type: data instanceof Float32Array ? 'float32' : data instanceof BigInt64Array ? 'int64' : 'bool',
  dims,
  data,
});

const factory: TensorFactory<FakeTensor> = {
  float32: (data, dims) => tensor('float32', data, dims),
  int64: (data, dims) => tensor('int64', data, dims),
  bool: (data, dims) => tensor('bool', data, dims),
};

const VOCAB = 12;
const SPEC = { startId: 2, endId: 2, heads: 8, headDim: 32 };
const LAYERS = 2;
const PAST = Array.from({ length: LAYERS }, (_, n) =>
  ['decoder.key', 'decoder.value', 'encoder.key', 'encoder.value'].map(
    (kind) => `past_key_values.${String(n)}.${kind}`,
  ),
).flat();

function logitsFor(token: number, positions = 1): FakeTensor {
  const data = new Float32Array(VOCAB * positions).fill(-1);
  // Earlier positions favour another token: only the last one counts.
  for (let p = 0; p < positions - 1; p++) data[p * VOCAB + ((token + 1) % VOCAB)] = 9;
  data[(positions - 1) * VOCAB + token] = 5;
  return tensor('logits', data, [1, positions, VOCAB]);
}

/** A merged decoder that emits `script` (then the end token) and records every feed. */
function fakeDecoder(script: readonly number[], options: { cacheBranch?: boolean } = {}) {
  const feeds: Record<string, FakeTensor>[] = [];
  const session: SessionLike<FakeTensor> = {
    inputNames: [
      'input_ids',
      'encoder_hidden_states',
      ...PAST,
      ...(options.cacheBranch === false ? [] : ['use_cache_branch']),
    ],
    outputNames: ['logits', ...PAST.map((name) => name.replace('past_key_values', 'present'))],
    run: (input) => {
      const step = feeds.length;
      feeds.push({ ...input });
      const out: Record<string, FakeTensor> = { logits: logitsFor(script[step] ?? SPEC.endId) };
      for (const name of PAST) {
        const present = name.replace('past_key_values', 'present');
        out[present] = tensor(`${present}@${String(step)}`, new Float32Array(0), [
          1,
          8,
          step + 1,
          32,
        ]);
      }
      return Promise.resolve(out);
    },
  };
  return { session, feeds };
}

function fakeEncoder() {
  const hidden = tensor('hidden', new Float32Array(4), [1, 2, 2]);
  const runs: Record<string, FakeTensor>[] = [];
  const session: SessionLike<FakeTensor> = {
    inputNames: ['pixel_values'],
    outputNames: ['last_hidden_state'],
    run: (input) => {
      runs.push({ ...input });
      return Promise.resolve({ last_hidden_state: hidden });
    },
  };
  return { session, runs, hidden };
}

const pixels = tensor('pixels', new Float32Array(3), [1, 3, 1, 1]);

describe('decoderSpecOf', () => {
  it('reads token ids (the generation config first) and the cache shape', () => {
    const config = {
      eos_token_id: 7,
      decoder: { d_model: 256, decoder_attention_heads: 8, eos_token_id: 7 },
      decoder_start_token_id: 5,
    };
    expect(decoderSpecOf(config, { decoder_start_token_id: 2, eos_token_id: 2 })).toEqual(SPEC);
    expect(decoderSpecOf(config, null)).toEqual({ startId: 5, endId: 7, heads: 8, headDim: 32 });
  });

  it('rejects missing or inconsistent values', () => {
    expect(decoderSpecOf(null, {})).toBeNull();
    expect(decoderSpecOf({ decoder: { d_model: 256, decoder_attention_heads: 8 } }, {})).toBeNull();
    const ids = { decoder_start_token_id: 2, eos_token_id: 2 };
    expect(
      decoderSpecOf({ decoder: { d_model: 250, decoder_attention_heads: 8 } }, ids),
    ).toBeNull();
    expect(
      decoderSpecOf({ decoder: { d_model: 256, decoder_attention_heads: 0 } }, ids),
    ).toBeNull();
    expect(decoderSpecOf({ decoder: { d_model: 256 } }, ids)).toBeNull();
    expect(
      decoderSpecOf(
        { decoder: { d_model: 256, decoder_attention_heads: 8 } },
        { ...ids, eos_token_id: -1 },
      ),
    ).toBeNull();
  });
});

describe('argmaxLast', () => {
  it('takes the largest logit of the last position', () => {
    expect(argmaxLast(logitsFor(4))).toBe(4);
    expect(argmaxLast(logitsFor(9, 3))).toBe(9);
  });

  it('rejects logits that are not float32 or too short', () => {
    expect(() => argmaxLast(tensor('x', new BigInt64Array(3), [1, 1, 3]))).toThrow(DecodeError);
    expect(() => argmaxLast(tensor('x', new Float32Array(2), [1, 1, 3]))).toThrow(DecodeError);
  });
});

describe('greedyDecode', () => {
  it('feeds the start token, an empty cache and use_cache_branch false at step 0', async () => {
    const encoder = fakeEncoder();
    const decoder = fakeDecoder([7, 8]);
    const ids = await greedyDecode(encoder.session, decoder.session, factory, pixels, SPEC);
    expect(ids).toEqual([7, 8]);
    expect(encoder.runs).toEqual([{ pixel_values: pixels }]);
    expect(decoder.feeds).toHaveLength(3);
    const first = decoder.feeds[0] ?? {};
    expect(first.input_ids?.data).toEqual(BigInt64Array.of(2n));
    expect(first.input_ids?.dims).toEqual([1, 1]);
    expect(first.encoder_hidden_states).toBe(encoder.hidden);
    expect(first.use_cache_branch?.data).toEqual(Uint8Array.of(0));
    for (const name of PAST) expect(first[name]?.dims).toEqual([1, 8, 0, 32]);
  });

  it('feeds back decoder presents each step and keeps the encoder cache of step 0', async () => {
    const decoder = fakeDecoder([7, 8, 9]);
    await greedyDecode(fakeEncoder().session, decoder.session, factory, pixels, SPEC);
    expect(decoder.feeds).toHaveLength(4);
    for (let step = 1; step < 4; step++) {
      const feed = decoder.feeds[step] ?? {};
      expect(feed.input_ids?.data).toEqual(BigInt64Array.of(BigInt([7, 8, 9][step - 1] ?? 0)));
      expect(feed.use_cache_branch?.data).toEqual(Uint8Array.of(1));
      for (let n = 0; n < LAYERS; n++) {
        expect(feed[`past_key_values.${String(n)}.decoder.key`]?.tag).toBe(
          `present.${String(n)}.decoder.key@${String(step - 1)}`,
        );
        expect(feed[`past_key_values.${String(n)}.decoder.value`]?.tag).toBe(
          `present.${String(n)}.decoder.value@${String(step - 1)}`,
        );
        expect(feed[`past_key_values.${String(n)}.encoder.key`]?.tag).toBe(
          `present.${String(n)}.encoder.key@0`,
        );
        expect(feed[`past_key_values.${String(n)}.encoder.value`]?.tag).toBe(
          `present.${String(n)}.encoder.value@0`,
        );
      }
    }
  });

  it('stops at the end token without returning it, or after the token cap', async () => {
    const immediate = fakeDecoder([]);
    expect(
      await greedyDecode(fakeEncoder().session, immediate.session, factory, pixels, SPEC),
    ).toEqual([]);
    const endless = fakeDecoder(Array.from({ length: 200 }, () => 5));
    const ids = await greedyDecode(fakeEncoder().session, endless.session, factory, pixels, SPEC);
    expect(ids).toHaveLength(HWR_MAX_TOKENS);
    expect(endless.feeds).toHaveLength(HWR_MAX_TOKENS);
    const capped = fakeDecoder([5, 5, 5, 5]);
    expect(
      await greedyDecode(fakeEncoder().session, capped.session, factory, pixels, SPEC, {
        maxTokens: 2,
      }),
    ).toEqual([5, 5]);
  });

  it('awaits between() before every step and stops when it rejects', async () => {
    const between = vi.fn(() => Promise.resolve());
    const decoder = fakeDecoder([7, 8]);
    await greedyDecode(fakeEncoder().session, decoder.session, factory, pixels, SPEC, { between });
    expect(between).toHaveBeenCalledTimes(3);

    let calls = 0;
    const stopping = fakeDecoder([7, 8, 9]);
    const run = greedyDecode(fakeEncoder().session, stopping.session, factory, pixels, SPEC, {
      between: () => (++calls === 2 ? Promise.reject(new Error('cancelled')) : Promise.resolve()),
    });
    await expect(run).rejects.toThrow('cancelled');
    expect(stopping.feeds).toHaveLength(1);
  });

  it('rejects graphs it cannot drive', async () => {
    const encoder = fakeEncoder();
    const unmerged = fakeDecoder([7], { cacheBranch: false });
    await expect(
      greedyDecode(encoder.session, unmerged.session, factory, pixels, SPEC),
    ).rejects.toThrow(DecodeError);

    const noLogits = fakeDecoder([7]);
    const run = noLogits.session.run.bind(noLogits.session);
    const broken: SessionLike<FakeTensor> = {
      ...noLogits.session,
      run: async (feeds) => {
        const { logits: _logits, ...rest } = await run(feeds);
        return rest;
      },
    };
    await expect(greedyDecode(encoder.session, broken, factory, pixels, SPEC)).rejects.toThrow(
      'no logits',
    );

    const noPresent: SessionLike<FakeTensor> = {
      ...noLogits.session,
      run: () => Promise.resolve({ logits: logitsFor(7) }),
    };
    await expect(greedyDecode(encoder.session, noPresent, factory, pixels, SPEC)).rejects.toThrow(
      'no past_key_values.0.decoder.key',
    );

    const noInput: SessionLike<FakeTensor> = { ...encoder.session, inputNames: [] };
    await expect(greedyDecode(noInput, noLogits.session, factory, pixels, SPEC)).rejects.toThrow(
      'no input',
    );
  });
});
