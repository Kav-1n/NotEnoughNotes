import { beforeAll, describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '@/lib/sha256';
import { MODELS_CACHE } from './constants';
import {
  deleteModel,
  downloadModel,
  hasModel,
  ModelDownloadError,
  ModelMissingError,
  readModelFiles,
  resolvePartUrl,
  type CacheLike,
  type CacheStorageLike,
  type DownloadDeps,
  type FetchLike,
} from './models';
import type { ManifestRole, ModelManifest } from './types';

const BASE = 'https://app.example/base/';

interface Entry {
  readonly bytes: Uint8Array;
  readonly type: string | null;
}

/** A `Cache` over a map of URL to bytes (structural, like the browser's). */
class FakeCache implements CacheLike {
  readonly entries = new Map<string, Entry>();
  /** `delete()` rejects for these URLs (a cache that serves an entry but refuses to delete it). */
  readonly undeletable = new Set<string>();

  match(url: string): Promise<Response | undefined> {
    const entry = this.entries.get(url);
    return Promise.resolve(entry === undefined ? undefined : new Response(entry.bytes.slice()));
  }

  async put(url: string, response: Response): Promise<void> {
    // The browser's Cache API refuses a partial response, as here.
    if (response.status === 206) throw new TypeError('Cache.put: a 206 response is unsupported');
    const bytes = new Uint8Array(await response.arrayBuffer());
    this.entries.set(url, { bytes, type: response.headers.get('Content-Type') });
  }

  delete(url: string): Promise<boolean> {
    if (this.undeletable.has(url))
      return Promise.reject(new DOMException('refused', 'UnknownError'));
    return Promise.resolve(this.entries.delete(url));
  }

  keys(): Promise<readonly { readonly url: string }[]> {
    return Promise.resolve([...this.entries.keys()].map((url) => ({ url })));
  }
}

function fakeCaches(): { readonly caches: CacheStorageLike; readonly cache: FakeCache } {
  const cache = new FakeCache();
  const caches: CacheStorageLike = {
    open: vi.fn((name: string) => {
      expect(name).toBe(MODELS_CACHE);
      return Promise.resolve(cache);
    }),
  };
  return { caches, cache };
}

/** Deterministic bytes (an LCG), so part hashes differ between files. */
function bytesOf(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
}

interface SourceFile {
  readonly name: string;
  readonly role: ManifestRole;
  readonly url: string;
  readonly chunks: readonly Uint8Array[];
}

async function manifestOf(files: readonly SourceFile[]): Promise<ModelManifest> {
  const out = await Promise.all(
    files.map(async (file) => {
      const whole = new Uint8Array(file.chunks.reduce((sum, chunk) => sum + chunk.length, 0));
      let offset = 0;
      for (const chunk of file.chunks) {
        whole.set(chunk, offset);
        offset += chunk.length;
      }
      const parts = await Promise.all(
        file.chunks.map(async (chunk, index) => ({
          url: file.chunks.length === 1 ? file.url : `${file.url}.part${String(index)}`,
          bytes: chunk.length,
          sha256: await sha256Hex(chunk),
        })),
      );
      return {
        name: file.name,
        role: file.role,
        bytes: whole.length,
        sha256: await sha256Hex(whole),
        parts,
      };
    }),
  );
  return {
    id: 'test-model',
    revision: 'r1',
    license: 'MIT',
    ortVersion: '1.0.0',
    bytes: out.reduce((sum, file) => sum + file.bytes, 0),
    files: out,
  };
}

// The encoder is split in two parts (one larger than a progress step); the others are single parts.
const ENCODER = [bytesOf(600 * 1024, 1), bytesOf(70_000, 2)];
const WASM = bytesOf(5_000, 3);
const CONFIG = new TextEncoder().encode('{"eos":2}');

let manifest: ModelManifest;
let served: Map<string, Uint8Array>;

beforeAll(async () => {
  manifest = await manifestOf([
    { name: 'ort.wasm', role: 'ort-wasm', url: 'ort/1.0.0/ort.wasm', chunks: [WASM] },
    {
      name: 'encoder.onnx',
      role: 'encoder',
      url: 'models/test-model/r1/encoder.onnx',
      chunks: ENCODER,
    },
    {
      name: 'config.json',
      role: 'config',
      url: 'models/test-model/r1/config.json',
      chunks: [CONFIG],
    },
  ]);
  served = new Map([
    [`${BASE}ort/1.0.0/ort.wasm`, WASM],
    [`${BASE}models/test-model/r1/encoder.onnx.part0`, ENCODER[0] ?? new Uint8Array()],
    [`${BASE}models/test-model/r1/encoder.onnx.part1`, ENCODER[1] ?? new Uint8Array()],
    [`${BASE}models/test-model/r1/config.json`, CONFIG],
  ]);
});

const URLS = () => [...served.keys()];

/** A response whose body arrives in `chunk`-byte pieces, like the network delivers it. */
function streamed(bytes: Uint8Array, status = 200, chunk = 64 * 1024): Response {
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(offset, offset + chunk));
      offset += chunk;
    },
  });
  return new Response(body, { status });
}

