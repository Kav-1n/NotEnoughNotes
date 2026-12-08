import { describe, expect, it } from 'vitest';
import { sha256Hex } from '@/lib/sha256';
import { createFakeClock, type FakeClock } from '@/test/data';
import { yieldTurn } from '@/test/sync/devices';
import {
  BACKOFF_MAX_MS,
  MEDIA_TIMEOUT_BASE_MS,
  MEDIA_TIMEOUT_PER_MB_MS,
  METADATA_TIMEOUT_MS,
  MULTIPART_MAX_BYTES,
  REQUEST_MAX_ATTEMPTS,
  UPLOAD_SESSION_MAX_AGE_MS,
} from '../config';
import type { Ctx, MemorySession } from '../engine/context';
import type { SyncFetch } from '../engine/types';
import {
  memorySessions,
  uploadConfirmed,
  type UploadCallbacks,
  type UploadSpec,
} from '../engine/upload';
import {
  createFakeDrive,
  type FakeDrive,
  type FakeFault,
  type FakeRoute,
} from '../testing/fakeDrive';
import { createClockTimers } from '../testing/fakes';
import { backoffDelayMs, sleep, withBackoff } from './backoff';
import {
  createDriveClient,
  FOLDER_MIME,
  mediaTimeoutMs,
  parseDriveFile,
  type CreateMeta,
  type DriveClient,
} from './client';
import {
  AbortedError,
  AuthError,
  classifyResponse,
  ConflictError,
  type ClassifyInput,
  type DriveError,
  FatalError,
  InvalidPageTokenError,
  isAbort,
  NotFoundError,
  parseRetryAfter,
  RetryableError,
  StorageFullError,
} from './errors';
import { Q, quote } from './query';

/**
 * Drive client, error classifier, backoff, query builder and the upload "doubt" protocol
 * (B11 Deliverable 2, ADR-0004 §6.4 and §12), driven through FakeDrive and hand-written responses.
 */

const ACCOUNT = 'acct';
const EMAIL = 'acct@example.com';
const MB = 1024 * 1024;
const HOUR = 3_600_000;
const START = 1_700_000_000_000;
const NO_RETRY = { retry: false } as const;
const SESSION = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=9';
const PENDING = Symbol('pending');

interface Harness {
  readonly clock: FakeClock;
  readonly drive: FakeDrive;
  readonly client: DriveClient;
  /** `getAccessToken` answers from `queue` first, then `token`. */
  readonly auth: { token: string | null; readonly queue: (string | null)[]; calls: number };
}

interface SetupOptions {
  readonly fetch?: (drive: FakeDrive) => SyncFetch;
  readonly random?: () => number;
  readonly gate?: (signal: AbortSignal | undefined) => Promise<void>;
}

function setup(options: SetupOptions = {}): Harness {
  const clock = createFakeClock(START);
  const drive = createFakeDrive({ clock, seed: 7 });
  drive.addAccount(ACCOUNT, EMAIL);
  const auth: Harness['auth'] = { token: drive.issueToken(ACCOUNT), queue: [], calls: 0 };
  const client = createDriveClient({
    fetch: options.fetch?.(drive) ?? drive.fetch,
    getAccessToken: () => {
      auth.calls++;
      return Promise.resolve(auth.queue.length > 0 ? (auth.queue.shift() ?? null) : auth.token);
    },
    clock,
    timers: createClockTimers(clock),
    random: options.random ?? (() => 0.5),
    gate: options.gate,
  });
  return { clock, drive, client, auth };
}

function stub(respond: (request: Request) => Response): (drive: FakeDrive) => SyncFetch {
  return () => (request) => Promise.resolve(respond(request));
}

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function googleError(status: number, reason: string, extra: Record<string, string> = {}): unknown {
  return {
    error: { code: status, message: reason, errors: [{ reason, message: reason, ...extra }] },
  };
}

async function turns(count = 30): Promise<void> {
  for (let i = 0; i < count; i++) {
    await yieldTurn();
  }
}

/** Pumps turns and moves the fake clock only when nothing settled, until `promise` settles. */
async function drain<T>(clock: FakeClock, promise: Promise<T>, stepMs = 500): Promise<T> {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  // A call, so the compiler does not narrow the flag across the awaits.
  const isSettled = (): boolean => settled;
  for (let round = 0; round < 5_000 && !isSettled(); round++) {
    for (let turn = 0; turn < 20 && !isSettled(); turn++) {
      clock.advance(0);
      await yieldTurn();
    }
    if (!isSettled()) {
      clock.advance(stepMs);
    }
  }
  return promise;
}

/** The rejection reason of `promise` (fails the test when it resolves). */
async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error: unknown) {
    return error;
  }
  throw new Error('expected a rejection');
}

/** A getter for the current outcome of `promise`: `PENDING`, `{ value }` or the rejection. */
function observe(promise: Promise<unknown>): () => unknown {
  let outcome: unknown = PENDING;
  promise.then(
    (value: unknown) => {
      outcome = { value };
    },
    (error: unknown) => {
      outcome = error;
    },
  );
  return () => outcome;
}

function expectDriveError(
  error: unknown,
  type: new (...args: never[]) => DriveError,
  fields: Readonly<Record<string, unknown>> = {},
  label = '',
): void {
  expect(error, label).toBeInstanceOf(type);
  for (const [key, value] of Object.entries(fields)) {
    expect(error, `${label} ${key}`).toHaveProperty(key, value);
  }
}

function at(list: readonly string[], index: number): string {
  const value = list[index];
  if (value === undefined) {
    throw new Error(`missing item ${String(index)}`);
  }
  return value;
}

function meta(name: string, id?: string, parents: readonly string[] = []): CreateMeta {
  return {
    ...(id !== undefined ? { id } : {}),
    name,
    parents,
    mimeType: 'application/octet-stream',
  };
}

async function seedFile(h: Harness, bytes = new TextEncoder().encode('hello drive')) {
  return (await h.client.createMultipart(meta('seed.bin'), bytes)).value;
}

