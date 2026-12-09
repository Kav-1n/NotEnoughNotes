import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MANIFEST_PATH,
  PART_BYTES,
  cacheRoot,
  fetchModels,
  hubUrl,
  lockErrors,
  main,
  manifestMatches,
  partNames,
  readLock,
  sha256Hex,
  splitParts,
  totalBytes,
  updateLock,
  type FetchDeps,
  type LockFile,
  type LockModelFile,
  type ModelsLock,
} from './fetch-models.ts';

const REVISION = 'a'.repeat(40);
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nen-models-test-'));
  tempDirs.push(dir);
  return dir;
}

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function lockFile(name: string, role: LockFile['role'], data: Uint8Array, partBytes: number) {
  return {
    name,
    role,
    bytes: data.byteLength,
    sha256: sha256Hex(data),
    license: 'MIT',
    parts: splitParts(name, data, partBytes).map((p) => p.part),
  };
}

interface Fixture {
  readonly root: string;
  readonly cache: string;
  readonly lock: ModelsLock;
  readonly remote: Map<string, Uint8Array>;
  readonly ort: Uint8Array;
}

/** A tiny lock (4-byte parts) over fake files, a fake `node_modules/onnxruntime-web` and a fake remote. */
function fixture(): Fixture {
  const root = tempDir();
  const cache = tempDir();
  const partBytes = 4;
  const ort = bytesOf('ort-wasm-bytes');
  const glue = bytesOf('glue');
  const dist = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, 'ort.wasm'), ort);
  fs.writeFileSync(path.join(dist, 'ort.mjs'), glue);
  fs.writeFileSync(
    path.join(root, 'node_modules', 'onnxruntime-web', 'package.json'),
    JSON.stringify({ version: '9.9.9' }),
  );
  const remote = new Map<string, Uint8Array>();
  const modelFile = (name: string, role: LockFile['role'], text: string): LockModelFile => {
    const data = bytesOf(text);
    const url = hubUrl('Org/model', REVISION, `onnx/${name}`);
    remote.set(url, data);
    return { ...lockFile(name, role, data, partBytes), path: `onnx/${name}`, url };
  };
  const lock: ModelsLock = {
    v: 1,
    partBytes,
    ort: {
      version: '9.9.9',
      license: 'MIT',
      files: [
        lockFile('ort.wasm', 'ort-wasm', ort, partBytes),
        lockFile('ort.mjs', 'ort-glue', glue, partBytes),
      ],
    },
    model: {
      id: 'tiny',
      repo: 'Org/model',
      revision: REVISION,
      license: 'MIT',
      files: [
        modelFile('encoder.onnx', 'encoder', 'encoder-weights-0123456789'),
        modelFile('tokenizer.json', 'tokenizer', '{"v":1}'),
      ],
    },
  };
  return { root, cache, lock, remote, ort };
}

function deps(f: Fixture, calls: string[], tamper = false): FetchDeps {
  return {
    rootDir: f.root,
    cacheDir: f.cache,
    log: () => undefined,
    fetch: (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      const data = f.remote.get(url);
      if (data === undefined) return Promise.resolve(new Response('missing', { status: 404 }));
      const body = tamper ? bytesOf(`x${new TextDecoder().decode(data).slice(1)}`) : data;
      return Promise.resolve(new Response(body));
    },
  };
}

function concatParts(dir: string, names: readonly string[]): string {
  return names.map((name) => fs.readFileSync(path.join(dir, name), 'utf-8')).join('');
}

