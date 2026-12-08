import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { AnchorRect } from '@/ui/overlays';

/**
 * Which sync overlay is open (B11w Deliverables 5 and 6). The fills and the Settings section open overlays here;
 * `SyncOverlays`, the one `app.overlay` fill, renders them, so a surface that unmounts (the More sheet closing, the
 * Library sidebar collapsing) never takes an open dialog with it.
 */

export type SyncPopoverSource = 'chip' | 'moreRow' | 'library' | 'settings';

export interface SyncPopoverRequest {
  readonly source: SyncPopoverSource;
  /** The control that opened it, so the popover points at it; `null` centres it. */
  readonly anchorRect: AnchorRect | null;
}

export interface SyncOverlayState {
  readonly popover: SyncPopoverRequest | null;
  /** `DriveConnectSheet` (08 §1.1), or its S8 missing-permission form. */
  readonly connectOpen: boolean;
  /** S15. */
  readonly signOutOpen: boolean;
  /** S7 was answered for the current mismatch; cleared when the mismatch ends. */
  readonly mergeAnswered: boolean;
}

const INITIAL: SyncOverlayState = {
  popover: null,
  connectOpen: false,
  signOutOpen: false,
  mergeAnswered: false,
};

export const syncOverlayStore = createStore<SyncOverlayState>(() => INITIAL);

export function useSyncOverlays<T>(selector: (state: SyncOverlayState) => T): T {
  return useStore(syncOverlayStore, selector);
}

export function openSyncPopover(source: SyncPopoverSource, anchorRect: AnchorRect | null): void {
  syncOverlayStore.setState({ popover: { source, anchorRect } });
}

export function closeSyncPopover(): void {
  syncOverlayStore.setState({ popover: null });
}

/** Opens the connect sheet in place of the popover. */
export function openDriveConnect(): void {
  syncOverlayStore.setState({ connectOpen: true, popover: null });
}

export function closeDriveConnect(): void {
  syncOverlayStore.setState({ connectOpen: false });
}

/** S15 stacks above the popover; confirming closes both. */
export function openSignOutConfirm(): void {
  syncOverlayStore.setState({ signOutOpen: true });
}

export function closeSignOutConfirm(): void {
  syncOverlayStore.setState({ signOutOpen: false });
}

export function setMergeAnswered(mergeAnswered: boolean): void {
  if (syncOverlayStore.getState().mergeAnswered !== mergeAnswered) {
    syncOverlayStore.setState({ mergeAnswered });
  }
}

export function resetSyncOverlays(): void {
  syncOverlayStore.setState(INITIAL, true);
}

/**
 * The on-screen rect of the control inside `element` (the first button, else the element itself), copied into a
 * plain object so the popover keeps its position after the control re-renders.
 */
export function anchorOf(element: Element | null): AnchorRect | null {
  if (element === null) {
    return null;
  }
  const target = element.querySelector('button, a') ?? element;
  const rect = target.getBoundingClientRect();
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}
