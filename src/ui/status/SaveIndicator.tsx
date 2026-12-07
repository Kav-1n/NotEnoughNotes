import type { JSX } from 'react';
import { Icon } from '@/ui/icons';
import { t } from '@/ui/strings';
import styles from './Status.module.css';

export type SaveState = 'saved' | 'saving' | 'error';

export interface SaveIndicatorProps {
  readonly state: SaveState;
  readonly verbose?: boolean;
  readonly className?: string;
}

/**
 * Local-storage save indicator (ARCH §8, D2f R1).
 * "Saved" strictly means committed on this iPad — never mixed with Google Drive "Backed up".
 */
export function SaveIndicator({
  state,
  verbose = false,
  className,
}: SaveIndicatorProps): JSX.Element {
  const icon =
    state === 'error'
      ? 'triangle-exclamation-point'
      : state === 'saving'
        ? 'refresh-cw'
        : 'circle-check';

  const label =
    state === 'error'
      ? t('save.error')
      : state === 'saving'
        ? t('save.saving')
        : verbose
          ? t('save.savedOnIpad')
          : t('save.saved');

  return (
    <span
      data-save-state={state}
      className={[styles.saveIndicator, state === 'error' ? styles.saveError : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
    >
      <Icon name={icon} size="sm" />
      <span>{label}</span>
    </span>
  );
}
