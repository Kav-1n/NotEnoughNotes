import { useEffect, type JSX } from 'react';
import { Icon, type IconName } from '@/ui/icons';
import { Sheet } from '@/ui/overlays';
import { Button } from '@/ui/primitives';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import { closeDriveConnect, useSyncOverlays } from '../overlays';
import { useSyncView } from '../store';
import { MissingPermissionCard } from './MissingPermissionCard';
import { missingPermissionRow } from './problems';
import styles from './SyncUi.module.css';

interface Bullet {
  readonly icon: IconName;
  readonly title: StringKeyWithoutParams;
  readonly body: StringKeyWithoutParams;
}

const BULLETS: readonly Bullet[] = [
  { icon: 'folder-open', title: 'sync.connectBulletOwnTitle', body: 'sync.connectBulletOwn' },
  { icon: 'shield-check', title: 'sync.connectBulletScopeTitle', body: 'sync.connectBulletScope' },
  { icon: 'cloud-off', title: 'sync.connectBulletOfflineTitle', body: 'sync.connectBulletOffline' },
];

/**
 * DriveConnectSheet (08 §1.1; B11w Deliverable 6), opened from Settings Turn on sync, B9's first-run Restore from
 * Google Drive and the Library sidebar row in `off`. While S8 applies (the Drive box was not ticked) it shows the
 * MissingPermissionCard instead. It closes itself once sign-in no longer applies, and never renders with no client
 * id.
 */
export function DriveConnectSheet(): JSX.Element | null {
  const open = useSyncOverlays((overlays) => overlays.connectOpen);
  const controls = useSyncView((view) => view.controls);
  const signedOut = useSyncView((view) => view.auth.status === 'signedOut');
  const missingPermission = useSyncView((view) => view.authProblem === 'missingPermission');
  const eligible = controls !== null && (signedOut || missingPermission);

  useEffect(() => {
    if (open && !eligible) {
      closeDriveConnect();
    }
  }, [open, eligible]);

  if (!open || controls === null || !eligible) {
    return null;
  }
  const signIn = (): void => {
    void controls.signIn();
  };

  if (missingPermission) {
    return (
      <Sheet
        open
        onClose={closeDriveConnect}
        title={t('sync.missingPermissionHeading')}
        detent="medium"
        footer={
          <div className={styles.sheetFooter}>
            <Button variant="ghostAccent" pill onClick={closeDriveConnect}>
              {t('sync.connectSkip')}
            </Button>
            <Button
              variant="primary"
              pill
              icon="refresh-cw"
              data-sync-action="tryAgain"
              onClick={signIn}
            >
              {t('sync.tryAgain')}
            </Button>
          </div>
        }
      >
        <MissingPermissionCard variant="sheet" row={missingPermissionRow()} controls={controls} />
      </Sheet>
    );
  }

  return (
    <Sheet
      open
      onClose={closeDriveConnect}
      title={t('sync.connectTitle')}
      footer={
        <div className={styles.sheetFooter}>
          <Button variant="ghostAccent" pill onClick={closeDriveConnect}>
            {t('sync.connectSkip')}
          </Button>
          <Button
            variant="primary"
            pill
            icon="cloud-check"
            data-sync-action="connect"
            onClick={signIn}
          >
            {t('sync.connectCta')}
          </Button>
        </div>
      }
    >
      <p className={styles.lead}>{t('sync.connectLead')}</p>
      <ul className={styles.bullets}>
        {BULLETS.map((bullet) => (
          <li key={bullet.title} className={styles.bullet}>
            <span className={styles.bulletIcon}>
              <Icon name={bullet.icon} size="sm" />
            </span>
            <span className={styles.bulletText}>
              <span className={styles.bulletTitle}>{t(bullet.title)}</span>
              <span className={styles.bulletBody}>{t(bullet.body)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