describe('Drive client over FakeDrive', () => {
  it('creates, reads, lists, updates, trashes and deletes through every route', async () => {
    const { client, drive } = setup();
    const ids = (await client.generateIds(3)).value;
    expect(ids).toHaveLength(3);
    expect(ids.every((id) => id.startsWith('gen'))).toBe(true);
    const rootId = at(ids, 0);
    const fileId = at(ids, 1);

    const root = (
      await client.createFolder({
        id: rootId,
        name: 'NotEnoughNotes',
        parents: [],
        appProperties: { k: 'root' },
      })
    ).value;
    expect(root).toMatchObject({
      id: rootId,
      mimeType: FOLDER_MIME,
      appProperties: { k: 'root' },
      trashed: false,
    });
    expect(root.size).toBeUndefined();
    expect(root.sha256Checksum).toBeUndefined();

    const bytes = new TextEncoder().encode('hello drive');
    const created = (
      await client.createMultipart(
        { ...meta('a.bin', fileId, [rootId]), appProperties: { k: 'log', nb: 'n1' } },
        bytes,
      )
    ).value;
    expect(created).toMatchObject({
      id: fileId,
      name: 'a.bin',
      parents: [rootId],
      size: String(bytes.byteLength),
      sha256Checksum: await sha256Hex(bytes),
      appProperties: { k: 'log', nb: 'n1' },
    });
    expect((await client.get(fileId)).value).toEqual(created);
    expect((await client.getMedia(fileId)).value).toEqual(bytes);
    expect((await client.getMedia(fileId, { range: [6, 10] })).value).toEqual(bytes.slice(6, 11));
    expect((await client.getMedia(fileId, { expectedBytes: bytes.byteLength })).value).toEqual(
      bytes,
    );

    const live = Q.and(Q.inParents(rootId), Q.trashed(false));
    expect((await client.list(live)).value.map((f) => f.id)).toEqual([fileId]);
    expect(
      (await client.list(Q.appProp('k', 'log'), { orderBy: 'createdTime' })).value,
    ).toHaveLength(1);

    const renamed = (
      await client.update(fileId, { name: 'b.bin', appProperties: { nb: null, x: 'y' } })
    ).value;
    expect(renamed.name).toBe('b.bin');
    expect(renamed.appProperties).toEqual({ k: 'log', x: 'y' });

    const next = new TextEncoder().encode('second version');
    const rewritten = (await client.updateMedia(fileId, next, 'application/octet-stream')).value;
    expect(rewritten.sha256Checksum).toBe(await sha256Hex(next));
    expect(drive.rewrites(ACCOUNT).map((f) => f.id)).toEqual([fileId]);
    expect(drive.file(ACCOUNT, fileId)?.contentWrites).toBe(2);

    expect((await client.update(fileId, { trashed: true })).value.trashed).toBe(true);
    expect((await client.list(live)).value).toEqual([]);
    const binned = Q.and(Q.inParents(rootId), Q.trashed(true));
    expect((await client.list(binned)).value.map((f) => f.id)).toEqual([fileId]);

    expect((await client.delete(rootId)).value).toBeNull();
    expect(drive.file(ACCOUNT, rootId)).toBeNull();
    expect(drive.file(ACCOUNT, fileId)).toBeNull();
    const ghosts = drive.files(ACCOUNT, { includeDeleted: true }).map((f) => f.id);
    expect(ghosts.sort()).toEqual([fileId, rootId].sort());
  });

  it('lists changes from a start page token, including removals', async () => {
    const { client } = setup();
    const start = (await client.getStartPageToken()).value;
    const folder = (await client.createFolder({ name: 'f', parents: [] })).value;
    const file = (
      await client.createMultipart(meta('x', undefined, [folder.id]), new Uint8Array([1, 2, 3]))
    ).value;
    const first = (await client.listChanges(start)).value;
    expect(first.changes.map((c) => c.fileId)).toEqual([folder.id, file.id]);
    expect(first.changes.every((c) => !c.removed && c.file !== undefined)).toBe(true);
    expect(first.nextPageToken).toBeUndefined();
    await client.delete(file.id);
    const second = (await client.listChanges(first.newStartPageToken ?? '')).value;
    expect(second.changes).toEqual([{ fileId: file.id, removed: true }]);
  });

  it('reads userinfo and tracks the server clock from the Date header', async () => {
    const h = setup();
    expect((await h.client.userinfo()).value).toEqual({ sub: ACCOUNT, email: EMAIL });
    expect(h.client.serverNow()).toBe(h.clock.now());

    let dated = true;
    const skewed = setup({
      fetch: stub(() =>
        jsonResponse(
          200,
          { sub: 's', email: 'e@example.com' },
          dated ? { date: new Date(START + HOUR).toUTCString() } : {},
        ),
      ),
    });
    expect((await skewed.client.userinfo()).date).toBe(START + HOUR);
    expect(skewed.client.serverNow() - skewed.clock.now()).toBe(HOUR);
    // Without a Date header the last skew dates the result.
    dated = false;
    skewed.clock.advance(1_000);
    expect((await skewed.client.userinfo()).date).toBe(START + HOUR + 1_000);
  });

  it('runs a resumable session: start, chunk, query, finish, conflict and expiry', async () => {
    const { client, drive, clock } = setup();
    const id = at((await client.generateIds(1)).value, 0);
    const bytes = new Uint8Array(10).map((_, i) => i);
    const uri = (await client.createResumable(meta('r.bin', id), bytes.byteLength)).value;
    expect(uri.startsWith('https://www.googleapis.com/upload/drive/v3/files?')).toBe(true);
    expect((await client.querySession(uri, 10)).value).toEqual({ done: false, nextOffset: 0 });
    expect((await client.uploadChunk(uri, bytes.subarray(0, 4), 0, 10)).value).toEqual({
      done: false,
      nextOffset: 4,
    });
    expect((await client.querySession(uri, 10)).value).toEqual({ done: false, nextOffset: 4 });
    // A chunk at the wrong offset is rejected and changes nothing.
    expectDriveError(await failure(client.uploadChunk(uri, bytes.subarray(6), 6, 10)), FatalError, {
      status: 400,
      reason: 'badContent',
    });
    const finished = (await client.uploadChunk(uri, bytes.subarray(4), 4, 10)).value;
    expect(finished).toMatchObject({
      done: true,
      file: { id, sha256Checksum: await sha256Hex(bytes) },
    });
    expect((await client.querySession(uri, 10)).value).toMatchObject({ done: true, file: { id } });
    // A second session for an id that now exists conflicts.
    expectDriveError(await failure(client.createResumable(meta('r.bin', id), 10)), ConflictError);

    const expired = (await client.createResumable(meta('o.bin'), 4)).value;
    drive.expireSessions(ACCOUNT);
    expectDriveError(
      await failure(client.uploadChunk(expired, bytes.subarray(0, 4), 0, 4)),
      NotFoundError,
    );
    expectDriveError(await failure(client.querySession(expired, 4)), NotFoundError);

    const stale = (await client.createResumable(meta('old.bin'), 4)).value;
    clock.advance(UPLOAD_SESSION_MAX_AGE_MS + 1);
    expectDriveError(await failure(client.querySession(stale, 4)), NotFoundError);

    drive.setQuota(ACCOUNT, 12);
    const full = (await client.createResumable(meta('full.bin'), 4)).value;
    expectDriveError(
      await failure(client.uploadChunk(full, bytes.subarray(0, 4), 0, 4)),
      StorageFullError,
    );
  });

  it('rejects foreign session URIs and maps a 410 session query to sessionExpired', async () => {
    const { client } = setup();
    expect(() =>
      client.uploadChunk('https://evil.example.com/upload?x=1', new Uint8Array(1), 0, 1),
    ).toThrow(FatalError);
    expect(() =>
      client.querySession('https://www.googleapis.com/upload/drive/v3/files/abc', 1),
    ).toThrow(FatalError);
    const gone = setup({ fetch: stub(() => jsonResponse(410, googleError(410, 'gone'))) });
    expectDriveError(await failure(gone.client.querySession(SESSION, 4)), NotFoundError, {
      status: 410,
      reason: 'sessionExpired',
    });
    const evil = setup({
      fetch: stub(
        () =>
          new Response(null, {
            status: 200,
            headers: { location: 'https://evil.example.com/u?1' },
          }),
      ),
    });
    expectDriveError(await failure(evil.client.createResumable(meta('e'), 1)), FatalError, {
      reason: 'badSessionUri',
    });
    const progress = setup({
      fetch: stub(() => new Response(null, { status: 308, headers: { range: 'bytes=0-99' } })),
    });
    expect((await progress.client.uploadChunk(SESSION, new Uint8Array(100), 0, 200)).value).toEqual(
      {
        done: false,
        nextOffset: 100,
      },
    );
  });
});

