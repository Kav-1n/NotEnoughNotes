import { describe, expect, it, vi } from 'vitest';
import { createTestServices } from '@/test/services';
import { registerTipDispatcher } from '../editor/hud/fingerDrawTip';
import { createTipScheduler } from './tips';

describe('[ONB-2] Contextual one-time tips scheduler', () => {
  it('shows a tip once when idle, records it in tips.shown, and limits to one tip per session', async () => {
    const handle = await createTestServices();
    const showToast = vi.fn(() => () => undefined);
    const scheduler = createTipScheduler({
      idle: handle.services.idle,
      device: handle.services.device,
      actions: handle.services.actions,
      showToast,
    });

    try {
      // 3 undo taps trigger tipUndo
      scheduler.recordUndoTap();
      scheduler.recordUndoTap();
      expect(showToast).not.toHaveBeenCalled();

      scheduler.recordUndoTap();
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipUndo', icon: 'sparkles' }),
      );
      expect(handle.services.device.get('tips.shown')).toEqual(['tipUndo']);

      // Second trigger in same session is suppressed (at most 1 per session)
      scheduler.recordHardwareKeypress();
      expect(showToast).toHaveBeenCalledTimes(1);
    } finally {
      scheduler.dispose();
      await handle.dispose();
    }
  });

  it('defers when not idle (e.g. mid-stroke or recording blocker) and shows once idle returns', async () => {
    const handle = await createTestServices();
    const showToast = vi.fn(() => () => undefined);
    const scheduler = createTipScheduler({
      idle: handle.services.idle,
      device: handle.services.device,
      actions: handle.services.actions,
      showToast,
    });

    try {
      handle.idle.setIdle(false);
      scheduler.recordHardwareKeypress();
      expect(showToast).not.toHaveBeenCalled();

      handle.idle.setIdle(true);
      await vi.waitFor(() => {
        expect(showToast).toHaveBeenCalledTimes(1);
      });
      expect(showToast).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipShortcuts' }),
      );
    } finally {
      scheduler.dispose();
      await handle.dispose();
    }
  });

  it('suppresses tips when tips.enabled is false or Focus mode is active', async () => {
    const handle = await createTestServices();
    const showToast = vi.fn(() => () => undefined);
    let focusOn = true;
    const unregFocus = handle.services.actions.register({
      id: 'view.focusToggle',
      title: 'Focus mode',
      group: 'view',
      enabled: () => true,
      checked: () => focusOn,
      run: () => undefined,
    });

    const scheduler = createTipScheduler({
      idle: handle.services.idle,
      device: handle.services.device,
      actions: handle.services.actions,
      showToast,
    });

    try {
      // Focus mode blocks tips
      scheduler.show({ id: 'tipFocus' });
      expect(showToast).not.toHaveBeenCalled();

      // Disable tips in Settings
      focusOn = false;
      await handle.services.device.set('tips.enabled', false);
      scheduler.show({ id: 'tipRadial' });
      expect(showToast).not.toHaveBeenCalled();
    } finally {
      scheduler.dispose();
      unregFocus();
      await handle.dispose();
    }
  });

  it('triggers tipPreviousTool on A-B-A-B switch, tipFocus on second notebook, and takes over B12 fingerDrawTip', async () => {
    const handle = await createTestServices();
    const showToast = vi.fn(() => () => undefined);
    const scheduler = createTipScheduler({
      idle: handle.services.idle,
      device: handle.services.device,
      actions: handle.services.actions,
      showToast,
    });
    const unreg = registerTipDispatcher((tip) => {
      scheduler.dispatchFingerDrawTip(tip);
    });

    try {
      const markShown = vi.fn();
      scheduler.dispatchFingerDrawTip({
        id: 'tipFingerDraw',
        key: 'onboarding.tipFingerDraw',
        action: { key: 'settings.oneFingerDraw', run: vi.fn() },
        markShown,
      });
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(markShown).toHaveBeenCalledTimes(1);

      // Fresh session for A-B-A-B tool switching
      const showToast2 = vi.fn(() => () => undefined);
      const s2 = createTipScheduler({
        idle: handle.services.idle,
        device: handle.services.device,
        actions: handle.services.actions,
        showToast: showToast2,
      });
      s2.recordToolSwitch('pen');
      s2.recordToolSwitch('eraser');
      s2.recordToolSwitch('pen');
      s2.recordToolSwitch('eraser');
      expect(showToast2).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipPreviousTool' }),
      );
      s2.dispose();

      // Fresh session for opening a second notebook
      const showToast3 = vi.fn(() => () => undefined);
      const s3 = createTipScheduler({
        idle: handle.services.idle,
        device: handle.services.device,
        actions: handle.services.actions,
        showToast: showToast3,
      });
      s3.recordNotebookOpened('nb-1');
      expect(showToast3).not.toHaveBeenCalled();
      s3.recordNotebookOpened('nb-2');
      expect(showToast3).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'onboarding.tipFocus' }),
      );
      s3.dispose();
    } finally {
      unreg();
      scheduler.dispose();
      await handle.dispose();
    }
  });
});
