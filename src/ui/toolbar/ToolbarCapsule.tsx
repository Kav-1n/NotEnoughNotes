import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { THEME_COLORS } from '@/design/tokens';
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { ToolButton } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './Toolbar.module.css';
import {
  elementToAnchorRect,
  type AnchorRect,
  type DocumentSyncPresentation,
  type ResolvedRowEntry,
  type ToolbarItem,
} from './types';

function parseHexLuminance(hex: string): number | null {
  const clean = hex.trim();
  if (!/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(clean)) return null;
  const r = Number.parseInt(clean.slice(1, 3), 16) / 255;
  const g = Number.parseInt(clean.slice(3, 5), 16) / 255;
  const b = Number.parseInt(clean.slice(5, 7), 16) / 255;
  const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatioHex(a: string, b: string): number | null {
  const la = parseHexLuminance(a);
  const lb = parseHexLuminance(b);
  if (la === null || lb === null) return null;
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function isLowContrastOnSurface(inkHex: string | undefined, surfaceHex: string): boolean {
  if (!inkHex) return false;
  const ratio = contrastRatioHex(inkHex, surfaceHex);
  return ratio !== null && ratio < 3;
}

export interface ToolbarRovingProps {
  readonly tabIndex: 0 | -1;
  readonly 'data-roving-item': 'true';
  readonly onFocus: () => void;
}

export type SyncSlotRenderer = (
  presentation: DocumentSyncPresentation,
  rovingProps?: ToolbarRovingProps,
) => ReactNode;

const MENU_DRIFT_PT = 10;

const TOOL_TILE_SLOTS: ReadonlySet<string> = new Set([
  'pen',
  'highlighter',
  'eraser',
  'lasso',
  'shapes',
  'text',
]);

export interface ToolbarItemButtonProps {
  readonly item: ToolbarItem;
  readonly onActivate: (id: string, anchorRect: AnchorRect) => void;
  readonly onItemMenu?: ((id: string, anchorRect: AnchorRect) => void) | undefined;
  readonly longPressMs?: number | undefined;
  readonly tabIndex?: number | undefined;
  readonly onFocus?: (() => void) | undefined;
}

export function ToolbarItemButton({
  item,
  onActivate,
  onItemMenu,
  longPressMs = 450,
  tabIndex,
  onFocus,
}: ToolbarItemButtonProps): JSX.Element {
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);

  const clearTimer = (): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startRef.current = null;
  };

  useEffect(() => clearTimer, []);

  const canMenu = Boolean(item.menu && onItemMenu && !item.disabled);

  const handlePointerDown = (ev: PointerEvent<HTMLButtonElement>): void => {
    if (isTouchBlockedByPalmGuard(ev)) return;
    suppressClickRef.current = false;
    clearTimer();
    if (!canMenu || !onItemMenu || longPressMs <= 0) return;
    if (ev.pointerType !== 'touch' && ev.pointerType !== 'pen') return;

    const target = ev.currentTarget;
    startRef.current = { x: ev.clientX, y: ev.clientY };
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      suppressClickRef.current = true;
      onItemMenu(item.id, elementToAnchorRect(target));
    }, longPressMs);
  };

  const handlePointerMove = (ev: PointerEvent<HTMLButtonElement>): void => {
    if (!startRef.current || timerRef.current === null) return;
    const dist = Math.hypot(ev.clientX - startRef.current.x, ev.clientY - startRef.current.y);
    if (dist > MENU_DRIFT_PT) {
      clearTimer();
    }
  };

  const handlePointerEnd = (): void => {
    clearTimer();
  };

  const handleContextMenu = (ev: MouseEvent<HTMLButtonElement>): void => {
    if (!canMenu || !onItemMenu) return;
    ev.preventDefault();
    clearTimer();
    suppressClickRef.current = true;
    onItemMenu(item.id, elementToAnchorRect(ev.currentTarget));
  };

  const handleKeyDown = (ev: KeyboardEvent<HTMLButtonElement>): void => {
    suppressClickRef.current = false;
    if (!canMenu || !onItemMenu) return;
    if ((ev.shiftKey && ev.key === 'F10') || ev.key === 'ContextMenu') {
      ev.preventDefault();
      clearTimer();
      onItemMenu(item.id, elementToAnchorRect(ev.currentTarget));
    }
  };

  const handleClick = (ev: MouseEvent<HTMLButtonElement>): void => {
    if (isTouchBlockedByPalmGuard(ev)) {
      ev.preventDefault();
      return;
    }
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      ev.preventDefault();
      return;
    }
    onActivate(item.id, elementToAnchorRect(ev.currentTarget));
  };

  if (item.presetKind === 'add') {
    return (
      <button
        type="button"
        data-item-id={item.slot}
        data-preset-kind="add"
        data-roving-item={tabIndex !== undefined ? 'true' : undefined}
        className={styles.presetAddSlot}
        aria-label={item.label}
        title={item.label}
        disabled={item.disabled}
        aria-keyshortcuts={item.ariaKeyShortcuts}
        tabIndex={tabIndex}
        onFocus={onFocus}
        onClick={handleClick}
      >
        <span className={styles.presetAddWell} aria-hidden="true">
          <Icon name={item.icon} size="md" />
        </span>
      </button>
    );
  }

  if (item.presetKind === 'filled') {
    const slotClass = [
      styles.presetSlot,
      item.pressed === true ? styles.presetSlotSelected : '',
      item.presetFeedback === 'enter' ? styles.presetSlotEnter : '',
      item.presetFeedback === 'highlight' ? styles.presetSlotHighlight : '',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <button
        type="button"
        data-item-id={item.slot}
        data-preset-kind="filled"
        data-preset-feedback={item.presetFeedback}
        data-roving-item={tabIndex !== undefined ? 'true' : undefined}
        className={slotClass}
        aria-label={item.label}
        aria-pressed={item.pressed}
        aria-keyshortcuts={item.ariaKeyShortcuts}
        title={item.label}
        disabled={item.disabled}
        tabIndex={tabIndex}
        onFocus={onFocus}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onPointerLeave={handlePointerEnd}
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
        onClick={handleClick}
      >
        <span
          className={styles.presetFace}
          data-preset-face="true"
          data-low-contrast-light={
            isLowContrastOnSurface(item.inkColor, THEME_COLORS.light.bg.surface)
              ? 'true'
              : undefined
          }
          data-low-contrast-dark={
            isLowContrastOnSurface(item.inkColor, THEME_COLORS.dark.bg.surface) ? 'true' : undefined
          }
          aria-hidden="true"
        >
          <Icon name={item.icon} size="sm" />
          {item.inkColor ? (
            <span
              className={styles.presetInkBar}
              style={{ backgroundColor: item.inkColor }}
              aria-hidden="true"
            />
          ) : null}
          {item.widthBadge ? (
            <span className={styles.presetWidthBadge} aria-hidden="true">
              {item.widthBadge}
            </span>
          ) : null}
        </span>
      </button>
    );
  }

  return (
    <ToolButton
      data-item-id={item.slot}
      data-roving-item={tabIndex !== undefined ? 'true' : undefined}
      icon={item.icon}
      label={item.label}
      selected={item.pressed}
      tile={TOOL_TILE_SLOTS.has(item.slot)}
      expanded={item.expanded}
      hasPopover={item.hasPopover}
      disabled={item.disabled}
      ariaKeyShortcuts={item.ariaKeyShortcuts}
      badge={item.badge}
      locked={item.locked}
      inkColor={item.inkColor}
      tabIndex={tabIndex}
      onFocus={onFocus}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onPointerLeave={handlePointerEnd}
      onContextMenu={handleContextMenu}
      onKeyDown={handleKeyDown}
      onClick={handleClick}
    />
  );
}

