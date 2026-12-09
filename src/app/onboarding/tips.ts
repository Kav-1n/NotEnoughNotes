import type { ActionContext, ActionRegistry } from '@/engine';
import { getLiveRegionSnapshot, subscribeLiveRegion } from '@/ui/a11y';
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
 * - Shows only once the app's single polite live region has been quiet for `TIP_QUIET_MS` while idle (T11c): the
 *   wait starts when a queued tip could show, every announcement restarts it, a busy gate seen when it ends or when
 *   another tip is queued drops it (a fresh wait follows the next idle), and every guard is checked again when it
 *   ends. Other messages are never delayed.
 * - Opening the `Gestures & shortcuts` overlay, by any route, counts as having learned `tipShortcuts` (T11c): it is
 *   added to `tips.shown` and dropped from the queue without a toast, and the session's one tip stays unused.
 */

export type TipId =
  'tipUndo' | 'tipShortcuts' | 'tipFingerDraw' | 'tipRadial' | 'tipFocus' | 'tipPreviousTool';

/**
 * How long the live region must stay quiet before a tip shows (T11c). A tip's toast announces through the same
 * single polite region as the action that triggered it, and the region keeps only the last message, so without the
 * wait the first ⌘Z's "Undid stroke" could be replaced by the shortcuts tip before VoiceOver speaks it. 1.5 s covers
 * VoiceOver picking up a change and speaking a short action message ("Undid stroke", "Redid text box") with room
 * to spare, yet keeps the tip close enough to the action that it still reads as being about it.
 */
export const TIP_QUIET_MS = 1_500;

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
  /**
   * The `Gestures & shortcuts` overlay opened (`⌘/`, the editor's More menu or the Library's shortcut-sheet
   * button): records `tipShortcuts` as learned, even with tips off, and drops it if queued, without a toast and
   * without using the session's one tip.
   */
  recordShortcutOverlayOpened(): void;
  dispose(): void;
}

const DEFAULT_ACTION_CTX: ActionContext = { screen: 'editor', source: 'toolbar' };

export function createTipScheduler(deps: TipSchedulerDeps): TipScheduler {
  let disposed = false;
  let shownInSession = false;
  let waitingController: AbortController | null = null;
  // The quiet-window wait (T11c): its timer, and the live-region subscription that restarts it.
  let quietTimer: ReturnType<typeof setTimeout> | null = null;
  let stopWatchingLiveRegion: (() => void) | null = null;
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

  function stopQuietWait(): void {
    if (quietTimer !== null) {
      clearTimeout(quietTimer);
      quietTimer = null;
    }
    stopWatchingLiveRegion?.();
    stopWatchingLiveRegion = null;
  }

  function armQuietTimer(): void {
    if (quietTimer !== null) clearTimeout(quietTimer);
    quietTimer = setTimeout(() => {
      stopQuietWait();
      drainQueue(true);
    }, TIP_QUIET_MS);
  }

  /** Starts the quiet-window wait unless one is running; each new announcement restarts it. */
  function startQuietWait(): void {
    if (quietTimer !== null) return;
    let seq = getLiveRegionSnapshot().seq;
    const unsubscribe = subscribeLiveRegion(() => {
      // The bus calls a copy of its listeners, so a wait stopped earlier in the same emit can still get this call.
      if (stopWatchingLiveRegion !== unsubscribe) return;
      const next = getLiveRegionSnapshot().seq;
      if (next === seq) return;
      seq = next;
      armQuietTimer();
    });
    stopWatchingLiveRegion = unsubscribe;
    armQuietTimer();
  }

  /** Drops both waits: the idle gate's and the quiet window's. */
  function stopWaiting(): void {
    waitingController?.abort();
    waitingController = null;
    stopQuietWait();
  }

  /**
   * Shows the head tip once it may show. `quietWindowDone` is true only when the quiet-window timer calls this;
   * otherwise an eligible tip on an idle gate starts (or keeps) the quiet-window wait.
   */
  function drainQueue(quietWindowDone = false): void {
    if (disposed || shownInSession) {
      stopWaiting();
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
        stopQuietWait();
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

      if (!quietWindowDone) {
        startQuietWait();
        return;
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

    // Nothing left to show: no wait stays armed for an empty queue.
    stopWaiting();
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

  /** Records a tip as learned without showing it; `shownInSession` stays as it is. */
  function markLearned(id: TipId): void {
    if (disposed) return;
    const currentShown = deps.device.get('tips.shown');
    if (!currentShown.includes(id)) {
      void deps.device.set('tips.shown', [...currentShown, id]);
    }
    if (!pendingIds.delete(id)) return;
    const index = pendingQueue.findIndex((request) => request.id === id);
    if (index !== -1) pendingQueue.splice(index, 1);
    // Drain again: an emptied queue drops its waits, and a tip queued behind keeps the running quiet window.
    drainQueue();
  }

  function recordShortcutOverlayOpened(): void {
    markLearned('tipShortcuts');
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    stopWaiting();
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
    recordShortcutOverlayOpened,
    dispose,
  };
}
