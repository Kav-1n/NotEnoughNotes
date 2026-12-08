import type { Clock } from '@/lib/clock';
import {
  CHANGES_PAGE_SIZE,
  MEDIA_TIMEOUT_BASE_MS,
  MEDIA_TIMEOUT_PER_MB_MS,
  METADATA_TIMEOUT_MS,
} from '../config';
import type { SyncFetch, SyncTimers } from '../engine/types';
import { withBackoff } from './backoff';
import {
  AbortedError,
  AuthError,
  classifyResponse,
  FatalError,
  isAbort,
  NotFoundError,
  RetryableError,
} from './errors';
import type { DriveQuery } from './query';

/**
 * Typed Drive v3 REST over the injected `fetch` only (ADR-0004 §3–§7, §12; B11 Deliverable 2).
 * Every call takes an `AbortSignal`, has a timeout on the injected timers, asks the auth provider
 * for a token per request (Authorization header only), and returns the response `Date`.
 */

export const DRIVE_ORIGINS = ['https://www.googleapis.com'] as const;
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = DRIVE_ORIGINS[0];
const UPLOAD_PREFIX = `${API}/upload/drive/v3/files`;

export const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const FILE_FIELDS =
  'id,name,mimeType,parents,trashed,appProperties,size,sha256Checksum,createdTime';
export const CHANGES_FIELDS =
  'nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,parents,trashed,appProperties,size,sha256Checksum,createdTime))';
const MB = 1024 * 1024;

export interface DriveFile {
  readonly id: string;
  readonly name: string;
  readonly mimeType?: string | undefined;
  readonly parents?: readonly string[] | undefined;
  readonly trashed?: boolean | undefined;
  readonly appProperties?: Readonly<Record<string, string>> | undefined;
  readonly size?: string | undefined;
  readonly sha256Checksum?: string | undefined;
  readonly createdTime?: string | undefined;
}

export interface DriveResult<T> {
  readonly value: T;
  /** Server time of the response (`Date` header) in ms, or the local estimate. */
  readonly date: number;
}

export interface DriveChange {
  readonly fileId: string;
  readonly removed: boolean;
  readonly file?: DriveFile | undefined;
}

export interface ChangesPage {
  readonly changes: readonly DriveChange[];
  readonly nextPageToken?: string | undefined;
  readonly newStartPageToken?: string | undefined;
}

export interface CreateMeta {
  readonly id?: string | undefined;
  readonly name: string;
  readonly parents: readonly string[];
  readonly mimeType: string;
  readonly appProperties?: Readonly<Record<string, string>> | undefined;
}

export interface UpdatePatch {
  readonly trashed?: boolean;
  readonly name?: string;
  readonly appProperties?: Readonly<Record<string, string | null>>;
}

export interface CallOptions {
  readonly signal?: AbortSignal | undefined;
  /** Retry `RetryableError`s with backoff (default true). */
  readonly retry?: boolean;
}

export type UploadProgress =
  | { readonly done: true; readonly file: DriveFile }
  | { readonly done: false; readonly nextOffset: number };

