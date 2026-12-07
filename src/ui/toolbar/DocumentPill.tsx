import type { JSX } from 'react';
import styles from './Toolbar.module.css';
import { ToolbarItemButton, type SyncSlotRenderer } from './ToolbarCapsule';
import type { AnchorRect, DocumentSyncPresentation, ResolvedRowEntry } from './types';

export interface DocumentPillProps {
  readonly entries: readonly ResolvedRowEntry[];
  readonly title: string;
  readonly onActivate: (id: string, anchorRect: AnchorRect) => void;
  readonly onItemMenu?: ((id: string, anchorRect: AnchorRect) => void) | undefined;
  readonly longPressMs?: number | undefined;
  /**
   * Render prop called with the width-chosen sync presentation (`'chipShort' | 'chipFull' | 'icon'`),
   * invoked only at 507 pt and wider (Coordinator amendment 4).
   */
  readonly syncSlot?: SyncSlotRenderer | undefined;
  readonly syncPresentation: DocumentSyncPresentation | null;
  /** Deterministic pixel width from `overflowFor` so center/right islands never jitter. */
  readonly slotWidth: number | null;
  readonly className?: string | undefined;
}

export function DocumentPill({
  entries,
  title,
  onActivate,
  onItemMenu,
  longPressMs,
  syncSlot,
  syncPresentation,
  slotWidth,
  className,
}: DocumentPillProps): JSX.Element {
  return (
    <div
      className={styles.leftSlot}
      style={slotWidth !== null ? { width: `${String(slotWidth)}px` } : undefined}
    >
      <div
        data-island="left"
        data-palm-guarded="true"
        className={[styles.island, styles.palmGuarded, className ?? ''].filter(Boolean).join(' ')}
      >
        {entries.map((entry, idx) => {
          if (entry.kind === 'title') {
            return (
              <span key={`title-${String(idx)}`} data-item-id="title" className={styles.docTitle}>
                {title}
              </span>
            );
          }
          if (entry.kind === 'sync') {
            if (!syncSlot || syncPresentation === null) return null;
            return (
              <span key={`sync-${String(idx)}`} data-item-id="sync" className={styles.syncWrap}>
                {syncSlot(syncPresentation)}
              </span>
            );
          }
          if (entry.kind === 'item') {
            return (
              <ToolbarItemButton
                key={entry.item.id}
                item={entry.item}
                onActivate={onActivate}
                onItemMenu={onItemMenu}
                longPressMs={longPressMs}
              />
            );
          }
          return null;
        })}
      </div>
    </div>
  );
}
