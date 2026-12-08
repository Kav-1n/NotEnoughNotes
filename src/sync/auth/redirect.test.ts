import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openLocalStore, type LocalStore } from '@/storage';
import { createIsolatedIdb } from '@/test/data/idb';
import {
  AUTH_META_KEY,
  AUTH_REDIRECT_KEY,
  completeAuthRedirect,
  isAppRoute,
  isAuthRedirectRecord,
  loadAuthRedirectRecord,
  parseAuthFragment,
  PENDING_STATE_MAX_AGE_MS,
  readAuthMetaRecord,
  readAuthRedirectRecord,
  storePendingRedirect,
  withdrawPendingRedirect,
  type AuthRedirectRecord,
} from './redirect';

const NOW = 1_800_000_000_000;
const TOKEN = 'ya29.test-token-value';
const STATE = 'state-abcdefghijklmnop';

interface FakeHistory {
  state: unknown;
  url: string;
  calls: string[];
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
}

function fakeHistory(initial: string): FakeHistory {
  return {
    state: { key: 1 },
    url: initial,
    calls: [],
    replaceState(_data, _unused, url) {
      const next = String(url);
      this.calls.push(next);
      this.url = next;
    },
  };
}

async function meta(store: LocalStore, key: string): Promise<unknown> {
  return store.tx(['meta'], 'readonly', async (t) => t.objectStore('meta').get(key));
}

async function putMeta(store: LocalStore, key: string, value: unknown): Promise<void> {
  await store.tx(['meta'], 'readwrite', async (t) => {
    await t.objectStore('meta').put(value, key);
  });
}

function tokenHash(state = STATE, extra = ''): string {
  return `#access_token=${TOKEN}&token_type=Bearer&expires_in=3599&scope=${encodeURIComponent(
    'https://www.googleapis.com/auth/drive.file openid email',
  )}&state=${state}${extra}`;
}

describe('parseAuthFragment / isAppRoute', () => {
  it('parses a token response', () => {
    const parsed = parseAuthFragment(tokenHash());
    expect(parsed).toEqual({
      kind: 'token',
      accessToken: TOKEN,
      expiresIn: 3599,
      scopes: ['https://www.googleapis.com/auth/drive.file', 'openid', 'email'],
      state: STATE,
    });
  });

  it('parses error responses and ignores app routes', () => {
    expect(parseAuthFragment('#error=access_denied&state=s')).toEqual({
      kind: 'error',
      error: 'access_denied',
      state: 's',
    });
    expect(parseAuthFragment('#/library')).toBeNull();
    expect(parseAuthFragment('#/search?q=error=1')).toBeNull();
    expect(parseAuthFragment('')).toBeNull();
    expect(parseAuthFragment('#/x?access_token=abc')).toEqual({ kind: 'malformed', state: null });
    expect(parseAuthFragment('#access_token=&state=s')).toEqual({ kind: 'malformed', state: 's' });
    expect(parseAuthFragment('#access_token=a&expires_in=-5')).toMatchObject({ expiresIn: null });
  });

  it('accepts only #/ app routes without a second #', () => {
    expect(isAppRoute('#/')).toBe(true);
    expect(isAppRoute('#/notebook/abc?page=p1')).toBe(true);
    expect(isAppRoute('/notebook')).toBe(false);
    expect(isAppRoute('#/a#b')).toBe(false);
    expect(isAppRoute('#/a?access_token=x')).toBe(false);
    expect(isAppRoute('#/a\nb')).toBe(false);
    expect(isAppRoute(`#/${'a'.repeat(5000)}`)).toBe(false);
    expect(isAppRoute(42)).toBe(false);
  });

  it('isAppRoute accepts only strings starting with #/ (property)', () => {
    fc.assert(
      fc.property(fc.string(), (value) => {
        if (isAppRoute(value)) {
          expect(value.startsWith('#/')).toBe(true);
          expect(value.slice(1)).not.toContain('#');
        }
      }),
    );
  });
});

