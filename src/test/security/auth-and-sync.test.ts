/**
 * S1 security review (PRD §10 Security gate; docs/task-specs/S1.md surfaces 1, 7, 8 and 10). Adversarial tests that
 * drive the shipped OAuth redirect and token provider, the hash routes, the cross-tab channels and worker envelopes,
 * and the Drive query builder plus the NEN1 and stroke codecs with hostile input. Only the network, the clock and the
 * browser globals the code receives as dependencies are faked.
 */
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
/* eslint-disable nen/import-boundaries -- S1 surface 7 drives the shipped hash router itself, the one place a crafted URL enters the app (test-only, never shipped; D1) */
import {
  SETTINGS_SECTIONS,
  formatRoute,
  parseHash,
  parseHashDetailed,
  type Route,
} from '@/app/router';
/* eslint-enable nen/import-boundaries */
/* eslint-disable nen/import-boundaries -- S1 fix round 1 (minor 3): the live nen-device and nen-derived tests drive the shipped device store and search indexer over a hostile channel (test-only, never shipped; D1) */
import {
  DEVICE_KEY_SPECS,
  createDeviceBroadcast,
  openDeviceSettings,
  type DeviceSettingKey,
  type DeviceStorageProblem,
} from '@/app/services/device';
import type { SearchConnection } from '@/features/search/connection';
import { createIndexer } from '@/features/search/indexer';
import { createSearchRequestHandler } from '@/features/search/worker';
/* eslint-enable nen/import-boundaries */
import {
  CODEC_FLAG,
  HEADER_BYTES,
  MAX_SAMPLES,
  SHAPE_KIND,
  decodeStroke,
  encodeStroke,
  isColorHex,
} from '@/ink';
import { createIdFactory } from '@/lib/ids';
import { sha256Hex } from '@/lib/sha256';
import { createHlc, createOriginRegistry, libraryOf, type ModelContext } from '@/model';
import {
  createDocBroadcast,
  isValidDocsMessage,
  openLocalStore,
  type DocsMessage,
  type LocalStore,
} from '@/storage';
import { GOOGLE_AUTHORIZE_URL, GOOGLE_REVOKE_URL, GOOGLE_USERINFO_URL } from '@/sync/auth/origins';
import {
  AUTH_META_KEY,
  AUTH_REDIRECT_KEY,
  PENDING_STATE_MAX_AGE_MS,
  completeAuthRedirect,
  isAppRoute,
  readAuthMetaRecord,
} from '@/sync/auth/redirect';
import {
  AUTH_SCOPES,
  buildAuthorizeUrl,
  createAuthState,
  createWebTokenAuth,
  revokeToken,
  type WebTokenAuth,
} from '@/sync/auth/webTokenAuth';
import { CONTAINER_MAX_HEADER_BYTES, GUNZIP_MAX_BYTES } from '@/sync/config';
import { DRIVE_SCOPE, createDriveClient, parseDriveFile } from '@/sync/drive/client';
import { Q, quote } from '@/sync/drive/query';
import {
  decodeStatusMessage,
  decodeSyncNowMessage,
  encodeStatusMessage,
} from '@/sync/engine/status';
import type { SyncStatus } from '@/sync/engine/types';
import {
  decodeContainer,
  encodeContainer,
  verifyAndDecode,
  type ContainerHeader,
} from '@/sync/format/container';
import { gunzipBounded, gzip } from '@/sync/format/gzip';
import { createFakeClock } from '@/test/data';
import { createIsolatedIdb, type IsolatedIdb } from '@/test/data/idb';
import { createTestIdleGate } from '@/test/idle';
import { makeStroke, strokeArb } from '@/test/ink/fixtures';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { createTestServices } from '@/test/services';
import { isWorkerRequestEnvelope } from '@/workers/protocol';

const NOW = 1_800_000_000_000;
/** Built at run time, so no token-shaped literal sits in the source. */
const TOKEN = ['ya29', 'S1canary-access-token-0123456789'].join('.');
const ACCOUNT = { sub: 'sub-s1', email: 'owner@example.com' } as const;
const GRANTED = [DRIVE_SCOPE, 'openid', 'email'];
const ROUTE = '#/notebook/n1?page=p1';
const random = (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length));

const fs = getNodeFs();
const nodePath = getNodePath();
const ROOT = getRepoRoot();

function readSource(relative: string): string {
  return fs.readFileSync(nodePath.join(ROOT, relative), 'utf8');
}

/** Shipped TypeScript under `relativeDir` (no tests, benches, fixtures or `testing/` fakes). */
function productionFiles(relativeDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(nodePath.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!['test', 'testing', '__fixtures__'].includes(entry.name)) walk(rel);
      } else if (
        /\.tsx?$/.test(entry.name) &&
        !/\.(?:test|bench|spec)\.tsx?$/.test(entry.name) &&
        !entry.name.endsWith('.d.ts')
      ) {
        out.push(rel);
      }
    }
  };
  walk(relativeDir);
  return out;
}

const stores: LocalStore[] = [];
const auths: WebTokenAuth[] = [];

afterEach(() => {
  for (const auth of auths.splice(0)) auth.dispose();
  for (const store of stores.splice(0)) store.close();
});

async function openStore(): Promise<{ store: LocalStore; idb: IsolatedIdb }> {
  const idb = createIsolatedIdb('nen-s1-auth');
  const store = await openLocalStore({ name: idb.name, indexedDB: idb.indexedDB });
  stores.push(store);
  return { store, idb };
}

async function putMeta(store: LocalStore, key: string, value: unknown): Promise<void> {
  await store.tx(['meta'], 'readwrite', async (t) => {
    await t.objectStore('meta').put(value, key);
  });
}

async function getMeta(store: LocalStore, key: string): Promise<unknown> {
  return store.tx(['meta'], 'readonly', async (t) => t.objectStore('meta').get(key));
}

function storedToken(verified = false, overrides: Record<string, unknown> = {}): unknown {
  return {
    accessToken: TOKEN,
    expiresAt: NOW + 3_600_000,
    scopes: GRANTED,
    verified,
    ...overrides,
  };
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('IDB request failed'));
    };
  });
}

