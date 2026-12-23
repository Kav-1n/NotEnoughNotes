import { useSyncExternalStore } from 'react';
import { BREAKPOINT_PX } from '@/design/tokens';

/**
 * ADR-0006 §6 continuous width classes.
 * Names are binding: `compact | medium | regular | expanded | wide`.
 */
export type WidthClass = 'compact' | 'medium' | 'regular' | 'expanded' | 'wide';

export function widthClassFor(px: number): WidthClass {
  if (px < BREAKPOINT_PX.medium) return 'compact';
  if (px < BREAKPOINT_PX.regular) return 'medium';
  if (px < BREAKPOINT_PX.expanded) return 'regular';
  if (px < BREAKPOINT_PX.wide) return 'expanded';
  return 'wide';
}

export type SidebarMode = 'pinned' | 'overlay';

/**
 * Resolves Library sidebar presentation (`D3 guidance item 13`, `01-library.md`):
 * pinned from `expanded` (>= 1024 pt) up, collapsing to an `overlay` sheet/drawer
 * below `expanded` OR whenever root font size is >= 150% (`largeText === true`).
 */
export function sidebarModeFor(widthClass: WidthClass, largeText: boolean): SidebarMode {
  if (largeText) return 'overlay';
  return widthClass === 'expanded' || widthClass === 'wide' ? 'pinned' : 'overlay';
}

export interface LayoutSnapshot {
  readonly width: number;
  readonly height: number;
  readonly widthClass: WidthClass;
  readonly largeText: boolean;
}

function readSnapshot(win: Window | undefined): LayoutSnapshot {
  const width = win ? win.innerWidth : 1180;
  const height = win ? win.innerHeight : 820;
  let largeText = false;
  if (win && typeof win.getComputedStyle === 'function') {
    const fs = Number.parseFloat(win.getComputedStyle(win.document.documentElement).fontSize);
    if (Number.isFinite(fs) && fs >= 24) {
      largeText = true;
    }
  }
  return {
    width,
    height,
    widthClass: widthClassFor(width),
    largeText,
  };
}

let currentSnapshot: LayoutSnapshot = readSnapshot(
  typeof window !== 'undefined' ? window : undefined,
);
const listeners = new Set<() => void>();

function applyRootLayoutAttributes(doc: Document, snap: LayoutSnapshot): void {
  doc.documentElement.setAttribute('data-width', snap.widthClass);
  if (snap.largeText) {
    doc.documentElement.setAttribute('data-large-text', 'true');
  } else {
    doc.documentElement.removeAttribute('data-large-text');
  }
}

function updateSnapshot(win: Window): void {
  const next = readSnapshot(win);
  applyRootLayoutAttributes(win.document, next);
  if (
    next.width === currentSnapshot.width &&
    next.height === currentSnapshot.height &&
    next.widthClass === currentSnapshot.widthClass &&
    next.largeText === currentSnapshot.largeText
  ) {
    return;
  }
  currentSnapshot = next;
  for (const fn of [...listeners]) {
    fn();
  }
}

/**
 * Starts observing viewport width & root text size, keeping `data-width` and `data-large-text`
 * updated on `document.documentElement` without remounting screens (ADR-0006 §6).
 */
export function startLayoutObserver(win: Window = window): () => void {
  updateSnapshot(win);

  const onResize = (): void => {
    updateSnapshot(win);
  };
  win.addEventListener('resize', onResize, { passive: true });

  let observer: ResizeObserver | null = null;
  let frame: number | null = null;
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      // Never restyle inside the delivery. With the compact Settings header's container query on
      // screen, WebKit delivers this before the `resize` event, so a write here was the first to
      // change the width class: the Library behind Settings re-laid out, <html> changed height after
      // it was observed, and the browser raised "ResizeObserver loop" (T14j).
      if (frame !== null) return;
      frame = win.requestAnimationFrame(() => {
        frame = null;
        updateSnapshot(win);
      });
    });
    ro.observe(win.document.documentElement);
    observer = ro;
  }

  let attrObserver: MutationObserver | null = null;
  if (typeof MutationObserver === 'function') {
    const mo = new MutationObserver(() => {
      updateSnapshot(win);
    });
    mo.observe(win.document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class'],
    });
    attrObserver = mo;
  }

  return () => {
    win.removeEventListener('resize', onResize);
    observer?.disconnect();
    if (frame !== null) win.cancelAnimationFrame(frame);
    attrObserver?.disconnect();
  };
}

function subscribeLayout(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getLayoutSnapshot(): LayoutSnapshot {
  return currentSnapshot;
}

export function useWidthClass(): WidthClass {
  return useSyncExternalStore(subscribeLayout, getLayoutSnapshot, getLayoutSnapshot).widthClass;
}

export function useViewportSize(): { readonly width: number; readonly height: number } {
  const snap = useSyncExternalStore(subscribeLayout, getLayoutSnapshot, getLayoutSnapshot);
  return { width: snap.width, height: snap.height };
}

export function useLargeText(): boolean {
  return useSyncExternalStore(subscribeLayout, getLayoutSnapshot, getLayoutSnapshot).largeText;
}
