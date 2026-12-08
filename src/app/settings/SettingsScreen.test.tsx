// @vitest-environment jsdom
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestServices } from '@/test/services';
import { LOCAL_ORIGIN } from '@/model';
import { createRecordingContext } from '@/test/recordingContext';
import { registerOverlay, resetOverlayStack } from '@/ui/overlays';
import { PALM_SLIDERS } from '../keyboard/settingsRows';
import type { TestPadSession, TestPadSnapshot } from '../keyboard/testPad';
import * as reopenMod from '../onboarding/reopen';
import { pwaStatus } from '../pwaEvents';
import type { Router, Route } from '../router';
import { ServicesProvider } from '../services';
import { registerSlotFill, resetSlots, setSlotErrorHandler } from '../slots';
import { getActiveToast, resetToasts } from '../status';
import { resetThemeStore, themeStore } from '../theme';
import { GestureTestPad } from './GestureTestPad';
import AboutSection from './sections/About';
import GeneralSection from './sections/General';
import GesturesSection from './sections/Gestures';
import HelpSection from './sections/Help';
import SyncSection from './sections/Sync';
import {
  resolveSettingsSection,
  SettingsScreen,
  visibleSettingsSections,
} from './SettingsScreen';
import '@/ui/strings/registerEditor';

function makeFakeRouter(initial: Route): Router & { readonly navigateCalls: Route[] } {
  let current = initial;
  const navigateCalls: Route[] = [];
  const listeners = new Set<() => void>();
  return {
    navigateCalls,
    start: vi.fn(),
    dispose: vi.fn(),
    current: () => current,
    base: () => ({ kind: 'library' }),
    navigate(next) {
      current = next;
      navigateCalls.push(next);
      for (const fn of listeners) fn();
    },
    back: vi.fn(),
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    setFolderParentLookup: vi.fn(),
  };
}

function makeFakeTestPadSession(): {
  readonly session: TestPadSession;
  readonly undoSpy: ReturnType<typeof vi.fn>;
  readonly clearSpy: ReturnType<typeof vi.fn>;
  readonly resetSpy: ReturnType<typeof vi.fn>;
  triggerChip(kind: 'undo2' | 'redo3' | 'scribbleErase' | 'holdShape' | 'scroll1'): void;
} {
  const listeners = new Set<() => void>();
  const undoSpy = vi.fn(() => Promise.resolve(true));
  const clearSpy = vi.fn(() => Promise.resolve());
  const resetSpy = vi.fn(() => Promise.resolve());
  let snapshot: TestPadSnapshot = {
    mounted: true,
    chips: [
      { kind: 'undo2', label: '2-Finger Undo', count: 0, lastAt: null },
      { kind: 'redo3', label: '3-Finger Redo', count: 0, lastAt: null },
      { kind: 'scribbleErase', label: 'Scribble Erase', count: 0, lastAt: null },
      { kind: 'holdShape', label: 'Hold Shape', count: 0, lastAt: null },
      { kind: 'scroll1', label: '1-Finger Scroll', count: 0, lastAt: null },
    ],
    lastGesture: null,
    showTouchDetails: false,
    contacts: [],
    canUndo: true,
    canRedo: false,
  };

  const session: TestPadSession = {
    mount: vi.fn(() => Promise.resolve()),
    unmount: vi.fn(() => Promise.resolve()),
    clear: clearSpy,
    resetDefaults: resetSpy,
    setShowTouchDetails: vi.fn(),
    undo: undoSpy,
    redo: vi.fn(() => Promise.resolve(false)),
    getSnapshot: () => snapshot,
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    destroy: vi.fn(() => Promise.resolve()),
  };

  return {
    session,
    undoSpy,
    clearSpy,
    resetSpy,
    triggerChip(kind) {
      snapshot = {
        ...snapshot,
        lastGesture: { kind, at: 123 },
        chips: snapshot.chips.map((c) =>
          c.kind === kind ? { ...c, count: c.count + 1, lastAt: 123 } : c,
        ),
      };
      for (const cb of listeners) cb();
    },
  };
}