export interface ToolbarCapsuleProps {
  readonly entries: readonly ResolvedRowEntry[];
  readonly onActivate: (id: string, anchorRect: AnchorRect) => void;
  readonly onItemMenu?: ((id: string, anchorRect: AnchorRect) => void) | undefined;
  readonly longPressMs?: number | undefined;
  readonly orientation?: 'horizontal' | 'vertical' | undefined;
  readonly label?: string | undefined;
  readonly compact?: boolean | undefined;
  readonly syncSlot?: SyncSlotRenderer | undefined;
  readonly syncPresentation?: DocumentSyncPresentation | null | undefined;
  readonly className?: string | undefined;
  readonly style?: CSSProperties | undefined;
  readonly dockDragging?: boolean | undefined;
  readonly dockSnapping?: boolean | undefined;
  readonly onPointerDown?: ((event: PointerEvent<HTMLDivElement>) => void) | undefined;
  readonly onPointerMove?: ((event: PointerEvent<HTMLDivElement>) => void) | undefined;
  readonly onPointerUp?: ((event: PointerEvent<HTMLDivElement>) => void) | undefined;
  readonly onPointerCancel?: ((event: PointerEvent<HTMLDivElement>) => void) | undefined;
}

/**
 * Floating Tool Capsule (`components.md` §1.1): named `role="toolbar"` with roving `tabindex`,
 * `aria-orientation`, 8 pt Undo–Redo separation, item context menus, and palm-guard suppression.
 */