/** A fetch that serves `served` with `status`, with per-URL overrides; 404 for anything else. */
function fakeFetch(
  overrides: Readonly<Record<string, (signal: AbortSignal) => Promise<Response>>> = {},
  status = 200,
): FetchLike & ReturnType<typeof vi.fn> {
  return vi.fn((url: string, init: Parameters<FetchLike>[1]) => {
    const override = overrides[url];
    if (override !== undefined) return override(init.signal);
    const bytes = served.get(url);
    return Promise.resolve(
      bytes === undefined ? new Response(null, { status: 404 }) : streamed(bytes, status),
    );
  });
}

function deps(over: Partial<DownloadDeps> & Pick<DownloadDeps, 'caches' | 'fetch'>): DownloadDeps {
  return {
    baseUrl: BASE,
    manifest,
    signal: new AbortController().signal,
    online: () => true,
    ...over,
  };
}

async function failure(promise: Promise<unknown>): Promise<ModelDownloadError> {
  const error: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ModelDownloadError);
  return error as ModelDownloadError;
}

describe('resolvePartUrl', () => {
  it('resolves manifest URLs under the base and refuses anything else', () => {
    expect(resolvePartUrl(BASE, 'models/a/b.json')).toBe(`${BASE}models/a/b.json`);
    for (const foreign of [
      'https://evil.example/x',
      '//evil.example/x',
      '../x',
      'models/../../x',
      'http://app.example/base/x',
    ]) {
      expect(() => resolvePartUrl(BASE, foreign)).toThrow(ModelDownloadError);
    }
  });
});

