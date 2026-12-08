/** Tap select (B3s item 3). Hit order: item, else stroke; tap handlers (newest first), then `ItemKind.onTap`. */
import { TOOL } from '@/ink'; // B3x: named exception 4
import type { ActionContext } from '../actions/types';
import type { Point, TapEvent } from '../types';
import { hitAt } from './ops';
import { selectionStrings } from './strings';
import type { SelectionController } from './state';
import type { SelectionEnv } from './index';

export function selectAtPoint(
  env: SelectionEnv,
  ctrl: SelectionController,
  target: { readonly pageId: string; readonly at: Point },
  pointerType: TapEvent['pointerType'],
  ctx: ActionContext,
): void {
  const { pageId, at } = target;
  const { itemId, strokeId } = hitAt(env, pageId, at);
  const tap: TapEvent = { pageId, at, pointerType, itemId, strokeId };
  for (const handler of [...ctrl.tapHandlers()]) {
    if (handler(tap)) {
      return;
    }
  }
  // B3x: text-box tap routing and the shape-edit entry point go here (B3x extends this seam).
  if (itemId !== null) {
    const rec = env.pages.page(pageId)?.item(itemId) ?? null;
    const kind = rec === null ? undefined : env.items.get(rec.kind);
    const itemEnv = env.pages.itemEnv(pageId);
    if (
      rec !== null &&
      kind?.onTap !== undefined &&
      itemEnv !== null &&
      kind.onTap(rec, at, ctx, itemEnv)
    ) {
      return;
    }
    ctrl.api.set({ empty: false, pageId, strokeIds: [], itemIds: [itemId] });
    return;
  }
  if (strokeId !== null) {
    // B3x: named exception 4 — finger tap on a tool-6 Study Tape strip toggles it if tape.toggleAt is enabled.
    if (ctx.source === 'gesture') {
      const stroke = env.hit.stroke(pageId, strokeId);
      if (stroke !== null && stroke.tool === TOOL.tape) {
        const toggle = env.actions.get('tape.toggleAt');
        const point = ctx.point ?? env.camera.toClient(pageId, at) ?? undefined;
        const toggleCtx: ActionContext = point !== undefined ? { ...ctx, point } : ctx;
        if (toggle?.enabled(toggleCtx)) {
          void env.actions.invoke('tape.toggleAt', toggleCtx);
          return;
        }
      }
    }
    ctrl.api.set({ empty: false, pageId, strokeIds: [strokeId], itemIds: [] });
    return;
  }
  if (!ctrl.api.get().empty) {
    ctrl.api.clear();
    ctrl.announce(selectionStrings(env.strings).selectionCleared);
  }
}
