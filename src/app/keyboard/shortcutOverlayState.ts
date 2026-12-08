/**
 * Open state of the `Gestures & shortcuts` overlay (B12 item 6). `help.shortcuts` (`⌘/`), the editor's More menu
 * entry and B9's Library shortcut-sheet button all call `toggle`/`open`; `ShortcutOverlayHost` renders the lazy
 * dialog while it is open.
 */
import { useSyncExternalStore } from 'react';

export type ShortcutOverlayTab = 'keyboard' | 'touch';

export interface ShortcutOverlayState {
  readonly open: boolean;
  readonly tab: ShortcutOverlayTab;
}

const CLOSED: ShortcutOverlayState = Object.freeze({ open: false, tab: 'keyboard' });

let state: ShortcutOverlayState = CLOSED;
const listeners = new Set<() => void>();

function publish(next: ShortcutOverlayState): void {
  if (next.open === state.open && next.tab === state.tab) return;
  state = next;
  for (const listener of [...listeners]) listener();
}

export function openShortcutOverlay(tab: ShortcutOverlayTab = 'keyboard'): void {
  publish({ open: true, tab });
}

export function closeShortcutOverlay(): void {
  publish({ open: false, tab: state.tab });
}

export function toggleShortcutOverlay(): void {
  if (state.open) closeShortcutOverlay();
  else openShortcutOverlay();
}

export function setShortcutOverlayTab(tab: ShortcutOverlayTab): void {
  publish({ open: state.open, tab });
}

export function getShortcutOverlayState(): ShortcutOverlayState {
  return state;
}

export function subscribeShortcutOverlay(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Closes the overlay and forgets the last tab (`compose().dispose()` and tests). */
export function resetShortcutOverlay(): void {
  publish(CLOSED);
}

export function useShortcutOverlayState(): ShortcutOverlayState {
  return useSyncExternalStore(
    subscribeShortcutOverlay,
    getShortcutOverlayState,
    getShortcutOverlayState,
  );
}