describe('Drive client auth', () => {
  it('retries a 401 once with a fresh token, then reports AuthError', async () => {
    const h = setup();
    const stale = h.auth.token ?? '';
    h.drive.revokeToken(stale);
    h.auth.queue.push(stale);
    h.auth.token = h.drive.issueToken(ACCOUNT);
    const before = h.auth.calls;
    expect((await h.client.userinfo()).value.sub).toBe(ACCOUNT);
    expect(h.auth.calls - before).toBe(2);

    h.drive.expireTokens();
    expectDriveError(await failure(h.client.get('x')), AuthError, {
      status: 401,
      insufficientScope: false,
    });
    h.auth.token = null;
    expectDriveError(await failure(h.client.get('x')), AuthError, {
      status: null,
      reason: 'noToken',
    });
    h.auth.token = '';
    expectDriveError(await failure(h.client.get('x')), AuthError, { reason: 'noToken' });
  });

  it('reports a token without the drive.file scope as missing permission', async () => {
    const h = setup();
    h.auth.token = h.drive.issueToken(ACCOUNT, { insufficientScope: true });
    expectDriveError(await failure(h.client.list(Q.trashed(false))), AuthError, {
      status: 403,
      insufficientScope: true,
    });
    // userinfo needs only openid/email.
    expect((await h.client.userinfo()).value.sub).toBe(ACCOUNT);
  });

  it('absorbs a single 401 but not two', async () => {
    const h = setup();
    const file = await seedFile(h);
    h.drive.injectFault({ route: 'get', fault: 'unauthorized' });
    expect((await h.client.get(file.id)).value.id).toBe(file.id);
    h.drive.injectFault({ route: 'get', fault: 'unauthorized', times: 2 });
    expectDriveError(await failure(h.client.get(file.id)), AuthError, { status: 401 });
  });
});

describe('Drive client faults, timeouts and retries', () => {
  it('maps every injected fault to its error class', async () => {
    const h = setup();
    const file = await seedFile(h);
    const ids = (await h.client.generateIds(2)).value;
    const cases: {
      readonly fault: FakeFault;
      readonly route: FakeRoute;
      readonly run: () => Promise<unknown>;
      readonly type: new (...args: never[]) => DriveError;
      readonly fields: Readonly<Record<string, unknown>>;
    }[] = [
      {
        fault: 'error500',
        route: 'get',
        run: () => h.client.get(file.id, NO_RETRY),
        type: RetryableError,
        fields: { status: 500, reason: 'backendError', retryAfterMs: null },
      },
      {
        fault: 'error503',
        route: 'get',
        run: () => h.client.get(file.id, NO_RETRY),
        type: RetryableError,
        fields: { status: 503, retryAfterMs: 1_000 },
      },
      {
        fault: 'rate429',
        route: 'list',
        run: () => h.client.list(Q.trashed(false), NO_RETRY),
        type: RetryableError,
        fields: { status: 429, reason: 'rateLimitExceeded', retryAfterMs: 2_000 },
      },
      {
        fault: 'rateLimit403',
        route: 'get',
        run: () => h.client.get(file.id, NO_RETRY),
        type: RetryableError,
        fields: { status: 403, reason: 'userRateLimitExceeded' },
      },
      {
        fault: 'storageFull',
        route: 'createMultipart',
        run: () => h.client.createMultipart(meta('f', at(ids, 0)), new Uint8Array(3), NO_RETRY),
        type: StorageFullError,
        fields: { status: 403, reason: 'storageQuotaExceeded' },
      },
      {
        fault: 'conflict409',
        route: 'createMultipart',
        run: () => h.client.createMultipart(meta('f', at(ids, 0)), new Uint8Array(3), NO_RETRY),
        type: ConflictError,
        fields: { status: 409, reason: 'fileIdInUse' },
      },
      {
        fault: 'invalidPageToken',
        route: 'changes',
        run: () => h.client.listChanges('1', NO_RETRY),
        type: InvalidPageTokenError,
        fields: { code: 'invalidPageToken', status: 400 },
      },
      {
        fault: 'networkBefore',
        route: 'get',
        run: () => h.client.get(file.id, NO_RETRY),
        type: RetryableError,
        fields: { status: null, reason: 'network' },
      },
    ];
    for (const { fault, route, run, type, fields } of cases) {
      h.drive.injectFault({ route, fault });
      expectDriveError(await failure(run()), type, fields, fault);
    }
    expect(h.drive.file(ACCOUNT, at(ids, 0))).toBeNull();
    expect(InvalidPageTokenError.prototype).toBeInstanceOf(FatalError);

    // A fault after the commit: the request fails but Drive holds the file.
    h.drive.injectFault({ route: 'createMultipart', fault: 'networkAfter' });
    const late = h.client.createMultipart(meta('late', at(ids, 1)), new Uint8Array(3), NO_RETRY);
    expectDriveError(await failure(late), RetryableError, { reason: 'network' });
    expect(h.drive.file(ACCOUNT, at(ids, 1))).not.toBeNull();

    // Corrupted downloads reach the caller (upper layers verify the hash).
    const original = (await h.client.getMedia(file.id)).value;
    h.drive.injectFault({ route: 'getMedia', fault: 'truncate' });
    expect((await h.client.getMedia(file.id)).value).toEqual(
      original.slice(0, Math.floor(original.length / 2)),
    );
    h.drive.injectFault({ route: 'getMedia', fault: 'alter' });
    const altered = (await h.client.getMedia(file.id)).value;
    expect(altered).toHaveLength(original.length);
    expect(altered.filter((byte, i) => byte !== original[i])).toHaveLength(1);
  });

  it('times a metadata call out after 30 s and a media call after 30 s plus 10 s per MB', async () => {
    const h = setup();
    const file = await seedFile(h);
    h.drive.injectFault({ route: 'get', fault: 'timeoutBefore' });
    const metadata = observe(h.client.get(file.id, NO_RETRY));
    await turns();
    h.clock.advance(METADATA_TIMEOUT_MS - 1);
    await turns();
    expect(metadata()).toBe(PENDING);
    h.clock.advance(1);
    await turns();
    expectDriveError(metadata(), RetryableError, { status: null, reason: 'timeout' });

    expect(mediaTimeoutMs(3 * MB)).toBe(MEDIA_TIMEOUT_BASE_MS + 3 * MEDIA_TIMEOUT_PER_MB_MS);
    h.drive.injectFault({ route: 'getMedia', fault: 'timeoutBefore' });
    const media = observe(h.client.getMedia(file.id, { expectedBytes: 3 * MB, retry: false }));
    await turns();
    h.clock.advance(mediaTimeoutMs(3 * MB) - 1);
    await turns();
    expect(media()).toBe(PENDING);
    h.clock.advance(1);
    await turns();
    expectDriveError(media(), RetryableError, { reason: 'timeout' });

    // timeoutAfter commits, then hangs.
    h.drive.injectFault({ route: 'update', fault: 'timeoutAfter' });
    const update = h.client.update(file.id, { name: 'renamed' }, NO_RETRY);
    expectDriveError(await failure(drain(h.clock, update)), RetryableError, { reason: 'timeout' });
    expect(h.drive.file(ACCOUNT, file.id)?.name).toBe('renamed');
  });

  it('retries retryable failures with backoff and gives up after the attempt cap', async () => {
    const h = setup();
    const file = await seedFile(h);
    h.drive.clearRequests();
    h.drive.injectFault({ route: 'get', fault: 'error503', times: 2 });
    expect((await drain(h.clock, h.client.get(file.id))).value.id).toBe(file.id);
    expect(h.drive.requests.map((r) => r.status)).toEqual([503, 503, 200]);

    h.drive.clearRequests();
    h.drive.injectFault({ route: 'get', fault: 'error500', times: Infinity });
    expectDriveError(await failure(drain(h.clock, h.client.get(file.id))), RetryableError, {
      status: 500,
    });
    expect(h.drive.requests).toHaveLength(REQUEST_MAX_ATTEMPTS);
    h.drive.clearFaults();

    // A Retry-After beyond the 5 min cap fails at once (the cycle-level backoff waits instead).
    let calls = 0;
    const patient = setup({
      fetch: stub(() => {
        calls++;
        return jsonResponse(503, googleError(503, 'backendError'), {
          'retry-after': String(BACKOFF_MAX_MS / 1000 + 1),
        });
      }),
    });
    expectDriveError(await failure(patient.client.get('x')), RetryableError, {
      retryAfterMs: BACKOFF_MAX_MS + 1_000,
    });
    expect(calls).toBe(1);
  });

  it('aborts before sending, during a hang and during a backoff sleep', async () => {
    const h = setup();
    const file = await seedFile(h);
    const early = new AbortController();
    early.abort();
    expect(await failure(h.client.get(file.id, { signal: early.signal }))).toBeInstanceOf(
      AbortedError,
    );

    h.drive.injectFault({ route: 'get', fault: 'timeoutBefore' });
    const hang = new AbortController();
    const hung = observe(h.client.get(file.id, { signal: hang.signal }));
    await turns();
    expect(hung()).toBe(PENDING);
    hang.abort();
    await turns();
    expect(hung()).toBeInstanceOf(AbortedError);

    h.drive.injectFault({ route: 'get', fault: 'error500', times: Infinity });
    const nap = new AbortController();
    const napping = observe(h.client.get(file.id, { signal: nap.signal }));
    await turns();
    expect(napping()).toBe(PENDING);
    nap.abort();
    await turns();
    expect(napping()).toBeInstanceOf(AbortedError);
    h.drive.clearFaults();
  });
});

