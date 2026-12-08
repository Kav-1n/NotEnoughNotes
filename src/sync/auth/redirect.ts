import type { Clock } from '@/lib/clock';
import type { AuthMetaRecord, LocalStore, LocalTx } from '@/storage';

/**
 * Boot step 2 (ARCH §5, §6.8; ADR-0004 §13.1, B11w Deliverable 1): completes the OAuth token redirect before the
 * router starts. Purely local: it never touches the network. The token fragment leaves the URL before the first
 * await, a token is stored only for a matching, fresh, single-use `state`, and nothing here logs, throws or returns
 * a token, a `state` or the fragment.
 */

/** Device-only meta key (ADR-0004 §5 as amended); only this module writes it. */
export const AUTH_REDIRECT_KEY = 'auth.redirect';
/** B2's `meta.auth` record (`AuthMetaRecord`). */
export const AUTH_META_KEY = 'auth';
/** A pending `state` is single use and valid for less than 10 minutes (ADR-0004 §13.1). */
export const PENDING_STATE_MAX_AGE_MS = 10 * 60 * 1000;
/** Used only when Google omits `expires_in` (it normally sends 3599). */
export const DEFAULT_TOKEN_LIFETIME_S = 3600;

const MAX_ROUTE_LENGTH = 4096;

export type AuthRedirectMode = 'interactive' | 'silent';

/** Google error codes recorded as they are; any other error code is recorded as `failed`. */
export const AUTH_ERROR_OUTCOMES = [
  'access_denied',
  'login_required',
  'interaction_required',
  'consent_required',
] as const;
export type AuthErrorOutcome = (typeof AUTH_ERROR_OUTCOMES)[number];

/** `ok`: a token was stored; `invalidState`: bad, stale or reused `state`; `failed`: anything else. */
export type AuthRedirectOutcome = 'ok' | AuthErrorOutcome | 'invalidState' | 'failed';

const OUTCOMES: readonly string[] = ['ok', ...AUTH_ERROR_OUTCOMES, 'invalidState', 'failed'];

/** Outcomes after which the provider needs an interactive sign-in (§13.1: status Reconnect). */
export const RECONNECT_OUTCOMES: readonly AuthRedirectOutcome[] = [
  'login_required',
  'interaction_required',
  'consent_required',
];

export interface PendingAuthRedirect {
  readonly state: string;
  readonly createdAt: number;
  /** A `#/…` app route (validated with `isAppRoute`) to restore after the round trip. */
  readonly returnRoute: string;
  readonly mode: AuthRedirectMode;
  /** Set by silent renewal: sync resumes once the renewed token is verified. */
  readonly resume?: 'sync' | undefined;
}

export interface AuthRedirectLastOutcome {
  readonly outcome: AuthRedirectOutcome;
  readonly at: number;
}

/** The whole `auth.redirect` record; always read and written as one value. */
export interface AuthRedirectRecord {
  readonly pending: PendingAuthRedirect | null;
  readonly lastOutcome?: AuthRedirectLastOutcome | undefined;
  /** Wall-clock time of the last silent attempt; survives reloads and outcomes (30-min budget). */
  readonly lastSilentAt?: number | undefined;
}

export type AuthFragment =
  | {
      readonly kind: 'token';
      readonly accessToken: string;
      readonly expiresIn: number | null;
      readonly scopes: readonly string[];
      readonly state: string | null;
    }
  | { readonly kind: 'error'; readonly error: string; readonly state: string | null }
  | { readonly kind: 'malformed'; readonly state: string | null };

/** What boot learns from step 2. Never carries a token, a `state` or the fragment. */
export type AuthRedirectResult =
  | { readonly handled: false }
  | {
      readonly handled: true;
      readonly outcome: AuthRedirectOutcome;
      readonly mode: AuthRedirectMode | null;
    };