describe('the committed lock and manifest', () => {
  it('is a valid lock pinned to a commit on the model hub', () => {
    const lock = readLock();
    expect(lockErrors(lock)).toEqual([]);
    expect(lock.model.revision).toMatch(/^[0-9a-f]{40}$/);
    for (const file of lock.model.files) {
      expect(file.url).toBe(hubUrl(lock.model.repo, lock.model.revision, file.path));
    }
    expect(lock.ort.version).toBe('1.31.1');
  });

  it('matches manifest.ts (no drift)', async () => {
    expect(await manifestMatches(readLock())).toBe(true);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(await main(['--check'])).toBe(0);
    expect(log).toHaveBeenCalledWith('fetch:models: manifest.ts matches the lock');
    log.mockRestore();
  });

  it('names only our own origin in manifest.ts, with the lock total as the download size', () => {
    const lock = readLock();
    const text = fs.readFileSync(MANIFEST_PATH, 'utf-8');
    const urls = [...text.matchAll(/url: '([^']*)'/g)].map((m) => m[1] ?? '');
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).toMatch(/^(ort\/1\.31\.1|models\/[a-z0-9-]+\/[0-9a-f]{40})\/[\w.-]+$/);
      expect(url).not.toContain('//');
      expect(url).not.toContain(':');
    }
    expect(text).not.toMatch(/https?:/);
    expect(text).toContain(`bytes: ${String(totalBytes(lock))},`);
  });
});

describe('parts', () => {
  it('keeps the file name when one part is enough', () => {
    expect(partNames('a.onnx', 10, 20)).toEqual(['a.onnx']);
    expect(partNames('a.onnx', 41, 20)).toEqual(['a.onnx.part0', 'a.onnx.part1', 'a.onnx.part2']);
    expect(PART_BYTES).toBeLessThanOrEqual(20 * 1024 * 1024);
  });

  it('splits into parts no larger than the limit that concatenate to the input', () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ maxLength: 300 }),
        fc.integer({ min: 1, max: 64 }),
        (data, partBytes) => {
          const parts = splitParts('f', data, partBytes);
          expect(parts).toHaveLength(Math.max(1, Math.ceil(data.byteLength / partBytes)));
          const joined = new Uint8Array(data.byteLength);
          let at = 0;
          for (const { part, data: chunk } of parts) {
            expect(part.bytes).toBeLessThanOrEqual(partBytes);
            expect(part.sha256).toBe(sha256Hex(chunk));
            joined.set(chunk, at);
            at += chunk.byteLength;
          }
          expect(at).toBe(data.byteLength);
          expect(joined).toEqual(data);
        },
      ),
    );
  });
});

describe('cacheRoot', () => {
  it('uses XDG_CACHE_HOME when set and ~/.cache otherwise', () => {
    expect(cacheRoot({ XDG_CACHE_HOME: '/x/cache' }, '/home/u')).toBe(
      path.join('/x/cache', 'NotEnoughNotes', 'models'),
    );
    expect(cacheRoot({}, '/home/u')).toBe(
      path.join('/home/u', '.cache', 'NotEnoughNotes', 'models'),
    );
    expect(cacheRoot({ XDG_CACHE_HOME: '  ' }, '/home/u')).toBe(
      path.join('/home/u', '.cache', 'NotEnoughNotes', 'models'),
    );
  });
});

describe('lockErrors', () => {
  const good = (): ModelsLock => {
    const lock = readLock();
    return JSON.parse(JSON.stringify(lock)) as ModelsLock;
  };

  it('rejects a branch instead of a commit, a foreign URL, bad hashes and parts that do not add up', () => {
    expect(lockErrors(null)).toEqual(['lock: not a v1 lock']);
    const branch = good() as { model: { revision: string } };
    branch.model.revision = 'main';
    expect(lockErrors(branch).join()).toContain('40-hex');

    const foreign = good() as unknown as { model: { files: { url: string }[] } };
    const first = foreign.model.files[0];
    if (first === undefined) throw new Error('lock has no model files');
    first.url = 'https://example.com/encoder.onnx';
    expect(lockErrors(foreign).join()).toContain('commit-pinned');

    const badSha = good() as unknown as { ort: { files: { sha256: string }[] } };
    const ort = badSha.ort.files[0];
    if (ort === undefined) throw new Error('lock has no ORT files');
    ort.sha256 = 'nothex';
    expect(lockErrors(badSha).join()).toContain('bad sha256');

    const short = good() as unknown as { model: { files: { bytes: number }[] } };
    const file = short.model.files[0];
    if (file === undefined) throw new Error('lock has no model files');
    file.bytes += 1;
    expect(lockErrors(short).join()).toContain('do not add up');

    const big = good() as unknown as { partBytes: number };
    big.partBytes = PART_BYTES * 2;
    expect(lockErrors(big).join()).toContain('partBytes');
  });
});

