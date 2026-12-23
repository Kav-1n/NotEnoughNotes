/**
 * Camera constants (ADR-0002 §5, ADR-0006 §3 and §6, PAGE-1).
 */

/** Gap between pages and around the column, in pt (ADR-0002 §5; 02-editor §1: 24 pt). */
export const PAGE_GAP_PT = 24;

/** Maximum zoom (PAGE-1: 800 %). */
export const MAX_ZOOM = 8;

/** Absolute lower zoom bound (PAGE-1: 25 %); the effective minimum is `min(fitWidth × 0.5, 0.25)`. */
export const MIN_ZOOM_ABSOLUTE = 0.25;

/** Fraction of fit-width the minimum zoom may reach (ADR-0002 §5). */
export const MIN_ZOOM_FIT_FRACTION = 0.5;

/** Bottom overscroll after the last page, as a fraction of the viewport height (PAGE-1: at least 35 %). */
export const BOTTOM_OVERSCROLL_FRACTION = 0.35;

/** Momentum decay per ms: `v *= MOMENTUM_DECAY ** dt` (ADR-0002 §5). */
export const MOMENTUM_DECAY = 0.998;

/** Momentum stops below this speed (CSS px per ms). */
export const MOMENTUM_STOP_PX_PER_MS = 0.02;

/** Rubber-band coefficient (ADR-0002 §5; the UIScrollView constant). */
export const RUBBER_BAND = 0.55;

/**
 * Zoom step for `view.zoomIn` / `view.zoomOut`. **Provisional:** no doc defines it; flagged for Q1 (B1b item 3,
 * coordinator ruling 4).
 */
export const ZOOM_STEP = 1.25;

/**
 * Zoom factor per wheel delta pixel for ctrl/⌘+wheel and trackpad pinch: `zoom *= exp(-deltaY × factor)`.
 * **Provisional:** no doc defines it; flagged for Q1 (B1b item 3, coordinator ruling 4).
 */
export const WHEEL_ZOOM_FACTOR = 0.01;

/**
 * The largest wheel delta one event may zoom by: one `ZOOM_STEP`. A mouse-wheel notch reports about 100 px, which
 * uncapped is 2.7×; a trackpad pinch stays far below the cap.
 */
export const WHEEL_ZOOM_MAX_DELTA = Math.log(ZOOM_STEP) / WHEEL_ZOOM_FACTOR;

/** Duration of a smooth `scrollToPage` (ms); instant under reduced motion. */
export const SMOOTH_SCROLL_MS = 300;