describe('auth.redirect record guard', () => {
  const valid: AuthRedirectRecord = {
    pending: { state: 's', createdAt: 1, returnRoute: '#/', mode: 'silent', resume: 'sync' },
    lastOutcome: { outcome: 'ok', at: 2 },
    lastSilentAt: 3,
  };

  it('accepts whole valid records', () => {
    expect(isAuthRedirectRecord(valid)).toBe(true);
    expect(isAuthRedirectRecord({ pending: null })).toBe(true);
  });

  it.each([
    null,
    'x',
    [],
    {},
    { pending: { state: '', createdAt: 1, returnRoute: '#/', mode: 'interactive' } },
    { pending: { state: 's', createdAt: 1, returnRoute: '/x', mode: 'interactive' } },
    { pending: { state: 's', createdAt: 1, returnRoute: '#/', mode: 'other' } },
    { pending: { state: 's', createdAt: 1, returnRoute: '#/', mode: 'silent', resume: 'x' } },
    { pending: null, lastOutcome: { outcome: 'nope', at: 1 } },
    { pending: null, lastOutcome: { outcome: 'ok', at: 'x' } },
    { pending: null, lastSilentAt: Number.NaN },
  ])('rejects %j', (raw) => {
    expect(isAuthRedirectRecord(raw)).toBe(false);
  });

  it('salvages the valid parts of a damaged record', () => {
    expect(readAuthRedirectRecord({ pending: 'bad', lastSilentAt: 7 })).toEqual({
      pending: null,
      lastSilentAt: 7,
    });
    expect(readAuthRedirectRecord(undefined)).toEqual({ pending: null });
    expect(
      readAuthMetaRecord({ accessToken: 'a', expiresAt: 1, scopes: [1, 'x'], verified: true }),
    ).toEqual({ accessToken: 'a', expiresAt: 1, scopes: ['x'], verified: true });
    expect(readAuthMetaRecord({ accessToken: '', expiresAt: 1, scopes: [], verified: true })).toBe(
      null,
    );
  });
});

