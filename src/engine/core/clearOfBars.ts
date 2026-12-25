/**
 * WCAG 2.4.11 (FOCUS-CLEAR): a control focused by Tab must not rest under the app's bars, which lie over the canvas
 * box (toolbar, page number, banners). What covers it is found by hit testing, so the engine needs no list of them.
 */

/** Screen px. */
export interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Room kept around the control: the focus ring (2 px outline, 2 px offset) and a little air. */
const RING_PX = 6;
/** Closer together than the smallest bar is high or wide (44 px), so no bar passes between two samples. */
const SAMPLE_PX = 16;
const STEP_PX = 8;

function samples(from: number, to: number): readonly number[] {
  const count = Math.max(1, Math.ceil((to - from) / SAMPLE_PX));
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
}

/** Whether any of `rect`, ring included, is under an element outside the canvas box. */
function covered(box: HTMLElement, rect: ScreenRect): boolean {
  const xs = samples(rect.left - RING_PX, rect.right + RING_PX);
  return samples(rect.top - RING_PX, rect.bottom + RING_PX).some((y) =>
    xs.some((x) => {
      const hit = box.ownerDocument.elementFromPoint(x, y);
      return hit !== null && !box.contains(hit);
    }),
  );
}

/**
 * Pans the page up or down, as little as it can, until the control at `rect` is clear; does nothing to one that is not
 * covered, and leaves the page where it was when no place within reach is clear.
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
  if (typeof box.ownerDocument.elementFromPoint !== 'function' || !covered(box, rect)) return;
  const clearAt = (dy: number): boolean => {
    const moved = { ...rect, top: rect.top - dy, bottom: rect.bottom - dy };
    return moved.top >= within.top && moved.bottom <= within.bottom && !covered(box, moved);
  };
  for (let step = STEP_PX; step < within.bottom - within.top; step += STEP_PX) {
    // Up first: most of what covers the canvas sits along its bottom.
    for (const dy of [step, -step]) {
      if (!clearAt(dy)) continue;
      const moved = pan(dy);
      // The end of the note can stop the pan short: keep it only if that is still clear.
      if (Math.abs(moved - dy) <= 1 || clearAt(moved)) return;
      pan(-moved);
    }
  }
}
