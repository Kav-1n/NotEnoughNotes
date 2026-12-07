import type { JSX } from 'react';
import { announce } from '@/ui/a11y';
import { Icon, type IconName } from '@/ui/icons';
import { t, tPlural } from '@/ui/strings';
import styles from './Status.module.css';

export type SyncIndicatorState = 'off' | 'syncing' | 'synced' | 'offline' | 'reconnect' | 'error';

export type SyncIndicatorPresentation = 'chipShort' | 'chipFull' | 'icon' | 'moreRow';

export interface SyncStatusIndicatorProps {
  readonly state: SyncIndicatorState;
  readonly pendingCount?: number;
  readonly presentation: SyncIndicatorPresentation;
  readonly expanded?: boolean;
  readonly onActivate?: () => void;
  readonly tabIndex?: number | undefined;
  readonly onFocus?: (() => void) | undefined;
  readonly 'data-roving-item'?: string | undefined;
  readonly className?: string;
}

interface SyncDisplayMeta {
  readonly icon: IconName;
  readonly toneClass: string;
  readonly label: string;
  readonly ariaLabel: string;
  readonly spin: boolean;
}

export function getSyncDisplayMeta(
  state: Exclude<SyncIndicatorState, 'off'>,
  presentation: SyncIndicatorPresentation,
  pendingCount = 0,
): SyncDisplayMeta {
  const isShort = presentation === 'chipShort';
  switch (state) {
    case 'syncing':
      return {
        icon: 'refresh-cw',
        toneClass: styles.toneInfo ?? '',
        label: t('sync.syncing'),
        ariaLabel: t('sync.syncingA11y'),
        spin: true,
      };
    case 'synced':
      return {
        icon: 'cloud-check',
        toneClass: styles.toneSuccess ?? '',
        label: t('sync.synced'),
        ariaLabel: t('sync.syncedA11y'),
        spin: false,
      };
    case 'offline': {
      const hasPending = pendingCount > 0;
      const visible =
        !isShort && hasPending && presentation === 'moreRow'
          ? tPlural(pendingCount, {
              zero: 'sync.offlineEmpty',
              one: 'sync.offlineOne',
              other: 'sync.offlineMany',
            })
          : t('sync.offlineEmpty');
      const aria = hasPending
        ? tPlural(pendingCount, {
            zero: 'sync.offlineA11y',
            one: 'sync.offlineOneA11y',
            other: 'sync.offlineManyA11y',
          })
        : t('sync.offlineA11y');
      return {
        icon: 'cloud-off',
        toneClass: styles.toneWarning ?? '',
        label: visible,
        ariaLabel: aria,
        spin: false,
      };
    }
    case 'reconnect':
      return {
        icon: 'cloud-exclamation-point',
        toneClass: styles.toneWarning ?? '',
        label: isShort ? t('sync.reconnectShort') : t('sync.reconnect'),
        ariaLabel: isShort ? t('sync.reconnectShortA11y') : t('sync.reconnect'),
        spin: false,
      };
    case 'error':
      return {
        icon: 'triangle-exclamation-point',
        toneClass: styles.toneDanger ?? '',
        label: isShort ? t('sync.errorShort') : t('sync.error'),
        ariaLabel: isShort ? t('sync.errorShortA11y') : t('sync.errorA11y'),
        spin: false,
      };
  }
}

/**
 * Announces ADR-0004 §14 sync state transitions through the app's single polite live region.
 * Transitions to `error`, `reconnect`, and `offline` announce; `syncing` flicker never announces.
 */
export function announceSyncTransition(
  prev: SyncIndicatorState,
  next: SyncIndicatorState,
  pendingCount = 0,
): void {
  if (prev === next) return;
  if (next === 'error') {
    announce(t('sync.announceError'));
  } else if (next === 'reconnect') {
    announce(t('sync.announceReconnect'));
  } else if (next === 'offline') {
    announce(
      tPlural(pendingCount, {
        zero: 'sync.announceOfflineEmpty',
        one: 'sync.announceOfflineOne',
        other: 'sync.announceOfflineMany',
      }),
    );
  }
}

/**
 * Presentational Google Drive SyncStatusIndicator (components.md §5.1, ADR-0004 §14, D2f R1/R3/R6).
 * - Renders nothing when `state === 'off'`.
 * - Accessible name always starts with the visible text (WCAG 2.5.3).
 * - Precedence (`error > reconnect > offline > syncing > synced`) is applied by the caller (B11w).
 */
export function SyncStatusIndicator({
  state,
  pendingCount = 0,
  presentation,
  expanded,
  onActivate,
  tabIndex,
  onFocus,
  'data-roving-item': rovingItem,
  className,
}: SyncStatusIndicatorProps): JSX.Element | null {
  if (state === 'off') {
    return null;
  }

  const meta = getSyncDisplayMeta(state, presentation, pendingCount);
  const rovingAttrs = {
    ...(tabIndex !== undefined ? { tabIndex } : {}),
    ...(onFocus !== undefined ? { onFocus } : {}),
    ...(rovingItem !== undefined ? { 'data-roving-item': rovingItem } : {}),
  };

  if (presentation === 'icon') {
    return (
      <button
        type="button"
        data-sync-state={state}
        data-sync-presentation="icon"
        aria-label={meta.ariaLabel}
        aria-expanded={expanded}
        className={[styles.syncIconBtn, meta.toneClass, className ?? ''].filter(Boolean).join(' ')}
        onClick={onActivate}
        {...rovingAttrs}
      >
        <span className={meta.spin ? styles.spinIcon : undefined} aria-hidden="true">
          <Icon name={meta.icon} size="sm" />
        </span>
      </button>
    );
  }

  if (presentation === 'moreRow') {
    return (
      <button
        type="button"
        data-sync-state={state}
        data-sync-presentation="moreRow"
        aria-label={meta.ariaLabel}
        className={[styles.syncMoreRow, meta.toneClass, className ?? ''].filter(Boolean).join(' ')}
        onClick={onActivate}
        {...rovingAttrs}
      >
        <span className={styles.syncMoreLead}>
          <span className={meta.spin ? styles.spinIcon : undefined} aria-hidden="true">
            <Icon name={meta.icon} size="sm" />
          </span>
          <span>{meta.label}</span>
        </span>
        <Icon name="chevron-right" size="sm" />
      </button>
    );
  }

  const isShort = presentation === 'chipShort';
  return (
    <button
      type="button"
      data-sync-state={state}
      data-sync-presentation={presentation}
      aria-label={meta.ariaLabel}
      aria-expanded={expanded}
      className={[
        styles.syncChip,
        isShort ? styles.syncChipShort : styles.syncChipFull,
        meta.toneClass,
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={onActivate}
      {...rovingAttrs}
    >
      <span className={meta.spin ? styles.spinIcon : undefined} aria-hidden="true">
        <Icon name={meta.icon} size="sm" />
      </span>
      <span className={styles.syncChipLabel}>{meta.label}</span>
    </button>
  );
}
