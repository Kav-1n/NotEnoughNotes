import { useEffect, useId, useReducer, useState, type JSX } from 'react';
import { useStatusStore } from '@/app/status';
import { Icon, type IconName } from '@/ui/icons';
import { Badge, Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { useSyncExtension, syncSettingsLink, versionHistoryEntry } from '../extensions';
import { openSignOutConfirm } from '../overlays';
import { useSyncView, type SyncControls } from '../store';
import {
  activityText,
  BACKED_UP_REFRESH_MS,
  backedUpTime,
  offlineLine,
  pendingLines,
  stateBadge,
} from '../viewText';
import { cx } from './cx';
import { MissingPermissionCard } from './MissingPermissionCard';
import { ProblemCard } from './ProblemCard';
import { problemRows, rowsOfferRetry, type ProblemAction } from './problems';
import styles from './SyncUi.module.css';
import { BackupExportFooterButton } from '../versions/BackupExportFooterButton'; // B11v

export interface SyncPanelProps {
  readonly controls: SyncControls;
  /** Closes the popover (before a redirect, version history or the settings link). */
  readonly onClose: () => void;
}

function Fact({
  icon,
  children,
}: {
  readonly icon: IconName;
  readonly children: string;
}): JSX.Element {
  return (
    <li className={styles.fact}>
      <span className={styles.factIcon}>
        <Icon name={icon} size="sm" />
      </span>
      <span className={styles.factText}>{children}</span>
    </li>
  );
}

/** Re-renders an open panel every `BACKED_UP_REFRESH_MS`, so "Backed up 5 minutes ago" stays true. */
function useRefreshTick(active: boolean): void {
  const [, tick] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const handle = window.setInterval(tick, BACKED_UP_REFRESH_MS);
    return () => {
      window.clearInterval(handle);
    };
  }, [active]);
}

/**
 * The sync popover's content (B11w Deliverable 5; 08 §2; ia.md §4.1): who is signed in and the state, one card per
 * problem, what is saved and backed up, pending work, the activity line, then Sync now and the footer links.
 */
export function SyncPanel({ controls, onClose }: SyncPanelProps): JSX.Element {
  const view = useSyncView();
  const save = useStatusStore((state) => state.save);
  const versions = useSyncExtension(versionHistoryEntry);
  const settingsLink = useSyncExtension(syncSettingsLink);
  const [pendingOpen, setPendingOpen] = useState(false);
  const pendingListId = useId();
  const { status, state } = view;
  const lastSyncAt = status?.lastSyncAt ?? null;
  useRefreshTick(lastSyncAt !== null);

  const rows = problemRows({
    status,
    auth: view.auth,
    authProblem: view.authProblem,
    notebookTitle: controls.notebookTitle,
  });
  const email = view.auth.account?.email ?? status?.account?.email ?? null;
  const badge = stateBadge(state, status?.problem?.code ?? null);
  const pending = status === null ? [] : pendingLines(status);
  const offline = state === 'offline' ? offlineLine(view.chipPendingCount) : null;
  const activity = status === null ? null : activityText(status.activity);
  // Rows that sign in (Reconnect, S8) or retry already offer the one useful action; a second Sync now would compete.
  const showSyncNow =
    !rowsOfferRetry(rows) &&
    !rows.some((row) => row.actions.some((a) => a.command.type === 'signIn'));

  const onAction = (action: ProblemAction): void => {
    if (action.command.type === 'signIn') {
      onClose();
    }
  };

  return (
    <div className={styles.panel} data-sync-panel="">
      <div className={styles.identity}>
        {email === null ? null : <p className={styles.email}>{email}</p>}
        {badge === null ? null : (
          <Badge icon={badge.icon} tone={badge.tone} className={styles.identityBadge ?? ''}>
            {badge.label}
          </Badge>
        )}
      </div>

      {rows.length === 0 ? null : (
        <div className={styles.problems}>
          {rows.map((row) =>
            row.kind === 'missingPermission' ? (
              <MissingPermissionCard
                key={row.id}
                variant="card"
                row={row}
                controls={controls}
                onAction={onAction}
              />
            ) : (
              <ProblemCard key={row.id} row={row} controls={controls} onAction={onAction} />
            ),
          )}
        </div>
      )}

      <ul className={styles.facts}>
        {save === 'error' ? null : <Fact icon="circle-check">{t('sync.savedOnIpad')}</Fact>}
        {lastSyncAt === null ? null : (
          <Fact icon="cloud-check">
            {t('sync.backedUpAt', { time: backedUpTime(lastSyncAt, controls.now()) })}
          </Fact>
        )}
        {offline !== null && pending.length > 0 ? (
          <li className={styles.fact}>
            <span className={styles.factIcon}>
              <Icon name="cloud-off" size="sm" />
            </span>
            <span className={styles.factStack}>
              <span className={styles.factText}>{offline}</span>
              <Button
                variant="ghostAccent"
                iconEnd="chevron-down"
                aria-expanded={pendingOpen}
                aria-controls={pendingListId}
                className={cx(styles.disclosure, pendingOpen && styles.disclosureOpen)}
                onClick={() => {
                  setPendingOpen((open) => !open);
                }}
              >
                {t('sync.viewPending')}
              </Button>
              <ul id={pendingListId} className={styles.pendingList} hidden={!pendingOpen}>
                {pending.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </span>
          </li>
        ) : (
          pending.map((line) => (
            <Fact key={line} icon="clock">
              {line}
            </Fact>
          ))
        )}
        {activity === null ? null : <Fact icon="refresh-cw">{activity}</Fact>}
      </ul>

      <div className={styles.footer}>
        {showSyncNow ? (
          <Button
            pill
            icon="refresh-cw"
            className={styles.fullWidth}
            data-sync-action="syncNow"
            onClick={() => {
              void controls.syncNow();
            }}
          >
            {t('sync.syncNow')}
          </Button>
        ) : null}
        <div className={styles.footerRow}>
          {versions === null ? null : (
            <Button
              pill
              data-sync-action="versions"
              onClick={() => {
                onClose();
                void controls.run('versions', versions);
              }}
            >
              {t('sync.versionsTitle')}
            </Button>
          )}
          <BackupExportFooterButton controls={controls} onClose={onClose} /> {/* B11v */}
          {settingsLink === null ? (
            <Button pill data-sync-action="signOut" onClick={openSignOutConfirm}>
              {t('sync.signOut')}
            </Button>
          ) : (
            <Button
              pill
              data-sync-action="syncSettings"
              onClick={() => {
                onClose();
                void controls.run('syncSettings', settingsLink);
              }}
            >
              {t('sync.syncSettings')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
