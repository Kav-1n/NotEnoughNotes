import type { JSX } from 'react';
import { Icon } from '@/ui/icons';
import { t } from '@/ui/strings';
import styles from './Status.module.css';

export type ReconnectChipPresentation = 'chipFull' | 'chipShort' | 'icon';

export interface ReconnectChipProps {
  readonly presentation?: ReconnectChipPresentation;
  readonly expanded?: boolean;
  readonly onReconnect: () => void;
  readonly className?: string;
}

/**
 * Quiet non-modal ReconnectChip (components.md D2.5, 08-sync-storage.md §2.3, D2f R1/R6).
 * Presentational; B11w decides when it shows and handles the sign-in flow.
 */
export function ReconnectChip({
  presentation = 'chipFull',
  expanded,
  onReconnect,
  className,
}: ReconnectChipProps): JSX.Element {
  if (presentation === 'icon') {
    return (
      <button
        type="button"
        className={[styles.syncIconBtn, styles.toneWarning, className ?? '']
          .filter(Boolean)
          .join(' ')}
        aria-label={t('sync.reconnect')}
        aria-expanded={expanded}
        onClick={onReconnect}
      >
        <Icon name="cloud-exclamation-point" size="sm" />
      </button>
    );
  }

  const isShort = presentation === 'chipShort';
  const visibleLabel = isShort ? t('sync.reconnectShort') : t('sync.reconnect');
  const ariaLabel = isShort ? t('sync.reconnectShortA11y') : t('sync.reconnect');

  return (
    <button
      type="button"
      className={[
        styles.syncChip,
        isShort ? styles.syncChipShort : styles.syncChipFull,
        styles.toneWarning,
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label={ariaLabel}
      aria-expanded={expanded}
      onClick={onReconnect}
    >
      <Icon name="cloud-exclamation-point" size="sm" />
      <span className={styles.syncChipLabel}>{visibleLabel}</span>
    </button>
  );
}
