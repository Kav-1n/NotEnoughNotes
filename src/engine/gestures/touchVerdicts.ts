/**
 * Touch verdicts for layers that read raw pointer events (T14h; B5's armed text-box placement, HF4d review). Such a
 * layer listens to the document itself instead of going through the router, so the palm shield never stands between
 * it and a palm. Before it acts on a touch it asks here what the shield made of that touch (`TouchVerdict`): a palm
 * (any reason) or a relaxed touch (HF4d: scroll, pan and pinch only) must never do what only a finger tap may do.
 *
 * `installGestures` registers its shield on the engine's overlay. The registry is keyed by that `OverlayApi` for the
 * reasons `./tapOwners.ts` gives: `createEngine` passes the same object to `installGestures` and to every extension
 * factory (`EngineExtensionContext.overlay`), and the engine never imports a feature (ADR-0002 §2). One engine has one
 * shield, so an overlay has one source; the module stays this small because it ships as its own chunk (the engine
 * and the text feature both import it).
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { TouchVerdict } from '../palm/shield';
import type { OverlayApi } from '../types';

export type { TouchVerdict } from '../palm/shield';

/**
 * What became of touch `pointerId` since its down, `null` for a touch the source never saw. Read once when a tap
 * ends, so it must be cheap and must not throw (the shield's answer is a map lookup).
 */
export type TouchVerdictSource = (pointerId: number) => TouchVerdict | null;

const sources = new WeakMap<OverlayApi, TouchVerdictSource>();

/**
 * Makes `source` answer for the engine that owns `overlay` (a later registration replaces it); the returned function
 * removes it while it still answers there, so it is safe to call twice.
 */
export function registerTouchVerdicts(
  overlay: OverlayApi,
  source: TouchVerdictSource,
): Unsubscribe {
  sources.set(overlay, source);
  return () => {
    if (sources.get(overlay) === source) sources.delete(overlay);
  };
}

/**
 * What the engine that owns `overlay` made of touch `pointerId`, or `null` when it never saw the touch (the caller
 * then keeps its behaviour from before T14h).
 */
export function touchVerdict(overlay: OverlayApi, pointerId: number): TouchVerdict | null {
  return sources.get(overlay)?.(pointerId) ?? null;
}
