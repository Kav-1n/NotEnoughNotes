/**
 * Fetches the opt-in handwriting model and the ONNX Runtime files (B10 item 8, ADR-0005 §6, ruling R6).
 *
 *   npm run fetch:models                          copy ORT into public/ort/<version>/, download (or reuse the
 *                                                 SHA-verified cache) and split the model into
 *                                                 public/models/<id>/<revision>/
 *   npm run fetch:models -- --update <revision>   re-pin: download <revision>, rewrite scripts/models.lock.json and
 *                                                 the committed src/features/recognition/manifest.ts, then copy
 *   npm run fetch:models -- --check               fail when manifest.ts drifted from the lock (no network)
 *
 * Every file is checked against its SHA-256 from the lock before it is used. The cache lives in
 * `${XDG_CACHE_HOME:-$HOME/.cache}/NotEnoughNotes/models`, so other worktrees copy instead of downloading. Both output
 * folders are git-ignored: model files are never committed. The files are public (no login, no paid service).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
export const LOCK_PATH = path.join(ROOT_DIR, 'scripts', 'models.lock.json');
export const MANIFEST_PATH = path.join(ROOT_DIR, 'src', 'features', 'recognition', 'manifest.ts');
/** Files over this size are split into parts of at most this many bytes (≤ 20 MB in both SI and binary units). */
export const PART_BYTES = 20_000_000;
const HUB = 'https://huggingface.co';
const SHA256_RE = /^[0-9a-f]{64}$/;
const REVISION_RE = /^[0-9a-f]{40}$/;

export type ModelRole =
  'encoder' | 'decoder' | 'config' | 'generation' | 'preprocessor' | 'tokenizer';
export type OrtRole = 'ort-wasm' | 'ort-glue';

