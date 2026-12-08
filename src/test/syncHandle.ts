import type { Clock } from '@/lib/clock';
import type { LocalStore } from '@/storage';
import {
  DRIVE_SCOPE,
  type AuthAccount,
  type AuthState,
  type LockProvider,
  type SyncEngine,
  type SyncEngineDeps,
  type SyncHandle,
  type SyncStatus,
} from '@/sync';
import {
  AUTH_META_KEY,
  GOOGLE_REVOKE_URL,
  type AuthNavigation,
  type AuthProblem,
} from '@/sync/auth';
import type { FakeDrive } from '@/sync/testing/fakeDrive';
import { createClockTimers, type StatusChannelHub } from '@/sync/testing/fakes';
import { yieldTurn } from './sync/devices';

/**
 * B11w test helpers (`src/test/syncHandle.ts`). `createTestSyncPlatform` is a `SyncPlatform`
 * (`src/app/sync/platform.ts`, matched structurally because `src/test` never imports `app`) over
 * B11's fakes: FakeDrive behind Google's endpoints (userinfo is a FakeDrive route; revoke is
 * answered here), a fake Web Locks provider, the status-channel hub, timers over the fake clock
 * and a navigation that records every `assign`. `seedTestSignIn` writes the `meta.auth` record a
 * redirect would write; `drainUntil` pumps frames and IndexedDB turns, moving the clock only when
 * nothing settles (the simulator's drain loop, for code that only has the public handle).
 * `createFakeUiAuth` and `createFakeUiSync` drive the sync UI's sources directly (no engine, no
 * IndexedDB) for the view, control and component tests.
 */

export type TestStatusChannel = SyncEngineDeps['statusChannel'] & { close(): void };

export interface TestSyncPlatform {
  readonly fetch: SyncEngineDeps['fetch'];
  readonly timers: SyncEngineDeps['timers'];
  readonly random: () => number;
  readonly randomBytes: (length: number) => Uint8Array;
  readonly locks: LockProvider | null;
  readonly openStatusChannel: () => TestStatusChannel;
  readonly nav: AuthNavigation;
  readonly initiallyVisible: boolean;
  readonly initiallyOnline: boolean;
  readonly userAgent: { readonly userAgent: string; readonly maxTouchPoints: number };
  /** URLs passed to `nav.assign` (authorize URLs), in order. */
  readonly assigned: readonly string[];
  /** Request URLs in order (bodies are never kept). */
  readonly requested: readonly string[];
  /** Number of revoke calls answered. */
  readonly revokes: () => number;
  /** Status channels opened and closed so far. */
  readonly channels: { readonly opened: number; readonly closed: number };
}

export interface TestSyncPlatformOptions {
  readonly drive: FakeDrive;
  readonly clock: Clock;
  readonly hub: StatusChannelHub;
  /** `null` simulates a browser without Web Locks. */
  readonly locks: LockProvider | null;
  readonly online?: boolean;
  readonly visible?: boolean;
  readonly userAgent?: string;
  readonly maxTouchPoints?: number;
  readonly href?: string;
}

export const TEST_SYNC_ORIGIN = 'https://nen.test';
export const TEST_IPAD_USER_AGENT =
  'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

export function createTestSyncPlatform(options: TestSyncPlatformOptions): TestSyncPlatform {
  const { drive, hub } = options;
  const assigned: string[] = [];
  const requested: string[] = [];
  const channels = { opened: 0, closed: 0 };
  let revokes = 0;
  let href = options.href ?? `${TEST_SYNC_ORIGIN}/#/`;
  let seed = 1;
  return {
    fetch: async (request) => {
      requested.push(request.url);
      if (request.url === GOOGLE_REVOKE_URL) {
        revokes += 1;
        const token = new URLSearchParams(await request.text()).get('token');
        if (token !== null) {
          drive.revokeToken(token);
        }
        return new Response(null, { status: 200 });
      }
      return drive.fetch(request);
    },
    timers: createClockTimers(options.clock),
    random: () => {
      seed = (seed * 16_807) % 2_147_483_647;
      return seed / 2_147_483_647;
    },
    randomBytes: (length) => Uint8Array.from({ length }, (_, index) => (index * 37 + 11) % 256),
    locks: options.locks,
    openStatusChannel: () => {
      channels.opened += 1;
      return Object.assign(hub.channel(), {
        close: () => {
          channels.closed += 1;
        },
      });
    },
    nav: {
      href: () => href,
      hash: () => new URL(href).hash,
      assign: (url) => {
        assigned.push(url);
      },
      replaceState: (url) => {
        href = new URL(url, href).href;
      },
    },
    initiallyVisible: options.visible ?? true,
    initiallyOnline: options.online ?? true,
    userAgent: {
      userAgent: options.userAgent ?? TEST_IPAD_USER_AGENT,
      maxTouchPoints: options.maxTouchPoints ?? 5,
    },
    assigned,
    requested,
    revokes: () => revokes,
    channels,
  };
}

/** Writes the `meta.auth` record a successful redirect writes (`verified: false`); returns nothing secret to log. */
export async function seedTestSignIn(
  store: LocalStore,
  drive: FakeDrive,
  account: AuthAccount,
  options: {
    readonly now: number;
    readonly expiresInMs?: number;
    readonly scopes?: readonly string[];
  },
): Promise<void> {
  drive.addAccount(account.sub, account.email);
  const record = {
    accessToken: drive.issueToken(account.sub),
    expiresAt: options.now + (options.expiresInMs ?? 3_600_000),
    scopes: [...(options.scopes ?? [DRIVE_SCOPE, 'openid', 'email'])],
    verified: false,
  };
  await store.tx(['meta'], 'readwrite', async (t) => {
    await t.objectStore('meta').put(record, AUTH_META_KEY);
  });
}