async function collectStrings(value: unknown, out: string[], depth: number): Promise<void> {
  if (depth > 16 || typeof value === 'number' || typeof value === 'boolean') return;
  if (typeof value === 'string') {
    out.push(value);
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  if (ArrayBuffer.isView(value)) {
    out.push(
      new TextDecoder('latin1').decode(
        new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
      ),
    );
    return;
  }
  if (value instanceof ArrayBuffer) {
    out.push(new TextDecoder('latin1').decode(new Uint8Array(value)));
    return;
  }
  if (value instanceof Blob) {
    out.push(await value.text());
    return;
  }
  const entries: [unknown, unknown][] =
    value instanceof Map ? Array.from(value as Map<unknown, unknown>) : Object.entries(value);
  for (const [key, inner] of entries) {
    if (typeof key === 'string') out.push(key);
    await collectStrings(inner, out, depth + 1);
  }
}

/** An IndexedDB key as text: strings and numbers as-is, compound keys as JSON. */
function keyText(key: IDBValidKey | undefined): string {
  return typeof key === 'string' || typeof key === 'number' ? String(key) : JSON.stringify(key);
}

/** Every record of every object store, as `store/key` plus all the strings and bytes it holds. */
async function dumpDatabase(idb: IsolatedIdb): Promise<{ where: string; text: string }[]> {
  const db = await requestResult(idb.indexedDB.open(idb.name));
  try {
    const rows: { where: string; text: string }[] = [];
    for (const name of Array.from(db.objectStoreNames)) {
      const objectStore = db.transaction(name, 'readonly').objectStore(name);
      const keys = await requestResult(objectStore.getAllKeys());
      const values: unknown[] = await requestResult(objectStore.getAll());
      for (const [index, value] of values.entries()) {
        const strings: string[] = [];
        await collectStrings(value, strings, 0);
        rows.push({ where: `${name}/${keyText(keys[index])}`, text: strings.join('\n') });
      }
    }
    return rows;
  } finally {
    db.close();
  }
}

type Responder = (request: Request) => Promise<Response> | Response;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface AuthRig {
  readonly auth: WebTokenAuth;
  readonly assigned: string[];
  readonly requests: Request[];
  readonly bodies: string[];
  readonly diagnostics: string[];
}

function createAuthRig(
  store: LocalStore,
  options: { respond?: Responder; online?: boolean } = {},
): AuthRig {
  const assigned: string[] = [];
  const requests: Request[] = [];
  const bodies: string[] = [];
  const diagnostics: string[] = [];
  const respond: Responder = options.respond ?? (() => json(ACCOUNT));
  const auth = createWebTokenAuth({
    store,
    fetch: async (request) => {
      requests.push(request);
      bodies.push(await request.clone().text());
      return respond(request);
    },
    clock: { now: () => NOW },
    timers: {
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      clearTimeout: (handle) => {
        clearTimeout(handle as ReturnType<typeof setTimeout>);
      },
    },
    randomBytes: random,
    docStore: { flush: () => Promise.resolve() },
    nav: {
      href: () => 'https://app.example/',
      hash: () => ROUTE,
      assign: (url) => {
        assigned.push(url);
      },
      replaceState: () => undefined,
    },
    clientId: 'client-s1.apps.googleusercontent.com',
    redirectUri: 'https://app.example/',
    online: { online: () => options.online ?? true, subscribe: () => () => undefined },
    visibility: { visible: () => true, subscribe: () => () => undefined },
    idle: createTestIdleGate(true),
    work: () => ({ pendingChanges: 0, pendingFiles: 0, lastSyncAt: null }),
    beforeLeave: () => Promise.resolve(),
    onDiagnostic: (id) => diagnostics.push(id),
  });
  auths.push(auth);
  return { auth, assigned, requests, bodies, diagnostics };
}

interface FakeHistory {
  readonly state: unknown;
  readonly calls: string[];
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
}

function fakeHistory(): FakeHistory {
  const calls: string[] = [];
  return {
    state: { key: 1 },
    calls,
    replaceState: (_data, _unused, url) => {
      calls.push(String(url));
    },
  };
}

function tokenHash(state: string | null, token = TOKEN): string {
  const params = new URLSearchParams({
    access_token: token,
    token_type: 'Bearer',
    expires_in: '3599',
    scope: GRANTED.join(' '),
  });
  if (state !== null) params.set('state', state);
  return `#${params.toString()}`;
}

function pendingRecord(state: string, createdAt: number, returnRoute: string = ROUTE): unknown {
  return { pending: { state, createdAt, returnRoute, mode: 'interactive' } };
}

describe('S1 surface 1: OAuth state, redirect and token storage', () => {
  it('creates a 128-bit base64url state from crypto bytes and refuses short randomness', () => {
    const lengths: number[] = [];
    const state = createAuthState((length) => {
      lengths.push(length);
      return random(length);
    });
    expect(lengths).toEqual([16]);
    expect(state).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(new Set(Array.from({ length: 64 }, () => createAuthState(random))).size).toBe(64);
    expect(() => createAuthState(() => new Uint8Array(15))).toThrow();
  });

  it('wires randomBytes to crypto.getRandomValues and keeps every token sink out of the auth code', () => {
    expect(readSource('src/app/sync/platform.ts')).toMatch(
      /randomBytes: \(length\) => win\.crypto\.getRandomValues\(new Uint8Array\(length\)\),/,
    );
    const files = productionFiles('src/sync/auth');
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const file of files) {
      expect(readSource(file), file).not.toMatch(
        /\b(?:localStorage|sessionStorage|caches|BroadcastChannel|postMessage|indexedDB|pushState)\b|\bconsole\.|document\.cookie|window\.open|Math\.random/,
      );
    }
  });

  it('asks Google for exactly drive.file, openid and email (R1) and names no other scope', () => {
    expect([...AUTH_SCOPES].sort()).toEqual([
      'email',
      'https://www.googleapis.com/auth/drive.file',
      'openid',
    ]);
    const url = new URL(
      buildAuthorizeUrl({ clientId: 'c', redirectUri: 'https://app.example/', state: 's' }),
    );
    expect(`${url.origin}${url.pathname}`).toBe(GOOGLE_AUTHORIZE_URL);
    expect(url.searchParams.get('scope')).toBe(
      'https://www.googleapis.com/auth/drive.file openid email',
    );
    expect(url.searchParams.get('response_type')).toBe('token');
    const scopes = new Set<string>();
    for (const file of productionFiles('src')) {
      for (const match of readSource(file).matchAll(
        /https:\/\/www\.googleapis\.com\/auth\/[A-Za-z0-9._-]+/g,
      )) {
        scopes.add(match[0]);
      }
    }
    expect([...scopes]).toEqual([DRIVE_SCOPE]);
  });

  it('round-trips sign-in: single-use state, fragment scrubbed before any await, token unverified and only in meta.auth', async () => {
    const { store, idb } = await openStore();
    const rig = createAuthRig(store);
    await rig.auth.whenReady();
    await rig.auth.signIn();
    expect(rig.assigned).toHaveLength(1);
    const authorize = new URL(rig.assigned[0] ?? '');
    expect(`${authorize.origin}${authorize.pathname}`).toBe(GOOGLE_AUTHORIZE_URL);
    const state = authorize.searchParams.get('state') ?? '';
    expect(state).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(await getMeta(store, AUTH_REDIRECT_KEY)).toMatchObject({
      pending: { state, createdAt: NOW, returnRoute: ROUTE, mode: 'interactive' },
    });

    const history = fakeHistory();
    const done = completeAuthRedirect(store, {
      location: { hash: tokenHash(state) },
      history,
      clock: { now: () => NOW + 1000 },
    });
    // The token left the address bar synchronously, before the first await.
    expect(history.calls).toEqual(['#/']);
    await expect(done).resolves.toEqual({ handled: true, outcome: 'ok', mode: 'interactive' });
    expect(history.calls).toEqual(['#/', ROUTE]);
    expect(await getMeta(store, AUTH_META_KEY)).toEqual({
      accessToken: TOKEN,
      expiresAt: NOW + 1000 + 3_599_000,
      scopes: GRANTED,
      verified: false,
    });
    expect(await getMeta(store, AUTH_REDIRECT_KEY)).toMatchObject({ pending: null });

    // A replay of the same response (same state, another token) is refused and changes nothing.
    const replay = fakeHistory();
    await expect(
      completeAuthRedirect(store, {
        location: { hash: tokenHash(state, `${TOKEN}-replayed`) },
        history: replay,
        clock: { now: () => NOW + 2000 },
      }),
    ).resolves.toEqual({ handled: true, outcome: 'invalidState', mode: null });
    expect(replay.calls).toEqual(['#/']);
    expect(await getMeta(store, AUTH_META_KEY)).toMatchObject({
      accessToken: TOKEN,
      verified: false,
    });
    const holders = (await dumpDatabase(idb)).filter((row) => row.text.includes(TOKEN));
    expect(holders.map((row) => row.where)).toEqual(['meta/auth']);
  });

  it.each<[string, number, string | null]>([
    ['a state exactly 10 minutes old', NOW - PENDING_STATE_MAX_AGE_MS, 'S'],
    ['a state from the future', NOW + 1, 'S'],
    ['a different state', NOW - 1000, 'T'],
    ['a state with a suffix', NOW - 1000, 'S-extra'],
    ['a missing state', NOW - 1000, null],
  ])('refuses %s and stores no token', async (_label, createdAt, returned) => {
    const { store } = await openStore();
    await putMeta(store, AUTH_REDIRECT_KEY, pendingRecord('S', createdAt));
    const history = fakeHistory();
    await expect(
      completeAuthRedirect(store, {
        location: { hash: tokenHash(returned) },
        history,
        clock: { now: () => NOW },
      }),
    ).resolves.toEqual({ handled: true, outcome: 'invalidState', mode: null });
    expect(history.calls[0]).toBe('#/');
    expect(history.calls.join(' ')).not.toContain('access_token');
    expect(await getMeta(store, AUTH_META_KEY)).toBeUndefined();
    expect(await getMeta(store, AUTH_REDIRECT_KEY)).toMatchObject({ pending: null });
  });

  it('accepts a state just under 10 minutes old', async () => {
    const { store } = await openStore();
    await putMeta(store, AUTH_REDIRECT_KEY, pendingRecord('S', NOW - PENDING_STATE_MAX_AGE_MS + 1));
    await expect(
      completeAuthRedirect(store, {
        location: { hash: tokenHash('S') },
        history: fakeHistory(),
        clock: { now: () => NOW },
      }),
    ).resolves.toMatchObject({ outcome: 'ok' });
  });

  it('never restores a tampered return route', async () => {
    for (const returnRoute of [
      '//evil.example/',
      'https://evil.example/#/',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '#/a#b',
      '#/\u0000x',
      `#/${'a'.repeat(5000)}`,
    ]) {
      const { store } = await openStore();
      await putMeta(store, AUTH_REDIRECT_KEY, pendingRecord('S', NOW - 1000, returnRoute));
      const history = fakeHistory();
      await expect(
        completeAuthRedirect(store, {
          location: { hash: tokenHash('S') },
          history,
          clock: { now: () => NOW },
        }),
      ).resolves.toMatchObject({ handled: true, outcome: 'invalidState' });
      expect(history.calls).toEqual(['#/']);
      expect(await getMeta(store, AUTH_META_KEY)).toBeUndefined();
    }
  });

  it('isAppRoute accepts only same-document #/ routes', () => {
    const rejected: [string, unknown][] = [
      ['protocol-relative', '//evil.example/'],
      ['backslash host', '/\\evil.example'],
      ['absolute URL', 'https://evil.example/#/'],
      ['javascript:', 'javascript:alert(1)'],
      ['mixed-case javascript:', 'JaVaScRiPt:alert(1)'],
      ['data:', 'data:text/html,<script>alert(1)</script>'],
      ['vbscript:', 'vbscript:msgbox(1)'],
      ['second #', '#/a#b'],
      ['token in route', '#/x?access_token=1'],
      ['NUL', '#/\u0000'],
      ['newline', '#/\n'],
      ['tab', '#/\t'],
      ['DEL', '#/\u007f'],
      ['too long', `#/${'a'.repeat(4095)}`],
      ['empty', ''],
      ['bare #', '#'],
      ['path then hash', '/#/'],
      ['number', 42],
      ['null', null],
      ['object', {}],
      ['array', ['#/']],
    ];
    for (const [label, route] of rejected) expect(isAppRoute(route), label).toBe(false);
    expect(isAppRoute('#/')).toBe(true);
    expect(isAppRoute(ROUTE)).toBe(true);
    expect(isAppRoute(`#/${'a'.repeat(4094)}`)).toBe(true);
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 80 }), (route) => {
        for (const candidate of [route, `#/${route}`]) {
          if (!isAppRoute(candidate)) continue;
          const resolved = new URL(candidate, 'https://app.example/notebooks/');
          expect(resolved.origin).toBe('https://app.example');
          expect(resolved.pathname).toBe('/notebooks/');
          expect(resolved.search).toBe('');
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('scrubs every auth-looking fragment before any await and never throws', async () => {
    const { store } = await openStore();
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(
          'access_token=',
          'error=',
          '/x?access_token=',
          'state=S&access_token=',
          'error=access_denied&state=',
          'access_token=&error=',
        ),
        fc.string({ unit: 'binary', maxLength: 48 }),
        async (marker, tail) => {
          const history = fakeHistory();
          const done = completeAuthRedirect(store, {
            location: { hash: `#${marker}${tail}` },
            history,
            clock: { now: () => NOW },
          });
          expect(history.calls).toEqual(['#/']);
          const result = await done;
          expect(result).toMatchObject({ handled: true });
          expect(history.calls.join(' ')).not.toContain('access_token');
        },
      ),
      { numRuns: 120 },
    );
    expect(await getMeta(store, AUTH_META_KEY)).toBeUndefined();
  });

  it('keeps a stored token unusable until userinfo verifies it, and sends it only as a Bearer header', async () => {
    const { store } = await openStore();
    await putMeta(store, AUTH_META_KEY, storedToken(false));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const rig = createAuthRig(store, {
      respond: async () => {
        await gate;
        return json(ACCOUNT);
      },
    });
    await rig.auth.whenReady();
    expect(rig.auth.state().status).toBe('unverified');
    await expect(rig.auth.getAccessToken()).resolves.toBeNull();
    release();
    await expect(rig.auth.verify()).resolves.toBe('verified');
    await expect(rig.auth.getAccessToken()).resolves.toBe(TOKEN);
    expect(await getMeta(store, AUTH_META_KEY)).toMatchObject({ verified: true });
    expect(rig.requests).toHaveLength(1);
    const request = rig.requests[0];
    expect(request?.url).toBe(GOOGLE_USERINFO_URL);
    expect(request?.method).toBe('GET');
    expect(request?.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(request?.credentials).not.toBe('include');
    expect(request?.url).not.toContain(TOKEN);
    expect(
      JSON.stringify([rig.auth.state(), rig.auth.renewal(), rig.auth.problem(), rig.diagnostics]),
    ).not.toContain(TOKEN);
  });

  it.each<[string, Responder, string]>([
    [
      'a different account',
      () => json({ sub: 'sub-other', email: 'attacker@example.com' }),
      'mismatch',
    ],
    [
      'an operator object as sub',
      () => json({ sub: { $ne: '' }, email: ACCOUNT.email }),
      'offline',
    ],
    [
      'a __proto__ body',
      () =>
        new Response('{"__proto__":{"sub":"sub-s1","email":"owner@example.com","polluted":true}}', {
          status: 200,
        }),
      'offline',
    ],
    [
      'an HTML body',
      () => new Response('<html><script>alert(1)</script></html>', { status: 200 }),
      'offline',
    ],
    ['an empty sub', () => json({ sub: '', email: ACCOUNT.email }), 'offline'],
    ['a 401', () => json({ error: 'invalid_token' }, 401), 'invalid'],
    ['a 403', () => json({ error: 'forbidden' }, 403), 'invalid'],
    ['a 500', () => json({ error: 'backend' }, 500), 'offline'],
    [
      'a network failure',
      () => {
        throw new TypeError('network down');
      },
      'offline',
    ],
  ])('never verifies a token on %s', async (_label, respond, outcome) => {
    const { store } = await openStore();
    await putMeta(store, 'sync.binding', ACCOUNT);
    await putMeta(store, AUTH_META_KEY, storedToken(false));
    const rig = createAuthRig(store, { respond });
    await rig.auth.whenReady();
    await expect(rig.auth.verify()).resolves.toBe(outcome);
    await expect(rig.auth.getAccessToken()).resolves.toBeNull();
    expect(readAuthMetaRecord(await getMeta(store, AUTH_META_KEY))?.verified ?? false).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(rig.diagnostics.join(' ')).not.toContain(TOKEN);
    for (const id of rig.diagnostics) expect(id).toMatch(/^auth\.[A-Za-z0-9.]+$/);
  });

  it('refuses a grant without drive.file, and never sends an expired token or one while offline', async () => {
    const missing = await openStore();
    await putMeta(
      missing.store,
      AUTH_META_KEY,
      storedToken(false, { scopes: ['openid', 'email'] }),
    );
    const narrow = createAuthRig(missing.store);
    await narrow.auth.whenReady();
    await expect(narrow.auth.verify()).resolves.toBe('missingPermission');
    await expect(narrow.auth.getAccessToken()).resolves.toBeNull();

    const expired = await openStore();
    await putMeta(expired.store, AUTH_META_KEY, storedToken(true, { expiresAt: NOW - 1 }));
    const stale = createAuthRig(expired.store);
    await stale.auth.whenReady();
    await expect(stale.auth.verify()).resolves.toBe('invalid');
    await expect(stale.auth.getAccessToken()).resolves.toBeNull();
    expect(stale.requests).toEqual([]);

    const offline = await openStore();
    await putMeta(offline.store, AUTH_META_KEY, storedToken(false));
    const away = createAuthRig(offline.store, { online: false });
    await away.auth.whenReady();
    await expect(away.auth.verify()).resolves.toBe('offline');
    expect(away.requests).toEqual([]);
  });

  it('signs out by deleting meta.auth and revoking with a POST form body, never a query string', async () => {
    const { store, idb } = await openStore();
    await putMeta(store, AUTH_META_KEY, storedToken(false));
    const rig = createAuthRig(store, {
      respond: (request) =>
        request.url === GOOGLE_USERINFO_URL ? json(ACCOUNT) : new Response('', { status: 200 }),
    });
    await rig.auth.whenReady();
    await expect(rig.auth.verify()).resolves.toBe('verified');
    await rig.auth.signOut();
    expect(rig.auth.state().status).toBe('signedOut');
    await expect(rig.auth.getAccessToken()).resolves.toBeNull();
    expect(await getMeta(store, AUTH_META_KEY)).toBeUndefined();
    await vi.waitFor(() => {
      expect(rig.bodies).toHaveLength(rig.requests.length);
      expect(rig.requests.some((request) => request.method === 'POST')).toBe(true);
    });
    const index = rig.requests.findIndex((request) => request.method === 'POST');
    const revoke = rig.requests[index];
    expect(revoke?.url).toBe(GOOGLE_REVOKE_URL);
    expect(new URL(revoke?.url ?? '').search).toBe('');
    expect(revoke?.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(revoke?.headers.get('authorization')).toBeNull();
    expect(rig.bodies[index]).toBe(new URLSearchParams({ token: TOKEN }).toString());
    expect((await dumpDatabase(idb)).filter((row) => row.text.includes(TOKEN))).toEqual([]);
    expect(rig.diagnostics.join(' ')).not.toContain(TOKEN);
  });

  it('revokeToken never throws or hangs on a failing or silent network', async () => {
    const timers = {
      setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
      clearTimeout: (handle: unknown) => {
        clearTimeout(handle as ReturnType<typeof setTimeout>);
      },
    };
    await expect(
      revokeToken(() => Promise.reject(new TypeError('offline')), timers, TOKEN),
    ).resolves.toBeNull();
    const silent = (request: Request): Promise<Response> =>
      new Promise((_resolve, reject) => {
        request.signal.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    await expect(revokeToken(silent, timers, TOKEN, 20)).resolves.toBeNull();
  });
});

describe('S1 surface 7: hash routes, route params and the lookups they reach', () => {
  const ROUTE_KINDS = [
    'library',
    'tag',
    'view',
    'starred',
    'recent',
    'trash',
    'editor',
    'settings',
    'gallery',
  ];
  /** What `encodeURIComponent` leaves as is, plus the route's own `#`, `/`, `?`, `=` and `&`. */
  const ENCODED_HASH = /^#\/[\w.!~*'()%/?=&-]*$/u;

  /** The parsed route, its canonical hash (encoded, and parsed back to the same route) and the `normalized` flag. */
  const check = (hash: string, allowGallery = false): Route => {
    const { route, normalized } = parseHashDetailed(hash, { allowGallery });
    expect(ROUTE_KINDS, hash).toContain(route.kind);
    const canonical = formatRoute(route);
    expect(canonical, hash).toMatch(ENCODED_HASH);
    if (route.kind !== 'gallery') {
      expect(parseHash(canonical), hash).toEqual(route);
      expect(normalized, hash).toBe(hash.trim() !== canonical);
    }
    return route;
  };

  it('maps every crafted hash to a known route, keeps hostile ids as text and gives an encoded canonical hash', () => {
    const cases: readonly (readonly [string, Route])[] = [
      ['#/n/<script>', { kind: 'editor', notebookId: '<script>' }],
      [
        '#/n/%3Cscript%3Ealert(1)%3C%2Fscript%3E',
        { kind: 'editor', notebookId: '<script>alert(1)</script>' },
      ],
      ['#/n/id?page=<img onerror>', { kind: 'editor', notebookId: 'id', pageId: '<img onerror>' }],
      [
        '#/n/id?page=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E&page2=x',
        { kind: 'editor', notebookId: 'id', pageId: '<img src=x onerror=alert(1)>' },
      ],
      ['#/n/__proto__', { kind: 'editor', notebookId: '__proto__' }],
      ['#/tag/__proto__', { kind: 'tag', tagId: '__proto__' }],
      ['#/view/constructor', { kind: 'view', viewId: 'constructor' }],
      ['#/?q="><svg onload>', { kind: 'library', query: '"><svg onload>' }],
      [
        '#/?folder=__proto__&q=x&constructor=1',
        { kind: 'library', folderId: '__proto__', query: 'x' },
      ],
      ['#/settings/<xss>', { kind: 'settings', section: 'general' }],
      ['#/settings/__proto__', { kind: 'settings', section: 'general' }],
      ['#/settings/toString', { kind: 'settings', section: 'general' }],
      ['#/settings/%3Cxss%3E', { kind: 'settings', section: 'general' }],
      ['#//evil.example/x', { kind: 'library' }],
      ['#javascript:alert(1)', { kind: 'library' }],
      ['#/n/%E0%A4%A', { kind: 'library' }],
      ['#/n/%ED%A0%80', { kind: 'library' }],
      ['#/n/a/b', { kind: 'library' }],
      ['#/__gallery/x?__proto__=1', { kind: 'library' }],
    ];
    for (const [hash, expected] of cases) expect(check(hash), hash).toEqual(expected);
    expect(Object.keys(Object.prototype)).toEqual([]);
  });

  it('never throws on fuzzed hashes, and every route it yields has an encoded, stable canonical hash', () => {
    // A real location.hash is percent-encoded ASCII (the URL parser encodes every code point above U+007E and
    // turns a lone surrogate into U+FFFD), so the fuzzer builds well-formed strings.
    const piece = fc.constantFrom(
      '#',
      '/',
      '//',
      '?',
      '&',
      '=',
      '%',
      '%25',
      '%3C',
      '%2F',
      '%E0%A4%A',
      '%ED%A0%80',
      '<',
      '>',
      '"',
      "'",
      '`',
      ' ',
      '\t',
      'n',
      'tag',
      'view',
      'settings',
      'starred',
      '__gallery',
      '__proto__',
      'constructor',
      'prototype',
      'page',
      'folder',
      'q',
      'javascript:',
      '<script>',
      '<img onerror=x>',
      'é',
      '\u{1F600}',
    );
    const hash = fc.oneof(
      fc.array(piece, { maxLength: 12 }).map((parts) => parts.join('')),
      fc.array(piece, { maxLength: 12 }).map((parts) => `#/${parts.join('')}`),
      fc.string({ unit: 'grapheme', maxLength: 40 }),
    );
    fc.assert(
      fc.property(hash, fc.boolean(), (raw, allowGallery) => {
        const route = check(raw, allowGallery);
        if (route.kind === 'gallery') expect(allowGallery).toBe(true);
        if (route.kind === 'settings') expect(SETTINGS_SECTIONS).toContain(route.section);
      }),
      { numRuns: 2000, seed: 0x5ec7 },
    );
    const gallery = parseHash('#/__gallery/x?__proto__=polluted&constructor=1', {
      allowGallery: true,
    });
    expect(gallery.kind).toBe('gallery');
    expect(Object.keys(Object.prototype)).toEqual([]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('route ids reach the library only through Map, Set and Array lookups, so prototype keys find nothing', () => {
    const files = [...productionFiles('src/app'), ...productionFiles('src/features')];
    expect(files.length).toBeGreaterThan(50);
    const field = '(?:notebookId|pageId|tagId|viewId|folderId|query|section|fixture)';
    const keyed = new RegExp(`\\[\\s*route\\.${field}\\s*\\]|\\broute\\.${field}\\s+in\\b`, 'u');
    for (const file of files) expect(readSource(file), file).not.toMatch(keyed);
    const library = readSource('src/app/library/index.tsx');
    expect(library).toContain('smartViews.find((sv) => sv.id === route.viewId)');
    expect(library).toContain('folders.byId.has(route.folderId)');
    expect(library).toContain('tagById.get(route.tagId)');
    expect(readSource('src/app/editor/EditorScreen.tsx')).toContain(
      'library.notebooks.get(notebookId)',
    );

    // The library model behind those lookups reads Y.Maps: a prototype key is just a missing id.
    const clock = createFakeClock(NOW, 0);
    const ctx: ModelContext = {
      origins: createOriginRegistry(),
      hlc: createHlc({ clock }),
      clock,
      ids: createIdFactory(),
      deviceId: 'dev-s1',
      isReadOnly: () => false,
    };
    const lib = libraryOf(new Y.Doc(), ctx);
    lib.notebooks.create({ title: 'Route target' });
    for (const key of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty']) {
      expect(lib.notebooks.get(key), key).toBeNull();
      expect(lib.tags.get(key), key).toBeNull();
      expect(lib.smartViews.get(key), key).toBeNull();
      expect(lib.folders.get(key), key).toBeNull();
    }
    expect(Object.keys(Object.prototype)).toEqual([]);
  });
});

function channelHarness(): {
  readonly ctor: typeof BroadcastChannel;
  deliver(data: unknown): void;
  listeners(): number;
} {
  const listeners = new Set<(event: MessageEvent<unknown>) => void>();
  class FakeBroadcastChannel {
    addEventListener(_type: string, listener: (event: MessageEvent<unknown>) => void): void {
      listeners.add(listener);
    }
    removeEventListener(_type: string, listener: (event: MessageEvent<unknown>) => void): void {
      listeners.delete(listener);
    }
    postMessage(): void {
      // The sender never hears itself.
    }
    close(): void {
      listeners.clear();
    }
  }
  return {
    ctor: FakeBroadcastChannel as unknown as typeof BroadcastChannel,
    deliver: (data) => {
      // A real channel delivers a structured clone (no functions, getters or prototypes survive).
      const cloned: unknown = structuredClone(data);
      for (const listener of [...listeners]) listener({ data: cloned } as MessageEvent<unknown>);
    },
    listeners: () => listeners.size,
  };
}

interface FakeWorkerScope {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  readonly posted: unknown[];
  postMessage(message: unknown): void;
  readonly navigator: { readonly onLine: boolean };
}

/**
 * Worker entries carry `/// <reference lib="webworker" />`; a runtime specifier keeps them out of the DOM-typed
 * program (D6) while Vitest still resolves the `@/` alias.
 */
// eslint-disable-next-line nen/import-boundaries -- S1 loads worker entries by a run-time specifier so their webworker lib stays out of the DOM-typed program (D6); test-only, never shipped
const importRuntime = (specifier: string): Promise<unknown> => import(/* @vite-ignore */ specifier);

async function loadWorker(entry: string): Promise<FakeWorkerScope> {
  const posted: unknown[] = [];
  const scope: FakeWorkerScope = {
    onmessage: null,
    posted,
    postMessage: (message) => {
      posted.push(message);
    },
    navigator: { onLine: false },
  };
  vi.stubGlobal('self', scope);
  vi.resetModules();
  await importRuntime(`@/workers/${entry}`);
  return scope;
}

const STATUS_KEYS = [
  'activity',
  'at',
  'lastSyncAt',
  'pendingChanges',
  'pendingFiles',
  'problem',
  'problems',
  'state',
  'type',
  'v',
];

describe('S1 surface 8: cross-tab channels and worker envelopes', () => {
  it('nen-docs drops malformed, hostile-id and __proto__ messages and re-emits valid ones as clean copies', () => {
    const harness = channelHarness();
    const problems: string[] = [];
    const broadcast = createDocBroadcast('nen-docs', {
      BroadcastChannel: harness.ctor,
      onProblem: (problem) => problems.push(problem.code),
    });
    const received: DocsMessage[] = [];
    broadcast.subscribe((message) => received.push(message));
    const hostile: unknown[] = [
      null,
      undefined,
      0,
      'update',
      [],
      {},
      { type: 'update', docId: 'nb:a', updateV2: [1, 2, 3] },
      { type: 'update', docId: '__proto__', updateV2: new Uint8Array(1) },
      { type: 'update', docId: 'constructor', updateV2: new Uint8Array(1) },
      { type: 'update', docId: 'nb:', updateV2: new Uint8Array(1) },
      { type: 'update', docId: 'nb:a/b', updateV2: new Uint8Array(1) },
      { type: 'update', docId: 'nb:a:b', updateV2: new Uint8Array(1) },
      { type: 'update', docId: 'nb:<img src=x onerror=alert(1)>', updateV2: 'AAEC' },
      { type: 'committed', docIds: ['lib', 'nb:x', '__proto__'], local: true },
      { type: 'committed', docIds: 'lib', local: true },
      { type: 'committed', docIds: ['lib'], local: 'yes' },
      {
        type: 'committed',
        docIds: [...Array.from({ length: 50_000 }, () => 'lib'), 'evil'],
        local: false,
      },
      { type: '__proto__' },
      { type: 'toString' },
    ];
    for (const data of hostile) harness.deliver(data);
    expect(received).toEqual([]);
    expect(problems).toHaveLength(hostile.length);
    expect(new Set(problems)).toEqual(new Set(['storage.broadcastInvalid']));

    harness.deliver({
      type: 'update',
      docId: 'nb:n1',
      updateV2: new Uint8Array([1, 2, 3]),
      html: '<img src=x onerror=alert(1)>',
    });
    harness.deliver(
      JSON.parse(
        '{"type":"committed","docIds":["lib","pg:p1"],"local":true,"__proto__":{"polluted":true}}',
      ),
    );
    expect(received).toHaveLength(2);
    expect(Object.keys(received[0] ?? {})).toEqual(['type', 'docId', 'updateV2']);
    expect(Object.keys(received[1] ?? {})).toEqual(['type', 'docIds', 'local']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    fc.assert(
      fc.property(fc.anything(), (value) => {
        expect(typeof isValidDocsMessage(value)).toBe('boolean');
      }),
      { numRuns: 500 },
    );
    broadcast.close();
  });

  it('nen-sync-status decodes strictly: no throw, no email, no leader flag, actions only from the table', () => {
    const status: SyncStatus = {
      state: 'error',
      account: { email: ACCOUNT.email },
      lastSyncAt: NOW,
      leader: true,
      pendingChanges: 2,
      pendingFiles: 1,
      activity: { kind: 'idle', done: 0, total: 0 },
      problem: { code: 'sync.failing', actions: ['retryNow'], since: NOW },
      problems: [{ notebookId: 'n1', code: 'readOnly' }],
    };
    const message = encodeStatusMessage(status, NOW);
    expect(JSON.stringify(message)).not.toContain(ACCOUNT.email);
    expect(Object.keys(message).sort()).toEqual(STATUS_KEYS);
    expect(
      decodeStatusMessage({
        ...message,
        account: { email: ACCOUNT.email },
        leader: true,
        html: '<img src=x onerror=alert(1)>',
      }),
    ).toEqual(message);
    expect(
      decodeStatusMessage({
        ...message,
        problem: { code: 'sync.failing', since: NOW, actions: ['adoptAccount', 'signIn'] },
      })?.problem?.actions,
    ).toEqual(['retryNow']);
    for (const bad of [
      { ...message, problem: { code: '__proto__', since: NOW } },
      { ...message, problem: { code: 'constructor', since: NOW } },
      { ...message, state: '__proto__' },
      { ...message, pendingChanges: -1 },
      { ...message, pendingFiles: Number.NaN },
      { ...message, at: Number.POSITIVE_INFINITY },
      { ...message, problems: [{ notebookId: 'x'.repeat(201), code: 'readOnly' }] },
      { ...message, problems: [{ notebookId: 'n1', code: 'toString' }] },
      { ...message, v: 2 },
      JSON.parse('{"__proto__":{"type":"status","v":1}}'),
    ]) {
      expect(decodeStatusMessage(bad)).toBeNull();
    }
    const polluted = decodeStatusMessage(
      JSON.parse(JSON.stringify(message).replace('{', '{"__proto__":{"polluted":true},')),
    );
    expect(polluted).not.toBeNull();
    expect(Object.keys(polluted ?? {}).sort()).toEqual(STATUS_KEYS);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    fc.assert(
      fc.property(fc.anything(), (value) => {
        const decoded = decodeStatusMessage(value);
        if (decoded !== null) expect(Object.keys(decoded).sort()).toEqual(STATUS_KEYS);
      }),
      { numRuns: 500 },
    );

    expect(decodeSyncNowMessage({ type: 'syncNow', v: 1, action: 'sync', extra: 1 })).toEqual({
      type: 'syncNow',
      v: 1,
      action: 'sync',
    });
    for (const action of ['adoptAccount', 'signIn', '__proto__', 'constructor', 'toString', '']) {
      expect(decodeSyncNowMessage({ type: 'syncNow', v: 1, action })).toBeNull();
    }
    expect(decodeSyncNowMessage({ type: 'syncNow', v: '1', action: 'sync' })).toBeNull();
  });

  it('nen-device: hostile messages on a live channel change no setting, read only known keys and touch no prototype (S1 fix round 1)', async () => {
    const { store } = await openStore();
    const harness = channelHarness();
    const problems: DeviceStorageProblem[] = [];
    const broadcast = createDeviceBroadcast('nen-device', {
      BroadcastChannel: harness.ctor,
      onInvalidMessage: (reason) => problems.push({ code: 'device.broadcastInvalid', reason }),
    });
    const opened = await openDeviceSettings({
      store,
      broadcast,
      onProblem: (problem) => problems.push(problem),
    });
    try {
      await opened.device.set('handedness', 'left');
      const keys = Object.keys(DEVICE_KEY_SPECS) as DeviceSettingKey[];
      const snapshot = (): unknown[] => keys.map((key) => [key, opened.device.get(key)]);
      const before = snapshot();
      const notified: string[] = [];
      for (const key of keys) opened.device.subscribe(key, () => notified.push(key));
      const tx = vi.spyOn(store, 'tx');
      const malformed: unknown[] = [
        null,
        undefined,
        0,
        'handedness',
        [],
        {},
        { key: 123 },
        { key: '' },
        JSON.parse('{"__proto__":{"key":"handedness"}}'),
      ];
      const unknownKeys = [
        '__proto__',
        'constructor',
        'toString',
        'hasOwnProperty',
        'x'.repeat(1 << 20),
      ];
      for (const data of malformed) {
        expect(() => {
          harness.deliver(data);
        }).not.toThrow();
      }
      for (const key of unknownKeys) {
        expect(() => {
          harness.deliver({ key });
        }).not.toThrow();
      }
      // A message names a key and never carries a value: the store re-reads IndexedDB, which still says `left`.
      expect(() => {
        harness.deliver({ key: 'handedness', value: 'right' });
      }).not.toThrow();
      await vi.waitFor(() => {
        expect(tx).toHaveBeenCalledTimes(1);
      });
      await tx.mock.results[0]?.value;
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(tx).toHaveBeenCalledWith(['prefs'], 'readonly', expect.any(Function));
      expect(snapshot()).toEqual(before);
      expect(notified).toEqual([]);
      expect(problems).toHaveLength(malformed.length);
      expect(problems.every((problem) => problem.code === 'device.broadcastInvalid')).toBe(true);
      expect(Object.keys(Object.prototype)).toEqual([]);
      expect(({} as { key?: unknown }).key).toBeUndefined();

      // The channel is live: another tab's real change, then its key, updates this tab once.
      await store.tx(['prefs'], 'readwrite', (t) =>
        t.objectStore('prefs').put('right', 'handedness'),
      );
      harness.deliver({ key: 'handedness' });
      await vi.waitFor(() => {
        expect(opened.device.get('handedness')).toBe('right');
      });
      expect(notified).toEqual(['handedness']);
    } finally {
      opened.dispose();
    }
  });

  it('nen-derived: hostile messages on a live channel queue no page, throw nothing and touch no prototype (S1 fix round 1)', async () => {
    const handle = await createTestServices();
    const { services: s } = handle;
    const harness = channelHarness();
    const handler = createSearchRequestHandler();
    const connection: SearchConnection = {
      request: (type, payload) => Promise.resolve(handler.handle(type, payload)) as never,
      mode: () => 'fallback',
      dispose: () => undefined,
    };
    const indexer = createIndexer({
      docStore: {
        open: (docId) => s.docStore.open(docId),
        release: (docId) => {
          s.docStore.release(docId);
        },
        subscribeCommitted: (cb) => s.docStore.subscribeCommitted(cb),
        recovered: () => s.docStore.recovered(),
      },
      store: s.store,
      model: s.model,
      library: s.library,
      session: s.session,
      scheduler: s.scheduler,
      clock: handle.clock,
      connection,
      lock: { held: true, subscribe: () => () => undefined },
      derived: new harness.ctor('nen-derived'),
    });
    const settle = async (): Promise<void> => {
      for (let round = 0; round < 60; round++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        handle.frames.step();
      }
    };
    try {
      indexer.start();
      await settle();
      expect(harness.listeners()).toBe(1);
      const before = indexer.status();
      const hostile: unknown[] = [
        null,
        undefined,
        0,
        'hwr',
        [],
        {},
        { type: '__proto__' },
        { type: 'constructor', pageId: 'p1' },
        { type: 'hwr', pageId: '__proto__' },
        { type: 'hwr', pageId: 'constructor' },
        { type: 'hwr', pageId: 7 },
        { type: 'hwr', pageId: 'x'.repeat(1 << 20) },
        { type: 'pdfText', blobHash: '__proto__', pageIndex: 0 },
        { type: 'pdfText', blobHash: 'toString', pageIndex: Number.NaN },
        { type: 'pdfText', blobHash: {}, pageIndex: '0' },
        JSON.parse('{"__proto__":{"type":"hwr","pageId":"p1"}}'),
        JSON.parse('{"type":"hwr","pageId":"p1","__proto__":{"polluted":true}}'),
      ];
      for (const data of hostile) {
        expect(() => {
          harness.deliver(data);
        }).not.toThrow();
      }
      await settle();
      expect(indexer.status()).toEqual(before);
      expect(indexer.status().pendingPages).toBe(0);
      expect(Object.keys(Object.prototype)).toEqual([]);
      expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
      indexer.dispose();
      expect(harness.listeners()).toBe(0);
    } finally {
      indexer.dispose();
      await handle.dispose();
    }
  });

  it('isWorkerRequestEnvelope never throws on arbitrary data', () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        expect(typeof isWorkerRequestEnvelope(value)).toBe('boolean');
      }),
      { numRuns: 500 },
    );
    expect(isWorkerRequestEnvelope(JSON.parse('{"__proto__":{"id":"a","type":"t"}}'))).toBe(false);
  });

  it.each([
    ['search', [] as unknown[]],
    ['thumbs', [{ id: 'k1', type: 'thumb.render', payload: null }]],
    ['export', [{ id: 'k1', type: 'export.build', payload: null }]],
    [
      'recognition',
      [
        { id: 'k1', type: 'segment', payload: null },
        { id: 'k2', type: 'recognize', payload: { strokes: 'x' } },
      ],
    ],
  ])(
    'the %s worker drops non-envelopes and answers hostile envelopes without throwing',
    async (entry, known) => {
      const scope = await loadWorker(entry);
      const handler = scope.onmessage;
      expect(handler).toBeTypeOf('function');
      const send = (data: unknown): void => {
        expect(() => handler?.({ data } as MessageEvent<unknown>)).not.toThrow();
      };
      for (const data of [
        null,
        undefined,
        42,
        'x',
        [],
        {},
        { id: 1, type: 't', payload: null },
        { id: 'a', type: 7, payload: null },
        { id: 'a', type: 't' },
      ]) {
        send(data);
      }
      expect(scope.posted).toEqual([]);
      const envelopes: unknown[] = [
        { id: 'proto', type: '__proto__', payload: null },
        { id: 'ctor', type: 'constructor', payload: {} },
        { id: 'big', type: 'x'.repeat(1 << 20), payload: null },
        {
          id: 'pollute',
          type: 'toString',
          payload: JSON.parse('{"__proto__":{"polluted":1}}') as unknown,
        },
        ...known,
      ];
      for (const data of envelopes) send(data);
      await vi.waitFor(
        () => {
          expect(scope.posted).toHaveLength(envelopes.length);
        },
        { timeout: 10_000 },
      );
      const ids = scope.posted.map((response) => {
        expect(response).toMatchObject({ ok: expect.any(Boolean) as unknown });
        return (response as { id: unknown }).id;
      });
      expect(new Set(ids)).toEqual(
        new Set(envelopes.map((envelope) => (envelope as { id: string }).id)),
      );
      for (const response of scope.posted) {
        const id = (response as { id: string }).id;
        if (known.some((envelope) => (envelope as { id: string }).id === id)) {
          expect(response).toMatchObject({ ok: false });
        }
      }
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    },
    30_000,
  );
});

/** Reads one Drive `q` string literal starting at `start`; `null` when it is not one. */
function readLiteral(text: string, start = 0): { value: string; end: number } | null {
  if (text[start] !== "'") return null;
  let value = '';
  for (let i = start + 1; i < text.length; i++) {
    const char = text[i] ?? '';
    if (char === '\\') {
      const next = text[i + 1];
      if (next === undefined) return null;
      value += next;
      i++;
    } else if (char === "'") {
      return { value, end: i + 1 };
    } else {
      value += char;
    }
  }
  return null;
}

/** The query with every literal replaced by `?` (its structure as Drive parses it). */
function structureOf(text: string): string {
  let out = '';
  for (let i = 0; i < text.length;) {
    if (text[i] === "'") {
      const literal = readLiteral(text, i);
      if (literal === null) return `${out}<unterminated>`;
      out += '?';
      i = literal.end;
    } else {
      out += text[i] ?? '';
      i++;
    }
  }
  return out;
}

function driveRig(respond?: Responder): {
  client: ReturnType<typeof createDriveClient>;
  requests: Request[];
} {
  const requests: Request[] = [];
  const answer: Responder =
    respond ??
    ((request) =>
      request.method === 'DELETE'
        ? new Response(null, { status: 204 })
        : json({ id: 'f1', name: 'n', files: [] }));
  const client = createDriveClient({
    fetch: async (request) => {
      requests.push(request);
      return answer(request);
    },
    getAccessToken: () => Promise.resolve(TOKEN),
    clock: { now: () => NOW },
    timers: {
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      clearTimeout: (handle) => {
        clearTimeout(handle as ReturnType<typeof setTimeout>);
      },
    },
    random: () => 0.5,
  });
  return { client, requests };
}

const LOG_HEADER: ContainerHeader = {
  doc: 'lib',
  dev: 'dev-s1',
  schema: 1,
  at: { ms: NOW, counter: 0 },
  app: 's1-test',
};

function yjsUpdate(): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap('m').set('k', 'v');
  const update = Y.encodeStateAsUpdateV2(doc);
  doc.destroy();
  return update;
}

function concat(...parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/** A NEN1 prefix: magic, version 1, kind, codec, flags 0, then the u32 LE header length and `header`. */
function nen1(headerLength: number, header = new Uint8Array(0), kind = 1, codec = 0): Uint8Array {
  const out = new Uint8Array(12 + header.byteLength);
  out.set(new TextEncoder().encode('NEN1'), 0);
  out[4] = 1;
  out[5] = kind;
  out[6] = codec;
  out[7] = 0;
  new DataView(out.buffer).setUint32(8, headerLength, true);
  out.set(header, 12);
  return out;
}

function withHeader(headerJson: string, payload: Uint8Array, kind = 1, codec = 0): Uint8Array {
  const header = new TextEncoder().encode(headerJson);
  return concat(nen1(header.byteLength, header, kind, codec), payload);
}

describe('S1 surface 10: Drive query, client and NEN1 container', () => {
  it('quotes every q literal, so hostile names, ids and shas cannot change the query', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 64 }), (value) => {
        const literal = quote(value);
        expect(readLiteral(literal)).toEqual({ value, end: literal.length });
      }),
      { numRuns: 1000 },
    );
    const hostile = "x' or name contains '' or '";
    const query = Q.and(
      Q.inParents(hostile),
      Q.name(`${hostile}\\`),
      Q.appProp("k' or '", "\\' or trashed = true or '"),
      Q.or(Q.mimeType("a\\'"), Q.trashed(false)),
    );
    expect(structureOf(query.text)).toBe(
      '? in parents and name = ? and appProperties has { key=? and value=? } and (mimeType = ? or trashed = false)',
    );
  });

  it('sends q verbatim and the token only as a Bearer header to the Drive origin', async () => {
    const { client, requests } = driveRig();
    const query = Q.and(Q.name("a' or 'b' = 'b"), Q.trashed(false));
    await client.list(query);
    await client.get('id/../../evil?x=1#frag');
    await client.getMedia('%2e%2e/%2e%2e');
    await client.delete('a b&c=d');
    expect(requests).toHaveLength(4);
    for (const request of requests) {
      expect(new URL(request.url).origin).toBe('https://www.googleapis.com');
      expect(request.url).not.toContain(TOKEN);
      expect(request.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    }
    expect(new URL(requests[0]?.url ?? '').searchParams.get('q')).toBe(query.text);
    expect(new URL(requests[1]?.url ?? '').pathname).toBe(
      '/drive/v3/files/id%2F..%2F..%2Fevil%3Fx%3D1%23frag',
    );
    expect(new URL(requests[2]?.url ?? '').pathname).toBe(
      '/drive/v3/files/%252e%252e%2F%252e%252e',
    );
    expect(new URL(requests[3]?.url ?? '').pathname).toBe('/drive/v3/files/a%20b%26c%3Dd');
  });

  it('D7 (informational): a bare dot-segment file id climbs out of /files/ but stays on the Drive origin', async () => {
    const { client, requests } = driveRig();
    await client.get('..');
    const url = new URL(requests[0]?.url ?? '');
    expect(url.origin).toBe('https://www.googleapis.com');
    expect(url.pathname).toBe('/drive/v3/');
  });

  it('never sends upload bytes or the token to a foreign upload session URI', async () => {
    const { client, requests } = driveRig();
    for (const uri of [
      'https://evil.example/upload/drive/v3/files?upload_id=1',
      'https://www.googleapis.com.evil.example/upload/drive/v3/files?upload_id=1',
      'http://www.googleapis.com/upload/drive/v3/files?upload_id=1',
      '//evil.example/upload',
      'javascript:alert(1)',
      'https://www.googleapis.com/upload/drive/v3/files/../../evil?upload_id=1',
    ]) {
      await expect(
        Promise.resolve().then(() => client.uploadChunk(uri, new Uint8Array(4), 0, 4)),
      ).rejects.toMatchObject({ reason: 'badSessionUri' });
      await expect(Promise.resolve().then(() => client.querySession(uri, 4))).rejects.toMatchObject(
        { reason: 'badSessionUri' },
      );
    }
    expect(requests).toEqual([]);

    const foreign = driveRig(
      () =>
        new Response(null, {
          status: 200,
          headers: { Location: 'https://evil.example/upload?upload_id=1' },
        }),
    );
    await expect(
      foreign.client.createResumable(
        { name: 'x', parents: ['p'], mimeType: 'application/octet-stream' },
        10,
      ),
    ).rejects.toMatchObject({ reason: 'badSessionUri' });
    expect(foreign.requests).toHaveLength(1);
  });

  it('rebuilds Drive file resources field by field, without prototype pollution', () => {
    const parsed = parseDriveFile(
      JSON.parse(
        '{"id":"f1","appProperties":{"__proto__":{"polluted":"yes"},"constructor":"c","sha":"abc","n":5}}',
      ),
    );
    expect(parsed?.appProperties).toEqual({ constructor: 'c', sha: 'abc' });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    for (const raw of [
      null,
      [],
      {},
      { id: '' },
      { id: 7 },
      { id: 'f', name: 5 },
      { id: 'f', size: 10 },
      { id: 'f', mimeType: {} },
    ]) {
      expect(parseDriveFile(raw)).toBeNull();
    }
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        expect(() => parseDriveFile(raw)).not.toThrow();
      }),
      { numRuns: 500 },
    );
  });

  it('rejects NEN1 headers over 1 MiB or past the end without allocating them', async () => {
    for (const length of [CONTAINER_MAX_HEADER_BYTES + 1, 0xffff_ffff, 64]) {
      await expect(decodeContainer(nen1(length))).resolves.toEqual({
        status: 'corrupt',
        reason: 'headerLength',
      });
    }
  });

  it('validates NEN1 headers field by field (no __proto__, no unsafe schema)', async () => {
    const payload = yjsUpdate();
    const polluted = await decodeContainer(
      withHeader(
        '{"__proto__":{"polluted":true},"doc":"lib","dev":"d","schema":1,"at":{"ms":1,"counter":0},"app":"x"}',
        payload,
      ),
    );
    if (polluted.status === 'ok') {
      expect(Object.keys(polluted.header).sort()).toEqual(['app', 'at', 'dev', 'doc', 'schema']);
    } else {
      expect(polluted).toEqual({ status: 'corrupt', reason: 'header' });
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    for (const schema of ['0', '-1', '1.5', '"1"', '9007199254740993', 'null']) {
      await expect(
        decodeContainer(
          withHeader(
            `{"doc":"lib","dev":"d","schema":${schema},"at":{"ms":1,"counter":0},"app":"x"}`,
            payload,
          ),
        ),
      ).resolves.toEqual({ status: 'corrupt', reason: 'header' });
    }
    for (const header of ['not json', '[]', '"lib"', '{"doc":"lib"}', '\u00ff\u00fe']) {
      await expect(decodeContainer(withHeader(header, payload))).resolves.toEqual({
        status: 'corrupt',
        reason: 'header',
      });
    }
  });

  it('stops inflating a NEN1 gzip bomb at the 64 MiB cap', async () => {
    const bomb = await encodeContainer(LOG_HEADER, new Uint8Array(GUNZIP_MAX_BYTES + 1), {
      kind: 'log',
      codec: 'gzip',
    });
    expect(bomb.byteLength).toBeLessThan(1 << 20);
    await expect(decodeContainer(bomb)).resolves.toEqual({ status: 'corrupt', reason: 'gzip' });
    const body = bomb.subarray(12 + new DataView(bomb.buffer).getUint32(8, true));
    await expect(gunzipBounded(body, GUNZIP_MAX_BYTES)).resolves.toBeNull();
    await expect(decodeContainer(bomb.subarray(0, bomb.byteLength - 64))).resolves.toMatchObject({
      status: 'corrupt',
    });
  }, 120_000);

  it('caps a gzipped version manifest at 1 MiB', async () => {
    const header =
      '{"doc":"nb:n1","nb":"n1","dev":"d","schema":1,"at":{"ms":1,"counter":0},"app":"x"}';
    const body = await gzip(new Uint8Array(2 << 20).fill(0x20));
    const result = await decodeContainer(withHeader(header, body, 3, 1));
    expect(result.status).toBe('corrupt');
  });

  it('applies a downloaded file only when sha, checksum, doc and dev all match', async () => {
    const bytes = await encodeContainer(LOG_HEADER, yjsUpdate(), { kind: 'log', codec: 'none' });
    const sha = await sha256Hex(bytes);
    const good = { sha, sha256Checksum: sha, doc: 'lib', dev: 'dev-s1' };
    await expect(verifyAndDecode(bytes, good)).resolves.toMatchObject({ status: 'ok' });
    const wrong = `${sha.startsWith('0') ? '1' : '0'}${sha.slice(1)}`;
    await expect(verifyAndDecode(bytes, { ...good, sha: undefined })).resolves.toEqual({
      status: 'corrupt',
      reason: 'hash',
    });
    await expect(verifyAndDecode(bytes, { ...good, sha: wrong })).resolves.toEqual({
      status: 'corrupt',
      reason: 'hash',
    });
    await expect(verifyAndDecode(bytes, { ...good, sha256Checksum: wrong })).resolves.toEqual({
      status: 'corrupt',
      reason: 'checksum',
    });
    await expect(verifyAndDecode(bytes, { ...good, doc: 'nb:other' })).resolves.toEqual({
      status: 'corrupt',
      reason: 'mismatch',
    });
    await expect(verifyAndDecode(bytes, { ...good, dev: 'dev-other' })).resolves.toEqual({
      status: 'corrupt',
      reason: 'mismatch',
    });
    const flipped = bytes.slice();
    const last = flipped.length - 1;
    flipped[last] = (flipped[last] ?? 0) ^ 1;
    await expect(verifyAndDecode(flipped, good)).resolves.toEqual({
      status: 'corrupt',
      reason: 'hash',
    });
  });

  it('never throws on corrupt Yjs payloads or random NEN1 bytes', async () => {
    const header = new TextEncoder().encode(JSON.stringify(LOG_HEADER));
    const prefix = nen1(header.byteLength, header);
    const valid = yjsUpdate();
    await expect(
      decodeContainer(concat(prefix, valid.subarray(0, valid.length - 1))),
    ).resolves.toEqual({ status: 'corrupt', reason: 'payload' });
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 64 }), async (payload) => {
        const result = await decodeContainer(concat(prefix, payload));
        expect(['ok', 'corrupt']).toContain(result.status);
      }),
      { numRuns: 150, seed: 0x5151 },
    );
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 256 }), async (bytes) => {
        const result = await decodeContainer(bytes);
        expect(['ok', 'corrupt', 'unsupported']).toContain(result.status);
      }),
      { numRuns: 300, seed: 0x5152 },
    );
  });
});