export interface CompleteAuthRedirectOptions {
  readonly location?: { readonly hash: string } | undefined;
  readonly history?: Pick<History, 'replaceState' | 'state'> | undefined;
  readonly clock?: Clock | undefined;
}

const NOT_HANDLED: AuthRedirectResult = { handled: false };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** True for a `#/…` app route with no second `#`, no token and no control character. */
export function isAppRoute(route: unknown): route is string {
  if (typeof route !== 'string' || !route.startsWith('#/') || route.length > MAX_ROUTE_LENGTH) {
    return false;
  }
  if (route.includes('#', 1) || route.includes('access_token=')) {
    return false;
  }
  for (let i = 0; i < route.length; i++) {
    const code = route.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return false;
    }
  }
  return true;
}

/**
 * Parses an OAuth response fragment. `null` means "not an auth response" (an app route such as `#/…`, or a fragment
 * with neither `access_token=` nor `error=`). A fragment holding `access_token=` anywhere is always an auth response,
 * so it is always scrubbed from the URL.
 */
export function parseAuthFragment(hash: string): AuthFragment | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const hasToken = raw.includes('access_token=');
  if (!hasToken && !raw.includes('error=')) {
    return null;
  }
  if (raw.startsWith('/') && !hasToken) {
    return null;
  }
  const params = new URLSearchParams(raw);
  const state = nonEmpty(params.get('state'));
  const error = nonEmpty(params.get('error'));
  if (error !== null) {
    return { kind: 'error', error, state };
  }
  const accessToken = nonEmpty(params.get('access_token'));
  if (accessToken === null) {
    return { kind: 'malformed', state };
  }
  const expiresRaw = params.get('expires_in');
  const expiresParsed = expiresRaw === null ? Number.NaN : Number(expiresRaw);
  const expiresIn =
    Number.isFinite(expiresParsed) && expiresParsed > 0 ? Math.floor(expiresParsed) : null;
  const scopes = (params.get('scope') ?? '').split(' ').filter((scope) => scope.length > 0);
  return { kind: 'token', accessToken, expiresIn, scopes, state };
}

function nonEmpty(value: string | null): string | null {
  return value === null || value.length === 0 ? null : value;
}

function readPending(raw: unknown): PendingAuthRedirect | null {
  if (!isRecord(raw)) {
    return null;
  }
  const { state, createdAt, returnRoute, mode, resume } = raw;
  if (
    typeof state !== 'string' ||
    state.length === 0 ||
    !isFiniteNumber(createdAt) ||
    !isAppRoute(returnRoute) ||
    (mode !== 'interactive' && mode !== 'silent') ||
    (resume !== undefined && resume !== 'sync')
  ) {
    return null;
  }
  return { state, createdAt, returnRoute, mode, ...(resume === 'sync' ? { resume } : {}) };
}

function readLastOutcome(raw: unknown): AuthRedirectLastOutcome | null {
  if (!isRecord(raw) || typeof raw.outcome !== 'string' || !OUTCOMES.includes(raw.outcome)) {
    return null;
  }
  return isFiniteNumber(raw.at)
    ? { outcome: raw.outcome as AuthRedirectOutcome, at: raw.at }
    : null;
}

/** Strict guard for the `auth.redirect` record (B2 types the value `unknown`). */
export function isAuthRedirectRecord(raw: unknown): raw is AuthRedirectRecord {
  if (!isRecord(raw) || !('pending' in raw)) {
    return false;
  }
  if (raw.pending !== null && readPending(raw.pending) === null) {
    return false;
  }
  if (raw.lastOutcome !== undefined && readLastOutcome(raw.lastOutcome) === null) {
    return false;
  }
  return raw.lastSilentAt === undefined || isFiniteNumber(raw.lastSilentAt);
}

/**
 * Lenient reader: keeps every valid part of a damaged record (above all `lastSilentAt`, so the 30-min budget holds)
 * and drops the rest.
 */
