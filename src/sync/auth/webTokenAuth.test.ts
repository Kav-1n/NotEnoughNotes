import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Clock } from '@/lib/clock';
import { openLocalStore, type LocalStore } from '@/storage';
import { createFakeClock } from '@/test/data/fakeClock';
import { createIsolatedIdb } from '@/test/data/idb';
import { createTestIdleGate } from '@/test/idle';
import { DRIVE_SCOPE } from '../drive/client';
import { createClockTimers, createFakeOnline, createFakeVisibility } from '../testing/fakes';
import { GOOGLE_REVOKE_URL, GOOGLE_USERINFO_URL } from './origins';
import {
  AUTH_META_KEY,
  AUTH_REDIRECT_KEY,
  loadAuthRedirectRecord,
  type AuthRedirectResult,
} from './redirect';
import type * as RedirectModule from './redirect';
import {
  IDLE_FOR_MS,
  RENEW_BEFORE_EXPIRY_MS,
  SILENT_RENEWAL_BUDGET_MS,
  createActivityTracker,
  createRenewalScheduler,
  type ActivityTracker,
} from './renewal';
import {
  buildAuthorizeUrl,
  createAuthState,
  createWebTokenAuth,
  readUserinfo,
  revokeToken,
  type WebTokenAuth,
} from './webTokenAuth';

const NOW = 1_800_000_000_000;
const TOKEN = 'ya29.secret-token';
const ACCOUNT = { sub: 'sub-1', email: 'a@example.com' };

/** Lets a test hold `storePendingRedirect()` open after its write, or fail the withdraw (B11w-fix ruling 2). */
const redirectHold = vi.hoisted(() => ({
  next: null as { gate: Promise<void>; reached: () => void } | null,
  failWithdraw: false,
}));

vi.mock('./redirect', async (importOriginal) => {
  const actual = await importOriginal<typeof RedirectModule>();
  return {
    ...actual,
    storePendingRedirect: async (...args: Parameters<typeof actual.storePendingRedirect>) => {
      const previous = await actual.storePendingRedirect(...args);
      const hold = redirectHold.next;
      redirectHold.next = null;
      if (hold !== null) {
        hold.reached();
        await hold.gate;
      }
      return previous;
    },
    withdrawPendingRedirect: (...args: Parameters<typeof actual.withdrawPendingRedirect>) =>
      redirectHold.failWithdraw
        ? Promise.reject(new Error('disk'))
        : actual.withdrawPendingRedirect(...args),
  };
});

type Responder = (request: Request) => Promise<Response> | Response;

interface Setup {
  readonly auth: WebTokenAuth;
  readonly store: LocalStore;
  readonly assigned: string[];
  readonly requests: Request[];
  readonly diagnostics: string[];
  readonly flush: Mock<() => Promise<void>>;
  readonly beforeLeave: ReturnType<typeof vi.fn>;
  setNow(value: number): void;
  setOnline(value: boolean): void;
}

const stores: LocalStore[] = [];
const auths: WebTokenAuth[] = [];

afterEach(() => {
  for (const auth of auths.splice(0)) auth.dispose();
  for (const store of stores.splice(0)) store.close();
  redirectHold.next = null;
  redirectHold.failWithdraw = false;
});

async function openStore(): Promise<LocalStore> {
  const idb = createIsolatedIdb('nen-auth-web');
  const store = await openLocalStore({ name: idb.name, indexedDB: idb.indexedDB });
  stores.push(store);
  return store;
}

async function put(store: LocalStore, key: string, value: unknown): Promise<void> {
  await store.tx(['meta'], 'readwrite', async (t) => {
    await t.objectStore('meta').put(value, key);
  });
}

async function get(store: LocalStore, key: string): Promise<unknown> {
  return store.tx(['meta'], 'readonly', async (t) => t.objectStore('meta').get(key));
}

function userinfo(account = ACCOUNT): Response {
  return new Response(JSON.stringify(account), { status: 200 });
}

