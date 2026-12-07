import type { JSX, ReactNode } from 'react';
import { Wordmark } from '@/ui/brand';
import { EmptyState } from '@/ui/overlays';
import { t } from '@/ui/strings';
import styles from './EmptyLibrary.module.css';

export interface LibraryRootHeaderProps {
  readonly title?: string;
  readonly compact?: boolean;
  readonly syncSlot?: ReactNode;
  readonly leadingSlot?: ReactNode;
  readonly actionsSlot?: ReactNode;
}

/**
 * Presentational Library root header (U1 §9, D2f R4, D3 re-check m6).
 * Kept by B9 when B9 replaces `EmptyLibrary` with the full Library screen:
 * - Shows the Wordmark lockup at EVERY width (2-line lockup row above title row at compact).
 * - At compact, places `syncSlot` on the lockup row so the title row holds only leading toggle,
 *   priority title (`flex: 1 1 auto; min-width: 8ch`) and actions.
 */
export function LibraryRootHeader({
  title = t('nav.allNotebooks'),
  compact = false,
  syncSlot,
  leadingSlot,
  actionsSlot,
}: LibraryRootHeaderProps): JSX.Element {
  return (
    <header className={styles.header}>
      <div className={styles.lockupRow}>
        <Wordmark variant={compact ? 'compact' : 'inline'} />
        {compact && syncSlot ? <div>{syncSlot}</div> : null}
      </div>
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

export interface EmptyLibraryProps {
  readonly compact?: boolean;
}

/**
 * Temporary empty Library root rendered at `#/` until B9 registers the full Library screen (U1 §9).
 * Renders the Library root header ("All notebooks" h1 + brand lockup) and the first-run empty state
 * without actions or copy referencing controls that do not exist yet.
 */
export function EmptyLibrary({ compact = false }: EmptyLibraryProps): JSX.Element {
  return (
    <div className={styles.shell}>
      <LibraryRootHeader compact={compact} />
      <main
        id="nen-main"
        tabIndex={-1}
        aria-label={t('a11y.notebooksMain')}
        className={styles.main}
      >
        <EmptyState
          icon="notebook-pen"
          title={t('library.firstRunTitle')}
          body={t('library.emptyShellBody')}
        />
      </main>
    </div>
  );
}
