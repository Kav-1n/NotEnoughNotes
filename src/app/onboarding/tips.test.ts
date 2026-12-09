import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestServices } from '@/test/services';
import { announce, getLiveRegionSnapshot, resetLiveRegion, subscribeLiveRegion } from '@/ui/a11y';
import { registerTipDispatcher } from '../editor/hud/fingerDrawTip';
import { createIdleGate, IDLE_QUIET_MS } from '../pwa/idleGate';
import { createTipScheduler, TIP_QUIET_MS } from './tips';

type TestServicesHandle = Awaited<ReturnType<typeof createTestServices>>;

/** A scheduler on the test services, with a spy for its toasts. */
function createScheduler(handle: TestServicesHandle) {
  const showToast = vi.fn(() => () => undefined);
  const scheduler = createTipScheduler({
    idle: handle.services.idle,
    device: handle.services.device,
    actions: handle.services.actions,
    showToast,
  });
  return { scheduler, showToast };
}

// Fake timers start after `createTestServices()` and stop before `handle.dispose()` in every test (as M11 does).
afterEach(() => {
  vi.useRealTimers();
  resetLiveRegion();
});

describe('[ONB-2] Contextual one-time tips scheduler', () => {
  it('shows a tip once when idle, records it in tips.shown, and limits to one tip per session', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      // 3 undo taps trigger tipUndo
      scheduler.recordUndoTap();
      scheduler.recordUndoTap();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(showToast).not.toHaveBeenCalled();

      scheduler.recordUndoTap();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipUndo', icon: 'sparkles' }),
      );
      expect(handle.services.device.get('tips.shown')).toEqual(['tipUndo']);

      // Second trigger in same session is suppressed (at most 1 per session)
      scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).toHaveBeenCalledTimes(1);
    } finally {
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('defers when not idle (e.g. mid-stroke or recording blocker) and shows once idle returns', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      handle.idle.setIdle(false);
      scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).not.toHaveBeenCalled();

      // Idle again: the quiet window starts now
      handle.idle.setIdle(true);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS - 1);
      expect(showToast).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipShortcuts' }),
      );
    } finally {
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('suppresses tips when tips.enabled is false or Focus mode is active', async () => {
    const handle = await createTestServices();
    let focusOn = true;
    const unregFocus = handle.services.actions.register({
      id: 'view.focusToggle',
      title: 'Focus mode',
      group: 'view',
      enabled: () => true,
      checked: () => focusOn,
      run: () => undefined,
    });
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      // Focus mode blocks tips
      scheduler.show({ id: 'tipFocus' });
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).not.toHaveBeenCalled();

      // Disable tips in Settings
      focusOn = false;
      await handle.services.device.set('tips.enabled', false);
      scheduler.show({ id: 'tipRadial' });
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).not.toHaveBeenCalled();
    } finally {
      scheduler.dispose();
      unregFocus();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('triggers tipPreviousTool on A-B-A-B switch, tipFocus on second notebook, and takes over B12 fingerDrawTip', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    const unreg = registerTipDispatcher((tip) => {
      scheduler.dispatchFingerDrawTip(tip);
    });
    vi.useFakeTimers();

    try {
      const markShown = vi.fn();
      scheduler.dispatchFingerDrawTip({
        id: 'tipFingerDraw',
        key: 'onboarding.tipFingerDraw',
        action: { key: 'settings.oneFingerDraw', run: vi.fn() },
        markShown,
      });
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(markShown).toHaveBeenCalledTimes(1);

      // Fresh session for A-B-A-B tool switching
      const second = createScheduler(handle);
      second.scheduler.recordToolSwitch('pen');
      second.scheduler.recordToolSwitch('eraser');
      second.scheduler.recordToolSwitch('pen');
      second.scheduler.recordToolSwitch('eraser');
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(second.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipPreviousTool' }),
      );
      second.scheduler.dispose();

      // Fresh session for opening a second notebook
      const third = createScheduler(handle);
      third.scheduler.recordNotebookOpened('nb-1');
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(third.showToast).not.toHaveBeenCalled();
      third.scheduler.recordNotebookOpened('nb-2');
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(third.showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipFocus' }),
      );
      third.scheduler.dispose();
    } finally {
      unreg();
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('M11: a tip queued while busy, then tips.enabled turned off before idle, shows nothing', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      handle.idle.setIdle(false);
      scheduler.recordHardwareKeypress();
      expect(showToast).not.toHaveBeenCalled();

      await handle.services.device.set('tips.enabled', false);
      handle.idle.setIdle(true);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).not.toHaveBeenCalled();
    } finally {
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('M11: never shows within 150 ms of a contact', async () => {
    const handle = await createTestServices();
    const showToast = vi.fn(() => () => undefined);
    const listeners = new Set<() => void>();
    let inContact = false;
    const schedulerStub = {
      get inContact(): boolean {
        return inContact;
      },
      subscribe: (cb: () => void) => {
        listeners.add(cb);
        return () => {
          listeners.delete(cb);
        };
      },
    };
    vi.useFakeTimers();
    const gate = createIdleGate({
      scheduler: schedulerStub,
      docStore: handle.services.docStore,
    });
    const tipScheduler = createTipScheduler({
      idle: gate,
      device: handle.services.device,
      actions: handle.services.actions,
      showToast,
    });

    try {
      inContact = true;
      for (const cb of listeners) cb();
      tipScheduler.recordHardwareKeypress();
      expect(showToast).not.toHaveBeenCalled();

      // Contact lifts: 150 ms quiet window starts
      inContact = false;
      for (const cb of listeners) cb();

      // At 100 ms (< 150 ms), still not shown
      await vi.advanceTimersByTimeAsync(IDLE_QUIET_MS - 50);
      expect(showToast).not.toHaveBeenCalled();

      // Idle at 150 ms; the live-region quiet window (T11c) runs from there
      await vi.advanceTimersByTimeAsync(50 + TIP_QUIET_MS - 1);
      expect(showToast).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(showToast).toHaveBeenCalledTimes(1);
    } finally {
      tipScheduler.dispose();
      gate.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('Ruling 17: a head tip blocked by Focus mode does not hold back an allowed tip behind it', async () => {
    const handle = await createTestServices();
    const unregFocus = handle.services.actions.register({
      id: 'view.focusToggle',
      title: 'Focus mode',
      group: 'view',
      enabled: () => true,
      checked: () => true,
      run: () => undefined,
    });
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      handle.idle.setIdle(false);
      scheduler.show({ id: 'tipUndo' });
      scheduler.show({ id: 'tipFocus', allowInFocus: true });

      handle.idle.setIdle(true);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipFocus' }),
      );
    } finally {
      scheduler.dispose();
      unregFocus();
      vi.useRealTimers();
      await handle.dispose();
    }
  });
});

describe('[ONB-2] T11c: a tip waits for a quiet live region', () => {
  it('keeps TIP_QUIET_MS at 1.5 s, the value the E2E specs mirror', () => {
    // e2e/gestures-keyboard.spec.ts and e2e/b13/onboarding.spec.ts cannot import tips.ts (its `@/ui/a11y` import pulls
    // in CSS), so each keeps a copy of this value: change those copies together with this one.
    expect(TIP_QUIET_MS).toBe(1_500);
  });

  it('waits TIP_QUIET_MS after the gate is idle, then shows exactly once', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      scheduler.recordHardwareKeypress();
      expect(showToast).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS - 1);
      expect(showToast).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipShortcuts' }),
      );
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts']);

      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 4);
      expect(showToast).toHaveBeenCalledTimes(1);
    } finally {
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('restarts the wait on every announcement, a repeated message included, so the action is heard first', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      // The action's own message can land after its keypress queued the tip (the keymap loads lazily).
      scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(10);
      announce('Undid stroke');
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS - 1);
      expect(showToast).not.toHaveBeenCalled();

      // A second Undo repeats the message; the region still counts it as new (its `seq` rises).
      announce('Undid stroke');
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS - 1);
      expect(showToast).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(showToast).toHaveBeenCalledTimes(1);

      // Once shown, later announcements start nothing.
      announce('Redid stroke');
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).toHaveBeenCalledTimes(1);
    } finally {
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('counts the wait from when the tip could show, not from an earlier announcement', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      announce('Undid stroke');
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS - 1);
      expect(showToast).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(showToast).toHaveBeenCalledTimes(1);
    } finally {
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('a busy gate at the end of the wait defers the tip to a fresh wait after the next idle', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(500);
      handle.idle.setIdle(false);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(showToast).not.toHaveBeenCalled();

      handle.idle.setIdle(true);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS - 1);
      expect(showToast).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(showToast).toHaveBeenCalledTimes(1);
    } finally {
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('a busy gate seen when another tip is queued drops the wait; the next idle starts a fresh one', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(500);
      handle.idle.setIdle(false);
      scheduler.recordUndoTap();
      scheduler.recordUndoTap();
      scheduler.recordUndoTap();
      await vi.advanceTimersByTimeAsync(500);

      // Idle again before the first wait would have ended: the fresh wait runs a full TIP_QUIET_MS from here.
      handle.idle.setIdle(true);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS - 1);
      expect(showToast).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipShortcuts' }),
      );
    } finally {
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('re-checks the guards when the wait ends: tips turned off, or a disposed scheduler, show nothing', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    const other = createScheduler(handle);
    vi.useFakeTimers();

    try {
      scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(500);
      await handle.services.device.set('tips.enabled', false);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).not.toHaveBeenCalled();

      await handle.services.device.set('tips.enabled', true);
      other.scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(500);
      other.scheduler.dispose();
      expect(vi.getTimerCount()).toBe(0);
      announce('Undid stroke');
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(other.showToast).not.toHaveBeenCalled();
      expect(handle.services.device.get('tips.shown')).toEqual([]);
    } finally {
      scheduler.dispose();
      other.scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('a wait stopped by an earlier listener while an announcement is delivered is not re-armed by its own', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();
    // Subscribed before the wait starts, so the bus calls it first: it learns the tip mid-delivery, which stops the
    // wait while the bus's copy of its listeners still holds the wait's listener.
    const stopLearning = subscribeLiveRegion(() => {
      if (getLiveRegionSnapshot().message === 'Undid stroke') {
        scheduler.recordShortcutOverlayOpened();
      }
    });

    try {
      scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(500);
      expect(vi.getTimerCount()).toBe(1);
      announce('Undid stroke');
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).not.toHaveBeenCalled();
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts']);
    } finally {
      stopLearning();
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });
});

