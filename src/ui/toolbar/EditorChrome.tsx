import { useMemo, useState, type JSX, type ReactNode } from 'react';
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import type { IconName } from '@/ui/icons';
import type { WritingHand } from '@/ui/overlays';
import type { SyncIndicatorState } from '@/ui/status';
import { ToolButton } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { DocumentPill } from './DocumentPill';
import { FocusPuck } from './FocusPuck';
import { MoreMenu } from './MoreMenu';
import { dockRowFor, overflowFor } from './overflow';
import styles from './Toolbar.module.css';
import { ToolbarCapsule, type SyncSlotRenderer } from './ToolbarCapsule';
import type { DockPosition, ResolvedRowEntry, ToolbarItem } from './types';
import { UtilityPill } from './UtilityPill';

export interface EditorChromeProps {
  readonly width: number;
  readonly height?: number;
  readonly items: readonly ToolbarItem[];
  readonly onActivate: (id: string) => void;
  readonly title: string;
  /** Google Drive sync state for compact More badge & accessible name (default `'off'`, Amendment 3). */
  readonly syncState?: SyncIndicatorState;
  /**
   * Render prop called with `'chipShort' | 'chipFull' | 'icon'` at 507 pt and wider (Amendment 4).
   * B1b passes `(p) => <Slot name="editor.documentPill.sync" presentation={p} />`.
   */
  readonly syncSlot?: SyncSlotRenderer;
  /** First row of More sheet at compact (`< 507 pt`); B1b passes `<Slot name="editor.more.statusRow" />`. */
  readonly statusRow?: ReactNode;
  readonly focusMode?: boolean;
  readonly focusLongPressMs?: number;
  readonly onExitFocus?: () => void;
  readonly onOpenFocusMenu?: () => void;
  readonly activeToolIcon?: IconName;
  readonly activeInkColor?: string;
  readonly dock?: DockPosition;
  readonly hand?: WritingHand;
  readonly largeText?: boolean;
  readonly moreOpen?: boolean;
  readonly onMoreOpenChange?: (open: boolean) => void;
  readonly zoomPercent?: number;
  readonly onZoomChange?: (nextPercent: number) => void;
  readonly onFind?: () => void;
  readonly pageIndicator?: ReactNode;
  readonly onAddPage?: () => void;
}

function decorateMoreItem(
  entries: readonly ResolvedRowEntry[],
  syncPresentation: 'moreBadge' | 'icon' | 'chip',
  syncState: SyncIndicatorState,
): readonly ResolvedRowEntry[] {
  if (syncPresentation !== 'moreBadge') {
    return entries;
  }
  const badge: 'warning' | 'danger' | undefined =
    syncState === 'error' ? 'danger' : syncState === 'reconnect' ? 'warning' : undefined;
  if (!badge) {
    return entries;
  }
  const statusText = syncState === 'error' ? t('sync.error') : t('sync.reconnect');
  const enhancedLabel = t('editor.moreWithStatus', { status: statusText });

  return entries.map((entry) => {
    if (entry.kind === 'item' && entry.item.slot === 'more') {
      return {
        kind: 'item',
        item: {
          ...entry.item,
          badge,
          label: enhancedLabel,
        },
      };
    }
    return entry;
  });
}

/**
 * Presentational EditorChrome (`02-editor.md` §2–§3, ADR-0006 §5–§6, D2f R3/R12, Amendments 3–4).
 * - Renders three islands in `pointer-events: none` lanes (`auto` only on pills).
 * - Zero transition or transform animation over the canvas; respects 20 pt edge band and 72x44 zone.
 * - DOM order matches `ia.md` §5: Left DocumentPill -> Center ToolbarCapsule -> Right UtilityPill -> Bottom corner.
 */
