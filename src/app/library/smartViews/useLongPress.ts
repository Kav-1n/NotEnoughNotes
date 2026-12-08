import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

/** ADR-0006 §3: long-press delay (450 ms) and max pointer drift (10 pt) before cancel. */
export const LONG_PRESS_DELAY_MS = 450;
/** ADR-0006 §3: max pointer drift (10 pt) before long-press cancels. */
export const LONG_PRESS_MAX_DRIFT_PX = 10;

export interface LongPressPoint {
  readonly x: number;
  readonly y: number;
}

export interface UseLongPressOptions {
  readonly disabled?: boolean | undefined;
  readonly onLongPress: (point: LongPressPoint) => void;
}

export interface LongPressHandlers {
  readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  readonly onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  readonly onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  readonly onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
  /** Returns `true` if a long-press just fired and the caller should skip navigation. */
  readonly consumeClickSuppression: () => boolean;
  /** Returns `true` if `contextmenu` is a duplicate from the same long-press. */
  readonly consumeContextMenuSuppression: () => boolean;
}

export function useLongPress({
  disabled = false,
  onLongPress,
}: UseLongPressOptions): LongPressHandlers {
  const timerRef = useRef<number | null>(null);
  const clearSuppressTimerRef = useRef<number | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const startRef = useRef<LongPressPoint | null>(null);
  const firedRef = useRef(false);
  const suppressClickRef = useRef(false);
  const onLongPressRef = useRef(onLongPress);
  useEffect(() => {
    onLongPressRef.current = onLongPress;
  });

  const cancel = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pointerIdRef.current = null;
    startRef.current = null;
  };

  const scheduleClearSuppressClick = () => {
    if (clearSuppressTimerRef.current !== null) {
      window.clearTimeout(clearSuppressTimerRef.current);
    }
    clearSuppressTimerRef.current = window.setTimeout(() => {
      clearSuppressTimerRef.current = null;
      suppressClickRef.current = false;
    }, 0);
  };

  useEffect(() => {
    if (disabled) {
      cancel();
    }
  }, [disabled]);

  useEffect(() => {
    const onScroll = () => {
      cancel();
    };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      cancel();
      if (clearSuppressTimerRef.current !== null) {
        window.clearTimeout(clearSuppressTimerRef.current);
        clearSuppressTimerRef.current = null;
      }
      window.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, []);

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (clearSuppressTimerRef.current !== null) {
        window.clearTimeout(clearSuppressTimerRef.current);
        clearSuppressTimerRef.current = null;
      }
      firedRef.current = false;
      suppressClickRef.current = false;
      if (disabled) return;
      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;

      cancel();
      const point: LongPressPoint = { x: event.clientX, y: event.clientY };
      pointerIdRef.current = event.pointerId;
      startRef.current = point;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        pointerIdRef.current = null;
        startRef.current = null;
        firedRef.current = true;
        suppressClickRef.current = true;
        onLongPressRef.current(point);
      }, LONG_PRESS_DELAY_MS);
    },

    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (pointerIdRef.current !== event.pointerId || startRef.current === null) return;
      const dx = event.clientX - startRef.current.x;
      const dy = event.clientY - startRef.current.y;
      if (Math.hypot(dx, dy) >= LONG_PRESS_MAX_DRIFT_PX) {
        cancel();
      }
    },

    onPointerUp(event: PointerEvent<HTMLElement>) {
      if (pointerIdRef.current === event.pointerId) {
        cancel();
      }
      if (suppressClickRef.current) {
        scheduleClearSuppressClick();
      }
    },

    onPointerCancel(event: PointerEvent<HTMLElement>) {
      if (pointerIdRef.current === event.pointerId) {
        cancel();
      }
      firedRef.current = false;
      if (suppressClickRef.current) {
        scheduleClearSuppressClick();
      }
    },

    consumeClickSuppression() {
      if (!suppressClickRef.current) return false;
      suppressClickRef.current = false;
      return true;
    },

    consumeContextMenuSuppression() {
      if (!firedRef.current) return false;
      firedRef.current = false;
      return true;
    },
  };
}

export function shouldSuppressClick(
  event: MouseEvent<HTMLElement>,
  handlers: LongPressHandlers,
): boolean {
  if (handlers.consumeClickSuppression()) {
    event.preventDefault();
    event.stopPropagation();
    return true;
  }
  return false;
}