export function ToolbarCapsule({
  entries,
  onActivate,
  onItemMenu,
  longPressMs = 450,
  orientation = 'horizontal',
  label,
  compact = false,
  syncSlot,
  syncPresentation = null,
  className,
  style,
  dockDragging = false,
  dockSnapping = false,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: ToolbarCapsuleProps): JSX.Element {
  const barRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const hasSyncControl = Boolean(syncSlot && syncPresentation !== null);
  const rovingDisabled: boolean[] = [];
  for (const entry of entries) {
    if (entry.kind === 'item') {
      rovingDisabled.push(Boolean(entry.item.disabled));
    } else if (entry.kind === 'sync' && hasSyncControl) {
      rovingDisabled.push(false);
    }
  }
  const totalRoving = rovingDisabled.length;
  // P3 (nit 5): start on the first enabled item; when every item is disabled, keep one tab stop on index 0
  const firstEnabledIdx = rovingDisabled.findIndex((isDisabled) => !isDisabled);
  const fallbackIndex = firstEnabledIdx === -1 ? 0 : firstEnabledIdx;
  const activeIsValid =
    activeIndex !== null &&
    activeIndex >= 0 &&
    activeIndex < totalRoving &&
    rovingDisabled[activeIndex] === false;
  const clampedActive = totalRoving === 0 ? 0 : activeIsValid ? activeIndex : fallbackIndex;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const root = barRef.current;
    if (!root) return;
    const buttons = Array.from(
      root.querySelectorAll<HTMLElement>(
        '[data-roving-item]:not([disabled]):not([aria-disabled="true"])',
      ),
    );
    if (buttons.length === 0) return;

    const currentIdx = buttons.indexOf(document.activeElement as HTMLElement);
    const isVert = orientation === 'vertical';
    const nextKey = isVert ? 'ArrowDown' : 'ArrowRight';
    const prevKey = isVert ? 'ArrowUp' : 'ArrowLeft';

    let targetIdx: number | null = null;
    if (event.key === nextKey) {
      targetIdx = currentIdx === -1 ? 0 : (currentIdx + 1) % buttons.length;
    } else if (event.key === prevKey) {
      targetIdx =
        currentIdx === -1 ? buttons.length - 1 : (currentIdx - 1 + buttons.length) % buttons.length;
    } else if (event.key === 'Home') {
      targetIdx = 0;
    } else if (event.key === 'End') {
      targetIdx = buttons.length - 1;
    }

    if (targetIdx === null) return;
    event.preventDefault();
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
        const syncPos = itemIdx++;
        const rovingProps: ToolbarRovingProps = {
          tabIndex: syncPos === clampedActive ? 0 : -1,
          'data-roving-item': 'true',
          onFocus: () => {
            setActiveIndex(syncPos);
          },
        };
        rendered.push(
          <span key={`sync-${String(i)}`} data-item-id="sync" className={styles.syncWrap}>
            {syncSlot(syncPresentation, rovingProps)}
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
          <ToolbarItemButton
            item={entry.item}
            onActivate={onActivate}
            onItemMenu={onItemMenu}
            longPressMs={longPressMs}
            tabIndex={undoPos === clampedActive ? 0 : -1}
            onFocus={() => {
              setActiveIndex(undoPos);
            }}
          />
          <ToolbarItemButton
            item={next.item}
            onActivate={onActivate}
            onItemMenu={onItemMenu}
            longPressMs={longPressMs}
            tabIndex={redoPos === clampedActive ? 0 : -1}
            onFocus={() => {
              setActiveIndex(redoPos);
            }}
          />
        </div>,
      );
      i++;
      continue;
    }

    const pos = itemIdx++;
    rendered.push(
      <Fragment key={entry.item.id}>
        <ToolbarItemButton
          item={entry.item}
          onActivate={onActivate}
          onItemMenu={onItemMenu}
          longPressMs={longPressMs}
          tabIndex={pos === clampedActive ? 0 : -1}
          onFocus={() => {
            setActiveIndex(pos);
          }}
        />
      </Fragment>,
    );
  }

  const isWritingTools = label === undefined;
  const resolvedLabel = label ?? t('editor.toolsLabel');

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label={resolvedLabel}
      aria-orientation={orientation}
      data-nen-toolbar={isWritingTools ? 'writing' : undefined}
      data-palm-guarded="true"
      data-dock-dragging={dockDragging ? 'true' : undefined}
      onKeyDown={handleKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      style={style}
      className={[
        styles.island,
        styles.palmGuarded,
        compact ? styles.islandCompact : '',
        orientation === 'vertical' ? styles.islandVertical : '',
        dockDragging ? styles.islandDragging : '',
        dockSnapping ? styles.islandSnap : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {rendered}
    </div>
  );
}
