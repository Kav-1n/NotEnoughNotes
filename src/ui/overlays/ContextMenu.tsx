import { useId, useRef, type JSX, type KeyboardEvent, type ReactNode } from 'react';
import { Icon, type IconName } from '@/ui/icons';
import { useOverlayBehavior } from './OverlayHost';
import styles from './Overlays.module.css';

export interface ContextMenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName | undefined;
  readonly shortcut?: string | undefined;
  readonly active?: boolean | undefined;
  readonly danger?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly onSelect: () => void;
}

export interface ContextMenuGroup {
  readonly id: string;
  readonly label?: string | undefined;
  readonly items: readonly ContextMenuItem[];
}

export interface ContextMenuProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly label: string;
  readonly header?: string | undefined;
  readonly groups: readonly ContextMenuGroup[];
  readonly topSlot?: ReactNode;
  readonly bottomSlot?: ReactNode;
  readonly inline?: boolean | undefined;
  readonly className?: string | undefined;
}

export function ContextMenu({
  open,
  onClose,
  label,
  header,
  groups,
  topSlot,
  bottomSlot,
  inline = false,
  className,
}: ContextMenuProps): JSX.Element | null {
  const id = useId();
  const menuRef = useRef<HTMLDivElement>(null);

  useOverlayBehavior({
    id,
    open: open && !inline,
    onClose,
    containerRef: menuRef,
    trapFocus: false,
  });

  if (!open) {
    return null;
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = menuRef.current
      ? Array.from(
          menuRef.current.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'),
        )
      : [];
    if (items.length === 0) return;

    const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = items[(currentIdx + 1) % items.length];
      next?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = items[(currentIdx - 1 + items.length) % items.length];
      prev?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      className={[styles.menu, className ?? ''].filter(Boolean).join(' ')}
    >
      {header ? <div className={styles.menuHeader}>{header}</div> : null}
      {topSlot}
      {groups.map((group, groupIdx) => (
        <div key={group.id} role="none">
          {groupIdx > 0 ? <div className={styles.menuDivider} role="separator" /> : null}
          {group.label ? <div className={styles.menuGroupLabel}>{group.label}</div> : null}
          {group.items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className={[
                styles.menuItem,
                item.active ? styles.menuItemActive : '',
                item.danger ? styles.menuItemDanger : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => {
                if (item.disabled) return;
                item.onSelect();
                onClose();
              }}
            >
              <span className={styles.menuItemLead}>
                {item.icon ? <Icon name={item.icon} size="sm" /> : null}
                <span>{item.label}</span>
              </span>
              {item.shortcut ? (
                <span className={styles.menuShortcut} aria-hidden="true">
                  {item.shortcut}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ))}
      {bottomSlot}
    </div>
  );
}
