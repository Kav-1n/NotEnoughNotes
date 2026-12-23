/**
 * Ctrl+wheel (trackpad pinch) input for specs. One event zooms by at most one zoom step (25 px of delta is past it), so
 * a large `deltaY` is sent as a run of small events, as a trackpad does: `zoom × exp(−deltaY × 0.01)` in total.
 */
import type { Page } from './test.ts';

const STEP_PX = 22;

export async function ctrlWheel(
  page: Page,
  at: { readonly x: number; readonly y: number },
  deltaY: number,
): Promise<void> {
  await page.locator('.viewport').evaluate(
    (el, p) => {
      const g = globalThis as unknown as { WheelEvent: new (type: string, init: object) => object };
      const node = el as unknown as { dispatchEvent(event: object): boolean };
      let left = p.deltaY;
      while (left !== 0) {
        const step = Math.sign(left) * Math.min(p.stepPx, Math.abs(left));
        left -= step;
        node.dispatchEvent(
          new g.WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            ctrlKey: true,
            deltaY: step,
            clientX: p.x,
            clientY: p.y,
          }),
        );
      }
    },
    { x: at.x, y: at.y, deltaY, stepPx: STEP_PX },
  );
}
