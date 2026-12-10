import { useLayoutEffect } from 'react';

const SECTIONING_ANCESTOR_SELECTOR = 'article, aside, main, nav, section';

function hasAccessibleName(el: HTMLElement): boolean {
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel !== null && ariaLabel.trim().length > 0) return true;
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy !== null && labelledBy.trim().length > 0) {
    const ids = labelledBy.trim().split(/\s+/);
    for (const id of ids) {
      const target = el.ownerDocument.getElementById(id);
      if (target && target.textContent.trim().length > 0) return true;
    }
  }
  return false;
}

function isAriaLandmark(el: HTMLElement): boolean {
  const role = el.getAttribute('role');
  if (role === 'main' || role === 'navigation' || role === 'complementary') return true;
  if (role === 'banner' || role === 'contentinfo' || role === 'search') return true;
  if (role === 'region' || role === 'form') return hasAccessibleName(el);
  if (role !== null && role !== '') return false;

  const tag = el.tagName;
  if (tag === 'MAIN' || tag === 'NAV' || tag === 'ASIDE') return true;
  if (tag === 'SECTION' || tag === 'FORM') return hasAccessibleName(el);
  if (tag === 'HEADER' || tag === 'FOOTER') {
    return el.parentElement?.closest(SECTIONING_ANCESTOR_SELECTOR) === null;
  }
  return false;
}

/**
 * Returns the nearest ancestor (or self) that is a genuine ARIA landmark (Q2c m2):
 * skips unnamed `[role="region"]` / `<section>` and `<header>`/`<footer>` nested inside
 * sectioning content (`article`, `aside`, `main`, `nav`, `section`).
 * Warns in dev if no landmark is found (caller falls back to `document.body`).
 */
export function closestLandmark(el: HTMLElement | null): HTMLElement | null {
  let cur: HTMLElement | null = el;
  while (cur && cur !== cur.ownerDocument.body && cur !== cur.ownerDocument.documentElement) {
    if (isAriaLandmark(cur)) {
      return cur;
    }
    cur = cur.parentElement;
  }
  if (import.meta.env.DEV) {
    console.warn(
      '[overlays] closestLandmark found no enclosing ARIA landmark; falling back to document.body.',
    );
  }
  return null;
}

export interface MenuPortalResolution {
  readonly target: HTMLElement | null;
  readonly insideModalSheet: boolean;
}

/**
 * Resolves the portal container for a floating `ContextMenu` opened from `triggerEl`:
 * - Inside a modal `Sheet` (`[role="dialog"][aria-modal="true"]`), portals into the dialog so
 *   VoiceOver and inert boundaries keep the menu reachable.
 * - Otherwise portals into `closestLandmark(triggerEl)` so the menu sits inside a landmark
 *   without inheriting `backdrop-filter` / `overflow` from a non-modal `Popover`.
 */
export function resolveMenuPortalTarget(triggerEl: HTMLElement | null): MenuPortalResolution {
  const dialogEl = triggerEl?.closest<HTMLElement>('[role="dialog"]') ?? null;
  if (dialogEl?.getAttribute('aria-modal') === 'true') {
    return { target: dialogEl, insideModalSheet: true };
  }
  return { target: closestLandmark(triggerEl), insideModalSheet: false };
}

let openSheetMenuCount = 0;

/**
 * Marks `document.documentElement[data-sheet-menu-open="true"]` while any menu is open inside
 * a modal Sheet (Q2c M1). CSS lowers `.toast` below `.scrim` (`z-index: calc(var(--z-sheet) - 1)`)
 * while this flag is active so action toasts never cover sheet menu rows, while remaining in the
 * Notifications landmark for VoiceOver and returning to `--z-toast` as soon as the menu closes.
 */
export function useSheetMenuOpen(active: boolean): void {
  useLayoutEffect(() => {
    if (!active || typeof document === 'undefined') return;
    openSheetMenuCount += 1;
    document.documentElement.setAttribute('data-sheet-menu-open', 'true');
    return () => {
      openSheetMenuCount = Math.max(0, openSheetMenuCount - 1);
      if (openSheetMenuCount === 0) {
        document.documentElement.removeAttribute('data-sheet-menu-open');
      }
    };
  }, [active]);
}