function varint(value: number): number[] {
  const out: number[] = [];
  let rest = value;
  while (rest >= 0x80) {
    out.push((rest % 0x80) | 0x80);
    rest = Math.floor(rest / 0x80);
  }
  out.push(rest);
  return out;
}

function expectSafeDecode(result: ReturnType<typeof decodeStroke>): void {
  if (!result.ok) return;
  const { stroke } = result;
  expect(stroke.samples.x.length).toBeLessThanOrEqual(MAX_SAMPLES);
  for (const column of Object.values(stroke.samples)) {
    if (column === undefined) continue;
    for (const value of column) expect(Number.isFinite(value)).toBe(true);
  }
  expect(isColorHex(stroke.style.color)).toBe(true);
  expect(Number.isFinite(stroke.style.width) && stroke.style.width > 0).toBe(true);
}

describe('S1 surface 10: stroke codec', () => {
  const base = encodeStroke(makeStroke({ x: [0, 1, 2], y: [0, 1, 2] }));
  const flagsOf = (bytes: Uint8Array): number =>
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(2, true);

  it('rejects unknown versions and reserved flags', () => {
    expect(flagsOf(base) & (CODEC_FLAG.shape | CODEC_FLAG.audio)).toBe(0);
    for (const version of [0, 2, 255]) {
      const bytes = base.slice();
      bytes[0] = version;
      expect(decodeStroke(bytes)).toEqual({ ok: false, reason: 'unknown-version' });
    }
    for (let bit = 9; bit < 16; bit++) {
      const bytes = base.slice();
      new DataView(bytes.buffer).setUint16(2, flagsOf(base) | (1 << bit), true);
      expect(decodeStroke(bytes)).toEqual({ ok: false, reason: 'unknown-flags' });
    }
  });

  it('rejects counts past the byte length and oversized varints before allocating', () => {
    const rest = base.subarray(HEADER_BYTES + 1);
    const withCount = (count: number): Uint8Array =>
      Uint8Array.from([...base.subarray(0, HEADER_BYTES), ...varint(count), ...rest]);
    // One sample more than the record holds passes the cheap bound and then runs out of bytes.
    expect(decodeStroke(withCount(4))).toEqual({ ok: false, reason: 'truncated' });
    // Zero and anything the bytes cannot hold fail before the sample arrays are allocated.
    for (const count of [0, MAX_SAMPLES, MAX_SAMPLES + 1, 2 ** 31]) {
      expect(decodeStroke(withCount(count))).toEqual({ ok: false, reason: 'bad-count' });
    }
    const huge = Uint8Array.from([
      ...base.subarray(0, HEADER_BYTES),
      ...Array.from({ length: 12 }, () => 0xff),
      0x01,
    ]);
    expect(decodeStroke(huge)).toMatchObject({ ok: false });
  });

  it('rejects NaN and Infinity in widths and shape parameters, and never encodes them', () => {
    for (const width of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1]) {
      const bytes = base.slice();
      new DataView(bytes.buffer).setFloat32(12, width, true);
      expect(decodeStroke(bytes)).toEqual({ ok: false, reason: 'bad-header' });
    }
    const line = encodeStroke(
      makeStroke({
        x: [0, 10],
        y: [0, 10],
        shape: { kind: SHAPE_KIND.line, params: [0, 0, 10, 10] },
      }),
    );
    expect(decodeStroke(line).ok).toBe(true);
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const bytes = line.slice();
      new DataView(bytes.buffer).setFloat32(HEADER_BYTES + 2, value, true);
      expect(decodeStroke(bytes)).toEqual({ ok: false, reason: 'bad-shape' });
    }
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => encodeStroke(makeStroke({ x: [bad, 1], y: [0, 1] }))).toThrow();
    }
  });

  it('never throws and never yields non-finite samples for random or mutated bytes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 512 }), (bytes) => {
        expectSafeDecode(decodeStroke(bytes));
      }),
      { numRuns: 2000, seed: 0x5153 },
    );
    fc.assert(
      fc.property(
        strokeArb,
        fc.array(fc.tuple(fc.nat(), fc.integer({ min: 0, max: 255 })), { maxLength: 8 }),
        fc.nat(),
        (stroke, edits, cut) => {
          const bytes = encodeStroke(stroke).slice();
          for (const [index, value] of edits) bytes[index % bytes.length] = value;
          expectSafeDecode(decodeStroke(bytes));
          expectSafeDecode(decodeStroke(bytes.subarray(0, cut % (bytes.length + 1))));
        },
      ),
      { numRuns: 400, seed: 0x5154 },
    );
  });
});