async function setup(
  options: {
    store?: LocalStore;
    auth?: { expiresAt?: number; scopes?: string[]; verified?: boolean } | null;
    binding?: { sub: string; email: string } | null;
    respond?: Responder;
    safe?: () => boolean;
    online?: boolean;
    hash?: string;
    redirectResult?: AuthRedirectResult;
    activity?: ActivityTracker;
    clock?: Clock;
  } = {},
): Promise<Setup> {
  const store = options.store ?? (await openStore());
  if (options.auth !== undefined && options.auth !== null) {
    await put(store, AUTH_META_KEY, {
      accessToken: TOKEN,
      expiresAt: options.auth.expiresAt ?? NOW + 3_600_000,
      scopes: options.auth.scopes ?? [DRIVE_SCOPE, 'openid', 'email'],
      verified: options.auth.verified ?? false,
    });
  }
  if (options.binding !== undefined && options.binding !== null) {
    await put(store, 'sync.binding', options.binding);
  }
  let now = NOW;
  let onlineNow = options.online ?? true;
  const onlineListeners = new Set<() => void>();
  const assigned: string[] = [];
  const requests: Request[] = [];
  const diagnostics: string[] = [];
  const flush = vi.fn(() => Promise.resolve());
  const beforeLeave = vi.fn(() => Promise.resolve());
  const respond: Responder = options.respond ?? (() => userinfo());
  const auth = createWebTokenAuth({
    store,
    fetch: async (request) => {
      requests.push(request);
      return respond(request);
    },
    clock: options.clock ?? { now: () => now },
    timers: {
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      clearTimeout: (handle) => {
        clearTimeout(handle as ReturnType<typeof setTimeout>);
      },
    },
    randomBytes: (length) => new Uint8Array(length).map((_, i) => i + 1),
    docStore: { flush },
    nav: {
      href: () => 'http://localhost:5878/',
      hash: () => options.hash ?? '#/notebook/n1?page=p1',
      assign: (url) => {
        assigned.push(url);
      },
      replaceState: () => undefined,
    },
    clientId: 'client-1.apps.googleusercontent.com',
    redirectUri: 'http://localhost:5878/',
    online: {
      online: () => onlineNow,
      subscribe: (listener) => {
        onlineListeners.add(listener);
        return () => onlineListeners.delete(listener);
      },
    },
    visibility: { visible: () => true, subscribe: () => () => undefined },
    idle: createTestIdleGate(true),
    work: () => ({ pendingChanges: 1, pendingFiles: 0, lastSyncAt: null }),
    beforeLeave,
    ...(options.safe !== undefined ? { safeMoment: options.safe } : {}),
    ...(options.redirectResult !== undefined ? { redirectResult: options.redirectResult } : {}),
    ...(options.activity !== undefined ? { activity: options.activity } : {}),
    onDiagnostic: (id) => diagnostics.push(id),
  });
  auths.push(auth);
  await auth.whenReady();
  return {
    auth,
    store,
    assigned,
    requests,
    diagnostics,
    flush,
    beforeLeave,
    setNow: (value) => {
      now = value;
    },
    setOnline: (value) => {
      onlineNow = value;
      for (const listener of [...onlineListeners]) listener();
    },
  };
}

