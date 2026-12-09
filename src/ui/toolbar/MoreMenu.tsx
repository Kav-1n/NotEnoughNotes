import type { JSX, ReactNode } from 'react';
import { ContextMenu, Sheet, type ContextMenuGroup, type ContextMenuItem } from '@/ui/overlays';
import { Stepper } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './Toolbar.module.css';
import {
  EMPTY_ANCHOR_RECT,
  type AnchorRect,
  type MoreRowItem,
  type ToolbarItem,
  type ToolbarSlotId,
} from './types';

export interface MoreMenuProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly compact: boolean;
  /** Notebook title shown as the header on every row without a title in the bar (< 912 pt & largeText). */
  readonly titleHeader?: string | undefined;
  /** Overflow items from `overflowFor(...).moreItems` in exact spec order. */
  readonly items: readonly ToolbarItem[];
  /** Persistent extra rows rendered at every width including 1366+ (Amendment 8). */
  readonly extraItems?: readonly MoreRowItem[] | undefined;
  /** More button rect passed back to `onActivate(id, anchorRect)` because the menu closes (Amendment 5). */
  readonly anchorRect?: AnchorRect | undefined;
  readonly onActivate: (id: string, anchorRect: AnchorRect) => void;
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

const TOGGLE_MORE_IDS: ReadonlySet<string> = new Set([
  'view.presentToggle',
  'view.focusToggle',
  'audio.recordToggle',
]);

function inferGroup(item: ToolbarItem): 'tools' | 'page' | 'share' {
  if (item.group) return item.group;
  if (TOOL_SLOTS.has(item.slot)) return 'tools';
  if (PAGE_SLOTS.has(item.slot)) return 'page';
  return 'share';
}

function toMenuItem(
  item: {
    readonly id: string;
    readonly label: string;
    readonly menuLabel?: string;
    readonly menuDetail?: string;
    readonly inkColor?: string;
    readonly presetKind?: 'filled' | 'add';
    readonly icon: ToolbarItem['icon'];
    readonly pressed?: boolean;
    readonly disabled?: boolean;
    readonly ariaKeyShortcuts?: string;
  },
  onActivate: (id: string, anchorRect: AnchorRect) => void,
  anchorRect: AnchorRect,
): ContextMenuItem {
  return {
    id: item.id,
    label: item.menuLabel ?? item.label,
    ...(item.menuLabel !== undefined ? { ariaLabel: item.label } : {}),
    ...(item.menuDetail !== undefined ? { detail: item.menuDetail } : {}),
    ...(item.presetKind === 'filled' && item.inkColor !== undefined
      ? { swatch: item.inkColor }
      : {}),
    icon: item.icon,
    ...(TOGGLE_MORE_IDS.has(item.id) ? { checked: Boolean(item.pressed) } : {}),
    active: item.pressed,
    disabled: item.disabled,
    ...(item.ariaKeyShortcuts !== undefined
      ? { shortcut: item.ariaKeyShortcuts, ariaKeyShortcuts: item.ariaKeyShortcuts }
      : {}),
    onSelect: () => {
      onActivate(item.id, anchorRect);
    },
  };
}

function orderMorePresets(items: readonly ToolbarItem[]): ToolbarItem[] {
  const addIdx = items.findIndex((it) => it.presetKind === 'add');
  if (addIdx === -1) return [...items];
  const firstPresetIdx = items.findIndex(
    (it) => it.presetKind === 'filled' || it.presetKind === 'add',
  );
  if (firstPresetIdx === -1 || firstPresetIdx >= addIdx) return [...items];
  const next = [...items];
  const [addItem] = next.splice(addIdx, 1);
  if (addItem) {
    next.splice(firstPresetIdx, 0, addItem);
  }
  return next;
}

function buildGroups(
  items: readonly ToolbarItem[],
  extraItems: readonly MoreRowItem[],
  onActivate: (id: string, anchorRect: AnchorRect) => void,
  anchorRect: AnchorRect,
  onFind?: () => void,
): ContextMenuGroup[] {
  const tools = orderMorePresets(items.filter((it) => inferGroup(it) === 'tools'));
  const page = items.filter((it) => inferGroup(it) === 'page');
  const share = items.filter((it) => inferGroup(it) === 'share');

  const extraTools = extraItems.filter((it) => it.group === 'tools');
  const extraPage = extraItems.filter((it) => it.group === 'page');
  const extraShare = extraItems.filter((it) => it.group === 'share');
  const extraHelp = extraItems.filter((it) => it.group === 'help');

  const groups: ContextMenuGroup[] = [];

  const toolMenuItems: ContextMenuItem[] = [
    ...tools.map((it) => toMenuItem(it, onActivate, anchorRect)),
    ...extraTools.map((it) => toMenuItem(it, onActivate, anchorRect)),
  ];
  if (toolMenuItems.length > 0) {
    groups.push({
      id: 'tools',
      label: t('editor.moreGroupTools'),
      items: toolMenuItems,
    });
  }

  const pageMenuItems: ContextMenuItem[] = [
    ...page.map((it) => toMenuItem(it, onActivate, anchorRect)),
    ...(onFind
      ? [
          {
            id: 'find',
            label: t('editor.findInNotebook'),
            icon: 'file-search' as const,
            active: false,
            disabled: false,
            shortcut: '⌘F',
            ariaKeyShortcuts: 'Meta+f Control+f',
            onSelect: onFind,
          },
        ]
      : []),
    ...extraPage.map((it) => toMenuItem(it, onActivate, anchorRect)),
  ];
  if (pageMenuItems.length > 0) {
    groups.push({
      id: 'page',
      label: t('editor.moreGroupPage'),
      items: pageMenuItems,
    });
  }

  const shareMenuItems: ContextMenuItem[] = [
    ...share.map((it) => toMenuItem(it, onActivate, anchorRect)),
    ...extraShare.map((it) => toMenuItem(it, onActivate, anchorRect)),
  ];
  if (shareMenuItems.length > 0) {
    groups.push({
      id: 'share',
      label: t('editor.moreGroupShare'),
      items: shareMenuItems,
    });
  }

  if (extraHelp.length > 0) {
    groups.push({
      id: 'help',
      label: t('editor.moreGroupHelp'),
      items: extraHelp.map((it) => toMenuItem(it, onActivate, anchorRect)),
    });
  }

  return groups;
}

/**
 * Editor More overflow menu: ContextMenu from medium up, ≈ 45% medium-detent Sheet at compact.
 * Contains Tools / Page / Share / Help groups, Zoom stepper, Find row, optional compact `statusRow`,
 * persistent `extraItems` at every width (Amendment 8), and notebook title header whenever the
 * toolbar hides the title (R3, Amendment 4).
 */
export function MoreMenu({
  open,
  onClose,
  compact,
  titleHeader,
  items,
  extraItems = [],
  anchorRect = EMPTY_ANCHOR_RECT,
  onActivate,
  statusRow,
  zoomPercent = 100,
  onZoomChange,
  onFind,
}: MoreMenuProps): JSX.Element | null {
  if (!open) {
    return null;
  }

  const groups = buildGroups(items, extraItems, onActivate, anchorRect, onFind);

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
        dense
      >
        {statusRow ? (
          <div data-more-status-row="true" className={styles.moreStatusRow}>
            {statusRow}
          </div>
        ) : null}
        <ContextMenu
          open
          inline
          fillWidth
          onClose={onClose}
          label={t('editor.more')}
          groups={groups}
          bottomSlot={zoomControl}
          bottomSlotLabel={t('editor.zoomLabel')}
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
        bottomSlotLabel={t('editor.zoomLabel')}
      />
    </div>
  );
}
