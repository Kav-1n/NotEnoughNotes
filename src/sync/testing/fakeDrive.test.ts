import { describe, expect, it } from 'vitest';
import { sha256Hex } from '@/lib/sha256';
import { createFakeClock, type FakeClock } from '@/test/data';
import { yieldTurn } from '@/test/sync/devices';
import { createFakeDrive, type FakeDrive, type FakeRequestInfo } from './fakeDrive';

/**
 * FakeDrive itself (B11 Deliverable 10): the Drive v3 surface it models, its quirks and its fault
 * switches, driven through raw `fetch` requests so Q3 and B11w can rely on the documented
 * behaviour without going through the engine's client.
 */

const API = 'https://www.googleapis.com';
const ACCOUNT = 'acct';
const EMAIL = 'acct@example.com';
const START = 1_700_000_000_000;
const FOLDER = 'application/vnd.google-apps.folder';
const DAY = 24 * 3_600_000;
const BOUNDARY = 'b0und';
const PENDING = Symbol('pending');
const encoder = new TextEncoder();

interface CallInit {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | Uint8Array<ArrayBuffer>;
  /** Bearer token; `null` sends no Authorization header. Defaults to the harness token. */
  readonly token?: string | null;
  readonly signal?: AbortSignal;
}

type Call = (path: string, init?: CallInit) => Promise<Response>;

interface Harness {
  readonly clock: FakeClock;
  readonly drive: FakeDrive;
  /** A raw request to `API + path`, or to `path` itself when it is a full URL. */
  readonly call: Call;
}

interface FileResource {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly parents: readonly string[];
  readonly trashed: boolean;
  readonly appProperties: Readonly<Record<string, string>>;
  readonly createdTime: string;
  readonly version: string;
  readonly size?: string;
  readonly sha256Checksum?: string;
}

interface FileList {
  readonly files: readonly FileResource[];
  readonly nextPageToken?: string;
}

interface ChangeList {
  readonly changes: readonly {
    readonly kind: string;
    readonly fileId: string;
    readonly removed: boolean;
    readonly file?: FileResource;
  }[];
  readonly nextPageToken?: string;
  readonly newStartPageToken?: string;
}

interface ErrorBody {
  readonly error: {
    readonly code: number;
    readonly errors: readonly { readonly reason: string; readonly location?: string }[];
  };
}

function setup(seed = 3): Harness {
  const clock = createFakeClock(START);
  const drive = createFakeDrive({ clock, seed });
  drive.addAccount(ACCOUNT, EMAIL);
  return { clock, drive, call: caller(drive, drive.issueToken(ACCOUNT)) };
}

function caller(drive: FakeDrive, token: string): Call {
  return (path, init = {}) => {
    const headers: Record<string, string> = { ...init.headers };
    const bearer = init.token === undefined ? token : init.token;
    if (bearer !== null) {
      headers.authorization = `Bearer ${bearer}`;
    }
    return drive.fetch(
      new Request(path.startsWith('https://') ? path : `${API}${path}`, {
        method: init.method ?? 'GET',
        headers,
        ...(init.body === undefined ? {} : { body: init.body }),
        ...(init.signal === undefined ? {} : { signal: init.signal }),
      }),
    );
  };
}

function bytes(...values: number[]): Uint8Array<ArrayBuffer> {
  return new Uint8Array(values);
}

function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/** A multipart/related body as the client builds it, with the metadata part given as text. */
function multipart(
  metaText: string,
  media: Uint8Array,
  tail = `\r\n--${BOUNDARY}--`,
): Uint8Array<ArrayBuffer> {
  const head = `--${BOUNDARY}\r\nContent-Type: application/json\r\n\r\n${metaText}\r\n--${BOUNDARY}\r\nContent-Type: application/octet-stream\r\n\r\n`;
  return join(encoder.encode(head), media, encoder.encode(tail));
}

function postMultipart(
  h: Harness,
  body: Uint8Array<ArrayBuffer>,
  contentType = `multipart/related; boundary=${BOUNDARY}`,
  signal?: AbortSignal,
): Promise<Response> {
  return h.call('/upload/drive/v3/files?uploadType=multipart', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body,
    ...(signal === undefined ? {} : { signal }),
  });
}

function upload(
  h: Harness,
  meta: unknown,
  media: Uint8Array = new Uint8Array(0),
  signal?: AbortSignal,
): Promise<Response> {
  return postMultipart(h, multipart(JSON.stringify(meta), media), undefined, signal);
}

function createMeta(h: Harness, meta: unknown): Promise<Response> {
  return h.call('/drive/v3/files', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(meta),
  });
}

