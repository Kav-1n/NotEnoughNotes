import type { NotebookProblem, SyncProblemCode, SyncStatus } from '@/sync';
import type { AuthProblem, AuthState } from '@/sync/auth';
import type { IconName } from '@/ui/icons';
import { t } from '@/ui/strings';
import { DRIVE_STORAGE_URL } from '../links';
import { syncText } from '../strings';

/**
 * Problem → keys → action (B11w Deliverable 5; B11's codes, ARCH §6.9; ia.md §8 wording). Pure: the popover and the
 * compact More row render these rows, and `ProblemCard` maps each command to `SyncControls`.
 *
 * Order: the engine's global problem, then missing permission (once, whether auth or the engine reports it), then
 * reconnect, then one row per notebook problem. `resolve('repair')` has no row; only the e2e hook reaches it.
 */

export type ProblemCommand =
  | { readonly type: 'resolve'; readonly action: 'restoreFolder' | 'useNewFolder' | 'retryNow' }
  | { readonly type: 'signIn' }
  | { readonly type: 'syncNow' }
  | { readonly type: 'link'; readonly href: string };

export interface ProblemAction {
  /** Stable within its row (React key, `data-sync-action`). */
  readonly id: string;
  readonly label: string;
  readonly command: ProblemCommand;
  readonly icon?: IconName;
}

export type ProblemTone = 'info' | 'warning' | 'danger';

export interface ProblemRow {
  /** Stable across renders: `engine:<code>`, `missingPermission`, `reconnect`, `notebook:<code>:<id>`. */
  readonly id: string;
  /** `missingPermission` renders as S8's `MissingPermissionCard`; every other row as a `ProblemCard`. */
  readonly kind: 'card' | 'missingPermission';
  readonly tone: ProblemTone;
  readonly icon: IconName;
  readonly title: string;
  readonly body?: string;
  /** The notebook a row is about, when its title is not already part of `title`. */
  readonly subject?: string;
  readonly actions: readonly ProblemAction[];
}

export interface ProblemRowInput {
  readonly status: SyncStatus | null;
  readonly auth: AuthState;
  readonly authProblem: AuthProblem | null;
  readonly notebookTitle: (notebookId: string) => string;
}

function retryNow(): ProblemAction {
  return {
    id: 'retryNow',
    label: t('sync.retryNow'),
    command: { type: 'resolve', action: 'retryNow' },
  };
}

/** S8's row; DriveConnectSheet's missing-permission form renders it too. */
export function missingPermissionRow(): ProblemRow {
  return {
    id: 'missingPermission',
    kind: 'missingPermission',
    tone: 'warning',
    icon: 'shield-check',
    title: t('sync.missingPermissionTitle'),
    body: t('sync.missingPermissionBody'),
    actions: [
      {
        id: 'tryAgain',
        label: t('sync.tryAgain'),
        command: { type: 'signIn' },
        icon: 'refresh-cw',
      },
    ],
  };
}

