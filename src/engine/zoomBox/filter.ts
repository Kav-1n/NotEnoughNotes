/**
 * Non-consuming `zoomBoxAdvance` stroke-end filter (INK-8; B3x item 12, ruling 7).
 *
 * Registered in `installs.ts` AFTER B12's `scribble` filter, so consumed scribble strokes never
 * reach it. Always returns `false` (never consumes a stroke). When the Zoom Box is open,
 * auto-advance is on, and the stroke ends in the right auto-advance zone, schedules a coalesced
 * frame advance on the controller (which waits until contacts end if any contact is still active).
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
      ctrl.scheduleAutoAdvance(c.pageId);
      return false;
    },
    destroy() {
      destroyed = true;
    },
  };
};
