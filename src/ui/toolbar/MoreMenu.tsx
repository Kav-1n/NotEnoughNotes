import type { JSX, ReactNode } from 'react';
import { ContextMenu, Sheet, type ContextMenuGroup } from '@/ui/overlays';
import { Stepper } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './Toolbar.module.css';
import type { ToolbarItem, ToolbarSlotId } from './types';

export interface MoreMenuProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly compact: boolean;
  /** Notebook title shown as the header on every row without a title in the bar (< 912 pt & largeText). */
  readonly titleHeader?: string | undefined;
  /** Overflow items from `overflowFor(...).moreItems` in exact spec order. */
  readonly items: readonly ToolbarItem[];
  readonly onActivate: (id: string) => void;
  /** Optional sync status row (B11w passes `<Slot name="editor.more.statusRow" />`), shown first at compact. */
  readonly statusRow?: ReactNode;
  readonly zoomPercent?: number | undefined;
  readonly onZoomChange?: ((nextPercent: number) => void) | undefined;
  readonly onFind?: (() => void) | undefined;
}

const TOOL_SLOTS: ReadonlySet<ToolbarSlotId> = new Set([
  'pen',
  'highlighter',
  'eraser',
  'lasso',
  'shapes',
  'text',
  'image',
  'previousTool',
  'preset1',
  'preset2',
  'preset3',
  'preset4',
  'undo',
  'redo',
]);

const PAGE_SLOTS: ReadonlySet<ToolbarSlotId> = new Set([
  'addPage',
  'pageNavigator',
  'record',
  'focus',
]);

function inferGroup(item: ToolbarItem): 'tools' | 'page' | 'share' {
  if (item.group) return item.group;
  if (TOOL_SLOTS.has(item.slot)) return 'tools';
  if (PAGE_SLOTS.has(item.slot)) return 'page';
  return 'share';
}

function buildGroups(
  items: readonly ToolbarItem[],
  onActivate: (id: string) => void,
  onFind?: () => void,
): ContextMenuGroup[] {
  const tools = items.filter((it) => inferGroup(it) === 'tools');
  const page = items.filter((it) => inferGroup(it) === 'page');
  const share = items.filter((it) => inferGroup(it) === 'share');

  const groups: ContextMenuGroup[] = [];

  if (tools.length > 0) {
    groups.push({
      id: 'tools',
      label: t('editor.moreGroupTools'),
      items: tools.map((it) => ({
        id: it.id,
        label: it.label,
        icon: it.icon,
        active: it.pressed,
        disabled: it.disabled,
        ...(it.ariaKeyShortcuts !== undefined ? { shortcut: it.ariaKeyShortcuts } : {}),
        onSelect: () => {
          onActivate(it.id);
        },
      })),
    });
  }

  const pageMenuItems = page.map((it) => ({
    id: it.id,
    label: it.label,
    icon: it.icon,
    active: it.pressed,
    disabled: it.disabled,
    ...(it.ariaKeyShortcuts !== undefined ? { shortcut: it.ariaKeyShortcuts } : {}),
    onSelect: () => {
      onActivate(it.id);
    },
  }));

  if (onFind) {
    pageMenuItems.push({
      id: 'find',
      label: t('editor.findInNotebook'),
      icon: 'file-search',
      active: false,
      disabled: false,
      shortcut: '⌘F',
      onSelect: onFind,
    });
  }

  if (pageMenuItems.length > 0) {
    groups.push({
      id: 'page',
      label: t('editor.moreGroupPage'),
      items: pageMenuItems,
    });
  }

  if (share.length > 0) {
    groups.push({
      id: 'share',
      label: t('editor.moreGroupShare'),
      items: share.map((it) => ({
        id: it.id,
        label: it.label,
        icon: it.icon,
        active: it.pressed,
        disabled: it.disabled,
        ...(it.ariaKeyShortcuts !== undefined ? { shortcut: it.ariaKeyShortcuts } : {}),
        onSelect: () => {
          onActivate(it.id);
        },
      })),
    });
  }

  return groups;
}

/**
 * Editor More overflow menu: ContextMenu from medium up, ≈ 45% medium-detent Sheet at compact.
 * Contains Tools / Page / Share groups, Zoom stepper, Find row, optional compact `statusRow`,
 * and notebook title header whenever the toolbar hides the title (R3, Amendment 4).
 */
export function MoreMenu({
  open,
  onClose,
  compact,
  titleHeader,
  items,
  onActivate,
  statusRow,
  zoomPercent = 100,
  onZoomChange,
  onFind,
}: MoreMenuProps): JSX.Element | null {
  if (!open) {
    return null;
  }

  const groups = buildGroups(items, onActivate, onFind);

  const zoomControl = onZoomChange ? (
    <div className={styles.moreZoomRow}>
      <span className={styles.moreZoomLabel}>{t('editor.zoomLabel')}</span>
      <Stepper
        label={t('editor.zoomLabel')}
        value={zoomPercent}
        min={25}
        max={800}
        step={25}
        displayValue={`${String(zoomPercent)}%`}
        decreaseLabel={t('editor.zoomOut')}
        increaseLabel={t('editor.zoomIn')}
        onChange={onZoomChange}
      />
    </div>
  ) : null;

  if (compact) {
    return (
      <Sheet
        open={open}
        onClose={onClose}
        title={titleHeader ?? t('editor.more')}
        detent="medium"
        compact
      >
        {statusRow ? <div data-more-status-row="true">{statusRow}</div> : null}
        <ContextMenu
          open
          inline
          onClose={onClose}
          label={t('editor.more')}
          groups={groups}
          bottomSlot={zoomControl}
        />
      </Sheet>
    );
  }

  return (
    <div className={styles.morePopoverAnchor}>
      <ContextMenu
        open={open}
        onClose={onClose}
        label={t('editor.more')}
        header={titleHeader}
        groups={groups}
        bottomSlot={zoomControl}
      />
    </div>
  );
}
