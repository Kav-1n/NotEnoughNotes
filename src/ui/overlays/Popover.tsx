import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type ReactNode,
} from 'react';
import { SIZE_PX } from '@/design/tokens';
import { useOverlayBehavior } from './OverlayHost';
import { getFocusableElements } from './overlayStack';
import styles from './Overlays.module.css';
import { Sheet } from './Sheet';

export type WritingHand = 'right' | 'left';

/**
 * Which side of the anchor a popover opens on: `auto` keeps the default (below, flipping above near the bottom);
 * `above` and `below` name the preferred side, e.g. the side of a selection bar away from the box (B3s-fix2 ruling 2).
 */
export type PopoverSide = 'auto' | 'above' | 'below';

export interface AnchorRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export interface PopoverProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly anchorRect?: AnchorRect | null;
  /** Opens toward the non-writing side (left for right-handed, right for left-handed; D2f R12). */
  readonly hand?: WritingHand;
  readonly compact?: boolean;
  /** The preferred side of `anchorRect` (default `auto`). */
  readonly side?: PopoverSide;
  /** Expected width in pt when a caller overrides `.popover`'s default 320 pt width (T10b RC3-3). */
  readonly width?: number;
  readonly showHeader?: boolean;
  readonly children: ReactNode;
  readonly className?: string;
}

function detectCompact(): boolean {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-width');
    if (attr) return attr === 'compact';
  }
  if (typeof window !== 'undefined') {
    return window.innerWidth < 507;
  }
  return false;
}

/**
 * The position of a popover next to `anchor`, 8 px (`space.2`) away. With `side` `above` or `below`, it opens on that
 * side while the room there shows at least half of its `height` (whole when it fits), else on the roomier side. Either
 * way it stays below the top chrome and is capped to the room on its side (`maxHeight`), where it scrolls, so it never
 * covers its anchor. `auto` keeps the default placement.
 */
export function computePopoverPosition(
  anchor: AnchorRect | null | undefined,
  hand: WritingHand,
  vw: number,
  vh: number,
  popoverWidth = 320,
  side: PopoverSide = 'auto',
  height = 0,
): CSSProperties {
  const edge = SIZE_PX.edgeBand;
  const maxW = Math.min(popoverWidth, Math.max(200, vw - 2 * edge));
  const minTop = Math.max(edge, SIZE_PX.windowControlClearanceHeight + 4);

  if (!anchor) {
    const left =
      hand === 'right'
        ? Math.max(edge, Math.min(vw - edge - maxW, Math.round((vw - maxW) / 2)))
        : Math.max(edge, vw - edge - maxW);
    return {
      insetBlockStart: `${String(minTop + 36)}px`,
      insetInlineStart: `${String(left)}px`,
    };
  }

  // Right-handed users write on the right -> open toward the left (non-writing side);
  // Left-handed users write on the left -> open toward the right (non-writing side).
  const preferredLeft = hand === 'right' ? anchor.right - maxW : anchor.left;
  const clampedLeft = Math.max(edge, Math.min(vw - edge - maxW, preferredLeft));

  if (side !== 'auto') {
    // Below the top tool pill (the edge band plus one toolbar) and above the bottom safe band.
    const safeTop = Math.max(minTop, edge + SIZE_PX.toolbarHeight);
    const belowTop = Math.max(anchor.bottom + 8, safeTop);
    const roomAbove = Math.max(0, anchor.top - 8 - safeTop);
    const roomBelow = Math.max(0, vh - SIZE_PX.bottomSafeMin - belowTop);
    const named = side === 'above';
    const mine = named ? roomAbove : roomBelow;
    const other = named ? roomBelow : roomAbove;
    const above = named === (mine >= height / 2 || mine >= other);
    return {
      ...(above
        ? { insetBlockEnd: `${String(Math.round(vh - anchor.top + 8))}px` }
        : { insetBlockStart: `${String(Math.round(belowTop))}px` }),
      insetInlineStart: `${String(Math.round(clampedLeft))}px`,
      // Capped to the room on its side as well as by `.popover`'s own cap.
      maxHeight: `min(${String(Math.round(above ? roomAbove : roomBelow))}px, 60vh, calc(var(--vv-height, 100dvh) - 96px))`,
    };
  }

  const gap = 8;
  const bottomSafe = SIZE_PX.bottomSafeMin;
  const preferredTop = anchor.bottom + gap;
  const spaceBelow = vh - bottomSafe - preferredTop;
  const spaceAbove = anchor.top - gap - minTop;
  const flipAbove = preferredTop + 200 > vh - bottomSafe && spaceAbove > spaceBelow;

  if (flipAbove) {
    const insetBlockEnd = Math.max(bottomSafe, vh - anchor.top + gap);
    const space = Math.max(0, vh - insetBlockEnd - minTop);
    return {
      insetBlockEnd: `${String(Math.round(insetBlockEnd))}px`,
      insetInlineStart: `${String(Math.round(clampedLeft))}px`,
      '--popover-space': `${String(Math.round(space))}px`,
    } as CSSProperties;
  }

  const top = Math.max(minTop, preferredTop);
  const space = Math.max(0, vh - bottomSafe - top);
  return {
    insetBlockStart: `${String(Math.round(top))}px`,
    insetInlineStart: `${String(Math.round(clampedLeft))}px`,
    '--popover-space': `${String(Math.round(space))}px`,
  } as CSSProperties;
}

