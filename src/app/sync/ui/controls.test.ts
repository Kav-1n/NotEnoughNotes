import { afterEach, describe, expect, it, vi } from 'vitest';
import { getActiveToast, resetToasts } from '@/app/status';
import type { AuthState } from '@/sync';
import { getLiveRegionSnapshot, resetLiveRegion } from '@/ui/a11y';
import { t } from '@/ui/strings';
import {
  createFakeUiAuth,
  createFakeUiSync,
  type FakeUiAuth,
  type FakeUiSync,
} from '@/test/syncHandle';
import type { SyncControls } from '../store';
import { syncText } from '../strings';
import { createSyncControls, type SyncControlsDeps } from './controls';

const CANDIDATE: AuthState = {
  status: 'unverified',
  account: { sub: 'sub-2', email: 'other@example.com' },
};

interface Harness {
  readonly controls: SyncControls;
  readonly sync: FakeUiSync;
  readonly auth: FakeUiAuth;
  readonly recorded: string[];
  readonly announced: string[];
  readonly notifyOffline: ReturnType<typeof vi.fn>;
  online: boolean;
}

function harness(patch: Partial<SyncControlsDeps> = {}): Harness {
  const sync = createFakeUiSync({ state: 'synced' });
  const auth = createFakeUiAuth(CANDIDATE, 'mismatch');
  const recorded: string[] = [];
  const announced: string[] = [];
  const notifyOffline = vi.fn();
  const h: Harness = {
    sync,
    auth,
    recorded,
    announced,
    notifyOffline,
    online: true,
    controls: createSyncControls({
      auth,
      sync,
      hand: () => 'left',
      notebookTitle: (notebookId) => `Title of ${notebookId}`,
      now: () => 1_234,
      record: (code) => recorded.push(code),
      announce: (message) => announced.push(message),
      online: () => h.online,
      notifyOffline,
      ...patch,
    }),
  };
  return h;
}

afterEach(() => {
  resetToasts();
  resetLiveRegion();
});