/** A contact gate the test opens and closes (the engine passes `Scheduler.quiet`). */
interface TestGate {
  closed: boolean;
  /** Calls so far (one before and one after every attempt). */
  calls: number;
  open(): void;
  readonly gate: (signal: AbortSignal | undefined) => Promise<void>;
}

function createGate(): TestGate {
  const waiting = new Set<() => void>();
  const state: TestGate = {
    closed: false,
    calls: 0,
    open() {
      state.closed = false;
      for (const resume of [...waiting]) {
        resume();
      }
    },
    gate(signal) {
      state.calls++;
      if (!state.closed) {
        return Promise.resolve();
      }
      return new Promise<void>((resolve, reject) => {
        const resume = (): void => {
          waiting.delete(resume);
          signal?.removeEventListener('abort', onAbort);
          resolve();
        };
        const onAbort = (): void => {
          waiting.delete(resume);
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        waiting.add(resume);
      });
    },
  };
  return state;
}

describe('Drive client contact gate (B11-fix ruling 17)', () => {
  it('starts no request while the gate is closed, and the wait is never timed', async () => {
    const gate = createGate();
    const sent: string[] = [];
    const h = setup({
      gate: gate.gate,
      fetch: (drive) => (request) => {
        sent.push(`${request.method} ${new URL(request.url).pathname}`);
        return drive.fetch(request);
      },
    });
    gate.closed = true;
    const promise = h.client.getStartPageToken();
    const outcome = observe(promise);
    await turns();
    h.clock.advance(3 * METADATA_TIMEOUT_MS);
    await turns();
    expect(sent).toEqual([]);
    expect(outcome()).toBe(PENDING);

    gate.open();
    const { value } = await drain(h.clock, promise);
    expect(typeof value).toBe('string');
    expect(sent).toEqual(['GET /drive/v3/changes/startPageToken']);
  });

  it('holds the work after a response that arrives during contact until the gate opens', async () => {
    const gate = createGate();
    let sent = 0;
    const h = setup({
      gate: gate.gate,
      fetch: (drive) => (request) => {
        sent++;
        // The pen touches down while the request is in flight.
        gate.closed = true;
        return drive.fetch(request);
      },
    });
    const promise = h.client.getStartPageToken();
    const outcome = observe(promise);
    await turns();
    h.clock.advance(3 * METADATA_TIMEOUT_MS);
    await turns();
    expect(sent).toBe(1);
    expect(outcome()).toBe(PENDING);

    gate.open();
    const { value } = await drain(h.clock, promise);
    expect(typeof value).toBe('string');
    expect(sent).toBe(1);
    expect(gate.calls).toBe(2);
  });

  it('gates every retry: a 503 during contact is retried only after the gate opens', async () => {
    const gate = createGate();
    let sent = 0;
    const h = setup({
      gate: gate.gate,
      fetch: (drive) => (request) => {
        sent++;
        if (sent === 1) {
          gate.closed = true;
          return Promise.resolve(jsonResponse(503, googleError(503, 'backendError')));
        }
        return drive.fetch(request);
      },
    });
    const promise = h.client.getStartPageToken();
    const outcome = observe(promise);
    await turns();
    h.clock.advance(2 * BACKOFF_MAX_MS);
    await turns();
    expect(sent).toBe(1);
    expect(outcome()).toBe(PENDING);

    gate.open();
    const { value } = await drain(h.clock, promise);
    expect(typeof value).toBe('string');
    expect(sent).toBe(2);
    // Before and after each of the two attempts.
    expect(gate.calls).toBe(4);
  });

  it('rejects with AbortedError when the signal aborts at the gate', async () => {
    const gate = createGate();
    let sent = 0;
    const h = setup({
      gate: gate.gate,
      fetch: (drive) => (request) => {
        sent++;
        return drive.fetch(request);
      },
    });
    gate.closed = true;
    const controller = new AbortController();
    const outcome = observe(h.client.getStartPageToken({ signal: controller.signal }));
    await turns();
    controller.abort();
    await turns();
    expect(outcome()).toBeInstanceOf(AbortedError);
    expect(sent).toBe(0);
  });
});

describe('Drive client response validation', () => {
  it('treats malformed success bodies as retryable "malformed" errors', async () => {
    const cases: [string, (client: DriveClient) => Promise<unknown>, () => Response][] = [
      ['get without an id', (c) => c.get('x', NO_RETRY), () => jsonResponse(200, {})],
      [
        'get with a non-JSON body',
        (c) => c.get('x', NO_RETRY),
        () => new Response('nope', { status: 200 }),
      ],
      ['update with an array', (c) => c.update('x', {}, NO_RETRY), () => jsonResponse(200, [1, 2])],
      [
        'list without files',
        (c) => c.list(Q.trashed(false), NO_RETRY),
        () => jsonResponse(200, { files: 'x' }),
      ],
      [
        'list with a bad file',
        (c) => c.list(Q.trashed(false), NO_RETRY),
        () => jsonResponse(200, { files: [{ id: 7 }] }),
      ],
      [
        'generateIds with an empty id',
        (c) => c.generateIds(2, NO_RETRY),
        () => jsonResponse(200, { ids: ['a', ''] }),
      ],
      ['generateIds without ids', (c) => c.generateIds(2, NO_RETRY), () => jsonResponse(200, {})],
      [
        'startPageToken without a token',
        (c) => c.getStartPageToken(NO_RETRY),
        () => jsonResponse(200, {}),
      ],
      [
        'changes without tokens',
        (c) => c.listChanges('1', NO_RETRY),
        () => jsonResponse(200, { changes: [] }),
      ],
      [
        'changes that are not a list',
        (c) => c.listChanges('1', NO_RETRY),
        () => jsonResponse(200, { changes: {}, newStartPageToken: '2' }),
      ],
      [
        'a change without a fileId',
        (c) => c.listChanges('1', NO_RETRY),
        () => jsonResponse(200, { changes: [{ removed: true }], newStartPageToken: '2' }),
      ],
      [
        'a change with a bad file',
        (c) => c.listChanges('1', NO_RETRY),
        () =>
          jsonResponse(200, {
            changes: [{ fileId: 'a', file: { id: '' } }],
            newStartPageToken: '2',
          }),
      ],
      [
        'userinfo without an email',
        (c) => c.userinfo(NO_RETRY),
        () => jsonResponse(200, { sub: 's' }),
      ],
      [
        'a resumable start without a location',
        (c) => c.createResumable(meta('m'), 1, NO_RETRY),
        () => new Response(null, { status: 200 }),
      ],
      [
        'a finished chunk with a bad file',
        (c) => c.uploadChunk(SESSION, new Uint8Array(1), 0, 1),
        () => jsonResponse(200, { id: 3 }),
      ],
    ];
    for (const [label, run, respond] of cases) {
      const h = setup({ fetch: stub(respond) });
      expectDriveError(
        await failure(run(h.client)),
        RetryableError,
        { reason: 'malformed' },
        label,
      );
    }
  });

  it('classifies transport failures and error bodies it cannot parse', async () => {
    const broken = setup({
      fetch: stub(
        () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.error(new Error('stream broke'));
              },
            }),
            { status: 200 },
          ),
      ),
    });
    expectDriveError(await failure(broken.client.get('x', NO_RETRY)), RetryableError, {
      reason: 'network',
    });

    const garbled = setup({
      fetch: stub(() => new Response('<html>oops</html>', { status: 502 })),
    });
    expectDriveError(await failure(garbled.client.get('x', NO_RETRY)), RetryableError, {
      status: 502,
      reason: null,
    });

    const refused = setup({
      fetch: () => () => Promise.reject(new TypeError('connection refused')),
    });
    expectDriveError(await failure(refused.client.get('x', NO_RETRY)), RetryableError, {
      reason: 'network',
    });

    const legacy = setup({ fetch: stub(() => jsonResponse(400, { error: 'invalid_request' })) });
    expectDriveError(await failure(legacy.client.get('x')), FatalError, {
      status: 400,
      reason: 'invalid_request',
    });
  });

  it('validates Drive file resources', () => {
    expect(parseDriveFile({ id: 'a' })).toEqual({ id: 'a', name: '' });
    expect(
      parseDriveFile({
        id: 'a',
        name: 'n',
        mimeType: 'm',
        parents: ['p'],
        trashed: false,
        appProperties: { k: 'v', n: 3 },
        size: '3',
        sha256Checksum: 's',
        createdTime: 't',
      }),
    ).toEqual({
      id: 'a',
      name: 'n',
      mimeType: 'm',
      parents: ['p'],
      trashed: false,
      appProperties: { k: 'v' },
      size: '3',
      sha256Checksum: 's',
      createdTime: 't',
    });
    const bad: unknown[] = [
      null,
      'x',
      [],
      {},
      { id: '' },
      { id: 3 },
      { id: 'a', name: 3 },
      { id: 'a', mimeType: 1 },
      { id: 'a', size: 1 },
      { id: 'a', sha256Checksum: 1 },
      { id: 'a', createdTime: 1 },
      { id: 'a', trashed: 'no' },
      { id: 'a', parents: 'p' },
      { id: 'a', parents: [1] },
      { id: 'a', appProperties: [] },
      { id: 'a', appProperties: 'x' },
    ];
    for (const raw of bad) {
      expect(parseDriveFile(raw), JSON.stringify(raw)).toBeNull();
    }
  });

  it('scales the media timeout per started MB', () => {
    expect(mediaTimeoutMs(0)).toBe(MEDIA_TIMEOUT_BASE_MS);
    expect(mediaTimeoutMs(-5)).toBe(MEDIA_TIMEOUT_BASE_MS);
    expect(mediaTimeoutMs(1)).toBe(MEDIA_TIMEOUT_BASE_MS + MEDIA_TIMEOUT_PER_MB_MS);
    expect(mediaTimeoutMs(MB)).toBe(MEDIA_TIMEOUT_BASE_MS + MEDIA_TIMEOUT_PER_MB_MS);
    expect(mediaTimeoutMs(MB + 1)).toBe(MEDIA_TIMEOUT_BASE_MS + 2 * MEDIA_TIMEOUT_PER_MB_MS);
  });
});