function params(url: string | undefined): URLSearchParams {
  expect(url).toBeDefined();
  const parsed = new URL(url ?? '');
  expect(`${parsed.origin}${parsed.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
  return parsed.searchParams;
}

describe('buildAuthorizeUrl / helpers', () => {
  it('builds the ADR-0004 §13.1 URL', () => {
    const p = params(
      buildAuthorizeUrl({ clientId: 'c', redirectUri: 'http://localhost:5878/', state: 's' }),
    );
    expect(Object.fromEntries(p)).toEqual({
      client_id: 'c',
      redirect_uri: 'http://localhost:5878/',
      response_type: 'token',
      scope: `${DRIVE_SCOPE} openid email`,
      include_granted_scopes: 'true',
      state: 's',
    });
  });

  it('creates a 128-bit base64url state and refuses short randomness', () => {
    const state = createAuthState((n) => new Uint8Array(n).fill(255));
    expect(state).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(() => createAuthState(() => new Uint8Array(4))).toThrow();
  });

  it('reads userinfo defensively', () => {
    expect(readUserinfo({ sub: 's', email: 'e' })).toEqual({ sub: 's', email: 'e' });
    expect(readUserinfo({ sub: '', email: 'e' })).toBeNull();
    expect(readUserinfo(null)).toBeNull();
  });

  it('revokes with the token in a form body only and ignores failures', async () => {
    const seen: Request[] = [];
    const status = await revokeToken(
      (request) => {
        seen.push(request);
        return Promise.resolve(new Response('', { status: 200 }));
      },
      { setTimeout: (cb, ms) => setTimeout(cb, ms), clearTimeout: () => undefined },
      TOKEN,
    );
    expect(status).toBe(200);
    const request = seen[0];
    expect(request?.url).toBe(GOOGLE_REVOKE_URL);
    expect(request?.method).toBe('POST');
    expect(request?.headers.get('Content-Type')).toBe('application/x-www-form-urlencoded');
    expect(await request?.text()).toBe(`token=${encodeURIComponent(TOKEN)}`);
    const failed = await revokeToken(
      () => Promise.reject(new TypeError('Failed to fetch')),
      { setTimeout: (cb, ms) => setTimeout(cb, ms), clearTimeout: () => undefined },
      TOKEN,
    );
    expect(failed).toBeNull();
  });
});

describe('createWebTokenAuth: state on load', () => {
  it('is signedOut with no stored token', async () => {
    const { auth, requests } = await setup();
    expect(auth.state()).toEqual({ status: 'signedOut', account: null });
    expect(requests).toEqual([]);
  });

  it('is verified for a verified, unexpired token and re-verifies on render', async () => {
    const { auth, requests } = await setup({ auth: { verified: true }, binding: ACCOUNT });
    expect(auth.state()).toEqual({ status: 'verified', account: ACCOUNT });
    await auth.verify();
    expect(requests[0]?.url).toBe(GOOGLE_USERINFO_URL);
    expect(requests[0]?.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
  });

  it('is reconnect for an expired token', async () => {
    const { auth, requests } = await setup({
      auth: { verified: true, expiresAt: NOW - 1 },
      binding: ACCOUNT,
    });
    expect(auth.state()).toEqual({ status: 'reconnect', account: ACCOUNT });
    await expect(auth.getAccessToken()).resolves.toBeNull();
    expect(requests).toEqual([]);
  });
});

describe('createWebTokenAuth: verify()', () => {
  it('binds an unbound install and marks the token verified', async () => {
    const { auth, store } = await setup({ auth: {} });
    await expect(auth.verify()).resolves.toBe('verified');
    expect(auth.state()).toEqual({ status: 'verified', account: ACCOUNT });
    expect(await get(store, 'sync.binding')).toEqual(ACCOUNT);
    expect(await get(store, AUTH_META_KEY)).toMatchObject({ verified: true });
    await expect(auth.getAccessToken()).resolves.toBe(TOKEN);
  });

  it('verifies a matching binding and keeps its root', async () => {
    const { auth, store } = await setup({
      auth: {},
      binding: { ...ACCOUNT, rootId: 'root-1' } as typeof ACCOUNT,
    });
    await expect(auth.verify()).resolves.toBe('verified');
    expect(await get(store, 'sync.binding')).toEqual({ ...ACCOUNT, rootId: 'root-1' });
  });

  it('keeps a different account unverified until confirmAccount()', async () => {
    const other = { sub: 'sub-2', email: 'b@example.com' };
    const { auth, store } = await setup({ auth: {}, binding: other });
    await expect(auth.verify()).resolves.toBe('mismatch');
    expect(auth.state()).toEqual({ status: 'unverified', account: ACCOUNT });
    expect(auth.problem()).toBe('mismatch');
    await expect(auth.getAccessToken()).resolves.toBeNull();
    expect(await get(store, 'sync.binding')).toEqual(other);
    await expect(auth.confirmAccount()).resolves.toBe(true);
    expect(auth.state()).toEqual({ status: 'verified', account: ACCOUNT });
    expect(auth.problem()).toBeNull();
    expect(await get(store, AUTH_META_KEY)).toMatchObject({ verified: false });
    await expect(auth.confirmAccount()).resolves.toBe(false);
  });

  it('persists verified only once the binding names the confirmed account (B11w-fix ruling 3)', async () => {
    const other = { sub: 'sub-2', email: 'b@example.com' };
    const s = await setup({ auth: {}, binding: other });
    await expect(s.auth.verify()).resolves.toBe('mismatch');
    // The S7 prompt is still open: nothing is confirmed, so nothing is stored.
    await expect(s.auth.persistVerified()).resolves.toBe(false);
    await expect(s.auth.confirmAccount()).resolves.toBe(true);
    // Before the rebind the binding still names the old account: a crash or a reload here shows S7 again.
    await expect(s.auth.persistVerified()).resolves.toBe(false);
    expect(await get(s.store, AUTH_META_KEY)).toMatchObject({ verified: false });
    const crashed = await setup({ store: s.store });
    await expect(crashed.auth.verify()).resolves.toBe('mismatch');
    crashed.auth.dispose();

    // `resolve('adoptAccount')` rebinds the install to the confirmed account; now the merge is kept.
    await put(s.store, 'sync.binding', ACCOUNT);
    await expect(s.auth.persistVerified()).resolves.toBe(true);
    expect(await get(s.store, AUTH_META_KEY)).toMatchObject({ accessToken: TOKEN, verified: true });
    const reloaded = await setup({ store: s.store, online: false });
    expect(reloaded.auth.state()).toEqual({ status: 'verified', account: ACCOUNT });
    expect(reloaded.auth.problem()).toBeNull();
    await expect(reloaded.auth.verify()).resolves.toBe('offline');
    await expect(reloaded.auth.getAccessToken()).resolves.toBe(TOKEN);
  });

  it('persists nothing once disposed, and never rejects when the store fails', async () => {
    const other = { sub: 'sub-2', email: 'b@example.com' };
    const confirmedAndRebound = async (): Promise<Setup> => {
      const s = await setup({ auth: {}, binding: other });
      await s.auth.verify();
      await s.auth.confirmAccount();
      await put(s.store, 'sync.binding', ACCOUNT);
      return s;
    };
    const disposed = await confirmedAndRebound();
    disposed.auth.dispose();
    await expect(disposed.auth.persistVerified()).resolves.toBe(false);
    expect(await get(disposed.store, AUTH_META_KEY)).toMatchObject({ verified: false });

    const failing = await confirmedAndRebound();
    failing.store.close();
    await expect(failing.auth.persistVerified()).resolves.toBe(false);
    expect(failing.diagnostics).toContain('auth.persistVerifiedFailed');
  });

  it('reports missingPermission without the drive.file grant', async () => {
    const { auth } = await setup({ auth: { scopes: ['openid', 'email'] } });
    await expect(auth.verify()).resolves.toBe('missingPermission');
    expect(auth.problem()).toBe('missingPermission');
    expect(auth.state().status).toBe('unverified');
    await expect(auth.getAccessToken()).resolves.toBeNull();
  });

  it('is offline when offline, on network errors and on server errors; verifies on online', async () => {
    let mode: 'down' | 'error' | 'ok' = 'down';
    const s = await setup({
      auth: {},
      online: false,
      respond: () => {
        if (mode === 'down') throw new TypeError('Failed to fetch');
        return mode === 'error' ? new Response('', { status: 503 }) : userinfo();
      },
    });
    await expect(s.auth.verify()).resolves.toBe('offline');
    expect(s.requests).toEqual([]);
    s.setOnline(true);
    await expect(s.auth.verify()).resolves.toBe('offline');
    mode = 'error';
    await expect(s.auth.verify()).resolves.toBe('offline');
    expect(s.auth.state().status).toBe('unverified');
    mode = 'ok';
    s.setOnline(false);
    s.setOnline(true);
    await vi.waitFor(() => {
      expect(s.auth.state().status).toBe('verified');
    });
  });

  it('is invalid and reconnect on 401', async () => {
    const { auth, diagnostics } = await setup({
      auth: { verified: true },
      binding: ACCOUNT,
      respond: () => new Response('', { status: 401 }),
    });
    await expect(auth.verify()).resolves.toBe('invalid');
    expect(auth.state()).toEqual({ status: 'reconnect', account: ACCOUNT });
    await expect(auth.getAccessToken()).resolves.toBeNull();
    expect(diagnostics.join(' ')).not.toContain(TOKEN);
  });

  it('is invalid for an expired token and for a malformed body is offline', async () => {
    const s = await setup({ auth: {}, respond: () => new Response('not json', { status: 200 }) });
    await expect(s.auth.verify()).resolves.toBe('offline');
    s.setNow(NOW + 4_000_000);
    await expect(s.auth.verify()).resolves.toBe('invalid');
    expect(s.auth.state().status).toBe('reconnect');
  });
});

describe('createWebTokenAuth: getAccessToken()', () => {
  it('returns the token only when verified and unexpired', async () => {
    const s = await setup({ auth: { verified: true }, binding: ACCOUNT });
    await expect(s.auth.getAccessToken()).resolves.toBe(TOKEN);
    s.setNow(NOW + 3_600_000);
    await expect(s.auth.getAccessToken()).resolves.toBeNull();
    expect(s.assigned).toEqual([]);
  });

  it('picks up a token renewed by another tab', async () => {
    const s = await setup({ auth: { verified: true }, binding: ACCOUNT });
    s.setNow(NOW + 3_600_000);
    await put(s.store, AUTH_META_KEY, {
      accessToken: 'ya29.fresh',
      expiresAt: NOW + 7_200_000,
      scopes: [DRIVE_SCOPE],
      verified: true,
    });
    await expect(s.auth.getAccessToken()).resolves.toBe('ya29.fresh');
  });
});

describe('createWebTokenAuth: signIn()', () => {
  it('flushes, stores pending and redirects with select_account on first sign-in', async () => {
    const s = await setup();
    await s.auth.signIn();
    expect(s.flush).toHaveBeenCalledTimes(1);
    expect(s.beforeLeave).toHaveBeenCalledTimes(1);
    const p = params(s.assigned[0]);
    expect(p.get('client_id')).toBe('client-1.apps.googleusercontent.com');
    expect(p.get('redirect_uri')).toBe('http://localhost:5878/');
    expect(p.get('response_type')).toBe('token');
    expect(p.get('scope')).toBe(`${DRIVE_SCOPE} openid email`);
    expect(p.get('include_granted_scopes')).toBe('true');
    expect(p.get('prompt')).toBe('select_account');
    expect(p.has('login_hint')).toBe(false);
    const record = await loadAuthRedirectRecord(s.store);
    expect(record.pending).toEqual({
      state: p.get('state'),
      createdAt: NOW,
      returnRoute: '#/notebook/n1?page=p1',
      mode: 'interactive',
    });
  });

  it('sends login_hint for a known account and falls back to #/ for a non-route hash', async () => {
    const s = await setup({
      auth: { verified: true, expiresAt: NOW - 1 },
      binding: ACCOUNT,
      hash: '#junk',
    });
    await s.auth.signIn();
    const p = params(s.assigned[0]);
    expect(p.get('login_hint')).toBe(ACCOUNT.email);
    expect(p.has('prompt')).toBe(false);
    expect((await loadAuthRedirectRecord(s.store)).pending?.returnRoute).toBe('#/');
  });

  it('never redirects when the flush fails', async () => {
    const s = await setup();
    s.flush.mockRejectedValueOnce(new Error('disk'));
    await expect(s.auth.signIn()).rejects.toThrow('disk');
    expect(s.assigned).toEqual([]);
  });
});

describe('createWebTokenAuth: renewSilently()', () => {
  it('is unavailable and reconnect when the moment is not safe', async () => {
    const s = await setup({ auth: { verified: true }, binding: ACCOUNT, safe: () => false });
    await expect(s.auth.renewSilently()).resolves.toBe('unavailable');
    expect(s.auth.state().status).toBe('reconnect');
    expect(s.assigned).toEqual([]);
  });

  it('navigates with prompt=none at a safe moment, once per 30 min across reloads', async () => {
    const store = await openStore();
    const s = await setup({ store, auth: { verified: true }, binding: ACCOUNT, safe: () => true });
    await expect(s.auth.renewSilently()).resolves.toBe('navigating');
    expect(s.flush).toHaveBeenCalled();
    const p = params(s.assigned[0]);
    expect(p.get('prompt')).toBe('none');
    expect(p.get('login_hint')).toBe(ACCOUNT.email);
    const record = await loadAuthRedirectRecord(store);
    expect(record.pending).toMatchObject({ mode: 'silent', resume: 'sync', createdAt: NOW });
    expect(record.lastSilentAt).toBe(NOW);
    await expect(s.auth.renewSilently()).resolves.toBe('unavailable');

    s.auth.dispose();
    const reloaded = await setup({ store, safe: () => true });
    reloaded.setNow(NOW + SILENT_RENEWAL_BUDGET_MS - 1);
    await expect(reloaded.auth.renewSilently()).resolves.toBe('unavailable');
    reloaded.setNow(NOW + SILENT_RENEWAL_BUDGET_MS);
    await put(store, AUTH_META_KEY, {
      accessToken: TOKEN,
      expiresAt: NOW + 2 * SILENT_RENEWAL_BUDGET_MS,
      scopes: [DRIVE_SCOPE],
      verified: true,
    });
    await reloaded.auth.reload();
    await expect(reloaded.auth.renewSilently()).resolves.toBe('navigating');
  });

  it('is unavailable offline and when signed out', async () => {
    const offline = await setup({
      auth: { verified: true },
      binding: ACCOUNT,
      safe: () => true,
      online: false,
    });
    await expect(offline.auth.renewSilently()).resolves.toBe('unavailable');
    const signedOut = await setup({ safe: () => true });
    await expect(signedOut.auth.renewSilently()).resolves.toBe('unavailable');
  });

  it('returns renewed when another tab already stored a fresh token', async () => {
    const s = await setup({ auth: { verified: true }, binding: ACCOUNT, safe: () => true });
    await put(s.store, AUTH_META_KEY, {
      accessToken: 'ya29.other-tab',
      expiresAt: NOW + 7_200_000,
      scopes: [DRIVE_SCOPE],
      verified: true,
    });
    await expect(s.auth.renewSilently()).resolves.toBe('renewed');
    expect(s.assigned).toEqual([]);
  });

  it('prepares one redirect when the engine and the scheduler ask at once', async () => {
    const s = await setup({ auth: { verified: true }, binding: ACCOUNT, safe: () => true });
    const [a, b] = await Promise.all([s.auth.renewSilently(), s.auth.renewSilently()]);
    expect([a, b]).toEqual(['navigating', 'navigating']);
    expect(s.assigned).toHaveLength(1);
    expect(s.flush).toHaveBeenCalledTimes(1);
  });

  it.each(['login_required', 'interaction_required', 'consent_required'] as const)(
    'keeps the stored token in reconnect after a silent attempt returned %s',
    async (outcome) => {
      const s = await setup({
        auth: { verified: true },
        binding: ACCOUNT,
        redirectResult: { handled: true, outcome, mode: 'silent' },
      });
      expect(s.auth.state()).toEqual({ status: 'reconnect', account: ACCOUNT });
      await expect(s.auth.verify()).resolves.toBe('invalid');
      await expect(s.auth.getAccessToken()).resolves.toBeNull();
      expect(s.requests).toEqual([]);

      // A new token (another tab signed in) is verified as usual.
      await put(s.store, AUTH_META_KEY, {
        accessToken: 'ya29.new',
        expiresAt: NOW + 3_600_000,
        scopes: [DRIVE_SCOPE],
        verified: false,
      });
      await s.auth.reload();
      await expect(s.auth.verify()).resolves.toBe('verified');
      await expect(s.auth.getAccessToken()).resolves.toBe('ya29.new');
    },
  );

  it('ignores interactive outcomes and access_denied when choosing the state', async () => {
    const denied = await setup({
      auth: { verified: true },
      binding: ACCOUNT,
      redirectResult: { handled: true, outcome: 'access_denied', mode: 'interactive' },
    });
    await denied.auth.verify();
    expect(denied.auth.state().status).toBe('verified');
    const stale = await setup({
      auth: { verified: true },
      binding: ACCOUNT,
      redirectResult: { handled: true, outcome: 'invalidState', mode: null },
    });
    await stale.auth.verify();
    expect(stale.auth.state().status).toBe('verified');
  });
});

describe('createWebTokenAuth: renewSilently() asks again before it navigates (B11w-fix ruling 2)', () => {
  /** An older silent round trip, outside the 30-min budget: an aborted attempt must restore it. */
  const OLD_ATTEMPT = NOW - 2 * SILENT_RENEWAL_BUDGET_MS;
  const trackers: ActivityTracker[] = [];

  afterEach(() => {
    for (const tracker of trackers.splice(0)) tracker.dispose();
  });

  interface Gate {
    readonly reached: Promise<void>;
    release(): void;
  }

  interface IdleSetup extends Setup {
    readonly idle: ReturnType<typeof createTestIdleGate>;
    readonly clock: ReturnType<typeof createFakeClock>;
  }

  function gate(): { promise: Promise<void>; resolve: () => void } {
    let resolve = (): void => undefined;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  /** Holds the next `docStore.flush()` open. */
  function holdFlush(s: Setup): Gate {
    const open = gate();
    const reached = gate();
    s.flush.mockImplementationOnce(() => {
      reached.resolve();
      return open.promise;
    });
    return { reached: reached.promise, release: open.resolve };
  }

  /** Holds the next `storePendingRedirect()` open once its record is written. */
  function holdStore(): Gate {
    const open = gate();
    const reached = gate();
    redirectHold.next = { gate: open.promise, reached: reached.resolve };
    return { reached: reached.promise, release: open.resolve };
  }

  /** The real rule: a cold start, idle, the token in its last 5 minutes, work waiting. */
  async function idleSetup(): Promise<IdleSetup> {
    const clock = createFakeClock(NOW, 0);
    const idle = createTestIdleGate(true);
    const tracker = createActivityTracker({ clock, idle, visibility: createFakeVisibility(true) });
    trackers.push(tracker);
    const store = await openStore();
    await put(store, AUTH_REDIRECT_KEY, { pending: null, lastSilentAt: OLD_ATTEMPT });
    const s = await setup({
      store,
      auth: { verified: true, expiresAt: NOW + 4 * 60_000 },
      binding: ACCOUNT,
      activity: tracker,
      clock,
    });
    return { ...s, idle, clock };
  }

  const changes: Record<
    'busy' | 'offline' | 'signedOut' | 'disposed',
    (s: IdleSetup) => Promise<void>
  > = {
    busy: (s) => {
      s.idle.setIdle(false);
      return Promise.resolve();
    },
    offline: (s) => {
      s.setOnline(false);
      return Promise.resolve();
    },
    signedOut: (s) => s.auth.signOut(),
    disposed: (s) => {
      s.auth.dispose();
      return Promise.resolve();
    },
  };

  it.each([
    ['flush', 'busy'],
    ['flush', 'offline'],
    ['flush', 'signedOut'],
    ['flush', 'disposed'],
    ['storePendingRedirect', 'busy'],
    ['storePendingRedirect', 'offline'],
    ['storePendingRedirect', 'signedOut'],
    ['storePendingRedirect', 'disposed'],
  ] as const)(
    '%s held, then %s: no navigation, no pending redirect, the budget kept',
    async (wait, change) => {
      const s = await idleSetup();
      const held = wait === 'flush' ? holdFlush(s) : holdStore();
      const renewing = s.auth.renewSilently();
      await held.reached;
      await changes[change](s);
      held.release();
      await expect(renewing).resolves.toBe('unavailable');
      expect(s.assigned).toEqual([]);
      expect(await loadAuthRedirectRecord(s.store)).toEqual({
        pending: null,
        lastSilentAt: OLD_ATTEMPT,
      });
      expect(s.diagnostics).toContain('auth.renewAborted');
      if (change === 'busy' || change === 'offline') {
        // "Not now" only: the token stays usable, and no Reconnect chip appears while the user writes.
        expect(s.auth.state()).toEqual({ status: 'verified', account: ACCOUNT });
        expect(s.auth.renewal().lastSilentAt).toBe(OLD_ATTEMPT);
      }
    },
  );

  it('still navigates exactly once when the moment stays safe through both waits', async () => {
    const s = await idleSetup();
    const flush = holdFlush(s);
    const stored = holdStore();
    const renewing = s.auth.renewSilently();
    await flush.reached;
    flush.release();
    await stored.reached;
    expect(s.assigned).toEqual([]);
    stored.release();
    await expect(renewing).resolves.toBe('navigating');
    expect(s.assigned).toHaveLength(1);
    const p = params(s.assigned[0]);
    expect(p.get('prompt')).toBe('none');
    const record = await loadAuthRedirectRecord(s.store);
    expect(record.pending).toMatchObject({ state: p.get('state'), mode: 'silent' });
    expect(record.lastSilentAt).toBe(NOW);
    expect(s.auth.renewal().lastSilentAt).toBe(NOW);
    expect(s.diagnostics).not.toContain('auth.renewAborted');
  });

  it('renews at the next safe moment after an aborted attempt', async () => {
    const s = await idleSetup();
    const stored = holdStore();
    const renewing = s.auth.renewSilently();
    await stored.reached;
    s.idle.setIdle(false);
    stored.release();
    await expect(renewing).resolves.toBe('unavailable');
    expect(s.assigned).toEqual([]);
    s.idle.setIdle(true);
    s.clock.advance(IDLE_FOR_MS);
    await expect(s.auth.renewSilently()).resolves.toBe('navigating');
    expect(s.assigned).toHaveLength(1);
    expect((await loadAuthRedirectRecord(s.store)).lastSilentAt).toBe(NOW + IDLE_FOR_MS);
  });

  it('keeps the budget spent when the withdraw fails (the safe side)', async () => {
    const s = await idleSetup();
    redirectHold.failWithdraw = true;
    const stored = holdStore();
    const renewing = s.auth.renewSilently();
    await stored.reached;
    s.idle.setIdle(false);
    stored.release();
    await expect(renewing).resolves.toBe('unavailable');
    expect(s.assigned).toEqual([]);
    expect(s.diagnostics).toContain('auth.withdrawFailed');
    expect((await loadAuthRedirectRecord(s.store)).lastSilentAt).toBe(NOW);
    expect(s.auth.renewal().lastSilentAt).toBe(NOW);
  });
});

describe('createWebTokenAuth: renewal inputs and the shared tracker', () => {
  it('reports expiry, the last attempt and a failed silent answer, never a token', async () => {
    const healthy = await setup({ auth: { verified: true }, binding: ACCOUNT });
    expect(healthy.auth.renewal()).toEqual({
      expiresAt: NOW + 3_600_000,
      lastSilentAt: null,
      silentFailed: false,
    });
    const failed = await setup({
      auth: { verified: true },
      binding: ACCOUNT,
      redirectResult: { handled: true, outcome: 'login_required', mode: 'silent' },
    });
    expect(failed.auth.renewal()).toEqual({
      expiresAt: NOW + 3_600_000,
      lastSilentAt: null,
      silentFailed: true,
    });
    const signedOut = await setup();
    expect(signedOut.auth.renewal()).toEqual({
      expiresAt: null,
      lastSilentAt: null,
      silentFailed: false,
    });
  });

  it("never retries silently once Google asked for the user, but adopts another tab's token", async () => {
    const s = await setup({
      auth: { verified: true },
      binding: ACCOUNT,
      safe: () => true,
      redirectResult: { handled: true, outcome: 'interaction_required', mode: 'silent' },
    });
    await expect(s.auth.renewSilently()).resolves.toBe('unavailable');
    expect(s.auth.state()).toEqual({ status: 'reconnect', account: ACCOUNT });
    expect(s.assigned).toEqual([]);
    expect(s.flush).not.toHaveBeenCalled();
    await put(s.store, AUTH_META_KEY, {
      accessToken: 'ya29.other-tab',
      expiresAt: NOW + 7_200_000,
      scopes: [DRIVE_SCOPE],
      verified: true,
    });
    await expect(s.auth.renewSilently()).resolves.toBe('renewed');
    expect(s.auth.state()).toEqual({ status: 'verified', account: ACCOUNT });
    expect(s.auth.renewal().silentFailed).toBe(false);
  });

  it('judges the moment with a shared tracker and leaves it running on dispose', async () => {
    const clock = createFakeClock(NOW, 0);
    const idle = createTestIdleGate(false);
    const tracker = createActivityTracker({ clock, idle, visibility: createFakeVisibility(true) });
    const s = await setup({
      auth: { verified: true, expiresAt: NOW + 60_000 },
      binding: ACCOUNT,
      activity: tracker,
      clock,
    });
    await expect(s.auth.renewSilently()).resolves.toBe('unavailable');
    // Busy since the cold start, then idle with no input since: "just visible" holds.
    idle.setIdle(true);
    await expect(s.auth.renewSilently()).resolves.toBe('navigating');
    expect(params(s.assigned[0]).get('prompt')).toBe('none');
    s.auth.dispose();
    const seen = vi.fn();
    tracker.subscribe(seen);
    idle.setIdle(false);
    expect(seen).toHaveBeenCalledTimes(1);
    tracker.dispose();
  });

  it('renews at the safe moment the scheduler finds (scheduler and provider together)', async () => {
    const clock = createFakeClock(NOW, 0);
    const tracker = createActivityTracker({
      clock,
      idle: createTestIdleGate(true),
      visibility: createFakeVisibility(true),
    });
    const s = await setup({ auth: { verified: true }, binding: ACCOUNT, activity: tracker, clock });
    const scheduler = createRenewalScheduler({
      clock,
      timers: createClockTimers(clock),
      online: createFakeOnline(true),
      activity: tracker,
      auth: s.auth,
      work: () => ({ pendingChanges: 1, pendingFiles: 0, lastSyncAt: NOW }),
      subscribeWork: () => () => undefined,
    });
    expect(scheduler.nextCheckAt()).toBe(NOW + 3_600_000 - RENEW_BEFORE_EXPIRY_MS);
    clock.advance(3_600_000 - RENEW_BEFORE_EXPIRY_MS - 1);
    expect(s.assigned).toEqual([]);
    clock.advance(1);
    await vi.waitFor(() => {
      expect(s.assigned).toHaveLength(1);
    });
    expect(params(s.assigned[0]).get('prompt')).toBe('none');
    expect(s.flush).toHaveBeenCalledTimes(1);
    expect((await loadAuthRedirectRecord(s.store)).lastSilentAt).toBe(
      NOW + 3_600_000 - RENEW_BEFORE_EXPIRY_MS,
    );
    scheduler.dispose();
    tracker.dispose();
  });
});

describe('createWebTokenAuth: signOut()', () => {
  it('revokes in the body, deletes meta.auth and keeps binding, rows and notebooks', async () => {
    const store = await openStore();
    await store.tx(['sync', 'docs'], 'readwrite', async (t) => {
      await t.objectStore('sync').put({ docId: 'nb-1' } as never);
      await t.objectStore('docs').put({ docId: 'doc-1' } as never);
    });
    const s = await setup({
      store,
      auth: { verified: true },
      binding: ACCOUNT,
      respond: (request) =>
        request.url === GOOGLE_REVOKE_URL ? new Response('', { status: 200 }) : userinfo(),
    });
    await s.auth.signOut();
    expect(s.auth.state()).toEqual({ status: 'signedOut', account: null });
    const revoke = s.requests.find((r) => r.url.startsWith(GOOGLE_REVOKE_URL));
    expect(revoke?.url).toBe(GOOGLE_REVOKE_URL);
    expect(await revoke?.text()).toBe(`token=${encodeURIComponent(TOKEN)}`);
    expect(await get(store, AUTH_META_KEY)).toBeUndefined();
    expect(await get(store, 'sync.binding')).toEqual(ACCOUNT);
    const rows = await store.tx(['sync', 'docs'], 'readonly', async (t) => [
      await t.objectStore('sync').count(),
      await t.objectStore('docs').count(),
    ]);
    expect(rows).toEqual([1, 1]);
    await expect(s.auth.getAccessToken()).resolves.toBeNull();
    expect(s.diagnostics.join(' ')).not.toContain(TOKEN);
  });

  it('ignores a failing revoke', async () => {
    const s = await setup({
      auth: { verified: true },
      binding: ACCOUNT,
      respond: (request) => {
        if (request.url === GOOGLE_REVOKE_URL) throw new TypeError('CORS');
        return userinfo();
      },
    });
    await expect(s.auth.signOut()).resolves.toBeUndefined();
    expect(await get(s.store, AUTH_META_KEY)).toBeUndefined();
    expect(s.diagnostics).toContain('auth.revokeFailed');
  });

  it('notifies subscribers and stops after dispose', async () => {
    const s = await setup({ auth: {} });
    const listener = vi.fn();
    const off = s.auth.subscribe(listener);
    await s.auth.verify();
    expect(listener).toHaveBeenCalled();
    off();
    expect(await get(s.store, AUTH_REDIRECT_KEY)).toBeUndefined();

    const offline = await setup({ auth: {}, online: false });
    expect(offline.auth.state().status).toBe('unverified');
    const seen = offline.requests.length;
    offline.auth.dispose();
    offline.setOnline(true);
    await Promise.resolve();
    expect(offline.requests.length).toBe(seen);
  });
});
