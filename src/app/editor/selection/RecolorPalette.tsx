/**
 * The recolour row (B3s-fix ruling 5; B3s-fix2 rulings 1 and 3): one bar-high row above or below the bar, on the side
 * away from the box and never inside the bar. It holds the ink swatches (`HIGHLIGHTER_PALETTE` when every selected
 * stroke is a highlighter), a divider and, while a pen stroke is selected, the Stroke width Stepper.
 * - The swatches are one tab stop with roving focus: arrows move, Home and End jump, Enter or Space picks; Tab moves
 *   on to the Stepper. The swatch equal to the selection's ink is the pressed one (`aria-pressed`).
 * - When the window is narrow the swatches scroll sideways under an edge fade, and the Stepper stays in view.
 * - It stays open after a pick so colours can be compared. Escape closes it and returns focus to the Recolor button.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type JSX,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { QUICK_WIDTHS_PT } from '@/engine/selection/constants';
import { registerOverlay } from '@/ui/overlays';
import { ColorSwatch, Stepper } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { nearestQuickWidthIndex, nextRovingIndex, quickWidthAt, type BarSwatch } from './barModel';
import { useMeasuredSize } from './hooks';
import { placeBeside, type BarRect, type Size } from './placeSelectionBar';
import styles from './SelectionActionBar.module.css';

export interface RecolorPaletteProps {
  readonly id: string;
  readonly swatches: readonly BarSwatch[];
  /** Highlighter swatches are light, so their check mark is dark. */
  readonly highlighter: boolean;
  readonly selectedId: string | null;
  readonly disabled: boolean;
  /** The selected pens' width (pt) for the Stroke width Stepper; null hides the Stepper and its divider. */
  readonly penWidth: number | null;
  readonly widthDisabled: boolean;
  /** One Stepper step: the index into the pen quick widths to re-weight to. */
  readonly onReweight: (index: number) => void;
  /** The bar's rectangle (client px). */
  readonly anchor: BarRect;
  readonly viewport: Size;
  /** Open above the bar (the bar sits above the box) rather than below it. */
  readonly preferAbove: boolean;
  /** Compact width class: the safe area starts below the compact top chrome. */
  readonly compact: boolean;
  readonly rootRef: RefObject<HTMLDivElement | null>;
  readonly returnFocusRef: RefObject<HTMLElement | null>;
  readonly onPick: (swatch: BarSwatch) => void;
  readonly onClose: () => void;
}

function swatchButtons(scroller: HTMLElement): HTMLButtonElement[] {
  return Array.from(scroller.querySelectorAll<HTMLButtonElement>('button'));
}

/**
 * The swatches' one tab stop: the last focused swatch, else the pressed one, else the first enabled one. With every
 * swatch disabled there is none, and Tab goes straight to the Stepper.
 */
function syncTabStop(scroller: HTMLElement, lastFocused: number | null): void {
  const buttons = swatchButtons(scroller);
  const enabled = buttons.filter((b) => !b.disabled);
  const last = lastFocused === null ? undefined : buttons[lastFocused];
  const stop =
    (last !== undefined && !last.disabled ? last : undefined) ??
    enabled.find((b) => b.getAttribute('aria-pressed') === 'true') ??
    enabled[0];
  for (const b of buttons) b.tabIndex = b === stop ? 0 : -1;
}

/** Marks the edges with swatches scrolled out of view (`data-fade`), which the CSS fades (D2.2). */
function syncFade(scroller: HTMLElement): void {
  const scrolled = Math.abs(scroller.scrollLeft);
  const hiddenStart = scrolled > 1;
  const hiddenEnd = scrolled + scroller.clientWidth < scroller.scrollWidth - 1;
  const rtl = getComputedStyle(scroller).direction === 'rtl';
  const left = rtl ? hiddenEnd : hiddenStart;
  const right = rtl ? hiddenStart : hiddenEnd;
  const fade = left && right ? 'both' : left ? 'left' : right ? 'right' : '';
  if (scroller.dataset.fade !== fade) scroller.dataset.fade = fade;
}

