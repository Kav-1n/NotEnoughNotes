import {
  useEffect,
  useId,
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

export function computePopoverPosition(
  anchor: AnchorRect | null | undefined,
  hand: WritingHand,
  vw: number,
  vh: number,
  popoverWidth = 320,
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

  const gap = 8;
  const bottomSafe = SIZE_PX.bottomSafeMin;
  const preferredTop = anchor.bottom + gap;
  const spaceBelow = vh - bottomSafe - preferredTop;
  const spaceAbove = anchor.top - gap - minTop;
  const flipAbove = preferredTop + 200 > vh - bottomSafe && spaceAbove > spaceBelow;

  // Right-handed users write on the right -> open toward the left (non-writing side);
  // Left-handed users write on the left -> open toward the right (non-writing side).
  const preferredLeft = hand === 'right' ? anchor.right - maxW : anchor.left;
  const clampedLeft = Math.max(edge, Math.min(vw - edge - maxW, preferredLeft));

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
  showHeader = true,
  children,
  className,
}: PopoverProps): JSX.Element | null {
  const id = useId();
  const titleId = `${id}-title`;
  const containerRef = useRef<HTMLDivElement>(null);
  const [needsTabStop, setNeedsTabStop] = useState(false);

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
  const posStyle = computePopoverPosition(anchorRect, hand, vw, vh);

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
