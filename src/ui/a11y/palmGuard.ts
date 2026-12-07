import { useSyncExternalStore } from 'react';

export const PEN_ACTIVE_ATTR = 'data-pen-active';

export function isPenActive(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): boolean {
  if (!doc) return false;
  return doc.documentElement.getAttribute(PEN_ACTIVE_ATTR) === 'true';
}

export function setPenActive(
  active: boolean,
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): void {
  if (!doc) return;
  if (active) {
    doc.documentElement.setAttribute(PEN_ACTIVE_ATTR, 'true');
  } else {
    doc.documentElement.removeAttribute(PEN_ACTIVE_ATTR);
  }
}

function subscribePenActive(onStoreChange: () => void): () => void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return () => undefined;
  }
  const observer = new MutationObserver(() => {
    onStoreChange();
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [PEN_ACTIVE_ATTR],
  });
  return () => {
    observer.disconnect();
  };
}

/**
 * React hook tracking root `[data-pen-active="true"]` set by the input layer (B1b/B12)
 * while an Apple Pencil contact is active or in post-pen touch lockout (ADR-0006 §2, D2f R12).
 */
export function usePalmGuard(): boolean {
  return useSyncExternalStore(
    subscribePenActive,
    () => isPenActive(),
    () => false,
  );
}

/**
 * Returns true if an incoming pointer/touch event should be ignored by chrome because
 * Apple Pencil is currently active or in post-pen touch lockout.
 */
export function isTouchBlockedByPalmGuard(event: unknown, doc?: Document): boolean {
  if (!isPenActive(doc)) {
    return false;
  }
  const obj = event as
    | { readonly pointerType?: unknown; readonly nativeEvent?: { readonly pointerType?: unknown } }
    | null
    | undefined;
  const pt = obj?.pointerType ?? obj?.nativeEvent?.pointerType;
  return pt === 'touch' || pt === undefined;
}
