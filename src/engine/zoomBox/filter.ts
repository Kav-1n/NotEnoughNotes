/**
 * Non-consuming `zoomBoxAdvance` stroke-end filter (INK-8; B3x item 12).
 *
 * Registered in `installs.ts` AFTER B12's `scribble` filter, so consumed scribble strokes never
 * reach it. Always returns `false` (never consumes a stroke). When the Zoom Box is open,
 * auto-advance is on, and the stroke ends in the right auto-advance zone, schedules a frame
 * advance right after the stroke commits, never during an active contact.
 */
import type { StrokeEndCandidate, StrokeFilterFactory } from '../types';
import { zoomBoxControllerFor } from './controller';
import { shouldAutoAdvance } from './math';

export const ZOOM_BOX_FILTER_ID = 'zoomBoxAdvance';

export const createZoomBoxAdvanceFilter: StrokeFilterFactory = (ctx) => {
  let destroyed = false;

  return {
    onStrokeEnd(c: StrokeEndCandidate): boolean {
      if (destroyed) return false;
      const ctrl = zoomBoxControllerFor(ctx.engine);
      if (ctrl === undefined) return false;
      const snap = ctrl.snapshot();
      if (!snap.open || !snap.autoAdvance || snap.frame === null || snap.pageId !== c.pageId) {
        return false;
      }
      if (!shouldAutoAdvance(c.bounds, snap.frame)) {
        return false;
      }
      queueMicrotask(() => {
        if (destroyed) return;
        const live = ctrl.snapshot();
        if (live.open && live.autoAdvance && !live.inContact && live.pageId === c.pageId) {
          ctrl.advance();
        }
      });
      return false;
    },
    destroy() {
      destroyed = true;
    },
  };
};