export function Popover({
  open,
  onClose,
  title,
  anchorRect,
  hand = 'right',
  compact,
  side = 'auto',
  width = 320,
  showHeader = true,
  children,
  className,
}: PopoverProps): JSX.Element | null {
  const id = useId();
  const titleId = `${id}-title`;
  const containerRef = useRef<HTMLDivElement>(null);
  const [needsTabStop, setNeedsTabStop] = useState(false);
  const [naturalHeight, setNaturalHeight] = useState(0);
  const [measuredWidth, setMeasuredWidth] = useState(0);

  const isCompact = compact ?? detectCompact();

  useOverlayBehavior({
    id,
    open: open && !isCompact,
    onClose,
    containerRef,
    trapFocus: false,
  });

  useEffect(() => {
    if (!open || isCompact || !containerRef.current) return;
    setNeedsTabStop(getFocusableElements(containerRef.current).length === 0);
  }, [open, isCompact, children]);

  // Measure actual rendered width (so wider callers like Elements 340 pt keep the 20 pt edge band)
  // and natural height when a named side is used.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!open || isCompact || !el) return;
    const rectW = Math.ceil(el.getBoundingClientRect().width);
    if (rectW > 0 && rectW !== measuredWidth) {
      setMeasuredWidth(rectW);
    }
    if (side !== 'auto') {
      setNaturalHeight(Math.ceil(el.scrollHeight + el.offsetHeight - el.clientHeight));
    }
  }, [open, isCompact, side, width, children, measuredWidth]);

  if (!open) {
    return null;
  }

  if (isCompact) {
    return (
      <Sheet open={open} onClose={onClose} title={title} detent="medium" compact>
        {children}
      </Sheet>
    );
  }

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1180;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 820;
  const effectiveWidth = measuredWidth > 0 ? measuredWidth : width;
  const posStyle = computePopoverPosition(
    anchorRect,
    hand,
    vw,
    vh,
    effectiveWidth,
    side,
    naturalHeight,
  );

  return (
    <>
      <div
        className={styles.popoverBackdrop}
        aria-hidden="true"
        onMouseDown={(ev) => {
          ev.preventDefault();
          onClose();
        }}
      />
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby={showHeader ? titleId : undefined}
        aria-label={showHeader ? undefined : title}
        tabIndex={needsTabStop ? 0 : -1}
        data-hand={hand}
        style={posStyle}
        className={[styles.popover, className ?? ''].filter(Boolean).join(' ')}
      >
        {showHeader ? (
          <div className={styles.popoverHead}>
            <h2 id={titleId} className={styles.popoverTitle}>
              {title}
            </h2>
          </div>
        ) : null}
        {children}
      </div>
    </>
  );
}
