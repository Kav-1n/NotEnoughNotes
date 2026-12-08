import type { Clock } from '@/lib/clock';
import { sha256Hex } from '@/lib/sha256';
import type { SyncFetch } from '../engine/types';
import { createPrng } from './prng';

/**
 * In-memory Google Drive v3 server behind an injected `fetch` (B11 Deliverable 10, Q3/B11w reuse it).
 * Models the parts of Drive the engine relies on, the quirks it must survive (no ETags, duplicate
 * names, stale lists, delayed changes) and every fault class of ADR-0004 §12. Seeded and
 * scriptable per call; never touches the network. Not imported by `src/sync/index.ts`.
 */

const API = 'https://www.googleapis.com';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const DEFAULT_PAGE_SIZE = 100;

export type FakeRoute =
  | 'createMultipart'
  | 'createResumable'
  | 'uploadChunk'
  | 'create'
  | 'get'
  | 'getMedia'
  | 'list'
  | 'update'
  | 'updateMedia'
  | 'delete'
  | 'generateIds'
  | 'startPageToken'
  | 'changes'
  | 'userinfo';

export type FakeFault =
  | 'error500'
  | 'error503'
  | 'rate429'
  | 'rateLimit403'
  | 'storageFull'
  | 'timeoutBefore'
  | 'timeoutAfter'
  | 'networkBefore'
  | 'networkAfter'
  | 'truncate'
  /**
   * Flips one byte of a `getMedia` response body. A rule (never a random fault) can also put it on
   * `updateMedia`, where Drive then stores and checksums bytes that differ from the bytes sent.
   */
  | 'alter'
  | 'expireSession'
  | 'unauthorized'
  | 'invalidPageToken'
  | 'conflict409';

/** Faults that never commit anything. */
const PRE_FAULTS: ReadonlySet<FakeFault> = new Set<FakeFault>([
  'error500',
  'error503',
  'rate429',
  'rateLimit403',
  'storageFull',
  'timeoutBefore',
  'networkBefore',
  'expireSession',
  'unauthorized',
  'invalidPageToken',
  'conflict409',
]);

export interface FakeRequestInfo {
  readonly route: FakeRoute;
  readonly method: string;
  readonly account: string | null;
  readonly fileId: string | null;
  /** `appProperties` of the file being created or touched, when known. */
  readonly appProperties: Readonly<Record<string, string>> | null;
}

export interface FaultRule {
  readonly route?: FakeRoute | readonly FakeRoute[];
  readonly fileId?: string;
  readonly match?: (info: FakeRequestInfo) => boolean;
  readonly fault: FakeFault;
  /** How many matching requests fail (default 1; `Infinity` for a persistent fault). */
  readonly times?: number;
}

export interface RandomFaults {
  /** Probability per request, 0..1. */
  readonly rate: number;
  readonly kinds: readonly FakeFault[];
  readonly seed: number;
}

export interface FakeFileView {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly parents: readonly string[];
  /** Explicitly trashed. */
  readonly trashed: boolean;
  /** Trashed explicitly or through an ancestor. */
  readonly effectiveTrashed: boolean;
  readonly appProperties: Readonly<Record<string, string>>;
  readonly content: Uint8Array;
  readonly sha256Checksum: string;
  readonly createdTime: number;
  readonly version: number;
  /** 1 after create; +1 per media update. */
  readonly contentWrites: number;
}

export interface FakeRequestLogEntry {
  readonly route: FakeRoute | 'unknown';
  readonly method: string;
  readonly fileId: string | null;
  readonly status: number | 'hang' | 'network';
  readonly fault: FakeFault | null;
}

export interface FakeDriveOptions {
  readonly clock: Clock;
  readonly seed?: number;
}

export interface PlantFileInput {
  readonly id?: string;
  readonly name: string;
  readonly parents: readonly string[];
  readonly mimeType?: string;
  readonly appProperties?: Readonly<Record<string, string>>;
  readonly content?: Uint8Array;
  readonly trashed?: boolean;
  /** Overrides `createdTime` (ms). */
  readonly createdTime?: number;
}

export interface FakeDrive {
  readonly fetch: SyncFetch;
  addAccount(sub: string, email: string): void;
  /** A bearer token for `sub`. `insufficientScope` tokens fail every Drive call with 403. */
  issueToken(sub: string, options?: { readonly insufficientScope?: boolean }): string;
  revokeToken(token: string): void;
  /** Revokes every issued token (all accounts). */
  expireTokens(): void;
  files(sub: string, options?: { readonly includeDeleted?: boolean }): FakeFileView[];
  file(sub: string, id: string): FakeFileView | null;
  injectFault(rule: FaultRule): void;
  clearFaults(): void;
  setRandomFaults(config: RandomFaults | null): void;
  /** Lists reflect the state `ms` ago (stale list quirk). */
  setStaleListMs(ms: number): void;
  /** Each change becomes visible after up to `ms` (seeded); the token never skips an invisible one. */
  setChangeDelayMs(ms: number): void;
  /** Total stored bytes allowed for `sub` (`null` = unlimited). */
  setQuota(sub: string, bytes: number | null): void;
  /** Admin edits (another client, the Drive UI, or corruption at rest). */
  plant(sub: string, input: PlantFileInput): Promise<string>;
  adminTrash(sub: string, id: string, trashed: boolean): void;
  adminDelete(sub: string, id: string): void;
  adminReplaceContent(sub: string, id: string, content: Uint8Array): Promise<void>;
  /** Expires every resumable upload session of `sub`. */
  expireSessions(sub: string): void;
  readonly requests: readonly FakeRequestLogEntry[];
  clearRequests(): void;
  /** Files whose content was written more than once (S2 checks they are `dev`/`export` only). */
  rewrites(sub: string): FakeFileView[];
}