function patch(h: Harness, id: string, body: unknown): Promise<Response> {
  return h.call(`/drive/v3/files/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function startSession(h: Harness, meta: unknown, total: string | null): Promise<Response> {
  return h.call('/upload/drive/v3/files?uploadType=resumable', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(total === null ? {} : { 'x-upload-content-length': total }),
    },
    body: JSON.stringify(meta),
  });
}

function chunk(
  h: Harness,
  uri: string,
  range: string,
  data?: Uint8Array<ArrayBuffer>,
): Promise<Response> {
  return h.call(uri, {
    method: 'PUT',
    headers: { 'content-range': range },
    ...(data === undefined ? {} : { body: data }),
  });
}

async function json(response: Response): Promise<unknown> {
  return (await response.json()) as unknown;
}

async function fileOf(response: Response): Promise<FileResource> {
  expect(response.status).toBe(200);
  return (await response.json()) as FileResource;
}

async function listOf(response: Response): Promise<FileList> {
  expect(response.status).toBe(200);
  return (await response.json()) as FileList;
}

async function changesOf(response: Response): Promise<ChangeList> {
  expect(response.status).toBe(200);
  return (await response.json()) as ChangeList;
}

async function errorOf(
  response: Response,
): Promise<{ status: number; reason: string; location: string | null }> {
  const body = (await response.json()) as ErrorBody;
  expect(body.error.code).toBe(response.status);
  const first = body.error.errors[0];
  return {
    status: response.status,
    reason: first?.reason ?? '',
    location: first?.location ?? null,
  };
}

async function generateIds(h: Harness, query: string): Promise<string[]> {
  const response = await h.call(`/drive/v3/files/generateIds${query}`);
  expect(response.status).toBe(200);
  return ((await response.json()) as { ids: string[] }).ids;
}

async function startToken(h: Harness): Promise<string> {
  const response = await h.call('/drive/v3/changes/startPageToken');
  expect(response.status).toBe(200);
  return ((await response.json()) as { startPageToken: string }).startPageToken;
}

/** Names matched by `q`, in code-point order. */
async function listNames(h: Harness, q: string): Promise<string[]> {
  const list = await listOf(await h.call(`/drive/v3/files?q=${encodeURIComponent(q)}`));
  return list.files.map((f) => f.name).sort();
}

function nth(list: readonly string[], index: number): string {
  const value = list[index];
  if (value === undefined) {
    throw new Error(`missing item ${String(index)}`);
  }
  return value;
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

async function turns(count = 20): Promise<void> {
  for (let i = 0; i < count; i++) {
    await yieldTurn();
  }
}

/** `until` gives up after this many turns (far beyond any thread-pool delay; a test bug). */
const MAX_WAIT_TURNS = 1_000_000;

/**
 * Waits turn by turn until `predicate` holds. FakeDrive hashes a body with WebCrypto on the thread
 * pool before it commits, which can take any number of turns on a loaded machine, so a test waits
 * for the effect instead of a fixed number of turns.
 */
async function until(predicate: () => boolean, label: string): Promise<void> {
  for (let turn = 0; !predicate(); turn++) {
    if (turn >= MAX_WAIT_TURNS) {
      throw new Error(`FakeDrive test: ${label} never happened`);
    }
    await yieldTurn();
  }
}

interface NodeBuiltins {
  readonly getBuiltinModule?: (id: string) => unknown;
}

/**
 * V8's `gc()`, which runs a full collection. The test process does not expose it, so this turns
 * `--expose-gc` on for one new context and off again (the way Jest's leak detector does).
 */
function exposeGc(): () => void {
  const node = (globalThis as { process?: NodeBuiltins }).process;
  const v8 = node?.getBuiltinModule?.('node:v8') as
    { setFlagsFromString(flags: string): void } | undefined;
  const vm = node?.getBuiltinModule?.('node:vm') as
    { runInNewContext(code: string): unknown } | undefined;
  if (v8 === undefined || vm === undefined) {
    throw new Error('FakeDrive test: gc() needs Node 22.3 or later');
  }
  v8.setFlagsFromString('--expose-gc');
  try {
    return vm.runInNewContext('gc') as () => void;
  } finally {
    v8.setFlagsFromString('--no-expose-gc');
  }
}

describe('FakeDrive routing and auth', () => {
  it('rejects foreign origins and logs unknown routes as 404', async () => {
    const h = setup();
    await expect(h.drive.fetch(new Request('https://example.com/drive/v3/files'))).rejects.toThrow(
      TypeError,
    );
    const log = h.drive.requests;
    expect(await errorOf(await h.call('/drive/v3/about'))).toEqual({
      status: 404,
      reason: 'notFound',
      location: null,
    });
    expect(log).toEqual([
      { route: 'unknown', method: 'GET', fileId: null, status: 404, fault: null },
    ]);
    h.drive.clearRequests();
    expect(h.drive.requests).toBe(log);
    expect(log).toHaveLength(0);
  });

  it('checks the bearer token, its account and its scope', async () => {
    const h = setup();
    const missing = await h.call('/drive/v3/files', { token: null });
    expect(missing.status).toBe(401);
    expect(missing.headers.get('www-authenticate')).toContain('invalid_token');
    expect(h.drive.requests.at(-1)).toMatchObject({ route: 'list', status: 401 });

    const second = h.drive.issueToken(ACCOUNT);
    expect((await h.call('/drive/v3/files', { token: second })).status).toBe(200);
    h.drive.revokeToken(second);
    h.drive.revokeToken('tok_unknown');
    expect((await h.call('/drive/v3/files', { token: second })).status).toBe(401);
    expect((await h.call('/drive/v3/files')).status).toBe(200);

    expect(() => h.drive.issueToken('nobody')).toThrow('unknown account');
    expect(() => h.drive.files('nobody')).toThrow('unknown account');
    h.drive.addAccount(ACCOUNT, 'other@example.com');
    expect(await json(await h.call('/oauth2/v3/userinfo'))).toEqual({ sub: ACCOUNT, email: EMAIL });

    const narrow = h.drive.issueToken(ACCOUNT, { insufficientScope: true });
    const denied = await h.call('/drive/v3/files', { token: narrow });
    expect(denied.headers.get('www-authenticate')).toContain('insufficient_scope');
    expect(await errorOf(denied)).toEqual({
      status: 403,
      reason: 'insufficientPermissions',
      location: null,
    });
    expect((await h.call('/oauth2/v3/userinfo', { token: narrow })).status).toBe(200);

    h.drive.expireTokens();
    expect((await h.call('/oauth2/v3/userinfo')).status).toBe(401);
  });

  it('keeps accounts apart', async () => {
    const h = setup();
    h.drive.addAccount('other', 'other@example.com');
    const other = caller(h.drive, h.drive.issueToken('other'));
    const id = await h.drive.plant(ACCOUNT, { name: 'mine', parents: [] });
    expect((await listOf(await other('/drive/v3/files'))).files).toEqual([]);
    expect((await other(`/drive/v3/files/${id}`)).status).toBe(404);
    expect(await json(await other('/oauth2/v3/userinfo'))).toEqual({
      sub: 'other',
      email: 'other@example.com',
    });
    expect(h.drive.files('other')).toEqual([]);
    expect(h.drive.file('other', id)).toBeNull();
  });
});

describe('FakeDrive files', () => {
  it('hands out generated ids in clamped batches', async () => {
    const h = setup();
    expect(await generateIds(h, '')).toHaveLength(10);
    expect(await generateIds(h, '?count=0')).toHaveLength(1);
    const many = await generateIds(h, '?count=5000');
    expect(many).toHaveLength(1000);
    expect(new Set(many).size).toBe(1000);
    expect(nth(many, 0)).toMatch(/^gen[0-9a-z]{22}$/);
  });

  it('creates files by multipart and metadata requests and validates them', async () => {
    const h = setup();
    const ids = await generateIds(h, '?count=2');
    const folder = await fileOf(
      await createMeta(h, { id: nth(ids, 0), name: 'Folder', mimeType: FOLDER }),
    );
    expect(folder).toEqual({
      id: nth(ids, 0),
      name: 'Folder',
      mimeType: FOLDER,
      parents: [],
      trashed: false,
      appProperties: {},
      createdTime: new Date(START).toISOString(),
      version: '1',
    });
    const media = bytes(1, 2, 3);
    const file = await fileOf(
      await upload(
        h,
        {
          id: nth(ids, 1),
          name: 'a.bin',
          parents: [folder.id, 7],
          appProperties: { k: 'log', n: 5 },
        },
        media,
      ),
    );
    expect(file).toMatchObject({
      id: nth(ids, 1),
      parents: [folder.id],
      mimeType: 'application/octet-stream',
      appProperties: { k: 'log' },
      size: '3',
      sha256Checksum: await sha256Hex(media),
    });
    const serverId = await fileOf(await createMeta(h, { name: 'no id' }));
    expect(serverId.id).toMatch(/^srv/);
    expect(serverId.size).toBe('0');

    // Rejected while running: logged under the route.
    expect(await errorOf(await upload(h, { id: 'made-up', name: 'x' }))).toEqual({
      status: 400,
      reason: 'fileIdNotUsable',
      location: 'id',
    });
    expect(await errorOf(await upload(h, { id: nth(ids, 1), name: 'x' }))).toEqual({
      status: 409,
      reason: 'fileIdInUse',
      location: 'id',
    });
    expect(await errorOf(await upload(h, { name: 'x', parents: ['ghost'] }))).toEqual({
      status: 404,
      reason: 'notFound',
      location: 'parents',
    });
    expect(h.drive.requests.at(-1)).toMatchObject({ route: 'createMultipart', status: 404 });

    // Rejected while parsing: logged as `unknown`.
    expect(await errorOf(await createMeta(h, { mimeType: FOLDER }))).toEqual({
      status: 400,
      reason: 'required',
      location: null,
    });
    expect((await errorOf(await createMeta(h, [1]))).reason).toBe('required');
    expect(h.drive.requests.at(-1)).toMatchObject({ route: 'unknown', status: 400 });
    const meta = JSON.stringify({ name: 'x' });
    const malformed: [string, Uint8Array<ArrayBuffer>, string?][] = [
      ['no boundary', multipart(meta, media), 'multipart/related'],
      ['metadata not JSON', multipart('{oops', media)],
      ['no leading boundary', join(encoder.encode('junk'), multipart(meta, media))],
      ['no closing boundary', multipart(meta, media, '')],
      ['no metadata part', encoder.encode(`--${BOUNDARY}\r\n`)],
      ['no media headers', encoder.encode(`--${BOUNDARY}\r\n\r\n${meta}\r\n--${BOUNDARY}\r\nX`)],
    ];
    for (const [label, body, type] of malformed) {
      expect(await errorOf(await postMultipart(h, body, type)), label).toEqual({
        status: 400,
        reason: 'badContent',
        location: null,
      });
      expect(h.drive.requests.at(-1), label).toMatchObject({ route: 'unknown', status: 400 });
    }
    expect(h.drive.files(ACCOUNT)).toHaveLength(3);
  });

  it('reads metadata and media, honouring byte ranges', async () => {
    const h = setup();
    const content = bytes(0, 1, 2, 3, 4, 5, 6, 7, 8, 9);
    const id = await h.drive.plant(ACCOUNT, {
      name: 'ten',
      parents: [],
      content,
      mimeType: 'text/plain',
    });
    const folderId = await h.drive.plant(ACCOUNT, { name: 'dir', parents: [], mimeType: FOLDER });
    expect(await fileOf(await h.call(`/drive/v3/files/${id}`))).toMatchObject({
      name: 'ten',
      mimeType: 'text/plain',
      size: '10',
    });
    const folder = await fileOf(await h.call(`/drive/v3/files/${folderId}`));
    expect(folder).not.toHaveProperty('size');
    expect(folder).not.toHaveProperty('sha256Checksum');

    const full = await h.call(`/drive/v3/files/${id}?alt=media`);
    expect(full.status).toBe(200);
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(content);
    const ranged = await h.call(`/drive/v3/files/${id}?alt=media`, {
      headers: { range: 'bytes=2-100' },
    });
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get('content-range')).toBe('bytes 2-9/10');
    expect(new Uint8Array(await ranged.arrayBuffer())).toEqual(content.slice(2));
    const openEnded = await h.call(`/drive/v3/files/${id}?alt=media`, {
      headers: { range: 'bytes=4-' },
    });
    expect(openEnded.status).toBe(200);

    expect(await errorOf(await h.call('/drive/v3/files/nope'))).toEqual({
      status: 404,
      reason: 'notFound',
      location: 'fileId',
    });
    expect((await h.call('/drive/v3/files/nope?alt=media')).status).toBe(404);
  });

  it('patches metadata, replaces media and deletes whole subtrees', async () => {
    const h = setup();
    const folder = await h.drive.plant(ACCOUNT, { name: 'dir', parents: [], mimeType: FOLDER });
    const child = await h.drive.plant(ACCOUNT, {
      name: 'child',
      parents: [folder],
      appProperties: { k: 'nb', keep: '1' },
    });
    const grandchild = await h.drive.plant(ACCOUNT, { name: 'grandchild', parents: [child] });
    const other = await h.drive.plant(ACCOUNT, { name: 'other', parents: [] });

    const patched = await fileOf(
      await patch(h, child, {
        name: 'renamed',
        trashed: true,
        appProperties: { k: null, extra: 'x', bad: 5 },
      }),
    );
    expect(patched).toMatchObject({
      name: 'renamed',
      trashed: true,
      appProperties: { keep: '1', extra: 'x' },
      version: '2',
    });
    expect(await errorOf(await patch(h, child, [1]))).toEqual({
      status: 400,
      reason: 'badContent',
      location: null,
    });
    expect(h.drive.requests.at(-1)).toMatchObject({ route: 'update', fileId: child, status: 400 });
    expect((await patch(h, 'nope', {})).status).toBe(404);

    const media = bytes(4, 5, 6, 7);
    const replace = (id: string): Promise<Response> =>
      h.call(`/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', body: media });
    expect(await fileOf(await replace(other))).toMatchObject({
      size: '4',
      sha256Checksum: await sha256Hex(media),
      version: '2',
    });
    expect(h.drive.file(ACCOUNT, other)?.contentWrites).toBe(2);
    expect(h.drive.rewrites(ACCOUNT).map((f) => f.id)).toEqual([other]);
    expect((await replace('nope')).status).toBe(404);

    const token = await startToken(h);
    expect((await h.call(`/drive/v3/files/${folder}`, { method: 'DELETE' })).status).toBe(204);
    expect(h.drive.files(ACCOUNT).map((f) => f.id)).toEqual([other]);
    expect(h.drive.files(ACCOUNT, { includeDeleted: true }).map((f) => f.name)).toEqual([
      'dir',
      'renamed',
      'grandchild',
      'other',
    ]);
    const feed = await changesOf(await h.call(`/drive/v3/changes?pageToken=${token}`));
    expect(feed.changes).toEqual([
      { kind: 'drive#change', fileId: grandchild, removed: true },
      { kind: 'drive#change', fileId: child, removed: true },
      { kind: 'drive#change', fileId: folder, removed: true },
    ]);
    expect((await h.call(`/drive/v3/files/${folder}`, { method: 'DELETE' })).status).toBe(404);
  });

  it("never accepts a deleted file's id again (B11-fix ruling 14)", async () => {
    const h = setup();
    const ids = await generateIds(h, '?count=2');
    const multi = nth(ids, 0);
    const resumable = nth(ids, 1);
    expect((await upload(h, { id: multi, name: 'm' }, bytes(1))).status).toBe(200);
    const started = await startSession(h, { id: resumable, name: 'r' }, '1');
    const uri = started.headers.get('location') ?? '';
    expect((await chunk(h, uri, 'bytes 0-0/1', bytes(2))).status).toBe(200);
    for (const id of [multi, resumable]) {
      expect((await h.call(`/drive/v3/files/${id}`, { method: 'DELETE' })).status).toBe(204);
    }
    expect(h.drive.files(ACCOUNT)).toEqual([]);

    const inUse = { status: 409, reason: 'fileIdInUse', location: 'id' };
    for (const id of [multi, resumable]) {
      expect(await errorOf(await upload(h, { id, name: 'again' }, bytes(3))), id).toEqual(inUse);
      expect(await errorOf(await startSession(h, { id, name: 'again' }, '1')), id).toEqual(inUse);
      expect(await errorOf(await createMeta(h, { id, name: 'again' })), id).toEqual(inUse);
    }
    expect(h.drive.files(ACCOUNT)).toEqual([]);
  });
});

