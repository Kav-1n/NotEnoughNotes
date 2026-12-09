/**
 * Model files (B10 items 8 and 9): download, verify, cache, read back and remove the files of `manifest.ts`. The
 * download and the reads run in the recognition worker, so the hashing and the 83 MB of bytes stay off the main
 * thread; `hasModel` and `deleteModel` also run on the main thread. Every URL comes from the manifest, relative to our
 * origin's `BASE_URL`: one that resolves anywhere else is refused before any request. Verified bytes are stored under
 * their URLs in B14's `nen-models` cache, so the service worker's CacheFirst route serves them offline; they are the
 * only copy there (see `WHOLE_FILE`).
 */
import { sha256Hex } from '@/lib/sha256';
import { MODELS_CACHE } from './constants';
import type { ManifestFile, ManifestPart, ManifestRole, ModelManifest } from './types';

/** The part of a `Cache` the files use (structural, so tests pass fakes). */
export interface CacheLike {
  match(request: string): Promise<Response | undefined>;
  put(request: string, response: Response): Promise<void>;
  delete(request: string): Promise<boolean>;
  keys(): Promise<readonly { readonly url: string }[]>;
}

export interface CacheStorageLike {
  open(name: string): Promise<CacheLike>;
}

export type FetchLike = (
  url: string,
  init: { readonly signal: AbortSignal; readonly headers: Readonly<Record<string, string>> },
) => Promise<Response>;

export interface ModelFilesDeps {
  readonly caches: CacheStorageLike;
  /** Absolute: our origin plus `BASE_URL` (`https://host/base/`). */
  readonly baseUrl: string;
  readonly manifest: ModelManifest;
  /** Test seam; `sha256Hex` by default. */
  readonly digest?: (bytes: Uint8Array) => Promise<string>;
}

export interface DownloadDeps extends ModelFilesDeps {
  readonly fetch: FetchLike;
  readonly signal: AbortSignal;
  /** `false` when the device reports no connection (a failed request then reads as `offline`). */
  readonly online: () => boolean;
  /** Bytes verified or received so far, of `manifest.bytes`. */
  readonly onProgress?: (done: number, total: number) => void;
}

export type DownloadFailure = 'failed' | 'offline' | 'cancelled';

/** A download that did not finish; nothing of it stays in the cache. */
export class ModelDownloadError extends Error {
  override readonly name = 'ModelDownloadError';
  constructor(
    readonly reason: DownloadFailure,
    message: string,
  ) {
    super(message);
  }
}

/** A cached file is gone or no longer matches its SHA-256. */
export class ModelMissingError extends Error {
  override readonly name = 'ModelMissingError';
}

/** Progress is reported at most once per this many received bytes (and at every part's end). */
const PROGRESS_STEP_BYTES = 256 * 1024;

/**
 * Every part is requested whole as a range. The server answers 206 with the full file; a host that ignores ranges
 * answers 200, as before. The service worker's route for these files (vite.config.ts) stores no network answer at all,
 * and the Cache API refuses a 206 anyway, so the service worker keeps no copy of its own: its fetch outlives the page's
 * abort, and a late copy would survive a cancel's clean-up, a failed hash or a 200 page from a captive portal. The
 * verified copy this file stores is the only one.
 */
const WHOLE_FILE: Readonly<Record<string, string>> = { Range: 'bytes=0-' };

/** Resolves a manifest URL against the base; anything outside our origin's `BASE_URL` throws. */
export function resolvePartUrl(baseUrl: string, relative: string): string {
  const base = new URL(baseUrl);
  const url = new URL(relative, base);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
    throw new ModelDownloadError('failed', `recognition: ${relative} is not on this origin`);
  }
  return url.href;
}

/** Every part URL of the manifest, resolved (throws before any request when one is foreign). */
export function partUrls(deps: Pick<ModelFilesDeps, 'baseUrl' | 'manifest'>): string[] {
  return deps.manifest.files.flatMap((file) =>
    file.parts.map((part) => resolvePartUrl(deps.baseUrl, part.url)),
  );
}