describe('[ONB-2] T11c: opening Gestures & shortcuts counts as learning the shortcuts tip', () => {
  it('before the first keypress: records tipShortcuts, shows no toast, and leaves the session tip free', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      scheduler.recordShortcutOverlayOpened();
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts']);

      scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).not.toHaveBeenCalled();

      scheduler.recordUndoTap();
      scheduler.recordUndoTap();
      scheduler.recordUndoTap();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipUndo' }),
      );
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts', 'tipUndo']);
    } finally {
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('while the tip waits for the quiet window: drops it, and a tip queued behind keeps the running wait', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    vi.useFakeTimers();

    try {
      scheduler.recordHardwareKeypress();
      scheduler.recordUndoTap();
      scheduler.recordUndoTap();
      scheduler.recordUndoTap();
      await vi.advanceTimersByTimeAsync(1_000);
      scheduler.recordShortcutOverlayOpened();
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts']);

      // The wait that began with the keypress still ends at TIP_QUIET_MS: tipUndo takes the session's tip.
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS - 1_000 - 1);
      expect(showToast).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipUndo' }),
      );
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).toHaveBeenCalledTimes(1);
    } finally {
      scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('while the tip waits for idle, or alone in the quiet window: drops it and leaves the session tip free', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    const second = createScheduler(handle);
    vi.useFakeTimers();

    try {
      handle.idle.setIdle(false);
      scheduler.recordHardwareKeypress();
      scheduler.recordShortcutOverlayOpened();
      handle.idle.setIdle(true);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).not.toHaveBeenCalled();
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts']);

      scheduler.recordUndoTap();
      scheduler.recordUndoTap();
      scheduler.recordUndoTap();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipUndo' }),
      );

      // Next session on a device that has not learned it yet: the overlay opens mid-wait, and no wait stays armed.
      await handle.services.device.set('tips.shown', []);
      second.scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(500);
      expect(vi.getTimerCount()).toBe(1);
      second.scheduler.recordShortcutOverlayOpened();
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(second.showToast).not.toHaveBeenCalled();
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts']);
    } finally {
      scheduler.dispose();
      second.scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('after the tip has shown: changes nothing; after another tip used the session: records it, no toast', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);
    const second = createScheduler(handle);
    vi.useFakeTimers();

    try {
      scheduler.recordHardwareKeypress();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts']);

      const set = vi.spyOn(handle.services.device, 'set');
      scheduler.recordShortcutOverlayOpened();
      expect(set).not.toHaveBeenCalled();
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts']);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(showToast).toHaveBeenCalledTimes(1);
      set.mockRestore();

      // Next session: tipUndo has shown, then the overlay opens.
      await handle.services.device.set('tips.shown', []);
      second.scheduler.recordUndoTap();
      second.scheduler.recordUndoTap();
      second.scheduler.recordUndoTap();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(second.showToast).toHaveBeenCalledTimes(1);
      second.scheduler.recordShortcutOverlayOpened();
      expect(handle.services.device.get('tips.shown')).toEqual(['tipUndo', 'tipShortcuts']);
      expect(second.showToast).toHaveBeenCalledTimes(1);
    } finally {
      scheduler.dispose();
      second.scheduler.dispose();
      vi.useRealTimers();
      await handle.dispose();
    }
  });

  it('records it with tips off too, and not after dispose', async () => {
    const handle = await createTestServices();
    const { scheduler, showToast } = createScheduler(handle);

    try {
      await handle.services.device.set('tips.enabled', false);
      scheduler.recordShortcutOverlayOpened();
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts']);

      await handle.services.device.set('tips.shown', []);
      scheduler.dispose();
      scheduler.recordShortcutOverlayOpened();
      expect(handle.services.device.get('tips.shown')).toEqual([]);
      expect(showToast).not.toHaveBeenCalled();
    } finally {
      scheduler.dispose();
      await handle.dispose();
    }
  });
});
