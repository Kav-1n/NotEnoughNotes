import {
  useEffect,
  useLayoutEffect,
  useRef,
  type JSX,
  type ReactNode,
  type RefObject,
} from 'react';
import { closeTopOverlay, getFocusableElements, registerOverlay } from './overlayStack';

export interface OverlayHostProps {
  readonly children?: ReactNode;
}

/**
 * Single root overlay host rendered once inside `App`.
 * Handles Escape key dismissal for the topmost overlay unless `event.defaultPrevented` is true.
 */
export function OverlayHost({ children }: OverlayHostProps): JSX.Element {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      if (closeTopOverlay()) {
        event.preventDefault();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div id="nen-overlay-host" data-overlay-host="true">
      {children}
    </div>
  );
}

/**
 * Shared overlay lifecycle hook: registers in the LIFO stack, moves focus into the overlay,
 * traps Tab cycling when `trapFocus` is true, and restores focus to the invoker on close.
 * Callback and option refs keep parent re-renders from unregistering, re-ordering, or resetting focus (F1).
 */
export function useOverlayBehavior(opts: {
  readonly id: string;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly containerRef: RefObject<HTMLElement | null>;
  readonly initialFocusRef?: RefObject<HTMLElement | null> | undefined;
  readonly trapFocus?: boolean;
}): void {
  const { id, open, onClose, containerRef, initialFocusRef, trapFocus = true } = opts;

  const onCloseRef = useRef(onClose);
  const initialFocusRefRef = useRef(initialFocusRef);
  const trapFocusRef = useRef(trapFocus);

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
    initialFocusRefRef.current = initialFocusRef;
    trapFocusRef.current = trapFocus;
  });

  useEffect(() => {
    if (!open) return;

    const invoker = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const unregister = registerOverlay({
      id,
      onClose: () => {
        onCloseRef.current();
      },
      returnFocusTo: invoker,
    });

    const container = containerRef.current;
    const initialTarget = initialFocusRefRef.current?.current;
    if (initialTarget) {
      initialTarget.focus();
    } else if (container) {
      const focusables = getFocusableElements(container);
      const first = focusables[0];
      if (first) {
        first.focus();
      } else {
        container.focus();
      }
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (!trapFocusRef.current || event.key !== 'Tab' || !containerRef.current) return;
      const focusables = getFocusableElements(containerRef.current);
      if (focusables.length === 0) {
        event.preventDefault();
        containerRef.current.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      unregister();
    };
  }, [id, open, containerRef]);
}