export function readAuthRedirectRecord(raw: unknown): AuthRedirectRecord {
  if (!isRecord(raw)) {
    return { pending: null };
  }
  const lastOutcome = readLastOutcome(raw.lastOutcome);
  return {
    pending: readPending(raw.pending),
    ...(lastOutcome !== null ? { lastOutcome } : {}),
    ...(isFiniteNumber(raw.lastSilentAt) ? { lastSilentAt: raw.lastSilentAt } : {}),
  };
}

/** Lenient reader for B2's `meta.auth` record. */
export function readAuthMetaRecord(raw: unknown): AuthMetaRecord | null {
  if (!isRecord(raw)) {
    return null;
  }
  const { accessToken, expiresAt, scopes, verified } = raw;
  if (
    typeof accessToken !== 'string' ||
    accessToken.length === 0 ||
    !isFiniteNumber(expiresAt) ||
    !Array.isArray(scopes) ||
    typeof verified !== 'boolean'
  ) {
    return null;
  }
  return {
    accessToken,
    expiresAt,
    scopes: scopes.filter((scope): scope is string => typeof scope === 'string'),
    verified,
  };
}

export async function loadAuthRedirectRecord(store: LocalStore): Promise<AuthRedirectRecord> {
  return store.tx(['meta'], 'readonly', async (t) =>
    readAuthRedirectRecord(await t.objectStore('meta').get(AUTH_REDIRECT_KEY)),
  );
}

async function putRecord(t: LocalTx<'readwrite'>, record: AuthRedirectRecord): Promise<void> {
  await t.objectStore('meta').put(record, AUTH_REDIRECT_KEY);
}

/**
 * Stores a new pending redirect (replacing any older one, which makes its `state` unusable) and, for a silent
 * attempt, `lastSilentAt`. `lastOutcome` and an older `lastSilentAt` are kept. Returns the `lastSilentAt` the record
 * held before, for `withdrawPendingRedirect`.
 */
export async function storePendingRedirect(
  store: LocalStore,
  pending: PendingAuthRedirect,
): Promise<number | undefined> {
  return store.tx(['meta'], 'readwrite', async (t) => {
    const current = readAuthRedirectRecord(await t.objectStore('meta').get(AUTH_REDIRECT_KEY));
    const lastSilentAt = pending.mode === 'silent' ? pending.createdAt : current.lastSilentAt;
    await putRecord(t, {
      pending,
      ...(current.lastOutcome !== undefined ? { lastOutcome: current.lastOutcome } : {}),
      ...(lastSilentAt !== undefined ? { lastSilentAt } : {}),
    });
    return current.lastSilentAt;
  });
}

/**
 * Withdraws a stored redirect that never navigated (B11w-fix ruling 2: the moment stopped being safe after it was
 * stored). It clears `pending` only while it still holds `state` (another tab's newer redirect stays) and keeps
 * `lastOutcome`. A silent attempt also gives its budget back: `lastSilentAt` returns to `previousLastSilentAt`, because
 * the 30-min budget counts round trips to Google and this one never left. Returns false when nothing was withdrawn.
 */
export async function withdrawPendingRedirect(
  store: LocalStore,
  state: string,
  previousLastSilentAt: number | undefined,
): Promise<boolean> {
  return store.tx(['meta'], 'readwrite', async (t) => {
    const current = readAuthRedirectRecord(await t.objectStore('meta').get(AUTH_REDIRECT_KEY));
    const { pending } = current;
    if (pending?.state !== state) {
      return false;
    }
    const lastSilentAt = pending.mode === 'silent' ? previousLastSilentAt : current.lastSilentAt;
    await putRecord(t, {
      pending: null,
      ...(current.lastOutcome !== undefined ? { lastOutcome: current.lastOutcome } : {}),
      ...(lastSilentAt !== undefined ? { lastSilentAt } : {}),
    });
    return true;
  });
}