export function RecolorPalette({
  id,
  swatches,
  highlighter,
  selectedId,
  disabled,
  penWidth,
  widthDisabled,
  onReweight,
  anchor,
  viewport,
  preferAbove,
  compact,
  rootRef,
  returnFocusRef,
  onPick,
  onClose,
}: RecolorPaletteProps): JSX.Element {
  const overlayId = useId();
  const size = useMeasuredSize(rootRef, true);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<number | null>(null);
  const latestClose = useRef(onClose);
  useLayoutEffect(() => {
    latestClose.current = onClose;
  });

  // Every render: the swatches' tab stop follows the pressed swatch, and the fade follows the content.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller === null) return;
    syncTabStop(scroller, lastFocused.current);
    syncFade(scroller);
  });

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      syncFade(scroller);
    });
    observer.observe(scroller);
    return () => {
      observer.disconnect();
    };
  }, []);

  // Escape (the overlay stack) closes the palette and puts focus back on Recolor; other closes leave focus where the
  // press put it. The Recolor button outlives the palette (both go when the bar goes).
  useEffect(() => {
    const el = rootRef.current;
    const scroller = scrollerRef.current;
    const recolor = returnFocusRef.current;
    let restoreFocus = false;
    const unregister = registerOverlay({
      id: overlayId,
      onClose: () => {
        restoreFocus = true;
        latestClose.current();
      },
      returnFocusTo: null,
    });
    const start =
      scroller?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:not(:disabled)') ??
      scroller?.querySelector<HTMLButtonElement>('button:not(:disabled)') ??
      el?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    start?.focus();
    return () => {
      unregister();
      if (restoreFocus) recolor?.focus();
    };
  }, [overlayId, rootRef, returnFocusRef]);

  // Arrows, Home and End move between the swatches only; the Stepper keeps its own keys.
  const onSwatchKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const scroller = event.currentTarget;
    const items = swatchButtons(scroller).filter((b) => !b.disabled);
    const index = items.findIndex((b) => b === document.activeElement);
    if (index < 0) return;
    const rtl = getComputedStyle(scroller).direction === 'rtl';
    const next = nextRovingIndex(items.length, index, event.key, rtl);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    items[next]?.focus();
  };

  const onSwatchFocus = (event: FocusEvent<HTMLDivElement>): void => {
    const scroller = event.currentTarget;
    const target: EventTarget = event.target;
    const index = swatchButtons(scroller).findIndex((b) => b === target);
    if (index < 0) return;
    lastFocused.current = index;
    syncTabStop(scroller, index);
  };

  const place = placeBeside(
    anchor,
    size ?? { w: 0, h: 0 },
    viewport,
    preferAbove,
    'center',
    compact,
  );
  const widthIndex = penWidth === null ? 0 : nearestQuickWidthIndex(penWidth);
  return (
    <div
      ref={rootRef}
      id={id}
      role="group"
      aria-label={t('selection.recolor')}
      className={styles.palette}
      style={{ left: place.left, top: place.top }}
    >
      <div
        ref={scrollerRef}
        className={styles.swatches}
        onKeyDown={onSwatchKeyDown}
        onFocus={onSwatchFocus}
        onScroll={(event) => {
          syncFade(event.currentTarget);
        }}
      >
        {swatches.map((sw) => (
          <ColorSwatch
            key={sw.id}
            color={sw.token}
            label={t(sw.labelKey)}
            selected={sw.id === selectedId}
            checkTone={highlighter ? 'dark' : 'light'}
            disabled={disabled}
            onSelect={() => {
              onPick(sw);
            }}
          />
        ))}
      </div>
      {penWidth !== null && (
        <>
          <span className={styles.divider} aria-hidden="true" />
          <Stepper
            className={styles.rowStepper ?? ''}
            label={t('toolOptions.width')}
            value={widthIndex}
            min={0}
            max={QUICK_WIDTHS_PT.length - 1}
            displayValue={t('selection.widthValue', { value: quickWidthAt(widthIndex) })}
            disabled={widthDisabled}
            onChange={onReweight}
          />
        </>
      )}
    </div>
  );
}