export interface DriveClient {
  createMultipart(
    meta: CreateMeta,
    body: Uint8Array,
    options?: CallOptions,
  ): Promise<DriveResult<DriveFile>>;
  createFolder(
    meta: Omit<CreateMeta, 'mimeType'>,
    options?: CallOptions,
  ): Promise<DriveResult<DriveFile>>;
  createResumable(
    meta: CreateMeta,
    size: number,
    options?: CallOptions,
  ): Promise<DriveResult<string>>;
  uploadChunk(
    sessionUri: string,
    chunk: Uint8Array,
    offset: number,
    total: number,
    options?: CallOptions,
  ): Promise<DriveResult<UploadProgress>>;
  querySession(
    sessionUri: string,
    total: number,
    options?: CallOptions,
  ): Promise<DriveResult<UploadProgress>>;
  get(fileId: string, options?: CallOptions): Promise<DriveResult<DriveFile>>;
  getMedia(
    fileId: string,
    options?: CallOptions & {
      readonly range?: readonly [number, number] | undefined;
      readonly expectedBytes?: number | undefined;
    },
  ): Promise<DriveResult<Uint8Array>>;
  list(
    query: DriveQuery,
    options?: CallOptions & { readonly orderBy?: string },
  ): Promise<DriveResult<DriveFile[]>>;
  update(
    fileId: string,
    patch: UpdatePatch,
    options?: CallOptions,
  ): Promise<DriveResult<DriveFile>>;
  updateMedia(
    fileId: string,
    body: Uint8Array,
    mimeType: string,
    options?: CallOptions,
  ): Promise<DriveResult<DriveFile>>;
  delete(fileId: string, options?: CallOptions): Promise<DriveResult<null>>;
  generateIds(count: number, options?: CallOptions): Promise<DriveResult<string[]>>;
  getStartPageToken(options?: CallOptions): Promise<DriveResult<string>>;
  listChanges(pageToken: string, options?: CallOptions): Promise<DriveResult<ChangesPage>>;
  userinfo(options?: CallOptions): Promise<DriveResult<{ sub: string; email: string }>>;
  /** Local estimate of the server clock (last `Date` header skew applied to `clock.now()`). */
  serverNow(): number;
}

export interface DriveClientDeps {
  readonly fetch: SyncFetch;
  readonly getAccessToken: () => Promise<string | null>;
  readonly clock: Clock;
  readonly timers: SyncTimers;
  readonly random: () => number;
  /**
   * Awaited right before every attempt of every request and again after each response (B11-fix
   * ruling 17, ARCHITECTURE §9 E4): the engine passes `Scheduler.quiet`, so no Drive request
   * starts during Pencil contact, and the work after a request that was already in flight waits
   * for the contact to end. It rejects with an `AbortError` when the signal aborts. The wait
   * never counts against a request's timeout.
   */
  readonly gate?: ((signal: AbortSignal | undefined) => Promise<void>) | undefined;
}

type Expect = 'json' | 'bytes' | 'none' | 'session' | 'upload';

interface Exchange {
  readonly method: string;
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: Uint8Array | string;
  readonly expect: Expect;
  readonly timeoutMs: number;
  readonly changesList?: boolean;
}

interface ExchangeResult {
  readonly status: number;
  readonly data: unknown;
  readonly headers: Headers;
  readonly date: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined | null {
  return value === undefined ? undefined : typeof value === 'string' ? value : null;
}

/** Validates a Drive file resource; `null` when it is malformed. */
export function parseDriveFile(raw: unknown): DriveFile | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || raw.id.length === 0) {
    return null;
  }
  const name = optionalString(raw.name);
  const mimeType = optionalString(raw.mimeType);
  const size = optionalString(raw.size);
  const sha = optionalString(raw.sha256Checksum);
  const created = optionalString(raw.createdTime);
  if (name === null || mimeType === null || size === null || sha === null || created === null) {
    return null;
  }
  if (raw.trashed !== undefined && typeof raw.trashed !== 'boolean') {
    return null;
  }
  let parents: string[] | undefined;
  if (raw.parents !== undefined) {
    if (!Array.isArray(raw.parents) || !raw.parents.every((p) => typeof p === 'string')) {
      return null;
    }
    parents = [...raw.parents];
  }
  let appProperties: Record<string, string> | undefined;
  if (raw.appProperties !== undefined) {
    if (!isRecord(raw.appProperties)) {
      return null;
    }
    appProperties = {};
    for (const [key, value] of Object.entries(raw.appProperties)) {
      if (typeof value === 'string') {
        appProperties[key] = value;
      }
    }
  }
  return {
    id: raw.id,
    name: name ?? '',
    ...(mimeType !== undefined ? { mimeType } : {}),
    ...(parents !== undefined ? { parents } : {}),
    ...(raw.trashed !== undefined ? { trashed: raw.trashed } : {}),
    ...(appProperties !== undefined ? { appProperties } : {}),
    ...(size !== undefined ? { size } : {}),
    ...(sha !== undefined ? { sha256Checksum: sha } : {}),
    ...(created !== undefined ? { createdTime: created } : {}),
  };
}

function malformed(): RetryableError {
  return new RetryableError(null, 'malformed');
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function containsSequence(haystack: Uint8Array, needle: Uint8Array): boolean {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        continue outer;
      }
    }
    return true;
  }
  return false;
}