describe('classifyResponse', () => {
  const classify = (input: Partial<ClassifyInput> & { readonly status: number }): DriveError =>
    classifyResponse({ body: null, now: START, ...input });

  it('maps statuses and Google reasons to error classes', () => {
    expectDriveError(classify({ status: 401, body: googleError(401, 'authError') }), AuthError, {
      reason: 'authError',
      insufficientScope: false,
    });
    expectDriveError(
      classify({ status: 403, body: googleError(403, 'storageQuotaExceeded') }),
      StorageFullError,
      {
        reason: 'storageQuotaExceeded',
      },
    );
    expectDriveError(
      classify({ status: 403, body: googleError(403, 'rateLimitExceeded'), retryAfter: '3' }),
      RetryableError,
      { retryAfterMs: 3_000 },
    );
    expectDriveError(
      classify({ status: 403, body: { error: { status: 'RESOURCE_EXHAUSTED' } } }),
      RetryableError,
      {
        reason: 'RESOURCE_EXHAUSTED',
      },
    );
    expectDriveError(
      classify({
        status: 403,
        body: {
          error: {
            status: 'PERMISSION_DENIED',
            details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }],
          },
        },
      }),
      AuthError,
      { reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT', insufficientScope: true },
    );
    expectDriveError(
      classify({ status: 403, wwwAuthenticate: 'Bearer error="insufficient_scope"' }),
      AuthError,
      {
        reason: 'insufficientScope',
        insufficientScope: true,
      },
    );
    expectDriveError(classify({ status: 403, body: { error: 'forbidden' } }), FatalError, {
      code: 'fatal',
      reason: 'forbidden',
    });
    expectDriveError(
      classify({ status: 403, body: { error: { status: 'PERMISSION_DENIED' } } }),
      FatalError,
      {
        reason: 'PERMISSION_DENIED',
      },
    );
    expectDriveError(classify({ status: 404, body: googleError(404, 'notFound') }), NotFoundError, {
      reason: 'notFound',
    });
    expectDriveError(classify({ status: 409 }), ConflictError, { reason: null });
    expectDriveError(
      classify({ status: 400, body: googleError(400, 'duplicate') }),
      ConflictError,
      {
        status: 400,
      },
    );
    for (const status of [408, 429, 500, 502, 503]) {
      expectDriveError(classify({ status }), RetryableError, { status }, String(status));
    }
    expectDriveError(classify({ status: 400, body: googleError(400, 'badRequest') }), FatalError, {
      code: 'fatal',
      reason: 'badRequest',
    });
  });

  it('recognises an invalid changes page token only on changes.list', () => {
    const tokenError = googleError(400, 'invalid', { location: 'pageToken' });
    expectDriveError(
      classify({ status: 400, changesList: true, body: tokenError }),
      InvalidPageTokenError,
      {
        code: 'invalidPageToken',
      },
    );
    expectDriveError(
      classify({
        status: 400,
        changesList: true,
        body: { error: { message: 'Invalid page token value.' } },
      }),
      InvalidPageTokenError,
    );
    expectDriveError(classify({ status: 410, changesList: true }), InvalidPageTokenError, {
      status: 410,
    });
    expectDriveError(
      classify({ status: 400, changesList: true, body: googleError(400, 'badRequest') }),
      FatalError,
      {
        code: 'fatal',
      },
    );
    expectDriveError(classify({ status: 400, body: tokenError }), FatalError, { code: 'fatal' });
    expectDriveError(classify({ status: 410 }), FatalError, { code: 'fatal' });
  });

  it('tolerates odd error bodies', () => {
    expectDriveError(classify({ status: 400, body: 'plain text' }), FatalError, { reason: null });
    expectDriveError(classify({ status: 400, body: { error: 5 } }), FatalError, { reason: null });
    expectDriveError(
      classify({
        status: 400,
        body: {
          error: { errors: [{ reason: 3, location: 4, message: 5 }], details: [{ reason: 6 }] },
        },
      }),
      FatalError,
      { reason: null },
    );
  });

  it('parses Retry-After as seconds or an HTTP date', () => {
    expect(parseRetryAfter(null, START)).toBeNull();
    expect(parseRetryAfter(undefined, START)).toBeNull();
    expect(parseRetryAfter('  ', START)).toBeNull();
    expect(parseRetryAfter('soon', START)).toBeNull();
    expect(parseRetryAfter(' 7 ', START)).toBe(7_000);
    expect(parseRetryAfter(new Date(START + 5_000).toUTCString(), START)).toBe(5_000);
    expect(parseRetryAfter(new Date(START - 5_000).toUTCString(), START)).toBe(0);
    expectDriveError(
      classify({ status: 503, retryAfter: new Date(START + 9_000).toUTCString() }),
      RetryableError,
      { retryAfterMs: 9_000 },
    );
  });

  it('keeps messages to the status and reason, and recognises aborts', () => {
    expect(new RetryableError(503, 'backendError').message).toBe(
      'Drive request failed (retryable 503 backendError)',
    );
    expect(new RetryableError(null, 'network').message).toBe(
      'Drive request failed (retryable network)',
    );
    expect(new AbortedError().message).toBe('Drive request failed (aborted)');
    expect(new StorageFullError(403, null).message).toBe('Drive request failed (storageFull 403)');
    expect(isAbort(new AbortedError())).toBe(true);
    expect(isAbort(new DOMException('stopped', 'AbortError'))).toBe(true);
    expect(isAbort(new Error('other'))).toBe(false);
    expect(isAbort('AbortError')).toBe(false);
  });
});

