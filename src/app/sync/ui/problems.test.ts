import { describe, expect, it } from 'vitest';
import type { AuthState, SyncProblemCode, SyncStatus } from '@/sync';
import { t } from '@/ui/strings';
import { TEST_SYNC_STATUS } from '@/test/syncHandle';
import { DRIVE_STORAGE_URL } from '../links';
import { syncText } from '../strings';
import { problemRows, rowsOfferRetry, type ProblemRow, type ProblemRowInput } from './problems';

const VERIFIED: AuthState = {
  status: 'verified',
  account: { sub: 'sub-1', email: 'kav1n@example.com' },
};

function input(patch: Partial<ProblemRowInput> = {}): ProblemRowInput {
  return {
    status: { ...TEST_SYNC_STATUS, state: 'synced' },
    auth: VERIFIED,
    authProblem: null,
    notebookTitle: (notebookId) => `Title of ${notebookId}`,
    ...patch,
  };
}

function withProblem(code: SyncProblemCode, patch: Partial<SyncStatus> = {}): SyncStatus {
  return {
    ...TEST_SYNC_STATUS,
    state: 'error',
    problem: { code, actions: [], since: 1 },
    ...patch,
  };
}

function ids(rows: readonly ProblemRow[]): string[] {
  return rows.map((row) => row.id);
}

function only(rows: readonly ProblemRow[]): ProblemRow {
  expect(rows).toHaveLength(1);
  const [row] = rows;
  if (row === undefined) {
    throw new Error('no row');
  }
  return row;
}

