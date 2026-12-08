import { describe, expect, it, vi } from 'vitest';
import { encodeStroke, TOOL, type ToolCode } from '@/ink';
import { sha256Hex } from '@/lib/sha256';
import { makeStroke } from '@/test/ink/fixtures';
import type { SessionLike, TensorFactory, TensorLike } from './decode';
import type { CacheLike, CacheStorageLike, FetchLike } from './models';
import type { RasterContext } from './raster';
import { lineHash } from './segment';
import type { ManifestRole, ModelManifest } from './types';
import {
  downloadErrorOf,
  downloadFailureOf,
  MODEL_MISSING_ERROR,
  recognizeRequest,
  segmentRequest,
  type RecognitionProgressEvent,
} from './protocol';
import { createRecognitionHandler, type CreateSessions, type PixelSource } from './worker';

const BASE = 'https://app.example/';

class FakeCache implements CacheLike {
  readonly entries = new Map<string, Uint8Array>();
  match(url: string): Promise<Response | undefined> {
    const bytes = this.entries.get(url);
    return Promise.resolve(bytes === undefined ? undefined : new Response(bytes.slice()));
  }
  async put(url: string, response: Response): Promise<void> {
    this.entries.set(url, new Uint8Array(await response.arrayBuffer()));
  }
  delete(url: string): Promise<boolean> {
    return Promise.resolve(this.entries.delete(url));
  }
  keys(): Promise<readonly { readonly url: string }[]> {
    return Promise.resolve([...this.entries.keys()].map((url) => ({ url })));
  }
}

const json = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

const FILES: Record<ManifestRole, { readonly url: string; readonly bytes: Uint8Array }> = {
  'ort-wasm': { url: 'ort/9.9.9/ort.wasm', bytes: Uint8Array.of(0, 97, 115, 109) },
  'ort-glue': { url: 'ort/9.9.9/ort.mjs', bytes: new TextEncoder().encode('export {}') },
  encoder: { url: 'models/m/r/encoder.onnx', bytes: Uint8Array.of(1, 2, 3) },
  decoder: { url: 'models/m/r/decoder.onnx', bytes: Uint8Array.of(4, 5, 6) },
  config: {
    url: 'models/m/r/config.json',
    bytes: json({ decoder: { decoder_attention_heads: 2, d_model: 4 }, eos_token_id: 2 }),
  },
  generation: {
    url: 'models/m/r/generation_config.json',
    bytes: json({ decoder_start_token_id: 2 }),
  },
  preprocessor: { url: 'models/m/r/preprocessor_config.json', bytes: json({ size: 8 }) },
  tokenizer: {
    url: 'models/m/r/tokenizer.json',
    bytes: json({
      added_tokens: [{ id: 2, content: '</s>', special: true }],
      model: {
        type: 'Unigram',
        vocab: [
          ['<s>', 0],
          ['<pad>', 0],
          ['</s>', 0],
          ['▁hello', -1],
          ['▁world', -2],
        ],
      },
      decoder: { type: 'Metaspace', replacement: '▁', prepend_scheme: 'always' },
    }),
  },
};

async function testManifest(): Promise<ModelManifest> {
  const files = await Promise.all(
    (Object.entries(FILES) as [ManifestRole, (typeof FILES)[ManifestRole]][]).map(
      async ([role, file]) => {
        const sha256 = await sha256Hex(file.bytes);
        return {
          name: file.url.slice(file.url.lastIndexOf('/') + 1),
          role,
          bytes: file.bytes.length,
          sha256,
          parts: [{ url: file.url, bytes: file.bytes.length, sha256 }],
        };
      },
    ),
  );
  return {
    id: 'm',
    revision: 'r',
    license: 'MIT',
    ortVersion: '9.9.9',
    bytes: files.reduce((sum, f) => sum + f.bytes, 0),
    files,
  };
}

const served = new Map(Object.values(FILES).map((file) => [`${BASE}${file.url}`, file.bytes]));

const serve: FetchLike = (url) => {
  const bytes = served.get(url);
  return Promise.resolve(
    bytes === undefined ? new Response(null, { status: 404 }) : new Response(bytes.slice()),
  );
};

/** A context that records the drawing and reads back mid-grey pixels. */
function fakeContext(): RasterContext & PixelSource & { readonly fills: number } {
  let fills = 0;
  return {
    fillStyle: '#000000',
    setTransform: () => undefined,
    fillRect: () => undefined,
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    quadraticCurveTo: () => undefined,
    closePath: () => undefined,
    fill: () => {
      fills += 1;
    },
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(128) }),
    get fills() {
      return fills;
    },
  };
}