interface FileState {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly parents: readonly string[];
  readonly trashed: boolean;
  readonly appProperties: Readonly<Record<string, string>>;
  readonly content: Uint8Array;
  readonly sha: string;
  readonly createdTime: number;
  readonly version: number;
  readonly contentWrites: number;
}

interface FileRecord {
  current: FileState | null;
  readonly history: { readonly at: number; readonly state: FileState | null }[];
}

interface Session {
  readonly meta: CreateBody;
  readonly total: number;
  received: Uint8Array;
  readonly createdAt: number;
  expired: boolean;
  done: FileState | null;
}

interface Account {
  readonly sub: string;
  readonly email: string;
  readonly files: Map<string, FileRecord>;
  readonly changes: { readonly seq: number; readonly fileId: string; readonly visibleAt: number }[];
  nextSeq: number;
  readonly generated: Set<string>;
  readonly sessions: Map<string, Session>;
  quota: number | null;
}

interface TokenInfo {
  readonly sub: string;
  readonly insufficientScope: boolean;
  revoked: boolean;
}

interface CreateBody {
  readonly id?: string | undefined;
  readonly name: string;
  readonly parents: readonly string[];
  readonly mimeType: string;
  readonly appProperties: Readonly<Record<string, string>>;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
    readonly extra: { readonly location?: string; readonly headers?: Record<string, string> } = {},
  ) {
    super(reason);
  }
}

// --- Query language ---------------------------------------------------------------------------

type Token =
  | { readonly t: 'str'; readonly v: string }
  | { readonly t: 'word'; readonly v: string }
  | { readonly t: 'op'; readonly v: string };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i] ?? '';
    if (ch === ' ' || ch === '\t' || ch === '\n') {
      i++;
    } else if (ch === "'") {
      let value = '';
      i++;
      for (;;) {
        const c = text[i];
        if (c === undefined) {
          throw new HttpError(400, 'invalidQuery');
        }
        if (c === '\\') {
          value += text[i + 1] ?? '';
          i += 2;
        } else if (c === "'") {
          i++;
          break;
        } else {
          value += c;
          i++;
        }
      }
      tokens.push({ t: 'str', v: value });
    } else if ('(){}='.includes(ch)) {
      tokens.push({ t: 'op', v: ch });
      i++;
    } else if (ch === '!' && text[i + 1] === '=') {
      tokens.push({ t: 'op', v: '!=' });
      i += 2;
    } else if (/[A-Za-z]/.test(ch)) {
      let word = '';
      while (i < text.length && /[A-Za-z0-9_]/.test(text[i] ?? '')) {
        word += text[i] ?? '';
        i++;
      }
      tokens.push({ t: 'word', v: word });
    } else {
      throw new HttpError(400, 'invalidQuery');
    }
  }
  return tokens;
}

type Predicate = (file: FileState, trashed: boolean) => boolean;

function parseQuery(text: string): Predicate {
  const tokens = tokenize(text);
  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];
  const expectWord = (word: string): void => {
    const tok = tokens[pos++];
    if (tok?.t !== 'word' || tok.v !== word) {
      throw new HttpError(400, 'invalidQuery');
    }
  };
  const expectOp = (op: string): void => {
    const tok = tokens[pos++];
    if (tok?.t !== 'op' || tok.v !== op) {
      throw new HttpError(400, 'invalidQuery');
    }
  };
  const expectStr = (): string => {
    const tok = tokens[pos++];
    if (tok?.t !== 'str') {
      throw new HttpError(400, 'invalidQuery');
    }
    return tok.v;
  };
  const eqOp = (): boolean => {
    const tok = tokens[pos++];
    if (tok?.t !== 'op' || (tok.v !== '=' && tok.v !== '!=')) {
      throw new HttpError(400, 'invalidQuery');
    }
    return tok.v === '=';
  };

  function comparison(): Predicate {
    const tok = tokens[pos];
    if (tok === undefined) {
      throw new HttpError(400, 'invalidQuery');
    }
    if (tok.t === 'str') {
      pos++;
      expectWord('in');
      expectWord('parents');
      const parent = tok.v;
      return (file) => file.parents.includes(parent);
    }
    if (tok.t === 'word') {
      pos++;
      switch (tok.v) {
        case 'trashed': {
          const eq = eqOp();
          const word = tokens[pos++];
          if (word?.t !== 'word' || (word.v !== 'true' && word.v !== 'false')) {
            throw new HttpError(400, 'invalidQuery');
          }
          const value = word.v === 'true';
          return (_file, trashed) => (trashed === value) === eq;
        }
        case 'appProperties': {
          expectWord('has');
          expectOp('{');
          expectWord('key');
          expectOp('=');
          const key = expectStr();
          expectWord('and');
          expectWord('value');
          expectOp('=');
          const value = expectStr();
          expectOp('}');
          return (file) => file.appProperties[key] === value;
        }
        case 'name': {
          const eq = eqOp();
          const value = expectStr();
          return (file) => (file.name === value) === eq;
        }
        case 'mimeType': {
          const eq = eqOp();
          const value = expectStr();
          return (file) => (file.mimeType === value) === eq;
        }
        case 'not': {
          const inner = factor();
          return (file, trashed) => !inner(file, trashed);
        }
        default:
          throw new HttpError(400, 'invalidQuery');
      }
    }
    throw new HttpError(400, 'invalidQuery');
  }

  function factor(): Predicate {
    const tok = peek();
    if (tok?.t === 'op' && tok.v === '(') {
      pos++;
      const inner = orExpr();
      expectOp(')');
      return inner;
    }
    return comparison();
  }

  function andExpr(): Predicate {
    const parts = [factor()];
    for (;;) {
      const tok = peek();
      if (tok?.t === 'word' && tok.v === 'and') {
        pos++;
        parts.push(factor());
      } else {
        break;
      }
    }
    return (file, trashed) => parts.every((p) => p(file, trashed));
  }

  function orExpr(): Predicate {
    const parts = [andExpr()];
    for (;;) {
      const tok = peek();
      if (tok?.t === 'word' && tok.v === 'or') {
        pos++;
        parts.push(andExpr());
      } else {
        break;
      }
    }
    return (file, trashed) => parts.some((p) => p(file, trashed));
  }

  const predicate = orExpr();
  if (pos !== tokens.length) {
    throw new HttpError(400, 'invalidQuery');
  }
  return predicate;
}

