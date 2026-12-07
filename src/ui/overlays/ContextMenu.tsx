import {
  Fragment,
  useId,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from '@/ui/icons';
import { t } from '@/ui/strings';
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
  /** Accessible name for the sibling `role="group"` wrapping `bottomSlot` outside `role="menu"` (F4). */
  readonly bottomSlotLabel?: string | undefined;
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
  bottomSlotLabel,
  inline = false,
  className,
}: ContextMenuProps): JSX.Element | null {
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  useOverlayBehavior({
    id,
    open: open && !inline,
    onClose,
    containerRef,
    trapFocus: false,
  });

  if (!open) {
    return null;
  }

  const itemDisabled: boolean[] = [];
  for (const g of groups) {
    for (const item of g.items) {
      itemDisabled.push(Boolean(item.disabled));
    }
  }
  const totalItems = itemDisabled.length;
  // P3 (nit 5): start on the first enabled item; when every item is disabled, keep one tab stop on index 0
  const firstEnabledIdx = itemDisabled.findIndex((isDisabled) => !isDisabled);
  const fallbackIndex = firstEnabledIdx === -1 ? 0 : firstEnabledIdx;
  const activeIsValid =
    activeIndex !== null &&
    activeIndex >= 0 &&
    activeIndex < totalItems &&
    itemDisabled[activeIndex] === false;
  const clampedActive = totalItems === 0 ? 0 : activeIsValid ? activeIndex : fallbackIndex;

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
      const nextIdx = currentIdx === -1 ? 0 : (currentIdx + 1) % items.length;
      items[nextIdx]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prevIdx =
        currentIdx === -1 ? items.length - 1 : (currentIdx - 1 + items.length) % items.length;
      items[prevIdx]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  let flatIdx = 0;

  return (
    <div
      ref={containerRef}
      role={inline ? undefined : 'region'}
      aria-label={inline ? undefined : label}
      className={[styles.menu, className ?? ''].filter(Boolean).join(' ')}
    >
      {header ? <div className={styles.menuHeader}>{header}</div> : null}
      {topSlot}
      <div
        ref={menuRef}
        role="menu"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className={styles.menuList}
      >
        {groups.map((group, groupIdx) => (
          <Fragment key={group.id}>
            {groupIdx > 0 ? <div className={styles.menuDivider} role="separator" /> : null}
            <div role={group.label ? 'group' : 'none'} aria-label={group.label}>
              {group.label ? (
                <div className={styles.menuGroupLabel} aria-hidden="true">
                  {group.label}
                </div>
              ) : null}
              {group.items.map((item) => {
                const itemPos = flatIdx++;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    tabIndex={itemPos === clampedActive ? 0 : -1}
                    disabled={item.disabled}
                    onFocus={() => {
                      setActiveIndex(itemPos);
                    }}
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
                );
              })}
            </div>
          </Fragment>
        ))}
      </div>
      {bottomSlot ? (
        <div
          role="group"
          aria-label={bottomSlotLabel ?? t('a11y.menuControls')}
          className={styles.menuBottomGroup}
        >
          {bottomSlot}
        </div>
      ) : null}
    </div>
  );
}