const tensors: TensorFactory = {
  float32: (data, dims) => ({ type: 'float32', dims, data }),
  int64: (data, dims) => ({ type: 'int64', dims, data }),
  bool: (data, dims) => ({ type: 'bool', dims, data }),
};

/** Sessions that emit `script` then the end token (2), without a cache (vocabulary of 5). */
function fakeSessions(script: readonly number[]) {
  const pixels: TensorLike[] = [];
  let step = 0;
  const encoder: SessionLike = {
    inputNames: ['pixel_values'],
    outputNames: ['last_hidden_state'],
    run: (feeds) => {
      if (feeds.pixel_values !== undefined) pixels.push(feeds.pixel_values);
      step = 0;
      return Promise.resolve({
        last_hidden_state: tensors.float32(new Float32Array(4), [1, 1, 4]),
      });
    },
  };
  const decoder: SessionLike = {
    inputNames: ['input_ids', 'encoder_hidden_states'],
    outputNames: ['logits'],
    run: () => {
      const logits = new Float32Array(5).fill(-1);
      logits[script[step] ?? 2] = 1;
      step += 1;
      return Promise.resolve({ logits: tensors.float32(logits, [1, 1, 5]) });
    },
  };
  return { sessions: { encoder, decoder, tensors }, pixels };
}

function writing(x: number, tool: ToolCode = TOOL.ballpoint): Uint8Array {
  return encodeStroke(makeStroke({ tool, x: [x, x + 6, x + 10], y: [0, 12, 4] }));
}

async function setup(options: { readonly installed?: boolean; readonly script?: number[] } = {}) {
  const manifest = await testManifest();
  const cache = new FakeCache();
  const caches: CacheStorageLike = { open: () => Promise.resolve(cache) };
  const { sessions, pixels } = fakeSessions(options.script ?? [3, 4]);
  const createSessions = vi.fn<CreateSessions>(() => Promise.resolve(sessions));
  const events: RecognitionProgressEvent[] = [];
  const contexts: ReturnType<typeof fakeContext>[] = [];
  let online = true;
  const handler = createRecognitionHandler({
    caches,
    fetch: vi.fn(serve),
    online: () => online,
    emit: (event) => events.push(event),
    createContext: () => {
      const ctx = fakeContext();
      contexts.push(ctx);
      return ctx;
    },
    createSessions,
    manifest,
  });
  if (options.installed !== false) await handler.handle('download', { baseUrl: BASE });
  events.length = 0;
  return {
    handler,
    cache,
    createSessions,
    events,
    contexts,
    pixels,
    setOnline: (value: boolean) => {
      online = value;
    },
  };
}

async function rejection(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(Error);
  return (error as Error).message;
}

describe('downloadFailureOf', () => {
  it('reads the reason back from a download error string', () => {
    expect(downloadFailureOf(downloadErrorOf('offline'))).toBe('offline');
    expect(downloadFailureOf(downloadErrorOf('cancelled'))).toBe('cancelled');
    expect(downloadFailureOf(downloadErrorOf('failed'))).toBe('failed');
    expect(downloadFailureOf('download:other')).toBe('failed');
    expect(downloadFailureOf(MODEL_MISSING_ERROR)).toBeNull();
  });
});