describe('backoff', () => {
  it('draws full-jitter delays under a doubling cap', () => {
    expect(backoffDelayMs(0, () => 0.5)).toBe(500);
    expect(backoffDelayMs(1, () => 0.5)).toBe(1_000);
    expect(backoffDelayMs(3, () => 0)).toBe(0);
    expect(backoffDelayMs(2, () => 1)).toBe(3_999);
    expect(backoffDelayMs(2, () => -1)).toBe(0);
    expect(backoffDelayMs(-4, () => 0.5)).toBe(500);
    expect(backoffDelayMs(40, () => 0.5)).toBe(BACKOFF_MAX_MS / 2);
  });

  it('sleeps on the injected timers and stops on abort', async () => {
    const clock = createFakeClock(START);
    const timers = createClockTimers(clock);
    const done = observe(sleep(timers, 1_000));
    await turns(2);
    clock.advance(999);
    await turns(2);
    expect(done()).toBe(PENDING);
    clock.advance(1);
    await turns(2);
    expect(done()).toEqual({ value: undefined });

    const early = new AbortController();
    early.abort();
    expect(await failure(sleep(timers, 1_000, early.signal))).toBeInstanceOf(AbortedError);

    const later = new AbortController();
    const stopped = observe(sleep(timers, 1_000, later.signal));
    expect(clock.pendingTimers()).toBe(1);
    later.abort();
    await turns(2);
    expect(stopped()).toBeInstanceOf(AbortedError);
    expect(clock.pendingTimers()).toBe(0);
  });

  it('retries only retryable errors, honours Retry-After and stops at the attempt cap', async () => {
    const clock = createFakeClock(START);
    const timers = createClockTimers(clock);
    const retries: [number, number][] = [];
    let calls = 0;
    const flaky = withBackoff(
      () => {
        calls++;
        return calls < 3
          ? Promise.reject(new RetryableError(503, null, calls === 2 ? 5_000 : null))
          : Promise.resolve('ok');
      },
      {
        timers,
        random: () => 0.5,
        onRetry: (attempt, delayMs) => {
          retries.push([attempt, delayMs]);
        },
      },
    );
    expect(await drain(clock, flaky)).toBe('ok');
    expect(retries).toEqual([
      [0, 500],
      [1, 5_000],
    ]);

    calls = 0;
    const fatal = withBackoff(
      () => {
        calls++;
        return Promise.reject(new FatalError(400, 'bad'));
      },
      { timers, random: () => 0.5 },
    );
    expect(await failure(fatal)).toBeInstanceOf(FatalError);
    expect(calls).toBe(1);

    calls = 0;
    const capped = withBackoff(
      () => {
        calls++;
        return Promise.reject(new RetryableError(500, null));
      },
      { timers, random: () => 0.5, maxAttempts: 2 },
    );
    expect(await failure(drain(clock, capped))).toBeInstanceOf(RetryableError);
    expect(calls).toBe(2);

    calls = 0;
    const tooLong = withBackoff(
      () => {
        calls++;
        return Promise.reject(new RetryableError(503, null, BACKOFF_MAX_MS + 1));
      },
      { timers, random: () => 0.5 },
    );
    expect(await failure(tooLong)).toBeInstanceOf(RetryableError);
    expect(calls).toBe(1);
  });
});