describe('FakeDrive queries and lists', () => {
  async function seedTree(h: Harness): Promise<string> {
    const parent = await h.drive.plant(ACCOUNT, { name: 'P', parents: [], mimeType: FOLDER });
    await h.drive.plant(ACCOUNT, {
      name: "it's",
      parents: [parent],
      mimeType: 'text/plain',
      appProperties: { k: 'x' },
    });
    await h.drive.plant(ACCOUNT, {
      name: 'b',
      parents: [],
      mimeType: 'application/json',
      trashed: true,
    });
    await h.drive.plant(ACCOUNT, { name: 'c', parents: [parent] });
    return parent;
  }

  it('evaluates the Drive query language', async () => {
    const h = setup();
    const parent = await seedTree(h);
    const cases: [string, string[]][] = [
      ['', ['P', 'b', 'c', "it's"]],
      [`'${parent}' in parents`, ['c', "it's"]],
      ["name = 'it\\'s'", ["it's"]],
      [`name != 'c' and '${parent}' in parents`, ["it's"]],
      ["mimeType != 'text/plain' and trashed = false", ['P', 'c']],
      ["mimeType = 'application/json'", ['b']],
      ['trashed = true', ['b']],
      ['trashed != true', ['P', 'c', "it's"]],
      ['not trashed = true', ['P', 'c', "it's"]],
      ["appProperties has { key='k' and value='x' }", ["it's"]],
      ["(name = 'b' or name = 'c') and trashed = false", ['c']],
      ["name = 'b' or name = 'c' and trashed = false", ['b', 'c']],
      ["not (name = 'b' or name = 'c')", ['P', "it's"]],
      ["\tname = 'P'\n", ['P']],
    ];
    for (const [q, expected] of cases) {
      expect(await listNames(h, q), q).toEqual(expected);
    }
  });

  it('rejects malformed queries with 400 invalidQuery', async () => {
    const h = setup();
    await seedTree(h);
    const bad = [
      "name = 'open",
      "name = 'tail\\",
      "size = '1'",
      "name = 'a' name = 'b'",
      "name # 'a'",
      'name =',
      "name 'a'",
      'trashed = maybe',
      'trashed =',
      "'p' in folders",
      'appProperties has key',
      "(name = 'a'",
      "= 'a'",
      "name = 'a' and",
      'not',
      'mimeType = 5',
    ];
    for (const q of bad) {
      expect(await errorOf(await h.call(`/drive/v3/files?q=${encodeURIComponent(q)}`)), q).toEqual({
        status: 400,
        reason: 'invalidQuery',
        location: null,
      });
      expect(h.drive.requests.at(-1), q).toMatchObject({ route: 'list', status: 400 });
    }
  });

  it('pages and orders by creation time', async () => {
    const h = setup();
    for (const [i, name] of ['e', 'd', 'c', 'b', 'a'].entries()) {
      await h.drive.plant(ACCOUNT, { name, parents: [], createdTime: START - i * 1000 });
    }
    // Equal creation times fall back to the id.
    await h.drive.plant(ACCOUNT, { id: 'id-y', name: 'y', parents: [], createdTime: START + 5000 });
    await h.drive.plant(ACCOUNT, { id: 'id-x', name: 'x', parents: [], createdTime: START + 5000 });
    const names = async (query: string): Promise<string[]> =>
      (await listOf(await h.call(`/drive/v3/files?${query}`))).files.map((f) => f.name);
    expect(await names('orderBy=createdTime')).toEqual(['a', 'b', 'c', 'd', 'e', 'x', 'y']);
    expect(await names('orderBy=createdTime%20desc')).toEqual(['y', 'x', 'e', 'd', 'c', 'b', 'a']);

    const page = (token: string): Promise<FileList> =>
      h
        .call(`/drive/v3/files?orderBy=createdTime&pageSize=3&pageToken=${token}`)
        .then((response) => listOf(response));
    const first = await page('0');
    expect(first.files.map((f) => f.name)).toEqual(['a', 'b', 'c']);
    expect(first.nextPageToken).toBe('3');
    const second = await page('3');
    expect(second.files.map((f) => f.name)).toEqual(['d', 'e', 'x']);
    expect(second.nextPageToken).toBe('6');
    const last = await page('6');
    expect(last.files.map((f) => f.name)).toEqual(['y']);
    expect(last).not.toHaveProperty('nextPageToken');
  });

  it('serves lists from the past when asked to be stale', async () => {
    const h = setup();
    h.drive.setStaleListMs(10_000);
    const folder = await h.drive.plant(ACCOUNT, { name: 'dir', parents: [], mimeType: FOLDER });
    const child = await h.drive.plant(ACCOUNT, { name: 'child', parents: [folder] });
    const listed = async (): Promise<Record<string, boolean>> =>
      Object.fromEntries(
        (await listOf(await h.call('/drive/v3/files'))).files.map((f): [string, boolean] => [
          f.name,
          f.trashed,
        ]),
      );
    expect(await listed()).toEqual({});
    h.clock.advance(10_000);
    expect(await listed()).toEqual({ dir: false, child: false });
    h.drive.adminTrash(ACCOUNT, folder, true);
    expect(await listed()).toEqual({ dir: false, child: false });
    h.clock.advance(10_000);
    expect(await listed()).toEqual({ dir: true, child: true });
    h.drive.adminDelete(ACCOUNT, child);
    expect(await listed()).toEqual({ dir: true, child: true });
    h.clock.advance(10_000);
    expect(await listed()).toEqual({ dir: true });
    // Metadata reads are never stale.
    expect((await h.call(`/drive/v3/files/${child}`)).status).toBe(404);
    h.drive.setStaleListMs(-1);
    h.drive.adminTrash(ACCOUNT, folder, false);
    expect(await listed()).toEqual({ dir: false });
  });
});