describe('[SET-1] [SET-2] [GEST-3] SettingsScreen, slots, sections, and GestureTestPad', () => {
  beforeEach(() => {
    resetSlots();
    resetToasts();
    resetThemeStore();
    resetOverlayStack();
  });

  afterEach(() => {
    cleanup();
    resetSlots();
    resetToasts();
    resetOverlayStack();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('orders sections per 11-settings, hides empty Recognition, and opens General on #/settings or invalid section (Ruling 9)', () => {
    expect(visibleSettingsSections(false).map((s) => s.id)).toEqual([
      'general',
      'pencil',
      'gestures',
      'toolbar',
      'sync',
      'help',
      'about',
    ]);
    expect(visibleSettingsSections(true).map((s) => s.id)).toEqual([
      'general',
      'pencil',
      'gestures',
      'toolbar',
      'sync',
      'recognition',
      'help',
      'about',
    ]);

    expect(resolveSettingsSection('bogus', false)).toBe('general');
    expect(resolveSettingsSection('recognition', false)).toBe('general');
    expect(resolveSettingsSection('recognition', true)).toBe('recognition');
    expect(resolveSettingsSection(undefined, false)).toBe('general');
  });

  it('Ruling 15: Escape runs Done unless defaultPrevented or an overlay is open', async () => {
    const handle = await createTestServices();
    const backSpy = vi.fn();
    const router = { ...makeFakeRouter({ kind: 'settings', section: 'general' }), back: backSpy };
    try {
      render(
        <ServicesProvider services={handle.services as never}>
          <SettingsScreen route={{ kind: 'settings', section: 'general' }} router={router} />
        </ServicesProvider>,
      );

      // Overlay open -> Escape does not close Settings
      const pop = registerOverlay({
        id: 'test-dialog',
        onClose: () => undefined,
        returnFocusTo: null,
      });
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(backSpy).not.toHaveBeenCalled();
      pop();

      // defaultPrevented -> Escape does not close Settings
      const ev = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      ev.preventDefault();
      window.dispatchEvent(ev);
      expect(backSpy).not.toHaveBeenCalled();

      // Normal Escape closes Settings
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(backSpy).toHaveBeenCalledTimes(1);
    } finally {
      await handle.dispose();
    }
  });

  it('shows Recognition when a settings.recognition fill registers and isolates a throwing fill', async () => {
    const handle = await createTestServices();
    const router = makeFakeRouter({ kind: 'settings', section: 'recognition' });
    setSlotErrorHandler(() => undefined);

    const GoodFill = () => <div data-testid="b10-good-fill">HWR Card</div>;
    const BadFill = () => {
      throw new Error('boom');
    };
    const offGood = registerSlotFill('settings.recognition', {
      id: 'b10.good',
      order: 1,
      Component: GoodFill,
    });
    const offBad = registerSlotFill('settings.recognition', {
      id: 'b10.bad',
      order: 2,
      Component: BadFill,
    });

    try {
      render(
        <ServicesProvider services={handle.services as never}>
          <SettingsScreen route={{ kind: 'settings', section: 'recognition' }} router={router} />
        </ServicesProvider>,
      );

      expect(screen.getByTestId('settings-nav-recognition')).toBeTruthy();
      await waitFor(() => {
        expect(screen.getByTestId('b10-good-fill')).toBeTruthy();
      });
    } finally {
      offGood();
      offBad();
      await handle.dispose();
    }
  });

  it('General section switches theme, reduce transparency, new notebook defaults, and tips toggle', async () => {
    const handle = await createTestServices();
    try {
      render(
        <ServicesProvider services={handle.services as never}>
          <GeneralSection />
        </ServicesProvider>,
      );

      fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
      expect(themeStore.getState().theme).toBe('dark');

      fireEvent.change(screen.getByTestId('settings-default-paper-select'), {
        target: { value: 'ivory' },
      });
      const savedDefaults = handle.services.prefs.accessor.get('defaults') as { paper?: string };
      expect(savedDefaults.paper).toBe('ivory');

      const tipsRow = screen.getByTestId('settings-row-tips');
      const tipsSwitch = tipsRow.querySelector('[role="switch"]');
      expect(tipsSwitch).not.toBeNull();
      if (tipsSwitch) {
        fireEvent.click(tipsSwitch);
      }
      expect(handle.services.device.get('tips.enabled')).toBe(false);
    } finally {
      await handle.dispose();
    }
  });

  it('Sync section renders Local storage meter, persistence granted/denied toasts, and all 4 update results', async () => {
    const handle = await createTestServices();
    vi.spyOn(handle.services.bridge, 'storageEstimate').mockResolvedValue({
      usage: 500_000_000,
      quota: 2_000_000_000,
    });
    const persistSpy = vi.spyOn(handle.services.bridge, 'persistStorage');
    const checkSpy = vi.spyOn(pwaStatus, 'checkForUpdate');

    try {
      render(
        <ServicesProvider services={handle.services as never}>
          <SyncSection />
        </ServicesProvider>,
      );

      await waitFor(() => {
        expect(screen.getByRole('meter')).toBeTruthy();
      });
      expect(screen.getByText('May be cleared')).toBeTruthy();

      // Denied path keeps badge and shows warning toast
      persistSpy.mockResolvedValueOnce(false);
      fireEvent.click(screen.getByTestId('settings-request-protection'));
      await waitFor(() => {
        expect(getActiveToast()?.tone).toBe('warning');
      });
      expect(screen.getByText('May be cleared')).toBeTruthy();

      // Granted path updates badge to Protected and shows success toast
      resetToasts();
      persistSpy.mockResolvedValueOnce(true);
      fireEvent.click(screen.getByTestId('settings-request-protection'));
      await waitFor(() => {
        expect(screen.getByText('Protected')).toBeTruthy();
      });
      expect(getActiveToast()?.tone).toBe('success');

      // Check all 4 update-check results in polite live region
      const expectations: readonly [
        'updateFound' | 'upToDate' | 'offline' | 'unsupported',
        string,
      ][] = [
        ['updateFound', 'Update available'],
        ['upToDate', 'up to date'],
        ['offline', 'internet'],
        ['unsupported', 'unavailable'],
      ];
      for (const [result, snippet] of expectations) {
        checkSpy.mockResolvedValueOnce(result);
        fireEvent.click(screen.getByTestId('settings-check-updates'));
        await waitFor(() => {
          expect(screen.getByTestId('settings-update-status').textContent).toContain(snippet);
        });
      }

      // Ruling 14: rejections in both handlers are caught and announced cleanly
      checkSpy.mockRejectedValueOnce(new Error('network fail'));
      fireEvent.click(screen.getByTestId('settings-check-updates'));
      await waitFor(() => {
        expect(screen.getByTestId('settings-update-status').textContent).toContain(
          "Couldn't check for updates.",
        );
      });

      // Fresh handle for persistStorage rejection (so persisted isn't already true in store)
      cleanup();
      const handle2 = await createTestServices();
      try {
        vi.spyOn(handle2.services.bridge, 'persistStorage').mockRejectedValueOnce(
          new Error('persist fail'),
        );
        render(
          <ServicesProvider services={handle2.services as never}>
            <SyncSection />
          </ServicesProvider>,
        );
        const reqBtn = screen.getByTestId('settings-request-protection');
        fireEvent.click(reqBtn);
        await waitFor(() => {
          expect((reqBtn as HTMLButtonElement).disabled).toBe(false);
        });
      } finally {
        await handle2.dispose();
      }
    } finally {
      await handle.dispose();
    }
  });

  it('Help section invokes help.shortcuts action and About section renders branding, version, and lazy licences viewer', async () => {
    const handle = await createTestServices();
    const router = makeFakeRouter({ kind: 'settings', section: 'help' });
    const shortcutsRun = vi.fn();
    const offAction = handle.services.actions.register({
      id: 'help.shortcuts',
      title: 'Gestures & shortcuts',
      group: 'view',
      enabled: () => true,
      run: shortcutsRun,
    });

    try {
      let resolveReopen: ((v: { path: 'live'; notebookId: string }) => void) | null = null;
      const reopenSpy = vi.spyOn(reopenMod, 'reopenWelcome').mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveReopen = resolve;
          }),
      );

      const { unmount } = render(
        <ServicesProvider services={handle.services as never}>
          <HelpSection router={router} />
        </ServicesProvider>,
      );
      fireEvent.click(screen.getByTestId('settings-help-shortcuts'));
      expect(shortcutsRun).toHaveBeenCalledTimes(1);

      // Ruling 7: Help Reopen sets aria-disabled and ignores a second tap while in flight
      const reopenBtn = screen.getByTestId('settings-help-reopen-welcome');
      fireEvent.click(reopenBtn);
      expect(reopenBtn.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(reopenBtn);
      expect(reopenSpy).toHaveBeenCalledTimes(1);
      await act(async () => {
        resolveReopen?.({ path: 'live', notebookId: 'WelcomeNotebook1' });
        await Promise.resolve();
      });
      expect(reopenBtn.getAttribute('aria-disabled')).toBeNull();
      unmount();

      // Ruling 13: About icon respects BASE_URL
      vi.stubEnv('BASE_URL', '/subpath/');
      render(
        <ServicesProvider services={handle.services as never}>
          <AboutSection />
        </ServicesProvider>,
      );
      const iconImg = document.querySelector('img');
      expect(iconImg?.getAttribute('src')).toBe('/subpath/icons/icon-192.png');
      expect(screen.getByText('NotEnoughNotes')).toBeTruthy();
      expect(screen.getByText('Made by Kav1n')).toBeTruthy();
      expect(screen.getByTestId('settings-about-version').textContent).toContain('Version');

      fireEvent.click(screen.getByTestId('settings-licenses-toggle'));
      await waitFor(() => {
        expect(screen.getByTestId('settings-licenses-list')).toBeTruthy();
      });
      expect(screen.getByText('react')).toBeTruthy();
    } finally {
      offAction();
      await handle.dispose();
    }
  });

  it('Ruling 16: GestureTestPad has distinct group/list labels, Undo toast restores reset defaults, and GesturesSection works under StrictMode', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      createRecordingContext() as unknown as CanvasRenderingContext2D,
    );
    const handle = await createTestServices();
    const fakePad = makeFakeTestPadSession();
    try {
      const palmSlider = PALM_SLIDERS[0];
      expect(palmSlider).toBeDefined();
      if (!palmSlider) return;
      handle.services.prefs.accessor.set('gestures', { 'touch.tap2': 'none' }, LOCAL_ORIGIN);
      await handle.services.device.set(palmSlider.key, 40);

      const { unmount } = render(
        <ServicesProvider services={handle.services as never}>
          <GestureTestPad session={fakePad.session} />
        </ServicesProvider>,
      );

      const surface = screen.getByTestId('gesture-test-pad-surface');
      expect(surface.getAttribute('role')).toBe('group');
      const chipsList = screen.getByRole('list');
      expect(surface.getAttribute('aria-label')).not.toBe(chipsList.getAttribute('aria-label'));

      expect(screen.getByTestId('test-pad-equivalents').textContent).toContain('⌘Z');
      expect(screen.getByTestId('test-pad-chip-undo2').getAttribute('data-active')).toBe('false');

      act(() => {
        fakePad.triggerChip('undo2');
      });
      expect(screen.getByTestId('test-pad-chip-undo2').getAttribute('data-active')).toBe('true');

      fireEvent.click(screen.getByTestId('test-pad-undo'));
      fireEvent.click(screen.getByTestId('test-pad-clear'));

      fakePad.resetSpy.mockImplementationOnce(() => {
        handle.services.prefs.accessor.reset('gestures');
        void handle.services.device.reset(palmSlider.key);
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId('test-pad-reset'));
        await Promise.resolve();
      });

      expect(fakePad.undoSpy).toHaveBeenCalledTimes(1);
      expect(fakePad.clearSpy).toHaveBeenCalledTimes(1);
      expect(fakePad.resetSpy).toHaveBeenCalledTimes(1);

      // Undo toast restores previous gesture prefs and palm slider
      const toast = getActiveToast();
      expect(toast?.action).toBeDefined();
      act(() => {
        toast?.action?.onAction();
      });
      expect(handle.services.prefs.accessor.get('gestures')).toMatchObject({
        'touch.tap2': 'none',
      });
      expect(handle.services.device.get(palmSlider.key)).toBe(40);
      unmount();

      // Ruling 16: GesturesSection mounts cleanly under <StrictMode>
      render(
        <StrictMode>
          <ServicesProvider services={handle.services as never}>
            <GesturesSection />
          </ServicesProvider>
        </StrictMode>,
      );
      await waitFor(() => {
        expect(screen.getByTestId('gesture-test-pad-surface')).toBeTruthy();
      });
    } finally {
      await handle.dispose();
    }
  });
});