describe('createSyncControls', () => {
  it('passes the hand, the notebook titles and the clock through', () => {
    const { controls } = harness();
    expect(controls.hand()).toBe('left');
    expect(controls.notebookTitle('nb-1')).toBe('Title of nb-1');
    expect(controls.now()).toBe(1_234);
  });

  it('asks the engine for a sync when no problem offers Retry', async () => {
    const h = harness();
    await h.controls.syncNow();
    expect(h.sync.calls).toEqual(['syncNow']);
  });

  it('clears the backoff through retryNow when the problem offers Retry', async () => {
    const h = harness();
    h.sync.setStatus({
      state: 'error',
      problem: { code: 'sync.driveFull', actions: ['retryNow'], since: 1 },
    });
    await h.controls.syncNow();
    expect(h.sync.calls).toEqual(['resolve:retryNow']);
  });

  it('records a failed action instead of rejecting', async () => {
    const h = harness();
    h.sync.failNext('syncNow');
    await expect(h.controls.syncNow()).resolves.toBeUndefined();
    expect(h.recorded).toEqual(['app.action.syncNowFailed']);
    h.sync.failNext('resolve:useNewFolder');
    await h.controls.resolve('useNewFolder');
    expect(h.recorded).toEqual([
      'app.action.syncNowFailed',
      'app.action.resolve.useNewFolderFailed',
    ]);
  });

  it('passes resolve actions to the handle', async () => {
    const h = harness();
    await h.controls.resolve('restoreFolder');
    await h.controls.resolve('repair');
    expect(h.sync.calls).toEqual(['resolve:restoreFolder', 'resolve:repair']);
    expect(h.recorded).toEqual([]);
  });

  it('starts the sign-in redirect only while online', async () => {
    const h = harness();
    await h.controls.signIn();
    expect(h.sync.calls).toEqual(['signIn']);
    h.online = false;
    await h.controls.signIn();
    expect(h.sync.calls).toEqual(['signIn']);
    expect(h.recorded).toEqual(['app.signInOffline']);
    expect(h.notifyOffline).toHaveBeenCalledTimes(1);
  });

  it('says why sign-in did not start through a toast by default', async () => {
    const h = harness();
    // The same fakes, without the injected notifier.
    const controls = createSyncControls({
      auth: h.auth,
      sync: h.sync,
      hand: () => 'right',
      notebookTitle: () => '',
      now: () => 0,
      record: (code) => h.recorded.push(code),
      online: () => false,
    });
    await controls.signIn();
    expect(getActiveToast()?.message).toBe(t('sync.signInOffline'));
    expect(h.sync.calls).toEqual([]);
  });

  it('records a failed sign-in', async () => {
    const h = harness();
    h.sync.failNext('signIn');
    await h.controls.signIn();
    expect(h.recorded).toEqual(['app.action.signInFailed']);
  });

  it('merges: confirms the account, adopts it, persists it, starts, then announces with the email', async () => {
    const h = harness();
    await h.controls.confirmMerge();
    expect(h.auth.confirmCalls()).toBe(1);
    expect(h.auth.persistCalls()).toBe(1);
    expect(h.sync.calls).toEqual(['resolve:adoptAccount', 'start']);
    expect(h.announced).toEqual([
      syncText('sync.announceMergeConfirmed', { email: 'other@example.com' }),
    ]);
    expect(h.recorded).toEqual([]);
  });

  it('persists verified only after the rebind, before the engine starts (B11w-fix ruling 3)', async () => {
    const sync = createFakeUiSync({ state: 'synced' });
    const auth = createFakeUiAuth(CANDIDATE, 'mismatch');
    const seen: string[][] = [];
    const controls = createSyncControls({
      auth: {
        state: () => auth.state(),
        confirmAccount: () => auth.confirmAccount(),
        persistVerified: () => {
          seen.push([...sync.calls]);
          return auth.persistVerified();
        },
      },
      sync,
      hand: () => 'right',
      notebookTitle: () => '',
      now: () => 0,
      record: () => undefined,
      announce: () => undefined,
      online: () => true,
    });
    await controls.confirmMerge();
    expect(seen).toEqual([['resolve:adoptAccount']]);
    expect(sync.calls).toEqual(['resolve:adoptAccount', 'start']);
  });

  it('still starts and announces when nothing could be persisted (the next verify stores it)', async () => {
    const h = harness();
    h.auth.persistResult = false;
    await h.controls.confirmMerge();
    expect(h.sync.calls).toEqual(['resolve:adoptAccount', 'start']);
    expect(h.announced).toEqual([
      syncText('sync.announceMergeConfirmed', { email: 'other@example.com' }),
    ]);
  });

  it('signs in again instead of merging when the candidate expired', async () => {
    const h = harness();
    h.auth.confirmResult = false;
    await h.controls.confirmMerge();
    expect(h.recorded).toEqual(['app.mergeExpired']);
    expect(h.sync.calls).toEqual(['signIn']);
    expect(h.auth.persistCalls()).toBe(0);
    expect(h.announced).toEqual([]);
  });

  it('never announces or persists a merge that failed', async () => {
    const h = harness();
    h.sync.failNext('resolve:adoptAccount');
    await h.controls.confirmMerge();
    expect(h.sync.calls).toEqual(['resolve:adoptAccount']);
    expect(h.recorded).toEqual(['app.action.confirmMergeFailed']);
    expect(h.auth.persistCalls()).toBe(0);
    expect(h.announced).toEqual([]);
  });

  it('cancels a merge by signing out and says sync is off', async () => {
    const h = harness();
    await h.controls.cancelMerge();
    expect(h.sync.calls).toEqual(['signOut']);
    expect(h.announced).toEqual([syncText('sync.announceMergeCancelled')]);
  });

  it('signs out, says so, and records a failed sign-out without announcing', async () => {
    const h = harness();
    await h.controls.signOut();
    expect(h.sync.calls).toEqual(['signOut']);
    expect(h.announced).toEqual([syncText('sync.announceMergeCancelled')]);
    h.sync.failNext('signOut');
    await h.controls.signOut();
    expect(h.recorded).toEqual(['app.action.signOutFailed']);
    expect(h.announced).toHaveLength(1);
  });

  it("announces through U1's live region by default", async () => {
    const h = harness();
    const controls = createSyncControls({
      auth: h.auth,
      sync: h.sync,
      hand: () => 'right',
      notebookTitle: () => '',
      now: () => 0,
      record: () => undefined,
      online: () => true,
    });
    await controls.cancelMerge();
    expect(getLiveRegionSnapshot().message).toBe(syncText('sync.announceMergeCancelled'));
  });

  it('runs registered entries and records throws and rejections by name', async () => {
    const h = harness();
    const task = vi.fn();
    await h.controls.run('versions', task);
    expect(task).toHaveBeenCalledTimes(1);
    await h.controls.run('exportPdfBackups', () => {
      throw new Error('boom');
    });
    await h.controls.run('syncSettings', () => Promise.reject(new Error('boom')));
    expect(h.recorded).toEqual([
      'app.action.exportPdfBackupsFailed',
      'app.action.syncSettingsFailed',
    ]);
  });
});
