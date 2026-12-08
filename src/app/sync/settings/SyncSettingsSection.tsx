import { useEffect, useId, useReducer, type JSX } from 'react';
import { useStatusStore } from '@/app/status';
import { Icon } from '@/ui/icons';
import { Badge, Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { pdfBackupExporter, useSyncExtension, versionHistoryEntry } from '../extensions';
import { openDriveConnect, openSignOutConfirm } from '../overlays';
import { useSyncView } from '../store';
import { syncText } from '../strings';
import { MissingPermissionCard } from '../ui/MissingPermissionCard';
import { ProblemCard } from '../ui/ProblemCard';
import { problemRows } from '../ui/problems';
import uiStyles from '../ui/SyncUi.module.css';
import { BACKED_UP_REFRESH_MS, backedUpTime, stateBadge } from '../viewText';
import styles from './SyncSettings.module.css';
import { VersionsAndBackupSettingsSection } from '../versions/VersionsAndBackupSettingsSection'; // B11v

/** Whether this build can sync at all (a client id and Web Locks); B13 can hide its Sync entry when it cannot. */
export function useSyncAvailable(): boolean {
  return useSyncView((view) => view.controls !== null);
}

/**
 * Settings → Sync (11-settings §2.5; B11w Deliverable 7), mounted by B13 at `#/settings/sync`. No props: it reads the
 * view step 6 binds from `services.auth` and `services.sync`. `off` offers Turn on sync; signed in, it shows the
 * account, the state, what is saved and backed up, any problem with its action, Sync now, B7's PDF backup export and
 * B11v's version history while they are registered, and Sign out (S15). With no client id it renders nothing.
 */
function SyncSettingsCard(): JSX.Element | null {
  const view = useSyncView();
  const save = useStatusStore((state) => state.save);
  const exporter = useSyncExtension(pdfBackupExporter);
  const versions = useSyncExtension(versionHistoryEntry);
  const titleId = useId();
  const [, tick] = useReducer((count: number) => count + 1, 0);
  const { controls, status, state } = view;
  const lastSyncAt = status?.lastSyncAt ?? null;

  useEffect(() => {
    if (lastSyncAt === null) {
      return undefined;
    }
    const handle = window.setInterval(tick, BACKED_UP_REFRESH_MS);
    return () => {
      window.clearInterval(handle);
    };
  }, [lastSyncAt]);

  if (controls === null) {
    return null;
  }

  if (state === 'off') {
    return (
      <section className={styles.card} aria-labelledby={titleId} data-sync-settings="off">
        <div className={styles.head}>
          <span className={styles.headIcon}>
            <Icon name="cloud-off" size="sm" />
          </span>
          <div className={styles.headText}>
            <h2 id={titleId} className={styles.title}>
              {t('sync.off')}
            </h2>
            <p className={styles.body}>{syncText('sync.offBody')}</p>
          </div>
        </div>
        <div className={styles.actions}>
          <Button variant="primary" pill data-sync-action="turnOn" onClick={openDriveConnect}>
            {t('sync.turnOn')}
          </Button>
        </div>
      </section>
    );
  }

  const email = view.auth.account?.email ?? status?.account?.email ?? null;
  const badge = stateBadge(state, status?.problem?.code ?? null);
  const rows = problemRows({
    status,
    auth: view.auth,
    authProblem: view.authProblem,
    notebookTitle: controls.notebookTitle,
  });

  return (
    <section className={styles.card} aria-labelledby={titleId} data-sync-settings="on">
      <div className={styles.head}>
        <span className={styles.headIcon}>
          <Icon name="cloud-check" size="sm" />
        </span>
        <div className={styles.headText}>
          <h2 id={titleId} className={styles.title}>
            {t('sync.panelTitle')}
          </h2>
          {email === null ? null : <p className={styles.email}>{email}</p>}
        </div>
        {badge === null ? null : (
          <Badge icon={badge.icon} tone={badge.tone} className={styles.badge ?? ''}>
            {badge.label}
          </Badge>
        )}
      </div>

      {rows.length === 0 ? null : (
        <div className={uiStyles.problems}>
          {rows.map((row) =>
            row.kind === 'missingPermission' ? (
              <MissingPermissionCard key={row.id} variant="card" row={row} controls={controls} />
            ) : (
              <ProblemCard key={row.id} row={row} controls={controls} />
            ),
          )}
        </div>
      )}

      <ul className={uiStyles.facts}>
        {save === 'error' ? null : (
          <li className={uiStyles.fact}>
            <span className={uiStyles.factIcon}>
              <Icon name="circle-check" size="sm" />
            </span>
            <span className={uiStyles.factText}>{t('sync.savedOnIpad')}</span>
          </li>
        )}
        {lastSyncAt === null ? null : (
          <li className={uiStyles.fact}>
            <span className={uiStyles.factIcon}>
              <Icon name="cloud-check" size="sm" />
            </span>
            <span className={uiStyles.factText}>
              {t('sync.backedUpAt', { time: backedUpTime(lastSyncAt, controls.now()) })}
            </span>
          </li>
        )}
      </ul>

      <div className={styles.actions}>
        <Button
          pill
          icon="refresh-cw"
          data-sync-action="syncNow"
          onClick={() => {
            void controls.syncNow();
          }}
        >
          {t('sync.syncNow')}
        </Button>
        {exporter === null ? null : (
          <Button
            pill
            data-sync-action="exportPdfBackups"
            onClick={() => {
              void controls.run('exportPdfBackups', exporter);
            }}
          >
            {t('sync.exportPdfBackups')}
          </Button>
        )}
        {versions === null ? null : (
          <Button
            pill
            data-sync-action="versions"
            onClick={() => {
              void controls.run('versions', versions);
            }}
          >
            {t('sync.versionsTitle')}
          </Button>
        )}
        <Button pill data-sync-action="signOut" onClick={openSignOutConfirm}>
          {t('sync.signOut')}
        </Button>
      </div>
    </section>
  );
}

// B11v: B11v's versions and backup section follows the sync card in every state (coordinator ruling): alone with no
// client id, after Turn on sync while off, and after the account card while on. B13 mounts only this component.
export function SyncSettingsSection(): JSX.Element {
  return (
    <>
      <SyncSettingsCard />
      <VersionsAndBackupSettingsSection />
    </>
  );
}
// End B11v.
