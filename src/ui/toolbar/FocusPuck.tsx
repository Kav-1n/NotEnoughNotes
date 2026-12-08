import {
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
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import { Icon, type IconName } from '@/ui/icons';
import type { WritingHand } from '@/ui/overlays';
import { t } from '@/ui/strings';
import styles from './Toolbar.module.css';
import type { PuckCorner } from './types';

const PUCK_DRAG_THRESHOLD_PT = 10;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function nearestCornerFor(clientX: number, clientY: number): PuckCorner {
  const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 768;
  const isLeft = clientX < vw / 2;
  const isTop = clientY < vh / 2;
  if (isTop) {
    return isLeft ? 'topLeft' : 'topRight';
  }
  return isLeft ? 'bottomLeft' : 'bottomRight';
}

const CORNER_CLASS: Record<PuckCorner, string> = {
  topLeft: styles.puckTopLeft ?? '',
  topRight: styles.puckTopRight ?? '',
  bottomLeft: styles.puckBottomLeft ?? '',
  bottomRight: styles.puckBottomRight ?? '',
};

export interface FocusPuckProps {
  /** Required long-press threshold in ms from engine config (passed by B1b). */
  readonly longPressMs: number;
  readonly onRestore: () => void;
  readonly onOpenMenu?: (() => void) | undefined;
  readonly icon?: IconName | undefined;
  readonly inkColor?: string | undefined;
  readonly label?: string | undefined;
  /** Non-writing bottom corner when `corner` is omitted: bottom-left for right-handed (default), bottom-right for left-handed (R12). */
  readonly hand?: WritingHand | undefined;
  /** Explicit safe corner (`02-editor.md` §3.3, Amendment 6). When omitted, derived from `hand`. */
  readonly corner?: PuckCorner | undefined;
  /** Enables pointer drag to any of the four safe corners; fires only if corner changed (Amendment 6). */
  readonly onDragEnd?: ((corner: PuckCorner) => void) | undefined;
  /** Rendered beside the 44x44 button toward screen centre, moving with the puck (e.g. B8 recording pill). */
  readonly accessory?: ReactNode;
  readonly className?: string | undefined;
}

/**
 * 44x44 Focus Mode Exit Puck (`TOOL-2`, `02-editor.md` §3.3, Amendment 6).
 * - Single tap restores editor chrome.
 * - Long-press (`longPressMs`) or `Shift+F10` opens its radial/context menu without leaving Focus Mode.
 * - When `onDragEnd` is supplied, dragging > 10 pt cancels long-press and snaps to the nearest safe corner.
 * - No keyboard drag; single-pointer alternative (WCAG 2.5.7) lives in B3's Focus puck corner row.
 */
export function FocusPuck({
  longPressMs,
  onRestore,
  onOpenMenu,
  icon = 'focus-mode',
  inkColor,
  label,
  hand = 'right',
  corner,
  onDragEnd,
  accessory,
  className,
}: FocusPuckProps): JSX.Element {
  const resolvedCorner: PuckCorner = corner ?? (hand === 'left' ? 'bottomRight' : 'bottomLeft');
  const isLeftCorner = resolvedCorner === 'topLeft' || resolvedCorner === 'bottomLeft';

  const timerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);
  const suppressClickRef = useRef(false);
  const pointerRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);

  const [dragOffset, setDragOffset] = useState<{ readonly x: number; readonly y: number } | null>(
    null,
  );
  const [snapping, setSnapping] = useState(false);
  const snapTimerRef = useRef<number | null>(null);

  const clearTimer = (): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(
    () => () => {
      clearTimer();
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = null;
      }
    },
    [],
  );

  const triggerSnap = (): void => {
    if (prefersReducedMotion()) {
      setSnapping(false);
      return;
    }
    setSnapping(true);
    if (snapTimerRef.current !== null) {
      window.clearTimeout(snapTimerRef.current);
    }
    snapTimerRef.current = window.setTimeout(() => {
      snapTimerRef.current = null;
      setSnapping(false);
    }, 360);
  };

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>): void => {
    if (event.button > 0) return;
    if (isTouchBlockedByPalmGuard(event)) return;

    longPressedRef.current = false;
    suppressClickRef.current = false;
    clearTimer();

    pointerRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
    };

    if (onOpenMenu && longPressMs > 0) {
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (pointerRef.current?.dragging) return;
        longPressedRef.current = true;
        onOpenMenu();
      }, longPressMs);
    }
  };

  const handlePointerMove = (event: PointerEvent<HTMLButtonElement>): void => {
    const state = pointerRef.current;
    if (state?.id !== event.pointerId) return;
    if (isTouchBlockedByPalmGuard(event)) return;

    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    const dist = Math.hypot(dx, dy);

    if (!state.dragging) {
      if (dist <= PUCK_DRAG_THRESHOLD_PT) {
        return;
      }
      clearTimer();
      if (!onDragEnd) {
        return;
      }
      state.dragging = true;
      setSnapping(false);
      if (typeof event.currentTarget.setPointerCapture === 'function') {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic events in jsdom may throw on setPointerCapture; ignore safely.
        }
      }
    }

    setDragOffset({ x: dx, y: dy });
  };

  const handlePointerUp = (event: PointerEvent<HTMLButtonElement>): void => {
    clearTimer();
    const state = pointerRef.current;
    pointerRef.current = null;

    if (!state?.dragging) {
      return;
    }

    suppressClickRef.current = true;
    setDragOffset(null);
    triggerSnap();

    if (onDragEnd) {
      const nextCorner = nearestCornerFor(event.clientX, event.clientY);
      if (nextCorner !== resolvedCorner) {
        onDragEnd(nextCorner);
      }
    }
  };

  const handlePointerCancel = (): void => {
    clearTimer();
    const wasDragging = pointerRef.current?.dragging === true;
    pointerRef.current = null;
    longPressedRef.current = false;
    suppressClickRef.current = false;
    if (wasDragging) {
      setDragOffset(null);
      setSnapping(false);
    }
  };

  const handleClick = (event: MouseEvent<HTMLButtonElement>): void => {
    if (isTouchBlockedByPalmGuard(event)) {
      event.preventDefault();
      return;
    }
    const shouldSuppress = suppressClickRef.current && event.detail !== 0;
    suppressClickRef.current = false;
    if (shouldSuppress) {
      event.preventDefault();
      return;
    }
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    onRestore();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    suppressClickRef.current = false;
    longPressedRef.current = false;
    if (event.shiftKey && event.key === 'F10' && onOpenMenu) {
      event.preventDefault();
      onOpenMenu();
    }
  };

  const wrapStyle: CSSProperties | undefined = dragOffset
    ? {
        transform: `translate3d(${String(dragOffset.x)}px, ${String(dragOffset.y)}px, 0)`,
        transition: 'none',
      }
    : undefined;

  return (
    <div
      data-testid="nen-focus-puck-wrap"
      data-corner={resolvedCorner}
      data-hand={hand}
      data-dragging={dragOffset ? 'true' : undefined}
      data-snapping={snapping ? 'true' : undefined}
      data-palm-guarded="true"
      style={wrapStyle}
      className={[
        styles.focusPuckWrap,
        styles.palmGuarded,
        CORNER_CLASS[resolvedCorner],
        isLeftCorner ? styles.focusPuckRowLeft : styles.focusPuckRowRight,
        dragOffset ? styles.focusPuckDragging : '',
        snapping && !dragOffset ? styles.focusPuckSnap : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <button
        type="button"
        data-testid="nen-focus-puck"
        data-corner={resolvedCorner}
        data-hand={hand}
        data-palm-guarded="true"
        aria-label={label ?? t('editor.exitFocus')}
        title={label ?? t('editor.exitFocus')}
        className={[styles.focusPuck, className ?? ''].filter(Boolean).join(' ')}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
      >
        <Icon name={icon} size="md" />
        {inkColor ? (
          <span
            className={styles.focusPuckDot}
            style={{ backgroundColor: inkColor }}
            aria-hidden="true"
          />
        ) : null}
      </button>
      {accessory !== undefined && accessory !== null ? (
        <div
          data-testid="nen-focus-puck-accessory"
          data-accessory-side={isLeftCorner ? 'right' : 'left'}
          className={styles.focusPuckAccessory}
        >
          {accessory}
        </div>
      ) : null}
    </div>
  );
}
