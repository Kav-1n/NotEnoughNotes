import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import type { IconName } from '@/ui/icons';
import type { WritingHand } from '@/ui/overlays';
import { ToolButton } from '@/ui/primitives';
import type { SyncIndicatorState } from '@/ui/status';
import { t } from '@/ui/strings';
import { DocumentPill } from './DocumentPill';
import { FocusPuck } from './FocusPuck';
import { MoreMenu } from './MoreMenu';
import { dockRowFor, overflowFor } from './overflow';
import styles from './Toolbar.module.css';
import { ToolbarCapsule, type SyncSlotRenderer } from './ToolbarCapsule';
import {
  elementToAnchorRect,
  EMPTY_ANCHOR_RECT,
  type AnchorRect,
  type DockPosition,
  type MoreRowItem,
  type PuckCorner,
  type ResolvedRowEntry,
  type ToolbarItem,
} from './types';
import { UtilityPill } from './UtilityPill';

const DOCK_DRAG_THRESHOLD_PT = 24;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function nearestDockEdge(clientX: number, clientY: number, vw: number, vh: number): DockPosition {
  const safeW = vw > 0 ? vw : 1024;
  const safeH = vh > 0 ? vh : 768;
  const distances: readonly (readonly [DockPosition, number])[] = [
    ['top', clientY],
    ['bottom', safeH - clientY],
    ['left', clientX],
    ['right', safeW - clientX],
  ];
  let bestEdge: DockPosition = 'top';
  let bestDist = Number.POSITIVE_INFINITY;
  for (const [edge, d] of distances) {
    if (d < bestDist) {
      bestDist = d;
      bestEdge = edge;
    }
  }
  return bestEdge;
}

export interface EditorChromeProps {
  readonly width: number;
  readonly height?: number;
  readonly items: readonly ToolbarItem[];
  readonly onActivate: (id: string, anchorRect: AnchorRect) => void;
  /** Invoked on touch/pen hold, right-click, Shift+F10, or ContextMenu for `item.menu === true` (Amendment 5). */
  readonly onItemMenu?: (id: string, anchorRect: AnchorRect) => void;
  /** Shared long-press duration in ms for both toolbar item menus and FocusPuck (Amendment 5). */
  readonly longPressMs?: number;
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
  readonly focusLabel?: string;
  readonly focusLongPressMs?: number;
  readonly onExitFocus?: () => void;
  readonly onOpenFocusMenu?: () => void;
  readonly activeToolIcon?: IconName;
  readonly activeInkColor?: string;
  /** Safe corner for `FocusPuck`; falls back to `hand` when omitted (Amendment 6). */
  readonly puckCorner?: PuckCorner;
  /** Enables dragging `FocusPuck` to any of the four safe corners (Amendment 6). */
  readonly onPuckDragEnd?: (corner: PuckCorner) => void;
  /** Accessory rendered beside `FocusPuck` toward screen centre (e.g. B8 recording pill, Amendment 6). */
  readonly puckAccessory?: ReactNode;
  readonly dock?: DockPosition;
  /** Enables drag-to-dock on the tools capsule edge/blank background (Amendment 7). */
  readonly onDockDragEnd?: (dock: DockPosition) => void;
  readonly hand?: WritingHand;
  readonly largeText?: boolean;
  readonly moreOpen?: boolean;
  readonly onMoreOpenChange?: (open: boolean) => void;
  /** Extra More rows rendered at every width including 1366+ (Amendment 8). */
  readonly moreExtraItems?: readonly MoreRowItem[];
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
 * Presentational EditorChrome (`02-editor.md` §2–§3, ADR-0006 §5–§6, D2f R3/R12, Amendments 3–8).
 * - Renders three islands in `pointer-events: none` lanes (`auto` only on pills).
 * - Zero transition or transform animation over the canvas at rest; respects 20 pt edge band and 72x44 zone.
 * - DOM order matches `ia.md` §5: Left DocumentPill -> Center ToolbarCapsule -> Right UtilityPill -> Bottom corner.
 */
export function EditorChrome({
  width,
  height = 820,
  items,
  onActivate,
  onItemMenu,
  longPressMs,
  title,
  syncState = 'off',
  syncSlot,
  statusRow,
  focusMode = false,
  focusLabel,
  focusLongPressMs,
  onExitFocus,
  onOpenFocusMenu,
  activeToolIcon,
  activeInkColor,
  puckCorner,
  onPuckDragEnd,
  puckAccessory,
  dock = 'top',
  onDockDragEnd,
  hand = 'right',
  largeText = false,
  moreOpen: controlledMoreOpen,
  onMoreOpenChange,
  moreExtraItems,
  zoomPercent,
  onZoomChange,
  onFind,
  pageIndicator,
  onAddPage,
}: EditorChromeProps): JSX.Element {
  const resolvedItemLongPressMs = longPressMs ?? focusLongPressMs ?? 450;
  const resolvedFocusLongPressMs = focusLongPressMs ?? longPressMs ?? 450;

  const [uncontrolledMoreOpen, setUncontrolledMoreOpen] = useState(false);
  const [moreAnchorRect, setMoreAnchorRect] = useState<AnchorRect>(EMPTY_ANCHOR_RECT);
  const moreOpen = controlledMoreOpen ?? uncontrolledMoreOpen;
  const setMoreOpen = (next: boolean): void => {
    onMoreOpenChange?.(next);
    if (controlledMoreOpen === undefined) {
      setUncontrolledMoreOpen(next);
    }
  };

  // Drag-to-dock state on the tools capsule (Amendment 7)
  const dockPointerRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);
  const [dockDrag, setDockDrag] = useState<{
    readonly x: number;
    readonly y: number;
    readonly targetEdge: DockPosition;
  } | null>(null);
  const [dockSnapping, setDockSnapping] = useState(false);
  const dockSnapTimerRef = useRef<number | null>(null);
  const chromeRef = useRef<HTMLElement | null>(null);
  const prevFocusModeRef = useRef(focusMode);

