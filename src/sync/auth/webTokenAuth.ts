import type { Clock } from '@/lib/clock';
import type { AuthMetaRecord, LocalStore } from '@/storage';
import { DRIVE_SCOPE } from '../drive/client';
import { bindAccount, checkBinding, loadBinding, readBinding } from '../engine/binding';
import type { OnlineSource, SyncFetch, SyncTimers, VisibilitySource } from '../engine/types';
import { GOOGLE_AUTHORIZE_URL, GOOGLE_REVOKE_URL, GOOGLE_USERINFO_URL } from './origins';
import {
  AUTH_META_KEY,
  AUTH_REDIRECT_KEY,
  RECONNECT_OUTCOMES,
  isAppRoute,
  readAuthMetaRecord,
  readAuthRedirectRecord,
  storePendingRedirect,
  withdrawPendingRedirect,
  type AuthRedirectMode,
  type AuthRedirectResult,
} from './redirect';
import {
  createActivityTracker,
  isSafeMoment,
  safeMomentInput,
  silentBudgetAllows,
  type ActivityTracker,
  type IdleSource,
  type RenewalInputs,
  type RenewalWork,
} from './renewal';
import type { AuthAccount, AuthProvider, AuthState } from './types';

/**
 * Web sign-in (ADR-0004 §13.1, §15; B11w Deliverable 2): the OAuth token redirect with no Google script. Tokens stay
 * `verified: false` until userinfo, the `drive.file` grant and the account binding pass. Nothing here logs, throws,
 * diagnoses or returns a token, a `state`, a fragment or a userinfo body (only `getAccessToken()` hands out the
 * token, to the Drive client).
 */

export const AUTH_SCOPES = [DRIVE_SCOPE, 'openid', 'email'] as const;
export const USERINFO_TIMEOUT_MS = 15_000;
export const REVOKE_TIMEOUT_MS = 5_000;

export type VerifyOutcome = 'verified' | 'mismatch' | 'missingPermission' | 'offline' | 'invalid';
export type AuthProblem = 'mismatch' | 'missingPermission';

export interface AuthNavigation {
  href(): string;
  /** The current `location.hash` (the app route, with `?page=`). */
  hash(): string;
  /** Top-level navigation (the authorize redirect). */
  assign(url: string): void;
  replaceState(url: string): void;
}

export interface WebTokenAuthDeps {
  readonly store: LocalStore;
  readonly fetch: SyncFetch;
  readonly clock: Clock;
  readonly timers: SyncTimers;
  /** Cryptographically random bytes (`crypto.getRandomValues`); `state` uses 16 (128 bits). */
  readonly randomBytes: (length: number) => Uint8Array;
  readonly docStore: { flush(): Promise<void> };
  readonly nav: AuthNavigation;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly online: OnlineSource;
  readonly visibility: VisibilitySource;
  readonly idle: IdleSource;
  /** Work waiting (engine status); part of the safe-moment rule. */
  readonly work: () => RenewalWork;
  /** Runs before every redirect, after `docStore.flush()` (the app flushes and keeps its camera). */
  readonly beforeLeave: () => Promise<void>;
  /** Overrides the safe-moment rule (the SP1a check page passes `() => true`). */
  readonly safeMoment?: (() => boolean) | undefined;
  /**
   * The activity tracker to read (the app shares one with the renewal scheduler, so both judge the same moment);
   * the caller owns and disposes it. Without it the provider tracks `idle` and `visibility` itself.
   */
  readonly activity?: ActivityTracker | undefined;
  /**
   * Boot step 2's result. A silent attempt that came back `login_required`, `interaction_required` or
   * `consent_required` leaves the stored token in `reconnect` (ADR-0004 §13.1) until a new token arrives.
   */
  readonly redirectResult?: AuthRedirectResult | undefined;
  /** Ids only, never a token or a body. */
  readonly onDiagnostic?: ((id: string) => void) | undefined;
}

