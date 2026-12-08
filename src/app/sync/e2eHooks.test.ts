import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFallbackMemoryLocalStore } from '@/app/services/fallbackLocalStore';
import type { LocalStore } from '@/storage';
import type { AuthState, SyncEvent } from '@/sync';
import { AUTH_META_KEY } from '@/sync/auth';
import { createFakeUiAuth, createFakeUiSync } from '@/test/syncHandle';
import { createSyncDiagnostics } from './diagnostics';
import {
  createSyncEventLog,
  installSyncE2eHook,
  SYNC_EVENT_LOG_LIMIT,
  type NenSyncHook,
  type SyncE2eHookDeps,
} from './e2eHooks';
import { INITIAL_SYNC_VIEW, syncViewStore } from './store';

const TOKEN = 'ya29.e2e-hook-secret-token';
const NOW = 1_800_000_000_000;
const SIGNED_IN: AuthState = {
  status: 'verified',
  account: { sub: 'sub-e2e', email: 'e2e@example.com' },
};

afterEach(() => {
  syncViewStore.setState(INITIAL_SYNC_VIEW, true);
});

async function putToken(store: LocalStore, expiresAt: number): Promise<void> {
  await store.tx(['meta'], 'readwrite', async (t) => {
    await t
      .objectStore('meta')
      .put(
        { accessToken: TOKEN, expiresAt, scopes: ['openid', 'email'], verified: true },
        AUTH_META_KEY,
      );
  });
}

async function readToken(store: LocalStore): Promise<unknown> {
  return store.tx(['meta'], 'readonly', (t) => t.objectStore('meta').get(AUTH_META_KEY));
}

interface Harness {
  readonly hook: NenSyncHook;
  readonly hooks: NenTestHooks;
  readonly uninstall: () => void;
  readonly store: LocalStore;
  readonly sync: ReturnType<typeof createFakeUiSync>;
  readonly auth: ReturnType<typeof createFakeUiAuth>;
  readonly reload: ReturnType<typeof vi.fn<() => Promise<void>>>;
  readonly deps: SyncE2eHookDeps;
}

function harness(): Harness {
  const store = createFallbackMemoryLocalStore();
  const sync = createFakeUiSync({ state: 'synced', account: { email: 'e2e@example.com' } });
  const auth = createFakeUiAuth(SIGNED_IN);
  const reload = vi.fn<() => Promise<void>>(() => Promise.resolve());
  const diagnostics = createSyncDiagnostics({ now: () => NOW });
  diagnostics.record('auth', 'auth.verified');
  const events = createSyncEventLog();
  const hooks: NenTestHooks = {
    ready: Promise.resolve(),
    build: { version: '0.0.0-test', mode: 'test' },
  };
  const deps: SyncE2eHookDeps = {
    auth: { state: () => auth.state(), reload },
    sync,
    store,
    now: () => NOW,
    events,
    diagnostics,
    target: { __nen: hooks },
  };
  const uninstall = installSyncE2eHook(deps);
  const hook = hooks.sync;
  if (hook === undefined) {
    throw new Error('the hook was not installed');
  }
  return { hook, hooks, uninstall, store, sync, auth, reload, deps };
}

describe('createSyncEventLog', () => {
  it('keeps copies of the events, oldest first, and drops the oldest past the limit', () => {
    const log = createSyncEventLog(2);
    const first: SyncEvent = { type: 'trashedElsewhere', notebookId: 'nb-1' };
    log.record(first);
    log.record({ type: 'trashedElsewhere', notebookId: 'nb-2' });
    log.record({ type: 'trashedElsewhere', notebookId: 'nb-3' });

    const entries = log.entries();
    expect(entries.map((event) => event.notebookId)).toEqual(['nb-2', 'nb-3']);
    expect(entries).not.toContain(first);
    expect(SYNC_EVENT_LOG_LIMIT).toBe(200);
  });
});

describe('installSyncE2eHook', () => {
  it('installs nothing without a target or without __nen', () => {
    const base = harness().deps;
    expect(() => {
      installSyncE2eHook({ ...base, target: undefined })();
    }).not.toThrow();
    const bare: { __nen?: NenTestHooks } = {};
    installSyncE2eHook({ ...base, target: bare })();
    expect(bare).toEqual({});
  });

  it('reports the engine status as a copy, the chip state and the sign-in state without the account id', () => {
    const { hook, sync } = harness();
    const status = hook.status();
    expect(status).toEqual(sync.engine.status());
    expect(status).not.toBe(sync.engine.status());

    expect(hook.state()).toBe('off');
    syncViewStore.setState({ ...INITIAL_SYNC_VIEW, state: 'reconnect' }, true);
    expect(hook.state()).toBe('reconnect');

    expect(hook.authState()).toEqual({ status: 'verified', email: 'e2e@example.com' });
    expect(Object.keys(hook.authState())).toEqual(['status', 'email']);
  });

  it('reports a null email while signed out', () => {
    const { hook, auth } = harness();
    auth.set({ status: 'signedOut', account: null });
    expect(hook.authState()).toEqual({ status: 'signedOut', email: null });
  });

  it('runs Sync now and every resolve action through the handle, and rejects unknown actions', async () => {
    const { hook, sync } = harness();
    await hook.syncNow();
    await hook.resolve('repair');
    await hook.resolve('retryNow');
    await expect(hook.resolve('format' as never)).rejects.toThrow('Unknown sync resolve action');
    expect(sync.calls).toEqual(['syncNow', 'resolve:repair', 'resolve:retryNow']);
  });

  it('expires the stored token in place and makes the provider re-read it', async () => {
    const { hook, store, reload } = harness();
    await putToken(store, NOW + 3_600_000);

    await expect(hook.expireToken()).resolves.toBe(true);

    expect(await readToken(store)).toEqual({
      accessToken: TOKEN,
      expiresAt: NOW,
      scopes: ['openid', 'email'],
      verified: true,
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('resolves false and reloads nothing when no token is stored', async () => {
    const { hook, reload } = harness();
    await expect(hook.expireToken()).resolves.toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('lists events and diagnostics as plain data and never returns the token', async () => {
    const { hook, deps, store } = harness();
    await putToken(store, NOW + 3_600_000);
    deps.events.record({ type: 'trashedElsewhere', notebookId: 'nb-1' });

    expect(hook.events()).toEqual([{ type: 'trashedElsewhere', notebookId: 'nb-1' }]);
    expect(hook.diagnostics()).toEqual([{ at: NOW, source: 'auth', code: 'auth.verified' }]);

    const returned = JSON.stringify([
      hook.status(),
      hook.state(),
      hook.authState(),
      hook.events(),
      hook.diagnostics(),
      await hook.expireToken(),
    ]);
    expect(returned).not.toContain(TOKEN);
  });

  it('uninstalls only its own hook', () => {
    const { hooks, uninstall, deps } = harness();
    const second = installSyncE2eHook(deps);
    const replaced = hooks.sync;

    uninstall();
    expect(hooks.sync).toBe(replaced);
    second();
    expect(hooks.sync).toBeUndefined();
  });
});