  useLayoutEffect(() => {
    const wasFocus = prevFocusModeRef.current;
    prevFocusModeRef.current = focusMode;
    if (!wasFocus || focusMode) return;
    if (
      typeof document === 'undefined' ||
      (document.activeElement !== null && document.activeElement !== document.body)
    ) {
      return;
    }
    const root = chromeRef.current;
    if (!root) return;
    const target =
      root.querySelector<HTMLElement>('[data-item-id="focus"]') ??
      root.querySelector<HTMLElement>('[data-item-id="more"]');
    target?.focus();
  }, [focusMode]);

  useEffect(
    () => () => {
      if (dockSnapTimerRef.current !== null) {
        window.clearTimeout(dockSnapTimerRef.current);
        dockSnapTimerRef.current = null;
      }
    },
    [],
  );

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
        longPressMs={resolvedFocusLongPressMs}
        onRestore={() => {
          onExitFocus?.();
        }}
        onOpenMenu={onOpenFocusMenu}
        icon={activeToolIcon}
        inkColor={activeInkColor}
        label={focusLabel}
        hand={hand}
        corner={puckCorner}
        onDragEnd={onPuckDragEnd}
        accessory={puckAccessory}
      />
    );
  }

  const handleActivate = (id: string, anchorRect: AnchorRect): void => {
    const matched = items.find((it) => it.id === id);
    if (matched?.slot === 'more') {
      setMoreAnchorRect(anchorRect);
      setMoreOpen(!moreOpen);
      return;
    }
    onActivate(id, anchorRect);
  };

  const triggerDockSnap = (): void => {
    if (prefersReducedMotion()) {
      setDockSnapping(false);
      return;
    }
    setDockSnapping(true);
    if (dockSnapTimerRef.current !== null) {
      window.clearTimeout(dockSnapTimerRef.current);
    }
    dockSnapTimerRef.current = window.setTimeout(() => {
      dockSnapTimerRef.current = null;
      setDockSnapping(false);
    }, 360);
  };

  const handleDockPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (!onDockDragEnd) return;
    if (event.button > 0) return;
    if (isTouchBlockedByPalmGuard(event)) return;
    // Never start a dock drag from a button or interactive child
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea, [role="button"]')) {
      return;
    }
    dockPointerRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
    };
  };

  const handleDockPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const state = dockPointerRef.current;
    if (state?.id !== event.pointerId || !onDockDragEnd) return;
    if (isTouchBlockedByPalmGuard(event)) return;

    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    const dist = Math.hypot(dx, dy);

    if (!state.dragging) {
      if (dist <= DOCK_DRAG_THRESHOLD_PT) return;
      state.dragging = true;
      setDockSnapping(false);
      if (typeof event.currentTarget.setPointerCapture === 'function') {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic jsdom pointer events may throw; ignore safely.
        }
      }
    }

    const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : width;
    const vh =
      typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : height;
    const targetEdge = nearestDockEdge(event.clientX, event.clientY, vw, vh);
    setDockDrag({ x: dx, y: dy, targetEdge });
  };

  const handleDockPointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    const state = dockPointerRef.current;
    dockPointerRef.current = null;
    if (!state?.dragging) return;

    const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : width;
    const vh =
      typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : height;
    const nextEdge = nearestDockEdge(event.clientX, event.clientY, vw, vh);

    setDockDrag(null);
    triggerDockSnap();

    if (onDockDragEnd && nextEdge !== dock) {
      onDockDragEnd(nextEdge);
    }
  };

  const handleDockPointerCancel = (): void => {
    const wasDragging = dockPointerRef.current?.dragging === true;
    dockPointerRef.current = null;
    if (wasDragging) {
      setDockDrag(null);
      setDockSnapping(false);
    }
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

  const isBottomDock = dock === 'bottom' && layout.layout === 'three-island';
  const dockDragStyle: CSSProperties | undefined = dockDrag
    ? {
        transform: isBottomDock
          ? `translateX(-50%) translate3d(${String(dockDrag.x)}px, ${String(dockDrag.y)}px, 0) scale(1.03)`
          : `translate3d(${String(dockDrag.x)}px, ${String(dockDrag.y)}px, 0) scale(1.03)`,
        transition: 'none',
      }
    : undefined;

  const addPageItem = items.find((it) => it.slot === 'addPage');
  const showCornerAddPage =
    layout.bottomCorner.includes('addPage') &&
    (addPageItem !== undefined || onAddPage !== undefined);

  return (
    <>
      {dockDrag ? (
        <div className={styles.dockDropZones} data-testid="nen-dock-dropzones" aria-hidden="true">
          <div
            data-dock-dropzone="top"
            data-active={dockDrag.targetEdge === 'top' ? 'true' : undefined}
            className={[
              styles.dockDropZone,
              styles.dockDropZoneTop,
              dockDrag.targetEdge === 'top' ? styles.dockDropZoneActive : '',
            ]
              .filter(Boolean)
              .join(' ')}
          />
          <div
            data-dock-dropzone="bottom"
            data-active={dockDrag.targetEdge === 'bottom' ? 'true' : undefined}
            className={[
              styles.dockDropZone,
              styles.dockDropZoneBottom,
              dockDrag.targetEdge === 'bottom' ? styles.dockDropZoneActive : '',
            ]
              .filter(Boolean)
              .join(' ')}
          />
          <div
            data-dock-dropzone="left"
            data-active={dockDrag.targetEdge === 'left' ? 'true' : undefined}
            className={[
              styles.dockDropZone,
              styles.dockDropZoneLeft,
              dockDrag.targetEdge === 'left' ? styles.dockDropZoneActive : '',
            ]
              .filter(Boolean)
              .join(' ')}
          />
          <div
            data-dock-dropzone="right"
            data-active={dockDrag.targetEdge === 'right' ? 'true' : undefined}
            className={[
              styles.dockDropZone,
              styles.dockDropZoneRight,
              dockDrag.targetEdge === 'right' ? styles.dockDropZoneActive : '',
            ]
              .filter(Boolean)
              .join(' ')}
          />
        </div>
      ) : null}

      <header
        ref={chromeRef}
        aria-label={t('a11y.documentControls')}
        data-toolbar-row={layout.row.id}
        data-dock={dock}
        data-dock-dragging={dockDrag ? 'true' : undefined}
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
            onItemMenu={onItemMenu}
            longPressMs={resolvedItemLongPressMs}
            orientation="horizontal"
            compact={layout.isCompact}
            syncSlot={layout.documentSyncPresentation ? syncSlot : undefined}
            syncPresentation={layout.documentSyncPresentation}
            dockDragging={dockDrag !== null}
            dockSnapping={dockSnapping}
            style={dockDragStyle}
            onPointerDown={onDockDragEnd ? handleDockPointerDown : undefined}
            onPointerMove={onDockDragEnd ? handleDockPointerMove : undefined}
            onPointerUp={onDockDragEnd ? handleDockPointerUp : undefined}
            onPointerCancel={onDockDragEnd ? handleDockPointerCancel : undefined}
          />
        ) : (
          <>
            <DocumentPill
              entries={layout.left}
              title={title}
              onActivate={handleActivate}
              onItemMenu={onItemMenu}
              longPressMs={resolvedItemLongPressMs}
              syncSlot={syncSlot}
              syncPresentation={layout.documentSyncPresentation}
              slotWidth={layout.leftSlotWidth}
            />
            <ToolbarCapsule
              entries={centerEntries}
              onActivate={handleActivate}
              onItemMenu={onItemMenu}
              longPressMs={resolvedItemLongPressMs}
              orientation={isVerticalDock ? 'vertical' : 'horizontal'}
              className={dockClass}
              dockDragging={dockDrag !== null}
              dockSnapping={dockSnapping}
              style={dockDragStyle}
              onPointerDown={onDockDragEnd ? handleDockPointerDown : undefined}
              onPointerMove={onDockDragEnd ? handleDockPointerMove : undefined}
              onPointerUp={onDockDragEnd ? handleDockPointerUp : undefined}
              onPointerCancel={onDockDragEnd ? handleDockPointerCancel : undefined}
            />
            <UtilityPill
              entries={decoratedRight}
              onActivate={handleActivate}
              onItemMenu={onItemMenu}
              longPressMs={resolvedItemLongPressMs}
            />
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
                    onActivate(addPageItem.id, elementToAnchorRect(ev.currentTarget));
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
        extraItems={moreExtraItems}
        anchorRect={moreAnchorRect}
        onActivate={handleActivate}
        statusRow={layout.isCompact ? statusRow : undefined}
        zoomPercent={zoomPercent}
        onZoomChange={onZoomChange}
        onFind={onFind}
      />
    </>
  );
}