export interface WebTokenAuth extends AuthProvider {
  readonly kind: 'web-token';
  /** Resolves once the stored token, binding and redirect record are loaded (never rejects). */
  whenReady(): Promise<void>;
  /** userinfo + `drive.file` + binding check (B11w Deliverable 2); single flight. */
  verify(): Promise<VerifyOutcome>;
  /**
   * Accepts a different account after the S7 dialog, in memory only; the caller then runs `resolve('adoptAccount')`
   * and, once that rebind succeeded, `persistVerified()`.
   */
  confirmAccount(): Promise<boolean>;
  /**
   * Stores `verified: true` for the confirmed account once `sync.binding` names it (B11w-fix ruling 3: after the S7
   * Merge rebind), so a reload offline keeps the merged account. Before the rebind the binding check fails and nothing
   * is stored, so a reload asks again. Never rejects; false when nothing was stored.
   */
  persistVerified(): Promise<boolean>;
  /** The S7/S8 problem found by the last `verify()`, if any. */
  problem(): AuthProblem | null;
  /** Inputs of the renewal scheduler: stored token expiry, the last silent attempt, a failed silent answer. */
  renewal(): RenewalInputs;
  /** Re-reads `meta` (another tab or an e2e hook changed it). */
  reload(): Promise<void>;
  dispose(): void;
}

export interface AuthorizeUrlOptions {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly state: string;
  readonly responseType?: 'token' | 'code';
  readonly prompt?: 'select_account' | 'none' | 'consent';
  readonly loginHint?: string;
  /** Extra parameters (the SP1a page's PKCE `code_challenge`, …). */
  readonly extraParams?: Readonly<Record<string, string>>;
}

/** The ADR-0004 §13.1 authorize URL. */
export function buildAuthorizeUrl(options: AuthorizeUrlOptions): string {
  const params = new URLSearchParams();
  params.set('client_id', options.clientId);
  params.set('redirect_uri', options.redirectUri);
  params.set('response_type', options.responseType ?? 'token');
  params.set('scope', AUTH_SCOPES.join(' '));
  params.set('include_granted_scopes', 'true');
  params.set('state', options.state);
  if (options.prompt !== undefined) {
    params.set('prompt', options.prompt);
  }
  if (options.loginHint !== undefined && options.loginHint.length > 0) {
    params.set('login_hint', options.loginHint);
  }
  for (const [key, value] of Object.entries(options.extraParams ?? {})) {
    params.set(key, value);
  }
  return `${GOOGLE_AUTHORIZE_URL}?${params.toString()}`;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A random 128-bit `state`, base64url. */
export function createAuthState(randomBytes: (length: number) => Uint8Array): string {
  const bytes = randomBytes(16);
  if (bytes.length < 16) {
    throw new Error('auth: randomBytes returned too few bytes');
  }
  return base64UrlEncode(bytes.subarray(0, 16));
}

export function readUserinfo(body: unknown): AuthAccount | null {
  if (typeof body !== 'object' || body === null) {
    return null;
  }
  const { sub, email } = body as Record<string, unknown>;
  if (typeof sub !== 'string' || sub.length === 0 || typeof email !== 'string') {
    return null;
  }
  return { sub, email };
}

/** Revokes a token (best effort): POST with the token in a form body, never in the query. */
export async function revokeToken(
  fetchFn: SyncFetch,
  timers: SyncTimers,
  token: string,
  timeoutMs = REVOKE_TIMEOUT_MS,
): Promise<number | null> {
  const controller = new AbortController();
  const handle = timers.setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetchFn(
      new Request(GOOGLE_REVOKE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }).toString(),
        signal: controller.signal,
      }),
    );
    return response.status;
  } catch {
    return null;
  } finally {
    timers.clearTimeout(handle);
  }
}

interface LoadedMeta {
  readonly auth: AuthMetaRecord | null;
  readonly binding: AuthAccount | null;
  readonly lastSilentAt: number | null;
}

