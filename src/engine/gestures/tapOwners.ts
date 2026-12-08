/**
 * Tap owners (B12; B5-fix ruling 3, WCAG 2.5.2 and 2.5.7). A feature that takes the next one-finger tap for itself
 * registers an owner on the engine's overlay. A touch that lands while any owner answers `true` gets no 1-finger tap
 * action (`selection.selectAt`, `text.insertAt`), no long-press, no empty-canvas double tap and no draw-mode claim
 * from the recogniser. Multi-finger taps and holds, pans, pinches and the 1-finger scroll still work; that scroll
 * leaves a focused text box focused, since a blur would end B5's edit and drop the armed handle.
 *
 * B5's armed text-box handle is the first owner: it places the box on the up-event of the next primary tap and only
 * `preventDefault()`s that up, so the recogniser has to stand aside by itself. The owners are asked at the raw
 * pointerdown, in the palm shield before the grazing buffer: B5 disarms on the raw up, before a buffered down reaches
 * the recogniser.
 *
 * The registry is keyed by the engine's `OverlayApi`, because `createEngine` passes the same object to
 * `installGestures` and to every extension factory (`EngineExtensionContext.overlay`), and the engine never imports
 * a feature (ADR-0002 §2). B5's `textStateOf` WeakMap is the precedent.
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { OverlayApi } from '../types';

/**
 * `true` while its feature takes the next one-finger tap. It is read once at each touch's down, so it must be cheap;
 * a throw is logged and counts as `false`.
 */
export type TapOwner = () => boolean;

interface Entry {
  readonly owns: TapOwner;
}

const registry = new WeakMap<OverlayApi, Set<Entry>>();

/** Adds `owns` for the engine that owns `overlay`; the returned function removes it (safe to call twice). */
export function registerTapOwner(overlay: OverlayApi, owns: TapOwner): Unsubscribe {
  const entry: Entry = { owns };
  let entries = registry.get(overlay);
  if (entries === undefined) {
    entries = new Set();
    registry.set(overlay, entries);
  }
  entries.add(entry);
  return () => {
    const current = registry.get(overlay);
    if (current?.delete(entry) !== true) return;
    if (current.size === 0) registry.delete(overlay);
  };
}

/** Some owner registered on `overlay` takes the next one-finger tap now. */
export function isTapOwned(overlay: OverlayApi): boolean {
  const entries = registry.get(overlay);
  if (entries === undefined) return false;
  for (const entry of Array.from(entries)) {
    try {
      if (entry.owns()) return true;
    } catch (error) {
      console.error('[engine] tap owner failed', error);
    }
  }
  return false;
}
