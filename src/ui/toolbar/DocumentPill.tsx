import type { JSX } from 'react';
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import { ToolButton } from '@/ui/primitives';
import styles from './Toolbar.module.css';
import type { SyncSlotRenderer } from './ToolbarCapsule';
import type { DocumentSyncPresentation, ResolvedRowEntry } from './types';

export interface DocumentPillProps {
  readonly entries: readonly ResolvedRowEntry[];
  readonly title: string;
  readonly onActivate: (id: string) => void;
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
              <span key={`sync-${String(idx)}`} data-item-id="sync">
                {syncSlot(syncPresentation)}
              </span>
            );
          }
          if (entry.kind === 'item') {
            const { item } = entry;
            return (
              <ToolButton
                key={item.id}
                data-item-id={item.slot}
                icon={item.icon}
                label={item.label}
                selected={item.pressed}
                disabled={item.disabled}
                ariaKeyShortcuts={item.ariaKeyShortcuts}
                badge={item.badge}
                onClick={(ev) => {
                  if (isTouchBlockedByPalmGuard(ev)) {
                    ev.preventDefault();
                    return;
                  }
                  onActivate(item.id);
                }}
              />
            );
          }
          return null;
        })}
      </div>
    </div>
  );
}