// --- Byte helpers -------------------------------------------------------------------------------

function latin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return out;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.byteLength + b.byteLength);
  out.set(a, 0);
  out.set(b, a.byteLength);
  return out;
}

function parseMultipart(
  body: Uint8Array,
  contentType: string,
): { meta: unknown; media: Uint8Array } {
  const match = /boundary=([^;]+)/.exec(contentType);
  if (match?.[1] === undefined) {
    throw new HttpError(400, 'badContent');
  }
  const boundary = `--${match[1]}`;
  const text = latin1(body);
  const first = text.indexOf(boundary);
  const metaStart = text.indexOf('\r\n\r\n', first);
  const second = text.indexOf(`\r\n${boundary}\r\n`, metaStart);
  if (first !== 0 || metaStart < 0 || second < 0) {
    throw new HttpError(400, 'badContent');
  }
  const metaText = new TextDecoder().decode(body.subarray(metaStart + 4, second));
  const mediaStart = text.indexOf('\r\n\r\n', second + boundary.length + 4);
  const end = text.lastIndexOf(`\r\n${boundary}--`);
  if (mediaStart < 0 || end < mediaStart) {
    throw new HttpError(400, 'badContent');
  }
  let meta: unknown;
  try {
    meta = JSON.parse(metaText) as unknown;
  } catch {
    throw new HttpError(400, 'badContent');
  }
  return { meta, media: body.slice(mediaStart + 4, end) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCreateBody(raw: unknown): CreateBody {
  if (!isRecord(raw) || typeof raw.name !== 'string') {
    throw new HttpError(400, 'required');
  }
  const parents = Array.isArray(raw.parents)
    ? raw.parents.filter((p): p is string => typeof p === 'string')
    : [];
  const appProperties: Record<string, string> = {};
  if (isRecord(raw.appProperties)) {
    for (const [key, value] of Object.entries(raw.appProperties)) {
      if (typeof value === 'string') {
        appProperties[key] = value;
      }
    }
  }
  return {
    ...(typeof raw.id === 'string' ? { id: raw.id } : {}),
    name: raw.name,
    parents,
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : 'application/octet-stream',
    appProperties,
  };
}

// --- Server ---------------------------------------------------------------------------------------

export function createFakeDrive(options: FakeDriveOptions): FakeDrive {
  const { clock } = options;
  const prng = createPrng(options.seed ?? 1);
  const accounts = new Map<string, Account>();
  const tokens = new Map<string, TokenInfo>();
  let rules: { rule: FaultRule; left: number }[] = [];
  let randomFaults: { config: RandomFaults; prng: ReturnType<typeof createPrng> } | null = null;
  let staleListMs = 0;
  let changeDelayMs = 0;
  let tokenCounter = 0;
  let sessionCounter = 0;
  const requests: FakeRequestLogEntry[] = [];
  /** Requests that hang until their signal aborts (see `hang`). */
  const hanging = new Set<Request>();

  function account(sub: string): Account {
    const acc = accounts.get(sub);
    if (acc === undefined) {
      throw new Error(`FakeDrive: unknown account ${sub}`);
    }
    return acc;
  }

  function newServerId(): string {
    return `srv${prng.id(20)}`;
  }

  function stateAt(record: FileRecord, at: number): FileState | null {
    let found: FileState | null = null;
    for (const entry of record.history) {
      if (entry.at <= at) {
        found = entry.state;
      } else {
        break;
      }
    }
    return found;
  }

  function effectiveTrashed(acc: Account, state: FileState, at: number | null): boolean {
    let current: FileState | null = state;
    const seen = new Set<string>();
    while (current !== null && !seen.has(current.id)) {
      if (current.trashed) {
        return true;
      }
      seen.add(current.id);
      const parentId: string | undefined = current.parents[0];
      const parent: FileRecord | undefined =
        parentId === undefined ? undefined : acc.files.get(parentId);
      current = parent === undefined ? null : at === null ? parent.current : stateAt(parent, at);
    }
    return false;
  }

  function usedBytes(acc: Account): number {
    let total = 0;
    for (const record of acc.files.values()) {
      total += record.current?.content.byteLength ?? 0;
    }
    return total;
  }

  function emitChange(acc: Account, fileId: string): void {
    const delay = changeDelayMs > 0 ? prng.int(changeDelayMs + 1) : 0;
    acc.changes.push({ seq: acc.nextSeq++, fileId, visibleAt: clock.now() + delay });
  }

  function commit(acc: Account, id: string, state: FileState | null): void {
    let record = acc.files.get(id);
    if (record === undefined) {
      record = { current: null, history: [] };
      acc.files.set(id, record);
    }
    record.current = state;
    record.history.push({ at: clock.now(), state });
    emitChange(acc, id);
  }

  function view(acc: Account, state: FileState): FakeFileView {
    return {
      id: state.id,
      name: state.name,
      mimeType: state.mimeType,
      parents: [...state.parents],
      trashed: state.trashed,
      effectiveTrashed: effectiveTrashed(acc, state, null),
      appProperties: { ...state.appProperties },
      content: state.content.slice(),
      sha256Checksum: state.sha,
      createdTime: state.createdTime,
      version: state.version,
      contentWrites: state.contentWrites,
    };
  }

  function resource(acc: Account, state: FileState, at: number | null): Record<string, unknown> {
    const isFolder = state.mimeType === FOLDER_MIME;
    return {
      id: state.id,
      name: state.name,
      mimeType: state.mimeType,
      parents: [...state.parents],
      trashed: effectiveTrashed(acc, state, at),
      appProperties: { ...state.appProperties },
      createdTime: new Date(state.createdTime).toISOString(),
      version: String(state.version),
      ...(isFolder ? {} : { size: String(state.content.byteLength), sha256Checksum: state.sha }),
    };
  }

  function live(acc: Account, id: string): FileState {
    const state = acc.files.get(id)?.current ?? null;
    if (state === null) {
      throw new HttpError(404, 'notFound', { location: 'fileId' });
    }
    return state;
  }

  async function createFile(
    acc: Account,
    body: CreateBody,
    content: Uint8Array,
  ): Promise<FileState> {
    let id: string;
    if (body.id !== undefined) {
      // Drive never hands an id out twice, not even a deleted file's (B11-fix ruling 14, nit 11).
      if (acc.files.has(body.id)) {
        throw new HttpError(409, 'fileIdInUse', { location: 'id' });
      }
      if (!acc.generated.has(body.id)) {
        throw new HttpError(400, 'fileIdNotUsable', { location: 'id' });
      }
      id = body.id;
    } else {
      id = newServerId();
    }
    for (const parent of body.parents) {
      if ((acc.files.get(parent)?.current ?? null) === null) {
        throw new HttpError(404, 'notFound', { location: 'parents' });
      }
    }
    if (acc.quota !== null && usedBytes(acc) + content.byteLength > acc.quota) {
      throw new HttpError(403, 'storageQuotaExceeded');
    }
    const state: FileState = {
      id,
      name: body.name,
      mimeType: body.mimeType,
      parents: [...body.parents],
      trashed: false,
      appProperties: { ...body.appProperties },
      content: content.slice(),
      sha: await sha256Hex(content),
      createdTime: clock.now(),
      version: 1,
      contentWrites: 1,
    };
    commit(acc, id, state);
    return state;
  }

  function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: {
        'content-type': 'application/json',
        date: new Date(clock.now()).toUTCString(),
        ...headers,
      },
    });
  }

  function errorResponse(error: HttpError): Response {
    return json(
      error.status,
      {
        error: {
          code: error.status,
          message: error.reason,
          errors: [
            {
              reason: error.reason,
              message: error.reason,
              ...(error.extra.location !== undefined ? { location: error.extra.location } : {}),
            },
          ],
        },
      },
      error.extra.headers ?? {},
    );
  }

  function faultError(fault: FakeFault): HttpError {
    switch (fault) {
      case 'error500':
        return new HttpError(500, 'backendError');
      case 'error503':
        return new HttpError(503, 'backendError', { headers: { 'retry-after': '1' } });
      case 'rate429':
        return new HttpError(429, 'rateLimitExceeded', { headers: { 'retry-after': '2' } });
      case 'rateLimit403':
        return new HttpError(403, 'userRateLimitExceeded');
      case 'storageFull':
        return new HttpError(403, 'storageQuotaExceeded');
      case 'expireSession':
        return new HttpError(404, 'notFound');
      case 'unauthorized':
        return new HttpError(401, 'authError');
      case 'invalidPageToken':
        return new HttpError(400, 'invalid', { location: 'pageToken' });
      case 'conflict409':
        return new HttpError(409, 'fileIdInUse');
      default:
        return new HttpError(500, 'backendError');
    }
  }

  function applicable(fault: FakeFault, route: FakeRoute): boolean {
    switch (fault) {
      case 'truncate':
      case 'alter':
        return route === 'getMedia';
      case 'expireSession':
        return route === 'uploadChunk';
      case 'invalidPageToken':
        return route === 'changes';
      case 'storageFull':
        return (
          route === 'createMultipart' || route === 'uploadChunk' || route === 'createResumable'
        );
      case 'conflict409':
        return route === 'createMultipart' || route === 'create';
      default:
        return true;
    }
  }

  /** `applicable`, plus what only an explicit rule injects: `alter` on `updateMedia`. */
  function ruleApplicable(fault: FakeFault, route: FakeRoute): boolean {
    return applicable(fault, route) || (fault === 'alter' && route === 'updateMedia');
  }

  function pickFault(info: FakeRequestInfo): FakeFault | null {
    for (const entry of rules) {
      if (entry.left <= 0) {
        continue;
      }
      const { rule } = entry;
      const routes =
        rule.route === undefined
          ? null
          : typeof rule.route === 'string'
            ? [rule.route]
            : rule.route;
      if (routes !== null && !routes.includes(info.route)) {
        continue;
      }
      if (rule.fileId !== undefined && rule.fileId !== info.fileId) {
        continue;
      }
      if (rule.match !== undefined && !rule.match(info)) {
        continue;
      }
      if (!ruleApplicable(rule.fault, info.route)) {
        continue;
      }
      entry.left--;
      return rule.fault;
    }
    rules = rules.filter((entry) => entry.left > 0);
    if (randomFaults?.prng.chance(randomFaults.config.rate) === true) {
      const options = randomFaults.config.kinds.filter((k) => applicable(k, info.route));
      if (options.length > 0) {
        return randomFaults.prng.pick(options);
      }
    }
    return null;
  }

  /**
   * Answers never; rejects with an `AbortError` once the request's signal aborts. The request stays
   * in `hanging` until then: Node's `Request` follows the signal it was built with only through a
   * WeakRef to its own AbortController, so a hanging request that nothing else holds (the engine's
   * client builds it inline) would be collected, and the client's timeout or abort would never reach
   * it. A browser keeps such a signal alive while its source can still abort it.
   */
  function hang(request: Request): Promise<Response> {
    return new Promise<Response>((_resolve, reject) => {
      const fail = (): void => {
        hanging.delete(request);
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      };
      if (request.signal.aborted) {
        fail();
      } else {
        hanging.add(request);
        request.signal.addEventListener('abort', fail, { once: true });
      }
    });
  }

  interface Routed {
    readonly route: FakeRoute;
    readonly fileId: string | null;
    /** `appProperties` of a file being created (or of an upload session's file), for fault rules. */
    readonly creating?: (acc: Account) => Readonly<Record<string, string>> | null;
    /** Alters the bytes a media write stores, before it runs (the `alter` fault on `updateMedia`). */
    readonly corrupt?: () => void;
    readonly run: (acc: Account) => Promise<Response>;
  }

  function sessionUrl(id: string): string {
    return `${API}/upload/drive/v3/files?uploadType=resumable&upload_id=${id}`;
  }

  async function route(request: Request, url: URL): Promise<Routed | null> {
    const method = request.method.toUpperCase();
    const path = url.pathname;
    const params = url.searchParams;
    const filesMatch = /^\/drive\/v3\/files\/([^/]+)$/.exec(path);
    const uploadMatch = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(path);

    if (path === '/oauth2/v3/userinfo' && method === 'GET') {
      return {
        route: 'userinfo',
        fileId: null,
        run: (acc) => Promise.resolve(json(200, { sub: acc.sub, email: acc.email })),
      };
    }
    if (
      path === '/upload/drive/v3/files' &&
      method === 'POST' &&
      params.get('uploadType') === 'multipart'
    ) {
      const body = new Uint8Array(await request.arrayBuffer());
      const { meta, media } = parseMultipart(body, request.headers.get('content-type') ?? '');
      const create = parseCreateBody(meta);
      return {
        route: 'createMultipart',
        fileId: create.id ?? null,
        creating: () => create.appProperties,
        run: async (acc) => json(200, resource(acc, await createFile(acc, create, media), null)),
      };
    }
    if (
      path === '/upload/drive/v3/files' &&
      method === 'POST' &&
      params.get('uploadType') === 'resumable'
    ) {
      const create = parseCreateBody(JSON.parse(await request.text()) as unknown);
      const total = Number(request.headers.get('x-upload-content-length') ?? 'NaN');
      return {
        route: 'createResumable',
        fileId: create.id ?? null,
        creating: () => create.appProperties,
        run: (acc) => {
          if (!Number.isFinite(total) || total < 0) {
            throw new HttpError(400, 'badContent');
          }
          if (create.id !== undefined && acc.files.has(create.id)) {
            throw new HttpError(409, 'fileIdInUse', { location: 'id' });
          }
          const id = String(++sessionCounter);
          acc.sessions.set(id, {
            meta: create,
            total,
            received: new Uint8Array(0),
            createdAt: clock.now(),
            expired: false,
            done: null,
          });
          return Promise.resolve(
            new Response(null, {
              status: 200,
              headers: { location: sessionUrl(id), date: new Date(clock.now()).toUTCString() },
            }),
          );
        },
      };
    }
    if (path === '/upload/drive/v3/files' && method === 'PUT' && params.get('upload_id') !== null) {
      const sessionId = params.get('upload_id') ?? '';
      const range = request.headers.get('content-range') ?? '';
      const chunk = new Uint8Array(await request.arrayBuffer());
      return {
        route: 'uploadChunk',
        fileId: null,
        creating: (acc) => acc.sessions.get(sessionId)?.meta.appProperties ?? null,
        run: async (acc) => {
          const session = acc.sessions.get(sessionId);
          if (
            session === undefined ||
            session.expired ||
            clock.now() - session.createdAt > 7 * 24 * 3_600_000
          ) {
            throw new HttpError(404, 'notFound');
          }
          const progress = (): Response =>
            new Response(null, {
              status: 308,
              headers: {
                date: new Date(clock.now()).toUTCString(),
                ...(session.received.byteLength > 0
                  ? { range: `bytes=0-${String(session.received.byteLength - 1)}` }
                  : {}),
              },
            });
          if (session.done !== null) {
            return json(200, resource(acc, session.done, null));
          }
          const query = /^bytes \*\/(\d+)$/.exec(range);
          if (query !== null) {
            return progress();
          }
          const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
          if (m === null || Number(m[3]) !== session.total) {
            throw new HttpError(400, 'badContent');
          }
          const start = Number(m[1]);
          if (
            start !== session.received.byteLength ||
            Number(m[2]) - start + 1 !== chunk.byteLength
          ) {
            throw new HttpError(400, 'badContent');
          }
          if (acc.quota !== null && usedBytes(acc) + start + chunk.byteLength > acc.quota) {
            throw new HttpError(403, 'storageQuotaExceeded');
          }
          session.received = concat(session.received, chunk);
          if (session.received.byteLength < session.total) {
            return progress();
          }
          const state = await createFile(acc, session.meta, session.received);
          session.done = state;
          return json(200, resource(acc, state, null));
        },
      };
    }
    if (path === '/drive/v3/files' && method === 'POST') {
      const create = parseCreateBody(JSON.parse(await request.text()) as unknown);
      return {
        route: 'create',
        fileId: create.id ?? null,
        creating: () => create.appProperties,
        run: async (acc) =>
          json(200, resource(acc, await createFile(acc, create, new Uint8Array(0)), null)),
      };
    }
    if (path === '/drive/v3/files/generateIds' && method === 'GET') {
      const count = Math.min(Math.max(Number(params.get('count') ?? '10'), 1), 1000);
      return {
        route: 'generateIds',
        fileId: null,
        run: (acc) => {
          const ids: string[] = [];
          for (let i = 0; i < count; i++) {
            const id = `gen${prng.id(22)}`;
            acc.generated.add(id);
            ids.push(id);
          }
          return Promise.resolve(json(200, { kind: 'drive#generatedIds', space: 'drive', ids }));
        },
      };
    }
    if (path === '/drive/v3/files' && method === 'GET') {
      const q = params.get('q') ?? '';
      const pageSize = Math.min(Number(params.get('pageSize') ?? String(DEFAULT_PAGE_SIZE)), 1000);
      const offset = Number(params.get('pageToken') ?? '0');
      const orderBy = params.get('orderBy');
      return {
        route: 'list',
        fileId: null,
        run: (acc) => {
          const predicate = q === '' ? () => true : parseQuery(q);
          const at = staleListMs > 0 ? clock.now() - staleListMs : null;
          const matches: { state: FileState; trashed: boolean }[] = [];
          for (const record of acc.files.values()) {
            const state = at === null ? record.current : stateAt(record, at);
            if (state === null) {
              continue;
            }
            const trashed = effectiveTrashed(acc, state, at);
            if (predicate(state, trashed)) {
              matches.push({ state, trashed });
            }
          }
          if (orderBy?.startsWith('createdTime') === true) {
            matches.sort(
              (a, b) =>
                a.state.createdTime - b.state.createdTime || (a.state.id < b.state.id ? -1 : 1),
            );
            if (orderBy.includes('desc')) {
              matches.reverse();
            }
          }
          const page = matches.slice(offset, offset + pageSize);
          const next = offset + pageSize < matches.length ? String(offset + pageSize) : undefined;
          return Promise.resolve(
            json(200, {
              files: page.map((m) => resource(acc, m.state, at)),
              ...(next !== undefined ? { nextPageToken: next } : {}),
            }),
          );
        },
      };
    }
    if (filesMatch !== null && method === 'GET') {
      const id = decodeURIComponent(filesMatch[1] ?? '');
      if (params.get('alt') === 'media') {
        const rangeHeader = request.headers.get('range');
        return {
          route: 'getMedia',
          fileId: id,
          run: (acc) => {
            const state = live(acc, id);
            const m = rangeHeader === null ? null : /^bytes=(\d+)-(\d+)$/.exec(rangeHeader);
            if (m !== null) {
              const start = Number(m[1]);
              const end = Math.min(Number(m[2]), state.content.byteLength - 1);
              return Promise.resolve(
                new Response(state.content.slice(start, end + 1), {
                  status: 206,
                  headers: {
                    'content-range': `bytes ${String(start)}-${String(end)}/${String(state.content.byteLength)}`,
                    date: new Date(clock.now()).toUTCString(),
                  },
                }),
              );
            }
            return Promise.resolve(
              new Response(state.content.slice(), {
                status: 200,
                headers: { date: new Date(clock.now()).toUTCString() },
              }),
            );
          },
        };
      }
      return {
        route: 'get',
        fileId: id,
        run: (acc) => Promise.resolve(json(200, resource(acc, live(acc, id), null))),
      };
    }
    if (filesMatch !== null && method === 'PATCH') {
      const id = decodeURIComponent(filesMatch[1] ?? '');
      const patch = JSON.parse(await request.text()) as unknown;
      return {
        route: 'update',
        fileId: id,
        run: (acc) => {
          const state = live(acc, id);
          if (!isRecord(patch)) {
            throw new HttpError(400, 'badContent');
          }
          const appProperties = new Map<string, string>(Object.entries(state.appProperties));
          if (isRecord(patch.appProperties)) {
            for (const [key, value] of Object.entries(patch.appProperties)) {
              if (value === null) {
                appProperties.delete(key);
              } else if (typeof value === 'string') {
                appProperties.set(key, value);
              }
            }
          }
          const next: FileState = {
            ...state,
            ...(typeof patch.name === 'string' ? { name: patch.name } : {}),
            ...(typeof patch.trashed === 'boolean' ? { trashed: patch.trashed } : {}),
            appProperties: Object.fromEntries(appProperties),
            version: state.version + 1,
          };
          commit(acc, id, next);
          return Promise.resolve(json(200, resource(acc, next, null)));
        },
      };
    }
    if (uploadMatch !== null && method === 'PATCH' && params.get('uploadType') === 'media') {
      const id = decodeURIComponent(uploadMatch[1] ?? '');
      const content = new Uint8Array(await request.arrayBuffer());
      return {
        route: 'updateMedia',
        fileId: id,
        corrupt: () => {
          if (content.byteLength > 0) {
            const index = prng.int(content.byteLength);
            content[index] = (content[index] ?? 0) ^ 0xff;
          }
        },
        run: async (acc) => {
          const state = live(acc, id);
          if (
            acc.quota !== null &&
            usedBytes(acc) - state.content.byteLength + content.byteLength > acc.quota
          ) {
            throw new HttpError(403, 'storageQuotaExceeded');
          }
          const next: FileState = {
            ...state,
            content,
            sha: await sha256Hex(content),
            version: state.version + 1,
            contentWrites: state.contentWrites + 1,
          };
          commit(acc, id, next);
          return json(200, resource(acc, next, null));
        },
      };
    }
    if (filesMatch !== null && method === 'DELETE') {
      const id = decodeURIComponent(filesMatch[1] ?? '');
      return {
        route: 'delete',
        fileId: id,
        run: (acc) => {
          live(acc, id);
          const removeTree = (fileId: string): void => {
            for (const [childId, record] of acc.files) {
              if (record.current?.parents.includes(fileId) === true) {
                removeTree(childId);
              }
            }
            commit(acc, fileId, null);
          };
          removeTree(id);
          return Promise.resolve(
            new Response(null, {
              status: 204,
              headers: { date: new Date(clock.now()).toUTCString() },
            }),
          );
        },
      };
    }
    if (path === '/drive/v3/changes/startPageToken' && method === 'GET') {
      return {
        route: 'startPageToken',
        fileId: null,
        run: (acc) => Promise.resolve(json(200, { startPageToken: String(acc.nextSeq) })),
      };
    }
    if (path === '/drive/v3/changes' && method === 'GET') {
      const token = params.get('pageToken') ?? '';
      const pageSize = Math.min(Number(params.get('pageSize') ?? String(DEFAULT_PAGE_SIZE)), 1000);
      return {
        route: 'changes',
        fileId: null,
        run: (acc) => {
          const from = /^\d+$/.test(token) ? Number(token) : Number.NaN;
          if (Number.isNaN(from) || from < 1 || from > acc.nextSeq) {
            throw new HttpError(400, 'invalid', { location: 'pageToken' });
          }
          const now = clock.now();
          const taken: { seq: number; fileId: string }[] = [];
          let stop = acc.nextSeq;
          let more = false;
          for (const change of acc.changes) {
            if (change.seq < from) {
              continue;
            }
            if (change.visibleAt > now) {
              stop = change.seq;
              break;
            }
            if (taken.length >= pageSize) {
              stop = change.seq;
              more = true;
              break;
            }
            taken.push(change);
          }
          const lastIndex = new Map<string, number>();
          taken.forEach((c, i) => lastIndex.set(c.fileId, i));
          const changes = taken
            .filter((c, i) => lastIndex.get(c.fileId) === i)
            .map((c) => {
              const state = acc.files.get(c.fileId)?.current ?? null;
              return state === null
                ? { kind: 'drive#change', fileId: c.fileId, removed: true }
                : {
                    kind: 'drive#change',
                    fileId: c.fileId,
                    removed: false,
                    file: resource(acc, state, null),
                  };
            });
          return Promise.resolve(
            json(200, {
              changes,
              ...(more ? { nextPageToken: String(stop) } : { newStartPageToken: String(stop) }),
            }),
          );
        },
      };
    }
    return null;
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.origin !== API) {
      throw new TypeError('FakeDrive: request to a foreign origin');
    }
    let routed: Routed | null;
    try {
      routed = await route(request, url);
    } catch (error: unknown) {
      if (error instanceof HttpError) {
        requests.push({
          route: 'unknown',
          method: request.method,
          fileId: null,
          status: error.status,
          fault: null,
        });
        return errorResponse(error);
      }
      throw error;
    }
    if (routed === null) {
      requests.push({
        route: 'unknown',
        method: request.method,
        fileId: null,
        status: 404,
        fault: null,
      });
      return errorResponse(new HttpError(404, 'notFound'));
    }
    const log = (status: FakeRequestLogEntry['status'], fault: FakeFault | null): void => {
      requests.push({
        route: routed.route,
        method: request.method,
        fileId: routed.fileId,
        status,
        fault,
      });
    };
    const auth = request.headers.get('authorization') ?? '';
    const tokenInfo = tokens.get(auth.replace(/^Bearer /, ''));
    if (tokenInfo === undefined || tokenInfo.revoked) {
      log(401, null);
      return errorResponse(
        new HttpError(401, 'authError', {
          headers: { 'www-authenticate': 'Bearer error="invalid_token"' },
        }),
      );
    }
    const acc = account(tokenInfo.sub);
    if (tokenInfo.insufficientScope && routed.route !== 'userinfo') {
      log(403, null);
      return errorResponse(
        new HttpError(403, 'insufficientPermissions', {
          headers: { 'www-authenticate': 'Bearer error="insufficient_scope"' },
        }),
      );
    }
    const fileState =
      routed.fileId === null ? null : (acc.files.get(routed.fileId)?.current ?? null);
    const info: FakeRequestInfo = {
      route: routed.route,
      method: request.method,
      account: acc.sub,
      fileId: routed.fileId,
      appProperties: fileState?.appProperties ?? routed.creating?.(acc) ?? null,
    };
    const fault = pickFault(info);
    if (fault !== null && PRE_FAULTS.has(fault)) {
      if (fault === 'timeoutBefore') {
        log('hang', fault);
        return hang(request);
      }
      if (fault === 'networkBefore') {
        log('network', fault);
        throw new TypeError('FakeDrive: network error');
      }
      if (fault === 'expireSession') {
        for (const session of acc.sessions.values()) {
          session.expired = true;
        }
      }
      const error = faultError(fault);
      log(error.status, fault);
      return errorResponse(error);
    }
    if (fault === 'alter') {
      routed.corrupt?.();
    }
    let response: Response;
    try {
      response = await routed.run(acc);
    } catch (error: unknown) {
      if (error instanceof HttpError) {
        log(error.status, null);
        return errorResponse(error);
      }
      throw error;
    }
    if (fault === 'timeoutAfter') {
      log('hang', fault);
      return hang(request);
    }
    if (fault === 'networkAfter') {
      log('network', fault);
      throw new TypeError('FakeDrive: network error after commit');
    }
    if (fault === 'alter' && routed.corrupt !== undefined) {
      log(response.status, fault);
      return response;
    }
    if ((fault === 'truncate' || fault === 'alter') && response.ok) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      const mutated =
        fault === 'truncate' ? bytes.slice(0, Math.floor(bytes.byteLength / 2)) : bytes.slice();
      if (fault === 'alter' && mutated.byteLength > 0) {
        const index = prng.int(mutated.byteLength);
        mutated[index] = (mutated[index] ?? 0) ^ 0xff;
      }
      log(response.status, fault);
      return new Response(mutated, { status: response.status, headers: response.headers });
    }
    log(response.status, null);
    return response;
  }

  return {
    fetch: handle,
    requests,

    addAccount(sub, email) {
      if (!accounts.has(sub)) {
        accounts.set(sub, {
          sub,
          email,
          files: new Map(),
          changes: [],
          nextSeq: 1,
          generated: new Set(),
          sessions: new Map(),
          quota: null,
        });
      }
    },

    issueToken(sub, opts) {
      account(sub);
      const token = `tok_${sub}_${String(++tokenCounter)}`;
      tokens.set(token, {
        sub,
        insufficientScope: opts?.insufficientScope === true,
        revoked: false,
      });
      return token;
    },

    revokeToken(token) {
      const info = tokens.get(token);
      if (info !== undefined) {
        info.revoked = true;
      }
    },

    expireTokens() {
      for (const info of tokens.values()) {
        info.revoked = true;
      }
    },

    files(sub, opts) {
      const acc = account(sub);
      const out: FakeFileView[] = [];
      for (const record of acc.files.values()) {
        if (record.current !== null) {
          out.push(view(acc, record.current));
        } else if (opts?.includeDeleted === true) {
          const last = [...record.history].reverse().find((h) => h.state !== null)?.state;
          if (last !== undefined && last !== null) {
            out.push(view(acc, last));
          }
        }
      }
      return out;
    },

    file(sub, id) {
      const acc = account(sub);
      const state = acc.files.get(id)?.current ?? null;
      return state === null ? null : view(acc, state);
    },

    injectFault(rule) {
      rules.push({ rule, left: rule.times ?? 1 });
    },

    clearFaults() {
      rules = [];
      randomFaults = null;
    },

    setRandomFaults(config) {
      randomFaults = config === null ? null : { config, prng: createPrng(config.seed) };
    },

    setStaleListMs(ms) {
      staleListMs = Math.max(0, ms);
    },

    setChangeDelayMs(ms) {
      changeDelayMs = Math.max(0, ms);
    },

    setQuota(sub, bytes) {
      account(sub).quota = bytes;
    },

    async plant(sub, input) {
      const acc = account(sub);
      const id = input.id ?? newServerId();
      const content = input.content ?? new Uint8Array(0);
      const state: FileState = {
        id,
        name: input.name,
        mimeType: input.mimeType ?? 'application/octet-stream',
        parents: [...input.parents],
        trashed: input.trashed === true,
        appProperties: { ...(input.appProperties ?? {}) },
        content: content.slice(),
        sha: await sha256Hex(content),
        createdTime: input.createdTime ?? clock.now(),
        version: 1,
        contentWrites: 1,
      };
      commit(acc, id, state);
      return id;
    },

    adminTrash(sub, id, trashed) {
      const acc = account(sub);
      const state = acc.files.get(id)?.current ?? null;
      if (state !== null) {
        commit(acc, id, { ...state, trashed, version: state.version + 1 });
      }
    },

    adminDelete(sub, id) {
      const acc = account(sub);
      if ((acc.files.get(id)?.current ?? null) !== null) {
        commit(acc, id, null);
      }
    },

    async adminReplaceContent(sub, id, content) {
      const acc = account(sub);
      const state = acc.files.get(id)?.current ?? null;
      if (state !== null) {
        commit(acc, id, {
          ...state,
          content: content.slice(),
          sha: await sha256Hex(content),
          version: state.version + 1,
        });
      }
    },

    expireSessions(sub) {
      for (const session of account(sub).sessions.values()) {
        session.expired = true;
      }
    },

    clearRequests() {
      requests.length = 0;
    },

    rewrites(sub) {
      const acc = account(sub);
      const out: FakeFileView[] = [];
      for (const record of acc.files.values()) {
        const states = record.history.map((h) => h.state).filter((s): s is FileState => s !== null);
        const last = states[states.length - 1];
        if (last !== undefined && last.contentWrites > 1) {
          out.push(view(acc, last));
        }
      }
      return out;
    },
  };
}