describe('createRecognitionHandler', () => {
  it('downloads with progress events and caches every file', async () => {
    const { handler, cache, events } = await setup({ installed: false });
    await expect(handler.handle('download', { baseUrl: BASE })).resolves.toBeNull();
    expect(cache.entries.size).toBe(Object.keys(FILES).length);
    expect(events.length).toBeGreaterThan(0);
    const last = events.at(-1);
    expect(last?.done).toBe(last?.total);
  });

  it('reports a cancelled download as download:cancelled and keeps nothing', async () => {
    const manifest = await testManifest();
    const cache = new FakeCache();
    let handler: ReturnType<typeof createRecognitionHandler> | null = null;
    handler = createRecognitionHandler({
      caches: { open: () => Promise.resolve(cache) },
      fetch: (url, init) =>
        new Promise<Response>((resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
          if (url.endsWith('.json')) void handler?.handle('cancel', null);
          else void serve(url, init).then(resolve);
        }),
      online: () => true,
      emit: () => undefined,
      createContext: fakeContext,
      manifest,
    });
    expect(await rejection(handler.handle('download', { baseUrl: BASE }))).toBe(
      downloadErrorOf('cancelled'),
    );
    expect(cache.entries.size).toBe(0);
  });

  it('segments writing strokes into keyed lines, skipping other tools and bad records', async () => {
    const { handler } = await setup({ installed: false });
    const lines = await handler.handle(
      'segment',
      segmentRequest([
        { id: 'b', bytes: writing(14) },
        { id: 'a', bytes: writing(0) },
        { id: 'hl', bytes: writing(30, TOOL.highlighter) },
        { id: 'bad', bytes: Uint8Array.of(1, 2, 3) },
        { id: 'c', bytes: encodeStroke(makeStroke({ x: [0, 6, 10], y: [80, 92, 84] })) },
      ]),
    );
    expect(lines.map((line) => line.strokeIds)).toEqual([['a', 'b'], ['c']]);
    expect(lines[0]?.hash).toBe(await lineHash(['a', 'b']));
    expect(lines[1]?.bounds.y).toBeGreaterThan(70);
  });

  it('skips records without an id', async () => {
    const { handler } = await setup({ installed: false });
    const { records } = segmentRequest([
      { id: 'a', bytes: writing(0) },
      { id: 'b', bytes: writing(14) },
    ]);
    const lines = await handler.handle('segment', { ids: ['a'], records });
    expect(lines.map((line) => line.strokeIds)).toEqual([['a']]);
  });

  it('recognises a line from the verified cache, loading the model once', async () => {
    const { handler, createSessions, contexts, pixels } = await setup();
    const strokes = [writing(0), writing(14)];
    await expect(handler.handle('recognize', recognizeRequest(BASE, strokes))).resolves.toBe(
      'hello world',
    );
    await expect(handler.handle('recognize', recognizeRequest(BASE, strokes))).resolves.toBe(
      'hello world',
    );
    expect(createSessions).toHaveBeenCalledTimes(1);
    const input = createSessions.mock.calls[0]?.[0];
    expect(input?.wasmPaths).toBe(`${BASE}ort/9.9.9/`);
    expect(input?.wasm).toEqual(FILES['ort-wasm'].bytes);
    expect(input?.encoder).toEqual(FILES.encoder.bytes);
    expect(input?.decoder).toEqual(FILES.decoder.bytes);
    // Drawn at the preprocessor's 8×8 and normalised: grey 128 is (128 / 255 - 0.5) / 0.5.
    expect(contexts[0]?.fills).toBe(2);
    expect(pixels[0]?.dims).toEqual([1, 3, 8, 8]);
    expect((pixels[0]?.data as Float32Array)[0]).toBeCloseTo(128 / 127.5 - 1, 5);
  });

  it('answers an empty line without loading the model', async () => {
    const { handler, createSessions } = await setup();
    await expect(
      handler.handle(
        'recognize',
        recognizeRequest(BASE, [writing(0, TOOL.highlighter), Uint8Array.of(9)]),
      ),
    ).resolves.toBe('');
    expect(createSessions).not.toHaveBeenCalled();
  });

  it('reports a missing or changed model as model:missing, and loads once it is back', async () => {
    const { handler, cache, createSessions } = await setup();
    const url = `${BASE}${FILES.decoder.url}`;
    cache.entries.set(url, Uint8Array.of(9, 9, 9));
    const strokes = [writing(0)];
    expect(await rejection(handler.handle('recognize', recognizeRequest(BASE, strokes)))).toBe(
      MODEL_MISSING_ERROR,
    );
    cache.entries.delete(url);
    expect(await rejection(handler.handle('recognize', recognizeRequest(BASE, strokes)))).toBe(
      MODEL_MISSING_ERROR,
    );
    expect(createSessions).not.toHaveBeenCalled();
    cache.entries.set(url, FILES.decoder.bytes);
    await expect(handler.handle('recognize', recognizeRequest(BASE, strokes))).resolves.toBe(
      'hello world',
    );
  });

  it('holds decoding while paused and continues on resume', async () => {
    const { handler } = await setup();
    await handler.handle('pause', null);
    let text: string | null = null;
    const pending = handler
      .handle('recognize', recognizeRequest(BASE, [writing(0)]))
      .then((value) => {
        text = value;
      });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(text).toBeNull();
    await handler.handle('resume', null);
    await pending;
    expect(text).toBe('hello world');
  });
});