export interface LockPart {
  readonly name: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface LockFile {
  readonly name: string;
  readonly role: ModelRole | OrtRole;
  readonly bytes: number;
  readonly sha256: string;
  readonly license: string;
  readonly parts: readonly LockPart[];
}

export interface LockModelFile extends LockFile {
  /** Path inside the model repository, e.g. `onnx/encoder_model_quantized.onnx`. */
  readonly path: string;
  /** Commit-pinned download URL. */
  readonly url: string;
}

export interface ModelsLock {
  readonly v: 1;
  readonly partBytes: number;
  readonly ort: {
    readonly version: string;
    readonly license: string;
    readonly files: readonly LockFile[];
  };
  readonly model: {
    readonly id: string;
    readonly repo: string;
    readonly revision: string;
    readonly license: string;
    readonly files: readonly LockModelFile[];
  };
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** `${XDG_CACHE_HOME:-$HOME/.cache}/NotEnoughNotes/models` (R6). */
export function cacheRoot(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  const xdg = env.XDG_CACHE_HOME?.trim();
  const base = xdg !== undefined && xdg.length > 0 ? xdg : path.join(home, '.cache');
  return path.join(base, 'NotEnoughNotes', 'models');
}

/** Part file names: the file name itself when it fits in one part, else `<name>.part<i>`. */
export function partNames(name: string, bytes: number, partBytes = PART_BYTES): string[] {
  const count = Math.max(1, Math.ceil(bytes / partBytes));
  if (count === 1) return [name];
  return Array.from({ length: count }, (_, i) => `${name}.part${String(i)}`);
}

/** Splits `bytes` into consecutive parts of at most `partBytes` bytes, each with its name, size and SHA-256. */
export function splitParts(
  name: string,
  bytes: Uint8Array,
  partBytes = PART_BYTES,
): { part: LockPart; data: Uint8Array }[] {
  const names = partNames(name, bytes.byteLength, partBytes);
  return names.map((partName, i) => {
    const data = bytes.subarray(i * partBytes, Math.min(bytes.byteLength, (i + 1) * partBytes));
    return { part: { name: partName, bytes: data.byteLength, sha256: sha256Hex(data) }, data };
  });
}

export function hubUrl(repo: string, revision: string, filePath: string): string {
  return `${HUB}/${repo}/resolve/${revision}/${filePath}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkFile(file: unknown, where: string, errors: string[]): void {
  if (!isRecord(file)) {
    errors.push(`${where}: not an object`);
    return;
  }
  const { name, bytes, sha256, license, parts } = file;
  if (typeof name !== 'string' || name.length === 0 || name.includes('/')) {
    errors.push(`${where}: bad name`);
  }
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0) {
    errors.push(`${where}: bad bytes`);
  }
  if (typeof sha256 !== 'string' || !SHA256_RE.test(sha256)) errors.push(`${where}: bad sha256`);
  if (typeof license !== 'string' || license.length === 0) errors.push(`${where}: no licence`);
  if (!Array.isArray(parts) || parts.length === 0) {
    errors.push(`${where}: no parts`);
    return;
  }
  let total = 0;
  for (const [i, part] of parts.entries()) {
    if (
      !isRecord(part) ||
      typeof part.name !== 'string' ||
      typeof part.bytes !== 'number' ||
      typeof part.sha256 !== 'string' ||
      !SHA256_RE.test(part.sha256) ||
      part.bytes > PART_BYTES
    ) {
      errors.push(`${where}: bad part ${String(i)}`);
      continue;
    }
    total += part.bytes;
  }
  if (typeof bytes === 'number' && total !== bytes) errors.push(`${where}: parts do not add up`);
}

/** Validates the lock's shape; returns the problems (empty when usable). */
export function lockErrors(value: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(value) || value.v !== 1) return ['lock: not a v1 lock'];
  if (value.partBytes !== PART_BYTES) errors.push('lock: partBytes differs from PART_BYTES');
  const { ort, model } = value;
  if (!isRecord(ort) || typeof ort.version !== 'string' || !Array.isArray(ort.files)) {
    errors.push('lock: bad ort');
  } else {
    ort.files.forEach((f, i) => {
      checkFile(f, `ort.files[${String(i)}]`, errors);
    });
  }
  if (
    !isRecord(model) ||
    typeof model.id !== 'string' ||
    typeof model.repo !== 'string' ||
    typeof model.revision !== 'string' ||
    !REVISION_RE.test(model.revision) ||
    !Array.isArray(model.files)
  ) {
    errors.push('lock: bad model (the revision must be a 40-hex commit)');
  } else {
    const { repo, revision } = model;
    model.files.forEach((f, i) => {
      const where = `model.files[${String(i)}]`;
      checkFile(f, where, errors);
      if (!isRecord(f) || typeof f.path !== 'string' || f.url !== hubUrl(repo, revision, f.path)) {
        errors.push(`${where}: the URL is not the commit-pinned ${HUB} URL`);
      }
    });
  }
  return errors;
}

export function readLock(file = LOCK_PATH): ModelsLock {
  const value: unknown = JSON.parse(fs.readFileSync(file, 'utf-8'));
  const errors = lockErrors(value);
  if (errors.length > 0) throw new Error(`fetch:models: invalid lock\n  ${errors.join('\n  ')}`);
  return value as ModelsLock;
}

/**
 * The file list `--update` needs (names, paths, roles, licences, repository): sizes, hashes and parts may be stale
 * or missing, since `--update` recomputes them.
 */
export function readLockSkeleton(file = LOCK_PATH): ModelsLock {
  const value: unknown = JSON.parse(fs.readFileSync(file, 'utf-8'));
  const named = (f: unknown): boolean =>
    isRecord(f) && typeof f.name === 'string' && typeof f.role === 'string';
  if (
    !isRecord(value) ||
    !isRecord(value.ort) ||
    !Array.isArray(value.ort.files) ||
    !value.ort.files.every(named) ||
    !isRecord(value.model) ||
    typeof value.model.repo !== 'string' ||
    typeof value.model.id !== 'string' ||
    !Array.isArray(value.model.files) ||
    !value.model.files.every((f) => named(f) && isRecord(f) && typeof f.path === 'string')
  ) {
    throw new Error('fetch:models: the lock lacks the file list --update needs');
  }
  return value as unknown as ModelsLock;
}

/** Total download in bytes: model plus ORT (`{size}` in the copy, R7). */
export function totalBytes(lock: ModelsLock): number {
  let total = 0;
  for (const f of [...lock.ort.files, ...lock.model.files]) total += f.bytes;
  return total;
}

function q(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function renderFile(file: LockFile, urlBase: string): string {
  const parts = file.parts
    .map((p) =>
      [
        '        {',
        `          url: ${q(`${urlBase}${p.name}`)},`,
        `          bytes: ${String(p.bytes)},`,
        `          sha256: ${q(p.sha256)},`,
        '        },',
      ].join('\n'),
    )
    .join('\n');
  return [
    '    {',
    `      name: ${q(file.name)},`,
    `      role: ${q(file.role)},`,
    `      bytes: ${String(file.bytes)},`,
    `      sha256: ${q(file.sha256)},`,
    '      parts: [',
    parts,
    '      ],',
    '    },',
  ].join('\n');
}

/**
 * The committed `manifest.ts`: URLs relative to `import.meta.env.BASE_URL` (our origin only), sizes and SHA-256 per
 * part and file, already in Prettier's layout (`fetch-models.test.ts` checks that Prettier leaves it unchanged).
 */
export function renderManifest(lock: ModelsLock): string {
  const { model, ort } = lock;
  const ortBase = `ort/${ort.version}/`;
  const modelBase = `models/${model.id}/${model.revision}/`;
  const files = [
    ...ort.files.map((f) => renderFile(f, ortBase)),
    ...model.files.map((f) => renderFile(f, modelBase)),
  ].join('\n');
  return [
    '/**',
    ' * Generated by `npm run fetch:models -- --update <revision>` from `scripts/models.lock.json`; do not edit.',
    ' * URLs are relative to `import.meta.env.BASE_URL`: every file comes from our own origin (B10 item 8).',
    ' */',
    "import type { ModelManifest } from './types';",
    '',
    'export const MODEL_MANIFEST: ModelManifest = {',
    `  id: ${q(model.id)},`,
    `  revision: ${q(model.revision)},`,
    `  license: ${q(model.license)},`,
    `  ortVersion: ${q(ort.version)},`,
    `  bytes: ${String(totalBytes(lock))},`,
    '  files: [',
    files,
    '  ],',
    '};',
    '',
  ].join('\n');
}

export interface FetchDeps {
  readonly fetch: typeof fetch;
  readonly rootDir: string;
  readonly cacheDir: string;
  readonly log: (line: string) => void;
}

function defaultDeps(): FetchDeps {
  return {
    fetch: globalThis.fetch.bind(globalThis),
    rootDir: ROOT_DIR,
    cacheDir: cacheRoot(),
    log: (line) => {
      console.log(line);
    },
  };
}

function writeIfChanged(file: string, data: Uint8Array): boolean {
  if (fs.existsSync(file)) {
    const current = fs.readFileSync(file);
    if (current.byteLength === data.byteLength && sha256Hex(current) === sha256Hex(data))
      return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${String(process.pid)}`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
  return true;
}

async function download(deps: FetchDeps, url: string): Promise<Uint8Array> {
  const response = await deps.fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`fetch:models: ${url} answered ${String(response.status)}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Returns the verified bytes of a model file: from the cache when its SHA matches, else downloaded and cached. */
async function modelFile(
  deps: FetchDeps,
  lock: ModelsLock,
  file: LockModelFile,
): Promise<Uint8Array> {
  const dir = path.join(deps.cacheDir, lock.model.id, lock.model.revision);
  const cached = path.join(dir, file.name);
  if (fs.existsSync(cached)) {
    const bytes = new Uint8Array(fs.readFileSync(cached));
    if (bytes.byteLength === file.bytes && sha256Hex(bytes) === file.sha256) {
      deps.log(`fetch:models: ${file.name} from the cache`);
      return bytes;
    }
    deps.log(`fetch:models: ${file.name} in the cache does not match the lock; downloading again`);
  }
  deps.log(`fetch:models: downloading ${file.url}`);
  const bytes = await download(deps, file.url);
  const sha = sha256Hex(bytes);
  if (bytes.byteLength !== file.bytes || sha !== file.sha256) {
    throw new Error(
      `fetch:models: ${file.name} does not match the lock (got ${String(bytes.byteLength)} bytes, sha256 ${sha}); ` +
        'nothing was stored',
    );
  }
  writeIfChanged(cached, bytes);
  return bytes;
}

function ortSource(rootDir: string, name: string): string {
  return path.join(rootDir, 'node_modules', 'onnxruntime-web', 'dist', name);
}

/** Copies the ORT files and the split model into `public/` (the default mode). */
export async function fetchModels(
  lock: ModelsLock,
  deps: FetchDeps = defaultDeps(),
): Promise<void> {
  const ortDir = path.join(deps.rootDir, 'public', 'ort', lock.ort.version);
  for (const file of lock.ort.files) {
    const source = ortSource(deps.rootDir, file.name);
    if (!fs.existsSync(source)) throw new Error(`fetch:models: ${source} is missing (run npm ci)`);
    const bytes = new Uint8Array(fs.readFileSync(source));
    if (bytes.byteLength !== file.bytes || sha256Hex(bytes) !== file.sha256) {
      throw new Error(
        `fetch:models: the installed onnxruntime-web ${file.name} does not match the lock (ORT ${lock.ort.version})`,
      );
    }
    for (const { part, data } of splitParts(file.name, bytes, lock.partBytes)) {
      writeIfChanged(path.join(ortDir, part.name), data);
    }
  }
  const modelDir = path.join(deps.rootDir, 'public', 'models', lock.model.id, lock.model.revision);
  for (const file of lock.model.files) {
    const bytes = await modelFile(deps, lock, file);
    const parts = splitParts(file.name, bytes, lock.partBytes);
    parts.forEach(({ part, data }, i) => {
      const expected = file.parts[i];
      if (expected?.name !== part.name || expected.sha256 !== part.sha256) {
        throw new Error(`fetch:models: part ${part.name} does not match the lock`);
      }
      writeIfChanged(path.join(modelDir, part.name), data);
    });
  }
  deps.log(
    `fetch:models: ready, ${String(Math.round(totalBytes(lock) / 1e6))} MB in public/ort/${lock.ort.version}/ and ` +
      `public/models/${lock.model.id}/${lock.model.revision}/`,
  );
}

/** Re-pins the model at `revision`: downloads every file, records sizes, SHA-256 and parts, returns the new lock. */
export async function updateLock(
  lock: ModelsLock,
  revision: string,
  deps: FetchDeps = defaultDeps(),
): Promise<ModelsLock> {
  if (!REVISION_RE.test(revision)) throw new Error('fetch:models: --update needs a 40-hex commit');
  const pkg = JSON.parse(
    fs.readFileSync(
      path.join(deps.rootDir, 'node_modules', 'onnxruntime-web', 'package.json'),
      'utf-8',
    ),
  ) as { version: string };
  const ortFiles = lock.ort.files.map((file): LockFile => {
    const bytes = new Uint8Array(fs.readFileSync(ortSource(deps.rootDir, file.name)));
    return {
      ...file,
      bytes: bytes.byteLength,
      sha256: sha256Hex(bytes),
      parts: splitParts(file.name, bytes, PART_BYTES).map((p) => p.part),
    };
  });
  const dir = path.join(deps.cacheDir, lock.model.id, revision);
  const modelFiles: LockModelFile[] = [];
  for (const file of lock.model.files) {
    const url = hubUrl(lock.model.repo, revision, file.path);
    deps.log(`fetch:models: downloading ${url}`);
    const bytes = await download(deps, url);
    writeIfChanged(path.join(dir, file.name), bytes);
    modelFiles.push({
      ...file,
      url,
      bytes: bytes.byteLength,
      sha256: sha256Hex(bytes),
      parts: splitParts(file.name, bytes, PART_BYTES).map((p) => p.part),
    });
  }
  return {
    v: 1,
    partBytes: PART_BYTES,
    ort: { ...lock.ort, version: pkg.version, files: ortFiles },
    model: { ...lock.model, revision, files: modelFiles },
  };
}

/** Formats generated text with the repository's Prettier settings, so `format:check` and `--check` agree. */
export async function formatLike(file: string, text: string): Promise<string> {
  const prettier = await import('prettier');
  const options = (await prettier.resolveConfig(file)) ?? {};
  return prettier.format(text, { ...options, filepath: file });
}

/** True when the committed manifest is what the lock renders to (the `--check` mode and the drift test). */
export async function manifestMatches(lock: ModelsLock, file = MANIFEST_PATH): Promise<boolean> {
  if (!fs.existsSync(file)) return false;
  return fs.readFileSync(file, 'utf-8') === (await formatLike(file, renderManifest(lock)));
}

export async function main(argv: readonly string[]): Promise<number> {
  const at = argv.indexOf('--update');
  if (at >= 0) {
    const lock = await updateLock(readLockSkeleton(), argv[at + 1] ?? '');
    const errors = lockErrors(lock);
    if (errors.length > 0)
      throw new Error(`fetch:models: invalid new lock\n  ${errors.join('\n  ')}`);
    fs.writeFileSync(LOCK_PATH, await formatLike(LOCK_PATH, JSON.stringify(lock, null, 2)));
    fs.writeFileSync(MANIFEST_PATH, await formatLike(MANIFEST_PATH, renderManifest(lock)));
    console.log(`fetch:models: pinned ${lock.model.repo}@${lock.model.revision}`);
  }
  const lock = readLock();
  if (argv.includes('--check')) {
    if (!(await manifestMatches(lock))) {
      console.error(
        'fetch:models: src/features/recognition/manifest.ts drifted from scripts/models.lock.json',
      );
      return 1;
    }
    console.log('fetch:models: manifest.ts matches the lock');
    return 0;
  }
  await fetchModels(lock);
  return 0;
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    },
  );
}