describe('FakeDrive change feed', () => {
  it('pages, keeps the last change per file and reports removals', async () => {
    const h = setup();
    expect(await startToken(h)).toBe('1');
    const a = await h.drive.plant(ACCOUNT, { name: 'a', parents: [] });
    const b = await h.drive.plant(ACCOUNT, { name: 'b', parents: [] });
    const c = await h.drive.plant(ACCOUNT, { name: 'c', parents: [] });
    h.drive.adminTrash(ACCOUNT, a, true);
    h.drive.adminDelete(ACCOUNT, b);
    expect(await startToken(h)).toBe('6');

    const all = await changesOf(await h.call('/drive/v3/changes?pageToken=1'));
    expect(all.changes.map((ch) => [ch.fileId, ch.removed, ch.file?.trashed ?? null])).toEqual([
      [c, false, false],
      [a, false, true],
      [b, true, null],
    ]);
    expect(all.newStartPageToken).toBe('6');
    expect(all).not.toHaveProperty('nextPageToken');

    const page = (token: string): Promise<ChangeList> =>
      h
        .call(`/drive/v3/changes?pageToken=${token}&pageSize=2`)
        .then((response) => changesOf(response));
    const first = await page('1');
    expect(first.changes.map((ch) => ch.fileId)).toEqual([a, b]);
    expect(first.nextPageToken).toBe('3');
    expect(first).not.toHaveProperty('newStartPageToken');
    const second = await page('3');
    expect(second.changes.map((ch) => ch.fileId)).toEqual([c, a]);
    expect(second.nextPageToken).toBe('5');
    const third = await page('5');
    expect(third.changes.map((ch) => ch.fileId)).toEqual([b]);
    expect(third.newStartPageToken).toBe('6');
    expect(await changesOf(await h.call('/drive/v3/changes?pageToken=6'))).toEqual({
      changes: [],
      newStartPageToken: '6',
    });

    for (const token of ['abc', '0', '7', '']) {
      expect(await errorOf(await h.call(`/drive/v3/changes?pageToken=${token}`)), token).toEqual({
        status: 400,
        reason: 'invalid',
        location: 'pageToken',
      });
    }
  });

  it('delays changes but never moves the token past an invisible one', async () => {
    const h = setup();
    h.drive.setChangeDelayMs(5_000);
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) {
      ids.push(await h.drive.plant(ACCOUNT, { name: `f${String(i)}`, parents: [] }));
    }
    const early = await changesOf(await h.call('/drive/v3/changes?pageToken=1'));
    const token = early.newStartPageToken ?? '';
    const seen = early.changes.length;
    expect(Number(token)).toBe(seen + 1);
    expect(seen).toBeLessThan(10);
    expect(early.changes.map((ch) => ch.fileId)).toEqual(ids.slice(0, seen));
    h.clock.advance(5_000);
    const late = await changesOf(await h.call(`/drive/v3/changes?pageToken=${token}`));
    expect(late.changes.map((ch) => ch.fileId)).toEqual(ids.slice(seen));
    expect(late.newStartPageToken).toBe('11');

    h.drive.setChangeDelayMs(-1);
    const now = await h.drive.plant(ACCOUNT, { name: 'now', parents: [] });
    const instant = await changesOf(await h.call('/drive/v3/changes?pageToken=11'));
    expect(instant.changes.map((ch) => ch.fileId)).toEqual([now]);
  });
});

