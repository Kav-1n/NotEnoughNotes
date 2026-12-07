/**
 * Single polite live-region announcement bus (`src/ui/a11y/liveRegionBus.ts`).
 * Lives in `src/ui/` so toasts, status surfaces, and screens can announce without importing `src/app/`.
 */

export interface LiveRegionState {
  readonly message: string;
  readonly seq: number;
}

type Listener = () => void;

let state: LiveRegionState = { message: '', seq: 0 };
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of [...listeners]) {
    listener();
  }
}

/**
 * Announces a message through the app's single polite live region (ADR-0006 §9, D2f R1).
 * Empty/whitespace-only messages are ignored.
 */
export function announce(message: string): void {
  const trimmed = message.trim();
  if (!trimmed) {
    return;
  }
  state = { message: trimmed, seq: state.seq + 1 };
  emit();
}

export function getLiveRegionSnapshot(): LiveRegionState {
  return state;
}

export function subscribeLiveRegion(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Resets the live region state between unit tests. */
export function resetLiveRegion(): void {
  state = { message: '', seq: 0 };
  emit();
}