function outcomeForError(error: string): AuthRedirectOutcome {
  if ((AUTH_ERROR_OUTCOMES as readonly string[]).includes(error)) {
    return error as AuthErrorOutcome;
  }
  // `account_selection_required` (prompt=none with several signed-in accounts) also needs the user.
  return error === 'account_selection_required' ? 'interaction_required' : 'failed';
}

function replaceUrl(history: Pick<History, 'replaceState' | 'state'>, url: string): void {
  try {
    history.replaceState(history.state, '', url);
  } catch {
    // A failing replaceState (e.g. a sandboxed document) must not break boot.
  }
}

interface TxResult {
  readonly outcome: AuthRedirectOutcome;
  readonly mode: AuthRedirectMode | null;
  readonly route: string | null;
}

/**
 * Boot step 2. Fast path: when `location.hash` holds neither `access_token=` nor `error=` it returns without reading
 * IndexedDB. Otherwise the first action (before any await) is `history.replaceState` to `#/`; then one transaction
 * consumes `pending` (single use), stores the token as `verified: false` only for a matching state younger than
 * 10 min, and records `lastOutcome`; finally the saved route replaces `#/`. Never throws.
 */
export async function completeAuthRedirect(
  store: LocalStore,
  options: CompleteAuthRedirectOptions = {},
): Promise<AuthRedirectResult> {
  const location = options.location ?? (globalThis as { location?: { hash: string } }).location;
  const hash = location?.hash ?? '';
  if (!hash.includes('access_token=') && !hash.includes('error=')) {
    return NOT_HANDLED;
  }
  let fragment: AuthFragment | null;
  try {
    fragment = parseAuthFragment(hash);
  } catch {
    fragment = { kind: 'malformed', state: null };
  }
  if (fragment === null) {
    return NOT_HANDLED;
  }
  const history = options.history ?? (globalThis as { history?: History }).history;
  if (history !== undefined) {
    replaceUrl(history, '#/');
  }
  const clock = options.clock ?? { now: () => Date.now() };
  const parsed = fragment;
  try {
    const now = clock.now();
    const result = await store.tx(['meta'], 'readwrite', async (t): Promise<TxResult> => {
      const meta = t.objectStore('meta');
      const record = readAuthRedirectRecord(await meta.get(AUTH_REDIRECT_KEY));
      const pending = record.pending;
      const age = pending === null ? Number.NaN : now - pending.createdAt;
      const fresh =
        pending !== null &&
        parsed.state !== null &&
        parsed.state === pending.state &&
        age >= 0 &&
        age < PENDING_STATE_MAX_AGE_MS;
      let outcome: AuthRedirectOutcome;
      if (!fresh) {
        outcome = 'invalidState';
      } else if (parsed.kind === 'error') {
        outcome = outcomeForError(parsed.error);
      } else if (parsed.kind === 'token') {
        const auth: AuthMetaRecord = {
          accessToken: parsed.accessToken,
          expiresAt: now + (parsed.expiresIn ?? DEFAULT_TOKEN_LIFETIME_S) * 1000,
          scopes: [...parsed.scopes],
          verified: false,
        };
        await meta.put(auth, AUTH_META_KEY);
        outcome = 'ok';
      } else {
        outcome = 'failed';
      }
      await putRecord(t, {
        pending: null,
        lastOutcome: { outcome, at: now },
        ...(record.lastSilentAt !== undefined ? { lastSilentAt: record.lastSilentAt } : {}),
      });
      return {
        outcome,
        mode: fresh ? pending.mode : null,
        route: pending === null ? null : pending.returnRoute,
      };
    });
    if (history !== undefined && result.route !== null && isAppRoute(result.route)) {
      replaceUrl(history, result.route);
    }
    return { handled: true, outcome: result.outcome, mode: result.mode };
  } catch {
    return { handled: true, outcome: 'failed', mode: null };
  }
}
