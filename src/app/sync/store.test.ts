import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthState, SyncState, SyncStatus } from '@/sync';
import { createFakeOnline } from '@/sync/testing/fakes';
import { createFakeUiAuth, createFakeUiSync, TEST_SYNC_STATUS } from '@/test/syncHandle';
import {
  bindSyncView,
  deriveSyncState,
  INITIAL_SYNC_VIEW,
  syncViewStore,
  type SyncControls,
} from './store';

const ACCOUNT = { sub: 'sub-1', email: 'reader@example.com' };
const SIGNED_OUT: AuthState = { status: 'signedOut', account: null };
const UNVERIFIED: AuthState = { status: 'unverified', account: ACCOUNT };
const VERIFIED: AuthState = { status: 'verified', account: ACCOUNT };
const RECONNECT: AuthState = { status: 'reconnect', account: ACCOUNT };

function status(patch: Partial<SyncStatus>): SyncStatus {
  return { ...TEST_SYNC_STATUS, ...patch };
}

function fakeControls(): SyncControls {
  const done = (): Promise<void> => Promise.resolve();
  return {
    signIn: done,
    signOut: done,
    syncNow: done,
    resolve: done,
    confirmMerge: done,
    cancelMerge: done,
    hand: () => 'right',
    notebookTitle: (id) => id,
    now: () => 0,
    run: done,
  };
}

const unbinds: (() => void)[] = [];

afterEach(() => {
  for (const unbind of unbinds.splice(0)) {
    unbind();
  }
  syncViewStore.setState(INITIAL_SYNC_VIEW, true);
});

describe('deriveSyncState', () => {
  const cases: readonly [string, Parameters<typeof deriveSyncState>[0], SyncState][] = [
    [
      'signed out is off, whatever the engine says',
      { auth: SIGNED_OUT, authProblem: null, status: status({ state: 'synced' }), online: true },
      'off',
    ],
    [
      'unverified online waits as syncing, never synced',
      { auth: UNVERIFIED, authProblem: null, status: status({ state: 'synced' }), online: true },
      'syncing',
    ],
    [
      'unverified offline is offline',
      { auth: UNVERIFIED, authProblem: null, status: null, online: false },
      'offline',
    ],
    [
      'missing permission is an error the user must act on',
      { auth: UNVERIFIED, authProblem: 'missingPermission', status: null, online: true },
      'error',
    ],
    [
      'a mismatch keeps syncing while S7 asks',
      { auth: UNVERIFIED, authProblem: 'mismatch', status: null, online: true },
      'syncing',
    ],
    [
      'reconnect stays reconnect',
      { auth: RECONNECT, authProblem: null, status: status({ state: 'syncing' }), online: true },
      'reconnect',
    ],
    [
      'an engine error outranks reconnect',
      { auth: RECONNECT, authProblem: null, status: status({ state: 'error' }), online: true },
      'error',
    ],
    [
      'verified before the engine starts waits as syncing',
      { auth: VERIFIED, authProblem: null, status: status({ state: 'off' }), online: true },
      'syncing',
    ],
    [
      'verified offline before the engine starts is offline',
      { auth: VERIFIED, authProblem: null, status: null, online: false },
      'offline',
    ],
    [
      'verified follows the engine',
      { auth: VERIFIED, authProblem: null, status: status({ state: 'synced' }), online: true },
      'synced',
    ],
  ];
  it.each(cases)('%s', (_name, input, expected) => {
    expect(deriveSyncState(input)).toBe(expected);
  });
});

describe('bindSyncView', () => {
  function bind(
    options: { auth?: AuthState; status?: Partial<SyncStatus>; online?: boolean } = {},
  ) {
    const auth = createFakeUiAuth(options.auth ?? SIGNED_OUT);
    const sync = createFakeUiSync(options.status);
    const online = createFakeOnline(options.online ?? true);
    const controls = fakeControls();
    const setSyncState = vi.fn<(state: SyncState) => void>();
    const announceTransition = vi.fn<(prev: SyncState, next: SyncState, pending: number) => void>();
    const unbind = bindSyncView({
      auth,
      engine: sync.engine,
      online,
      controls,
      setSyncState,
      announceTransition,
    });
    unbinds.push(unbind);
    return { auth, sync, online, controls, setSyncState, announceTransition, unbind };
  }

  it('publishes the view at once and treats the first state as the baseline', () => {
    const { controls, setSyncState, announceTransition } = bind({
      auth: VERIFIED,
      status: { state: 'offline', pendingChanges: 3 },
      online: false,
    });
    const view = syncViewStore.getState();
    expect(view.state).toBe('offline');
    expect(view.controls).toBe(controls);
    expect(view.chipPendingCount).toBe(3);
    expect(view.online).toBe(false);
    expect(view.auth).toEqual(VERIFIED);
    expect(setSyncState).toHaveBeenCalledExactlyOnceWith('offline');
    expect(announceTransition).not.toHaveBeenCalled();
  });

  it('announces each change of state once, with the pending count, and never a repeat', () => {
    const { sync, setSyncState, announceTransition } = bind({
      auth: VERIFIED,
      status: { state: 'synced' },
    });
    sync.setStatus({ state: 'syncing' });
    sync.setStatus({ state: 'syncing', activity: { kind: 'uploading', done: 1, total: 4 } });
    sync.setStatus({ state: 'offline', pendingChanges: 2 });
    expect(announceTransition.mock.calls).toEqual([
      ['synced', 'syncing', 0],
      ['syncing', 'offline', 2],
    ]);
    expect(setSyncState.mock.calls).toEqual([['synced'], ['syncing'], ['offline']]);
  });

  it('follows the provider, the engine and the online source', () => {
    const { auth, sync, online } = bind();
    expect(syncViewStore.getState().state).toBe('off');
    auth.set(UNVERIFIED);
    expect(syncViewStore.getState().state).toBe('syncing');
    auth.set(UNVERIFIED, 'missingPermission');
    expect(syncViewStore.getState()).toMatchObject({
      state: 'error',
      authProblem: 'missingPermission',
    });
    auth.set(VERIFIED);
    sync.setStatus({ state: 'synced', lastSyncAt: 5 });
    expect(syncViewStore.getState().state).toBe('synced');
    online.setOnline(false);
    expect(syncViewStore.getState().online).toBe(false);
  });

  it('resets the view and the status store on unbind, and ignores later changes', () => {
    const { sync, auth, setSyncState, announceTransition, unbind } = bind({
      auth: VERIFIED,
      status: { state: 'synced' },
    });
    unbind();
    unbind();
    expect(syncViewStore.getState()).toEqual(INITIAL_SYNC_VIEW);
    expect(setSyncState).toHaveBeenLastCalledWith('off');
    expect(auth.listeners()).toBe(0);
    expect(sync.listeners()).toBe(0);
    sync.setStatus({ state: 'error' });
    expect(syncViewStore.getState().state).toBe('off');
    expect(announceTransition).not.toHaveBeenCalled();
  });

  it('defaults to the status store setter and U1 announcements', async () => {
    const { statusStore } = await import('../status');
    const auth = createFakeUiAuth(VERIFIED);
    const sync = createFakeUiSync({ state: 'synced' });
    const unbind = bindSyncView({
      auth,
      engine: sync.engine,
      online: createFakeOnline(true),
      controls: fakeControls(),
    });
    unbinds.push(unbind);
    expect(statusStore.getState().syncState).toBe('synced');
    sync.setStatus({ state: 'error' });
    expect(statusStore.getState().syncState).toBe('error');
    unbind();
    expect(statusStore.getState().syncState).toBe('off');
  });
});
