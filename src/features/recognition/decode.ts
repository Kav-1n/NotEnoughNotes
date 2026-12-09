/**
 * Greedy decoding for TrOCR's merged ONNX decoder (B10 item 10). Pure orchestration over two session-like objects, so
 * unit tests drive it with fakes and the worker with `onnxruntime-web` sessions:
 * - the encoder turns `pixel_values` [1, 3, 384, 384] into `last_hidden_state`;
 * - step 0 feeds `[[decoder_start_token_id]]`, an empty past ([1, heads, 0, headDim]) for every `past_key_values.*`
 *   input and `use_cache_branch = false`;
 * - each later step feeds only the last token, `use_cache_branch = true`, the decoder `present.*` of the step before
 *   as `past_key_values.*`, and the encoder `present.*` of step 0 (later encoder outputs are placeholders: Optimum's
 *   merged graph reuses the cross-attention cache);
 * - decoding stops at `eos_token_id` or after `maxTokens` tokens.
 * Tensor names come from the graph (`inputNames`), token ids and shapes from the model's config files.
 */
import { HWR_MAX_TOKENS } from './constants';

/** The part of an `onnxruntime-web` tensor decoding reads. */
export interface TensorLike {
  readonly type: string;
  readonly dims: readonly number[];
  readonly data: unknown;
}

/** The part of an `onnxruntime-web` `InferenceSession` decoding uses. */
export interface SessionLike<T extends TensorLike = TensorLike> {
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  run(feeds: Readonly<Record<string, T>>): Promise<Readonly<Record<string, T>>>;
}

/** Creates the runtime's tensors (`new ort.Tensor(type, data, dims)`); ORT's `bool` tensors hold a `Uint8Array`. */
export interface TensorFactory<T extends TensorLike = TensorLike> {
  float32(data: Float32Array, dims: readonly number[]): T;
  int64(data: BigInt64Array, dims: readonly number[]): T;
  bool(data: Uint8Array, dims: readonly number[]): T;
}

/** Token ids and the cache shape, from `config.json` and `generation_config.json`. */
export interface DecoderSpec {
  readonly startId: number;
  readonly endId: number;
  readonly heads: number;
  readonly headDim: number;
}

export interface DecodeOptions {
  readonly maxTokens?: number;
  /**
   * Awaited before every decoder step: the worker pauses here while a stroke is in contact, and rejects to stop a
   * cancelled line. The encoder run itself cannot be interrupted.
   */
  readonly between?: () => Promise<void>;
}

export class DecodeError extends Error {
  override readonly name = 'DecodeError';
}

const PAST_PREFIX = 'past_key_values.';
const PRESENT_PREFIX = 'present.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function intOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/**
 * Reads the decoder spec from the parsed `config.json` and `generation_config.json` (the generation config wins for
 * token ids). `null` when a value is missing or malformed.
 */
export function decoderSpecOf(config: unknown, generation: unknown): DecoderSpec | null {
  if (!isRecord(config)) return null;
  const gen = isRecord(generation) ? generation : {};
  const decoder = isRecord(config.decoder) ? config.decoder : {};
  const startId = intOf(gen.decoder_start_token_id) ?? intOf(config.decoder_start_token_id);
  const endId =
    intOf(gen.eos_token_id) ?? intOf(config.eos_token_id) ?? intOf(decoder.eos_token_id);
  const heads = intOf(decoder.decoder_attention_heads);
  const model = intOf(decoder.d_model) ?? intOf(decoder.hidden_size);
  if (startId === undefined || endId === undefined || heads === undefined || model === undefined) {
    return null;
  }
  if (heads === 0 || model % heads !== 0) return null;
  return { startId, endId, heads, headDim: model / heads };
}

/** The index of the largest logit of the last position (`logits` dims [1, sequence, vocabulary]). */
export function argmaxLast(logits: TensorLike): number {
  const data = logits.data;
  const vocab = logits.dims[logits.dims.length - 1];
  if (!(data instanceof Float32Array) || vocab === undefined || vocab <= 0) {
    throw new DecodeError('logits are not float32');
  }
  const offset = data.length - vocab;
  if (offset < 0) throw new DecodeError('logits are shorter than the vocabulary');
  let best = 0;
  let bestValue = -Infinity;
  for (let i = 0; i < vocab; i++) {
    const value = data[offset + i] ?? -Infinity;
    if (value > bestValue) {
      bestValue = value;
      best = i;
    }
  }
  return best;
}

/** Runs the encoder, then greedy decoding; resolves the generated token ids without the start and end tokens. */
export async function greedyDecode<T extends TensorLike>(
  encoder: SessionLike<T>,
  decoder: SessionLike<T>,
  tensors: TensorFactory<T>,
  pixels: T,
  spec: DecoderSpec,
  options: DecodeOptions = {},
): Promise<number[]> {
  const maxTokens = options.maxTokens ?? HWR_MAX_TOKENS;
  const pixelInput = encoder.inputNames[0];
  if (pixelInput === undefined) throw new DecodeError('the encoder has no input');
  const encoded = await encoder.run({ [pixelInput]: pixels });
  const hidden = encoded.last_hidden_state ?? encoded[encoder.outputNames[0] ?? ''];
  if (hidden === undefined) throw new DecodeError('the encoder returned no hidden state');

  const pastNames = decoder.inputNames.filter((name) => name.startsWith(PAST_PREFIX));
  const cacheBranch = decoder.inputNames.includes('use_cache_branch');
  if (pastNames.length > 0 && !cacheBranch) {
    throw new DecodeError('a decoder with a cache must be the merged graph');
  }
  const empty = tensors.float32(new Float32Array(0), [1, spec.heads, 0, spec.headDim]);
  let past: Record<string, T> = {};
  for (const name of pastNames) past[name] = empty;

  const tokens: number[] = [];
  let last = spec.startId;
  for (let step = 0; step < maxTokens; step++) {
    if (options.between !== undefined) await options.between();
    const feeds: Record<string, T> = {
      ...past,
      input_ids: tensors.int64(BigInt64Array.of(BigInt(last)), [1, 1]),
      encoder_hidden_states: hidden,
    };
    if (cacheBranch) feeds.use_cache_branch = tensors.bool(Uint8Array.of(step > 0 ? 1 : 0), [1]);
    const out = await decoder.run(feeds);
    const logits = out.logits;
    if (logits === undefined) throw new DecodeError('the decoder returned no logits');
    const next = argmaxLast(logits);
    if (next === spec.endId) break;
    tokens.push(next);
    last = next;
    const nextPast: Record<string, T> = {};
    for (const name of pastNames) {
      const kept = step > 0 && name.includes('.encoder.') ? past[name] : undefined;
      const present = kept ?? out[PRESENT_PREFIX + name.slice(PAST_PREFIX.length)];
      if (present === undefined) throw new DecodeError(`the decoder returned no ${name}`);
      nextPast[name] = present;
    }
    past = nextPast;
  }
  return tokens;
}
