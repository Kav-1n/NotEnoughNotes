/**
 * Ephemeral UI state store for B3 tools chrome, popovers, Focus Mode and radial palette.
 * Focus Mode is intentionally NOT persisted (B3 item 15: each editor open starts with chrome).
 */
import { useSyncExternalStore } from 'react';
import type { LockableToolId } from '@/engine/types';
import { createEmitter } from '@/lib/emitter';
import type { AnchorRect } from '@/ui/toolbar';

export type ToolsPopoverState =
  | {
      readonly kind: 'tool';
      readonly toolId: string;
      readonly focusColors?: boolean;
      readonly anchorRect: AnchorRect | null;
    }
  | {
      readonly kind: 'dock';
      readonly anchorRect: AnchorRect | null;
    };

export interface RadialOverlayState {
  readonly point: { readonly x: number; readonly y: number };
}

export interface PresetMenuState {
  readonly slotIndex: number;
  readonly presetId: string;
  readonly anchorRect: AnchorRect;
}

export interface ToolMenuState {
  readonly toolId: LockableToolId;
  readonly anchorRect: AnchorRect;
}

export interface ClearConfirmState {
  readonly count: number;
  readonly resolve: (confirmed: boolean) => void;
}

export interface PresetFeedbackState {
  readonly presetId: string;
  readonly kind: 'enter' | 'highlight';
}

export interface ToolsUiSnapshot {
  readonly focusMode: boolean;
  readonly popover: ToolsPopoverState | null;
  readonly radial: RadialOverlayState | null;
  readonly presetMenu: PresetMenuState | null;
  readonly toolMenu: ToolMenuState | null;
  readonly presetFeedback: PresetFeedbackState | null;
  readonly pipetteActive: boolean;
  readonly clearConfirm: ClearConfirmState | null;
}

const INITIAL: ToolsUiSnapshot = Object.freeze({
  focusMode: false,
  popover: null,
  radial: null,
  presetMenu: null,
  toolMenu: null,
  presetFeedback: null,
  pipetteActive: false,
  clearConfirm: null,
});

const emitter = createEmitter();
let state: ToolsUiSnapshot = INITIAL;
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

function clearFeedbackTimer(): void {
  if (feedbackTimer !== null) {
    clearTimeout(feedbackTimer);
    feedbackTimer = null;
  }
}

function setState(patch: Partial<ToolsUiSnapshot>): void {
  state = Object.freeze({ ...state, ...patch });
  emitter.emit();
}

export const toolsUiStore = {
  getSnapshot: (): ToolsUiSnapshot => state,
  subscribe: (cb: () => void) => emitter.subscribe(cb),
  reset(): void {
    clearFeedbackTimer();
    state.clearConfirm?.resolve(false);
    state = INITIAL;
    emitter.emit();
  },
  toggleFocus(): void {
    setState({
      focusMode: !state.focusMode,
      popover: null,
      presetMenu: null,
      toolMenu: null,
      radial: null,
    });
  },
  setFocus(focusMode: boolean): void {
    if (state.focusMode === focusMode) return;
    setState({ focusMode, popover: null, presetMenu: null, toolMenu: null });
  },
  openToolPopover(toolId: string, anchorRect: AnchorRect | null, focusColors = false): void {
    setState({
      popover: { kind: 'tool', toolId, focusColors, anchorRect },
      radial: null,
      presetMenu: null,
      toolMenu: null,
    });
  },
  openDockPopover(anchorRect: AnchorRect | null): void {
    setState({
      popover: { kind: 'dock', anchorRect },
      radial: null,
      presetMenu: null,
      toolMenu: null,
    });
  },
  closePopover(): void {
    if (state.popover === null) return;
    setState({ popover: null });
  },
  openRadial(point: { readonly x: number; readonly y: number }): void {
    setState({
      radial: { point },
      popover: null,
      presetMenu: null,
      toolMenu: null,
    });
  },
  closeRadial(): void {
    if (state.radial === null) return;
    setState({ radial: null });
  },
  openPresetMenu(slotIndex: number, presetId: string, anchorRect: AnchorRect): void {
    setState({
      presetMenu: { slotIndex, presetId, anchorRect },
      toolMenu: null,
      popover: null,
      radial: null,
    });
  },
  closePresetMenu(): void {
    if (state.presetMenu === null) return;
    setState({ presetMenu: null });
  },
  openToolMenu(toolId: LockableToolId, anchorRect: AnchorRect): void {
    setState({
      toolMenu: { toolId, anchorRect },
      presetMenu: null,
      popover: null,
      radial: null,
    });
  },
  closeToolMenu(): void {
    if (state.toolMenu === null) return;
    setState({ toolMenu: null });
  },
  flashPresetFeedback(presetId: string, kind: 'enter' | 'highlight'): void {
    clearFeedbackTimer();
    setState({ presetFeedback: { presetId, kind } });
    const durationMs = kind === 'enter' ? 200 : 650;
    feedbackTimer = setTimeout(() => {
      feedbackTimer = null;
      if (state.presetFeedback?.presetId === presetId && state.presetFeedback.kind === kind) {
        setState({ presetFeedback: null });
      }
    }, durationMs);
  },
  setPipetteActive(active: boolean): void {
    setState({ pipetteActive: active, ...(active ? { popover: null } : {}) });
  },
  requestClearConfirm(count: number): Promise<boolean> {
    state.clearConfirm?.resolve(false);
    return new Promise<boolean>((resolve) => {
      setState({
        clearConfirm: { count, resolve },
        popover: null,
        presetMenu: null,
        radial: null,
      });
    });
  },
  resolveClearConfirm(confirmed: boolean): void {
    const current = state.clearConfirm;
    if (current === null) return;
    setState({ clearConfirm: null });
    current.resolve(confirmed);
  },
  dismissOnPenDown(): void {
    if (state.popover === null && state.presetMenu === null && state.toolMenu === null) return;
    setState({ popover: null, presetMenu: null, toolMenu: null });
  },
};

export function useToolsUiStore<T>(selector: (s: ToolsUiSnapshot) => T): T {
  return useSyncExternalStore(
    toolsUiStore.subscribe,
    () => selector(toolsUiStore.getSnapshot()),
    () => selector(INITIAL),
  );
}
