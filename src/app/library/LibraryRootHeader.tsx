import type { JSX, ReactNode } from 'react';
import { Wordmark } from '@/ui/brand';
import { t } from '@/ui/strings';
import styles from './LibraryRootHeader.module.css';

export interface LibraryRootHeaderProps {
  readonly title?: string;
  readonly compact?: boolean;
  readonly pinned?: boolean;
  readonly showWordmark?: boolean;
  readonly syncSlot?: ReactNode;
  readonly leadingSlot?: ReactNode;
  readonly actionsSlot?: ReactNode;
}

/**
 * Presentational Library root header (U1 §9, D2f R4, D3 re-check m6).
 * Kept by B9 when B9 replaces `EmptyLibrary` with the full Library screen:
 * - Shows the Wordmark lockup at EVERY width (at the top of the pinned sidebar at >= 1024 pt,
 *   in the header at regular/medium or when collapsed, and as a 2-line lockup row above title row at compact).
 * - At compact, places `syncSlot` on the lockup row so the title row holds only leading toggle,
 *   priority title (`flex: 1 1 auto; min-width: 8ch`) and actions.
 */
export function LibraryRootHeader({
  title = t('nav.allNotebooks'),
  compact = false,
  pinned = false,
  showWordmark = true,
  syncSlot,
  leadingSlot,
  actionsSlot,
}: LibraryRootHeaderProps): JSX.Element {
  return (
    <header className={styles.header} data-pinned={pinned ? 'true' : undefined}>
      {showWordmark ? (
        <div className={styles.lockupRow}>
          <Wordmark variant={compact ? 'compact' : 'inline'} />
          {compact ? syncSlot : null}
        </div>
      ) : null}
      <div className={styles.titleRow}>
        {leadingSlot}
        <h1 className={styles.title}>{title}</h1>
        <div className={styles.actions}>
          {!compact && syncSlot ? syncSlot : null}
          {actionsSlot}
        </div>
      </div>
    </header>
  );
}