describe('fetchModels', () => {
  it('downloads, verifies, caches and splits, then reuses the cache without the network', async () => {
    const f = fixture();
    const calls: string[] = [];
    await fetchModels(f.lock, deps(f, calls));
    expect(calls).toHaveLength(2);

    const modelDir = path.join(f.root, 'public', 'models', 'tiny', REVISION);
    const encoder = f.lock.model.files[0];
    if (encoder === undefined) throw new Error('fixture has no encoder');
    expect(encoder.parts.length).toBeGreaterThan(1);
    expect(
      concatParts(
        modelDir,
        encoder.parts.map((p) => p.name),
      ),
    ).toBe('encoder-weights-0123456789');
    expect(fs.readFileSync(path.join(f.cache, 'tiny', REVISION, 'encoder.onnx'), 'utf-8')).toBe(
      'encoder-weights-0123456789',
    );
    const ortDir = path.join(f.root, 'public', 'ort', '9.9.9');
    const ortFile = f.lock.ort.files[0];
    if (ortFile === undefined) throw new Error('fixture has no ORT file');
    expect(
      concatParts(
        ortDir,
        ortFile.parts.map((p) => p.name),
      ),
    ).toBe('ort-wasm-bytes');

    const again: string[] = [];
    await fetchModels(f.lock, deps(f, again));
    expect(again).toEqual([]);
  });

  it('downloads again when the cached copy does not match the lock', async () => {
    const f = fixture();
    await fetchModels(f.lock, deps(f, []));
    fs.writeFileSync(path.join(f.cache, 'tiny', REVISION, 'encoder.onnx'), 'corrupt');
    const calls: string[] = [];
    await fetchModels(f.lock, deps(f, calls));
    expect(calls).toHaveLength(1);
    expect(fs.readFileSync(path.join(f.cache, 'tiny', REVISION, 'encoder.onnx'), 'utf-8')).toBe(
      'encoder-weights-0123456789',
    );
  });

  it('stores nothing when a download does not match its SHA-256', async () => {
    const f = fixture();
    await expect(fetchModels(f.lock, deps(f, [], true))).rejects.toThrow(/does not match the lock/);
    expect(fs.existsSync(path.join(f.cache, 'tiny'))).toBe(false);
    expect(fs.existsSync(path.join(f.root, 'public', 'models'))).toBe(false);
  });

  it('fails on a missing remote file and on an installed ORT that differs from the lock', async () => {
    const f = fixture();
    f.remote.clear();
    await expect(fetchModels(f.lock, deps(f, []))).rejects.toThrow(/answered 404/);

    const g = fixture();
    fs.writeFileSync(path.join(g.root, 'node_modules', 'onnxruntime-web', 'dist', 'ort.wasm'), 'x');
    await expect(fetchModels(g.lock, deps(g, []))).rejects.toThrow(/onnxruntime-web/);
  });
});

describe('updateLock', () => {
  it('pins a commit: sizes, hashes and parts from the downloaded files and the installed ORT', async () => {
    const f = fixture();
    const calls: string[] = [];
    const next = await updateLock(f.lock, REVISION, deps(f, calls));
    expect(calls).toHaveLength(2);
    expect(next.partBytes).toBe(PART_BYTES);
    expect(next.ort.version).toBe('9.9.9');
    expect(next.ort.files[0]?.sha256).toBe(sha256Hex(f.ort));
    expect(next.model.files.map((file) => file.parts.length)).toEqual([1, 1]);
    expect(next.model.files[0]?.sha256).toBe(f.lock.model.files[0]?.sha256);
    expect(lockErrors(next)).toEqual([]);
    expect(fs.existsSync(path.join(f.cache, 'tiny', REVISION, 'tokenizer.json'))).toBe(true);
  });

  it('refuses anything but a 40-hex commit', async () => {
    const f = fixture();
    await expect(updateLock(f.lock, 'main', deps(f, []))).rejects.toThrow(/40-hex/);
  });
});
