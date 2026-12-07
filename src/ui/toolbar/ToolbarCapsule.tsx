import { Fragment, useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from 'react';
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import { ToolButton } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './Toolbar.module.css';
import type { DocumentSyncPresentation, ResolvedRowEntry, ToolbarItem } from './types';

export type SyncSlotRenderer = (presentation: DocumentSyncPresentation) => ReactNode;

export interface ToolbarCapsuleProps {
  readonly entries: readonly ResolvedRowEntry[];
  readonly onActivate: (id: string) => void;
  readonly orientation?: 'horizontal' | 'vertical' | undefined;
  readonly label?: string | undefined;
  readonly compact?: boolean | undefined;
  readonly syncSlot?: SyncSlotRenderer | undefined;
  readonly syncPresentation?: DocumentSyncPresentation | null | undefined;
  readonly className?: string | undefined;
}

export function renderToolbarButton(
  item: ToolbarItem,
  onActivate: (id: string) => void,
  tabIndex: number,
  onFocus: () => void,
): JSX.Element {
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
      inkColor={item.inkColor}
      tabIndex={tabIndex}
      onFocus={onFocus}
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

/**
 * Floating Tool Capsule (`components.md` §1.1): named `role="toolbar"` with roving `tabindex`,
 * `aria-orientation`, 8 pt Undo–Redo separation, and palm-guard touch suppression.
 */
export function ToolbarCapsule({
  entries,
  onActivate,
  orientation = 'horizontal',
  label = t('editor.toolsLabel'),
  compact = false,
  syncSlot,
  syncPresentation = null,
  className,
}: ToolbarCapsuleProps): JSX.Element {
  const barRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const focusableCount = entries.filter((e) => e.kind === 'item').length;
  const clampedActive = focusableCount > 0 ? Math.min(activeIndex, focusableCount - 1) : 0;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const root = barRef.current;
    if (!root) return;
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
    if (buttons.length === 0) return;

    const currentIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const isVert = orientation === 'vertical';
    const nextKey = isVert ? 'ArrowDown' : 'ArrowRight';
    const prevKey = isVert ? 'ArrowUp' : 'ArrowLeft';

    let targetIdx: number | null = null;
    if (event.key === nextKey) {
      targetIdx = (currentIdx + 1) % buttons.length;
    } else if (event.key === prevKey) {
      targetIdx = (currentIdx - 1 + buttons.length) % buttons.length;
    } else if (event.key === 'Home') {
      targetIdx = 0;
    } else if (event.key === 'End') {
      targetIdx = buttons.length - 1;
    }

    if (targetIdx === null) return;
    event.preventDefault();
    setActiveIndex(targetIdx);
    buttons[targetIdx]?.focus();
  };

  let itemIdx = 0;
  const rendered: ReactNode[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;

    if (entry.kind === 'separator') {
      rendered.push(
        <span
          key={`sep-${String(i)}`}
          data-item-id="separator"
          aria-hidden="true"
          className={orientation === 'vertical' ? styles.separatorVertical : styles.separator}
        />,
      );
      continue;
    }

    if (entry.kind === 'sync') {
      if (syncSlot && syncPresentation !== null) {
        rendered.push(
          <span key={`sync-${String(i)}`} data-item-id="sync">
            {syncSlot(syncPresentation)}
          </span>,
        );
      }
      continue;
    }

    if (entry.kind === 'title') {
      continue;
    }

    // Group adjacent undo + redo inside `.historyPair` for exact 8 pt gap (D2f R3 / D3 15)
    const next = entries[i + 1];
    if (entry.item.slot === 'undo' && next?.kind === 'item' && next.item.slot === 'redo') {
      const undoPos = itemIdx++;
      const redoPos = itemIdx++;
      rendered.push(
        <div
          key={`history-${String(i)}`}
          data-history-pair="true"
          className={[
            styles.historyPair,
            orientation === 'vertical' ? styles.historyPairVertical : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {renderToolbarButton(entry.item, onActivate, undoPos === clampedActive ? 0 : -1, () => {
            setActiveIndex(undoPos);
          })}
          {renderToolbarButton(next.item, onActivate, redoPos === clampedActive ? 0 : -1, () => {
            setActiveIndex(redoPos);
          })}
        </div>,
      );
      i++;
      continue;
    }

    const pos = itemIdx++;
    rendered.push(
      <Fragment key={entry.item.id}>
        {renderToolbarButton(entry.item, onActivate, pos === clampedActive ? 0 : -1, () => {
          setActiveIndex(pos);
        })}
      </Fragment>,
    );
  }

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label={label}
      aria-orientation={orientation}
      data-palm-guarded="true"
      onKeyDown={handleKeyDown}
      className={[
        styles.island,
        styles.palmGuarded,
        compact ? styles.islandCompact : '',
        orientation === 'vertical' ? styles.islandVertical : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {rendered}
    </div>
  );
}
