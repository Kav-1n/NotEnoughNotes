import type { ActionContext, ActionRegistry } from '@/engine';
import type { IconName } from '@/ui/icons';
import type { StringKeyWithoutParams } from '@/ui/strings';
import type { FingerDrawTip } from '../editor/hud/fingerDrawTip';
import type { IdleGate } from '../pwa';
import type { DeviceSettingsStore } from '../services/device';
import type { ToastActionInput } from '../status/toasts';

/**
 * ONB-2 contextual one-time tips scheduler (`src/app/onboarding/tips.ts`; B13 §11.4, `10-onboarding.md` §3).
 *
 * Invariants:
 * - Never shows when `tips.enabled` is false.
 * - Never shows a tip already present in `tips.shown`.
 * - Never shows mid-stroke, while unsaved, while an editable element is focused, or while any
 *   `IdleBlocker` (e.g. B8 audio recording) is busy (`services.idle.isIdle()`).
 * - Never shows in Focus mode (`actions.get('view.focusToggle')?.checked?.(ctx) === true`).
 * - At most one tip per session start and one at a time (FIFO via U1 `showToast`).
 * - Defers via `idle.whenIdle()` when triggered while not idle, re-checking every guard when idle.
 */

export type TipId =
  'tipUndo' | 'tipShortcuts' | 'tipFingerDraw' | 'tipRadial' | 'tipFocus' | 'tipPreviousTool';

export const TIP_STRING_KEYS: Readonly<Record<TipId, StringKeyWithoutParams>> = {
  tipUndo: 'onboarding.tipUndo',
  tipShortcuts: 'onboarding.tipShortcuts',
  tipFingerDraw: 'onboarding.tipFingerDraw',
  tipRadial: 'onboarding.tipRadial',
  tipFocus: 'onboarding.tipFocus',
  tipPreviousTool: 'onboarding.tipPreviousTool',
};

export interface TipRequest {
  readonly id: TipId;
  readonly key?: StringKeyWithoutParams;
  readonly action?: {
    readonly key: StringKeyWithoutParams;
    readonly run: () => void;
  };
  readonly allowInFocus?: boolean;
  readonly onShown?: () => void;
}

export interface TipSchedulerDeps {
  readonly idle: Pick<IdleGate, 'isIdle' | 'whenIdle'>;
  readonly device: Pick<DeviceSettingsStore, 'get' | 'set'>;
  readonly actions: Pick<ActionRegistry, 'get'>;
  readonly showToast: (options: {
    readonly key: StringKeyWithoutParams;
    readonly icon?: IconName;
    readonly action?: ToastActionInput;
  }) => () => void;
  readonly getActionContext?: () => ActionContext;
}

export interface TipScheduler {
  /** Enqueues a tip to show once eligible and idle. */
  show(request: TipRequest): void;
  /** B12 `registerTipDispatcher` adapter for `tipFingerDraw`. */
  dispatchFingerDrawTip(tip: FingerDrawTip): void;
  /** Event helpers for the 5 built-in ONB-2 triggers. */
  recordUndoTap(): void;
  recordHardwareKeypress(): void;
  recordToolSwitch(toolId: string): void;
  recordNotebookOpened(notebookId: string): void;
  dispose(): void;
}

const DEFAULT_ACTION_CTX: ActionContext = { screen: 'editor', source: 'toolbar' };