describe('query builder', () => {
  it('quotes values so they can never change the query structure', async () => {
    expect(quote("it's")).toBe("'it\\'s'");
    expect(quote('back\\slash')).toBe("'back\\\\slash'");
    expect(() => Q.and()).toThrow(RangeError);
    expect(() => Q.or()).toThrow(RangeError);
    expect(Q.or(Q.name('a'), Q.mimeType('b')).text).toBe("(name = 'a' or mimeType = 'b')");
    expect(Q.and(Q.trashed(true), Q.appProp('k', 'v')).text).toBe(
      "trashed = true and appProperties has { key='k' and value='v' }",
    );

    const h = setup();
    const tricky = "o'brien \\ notes";
    await h.drive.plant(ACCOUNT, { name: tricky, parents: [] });
    await h.drive.plant(ACCOUNT, { name: 'plain', parents: [] });
    expect((await h.client.list(Q.name(tricky))).value.map((f) => f.name)).toEqual([tricky]);
    expect((await h.client.list(Q.name("x' or name != 'y"))).value).toEqual([]);
  });
});

describe('uploadConfirmed (ADR-0004 §6.4 doubt protocol)', () => {
  interface UploadHarness extends Harness {
    readonly ctx: Ctx;
    readonly diags: string[];
    readonly callbacks: UploadCallbacks;
    readonly replaced: string[];
    newId(): Promise<string>;
  }

  function uploadSetup(options: SetupOptions = {}): UploadHarness {
    const h = setup(options);
    const diags: string[] = [];
    const replaced: string[] = [];
    const ctx = {
      deps: { clock: h.clock, timers: createClockTimers(h.clock), random: () => 0.5 },
      drive: h.client,
      signal: new AbortController().signal,
      sessions: new Map<string, MemorySession>(),
      alive: () => undefined,
      diag: (code: string) => {
        diags.push(code);
      },
    } as unknown as Ctx;
    const newId = async (): Promise<string> => at((await h.client.generateIds(1)).value, 0);
    const callbacks: UploadCallbacks = {
      async replaceId(oldId) {
        replaced.push(oldId);
        return newId();
      },
      ...memorySessions(ctx),
    };
    return { ...h, ctx, diags, callbacks, replaced, newId };
  }

  async function spec(name: string, bytes: Uint8Array, sha?: string): Promise<UploadSpec> {
    return {
      name,
      parents: [],
      mimeType: 'application/octet-stream',
      appProperties: { k: 'log' },
      bytes,
      sha: sha ?? (await sha256Hex(bytes)),
    };
  }

  function bigBytes(seed: number): Uint8Array {
    const bytes = new Uint8Array(MULTIPART_MAX_BYTES + 10).fill(seed);
    bytes[0] = seed + 1;
    bytes[bytes.length - 1] = seed + 2;
    return bytes;
  }

  it('uses multipart for small files and resumable chunks above 5 MiB', async () => {
    const u = uploadSetup();
    const small = new Uint8Array(100).map((_, i) => i);
    const smallId = await u.newId();
    const first = await uploadConfirmed(
      u.ctx,
      smallId,
      await spec('s.bin', small),
      u.callbacks,
      false,
    );
    expect(first.fileId).toBe(smallId);
    expect(first.file.sha256Checksum).toBe(await sha256Hex(small));

    const big = bigBytes(1);
    const bigId = await u.newId();
    u.drive.clearRequests();
    const second = await uploadConfirmed(
      u.ctx,
      bigId,
      await spec('b.bin', big),
      u.callbacks,
      false,
    );
    expect(second.file.sha256Checksum).toBe(await sha256Hex(big));
    expect(u.drive.requests.map((r) => r.route)).toEqual([
      'createResumable',
      'uploadChunk',
      'uploadChunk',
    ]);
    expect(u.ctx.sessions.size).toBe(0);
  });

  it('queries the session after a failed chunk and resumes from the confirmed offset', async () => {
    const u = uploadSetup();
    const big = bigBytes(2);
    u.drive.injectFault({ route: 'uploadChunk', fault: 'error500' });
    u.drive.clearRequests();
    const result = await drain(
      u.clock,
      uploadConfirmed(u.ctx, await u.newId(), await spec('b', big), u.callbacks, false),
    );
    expect(result.file.sha256Checksum).toBe(await sha256Hex(big));
    expect(u.drive.requests.map((r) => r.status)).toEqual([200, 200, 500, 308, 308, 200]);

    // The second chunk commits but its response is lost: the query finds the finished file.
    let chunks = 0;
    u.drive.injectFault({
      route: 'uploadChunk',
      fault: 'networkAfter',
      match: () => ++chunks === 2,
    });
    const lost = await drain(
      u.clock,
      uploadConfirmed(u.ctx, await u.newId(), await spec('c', big), u.callbacks, false),
    );
    expect(lost.file.sha256Checksum).toBe(await sha256Hex(big));
  });

  it('resumes a saved session and starts over when it is older than seven days', async () => {
    const u = uploadSetup();
    const big = bigBytes(3);
    const id = await u.newId();
    const uri = (await u.client.createResumable(meta('saved', id), big.byteLength)).value;
    await u.client.uploadChunk(uri, big.subarray(0, 4 * MB), 0, big.byteLength);
    u.ctx.sessions.set(id, { uri, offset: 4 * MB, startedAt: u.clock.now() });
    u.drive.clearRequests();
    const resumed = await uploadConfirmed(u.ctx, id, await spec('saved', big), u.callbacks, false);
    expect(resumed.file.sha256Checksum).toBe(await sha256Hex(big));
    expect(u.drive.requests.map((r) => r.status)).toEqual([308, 200]);

    const oldId = await u.newId();
    u.ctx.sessions.set(oldId, {
      uri,
      offset: 0,
      startedAt: u.clock.now() - UPLOAD_SESSION_MAX_AGE_MS,
    });
    u.drive.clearRequests();
    await uploadConfirmed(u.ctx, oldId, await spec('old', big), u.callbacks, false);
    expect(u.drive.requests.map((r) => r.route)[0]).toBe('createResumable');
  });

  it('restarts under doubt after an expired session or a 409', async () => {
    const u = uploadSetup();
    const big = bigBytes(4);
    u.drive.injectFault({ route: 'uploadChunk', fault: 'expireSession' });
    u.drive.clearRequests();
    const id = await u.newId();
    const restarted = await uploadConfirmed(u.ctx, id, await spec('e', big), u.callbacks, false);
    expect(restarted.fileId).toBe(id);
    expect(u.drive.requests.map((r) => `${r.route}:${String(r.status)}`)).toEqual([
      'generateIds:200',
      'createResumable:200',
      'uploadChunk:404',
      'get:404',
      'createResumable:200',
      'uploadChunk:308',
      'uploadChunk:200',
    ]);

    const small = new Uint8Array([9, 8, 7]);
    const smallId = await u.newId();
    u.drive.injectFault({ route: 'createMultipart', fault: 'conflict409' });
    u.drive.clearRequests();
    const conflicted = await uploadConfirmed(
      u.ctx,
      smallId,
      await spec('c', small),
      u.callbacks,
      false,
    );
    // A `409` and then no file: a deleted file held the id, and Drive never takes an id twice, so
    // the resend goes under a fresh id (B11-fix ruling 14).
    expect(conflicted.fileId).not.toBe(smallId);
    expect(u.replaced).toEqual([smallId]);
    expect(u.drive.requests.map((r) => `${r.route}:${String(r.status)}`)).toEqual([
      'createMultipart:409',
      'get:404',
      'generateIds:200',
      'createMultipart:200',
    ]);
    expect(u.drive.requests.at(-1)?.fileId).toBe(conflicted.fileId);
  });

  it('settles doubt by checksum: same bytes are done, other bytes take a new id', async () => {
    const u = uploadSetup();
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const id = await u.newId();
    await uploadConfirmed(u.ctx, id, await spec('d', bytes), u.callbacks, false);
    u.drive.clearRequests();
    const again = await uploadConfirmed(u.ctx, id, await spec('d', bytes), u.callbacks, true);
    expect(again.fileId).toBe(id);
    expect(u.drive.requests.map((r) => r.route)).toEqual(['get']);

    const other = new Uint8Array([5, 6, 7]);
    const moved = await uploadConfirmed(u.ctx, id, await spec('d', other), u.callbacks, true);
    expect(moved.fileId).not.toBe(id);
    expect(u.replaced).toEqual([id]);
    expect(u.drive.file(ACCOUNT, moved.fileId)?.sha256Checksum).toBe(await sha256Hex(other));
  });

  it('deletes a file whose checksum does not match and gives up after six rounds', async () => {
    const u = uploadSetup();
    const bytes = new Uint8Array([1, 1, 2, 3, 5]);
    u.drive.injectFault({ route: 'delete', fault: 'error500' });
    const error = await failure(
      uploadConfirmed(
        u.ctx,
        await u.newId(),
        await spec('m', bytes, 'f'.repeat(64)),
        u.callbacks,
        false,
      ),
    );
    expectDriveError(error, RetryableError, { reason: 'uploadRounds' });
    expect(u.diags).toEqual(Array<string>(6).fill('sync.checksumMismatch'));
    expect(u.replaced).toHaveLength(6);
    // Only the file whose best-effort delete failed is left.
    expect(u.drive.files(ACCOUNT).filter((f) => f.name === 'm')).toHaveLength(1);
  });

  it('passes other errors through', async () => {
    const u = uploadSetup();
    u.drive.injectFault({ route: 'createMultipart', fault: 'storageFull' });
    const full = uploadConfirmed(
      u.ctx,
      await u.newId(),
      await spec('f', new Uint8Array(4)),
      u.callbacks,
      false,
    );
    expect(await failure(full)).toBeInstanceOf(StorageFullError);

    u.drive.injectFault({ route: 'uploadChunk', fault: 'storageFull' });
    const fullChunk = uploadConfirmed(
      u.ctx,
      await u.newId(),
      await spec('g', bigBytes(5)),
      u.callbacks,
      false,
    );
    expect(await failure(fullChunk)).toBeInstanceOf(StorageFullError);

    u.drive.injectFault({ route: 'get', fault: 'unauthorized', times: 2 });
    const doubtful = uploadConfirmed(
      u.ctx,
      await u.newId(),
      await spec('h', new Uint8Array(4)),
      u.callbacks,
      true,
    );
    expect(await failure(doubtful)).toBeInstanceOf(AuthError);

    // Chunks that keep failing (while the session query works) stop after the attempt cap.
    const failing = uploadSetup({
      fetch: (drive) => (request) => {
        const range = request.headers.get('content-range') ?? '';
        return request.method === 'PUT' && !range.startsWith('bytes */')
          ? Promise.resolve(jsonResponse(500, googleError(500, 'backendError')))
          : drive.fetch(request);
      },
    });
    failing.drive.clearRequests();
    const stuck = uploadConfirmed(
      failing.ctx,
      await failing.newId(),
      await spec('s', bigBytes(6)),
      failing.callbacks,
      false,
    );
    expectDriveError(await failure(drain(failing.clock, stuck)), RetryableError, { status: 500 });
    // createResumable plus one session query after each of the first three failed chunks.
    expect(failing.drive.requests.map((r) => r.route)).toEqual([
      'generateIds',
      'createResumable',
      'uploadChunk',
      'uploadChunk',
      'uploadChunk',
    ]);
  });
});
