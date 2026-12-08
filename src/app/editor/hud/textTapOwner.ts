/**
 * B5's armed text-box handle owns the next one-finger tap (B5-fix ruling 3; WCAG 2.5.2 and 2.5.7). While
 * `TextSnapshot.handleArmed` is set, B5 places the box on the up-event of the next primary tap and only
 * `preventDefault()`s it, so this owner makes the gesture recogniser give that touch no `selection.selectAt`, no
 * `text.insertAt`, no long-press, no double tap and no draw-mode claim (`@/engine/gestures/tapOwners`). A 1-finger
 * scroll to the target keeps the box focused and the handle armed; a second finger still ends B5's placement and
 * pans, pinches or taps as usual.
 *
 * It sits in the app layer because the engine never imports a feature (ADR-0002 §2); it lives beside the other
 * editor-side gesture glue (`fingerDrawTip.ts`). Registered by the B12 block of `installEditor`.
 */
import type { EngineExtensionFactory } from '@/engine';
import { registerTapOwner } from '@/engine/gestures/tapOwners';
import { textStateOf } from '@/features/text';

export const TEXT_TAP_OWNER_ID = 'b12.textTapOwner';

export const textTapOwner: EngineExtensionFactory = (ctx) => ({
  destroy: registerTapOwner(
    ctx.overlay,
    () => (textStateOf(ctx.engine)?.getSnapshot().handleArmed ?? null) !== null,
  ),
});
