/**
 * Module-level LIFO overlay stack manager (`src/ui/overlays/overlayStack.ts`).
 * Powers `OverlayHost`, Escape closing (unless `defaultPrevented`), focus restoration to the invoker,
 * and `closeTopOverlay(): boolean` for B12's ADR-0006 §5 Escape order.
 */

export interface OverlayEntry {
  readonly id: string;
  readonly onClose: () => void;
  readonly returnFocusTo: HTMLElement | null;
}

type Listener = () => void;

let stack: readonly OverlayEntry[] = [];
const listeners = new Set<Listener>();

function emit(): void {
  for (const fn of [...listeners]) {
    fn();
  }
}

export function registerOverlay(entry: OverlayEntry): () => void {
  stack = [...stack.filter((item) => item.id !== entry.id), entry];
  emit();
  return () => {
    const existing = stack.find((item) => item.id === entry.id);
    if (!existing) return;
    stack = stack.filter((item) => item.id !== entry.id);
    emit();
    const target = existing.returnFocusTo;
    if (target?.isConnected) {
      target.focus();
    }
  };
}

/**
 * Closes the topmost open overlay and returns `true`, or returns `false` if no overlay is open.
 * Consumed by B12's global Escape order (ADR-0006 §5).
 */
export function closeTopOverlay(): boolean {
  const top = stack[stack.length - 1];
  if (!top) {
    return false;
  }
  top.onClose();
  return true;
}

export function getOverlayStack(): readonly OverlayEntry[] {
  return stack;
}

export function subscribeOverlayStack(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Resets overlay stack state between unit tests. */
export function resetOverlayStack(): void {
  stack = [];
  emit();
}

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getAttribute('aria-hidden') !== 'true',
  );
}
