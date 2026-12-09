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

const INTERACTIVE_TRIGGER_SELECTOR =
  'button:not([disabled]), a[href], [role="button"]:not([aria-disabled="true"]), [tabindex]:not([tabindex="-1"])';

const EXTERNAL_TRIGGER_MAX_AGE_MS = 1000;

let lastExternalTrigger: HTMLElement | null = null;
let lastExternalTriggerAt = 0;
let trackerInstalled = false;

function recordExternalTrigger(target: EventTarget | null): void {
  if (!(target instanceof HTMLElement)) return;
  const candidate = target.closest<HTMLElement>(INTERACTIVE_TRIGGER_SELECTOR);
  if (!candidate) return;
  // Ignore elements inside an already-open dialog/menu so nested or autoFocus overlays keep the opener.
  if (candidate.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
  lastExternalTrigger = candidate;
  lastExternalTriggerAt = Date.now();
}

function ensureTriggerTracker(): void {
  if (trackerInstalled || typeof document === 'undefined') return;
  trackerInstalled = true;
  document.addEventListener(
    'pointerdown',
    (ev) => {
      recordExternalTrigger(ev.target);
    },
    true,
  );
  document.addEventListener(
    'focusin',
    (ev) => {
      recordExternalTrigger(ev.target);
    },
    true,
  );
}

function resolveReturnTarget(
  explicit: HTMLElement | RefObject<HTMLElement | null> | null | undefined,
  container: HTMLElement | null,
): HTMLElement | null {
  if (explicit) {
    const el = 'current' in explicit ? explicit.current : explicit;
    if (el) return el;
  }
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (active && active !== document.body && !container?.contains(active)) {
    return active;
  }
  if (
    lastExternalTrigger?.isConnected &&
    Date.now() - lastExternalTriggerAt <= EXTERNAL_TRIGGER_MAX_AGE_MS &&
    !container?.contains(lastExternalTrigger)
  ) {
    return lastExternalTrigger;
  }
  return null;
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
  readonly returnFocusTo?: HTMLElement | RefObject<HTMLElement | null> | null | undefined;
  readonly trapFocus?: boolean;
}): void {
  const {
    id,
    open,
    onClose,
    containerRef,
    initialFocusRef,
    returnFocusTo,
    trapFocus = true,
  } = opts;

  ensureTriggerTracker();

  const onCloseRef = useRef(onClose);
  const initialFocusRefRef = useRef(initialFocusRef);
  const returnFocusToRef = useRef(returnFocusTo);
  const trapFocusRef = useRef(trapFocus);

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
    initialFocusRefRef.current = initialFocusRef;
    returnFocusToRef.current = returnFocusTo;
    trapFocusRef.current = trapFocus;
  });

  useEffect(() => {
    if (!open) return;

    const container = containerRef.current;
    const invoker = resolveReturnTarget(returnFocusToRef.current, container);
    const unregister = registerOverlay({
      id,
      onClose: () => {
        onCloseRef.current();
      },
      returnFocusTo: invoker,
    });

    const initialTarget = initialFocusRefRef.current?.current;
    const alreadyFocusedInside =
      container !== null &&
      document.activeElement instanceof HTMLElement &&
      container.contains(document.activeElement);
    if (initialTarget) {
      initialTarget.focus();
    } else if (!alreadyFocusedInside && container) {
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