export function createWebTokenAuth(deps: WebTokenAuthDeps): WebTokenAuth {
  const { store, clock, timers, nav, online } = deps;
  const listeners = new Set<() => void>();
  let status: AuthState['status'] = 'signedOut';
  let account: AuthAccount | null = null;
  let current: AuthMetaRecord | null = null;
  let problem: AuthProblem | null = null;
  let candidate: AuthAccount | null = null;
  let lastSilentAt: number | null = null;
  let verifying: Promise<VerifyOutcome> | null = null;
  let renewing: Promise<'renewed' | 'navigating' | 'unavailable'> | null = null;
  let disposed = false;
  const bootRedirect = deps.redirectResult;
  let silentFailureSeen =
    bootRedirect?.handled === true &&
    bootRedirect.mode === 'silent' &&
    RECONNECT_OUTCOMES.includes(bootRedirect.outcome);
  /** The stored token a failed silent attempt left behind: it stays `reconnect` and is never re-verified. */
  let reconnectToken: string | null = null;

  const tracker =
    deps.activity ?? createActivityTracker({ clock, idle: deps.idle, visibility: deps.visibility });
  const ownsTracker = deps.activity === undefined;
  const diagnostic = (id: string): void => {
    try {
      deps.onDiagnostic?.(id);
    } catch {
      // Diagnostics never break sign-in.
    }
  };
  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // One failing listener must not starve the others.
      }
    }
  };
  const setState = (nextStatus: AuthState['status'], nextAccount: AuthAccount | null): void => {
    const sameAccount =
      account === nextAccount ||
      (account !== null &&
        nextAccount !== null &&
        account.sub === nextAccount.sub &&
        account.email === nextAccount.email);
    if (status === nextStatus && sameAccount) {
      return;
    }
    status = nextStatus;
    account = nextAccount;
    notify();
  };
  const expired = (record: AuthMetaRecord): boolean => clock.now() >= record.expiresAt;
  // Functions, not inline checks: `current` and `status` change while a request is awaited (sign-out, another
  // verify), so every check after an `await` must read them afresh.
  const stillCurrent = (token: string): boolean => current?.accessToken === token;
  const isVerified = (): boolean => status === 'verified';
  const currentRecord = (): AuthMetaRecord | null => current;

  const readMeta = (): Promise<LoadedMeta> =>
    store.tx(['meta'], 'readonly', async (t) => {
      const meta = t.objectStore('meta');
      const auth = readAuthMetaRecord(await meta.get(AUTH_META_KEY));
      const binding = readBinding(await meta.get('sync.binding'));
      const redirect = readAuthRedirectRecord(await meta.get(AUTH_REDIRECT_KEY));
      return {
        auth,
        binding: binding === null ? null : { sub: binding.sub, email: binding.email },
        lastSilentAt: redirect.lastSilentAt ?? null,
      };
    });

  const apply = (loaded: LoadedMeta): void => {
    if (silentFailureSeen) {
      silentFailureSeen = false;
      reconnectToken = loaded.auth?.accessToken ?? null;
    }
    current = loaded.auth;
    lastSilentAt = loaded.lastSilentAt;
    if (loaded.auth === null) {
      problem = null;
      candidate = null;
      setState('signedOut', null);
    } else if (loaded.auth.accessToken === reconnectToken) {
      setState('reconnect', account ?? loaded.binding);
    } else if (loaded.auth.verified && loaded.binding !== null) {
      setState(expired(loaded.auth) ? 'reconnect' : 'verified', loaded.binding);
    } else if (expired(loaded.auth)) {
      setState('reconnect', account ?? loaded.binding);
    } else {
      setState('unverified', account);
    }
  };

  const load = async (): Promise<void> => {
    try {
      apply(await readMeta());
    } catch {
      diagnostic('auth.loadFailed');
    }
  };

  const ready = load().then(() => {
    if (
      !disposed &&
      current !== null &&
      !expired(current) &&
      current.accessToken !== reconnectToken
    ) {
      void verify();
    }
  });

  const toReconnect = (): void => {
    if (current !== null) {
      setState('reconnect', account);
    }
  };

  const fetchWithTimeout = async (request: Request, timeoutMs: number): Promise<Response> => {
    const controller = new AbortController();
    const handle = timers.setTimeout(() => {
      controller.abort();
    }, timeoutMs);
    try {
      return await deps.fetch(new Request(request, { signal: controller.signal }));
    } finally {
      timers.clearTimeout(handle);
    }
  };

  const markVerified = async (token: string): Promise<void> => {
    await store.tx(['meta'], 'readwrite', async (t) => {
      const meta = t.objectStore('meta');
      const stored = readAuthMetaRecord(await meta.get(AUTH_META_KEY));
      if (stored !== null && stored.accessToken === token && !stored.verified) {
        await meta.put({ ...stored, verified: true }, AUTH_META_KEY);
      }
    });
  };

  const runVerify = async (): Promise<VerifyOutcome> => {
    await ready;
    const record = current;
    if (record === null) {
      return 'invalid';
    }
    if (expired(record) || record.accessToken === reconnectToken) {
      toReconnect();
      return 'invalid';
    }
    if (!online.online()) {
      return 'offline';
    }
    let response: Response;
    try {
      response = await fetchWithTimeout(
        new Request(GOOGLE_USERINFO_URL, {
          headers: { Authorization: `Bearer ${record.accessToken}` },
        }),
        USERINFO_TIMEOUT_MS,
      );
    } catch {
      diagnostic('auth.verifyNetwork');
      return 'offline';
    }
    if (!stillCurrent(record.accessToken)) {
      return 'invalid';
    }
    if (response.status === 401 || response.status === 403) {
      diagnostic(`auth.verifyStatus.${String(response.status)}`);
      toReconnect();
      return 'invalid';
    }
    if (!response.ok) {
      diagnostic(`auth.verifyStatus.${String(response.status)}`);
      return 'offline';
    }
    let info: AuthAccount | null;
    try {
      info = readUserinfo(await response.json());
    } catch {
      info = null;
    }
    if (info === null) {
      diagnostic('auth.verifyBody');
      return 'offline';
    }
    if (!record.scopes.includes(DRIVE_SCOPE)) {
      problem = 'missingPermission';
      candidate = null;
      setState('unverified', info);
      notify();
      return 'missingPermission';
    }
    const check = await checkBinding(store, info);
    if (!stillCurrent(record.accessToken)) {
      return 'invalid';
    }
    if (check === 'mismatch') {
      problem = 'mismatch';
      candidate = info;
      setState('unverified', info);
      notify();
      return 'mismatch';
    }
    const binding = await loadBinding(store);
    if (binding?.sub !== info.sub || binding.email !== info.email) {
      await bindAccount(store, info);
    }
    await markVerified(record.accessToken);
    if (!stillCurrent(record.accessToken)) {
      return 'invalid';
    }
    current = { ...record, verified: true };
    problem = null;
    candidate = null;
    setState('verified', info);
    return 'verified';
  };

  function verify(): Promise<VerifyOutcome> {
    verifying ??= runVerify()
      .catch((): VerifyOutcome => {
        diagnostic('auth.verifyFailed');
        return 'offline';
      })
      .finally(() => {
        verifying = null;
      });
    return verifying;
  }

  const offOnline = online.subscribe(() => {
    if (
      !disposed &&
      online.online() &&
      current !== null &&
      status === 'unverified' &&
      problem === null
    ) {
      void verify();
    }
  });

  const currentRoute = (): string => {
    const hash = nav.hash();
    return isAppRoute(hash) ? hash : '#/';
  };

  const leave = async (): Promise<void> => {
    await deps.docStore.flush();
    await deps.beforeLeave();
  };

  /**
   * Best effort. When the withdraw fails, the stored `lastSilentAt` still holds this attempt, so memory follows it and
   * the 30-min budget waits (the safe side); the stale `state` expires on its own.
   */
  const withdraw = async (
    mode: AuthRedirectMode,
    state: string,
    previousLastSilentAt: number | undefined,
    attemptAt: number,
  ): Promise<void> => {
    try {
      await withdrawPendingRedirect(store, state, previousLastSilentAt);
    } catch {
      diagnostic('auth.withdrawFailed');
      if (mode === 'silent') {
        lastSilentAt = attemptAt;
      }
    }
  };

  /**
   * Stores the pending redirect, then navigates. `stillWanted` (silent renewal) is asked once more after the store,
   * right before `nav.assign`: when it fails the redirect is withdrawn and nothing navigates (false).
   */
  const redirect = async (
    mode: AuthRedirectMode,
    params: Pick<AuthorizeUrlOptions, 'prompt' | 'loginHint'>,
    stillWanted: () => boolean = () => true,
  ): Promise<boolean> => {
    const state = createAuthState(deps.randomBytes);
    const now = clock.now();
    const previousLastSilentAt = await storePendingRedirect(store, {
      state,
      createdAt: now,
      returnRoute: currentRoute(),
      mode,
      ...(mode === 'silent' ? { resume: 'sync' as const } : {}),
    });
    // Before `lastSilentAt` moves: the default safe-moment rule reads it, and this attempt has not left yet.
    if (!stillWanted()) {
      await withdraw(mode, state, previousLastSilentAt, now);
      return false;
    }
    if (mode === 'silent') {
      lastSilentAt = now;
    }
    nav.assign(
      buildAuthorizeUrl({
        clientId: deps.clientId,
        redirectUri: deps.redirectUri,
        state,
        ...params,
      }),
    );
    return true;
  };

  const defaultSafeMoment = (): boolean =>
    isSafeMoment(
      safeMomentInput({
        now: clock.now(),
        online,
        activity: tracker.snapshot(),
        work: deps.work(),
        expiresAt: current?.expiresAt ?? null,
        lastSilentAt,
      }),
    );

  const runRenew = async (): Promise<'renewed' | 'navigating' | 'unavailable'> => {
    await ready;
    if (status === 'signedOut' || current === null || problem !== null) {
      return 'unavailable';
    }
    try {
      const loaded = await readMeta();
      const fresh = loaded.auth;
      const latest = currentRecord();
      if (latest === null) {
        return 'unavailable';
      }
      if (
        fresh?.verified === true &&
        fresh.accessToken !== latest.accessToken &&
        !expired(fresh) &&
        loaded.binding !== null &&
        loaded.binding.sub === account?.sub
      ) {
        current = fresh;
        setState('verified', loaded.binding);
        return 'renewed';
      }
      lastSilentAt = loaded.lastSilentAt;
    } catch {
      diagnostic('auth.reloadFailed');
    }
    if (currentRecord()?.accessToken === reconnectToken) {
      // Google already answered `login_required`/`interaction_required`/`consent_required` for this token (and no
      // other tab stored a new one): a silent retry would only bounce again, so Reconnect waits for a tap.
      toReconnect();
      return 'unavailable';
    }
    const hint = account?.email ?? null;
    const safe = deps.safeMoment ?? defaultSafeMoment;
    if (
      hint === null ||
      hint.length === 0 ||
      !online.online() ||
      !silentBudgetAllows(clock.now(), lastSilentAt) ||
      !safe()
    ) {
      toReconnect();
      return 'unavailable';
    }
    // B11w-fix ruling 2: the flush, the camera save and the redirect record are awaited, and meanwhile the user may
    // start a stroke, a recording or typing, go offline, sign out or close the app. The moment is asked again after
    // `leave()` and right before `nav.assign`. A failed check only means "not now": the state stays as it was and the
    // scheduler's next safe moment (at least `RENEWAL_RETRY_MS` later) tries again.
    const stillSafe = (): boolean =>
      !disposed &&
      status !== 'signedOut' &&
      current !== null &&
      problem === null &&
      online.online() &&
      safe();
    try {
      await leave();
      if (
        !stillSafe() ||
        !(await redirect('silent', { prompt: 'none', loginHint: hint }, stillSafe))
      ) {
        diagnostic('auth.renewAborted');
        return 'unavailable';
      }
    } catch {
      diagnostic('auth.renewLeaveFailed');
      toReconnect();
      return 'unavailable';
    }
    return 'navigating';
  };

  const auth: WebTokenAuth = {
    kind: 'web-token',
    whenReady: () => ready,
    state: () => ({ status, account }),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async getAccessToken() {
      await ready;
      if (status !== 'verified' || current === null) {
        return null;
      }
      if (!expired(current)) {
        return current.accessToken;
      }
      try {
        const loaded = await readMeta();
        const fresh = loaded.auth;
        if (
          fresh?.verified === true &&
          !expired(fresh) &&
          loaded.binding?.sub === account?.sub &&
          isVerified()
        ) {
          current = fresh;
          return fresh.accessToken;
        }
      } catch {
        diagnostic('auth.reloadFailed');
      }
      return null;
    },
    renewSilently() {
      // Single flight: the engine and the renewal scheduler may ask at once; only one redirect is prepared.
      renewing ??= runRenew().finally(() => {
        renewing = null;
      });
      return renewing;
    },
    async signIn() {
      await ready;
      await leave();
      const hint = status === 'signedOut' ? null : (account?.email ?? null);
      await redirect(
        'interactive',
        hint === null || hint.length === 0 ? { prompt: 'select_account' } : { loginHint: hint },
      );
    },
    async signOut() {
      await ready;
      const record = current;
      current = null;
      problem = null;
      candidate = null;
      setState('signedOut', null);
      // The token leaves storage before the best-effort revoke, so a hanging revoke can never keep it stored.
      await store.tx(['meta'], 'readwrite', async (t) => {
        await t.objectStore('meta').delete(AUTH_META_KEY);
      });
      if (record !== null) {
        const revoked = await revokeToken(deps.fetch, timers, record.accessToken);
        diagnostic(revoked === null ? 'auth.revokeFailed' : `auth.revokeStatus.${String(revoked)}`);
      }
    },
    verify,
    confirmAccount() {
      if (problem !== 'mismatch' || candidate === null || current === null || expired(current)) {
        return Promise.resolve(false);
      }
      const next = candidate;
      problem = null;
      candidate = null;
      // Verified in memory only: `meta.auth` becomes `verified: true` through `persistVerified()` (or the next verify)
      // once `resolve('adoptAccount')` has rebound the install, so a reload before that asks again.
      setState('verified', next);
      return Promise.resolve(true);
    },
    async persistVerified() {
      try {
        await ready;
        const record = current;
        const confirmed = account;
        if (
          disposed ||
          !isVerified() ||
          record === null ||
          confirmed === null ||
          problem !== null
        ) {
          return false;
        }
        // The binding is the proof the rebind happened: until `adoptAccount` wrote it, it names the old account.
        const check = await checkBinding(store, confirmed);
        if (check !== 'match' || !stillCurrent(record.accessToken) || !isVerified()) {
          return false;
        }
        await markVerified(record.accessToken);
        if (!stillCurrent(record.accessToken)) {
          return false;
        }
        current = { ...record, verified: true };
        return true;
      } catch {
        diagnostic('auth.persistVerifiedFailed');
        return false;
      }
    },
    problem: () => problem,
    renewal: () => ({
      expiresAt: current?.expiresAt ?? null,
      lastSilentAt,
      silentFailed: current !== null && current.accessToken === reconnectToken,
    }),
    async reload() {
      await ready;
      await load();
    },
    dispose() {
      disposed = true;
      offOnline();
      if (ownsTracker) {
        tracker.dispose();
      }
      listeners.clear();
    },
  };
  return auth;
}