describe('FakeDrive resumable uploads', () => {
  it('runs a session chunk by chunk and rejects bad chunks', async () => {
    const h = setup();
    const id = nth(await generateIds(h, '?count=1'), 0);
    const content = bytes(0, 1, 2, 3, 4, 5, 6, 7, 8, 9);
    const start = await startSession(h, { id, name: 'big', appProperties: { k: 'blob' } }, '10');
    expect(start.status).toBe(200);
    const uri = start.headers.get('location') ?? '';
    expect(uri).toMatch(
      /^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\?uploadType=resumable&upload_id=\d+$/,
    );

    const fresh = await chunk(h, uri, 'bytes */10');
    expect(fresh.status).toBe(308);
    expect(fresh.headers.get('range')).toBeNull();
    const part = await chunk(h, uri, 'bytes 0-4/10', content.slice(0, 5));
    expect(part.status).toBe(308);
    expect(part.headers.get('range')).toBe('bytes=0-4');
    expect((await chunk(h, uri, 'bytes */10')).headers.get('range')).toBe('bytes=0-4');
    expect(h.drive.file(ACCOUNT, id)).toBeNull();

    const badChunks: [string, Uint8Array<ArrayBuffer>][] = [
      ['bytes 5-9/11', content.slice(5)],
      ['bytes 6-9/10', content.slice(6)],
      ['bytes 5-9/10', content.slice(5, 8)],
      ['5-9/10', content.slice(5)],
    ];
    for (const [range, data] of badChunks) {
      expect(await errorOf(await chunk(h, uri, range, data)), range).toEqual({
        status: 400,
        reason: 'badContent',
        location: null,
      });
    }
    const done = await fileOf(await chunk(h, uri, 'bytes 5-9/10', content.slice(5)));
    expect(done).toMatchObject({
      id,
      name: 'big',
      appProperties: { k: 'blob' },
      size: '10',
      sha256Checksum: await sha256Hex(content),
    });
    expect(await fileOf(await chunk(h, uri, 'bytes */10'))).toEqual(done);
    expect(h.drive.requests.filter((r) => r.route === 'unknown')).toEqual([]);

    const unknownSession = `${API}/upload/drive/v3/files?uploadType=resumable&upload_id=999`;
    expect((await chunk(h, unknownSession, 'bytes */10')).status).toBe(404);
    expect(await errorOf(await startSession(h, { name: 'x' }, null))).toEqual({
      status: 400,
      reason: 'badContent',
      location: null,
    });
    expect(h.drive.requests.at(-1)).toMatchObject({ route: 'createResumable', status: 400 });
    expect((await startSession(h, { name: 'x' }, '-1')).status).toBe(400);
    expect(await errorOf(await startSession(h, { id, name: 'again' }, '1'))).toEqual({
      status: 409,
      reason: 'fileIdInUse',
      location: 'id',
    });
  });

  it('expires sessions after seven days, on request and through the expireSession fault', async () => {
    const h = setup();
    const open = async (): Promise<string> =>
      (await startSession(h, { name: 'x' }, '4')).headers.get('location') ?? '';
    const old = await open();
    h.clock.advance(7 * DAY);
    expect((await chunk(h, old, 'bytes */4')).status).toBe(308);
    h.clock.advance(1);
    expect((await chunk(h, old, 'bytes */4')).status).toBe(404);

    const a = await open();
    const b = await open();
    h.drive.expireSessions(ACCOUNT);
    expect((await chunk(h, a, 'bytes */4')).status).toBe(404);
    expect((await chunk(h, b, 'bytes */4')).status).toBe(404);

    const c = await open();
    const d = await open();
    h.drive.injectFault({ route: 'uploadChunk', fault: 'expireSession' });
    expect(await errorOf(await chunk(h, c, 'bytes 0-3/4', bytes(1, 2, 3, 4)))).toEqual({
      status: 404,
      reason: 'notFound',
      location: null,
    });
    expect(h.drive.requests.at(-1)).toMatchObject({
      route: 'uploadChunk',
      status: 404,
      fault: 'expireSession',
    });
    expect((await chunk(h, d, 'bytes */4')).status).toBe(404);
  });
});