export interface DrainOptions {
  readonly clock: { advance(ms: number): void };
  readonly pump?: () => void;
  readonly label?: string;
  readonly turnsPerRound?: number;
  readonly stepMs?: number;
  readonly maxRounds?: number;
}

/** Pumps turns (and frames) until `done()` holds, moving the fake clock by `stepMs` after each quiet round. */
export async function drainUntil(done: () => boolean, options: DrainOptions): Promise<void> {
  const turnsPerRound = options.turnsPerRound ?? 40;
  const stepMs = options.stepMs ?? 500;
  const maxRounds = options.maxRounds ?? 2_000;
  for (let round = 0; round < maxRounds; round++) {
    for (let turn = 0; turn < turnsPerRound; turn++) {
      if (done()) {
        return;
      }
      options.pump?.();
      options.clock.advance(0);
      await yieldTurn();
    }
    if (done()) {
      return;
    }
    options.clock.advance(stepMs);
  }
  throw new Error(`drainUntil: ${options.label ?? 'condition'} did not hold`);
}

/** `drainUntil` for a promise: resolves with its value once it settles. */
export async function drainPromise<T>(promise: Promise<T>, options: DrainOptions): Promise<T> {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  await drainUntil(() => settled, options);
  return promise;
}

/** An engine status at rest: signed out, nothing pending, no problem. Spread it and override what a test needs. */
export const TEST_SYNC_STATUS: SyncStatus = {
  state: 'off',
  account: null,
  lastSyncAt: null,
  leader: true,
  pendingChanges: 0,
  pendingFiles: 0,
  activity: { kind: 'idle', done: 0, total: 0 },
  problem: null,
  problems: [],
};

/**
 * The provider half the sync UI reads and calls (`state`, `problem`, `subscribe`, `confirmAccount`, `persistVerified`),
 * driven by the test. It holds no token: `account` carries the `sub` and `email` the UI shows.
 */
export interface FakeUiAuth {
  state(): AuthState;
  problem(): AuthProblem | null;
  subscribe(listener: () => void): () => void;
  confirmAccount(): Promise<boolean>;
  persistVerified(): Promise<boolean>;
  /** Sets the state and the S7/S8 problem (default `null`), then notifies. */
  set(state: AuthState, problem?: AuthProblem | null): void;
  /** What the next `confirmAccount()` resolves to (default `true`). */
  confirmResult: boolean;
  /** Number of `confirmAccount()` calls. */
  readonly confirmCalls: () => number;
  /** What the next `persistVerified()` resolves to (default `true`). */
  persistResult: boolean;
  /** Number of `persistVerified()` calls. */
  readonly persistCalls: () => number;
  /** Number of live subscriptions. */
  readonly listeners: () => number;
}

export function createFakeUiAuth(
  initial?: AuthState,
  problem: AuthProblem | null = null,
): FakeUiAuth {
  let state: AuthState = initial ?? { status: 'signedOut', account: null };
  let current = problem;
  let confirmCalls = 0;
  let persistCalls = 0;
  const listeners = new Set<() => void>();
  const auth: FakeUiAuth = {
    state: () => state,
    problem: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    confirmAccount() {
      confirmCalls += 1;
      return Promise.resolve(auth.confirmResult);
    },
    persistVerified() {
      persistCalls += 1;
      return Promise.resolve(auth.persistResult);
    },
    set(next, nextProblem = null) {
      state = next;
      current = nextProblem;
      for (const listener of [...listeners]) {
        listener();
      }
    },
    confirmResult: true,
    confirmCalls: () => confirmCalls,
    persistResult: true,
    persistCalls: () => persistCalls,
    listeners: () => listeners.size,
  };
  return auth;
}

/**
 * The handle half the sync UI calls (`engine` and `resolve`), driven by the test. Every call is logged by name
 * (`signIn`, `signOut`, `syncNow`, `start`, `stop`, `resolve:<action>`); `failNext(name)` makes the next call of
 * that name reject once, so tests reach the UI's failure paths.
 */
export interface FakeUiSync extends Pick<SyncHandle, 'engine' | 'resolve'> {
  /** Merges into the engine status, then notifies. */
  setStatus(patch: Partial<SyncStatus>): void;
  readonly calls: readonly string[];
  failNext(name: string): void;
  /** Number of live subscriptions. */
  readonly listeners: () => number;
}

export function createFakeUiSync(initial: Partial<SyncStatus> = {}): FakeUiSync {
  let status: SyncStatus = { ...TEST_SYNC_STATUS, ...initial };
  const listeners = new Set<() => void>();
  const calls: string[] = [];
  const failing = new Set<string>();
  const call = (name: string): Promise<void> => {
    calls.push(name);
    if (failing.delete(name)) {
      return Promise.reject(new Error(`fake ${name} failed`));
    }
    return Promise.resolve();
  };
  const engine: SyncEngine = {
    start: () => {
      calls.push('start');
    },
    stop: () => call('stop'),
    status: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    syncNow: () => call('syncNow'),
    prioritize: (notebookId) => {
      calls.push(`prioritize:${notebookId}`);
    },
    requestBlob: () => Promise.reject(new Error('fake requestBlob')),
    signIn: () => call('signIn'),
    signOut: () => call('signOut'),
  };
  return {
    engine,
    resolve: (action) => call(`resolve:${action}`),
    setStatus(patch) {
      status = { ...status, ...patch };
      for (const listener of [...listeners]) {
        listener();
      }
    },
    calls,
    failNext(name) {
      failing.add(name);
    },
    listeners: () => listeners.size,
  };
}