export function createTipScheduler(deps: TipSchedulerDeps): TipScheduler {
  let disposed = false;
  let shownInSession = false;
  let waitingController: AbortController | null = null;
  const pendingQueue: TipRequest[] = [];
  const pendingIds = new Set<TipId>();

  // Trigger counters (session-scoped)
  let undoTapCount = 0;
  let keypressSeen = false;
  let openedNotebooks = new Set<string>();
  const toolHistory: string[] = [];
  const distinctTools = new Set<string>();

  function isFocusMode(): boolean {
    const action = deps.actions.get('view.focusToggle');
    if (!action?.checked) return false;
    const ctx = deps.getActionContext ? deps.getActionContext() : DEFAULT_ACTION_CTX;
    return action.checked(ctx);
  }

  function isAlreadyShown(id: TipId): boolean {
    return deps.device.get('tips.shown').includes(id);
  }

  function isEligible(request: TipRequest): boolean {
    if (disposed) return false;
    if (shownInSession) return false;
    if (!deps.device.get('tips.enabled')) return false;
    if (isAlreadyShown(request.id)) return false;
    if (request.allowInFocus !== true && isFocusMode()) return false;
    return true;
  }

  function drainQueue(): void {
    if (disposed || shownInSession) {
      pendingQueue.length = 0;
      pendingIds.clear();
      return;
    }

    while (pendingQueue.length > 0) {
      const next = pendingQueue[0];
      if (next === undefined) return;

      if (!deps.device.get('tips.enabled') || isAlreadyShown(next.id)) {
        pendingQueue.shift();
        pendingIds.delete(next.id);
        continue;
      }

      if (!deps.idle.isIdle()) {
        if (waitingController === null) {
          waitingController = new AbortController();
          const ctrl = waitingController;
          void deps.idle.whenIdle(ctrl.signal).then(
            () => {
              if (waitingController === ctrl) {
                waitingController = null;
              }
              drainQueue();
            },
            () => {
              if (waitingController === ctrl) {
                waitingController = null;
              }
            },
          );
        }
        return;
      }

      if (!isEligible(next)) {
        // Blocked by Focus mode: drop this head tip and keep checking later queued tips (B13-fix ruling 17).
        pendingQueue.shift();
        pendingIds.delete(next.id);
        continue;
      }

      pendingQueue.shift();
      pendingIds.delete(next.id);
      shownInSession = true;

      const currentShown = deps.device.get('tips.shown');
      if (!currentShown.includes(next.id)) {
        void deps.device.set('tips.shown', [...currentShown, next.id]);
      }
      next.onShown?.();

      const key = next.key ?? TIP_STRING_KEYS[next.id];
      deps.showToast({
        key,
        icon: 'sparkles',
        ...(next.action !== undefined ? { action: next.action } : {}),
      });

      // At most one tip per session start; discard remaining queued tips for this session.
      pendingQueue.length = 0;
      pendingIds.clear();
      return;
    }
  }

  function show(request: TipRequest): void {
    if (disposed || shownInSession) return;
    if (!deps.device.get('tips.enabled')) return;
    if (isAlreadyShown(request.id)) return;
    if (pendingIds.has(request.id)) return;
    pendingIds.add(request.id);
    pendingQueue.push(request);
    drainQueue();
  }

  function dispatchFingerDrawTip(tip: FingerDrawTip): void {
    show({
      id: 'tipFingerDraw',
      key: tip.key,
      action: tip.action,
      onShown: () => {
        tip.markShown();
      },
    });
  }

  function recordUndoTap(): void {
    undoTapCount += 1;
    if (undoTapCount === 3) {
      show({ id: 'tipUndo' });
    }
  }

  function recordHardwareKeypress(): void {
    if (keypressSeen) return;
    keypressSeen = true;
    show({ id: 'tipShortcuts' });
  }

  function recordToolSwitch(toolId: string): void {
    const prev = toolHistory[toolHistory.length - 1];
    if (prev === toolId) return;
    toolHistory.push(toolId);
    distinctTools.add(toolId);

    // Alternating A -> B -> A -> B (switching between two tools twice) triggers tipPreviousTool
    if (toolHistory.length >= 4) {
      const len = toolHistory.length;
      if (
        toolHistory[len - 4] === toolHistory[len - 2] &&
        toolHistory[len - 3] === toolHistory[len - 1]
      ) {
        show({ id: 'tipPreviousTool' });
        return;
      }
    }

    // First multi-tool switching session (3+ distinct tools) triggers tipRadial
    if (distinctTools.size >= 3) {
      show({ id: 'tipRadial' });
    }
  }

  function recordNotebookOpened(notebookId: string): void {
    openedNotebooks.add(notebookId);
    if (openedNotebooks.size >= 2) {
      show({ id: 'tipFocus' });
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    waitingController?.abort();
    waitingController = null;
    pendingQueue.length = 0;
    pendingIds.clear();
    openedNotebooks = new Set();
  }

  return {
    show,
    dispatchFingerDrawTip,
    recordUndoTap,
    recordHardwareKeypress,
    recordToolSwitch,
    recordNotebookOpened,
    dispose,
  };
}