describe('FakeDrive quota', () => {
  it('enforces the storage quota on every write path', async () => {
    const h = setup();
    h.drive.setQuota(ACCOUNT, 10);
    const first = await fileOf(await upload(h, { name: 'eight' }, new Uint8Array(8)));
    expect(await errorOf(await upload(h, { name: 'three' }, new Uint8Array(3)))).toEqual({
      status: 403,
      reason: 'storageQuotaExceeded',
      location: null,
    });
    const media = (size: number): Promise<Response> =>
      h.call(`/upload/drive/v3/files/${first.id}?uploadType=media`, {
        method: 'PATCH',
        body: new Uint8Array(size),
      });
    expect((await media(10)).status).toBe(200);
    expect((await errorOf(await media(11))).reason).toBe('storageQuotaExceeded');
    expect((await createMeta(h, { name: 'empty' })).status).toBe(200);
    const uri = (await startSession(h, { name: 'four' }, '4')).headers.get('location') ?? '';
    expect((await errorOf(await chunk(h, uri, 'bytes 0-1/4', new Uint8Array(2)))).reason).toBe(
      'storageQuotaExceeded',
    );
    expect((await media(2)).status).toBe(200);
    expect((await chunk(h, uri, 'bytes 0-1/4', new Uint8Array(2))).status).toBe(308);
    h.drive.setQuota(ACCOUNT, null);
    expect((await upload(h, { name: 'big' }, new Uint8Array(100))).status).toBe(200);
    expect(() => {
      h.drive.setQuota('nobody', 1);
    }).toThrow('unknown account');
  });
});