function contentType(name: string): string {
  if (name.endsWith('.wasm')) return 'application/wasm';
  if (name.endsWith('.mjs') || name.endsWith('.js')) return 'text/javascript';
  if (name.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

function concat(chunks: readonly Uint8Array[], length: number): Uint8Array {
  if (chunks.length === 1 && chunks[0]?.length === length) return chunks[0];
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function verified(
  digest: (bytes: Uint8Array) => Promise<string>,
  bytes: Uint8Array,
  expected: { readonly bytes: number; readonly sha256: string },
): Promise<boolean> {
  return bytes.length === expected.bytes && (await digest(bytes)) === expected.sha256;
}

/** Reads a response body into exactly `part.bytes` bytes, reporting received bytes as they arrive. */
async function readBody(
  response: Response,
  part: ManifestPart,
  onBytes: (received: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const body = response.body;
  if (body === null) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    onBytes(bytes.length);
    return bytes;
  }
  const out = new Uint8Array(part.bytes);
  const reader = body.getReader();
  let offset = 0;
  let reported = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > out.length) {
      await reader.cancel().catch(() => undefined);
      throw new ModelDownloadError('failed', `recognition: ${part.url} is longer than expected`);
    }
    out.set(value, offset);
    offset += value.length;
    if (offset - reported >= PROGRESS_STEP_BYTES) {
      reported = offset;
      onBytes(offset);
    }
  }
  if (offset !== part.bytes) {
    throw new ModelDownloadError('failed', `recognition: ${part.url} is shorter than expected`);
  }
  onBytes(offset);
  return out;
}

async function deleteUrls(cache: CacheLike, urls: readonly string[]): Promise<void> {
  await Promise.all(urls.map((url) => cache.delete(url).catch(() => false)));
}

function failureOf(error: unknown, deps: DownloadDeps): ModelDownloadError {
  if (deps.signal.aborted) return new ModelDownloadError('cancelled', 'recognition: cancelled');
  if (error instanceof ModelDownloadError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new ModelDownloadError(deps.online() ? 'failed' : 'offline', message);
}

/**
 * Downloads every part from our origin, checks each part's and each file's SHA-256, and stores the verified bytes
 * under their URLs. Any failure (a mismatch, a network error, `signal` aborted) deletes every entry of the manifest
 * and throws a `ModelDownloadError`: an unfinished download leaves nothing behind.
 */
export async function downloadModel(deps: DownloadDeps): Promise<void> {
  const urls = partUrls(deps);
  const digest = deps.digest ?? sha256Hex;
  const total = deps.manifest.files.reduce((sum, file) => sum + file.bytes, 0);
  const cache = await deps.caches.open(MODELS_CACHE);
  let done = 0;
  try {
    for (const file of deps.manifest.files) {
      const parts: Uint8Array<ArrayBuffer>[] = [];
      for (const part of file.parts) {
        if (deps.signal.aborted)
          throw new ModelDownloadError('cancelled', 'recognition: cancelled');
        const url = resolvePartUrl(deps.baseUrl, part.url);
        const response = await deps.fetch(url, { signal: deps.signal, headers: WHOLE_FILE });
        if (!response.ok) {
          throw new ModelDownloadError(
            'failed',
            `recognition: ${url} answered ${String(response.status)}`,
          );
        }
        const start = done;
        const bytes = await readBody(response, part, (received) => {
          deps.onProgress?.(start + received, total);
        });
        if (!(await verified(digest, bytes, part))) {
          throw new ModelDownloadError(
            'failed',
            `recognition: ${part.url} failed its SHA-256 check`,
          );
        }
        parts.push(bytes);
        done += part.bytes;
      }
      // A one-part file whose part hash is the file hash is already checked.
      const single = file.parts.length === 1 && file.parts[0]?.sha256 === file.sha256;
      if (!single && !(await verified(digest, concat(parts, file.bytes), file))) {
        throw new ModelDownloadError(
          'failed',
          `recognition: ${file.name} failed its SHA-256 check`,
        );
      }
      for (const [index, part] of file.parts.entries()) {
        const bytes = parts[index];
        if (bytes === undefined) continue;
        await cache.put(
          resolvePartUrl(deps.baseUrl, part.url),
          new Response(bytes, { headers: { 'Content-Type': contentType(file.name) } }),
        );
      }
    }
  } catch (error: unknown) {
    await deleteUrls(cache, urls);
    throw failureOf(error, deps);
  }
  // The new model is complete: an earlier revision or ORT build only takes space now.
  const current = new Set(urls);
  await deleteUrls(
    cache,
    (await modelEntries(cache, deps.baseUrl).catch(() => [])).filter((url) => !current.has(url)),
  );
}

/** True when every part of the manifest is cached (bodies are not read). */
export async function hasModel(deps: ModelFilesDeps): Promise<boolean> {
  const cache = await deps.caches.open(MODELS_CACHE);
  for (const url of partUrls(deps)) {
    if ((await cache.match(url)) === undefined) return false;
  }
  return true;
}

/** Every cached URL under `<base>models/` or `<base>ort/`, whichever model or ORT build it belongs to. */
async function modelEntries(cache: CacheLike, baseUrl: string): Promise<string[]> {
  const base = new URL(baseUrl).href;
  const prefixes = [`${base}models/`, `${base}ort/`];
  return (await cache.keys())
    .map((request) => request.url)
    .filter((url) => prefixes.some((prefix) => url.startsWith(prefix)));
}

/**
 * Deletes every part of the manifest, and every other entry under `<base>models/` and `<base>ort/` (an earlier model
 * revision or ORT version). Rejects when an entry is still there afterwards (a delete the cache refused, or a download
 * in another tab that stored one meanwhile), so a removal never reports files gone that are not.
 */
export async function deleteModel(deps: ModelFilesDeps): Promise<void> {
  const cache = await deps.caches.open(MODELS_CACHE);
  const stale = await modelEntries(cache, deps.baseUrl);
  await deleteUrls(cache, [...new Set([...partUrls(deps), ...stale])]);
  const left = await modelEntries(cache, deps.baseUrl);
  if (left.length > 0) {
    throw new Error(`recognition: ${String(left.length)} model files could not be deleted`);
  }
}

async function readFile(
  cache: CacheLike,
  deps: ModelFilesDeps,
  file: ManifestFile,
  digest: (bytes: Uint8Array) => Promise<string>,
): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for (const part of file.parts) {
    const response = await cache.match(resolvePartUrl(deps.baseUrl, part.url));
    if (response === undefined)
      throw new ModelMissingError(`recognition: ${part.url} is not cached`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!(await verified(digest, bytes, part))) {
      throw new ModelMissingError(`recognition: ${part.url} no longer matches its SHA-256`);
    }
    parts.push(bytes);
  }
  return concat(parts, file.bytes);
}

/**
 * Reads the cached files of `roles` back, re-checking every part's SHA-256 (the cache is the only copy); throws
 * `ModelMissingError` when a part is gone or changed.
 */
export async function readModelFiles(
  deps: ModelFilesDeps,
  roles: readonly ManifestRole[],
): Promise<Map<ManifestRole, Uint8Array>> {
  const cache = await deps.caches.open(MODELS_CACHE);
  const digest = deps.digest ?? sha256Hex;
  const out = new Map<ManifestRole, Uint8Array>();
  for (const role of roles) {
    const file = deps.manifest.files.find((f) => f.role === role);
    if (file === undefined) throw new ModelMissingError(`recognition: the manifest has no ${role}`);
    out.set(role, await readFile(cache, deps, file, digest));
  }
  return out;
}
