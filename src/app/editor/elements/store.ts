import { useSyncExternalStore } from 'react';
import type { Point } from '@/ink';

export type ElementColorMode = 'original' | 'active';

export interface StampSpot {
  readonly pageId: string;
  readonly x: number;
  readonly y: number;
  readonly count: number;
}

export interface ElementsUiState {
  readonly open: boolean;
  /** Client-space anchor point for positioning the popover, else `null`. */
  readonly anchorPoint: Point | null;
  /** Client-space target point for stamping (set ONLY when opened from `menu.context`). */
  readonly stampPoint: Point | null;
  /** Element ID whose inline rename input should focus on open (E3 toast Rename action). */
  readonly renamingId: string | null;
  /** Element ID currently being dragged from the picker onto the canvas (R1). */
  readonly draggingId: string | null;
  /** Session-only stamp colour mode (E3: no device key, defaults to `'original'`). */
  readonly colorMode: ElementColorMode;
  /** Tracks consecutive stamps at the same spot for +16 pt cascade offset. */
  readonly lastStampSpot: StampSpot | null;
}

const INITIAL_STATE: ElementsUiState = {
  open: false,
  anchorPoint: null,
  stampPoint: null,
  renamingId: null,
  draggingId: null,
  colorMode: 'original',
  lastStampSpot: null,
};

const saveToastDismissers = new Map<string, () => void>();

export function registerSaveToastDismiss(elementId: string, dismiss: () => void): void {
  saveToastDismissers.set(elementId, dismiss);
}

export function dismissSaveToast(elementId: string): void {
  const dismiss = saveToastDismissers.get(elementId);
  if (dismiss !== undefined) {
    saveToastDismissers.delete(elementId);
    dismiss();
  }
}

let state: ElementsUiState = INITIAL_STATE;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) {
    listener();
  }
}

export function getElementsUiState(): ElementsUiState {
  return state;
}

export function subscribeElementsUi(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useElementsUiState(): ElementsUiState {
  return useSyncExternalStore(subscribeElementsUi, getElementsUiState, getElementsUiState);
}

export function openElementsPopover(opts?: {
  readonly anchorPoint?: Point | null;
  readonly stampPoint?: Point | null;
  readonly renamingId?: string | null;
}): void {
  state = {
    ...state,
    open: true,
    anchorPoint: opts?.anchorPoint ?? null,
    stampPoint: opts?.stampPoint ?? null,
    renamingId: opts?.renamingId ?? null,
  };
  emit();
}

export function closeElementsPopover(): void {
  if (
    !state.open &&
    state.renamingId === null &&
    state.stampPoint === null &&
    state.draggingId === null
  ) {
    return;
  }
  state = {
    ...state,
    open: false,
    anchorPoint: null,
    stampPoint: null,
    renamingId: null,
    draggingId: null,
  };
  emit();
}

export function setElementsDraggingId(draggingId: string | null): void {
  if (state.draggingId === draggingId) {
    return;
  }
  state = { ...state, draggingId };
  emit();
}

export function setElementsRenamingId(renamingId: string | null): void {
  if (state.renamingId === renamingId) {
    return;
  }
  state = { ...state, renamingId };
  emit();
}

export function setElementsColorMode(colorMode: ElementColorMode): void {
  if (state.colorMode === colorMode) {
    return;
  }
  state = { ...state, colorMode };
  emit();
}

export function setLastStampSpot(lastStampSpot: StampSpot | null): void {
  state = { ...state, lastStampSpot };
}

export function resetElementsUiState(): void {
  saveToastDismissers.clear();
  state = INITIAL_STATE;
  emit();
}