export function mediaTimeoutMs(bytes: number): number {
  return MEDIA_TIMEOUT_BASE_MS + Math.ceil(Math.max(bytes, 0) / MB) * MEDIA_TIMEOUT_PER_MB_MS;
}

function parseUploadProgress(result: ExchangeResult): UploadProgress {
  if (result.status === 308) {
    const range = result.headers.get('range');
    const match = range === null ? null : /bytes=0-(\d+)/.exec(range);
    return { done: false, nextOffset: match?.[1] === undefined ? 0 : Number(match[1]) + 1 };
  }
  const file = parseDriveFile(result.data);
  if (file === null) {
    throw malformed();
  }
  return { done: true, file };
}

export function createDriveClient(deps: DriveClientDeps): DriveClient {
  let skewMs = 0;
  const encoder = new TextEncoder();

  function serverNow(): number {
    return deps.clock.now() + skewMs;
  }

  async function exchangeOnce(
    ex: Exchange,
    token: string,
    signal: AbortSignal | undefined,
  ): Promise<ExchangeResult> {
    if (signal?.aborted === true) {
      throw new AbortedError();
    }
    const controller = new AbortController();
    let timedOut = false;
    const onAbort = (): void => {
      controller.abort();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = deps.timers.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ex.timeoutMs);
    const fail = (): never => {
      if (signal?.aborted === true) {
        throw new AbortedError();
      }
      throw new RetryableError(null, timedOut ? 'timeout' : 'network');
    };
    try {
      let response: Response;
      try {
        const init: RequestInit = {
          method: ex.method,
          headers: { ...ex.headers, Authorization: `Bearer ${token}` },
          signal: controller.signal,
        };
        if (ex.body !== undefined) {
          init.body = typeof ex.body === 'string' ? ex.body : (ex.body as Uint8Array<ArrayBuffer>);
        }
        response = await deps.fetch(new Request(ex.url, init));
      } catch {
        return fail();
      }
      const dateHeader = response.headers.get('date');
      const parsedDate = dateHeader === null ? Number.NaN : Date.parse(dateHeader);
      if (!Number.isNaN(parsedDate)) {
        skewMs = parsedDate - deps.clock.now();
      }
      const date = Number.isNaN(parsedDate) ? serverNow() : parsedDate;
      const ok =
        (response.status >= 200 && response.status < 300) ||
        (response.status === 308 && (ex.expect === 'upload' || ex.expect === 'session'));
      let data: unknown = null;
      try {
        if (!ok || ex.expect === 'json' || (ex.expect === 'upload' && response.status !== 308)) {
          const text = await response.text();
          data = text.length > 0 ? (JSON.parse(text) as unknown) : null;
        } else if (ex.expect === 'bytes') {
          data = new Uint8Array(await response.arrayBuffer());
        } else {
          await response.body?.cancel();
        }
      } catch (error: unknown) {
        if (controller.signal.aborted) {
          return fail();
        }
        if (ok) {
          throw error instanceof SyntaxError ? malformed() : new RetryableError(null, 'network');
        }
        data = null;
      }
      return { status: response.status, data, headers: response.headers, date };
    } finally {
      deps.timers.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /** Waits at `deps.gate` (ruling 17); an abort while waiting is an `AbortedError`. */
  async function passGate(
    gate: (signal: AbortSignal | undefined) => Promise<void>,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    try {
      await gate(signal);
    } catch (error: unknown) {
      throw isAbort(error) ? new AbortedError() : error;
    }
  }

  async function exchange(ex: Exchange, signal: AbortSignal | undefined): Promise<ExchangeResult> {
    const gate = deps.gate;
    for (let authAttempt = 0; ; authAttempt++) {
      const token = await deps.getAccessToken();
      if (token === null || token.length === 0) {
        throw new AuthError(null, 'noToken');
      }
      if (gate !== undefined) {
        // Ruling 17: every attempt (each retry, page and chunk) starts only outside contact; the
        // fetch follows in the same turn.
        await passGate(gate, signal);
      }
      const result = await exchangeOnce(ex, token, signal);
      if (gate !== undefined) {
        // Ruling 17: a request in flight when a contact began finishes; the work after it waits.
        await passGate(gate, signal);
      }
      const ok =
        (result.status >= 200 && result.status < 300) ||
        (result.status === 308 && (ex.expect === 'upload' || ex.expect === 'session'));
      if (ok) {
        return result;
      }
      if (result.status === 401 && authAttempt === 0) {
        continue;
      }
      throw classifyResponse({
        status: result.status,
        body: result.data,
        retryAfter: result.headers.get('retry-after'),
        wwwAuthenticate: result.headers.get('www-authenticate'),
        changesList: ex.changesList === true,
        now: result.date,
      });
    }
  }

  function call<T>(options: CallOptions | undefined, run: () => Promise<T>): Promise<T> {
    if (options?.retry === false) {
      return run();
    }
    return withBackoff(() => run(), {
      timers: deps.timers,
      random: deps.random,
      signal: options?.signal,
    });
  }

  function fileResult(result: ExchangeResult): DriveResult<DriveFile> {
    const file = parseDriveFile(result.data);
    if (file === null) {
      throw malformed();
    }
    return { value: file, date: result.date };
  }

  function checkSession(sessionUri: string): void {
    if (!sessionUri.startsWith(`${UPLOAD_PREFIX}?`)) {
      throw new FatalError(null, 'badSessionUri');
    }
  }

  function metaJson(meta: CreateMeta): string {
    return JSON.stringify({
      ...(meta.id !== undefined ? { id: meta.id } : {}),
      name: meta.name,
      parents: meta.parents,
      mimeType: meta.mimeType,
      ...(meta.appProperties !== undefined ? { appProperties: meta.appProperties } : {}),
    });
  }

  function boundaryFor(body: Uint8Array): string {
    for (;;) {
      const a = Math.floor(deps.random() * 0xffff_ffff).toString(16);
      const b = Math.floor(deps.random() * 0xffff_ffff).toString(16);
      const boundary = `nen_${a}_${b}`;
      if (!containsSequence(body, encoder.encode(`--${boundary}`))) {
        return boundary;
      }
    }
  }

  return {
    serverNow,

    createMultipart(meta, body, options) {
      return call(options, async () => {
        const boundary = boundaryFor(body);
        const head = encoder.encode(
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaJson(meta)}\r\n--${boundary}\r\nContent-Type: ${meta.mimeType}\r\n\r\n`,
        );
        const tail = encoder.encode(`\r\n--${boundary}--`);
        const result = await exchange(
          {
            method: 'POST',
            url: `${UPLOAD_PREFIX}?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`,
            headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
            body: concatBytes([head, body, tail]),
            expect: 'json',
            timeoutMs: mediaTimeoutMs(body.byteLength),
          },
          options?.signal,
        );
        return fileResult(result);
      });
    },

    createFolder(meta, options) {
      return call(options, async () => {
        const result = await exchange(
          {
            method: 'POST',
            url: `${API}/drive/v3/files?fields=${encodeURIComponent(FILE_FIELDS)}`,
            headers: { 'Content-Type': 'application/json; charset=UTF-8' },
            body: metaJson({ ...meta, mimeType: FOLDER_MIME }),
            expect: 'json',
            timeoutMs: METADATA_TIMEOUT_MS,
          },
          options?.signal,
        );
        return fileResult(result);
      });
    },

    createResumable(meta, size, options) {
      return call(options, async () => {
        const result = await exchange(
          {
            method: 'POST',
            url: `${UPLOAD_PREFIX}?uploadType=resumable&fields=${encodeURIComponent(FILE_FIELDS)}`,
            headers: {
              'Content-Type': 'application/json; charset=UTF-8',
              'X-Upload-Content-Type': meta.mimeType,
              'X-Upload-Content-Length': String(size),
            },
            body: metaJson(meta),
            expect: 'session',
            timeoutMs: METADATA_TIMEOUT_MS,
          },
          options?.signal,
        );
        const location = result.headers.get('location');
        if (location === null) {
          throw malformed();
        }
        checkSession(location);
        return { value: location, date: result.date };
      });
    },

    uploadChunk(sessionUri, chunk, offset, total, options) {
      checkSession(sessionUri);
      return call({ ...options, retry: false }, async () => {
        const end = offset + chunk.byteLength - 1;
        const result = await exchange(
          {
            method: 'PUT',
            url: sessionUri,
            headers: { 'Content-Range': `bytes ${String(offset)}-${String(end)}/${String(total)}` },
            body: chunk,
            expect: 'upload',
            timeoutMs: mediaTimeoutMs(chunk.byteLength),
          },
          options?.signal,
        );
        return { value: parseUploadProgress(result), date: result.date };
      });
    },

    querySession(sessionUri, total, options) {
      checkSession(sessionUri);
      return call(options, async () => {
        try {
          const result = await exchange(
            {
              method: 'PUT',
              url: sessionUri,
              headers: { 'Content-Range': `bytes */${String(total)}` },
              expect: 'upload',
              timeoutMs: METADATA_TIMEOUT_MS,
            },
            options?.signal,
          );
          return { value: parseUploadProgress(result), date: result.date };
        } catch (error: unknown) {
          if (error instanceof FatalError && error.status === 410) {
            throw new NotFoundError(410, 'sessionExpired');
          }
          throw error;
        }
      });
    },

    get(fileId, options) {
      return call(options, async () => {
        const result = await exchange(
          {
            method: 'GET',
            url: `${API}/drive/v3/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent(FILE_FIELDS)}`,
            expect: 'json',
            timeoutMs: METADATA_TIMEOUT_MS,
          },
          options?.signal,
        );
        return fileResult(result);
      });
    },

    getMedia(fileId, options) {
      return call(options, async () => {
        const range = options?.range;
        const result = await exchange(
          {
            method: 'GET',
            url: `${API}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
            ...(range !== undefined
              ? { headers: { Range: `bytes=${String(range[0])}-${String(range[1])}` } }
              : {}),
            expect: 'bytes',
            timeoutMs: mediaTimeoutMs(
              range !== undefined ? range[1] - range[0] + 1 : (options?.expectedBytes ?? 0),
            ),
          },
          options?.signal,
        );
        if (!(result.data instanceof Uint8Array)) {
          throw malformed();
        }
        return { value: result.data, date: result.date };
      });
    },

    async list(query, options) {
      const files: DriveFile[] = [];
      let pageToken: string | undefined;
      let date: number;
      do {
        const token = pageToken;
        const result = await call(options, () =>
          exchange(
            {
              method: 'GET',
              url:
                `${API}/drive/v3/files?q=${encodeURIComponent(query.text)}` +
                `&fields=${encodeURIComponent(`nextPageToken,files(${FILE_FIELDS})`)}` +
                `&pageSize=${String(CHANGES_PAGE_SIZE)}&spaces=drive` +
                (options?.orderBy !== undefined
                  ? `&orderBy=${encodeURIComponent(options.orderBy)}`
                  : '') +
                (token !== undefined ? `&pageToken=${encodeURIComponent(token)}` : ''),
              expect: 'json',
              timeoutMs: METADATA_TIMEOUT_MS,
            },
            options?.signal,
          ),
        );
        date = result.date;
        const data = result.data;
        if (!isRecord(data) || !Array.isArray(data.files)) {
          throw malformed();
        }
        for (const raw of data.files) {
          const file = parseDriveFile(raw);
          if (file === null) {
            throw malformed();
          }
          files.push(file);
        }
        pageToken = typeof data.nextPageToken === 'string' ? data.nextPageToken : undefined;
      } while (pageToken !== undefined);
      return { value: files, date };
    },

    update(fileId, patch, options) {
      return call(options, async () => {
        const result = await exchange(
          {
            method: 'PATCH',
            url: `${API}/drive/v3/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent(FILE_FIELDS)}`,
            headers: { 'Content-Type': 'application/json; charset=UTF-8' },
            body: JSON.stringify(patch),
            expect: 'json',
            timeoutMs: METADATA_TIMEOUT_MS,
          },
          options?.signal,
        );
        return fileResult(result);
      });
    },

    updateMedia(fileId, body, mimeType, options) {
      return call(options, async () => {
        const result = await exchange(
          {
            method: 'PATCH',
            url: `${UPLOAD_PREFIX}/${encodeURIComponent(fileId)}?uploadType=media&fields=${encodeURIComponent(FILE_FIELDS)}`,
            headers: { 'Content-Type': mimeType },
            body,
            expect: 'json',
            timeoutMs: mediaTimeoutMs(body.byteLength),
          },
          options?.signal,
        );
        return fileResult(result);
      });
    },

    delete(fileId, options) {
      return call(options, async () => {
        const result = await exchange(
          {
            method: 'DELETE',
            url: `${API}/drive/v3/files/${encodeURIComponent(fileId)}`,
            expect: 'none',
            timeoutMs: METADATA_TIMEOUT_MS,
          },
          options?.signal,
        );
        return { value: null, date: result.date };
      });
    },

    generateIds(count, options) {
      return call(options, async () => {
        const result = await exchange(
          {
            method: 'GET',
            url: `${API}/drive/v3/files/generateIds?count=${String(count)}&space=drive&type=files`,
            expect: 'json',
            timeoutMs: METADATA_TIMEOUT_MS,
          },
          options?.signal,
        );
        const data = result.data;
        if (
          !isRecord(data) ||
          !Array.isArray(data.ids) ||
          !data.ids.every((id) => typeof id === 'string' && id.length > 0)
        ) {
          throw malformed();
        }
        return { value: [...(data.ids as string[])], date: result.date };
      });
    },

    getStartPageToken(options) {
      return call(options, async () => {
        const result = await exchange(
          {
            method: 'GET',
            url: `${API}/drive/v3/changes/startPageToken`,
            expect: 'json',
            timeoutMs: METADATA_TIMEOUT_MS,
          },
          options?.signal,
        );
        const data = result.data;
        if (!isRecord(data) || typeof data.startPageToken !== 'string') {
          throw malformed();
        }
        return { value: data.startPageToken, date: result.date };
      });
    },

    listChanges(pageToken, options) {
      return call(options, async () => {
        const result = await exchange(
          {
            method: 'GET',
            url:
              `${API}/drive/v3/changes?pageToken=${encodeURIComponent(pageToken)}` +
              `&spaces=drive&includeRemoved=true&pageSize=${String(CHANGES_PAGE_SIZE)}` +
              `&fields=${encodeURIComponent(CHANGES_FIELDS)}`,
            expect: 'json',
            timeoutMs: METADATA_TIMEOUT_MS,
            changesList: true,
          },
          options?.signal,
        );
        const data = result.data;
        if (!isRecord(data) || !Array.isArray(data.changes)) {
          throw malformed();
        }
        const changes: DriveChange[] = [];
        for (const raw of data.changes) {
          if (!isRecord(raw) || typeof raw.fileId !== 'string') {
            throw malformed();
          }
          const removed = raw.removed === true;
          const file = raw.file === undefined ? undefined : parseDriveFile(raw.file);
          if (file === null) {
            throw malformed();
          }
          changes.push({ fileId: raw.fileId, removed, ...(file !== undefined ? { file } : {}) });
        }
        const next = typeof data.nextPageToken === 'string' ? data.nextPageToken : undefined;
        const fresh =
          typeof data.newStartPageToken === 'string' ? data.newStartPageToken : undefined;
        if (next === undefined && fresh === undefined) {
          throw malformed();
        }
        return {
          value: {
            changes,
            ...(next !== undefined ? { nextPageToken: next } : {}),
            ...(fresh !== undefined ? { newStartPageToken: fresh } : {}),
          },
          date: result.date,
        };
      });
    },

    userinfo(options) {
      return call(options, async () => {
        const result = await exchange(
          {
            method: 'GET',
            url: `${API}/oauth2/v3/userinfo`,
            expect: 'json',
            timeoutMs: METADATA_TIMEOUT_MS,
          },
          options?.signal,
        );
        const data = result.data;
        if (!isRecord(data) || typeof data.sub !== 'string' || typeof data.email !== 'string') {
          throw malformed();
        }
        return { value: { sub: data.sub, email: data.email }, date: result.date };
      });
    },
  };
}
