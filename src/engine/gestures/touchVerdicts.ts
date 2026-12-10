/**
 * Touch verdicts for layers that read raw pointer events (T14h; B5's armed text-box placement, HF4d review). Such a
 * layer listens to the document itself instead of going through the router, so the palm shield never stands between
 * it and a palm. Before it acts on a touch it asks here what the shield made of that touch (`TouchVerdict`): a palm
 * (any reason) or a relaxed touch (HF4d: scroll, pan and pinch only) must never do what only a finger tap may do.
 *
 * `installGestures` registers its shield on the engine's overlay. The registry is keyed by that `OverlayApi` for the
 * reasons `./tapOwners.ts` gives: `createEngine` passes the same object to `installGestures` and to every extension
 * factory (`EngineExtensionContext.overlay`), and the engine never imports a feature (ADR-0002 §2).
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { TouchVerdict } from '../palm/shield';
import type { OverlayApi } from '../types';

export type { TouchVerdict } from '../palm/shield';

/**
 * What became of touch `pointerId` since its down, `null` for a touch the source never saw. Read once when a tap
 * ends, so it must be cheap; a throw is logged and counts as `null`.
 */
export type TouchVerdictSource = (pointerId: number) => TouchVerdict | null;

interface Entry {
  readonly source: TouchVerdictSource;
}

const registry = new WeakMap<OverlayApi, Set<Entry>>();

/** `'palm'` outranks `'relaxed'`, which outranks `'finger'`. */
const RANK: Readonly<Record<TouchVerdict, number>> = { finger: 0, relaxed: 1, palm: 2 };

/** Adds `source` for the engine that owns `overlay`; the returned function removes it (safe to call twice). */
export function registerTouchVerdicts(
  overlay: OverlayApi,
  source: TouchVerdictSource,
): Unsubscribe {
  const entry: Entry = { source };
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

/**
 * What the engine that owns `overlay` made of touch `pointerId`: the strongest answer of its sources, or `null` when
 * none saw the touch (the caller then keeps its behaviour from before T14h).
 */
export function touchVerdict(overlay: OverlayApi, pointerId: number): TouchVerdict | null {
  const entries = registry.get(overlay);
  if (entries === undefined) return null;
  let best: TouchVerdict | null = null;
  for (const entry of Array.from(entries)) {
    let verdict: TouchVerdict | null;
    try {
      verdict = entry.source(pointerId);
    } catch (error) {
      console.error('[engine] touch verdict failed', error);
      continue;
    }
    if (verdict !== null && (best === null || RANK[verdict] > RANK[best])) best = verdict;
  }
  return best;
}
