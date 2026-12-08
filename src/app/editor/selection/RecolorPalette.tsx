/**
 * The one-row recolour palette, a satellite of the selection bar (B3s-fix ruling 5; 04-selection-objects §1.1 item 4):
 * it opens one row above or below the bar, on the side away from the box and never inside the bar, and shows
 * `HIGHLIGHTER_PALETTE` when every selected stroke is a highlighter. It stays open after a pick so colours can be
 * compared. Escape closes it and returns focus to the Recolor button; arrows move between swatches.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type JSX,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { registerOverlay } from '@/ui/overlays';
import { ColorSwatch } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { nextRovingIndex, type BarSwatch } from './barModel';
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
  /** The bar's rectangle (client px). */
  readonly anchor: BarRect;
  readonly viewport: Size;
  /** Open above the bar (the bar sits above the box) rather than below it. */
  readonly preferAbove: boolean;
  readonly rootRef: RefObject<HTMLDivElement | null>;
  readonly returnFocusRef: RefObject<HTMLElement | null>;
  readonly onPick: (swatch: BarSwatch) => void;
  readonly onClose: () => void;
}

export function RecolorPalette({
  id,
  swatches,
  highlighter,
  selectedId,
  disabled,
  anchor,
  viewport,
  preferAbove,
  rootRef,
  returnFocusRef,
  onPick,
  onClose,
}: RecolorPaletteProps): JSX.Element {
  const overlayId = useId();
  const size = useMeasuredSize(rootRef, true);
  const latestClose = useRef(onClose);
  useLayoutEffect(() => {
    latestClose.current = onClose;
  });

  // Escape (the overlay stack) closes the palette and puts focus back on Recolor; other closes leave focus where the
  // press put it. The Recolor button outlives the palette (both go when the bar goes).
  useEffect(() => {
    const el = rootRef.current;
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
      el?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:not(:disabled)') ??
      el?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    start?.focus();
    return () => {
      unregister();
      if (restoreFocus) recolor?.focus();
    };
  }, [overlayId, rootRef, returnFocusRef]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
    );
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const index = items.findIndex((b) => b === document.activeElement);
    const next = nextRovingIndex(items.length, index, event.key, rtl);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    items[next]?.focus();
  };

  const place = placeBeside(anchor, size ?? { w: 0, h: 0 }, viewport, preferAbove, 'center');
  return (
    <div
      ref={rootRef}
      id={id}
      role="group"
      aria-label={t('selection.recolor')}
      className={styles.palette}
      style={{ left: place.left, top: place.top }}
      onKeyDown={onKeyDown}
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
  );
}
