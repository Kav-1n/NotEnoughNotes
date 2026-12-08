/**
 * B5's armed text-box handle owns the next one-finger tap and the next Escape (B5-fix ruling 3; WCAG 2.5.2 and
 * 2.5.7). While `TextSnapshot.handleArmed` is set:
 *
 * - B5 places the box on the up-event of the next primary tap and only `preventDefault()`s it, so the tap owner makes
 *   the gesture recogniser give that touch no `selection.selectAt`, no `text.insertAt`, no long-press, no double tap
 *   and no draw-mode claim (`@/engine/gestures/tapOwners`). A 1-finger scroll to the target keeps the box focused and
 *   the handle armed; a second finger still ends B5's placement and pans, pinches or taps as usual.
 * - B5's handle, box and format bar disarm the handle on Escape and keep the edit, so the Escape owner keeps the app
 *   keymap's Escape chain, whose `text.stopEditing` would end the edit, out of the way (`Keymap.registerEscapeOwner`).
 *   With no handle armed, Escape walks the chain as before.
 *
 * Both sit in the app layer because the engine never imports a feature (ADR-0002 §2); they live beside the other
 * editor-side gesture glue (`fingerDrawTip.ts`). The B12 block of `installEditor` registers them.
 */
import type { Engine, EngineExtensionFactory, EngineExtensionRegistry } from '@/engine';
import { registerTapOwner } from '@/engine/gestures/tapOwners';
import type { Keymap } from '@/app/keyboard/lazyKeymap';
import { textStateOf } from '@/features/text';

export const TEXT_TAP_OWNER_ID = 'b12.textTapOwner';
export const TEXT_ESCAPE_OWNER_ID = 'b12.textEscapeOwner';

function handleArmed(engine: Engine): boolean {
  return (textStateOf(engine)?.getSnapshot().handleArmed ?? null) !== null;
}

const textTapOwner: EngineExtensionFactory = (ctx) => ({
  destroy: registerTapOwner(ctx.overlay, () => handleArmed(ctx.engine)),
});

/** Registers both owners as engine extensions, so every editor engine gets them; returns their removal. */
export function registerTextHandleOwners(
  extensions: Pick<EngineExtensionRegistry, 'register'>,
  keymap: Pick<Keymap, 'registerEscapeOwner'>,
): () => void {
  const offTap = extensions.register(TEXT_TAP_OWNER_ID, textTapOwner);
  const offEscape = extensions.register(TEXT_ESCAPE_OWNER_ID, (ctx) => ({
    destroy: keymap.registerEscapeOwner(() => handleArmed(ctx.engine)),
  }));
  return () => {
    offEscape();
    offTap();
  };
}
