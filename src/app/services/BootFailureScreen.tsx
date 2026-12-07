import { useEffect, useRef, type JSX } from 'react';
import { announce, LiveRegion } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './BootFailureScreen.module.css';

export type BootFailureReason = 'anotherTab' | 'storageUnavailable';

export interface BootFailureScreenProps {
  readonly reason: BootFailureReason;
  readonly onReload?: () => void;
  readonly onFirstRender?: () => void;
}

/**
 * Full-screen terminal boot failure screen replacing cold-boot `<Splash />` when step 1 or step 3
 * rejects with a non-retryable error (`StorageUnavailableError`, `VersionError`, `SecurityError`; B2w §1).
 * - `VersionError` (`reason === 'anotherTab'`) uses `state.anotherTabUpdated` / `state.anotherTabUpdatedBody`.
 * - Other non-retryable storage failures use `state.storageUnavailableTitle` / `state.storageUnavailableBody`.
 */
export function BootFailureScreen({
  reason,
  onReload,
  onFirstRender,
}: BootFailureScreenProps): JSX.Element {
  const firedRef = useRef(false);
  const isAnotherTab = reason === 'anotherTab';

  const title = isAnotherTab ? t('state.anotherTabUpdated') : t('state.storageUnavailableTitle');
  const body = isAnotherTab ? t('state.anotherTabUpdatedBody') : t('state.storageUnavailableBody');

  useEffect(() => {
    announce(title);
    if (!firedRef.current) {
      firedRef.current = true;
      onFirstRender?.();
    }
  }, [onFirstRender, title]);

  const handleReload = (): void => {
    if (onReload) {
      onReload();
    } else {
      window.location.reload();
    }
  };

  return (
    <>
      <main
        id="nen-main"
        tabIndex={-1}
        aria-label={title}
        data-testid="nen-boot-failure"
        data-boot-failure-reason={reason}
        className={styles.screen}
      >
        <div className={styles.card}>
          <div
            aria-hidden="true"
            className={[styles.iconBadge, isAnotherTab ? styles.iconInfo : styles.iconDanger]
              .filter(Boolean)
              .join(' ')}
          >
            <Icon name={isAnotherTab ? 'refresh-cw' : 'triangle-exclamation-point'} size="lg" />
          </div>
          <h1 className={styles.title}>{title}</h1>
          <p className={styles.body}>{body}</p>
          <div className={styles.actions}>
            <Button variant="primary" icon="refresh-cw" onClick={handleReload}>
              {t('state.reload')}
            </Button>
          </div>
        </div>
      </main>
      <LiveRegion />
    </>
  );
}