describe('completeAuthRedirect', () => {
  let store: LocalStore;

  beforeEach(async () => {
    const idb = createIsolatedIdb('nen-auth-redirect');
    store = await openLocalStore({ name: idb.name, indexedDB: idb.indexedDB });
  });

  afterEach(() => {
    store.close();
  });

  const pending = (overrides: Partial<{ state: string; createdAt: number; route: string }> = {}) =>
    putMeta(store, AUTH_REDIRECT_KEY, {
      pending: {
        state: overrides.state ?? STATE,
        createdAt: overrides.createdAt ?? NOW - 60_000,
        returnRoute: overrides.route ?? '#/notebook/n1?page=p2',
        mode: 'interactive',
      },
      lastSilentAt: NOW - 5_000,
    });

  const run = (hash: string, history = fakeHistory(`http://localhost/${hash}`)) =>
    completeAuthRedirect(store, { location: { hash }, history, clock: { now: () => NOW } });

  it('takes the fast path without reading IndexedDB', async () => {
    const tx = vi.fn();
    const spyStore = { tx } as unknown as LocalStore;
    const history = fakeHistory('#/library');
    for (const hash of ['', '#/', '#/library', '#/search?q=error=1']) {
      await expect(
        completeAuthRedirect(spyStore, { location: { hash }, history, clock: { now: () => NOW } }),
      ).resolves.toEqual({ handled: false });
    }
    expect(tx).not.toHaveBeenCalled();
    expect(history.calls).toEqual([]);
  });

  it('runs replaceState("#/") before its first await', () => {
    const history = fakeHistory('x');
    const neverStore = { tx: () => new Promise(() => undefined) } as unknown as LocalStore;
    void completeAuthRedirect(neverStore, {
      location: { hash: tokenHash() },
      history,
      clock: { now: () => NOW },
    });
    expect(history.calls).toEqual(['#/']);
  });

  it('stores an unverified token for a matching fresh state and restores the route', async () => {
    await pending();
    const history = fakeHistory('x');
    const result = await run(tokenHash(), history);
    expect(result).toEqual({ handled: true, outcome: 'ok', mode: 'interactive' });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(history.calls).toEqual(['#/', '#/notebook/n1?page=p2']);
    expect(await meta(store, AUTH_META_KEY)).toEqual({
      accessToken: TOKEN,
      expiresAt: NOW + 3599 * 1000,
      scopes: ['https://www.googleapis.com/auth/drive.file', 'openid', 'email'],
      verified: false,
    });
    expect(await meta(store, AUTH_REDIRECT_KEY)).toEqual({
      pending: null,
      lastOutcome: { outcome: 'ok', at: NOW },
      lastSilentAt: NOW - 5_000,
    });
  });

  it('rejects a reused state (single use)', async () => {
    await pending();
    await run(tokenHash());
    await store.tx(['meta'], 'readwrite', async (t) => {
      await t.objectStore('meta').delete(AUTH_META_KEY);
    });
    const second = await run(tokenHash());
    expect(second).toMatchObject({ outcome: 'invalidState', mode: null });
    expect(await meta(store, AUTH_META_KEY)).toBeUndefined();
  });

  it.each([
    ['stale (exactly 10 min)', { createdAt: NOW - PENDING_STATE_MAX_AGE_MS }],
    ['stale (older)', { createdAt: NOW - PENDING_STATE_MAX_AGE_MS - 1 }],
    ['from the future', { createdAt: NOW + 1 }],
    ['mismatched', { state: 'other-state' }],
  ])('rejects a %s state', async (_label, overrides) => {
    await pending(overrides);
    const history = fakeHistory('x');
    const result = await run(tokenHash(), history);
    expect(result).toMatchObject({ handled: true, outcome: 'invalidState' });
    expect(await meta(store, AUTH_META_KEY)).toBeUndefined();
    expect(history.url.includes('access_token')).toBe(false);
    const record = await loadAuthRedirectRecord(store);
    expect(record.pending).toBeNull();
    expect(record.lastSilentAt).toBe(NOW - 5_000);
  });

  it('rejects a response with no state', async () => {
    await pending();
    const result = await run(`#access_token=${TOKEN}&expires_in=10`);
    expect(result).toMatchObject({ outcome: 'invalidState' });
    expect(await meta(store, AUTH_META_KEY)).toBeUndefined();
  });

  it.each([
    ['access_denied', 'access_denied'],
    ['login_required', 'login_required'],
    ['interaction_required', 'interaction_required'],
    ['consent_required', 'consent_required'],
    ['account_selection_required', 'interaction_required'],
    ['server_error', 'failed'],
  ])('records %s as %s and stores no token', async (error, outcome) => {
    await pending();
    const result = await run(`#error=${error}&state=${STATE}`);
    expect(result).toEqual({ handled: true, outcome, mode: 'interactive' });
    expect(await meta(store, AUTH_META_KEY)).toBeUndefined();
    expect(await loadAuthRedirectRecord(store)).toEqual({
      pending: null,
      lastOutcome: { outcome, at: NOW },
      lastSilentAt: NOW - 5_000,
    });
  });

  it('records a malformed token response as failed', async () => {
    await pending();
    await expect(run(`#access_token=&state=${STATE}`)).resolves.toMatchObject({
      outcome: 'failed',
    });
  });

  it('never throws when storage fails, and still scrubs the URL', async () => {
    const failing = { tx: () => Promise.reject(new Error('boom')) } as unknown as LocalStore;
    const history = fakeHistory('x');
    await expect(
      completeAuthRedirect(failing, {
        location: { hash: tokenHash() },
        history,
        clock: { now: () => NOW },
      }),
    ).resolves.toEqual({ handled: true, outcome: 'failed', mode: null });
    expect(history.calls).toEqual(['#/']);
  });

  it('survives a throwing replaceState', async () => {
    await pending();
    const history = {
      state: null,
      replaceState: () => {
        throw new Error('sandboxed');
      },
    };
    await expect(
      completeAuthRedirect(store, {
        location: { hash: tokenHash() },
        history,
        clock: { now: () => NOW },
      }),
    ).resolves.toMatchObject({ outcome: 'ok' });
  });

  it('storePendingRedirect sets lastSilentAt only for silent attempts and keeps lastOutcome', async () => {
    await putMeta(store, AUTH_REDIRECT_KEY, {
      pending: null,
      lastOutcome: { outcome: 'login_required', at: 5 },
      lastSilentAt: 10,
    });
    await storePendingRedirect(store, {
      state: 'a',
      createdAt: 100,
      returnRoute: '#/',
      mode: 'interactive',
    });
    expect(await loadAuthRedirectRecord(store)).toMatchObject({
      lastOutcome: { outcome: 'login_required', at: 5 },
      lastSilentAt: 10,
    });
    await storePendingRedirect(store, {
      state: 'b',
      createdAt: 200,
      returnRoute: '#/',
      mode: 'silent',
      resume: 'sync',
    });
    expect(await loadAuthRedirectRecord(store)).toEqual({
      pending: { state: 'b', createdAt: 200, returnRoute: '#/', mode: 'silent', resume: 'sync' },
      lastOutcome: { outcome: 'login_required', at: 5 },
      lastSilentAt: 200,
    });
  });

  it('storePendingRedirect returns the lastSilentAt it replaced', async () => {
    const silent = { returnRoute: '#/', mode: 'silent', resume: 'sync' } as const;
    await expect(
      storePendingRedirect(store, { ...silent, state: 'a', createdAt: 100 }),
    ).resolves.toBe(undefined);
    await expect(
      storePendingRedirect(store, { ...silent, state: 'b', createdAt: 200 }),
    ).resolves.toBe(100);
  });

  it('withdrawPendingRedirect clears its own pending redirect and gives the silent budget back (B11w-fix ruling 2)', async () => {
    await putMeta(store, AUTH_REDIRECT_KEY, {
      pending: null,
      lastOutcome: { outcome: 'ok', at: 5 },
      lastSilentAt: 10,
    });
    const previous = await storePendingRedirect(store, {
      state: 'a',
      createdAt: 100,
      returnRoute: '#/',
      mode: 'silent',
      resume: 'sync',
    });
    await expect(withdrawPendingRedirect(store, 'a', previous)).resolves.toBe(true);
    expect(await loadAuthRedirectRecord(store)).toEqual({
      pending: null,
      lastOutcome: { outcome: 'ok', at: 5 },
      lastSilentAt: 10,
    });

    // The first silent attempt ever: withdrawn, the budget is untouched again.
    await putMeta(store, AUTH_REDIRECT_KEY, { pending: null });
    const none = await storePendingRedirect(store, {
      state: 'b',
      createdAt: 200,
      returnRoute: '#/',
      mode: 'silent',
      resume: 'sync',
    });
    await withdrawPendingRedirect(store, 'b', none);
    expect(await loadAuthRedirectRecord(store)).toEqual({ pending: null });
  });

  it('withdrawPendingRedirect leaves a newer redirect and an interactive lastSilentAt alone', async () => {
    await storePendingRedirect(store, {
      state: 'mine',
      createdAt: 100,
      returnRoute: '#/',
      mode: 'silent',
      resume: 'sync',
    });
    // Another tab replaced it before the withdraw.
    await storePendingRedirect(store, {
      state: 'theirs',
      createdAt: 150,
      returnRoute: '#/',
      mode: 'silent',
      resume: 'sync',
    });
    await expect(withdrawPendingRedirect(store, 'mine', undefined)).resolves.toBe(false);
    expect(await loadAuthRedirectRecord(store)).toMatchObject({
      pending: { state: 'theirs' },
      lastSilentAt: 150,
    });

    await storePendingRedirect(store, {
      state: 'tap',
      createdAt: 300,
      returnRoute: '#/',
      mode: 'interactive',
    });
    await expect(withdrawPendingRedirect(store, 'tap', 1)).resolves.toBe(true);
    expect(await loadAuthRedirectRecord(store)).toEqual({ pending: null, lastSilentAt: 150 });
  });

  it('never throws, always leaves a token-free URL, and stores a token only for a fresh matching state (property)', async () => {
    const fragmentArb = fc.oneof(
      fc.string(),
      fc
        .record({
          token: fc.string({ minLength: 1 }),
          state: fc.oneof(fc.constant(STATE), fc.string()),
          expires: fc.oneof(fc.integer(), fc.string()),
          error: fc.option(fc.constantFrom('access_denied', 'login_required', 'x'), { nil: null }),
        })
        .map(({ token, state, expires, error }) => {
          const params = new URLSearchParams();
          if (error !== null) params.set('error', error);
          params.set('access_token', token);
          params.set('expires_in', String(expires));
          params.set('state', state);
          return `#${params.toString()}`;
        }),
    );
    const recordArb = fc.oneof(
      fc.anything(),
      fc.record({
        pending: fc.option(
          fc.record({
            state: fc.oneof(fc.constant(STATE), fc.string()),
            createdAt: fc.integer({ min: NOW - 2 * PENDING_STATE_MAX_AGE_MS, max: NOW + 1000 }),
            returnRoute: fc.oneof(fc.constant('#/n'), fc.string()),
            mode: fc.constantFrom('interactive', 'silent'),
          }),
          { nil: null },
        ),
        lastSilentAt: fc.option(fc.integer(), { nil: undefined }),
      }),
    );
    await fc.assert(
      fc.asyncProperty(fragmentArb, recordArb, async (hash, record) => {
        await store.tx(['meta'], 'readwrite', async (t) => {
          await t.objectStore('meta').delete(AUTH_META_KEY);
          await t.objectStore('meta').put(record, AUTH_REDIRECT_KEY);
        });
        const history = fakeHistory(`http://localhost/${hash}`);
        const result = await completeAuthRedirect(store, {
          location: { hash },
          history,
          clock: { now: () => NOW },
        });
        const stored = await meta(store, AUTH_META_KEY);
        if (hash.includes('access_token=')) {
          expect(history.url).not.toContain('access_token');
          expect(result.handled).toBe(true);
        }
        if (stored !== undefined) {
          const parsed = parseAuthFragment(hash);
          const before = readAuthRedirectRecord(record).pending;
          expect(parsed?.kind).toBe('token');
          expect(before).not.toBeNull();
          expect(parsed?.state).toBe(before?.state);
          expect(NOW - (before?.createdAt ?? 0)).toBeLessThan(PENDING_STATE_MAX_AGE_MS);
          expect(result).toMatchObject({ outcome: 'ok' });
        }
        expect(JSON.stringify(result)).not.toMatch(/access_token|ya29/);
      }),
      { numRuns: 60 },
    );
  });
});