describe('downloadModel', () => {
  it('stores every verified part under its URL with its content type, reporting progress to the total', async () => {
    const { caches, cache } = fakeCaches();
    const fetch = fakeFetch();
    const { signal } = new AbortController();
    const progress: [number, number][] = [];
    await downloadModel(
      deps({ caches, fetch, signal, onProgress: (done, total) => progress.push([done, total]) }),
    );

    expect([...cache.entries.keys()].sort()).toEqual(URLS().sort());
    for (const [url, bytes] of served) {
      expect(cache.entries.get(url)?.bytes).toEqual(bytes);
    }
    expect(cache.entries.get(`${BASE}ort/1.0.0/ort.wasm`)?.type).toBe('application/wasm');
    expect(cache.entries.get(`${BASE}models/test-model/r1/config.json`)?.type).toBe(
      'application/json',
    );
    expect(cache.entries.get(`${BASE}models/test-model/r1/encoder.onnx.part1`)?.type).toBe(
      'application/octet-stream',
    );
    // Every request went to our origin, one per part, with the signal, asking for the whole file as a range (so the
    // service worker's copy of the answer is a 206 it never stores).
    expect(fetch.mock.calls.map((call) => call[0] as string).sort()).toEqual(URLS().sort());
    for (const call of fetch.mock.calls) {
      expect(call[1]).toEqual({ signal, headers: { Range: 'bytes=0-' } });
      expect((call[1] as Parameters<FetchLike>[1]).signal).toBe(signal);
    }

    const total = manifest.files.reduce((sum, file) => sum + file.bytes, 0);
    expect(progress.length).toBeGreaterThan(manifest.files.length + 1); // the 600 KiB part reports mid-way
    expect(progress.every(([, t]) => t === total)).toBe(true);
    const dones = progress.map(([done]) => done);
    expect(dones).toEqual([...dones].sort((a, b) => a - b));
    expect(dones.at(-1)).toBe(total);
  });

  it('takes a 206 answer to the whole-file range and stores the verified bytes as a plain copy', async () => {
    const { caches, cache } = fakeCaches();
    await downloadModel(deps({ caches, fetch: fakeFetch({}, 206) }));
    expect([...cache.entries.keys()].sort()).toEqual(URLS().sort());
    for (const [url, bytes] of served) {
      expect(cache.entries.get(url)?.bytes).toEqual(bytes);
    }
  });

  it('deletes an earlier model revision or ORT build once the new one is complete', async () => {
    const { caches, cache } = fakeCaches();
    const keep = [`${BASE}assets/index.js`, 'https://app.example/other/models/x'];
    const old = [`${BASE}models/test-model/r0/encoder.onnx`, `${BASE}ort/0.9.0/ort.wasm`];
    for (const url of [...keep, ...old])
      cache.entries.set(url, { bytes: new Uint8Array([1]), type: null });

    await downloadModel(deps({ caches, fetch: fakeFetch() }));
    expect([...cache.entries.keys()].sort()).toEqual([...keep, ...URLS()].sort());
  });

  it('refuses a manifest URL on another origin before any request', async () => {
    const { caches, cache } = fakeCaches();
    const fetch = fakeFetch();
    for (const url of ['https://evil.example/x', '//evil.example/x']) {
      const foreign: ModelManifest = {
        ...manifest,
        files: [
          ...manifest.files,
          {
            name: 'x',
            role: 'tokenizer',
            bytes: 1,
            sha256: '0',
            parts: [{ url, bytes: 1, sha256: '0' }],
          },
        ],
      };
      const error = await failure(downloadModel(deps({ caches, fetch, manifest: foreign })));
      expect(error.reason).toBe('failed');
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(cache.entries.size).toBe(0);
  });

  it('stores nothing when a part fails its SHA-256, deleting files already stored', async () => {
    const { caches, cache } = fakeCaches();
    const wrong = new Uint8Array(CONFIG.length); // the right length, the wrong bytes
    const fetch = fakeFetch({
      [`${BASE}models/test-model/r1/config.json`]: () => Promise.resolve(streamed(wrong)),
    });
    const error = await failure(downloadModel(deps({ caches, fetch })));
    expect(error.reason).toBe('failed');
    expect(error.message).toMatch(/SHA-256/);
    expect(cache.entries.size).toBe(0);
  });

  it('stores nothing when the parts pass but the whole file fails its SHA-256', async () => {
    const { caches, cache } = fakeCaches();
    const fetch = fakeFetch();
    const broken: ModelManifest = {
      ...manifest,
      files: manifest.files.map((file) =>
        file.role === 'encoder' ? { ...file, sha256: 'f'.repeat(64) } : file,
      ),
    };
    const error = await failure(downloadModel(deps({ caches, fetch, manifest: broken })));
    expect(error.reason).toBe('failed');
    expect(error.message).toMatch(/encoder\.onnx failed its SHA-256/);
    expect(cache.entries.size).toBe(0);
  });

  it('fails on an HTTP error, a body that is too long or too short', async () => {
    const url = `${BASE}models/test-model/r1/encoder.onnx.part1`;
    const part = ENCODER[1] ?? new Uint8Array();
    const bodies: Record<string, () => Promise<Response>> = {
      status: () => Promise.resolve(new Response(null, { status: 404 })),
      long: () => Promise.resolve(streamed(new Uint8Array(part.length + 1))),
      short: () => Promise.resolve(streamed(part.slice(1))),
    };
    for (const [kind, body] of Object.entries(bodies)) {
      const { caches, cache } = fakeCaches();
      const error = await failure(
        downloadModel(deps({ caches, fetch: fakeFetch({ [url]: body }) })),
      );
      expect(error.reason, kind).toBe('failed');
      expect(cache.entries.size, kind).toBe(0);
    }
  });

  it('reads a network failure as offline when the device has no connection, failed otherwise', async () => {
    const url = `${BASE}models/test-model/r1/config.json`;
    const fetch = fakeFetch({ [url]: () => Promise.reject(new TypeError('Failed to fetch')) });
    for (const [online, reason] of [
      [false, 'offline'],
      [true, 'failed'],
    ] as const) {
      const { caches, cache } = fakeCaches();
      const error = await failure(downloadModel(deps({ caches, fetch, online: () => online })));
      expect(error.reason).toBe(reason);
      expect(cache.entries.size).toBe(0);
    }
  });

  it('cancels mid-download and deletes every entry, including ones the service worker stored', async () => {
    const { caches, cache } = fakeCaches();
    const controller = new AbortController();
    const configUrl = `${BASE}models/test-model/r1/config.json`;
    // The service worker's CacheFirst route may have stored a part already.
    cache.entries.set(configUrl, { bytes: CONFIG, type: null });
    const unrelated = `${BASE}assets/index.js`;
    cache.entries.set(unrelated, { bytes: new Uint8Array([1]), type: null });

    const fetch = fakeFetch({
      [`${BASE}models/test-model/r1/encoder.onnx.part1`]: (signal) =>
        new Promise<Response>((_, reject) => {
          signal.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
          controller.abort();
        }),
    });
    const error = await failure(downloadModel(deps({ caches, fetch, signal: controller.signal })));
    expect(error.reason).toBe('cancelled');
    expect([...cache.entries.keys()]).toEqual([unrelated]);
  });

  it('does not start when the signal is already aborted', async () => {
    const { caches, cache } = fakeCaches();
    const fetch = fakeFetch();
    const controller = new AbortController();
    controller.abort();
    const error = await failure(downloadModel(deps({ caches, fetch, signal: controller.signal })));
    expect(error.reason).toBe('cancelled');
    expect(fetch).not.toHaveBeenCalled();
    expect(cache.entries.size).toBe(0);
  });
});

describe('hasModel, deleteModel and readModelFiles', () => {
  async function installed(): Promise<{
    readonly caches: CacheStorageLike;
    readonly cache: FakeCache;
  }> {
    const files = fakeCaches();
    await downloadModel(deps({ caches: files.caches, fetch: fakeFetch() }));
    return files;
  }

  it('hasModel is true only while every part is cached', async () => {
    const { caches, cache } = await installed();
    expect(await hasModel({ caches, baseUrl: BASE, manifest })).toBe(true);
    cache.entries.delete(`${BASE}models/test-model/r1/encoder.onnx.part1`);
    expect(await hasModel({ caches, baseUrl: BASE, manifest })).toBe(false);
    expect(await hasModel({ ...fakeCaches(), baseUrl: BASE, manifest })).toBe(false);
  });

  it('deleteModel removes the parts and older models or ORT builds, and keeps everything else', async () => {
    const { caches, cache } = await installed();
    const keep = [
      `${BASE}assets/index.js`,
      `${BASE}index.html`,
      'https://app.example/other/models/x',
    ];
    const old = [`${BASE}models/test-model/r0/encoder.onnx`, `${BASE}ort/0.9.0/ort.wasm`];
    for (const url of [...keep, ...old])
      cache.entries.set(url, { bytes: new Uint8Array([1]), type: null });

    await deleteModel({ caches, baseUrl: BASE, manifest });
    expect([...cache.entries.keys()].sort()).toEqual([...keep].sort());
  });

  it('deleteModel deletes what it can and rejects while an entry is left', async () => {
    const { caches, cache } = await installed();
    const stuck = `${BASE}models/test-model/r1/config.json`;
    cache.undeletable.add(stuck);
    await expect(deleteModel({ caches, baseUrl: BASE, manifest })).rejects.toThrow(
      'could not be deleted',
    );
    expect([...cache.entries.keys()]).toEqual([stuck]);

    cache.undeletable.clear();
    await expect(deleteModel({ caches, baseUrl: BASE, manifest })).resolves.toBeUndefined();
    expect(cache.entries.size).toBe(0);
  });

  it('reads files back whole, re-checking every part', async () => {
    const { caches } = await installed();
    const files = await readModelFiles({ caches, baseUrl: BASE, manifest }, ['encoder', 'config']);
    const encoder = new Uint8Array([...(ENCODER[0] ?? []), ...(ENCODER[1] ?? [])]);
    expect(files.get('encoder')).toEqual(encoder);
    expect(new TextDecoder().decode(files.get('config'))).toBe('{"eos":2}');
    expect(files.has('ort-wasm')).toBe(false);
  });

  it('reads a changed, missing or unknown file as a missing model', async () => {
    const { caches, cache } = await installed();
    const files = { caches, baseUrl: BASE, manifest };
    const part = `${BASE}models/test-model/r1/encoder.onnx.part0`;
    const original = cache.entries.get(part);
    cache.entries.set(part, { bytes: new Uint8Array(ENCODER[0]?.length ?? 0), type: null });
    await expect(readModelFiles(files, ['encoder'])).rejects.toBeInstanceOf(ModelMissingError);

    if (original !== undefined) cache.entries.set(part, original);
    await expect(readModelFiles(files, ['encoder'])).resolves.toBeInstanceOf(Map);
    cache.entries.delete(`${BASE}models/test-model/r1/config.json`);
    await expect(readModelFiles(files, ['config'])).rejects.toBeInstanceOf(ModelMissingError);
    await expect(readModelFiles(files, ['tokenizer'])).rejects.toBeInstanceOf(ModelMissingError);
  });
});