/** The engine's global problem; `null` for missing permission, which has its own row. */
function engineRow(code: SyncProblemCode): ProblemRow | null {
  const id = `engine:${code}`;
  switch (code) {
    case 'sync.folderTrashed':
      return {
        id,
        kind: 'card',
        tone: 'danger',
        icon: 'folder',
        title: t('sync.folderTrashed'),
        actions: [
          {
            id: 'restoreFolder',
            label: t('sync.folderRestore'),
            command: { type: 'resolve', action: 'restoreFolder' },
          },
          {
            id: 'useNewFolder',
            label: t('sync.folderUseNew'),
            command: { type: 'resolve', action: 'useNewFolder' },
          },
        ],
      };
    case 'sync.folderDeleted':
      return {
        id,
        kind: 'card',
        tone: 'danger',
        icon: 'folder',
        title: t('sync.folderDeleted'),
        actions: [
          {
            id: 'useNewFolder',
            label: t('sync.folderUseNew'),
            command: { type: 'resolve', action: 'useNewFolder' },
          },
        ],
      };
    case 'sync.driveFull':
      return {
        id,
        kind: 'card',
        tone: 'danger',
        icon: 'cloud-exclamation-point',
        title: t('sync.driveFullTitle'),
        body: t('sync.driveFullBody'),
        actions: [
          {
            id: 'manageStorage',
            label: t('sync.driveFullCta'),
            command: { type: 'link', href: DRIVE_STORAGE_URL },
            icon: 'external-link',
          },
          {
            id: 'retryNow',
            label: t('sync.tryAgain'),
            command: { type: 'resolve', action: 'retryNow' },
          },
        ],
      };
    case 'sync.failing':
      return {
        id,
        kind: 'card',
        tone: 'danger',
        icon: 'triangle-exclamation-point',
        title: t('sync.error'),
        body: t('sync.errorBody'),
        actions: [
          {
            id: 'syncNow',
            label: t('sync.syncNow'),
            command: { type: 'syncNow' },
            icon: 'refresh-cw',
          },
        ],
      };
    case 'sync.updateRequired':
      return {
        id,
        kind: 'card',
        tone: 'info',
        icon: 'info',
        title: t('sync.updateRequired'),
        actions: [],
      };
    case 'sync.missingPermission':
      return null;
  }
}

function notebookRow(
  problem: NotebookProblem,
  notebookTitle: (notebookId: string) => string,
): ProblemRow {
  const id = `notebook:${problem.code}:${problem.notebookId}`;
  const title = notebookTitle(problem.notebookId);
  switch (problem.code) {
    case 'quarantined':
      return {
        id,
        kind: 'card',
        tone: 'danger',
        icon: 'cloud-exclamation-point',
        title: t('sync.quarantinedTitle', { title }),
        body: t('sync.quarantinedBody'),
        actions: [retryNow()],
      };
    case 'notebookUpdateRequired':
      return {
        id,
        kind: 'card',
        tone: 'info',
        icon: 'info',
        title: t('sync.notebookUpdateRequired'),
        subject: title,
        actions: [],
      };
    case 'readOnly':
      return {
        id,
        kind: 'card',
        tone: 'warning',
        icon: 'lock',
        title: t('state.readOnlyBanner'),
        subject: title,
        actions: [],
      };
  }
}

export function problemRows({
  status,
  auth,
  authProblem,
  notebookTitle,
}: ProblemRowInput): ProblemRow[] {
  const rows: ProblemRow[] = [];
  const problem = status?.problem ?? null;
  const engine = problem === null ? null : engineRow(problem.code);
  if (engine !== null) {
    rows.push(engine);
  }
  if (authProblem === 'missingPermission' || problem?.code === 'sync.missingPermission') {
    rows.push(missingPermissionRow());
  }
  if (auth.status === 'reconnect' || status?.state === 'reconnect') {
    rows.push({
      id: 'reconnect',
      kind: 'card',
      tone: 'warning',
      icon: 'cloud-exclamation-point',
      title: t('sync.reconnectBannerTitle'),
      body: syncText('sync.reconnectDetailBody'),
      actions: [
        {
          id: 'reconnect',
          label: t('sync.reconnect'),
          command: { type: 'signIn' },
          icon: 'cloud-exclamation-point',
        },
      ],
    });
  }
  for (const notebookProblem of status?.problems ?? []) {
    rows.push(notebookRow(notebookProblem, notebookTitle));
  }
  return rows;
}

/** Whether a row already offers what the footer's Sync now does, so the footer can leave it out. */
export function rowsOfferRetry(rows: readonly ProblemRow[]): boolean {
  return rows.some(
    (row) =>
      row.id.startsWith('engine:') &&
      row.actions.some(
        (action) =>
          action.command.type === 'syncNow' ||
          (action.command.type === 'resolve' && action.command.action === 'retryNow'),
      ),
  );
}
