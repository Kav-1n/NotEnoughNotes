/**
 * WCAG 2.4.11 (FOCUS-CLEAR): a control focused by Tab must not rest under the app's bars, which lie over the canvas
 * box (toolbar, page number, banners). Their boxes are read off the DOM once per call, so the engine needs no list of
 * them, and the pan is worked out from those rectangles.
 */

/** Screen px. */
export interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * Marks what is placed from the page's content (the text format bar, the selection bar): it moves with the page, so
 * panning cannot clear a control of it.
 */
const FOLLOWS_PAGE = 'data-nen-follows-page';
/** Room kept around the control: the focus ring (2 px outline, 2 px offset) and a little air. */
const RING_PX = 6;
/** One hit test per box found, to see that it lies over the canvas; never more than this. */
const MAX_HIT_TESTS = 200;

/**
 * The boxes lying over the canvas box: the outermost elements outside it that take pointer events and are above it.
 * What takes none (a bar's full-screen layer) is looked into instead.
 */
function barBoxes(box: HTMLElement): readonly ScreenRect[] {
  const doc = box.ownerDocument;
  const view = doc.defaultView;
  if (view === null) return [];
  const canvas = box.getBoundingClientRect();
  const found: ScreenRect[] = [];
  let tests = 0;
  const visit = (element: Element): void => {
    if (element === box || element.hasAttribute(FOLLOWS_PAGE)) return;
    if (!element.contains(box)) {
      const style = view.getComputedStyle(element);
      if (style.display === 'none') return;
      const at = element.getBoundingClientRect();
      if (style.pointerEvents !== 'none' && at.width > 0 && at.height > 0) {
        const left = Math.max(at.left, canvas.left);
        const right = Math.min(at.right, canvas.right);
        const top = Math.max(at.top, canvas.top);
        const bottom = Math.min(at.bottom, canvas.bottom);
        if (left >= right || top >= bottom || tests >= MAX_HIT_TESTS) return;
        tests += 1;
        const hit = doc.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        if (hit !== null && !box.contains(hit)) {
          found.push(at);
          return;
        }
      }
    }
    for (const child of element.children) visit(child);
  };
  visit(doc.body);
  return found;
}

/**
 * Pans the page up or down, as little as it can, until the control at `rect` is clear; does nothing to one that is not
 * covered. Where the end of the note stops every such pan short, keeps the one that leaves the control least covered,
 * and leaves the page where it was when none covers it less.
 *
 * @param within the part of the canvas box on screen.
 * @param pan pans by CSS px (positive moves the content up) and returns how far the content did move.
 */
export function panClearOfBars(
  box: HTMLElement,
  rect: ScreenRect,
  within: ScreenRect,
  pan: (dyPx: number) => number,
): void {
  if (typeof box.ownerDocument.elementFromPoint !== 'function') return;
  const bars = barBoxes(box);
  const left = rect.left - RING_PX;
  const right = rect.right + RING_PX;
  const top = rect.top - RING_PX;
  const bottom = rect.bottom + RING_PX;
  /** How much of the control, ring included, is under a bar once the content has moved up by `dy`. */
  const under = (dy: number): number =>
    bars.reduce(
      (sum, bar) =>
        sum +
        Math.max(0, Math.min(right, bar.right) - Math.max(left, bar.left)) *
          Math.max(0, Math.min(bottom - dy, bar.bottom) - Math.max(top - dy, bar.top)),
      0,
    );
  const before = under(0);
  if (before === 0) return;
  const inView = (dy: number): boolean =>
    rect.top - dy >= within.top && rect.bottom - dy <= within.bottom;
  // The nearest clear places are against a bar's edge; a pixel more, for the camera's snapping to device pixels.
  const places = bars
    .flatMap((bar) => [Math.ceil(bottom - bar.top) + 1, Math.floor(top - bar.bottom) - 1])
    .filter((dy) => inView(dy) && under(dy) === 0)
    // Up first where both are as near: most of what covers the canvas sits along its bottom.
    .sort((a, b) => Math.abs(a) - Math.abs(b) || b - a);
  let best = { dy: 0, under: before };
  for (const dy of places) {
    const moved = pan(dy);
    // The end of the note can stop the pan short.
    if (Math.abs(moved - dy) <= 1) return;
    if (inView(moved) && under(moved) < best.under) best = { dy: moved, under: under(moved) };
    pan(-moved);
  }
  if (best.dy !== 0) pan(best.dy);
}