describe('problemRows (B11w problem table)', () => {
  it('has no rows while synced, unbound or signed out', () => {
    expect(problemRows(input())).toEqual([]);
    expect(problemRows(input({ status: null }))).toEqual([]);
    expect(
      problemRows(
        input({ status: TEST_SYNC_STATUS, auth: { status: 'signedOut', account: null } }),
      ),
    ).toEqual([]);
  });

  it('offers Restore and Use a new folder for a trashed folder', () => {
    const row = only(problemRows(input({ status: withProblem('sync.folderTrashed') })));
    expect(row).toMatchObject({
      id: 'engine:sync.folderTrashed',
      kind: 'card',
      tone: 'danger',
      title: t('sync.folderTrashed'),
    });
    expect(row.actions.map((action) => [action.id, action.label, action.command])).toEqual([
      ['restoreFolder', t('sync.folderRestore'), { type: 'resolve', action: 'restoreFolder' }],
      ['useNewFolder', t('sync.folderUseNew'), { type: 'resolve', action: 'useNewFolder' }],
    ]);
  });

  it('offers only Use a new folder for a deleted folder', () => {
    const row = only(problemRows(input({ status: withProblem('sync.folderDeleted') })));
    expect(row.title).toBe(t('sync.folderDeleted'));
    expect(row.actions.map((action) => action.command)).toEqual([
      { type: 'resolve', action: 'useNewFolder' },
    ]);
  });

  it("links a full Drive to Google's storage page and offers Try again through retryNow", () => {
    const row = only(problemRows(input({ status: withProblem('sync.driveFull') })));
    expect(row).toMatchObject({
      id: 'engine:sync.driveFull',
      tone: 'danger',
      title: t('sync.driveFullTitle'),
      body: t('sync.driveFullBody'),
    });
    expect(row.actions.map((action) => [action.id, action.command])).toEqual([
      ['manageStorage', { type: 'link', href: DRIVE_STORAGE_URL }],
      ['retryNow', { type: 'resolve', action: 'retryNow' }],
    ]);
    expect(row.actions[0]?.label).toBe(t('sync.driveFullCta'));
    expect(DRIVE_STORAGE_URL.startsWith('https://')).toBe(true);
  });

  it('offers Sync now for a failing engine', () => {
    const row = only(problemRows(input({ status: withProblem('sync.failing') })));
    expect(row).toMatchObject({
      title: t('sync.error'),
      body: t('sync.errorBody'),
      tone: 'danger',
    });
    expect(row.actions.map((action) => action.command)).toEqual([{ type: 'syncNow' }]);
  });

  it('shows an update-required row with no action', () => {
    const row = only(problemRows(input({ status: withProblem('sync.updateRequired') })));
    expect(row).toMatchObject({
      id: 'engine:sync.updateRequired',
      tone: 'info',
      title: t('sync.updateRequired'),
      actions: [],
    });
  });

  it('shows missing permission once, whether the engine or the provider reports it', () => {
    const fromEngine = problemRows(input({ status: withProblem('sync.missingPermission') }));
    const fromAuth = problemRows(
      input({ auth: { ...VERIFIED, status: 'unverified' }, authProblem: 'missingPermission' }),
    );
    const fromBoth = problemRows(
      input({ status: withProblem('sync.missingPermission'), authProblem: 'missingPermission' }),
    );
    for (const rows of [fromEngine, fromAuth, fromBoth]) {
      const row = only(rows);
      expect(row).toMatchObject({
        id: 'missingPermission',
        kind: 'missingPermission',
        tone: 'warning',
        title: t('sync.missingPermissionTitle'),
        body: t('sync.missingPermissionBody'),
      });
      expect(row.actions.map((action) => [action.label, action.command])).toEqual([
        [t('sync.tryAgain'), { type: 'signIn' }],
      ]);
    }
  });

  it('shows no row for an account mismatch: S7 asks instead', () => {
    expect(
      problemRows(input({ auth: { ...VERIFIED, status: 'unverified' }, authProblem: 'mismatch' })),
    ).toEqual([]);
  });

  it('shows reconnect from the provider or the engine, with a sign-in action', () => {
    const fromAuth = only(problemRows(input({ auth: { ...VERIFIED, status: 'reconnect' } })));
    const fromEngine = only(
      problemRows(input({ status: { ...TEST_SYNC_STATUS, state: 'reconnect' } })),
    );
    for (const row of [fromAuth, fromEngine]) {
      expect(row).toMatchObject({
        id: 'reconnect',
        tone: 'warning',
        title: t('sync.reconnectBannerTitle'),
        body: syncText('sync.reconnectDetailBody'),
      });
      expect(row.actions.map((action) => [action.label, action.command])).toEqual([
        [t('sync.reconnect'), { type: 'signIn' }],
      ]);
    }
  });

  it("names the notebook in each notebook row and keeps the engine's order", () => {
    const rows = problemRows(
      input({
        status: {
          ...TEST_SYNC_STATUS,
          state: 'synced',
          problems: [
            { notebookId: 'nb-1', code: 'quarantined' },
            { notebookId: 'nb-2', code: 'notebookUpdateRequired' },
            { notebookId: 'nb-3', code: 'readOnly' },
          ],
        },
      }),
    );
    expect(ids(rows)).toEqual([
      'notebook:quarantined:nb-1',
      'notebook:notebookUpdateRequired:nb-2',
      'notebook:readOnly:nb-3',
    ]);
    const [quarantined, updateRequired, readOnly] = rows;
    expect(quarantined).toMatchObject({
      tone: 'danger',
      title: t('sync.quarantinedTitle', { title: 'Title of nb-1' }),
      body: t('sync.quarantinedBody'),
    });
    expect(quarantined?.subject).toBeUndefined();
    expect(quarantined?.actions.map((action) => action.command)).toEqual([
      { type: 'resolve', action: 'retryNow' },
    ]);
    expect(updateRequired).toMatchObject({
      tone: 'info',
      title: t('sync.notebookUpdateRequired'),
      subject: 'Title of nb-2',
      actions: [],
    });
    expect(readOnly).toMatchObject({
      tone: 'warning',
      icon: 'lock',
      title: t('state.readOnlyBanner'),
      subject: 'Title of nb-3',
      actions: [],
    });
  });

  it('orders the engine row, missing permission, reconnect, then notebook rows', () => {
    const rows = problemRows(
      input({
        auth: { ...VERIFIED, status: 'reconnect' },
        authProblem: 'missingPermission',
        status: withProblem('sync.driveFull', {
          problems: [{ notebookId: 'nb-1', code: 'readOnly' }],
        }),
      }),
    );
    expect(ids(rows)).toEqual([
      'engine:sync.driveFull',
      'missingPermission',
      'reconnect',
      'notebook:readOnly:nb-1',
    ]);
    expect(new Set(ids(rows)).size).toBe(rows.length);
  });
});

describe('rowsOfferRetry', () => {
  it('is true when an engine row retries or syncs', () => {
    expect(rowsOfferRetry(problemRows(input({ status: withProblem('sync.failing') })))).toBe(true);
    expect(rowsOfferRetry(problemRows(input({ status: withProblem('sync.driveFull') })))).toBe(
      true,
    );
  });

  it('is false for rows that do not retry the whole engine', () => {
    expect(rowsOfferRetry([])).toBe(false);
    expect(rowsOfferRetry(problemRows(input({ status: withProblem('sync.folderTrashed') })))).toBe(
      false,
    );
    expect(rowsOfferRetry(problemRows(input({ status: withProblem('sync.updateRequired') })))).toBe(
      false,
    );
    // A quarantined notebook's Retry is about that notebook; the footer's Sync now stays.
    expect(
      rowsOfferRetry(
        problemRows(
          input({
            status: {
              ...TEST_SYNC_STATUS,
              state: 'synced',
              problems: [{ notebookId: 'nb-1', code: 'quarantined' }],
            },
          }),
        ),
      ),
    ).toBe(false);
    expect(rowsOfferRetry(problemRows(input({ auth: { ...VERIFIED, status: 'reconnect' } })))).toBe(
      false,
    );
  });
});
