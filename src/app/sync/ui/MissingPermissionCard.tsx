import type { JSX } from 'react';
import { Icon } from '@/ui/icons';
import { t } from '@/ui/strings';
import type { SyncControls } from '../store';
import { cx } from './cx';
import { ProblemCard } from './ProblemCard';
import type { ProblemAction, ProblemRow } from './problems';
import styles from './SyncUi.module.css';

export interface MissingPermissionCardProps {
  /** `card`: a problem card with its own Try again (popover); `sheet`: the S8 body (Try again is the sheet footer). */
  readonly variant: 'card' | 'sheet';
  readonly row: ProblemRow;
  readonly controls: SyncControls;
  readonly onAction?: (action: ProblemAction) => void;
}

/**
 * S8 (ia.md S8; 08 mockup view 5): the user declined the `drive.file` box during sign-in. Never asks for more than
 * the app's own folder; Try again signs in again with the same scope.
 */
export function MissingPermissionCard({
  variant,
  row,
  controls,
  onAction,
}: MissingPermissionCardProps): JSX.Element {
  if (variant === 'card') {
    return (
      <ProblemCard
        row={row}
        controls={controls}
        {...(onAction === undefined ? {} : { onAction })}
      />
    );
  }
  return (
    <div className={styles.permission} data-sync-problem={row.id}>
      <span className={cx(styles.permissionTile, styles.permissionIcon)}>
        <Icon name={row.icon} size="md" />
      </span>
      <p className={styles.permissionTitle}>{row.title}</p>
      {row.body === undefined ? null : <p className={styles.permissionBody}>{row.body}</p>}
      <p className={styles.permissionNote}>
        <Icon name="circle-check" size="sm" />
        <span>{t('sync.savedOnIpad')}</span>
      </p>
    </div>
  );
}