export function EditorChrome({
  width,
  height = 820,
  items,
  onActivate,
  title,
  syncState = 'off',
  syncSlot,
  statusRow,
  focusMode = false,
  focusLongPressMs = 450,
  onExitFocus,
  onOpenFocusMenu,
  activeToolIcon,
  activeInkColor,
  dock = 'top',
  hand = 'right',
  largeText = false,
  moreOpen: controlledMoreOpen,
  onMoreOpenChange,
  zoomPercent,
  onZoomChange,
  onFind,
  pageIndicator,
  onAddPage,
}: EditorChromeProps): JSX.Element {
  const [uncontrolledMoreOpen, setUncontrolledMoreOpen] = useState(false);
  const moreOpen = controlledMoreOpen ?? uncontrolledMoreOpen;
  const setMoreOpen = (next: boolean): void => {
    onMoreOpenChange?.(next);
    if (controlledMoreOpen === undefined) {
      setUncontrolledMoreOpen(next);
    }
  };

  const isVerticalDock = (dock === 'left' || dock === 'right') && width >= 744;

  const layout = useMemo(
    () => overflowFor(width, items, { largeText, verticalDock: isVerticalDock }),
    [width, items, largeText, isVerticalDock],
  );

  const verticalLayout = useMemo(
    () => (isVerticalDock ? dockRowFor(height, items) : null),
    [isVerticalDock, height, items],
  );

  if (focusMode) {
    return (
      <FocusPuck
        longPressMs={focusLongPressMs}
        onRestore={() => {
          onExitFocus?.();
        }}
        onOpenMenu={onOpenFocusMenu}
        icon={activeToolIcon}
        inkColor={activeInkColor}
        hand={hand}
      />
    );
  }

  const handleActivate = (id: string): void => {
    const matched = items.find((it) => it.id === id);
    if (matched?.slot === 'more') {
      setMoreOpen(!moreOpen);
      return;
    }
    onActivate(id);
  };

  const decoratedCenter = decorateMoreItem(layout.center, layout.syncPresentation, syncState);
  const decoratedRight = decorateMoreItem(layout.right, layout.syncPresentation, syncState);

  const centerEntries = verticalLayout ? verticalLayout.items : decoratedCenter;
  const dockClass =
    dock === 'left' && isVerticalDock
      ? styles.dockLeft
      : dock === 'right' && isVerticalDock
        ? styles.dockRight
        : dock === 'bottom' && layout.layout === 'three-island'
          ? styles.dockBottom
          : '';

  const showCornerAddPage = layout.bottomCorner.includes('addPage');
  const addPageItem = items.find((it) => it.slot === 'addPage');

  return (
    <>
      <header
        aria-label={t('a11y.documentControls')}
        data-toolbar-row={layout.row.id}
        data-dock={dock}
        className={[
          styles.topLane,
          layout.layout === 'unified' ? styles.topLaneUnified : '',
          layout.isCompact ? styles.topLaneCompact : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {layout.layout === 'unified' ? (
          <ToolbarCapsule
            entries={centerEntries}
            onActivate={handleActivate}
            orientation="horizontal"
            compact={layout.isCompact}
            syncSlot={layout.documentSyncPresentation ? syncSlot : undefined}
            syncPresentation={layout.documentSyncPresentation}
          />
        ) : (
          <>
            <DocumentPill
              entries={layout.left}
              title={title}
              onActivate={handleActivate}
              syncSlot={syncSlot}
              syncPresentation={layout.documentSyncPresentation}
              slotWidth={layout.leftSlotWidth}
            />
            <ToolbarCapsule
              entries={centerEntries}
              onActivate={handleActivate}
              orientation={isVerticalDock ? 'vertical' : 'horizontal'}
              className={dockClass}
            />
            <UtilityPill entries={decoratedRight} onActivate={handleActivate} />
          </>
        )}
      </header>

      {pageIndicator !== undefined || showCornerAddPage ? (
        <div
          data-bottom-corner="true"
          data-hand={hand}
          data-palm-guarded="true"
          className={[
            styles.bottomCorner,
            styles.palmGuarded,
            hand === 'left' ? styles.cornerLeftHand : styles.cornerRightHand,
          ].join(' ')}
        >
          {pageIndicator}
          {showCornerAddPage ? (
            <div className={styles.cornerBtn}>
              <ToolButton
                data-item-id="cornerAddPage"
                icon="file-plus"
                label={addPageItem?.label ?? t('editor.addPage')}
                disabled={addPageItem?.disabled}
                onClick={(ev) => {
                  if (isTouchBlockedByPalmGuard(ev)) {
                    ev.preventDefault();
                    return;
                  }
                  if (onAddPage) {
                    onAddPage();
                  } else if (addPageItem) {
                    onActivate(addPageItem.id);
                  }
                }}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      <MoreMenu
        open={moreOpen}
        onClose={() => {
          setMoreOpen(false);
        }}
        compact={layout.isCompact}
        titleHeader={layout.showTitleInMore ? title : undefined}
        items={layout.moreItems}
        onActivate={handleActivate}
        statusRow={layout.isCompact ? statusRow : undefined}
        zoomPercent={zoomPercent}
        onZoomChange={onZoomChange}
        onFind={onFind}
      />
    </>
  );
}