describe('FakeDrive fault switches', () => {
  it('fails matching requests by route, file, predicate and count', async () => {
    const h = setup();
    const x = await h.drive.plant(ACCOUNT, {
      name: 'x',
      parents: [],
      content: bytes(1, 2, 3, 4),
      appProperties: { k: 'x' },
    });
    const y = await h.drive.plant(ACCOUNT, { name: 'y', parents: [], appProperties: { k: 'y' } });
    const get = async (id: string, suffix = ''): Promise<number> =>
      (await h.call(`/drive/v3/files/${id}${suffix}`)).status;

    h.drive.injectFault({ route: 'get', fileId: x, fault: 'error500', times: 2 });
    expect([await get(y), await get(x), await get(x), await get(x)]).toEqual([200, 500, 500, 200]);

    h.drive.injectFault({ route: ['list', 'getMedia'], fault: 'error503' });
    expect(await get(x)).toBe(200);
    const unavailable = await h.call('/drive/v3/files');
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get('retry-after')).toBe('1');
    expect(await get(x, '?alt=media')).toBe(200);

    const seen: FakeRequestInfo[] = [];
    h.drive.injectFault({
      fault: 'rate429',
      match: (info) => {
        seen.push(info);
        return info.appProperties?.k === 'x';
      },
    });
    expect(await get(y)).toBe(200);
    const limited = await h.call(`/drive/v3/files/${x}`);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('2');
    expect(seen).toEqual([
      { route: 'get', method: 'GET', account: ACCOUNT, fileId: y, appProperties: { k: 'y' } },
      { route: 'get', method: 'GET', account: ACCOUNT, fileId: x, appProperties: { k: 'x' } },
    ]);

    // Rules apply in the order they were injected.
    h.drive.injectFault({ route: 'get', fault: 'error500' });
    h.drive.injectFault({ route: 'get', fault: 'rateLimit403' });
    expect(await get(x)).toBe(500);
    expect(await errorOf(await h.call(`/drive/v3/files/${x}`))).toEqual({
      status: 403,
      reason: 'userRateLimitExceeded',
      location: null,
    });
    expect(await get(x)).toBe(200);

    // A fault waits for a route it can apply to.
    h.drive.injectFault({ fault: 'truncate' });
    expect(await get(x)).toBe(200);
    const half = await h.call(`/drive/v3/files/${x}?alt=media`);
    expect(new Uint8Array(await half.arrayBuffer())).toEqual(bytes(1, 2));
    expect(h.drive.requests.at(-1)).toMatchObject({
      route: 'getMedia',
      status: 200,
      fault: 'truncate',
    });

    h.drive.injectFault({ route: 'userinfo', fault: 'unauthorized', times: Infinity });
    for (let i = 0; i < 4; i++) {
      expect(await errorOf(await h.call('/oauth2/v3/userinfo'))).toEqual({
        status: 401,
        reason: 'authError',
        location: null,
      });
    }
    h.drive.clearFaults();
    expect((await h.call('/oauth2/v3/userinfo')).status).toBe(200);
  });

  it('applies each fault only to the routes it can affect', async () => {
    const h = setup();
    const id = await h.drive.plant(ACCOUNT, { name: 'x', parents: [] });
    h.drive.injectFault({ fault: 'invalidPageToken' });
    h.drive.injectFault({ fault: 'conflict409' });
    h.drive.injectFault({ fault: 'storageFull' });
    expect((await h.call(`/drive/v3/files/${id}`)).status).toBe(200);
    expect((await h.call('/drive/v3/files')).status).toBe(200);
    expect(await errorOf(await h.call('/drive/v3/changes?pageToken=1'))).toEqual({
      status: 400,
      reason: 'invalid',
      location: 'pageToken',
    });
    expect(await errorOf(await createMeta(h, { name: 'dup' }))).toEqual({
      status: 409,
      reason: 'fileIdInUse',
      location: null,
    });
    expect(await errorOf(await startSession(h, { name: 's' }, '4'))).toEqual({
      status: 403,
      reason: 'storageQuotaExceeded',
      location: null,
    });
    expect(h.drive.files(ACCOUNT)).toHaveLength(1);
  });

  it('alters the bytes an updateMedia stores through a rule, never a random fault (B11-fix ruling 14)', async () => {
    const h = setup();
    const id = await h.drive.plant(ACCOUNT, { name: 'x', parents: [], content: bytes(1) });
    const media = bytes(4, 5, 6, 7);
    const sent = await sha256Hex(media);
    const replace = (): Promise<Response> =>
      h.call(`/upload/drive/v3/files/${id}?uploadType=media`, { method: 'PATCH', body: media });

    h.drive.setRandomFaults({ rate: 1, kinds: ['alter'], seed: 7 });
    expect((await fileOf(await replace())).sha256Checksum).toBe(sent);
    expect(h.drive.requests.at(-1)).toMatchObject({ route: 'updateMedia', fault: null });
    h.drive.setRandomFaults(null);

    h.drive.injectFault({ route: 'updateMedia', fault: 'alter' });
    const altered = await fileOf(await replace());
    const stored = h.drive.file(ACCOUNT, id)?.content ?? new Uint8Array(0);
    expect(stored.byteLength).toBe(media.byteLength);
    expect(stored).not.toEqual(media);
    expect(altered.sha256Checksum).toBe(await sha256Hex(stored));
    expect(altered.sha256Checksum).not.toBe(sent);
    expect(h.drive.requests.at(-1)).toMatchObject({
      route: 'updateMedia',
      status: 200,
      fault: 'alter',
    });
    expect((await fileOf(await replace())).sha256Checksum).toBe(sent);
  });

  it('fails before or after the commit, hangs and drops connections', async () => {
    const h = setup();
    const ids = await generateIds(h, '?count=4');
    const exists = (i: number): boolean => h.drive.file(ACCOUNT, nth(ids, i)) !== null;

    h.drive.injectFault({ route: 'createMultipart', fault: 'error500' });
    expect((await upload(h, { id: nth(ids, 0), name: 'a' })).status).toBe(500);
    expect(exists(0)).toBe(false);

    h.drive.injectFault({ route: 'createMultipart', fault: 'networkBefore' });
    await expect(upload(h, { id: nth(ids, 1), name: 'b' })).rejects.toThrow(TypeError);
    expect(exists(1)).toBe(false);
    h.drive.injectFault({ route: 'createMultipart', fault: 'networkAfter' });
    await expect(upload(h, { id: nth(ids, 1), name: 'b' })).rejects.toThrow(TypeError);
    expect(exists(1)).toBe(true);
    expect(h.drive.requests.slice(-2).map((r) => [r.status, r.fault])).toEqual([
      ['network', 'networkBefore'],
      ['network', 'networkAfter'],
    ]);

    for (const [index, fault] of [
      [2, 'timeoutBefore'],
      [3, 'timeoutAfter'],
    ] as const) {
      const controller = new AbortController();
      h.drive.injectFault({ route: 'createMultipart', fault });
      const logged = h.drive.requests.length;
      const outcome = observe(
        upload(h, { id: nth(ids, index), name: fault }, undefined, controller.signal),
      );
      // FakeDrive logs a request once it has handled it, and `timeoutAfter` commits first (a
      // WebCrypto hash on the thread pool): wait for the entry, then check that the request hangs.
      await until(() => h.drive.requests.length > logged, `the ${fault} request`);
      await turns();
      expect(outcome(), fault).toBe(PENDING);
      expect(h.drive.requests.at(-1), fault).toMatchObject({ status: 'hang', fault });
      expect(exists(index), fault).toBe(fault === 'timeoutAfter');
      controller.abort();
      await until(() => outcome() !== PENDING, `the ${fault} abort`);
      expect(outcome(), fault).toMatchObject({ name: 'AbortError' });
    }

    const aborted = new AbortController();
    aborted.abort();
    h.drive.injectFault({ route: 'get', fault: 'timeoutBefore' });
    await expect(
      h.call(`/drive/v3/files/${nth(ids, 1)}`, { signal: aborted.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    const empty = await h.drive.plant(ACCOUNT, { name: 'empty', parents: [] });
    h.drive.injectFault({ route: 'getMedia', fault: 'alter' });
    const altered = await h.call(`/drive/v3/files/${empty}?alt=media`);
    expect(altered.status).toBe(200);
    expect((await altered.arrayBuffer()).byteLength).toBe(0);
    expect(h.drive.requests.at(-1)).toMatchObject({ route: 'getMedia', fault: 'alter' });
  });

  it('keeps a hanging request alive, so its abort still arrives after a garbage collection', async () => {
    // Node's Request follows the signal it was built with only through a WeakRef to its own
    // AbortController. A hanging request that nothing else holds (the engine's client builds it
    // inline) would be collected, and the client's timeout or abort would never reach it.
    const gc = exposeGc();
    const h = setup();
    const id = await h.drive.plant(ACCOUNT, { name: 'x', parents: [] });
    for (const fault of ['timeoutBefore', 'timeoutAfter'] as const) {
      const controller = new AbortController();
      h.drive.injectFault({ route: 'get', fault });
      const logged = h.drive.requests.length;
      const outcome = observe(h.call(`/drive/v3/files/${id}`, { signal: controller.signal }));
      await until(() => h.drive.requests.length > logged, `the ${fault} request`);
      expect(h.drive.requests.at(-1), fault).toMatchObject({ status: 'hang', fault });
      // The turns end the job that built the request, so its WeakRef no longer pins anything.
      await turns();
      gc();
      await turns();
      gc();
      expect(outcome(), fault).toBe(PENDING);
      // The abort reaches the request synchronously and the rejection needs only microtasks.
      controller.abort();
      await turns();
      expect(outcome(), fault).toMatchObject({ name: 'AbortError' });
    }
  });

  it('draws seeded random faults reproducibly, only where they apply', async () => {
    const run = async (): Promise<string[]> => {
      const h = setup();
      await h.drive.plant(ACCOUNT, { id: 'f', name: 'f', parents: [], content: bytes(1, 2, 3, 4) });
      h.drive.setRandomFaults({ rate: 0.5, kinds: ['error500', 'truncate'], seed: 42 });
      for (let i = 0; i < 40; i++) {
        await h.call(i % 2 === 0 ? '/drive/v3/files/f' : '/drive/v3/files/f?alt=media');
      }
      return h.drive.requests.map((r) => `${r.route}:${String(r.status)}:${String(r.fault)}`);
    };
    const first = await run();
    expect(await run()).toEqual(first);
    expect(
      first.filter((entry) => entry.startsWith('get:') && entry.endsWith(':truncate')),
    ).toEqual([]);
    expect(first).toContain('getMedia:200:truncate');
    expect(first).toContain('get:500:error500');
    expect(first).toContain('get:200:null');

    const h = setup();
    const id = await h.drive.plant(ACCOUNT, { name: 'x', parents: [] });
    const status = async (): Promise<number> => (await h.call(`/drive/v3/files/${id}`)).status;
    h.drive.setRandomFaults({ rate: 1, kinds: ['expireSession'], seed: 1 });
    expect(await status()).toBe(200);
    h.drive.setRandomFaults({ rate: 1, kinds: ['error503'], seed: 1 });
    expect(await status()).toBe(503);
    h.drive.setRandomFaults(null);
    expect(await status()).toBe(200);
    h.drive.setRandomFaults({ rate: 1, kinds: ['error503'], seed: 1 });
    h.drive.clearFaults();
    expect(await status()).toBe(200);
  });
});

describe('FakeDrive admin edits', () => {
  it('plants, trashes, deletes and corrupts files the way another client would', async () => {
    const h = setup();
    const folder = await h.drive.plant(ACCOUNT, {
      name: 'dir',
      parents: [],
      mimeType: FOLDER,
      createdTime: START - DAY,
    });
    const content = bytes(9, 8, 7);
    const child = await h.drive.plant(ACCOUNT, {
      name: 'child',
      parents: [folder],
      content,
      appProperties: { k: 'nb' },
    });
    expect(h.drive.file(ACCOUNT, child)).toEqual({
      id: child,
      name: 'child',
      mimeType: 'application/octet-stream',
      parents: [folder],
      trashed: false,
      effectiveTrashed: false,
      appProperties: { k: 'nb' },
      content,
      sha256Checksum: await sha256Hex(content),
      createdTime: START,
      version: 1,
      contentWrites: 1,
    });
    expect(h.drive.file(ACCOUNT, folder)?.createdTime).toBe(START - DAY);
    // Views are copies.
    h.drive.file(ACCOUNT, child)?.content.fill(0);
    expect(h.drive.file(ACCOUNT, child)?.content).toEqual(content);

    h.drive.adminTrash(ACCOUNT, folder, true);
    expect(h.drive.file(ACCOUNT, child)).toMatchObject({ trashed: false, effectiveTrashed: true });
    expect(h.drive.file(ACCOUNT, folder)).toMatchObject({ trashed: true, version: 2 });
    expect((await fileOf(await h.call(`/drive/v3/files/${child}`))).trashed).toBe(true);
    expect(await listNames(h, 'trashed = true')).toEqual(['child', 'dir']);
    h.drive.adminTrash(ACCOUNT, folder, false);
    expect(h.drive.file(ACCOUNT, child)?.effectiveTrashed).toBe(false);

    // Edits to unknown files change nothing, not even the change feed.
    const before = await startToken(h);
    h.drive.adminTrash(ACCOUNT, 'ghost', true);
    h.drive.adminDelete(ACCOUNT, 'ghost');
    await h.drive.adminReplaceContent(ACCOUNT, 'ghost', bytes(1));
    expect(await startToken(h)).toBe(before);

    // Corruption at rest: new bytes and checksum, but not a client rewrite.
    const corrupt = bytes(6, 6, 6);
    await h.drive.adminReplaceContent(ACCOUNT, child, corrupt);
    expect(h.drive.file(ACCOUNT, child)).toMatchObject({
      content: corrupt,
      sha256Checksum: await sha256Hex(corrupt),
      version: 2,
      contentWrites: 1,
    });
    expect(h.drive.rewrites(ACCOUNT)).toEqual([]);

    h.drive.adminDelete(ACCOUNT, child);
    expect(h.drive.file(ACCOUNT, child)).toBeNull();
    expect(h.drive.files(ACCOUNT).map((f) => f.id)).toEqual([folder]);
    expect(h.drive.files(ACCOUNT, { includeDeleted: true }).map((f) => [f.id, f.content])).toEqual([
      [folder, new Uint8Array(0)],
      [child, corrupt],
    ]);
    const after = await startToken(h);
    h.drive.adminDelete(ACCOUNT, child);
    expect(await startToken(h)).toBe(after);

    const binned = await h.drive.plant(ACCOUNT, { name: 'binned', parents: [], trashed: true });
    expect(h.drive.file(ACCOUNT, binned)).toMatchObject({ trashed: true, effectiveTrashed: true });
    // Parent cycles and missing parents end the walk up the tree.
    await h.drive.plant(ACCOUNT, { id: 'loop-a', name: 'a', parents: ['loop-b'] });
    await h.drive.plant(ACCOUNT, { id: 'loop-b', name: 'b', parents: ['loop-a'] });
    expect(h.drive.file(ACCOUNT, 'loop-a')?.effectiveTrashed).toBe(false);
    const orphan = await h.drive.plant(ACCOUNT, { name: 'orphan', parents: ['ghost'] });
    expect(h.drive.file(ACCOUNT, orphan)?.effectiveTrashed).toBe(false);
  });
});
