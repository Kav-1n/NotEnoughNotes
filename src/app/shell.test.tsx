import { StrictMode, useEffect, useState } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { THEME_COLORS } from '@/design/tokens';
import { createFakeBridge } from '@/platform/testing';
import { App } from './App';
import { compose } from './compose';
import { pwaStatus } from './pwaEvents';
import { resetScreens } from './router';
import { ServicesProvider } from './services';
import { registerSlotFill, resetSlots, setSlotErrorHandler, Slot } from './slots';
import { Splash } from './splash';
import { resetStatusStore, resetToasts } from './status';
import { applyThemeToDocument, resetThemeStore, themeStore } from './theme';

declare module './slots' {
  interface SlotMap {
    'test.slot': { readonly label: string };
  }
}

// B13 (ONB-1): compose() on a fresh device seeds Welcome and opens it in the editor. These tests cover the
// Library shell, so they skip that first-run hand-off, as the E2E default does.
vi.mock(import('./onboarding/firstRun'), async (importOriginal) => ({
  ...(await importOriginal()),
  isE2eFirstRunSkipped: () => true,
}));

afterEach(() => {
  cleanup();
  resetSlots();
  resetScreens();
  resetStatusStore();
  resetToasts();
  resetThemeStore();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-reduce-transparency');
  document.documentElement.removeAttribute('data-contrast');
  window.history.replaceState(null, '', '/#/');
  vi.useRealTimers();
});

describe('src/app/theme — theme-color metas & root attributes', () => {
  it('rewrites both theme-color metas from THEME_COLORS and sets data-theme / data-reduce-transparency without touching data-contrast', () => {
    const lightMeta = document.createElement('meta');
    lightMeta.setAttribute('name', 'theme-color');
    lightMeta.setAttribute('media', '(prefers-color-scheme: light)');
    lightMeta.setAttribute('content', THEME_COLORS.light.bg.app);

    const darkMeta = document.createElement('meta');
    darkMeta.setAttribute('name', 'theme-color');
    darkMeta.setAttribute('media', '(prefers-color-scheme: dark)');
    darkMeta.setAttribute('content', THEME_COLORS.dark.bg.app);

    document.head.append(lightMeta, darkMeta);
    try {
      applyThemeToDocument('dark', true, document);
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      expect(document.documentElement.getAttribute('data-reduce-transparency')).toBe('true');
      expect(document.documentElement.getAttribute('data-contrast')).toBeNull();
      expect(lightMeta.getAttribute('content')).toBe(THEME_COLORS.dark.bg.app);
      expect(darkMeta.getAttribute('content')).toBe(THEME_COLORS.dark.bg.app);

      applyThemeToDocument('light', false, document);
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      expect(document.documentElement.getAttribute('data-reduce-transparency')).toBeNull();
      expect(lightMeta.getAttribute('content')).toBe(THEME_COLORS.light.bg.app);
      expect(darkMeta.getAttribute('content')).toBe(THEME_COLORS.light.bg.app);

      applyThemeToDocument('system', false, document);
      expect(document.documentElement.getAttribute('data-theme')).toBeNull();
      expect(lightMeta.getAttribute('content')).toBe(THEME_COLORS.light.bg.app);
      expect(darkMeta.getAttribute('content')).toBe(THEME_COLORS.dark.bg.app);
    } finally {
      lightMeta.remove();
      darkMeta.remove();
    }
  });
});

describe('src/app/slots — Deliverable 16 & Coordinator Amendment 1', () => {
  it('orders fills by order then registration, unsubscribes, rejects duplicate ids, and isolates throwing fills', () => {
    const onError = vi.fn();
    setSlotErrorHandler(onError);
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const unsubB = registerSlotFill('test.slot', {
      id: 'b',
      order: 20,
      Component: ({ label }) => <span data-testid="fill">{`${label}:B`}</span>,
    });
    const unsubA = registerSlotFill('test.slot', {
      id: 'a',
      order: 10,
      Component: ({ label }) => <span data-testid="fill">{`${label}:A`}</span>,
    });
    const unsubC = registerSlotFill('test.slot', {
      id: 'c',
      order: 10,
      Component: ({ label }) => <span data-testid="fill">{`${label}:C`}</span>,
    });
    const unsubBoom = registerSlotFill('test.slot', {
      id: 'boom',
      order: 15,
      Component: () => {
        throw new Error('fill boom');
      },
    });

    // Duplicate id throws in test/dev builds
    expect(() =>
      registerSlotFill('test.slot', {
        id: 'a',
        Component: () => null,
      }),
    ).toThrow(/Duplicate slot fill id/);

    render(<Slot name="test.slot" label="ok" />);
    const rendered = screen.getAllByTestId('fill').map((el) => el.textContent);
    expect(rendered).toEqual(['ok:A', 'ok:C', 'ok:B']);
    expect(onError).toHaveBeenCalledTimes(1);

    // Unregistering re-renders cleanly
    act(() => {
      unsubA();
    });
    expect(screen.getAllByTestId('fill').map((el) => el.textContent)).toEqual(['ok:C', 'ok:B']);

    unsubB();
    unsubC();
    unsubBoom();
    consoleErrSpy.mockRestore();
  });

  it('StrictMode double mount leaves one fill and app.overlay renders once on every route', async () => {
    const bridge = createFakeBridge();
    const composition = await compose({ bridge, pwa: pwaStatus, allowGallery: false });
    const onFirstRender = vi.fn();
    const onErr = vi.fn();
    setSlotErrorHandler(onErr);
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    function SelfRegisteringHarness() {
      useEffect(() => {
        const unsub = registerSlotFill('app.overlay', {
          id: 'test-overlay',
          Component: () => <div data-testid="app-overlay-fill">Overlay active</div>,
        });
        return unsub;
      }, []);
      return (
        <ServicesProvider services={composition.services}>
          <App boot={{ bridge, pwa: pwaStatus, onFirstRender }} composition={composition} />
        </ServicesProvider>
      );
    }

    render(
      <StrictMode>
        <SelfRegisteringHarness />
      </StrictMode>,
    );

    // StrictMode double mount leaves exactly one fill and fires onFirstRender once
    expect(screen.getAllByTestId('app-overlay-fill')).toHaveLength(1);
    expect(onFirstRender).toHaveBeenCalledTimes(1);

    // Register a throwing fill in app.overlay: App stays up
    act(() => {
      registerSlotFill('app.overlay', {
        id: 'throwing-overlay',
        Component: () => {
          throw new Error('overlay exploded');
        },
      });
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'All notebooks' })).toBeTruthy();
    expect(onErr).toHaveBeenCalledTimes(1);

    // compose().dispose() clears every slot fill
    act(() => {
      composition.dispose();
    });
    expect(screen.queryByTestId('app-overlay-fill')).toBeNull();
    consoleErrSpy.mockRestore();
  });

  it('F7: re-registering a previously throwing fill under the same id gets a fresh error boundary and renders', () => {
    const onError = vi.fn();
    setSlotErrorHandler(onError);
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const unsubBroken = registerSlotFill('test.slot', {
      id: 'flaky',
      Component: () => {
        throw new Error('first mount failed');
      },
    });

    render(<Slot name="test.slot" label="recovered" />);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('recovered-fill')).toBeNull();

    // Unregister and re-register under the SAME id -> fresh per-registration boundary key allows render
    act(() => {
      unsubBroken();
    });
    let unsubFixed!: () => void;
    act(() => {
      unsubFixed = registerSlotFill('test.slot', {
        id: 'flaky',
        Component: ({ label }) => <span data-testid="recovered-fill">{label}</span>,
      });
    });

    expect(screen.getByTestId('recovered-fill').textContent).toBe('recovered');
    unsubFixed();
    consoleErrSpy.mockRestore();
  });
});

describe('src/app/splash — Splash 400 ms delay & accessibility', () => {
  it('hides loading indicator before 400 ms and reveals it after 400 ms with role="status"', () => {
    vi.useFakeTimers();
    render(<Splash />);

    expect(screen.getByRole('heading', { level: 1, name: 'NotEnoughNotes' })).toBeTruthy();
    expect(screen.getByText('Made by Kav1n')).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Opening NotEnoughNotes' })).toBeTruthy();
    expect(screen.queryByTestId('nen-splash-rail')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(399);
    });
    expect(screen.queryByTestId('nen-splash-rail')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId('nen-splash-rail')).toBeTruthy();
  });
});

describe('src/app/App & compose — EmptyLibrary, unregistered redirects, Settings inert base', () => {
  it('renders EmptyLibrary on #/, redirects unregistered routes to #/, and supports Settings over inert base', async () => {
    window.history.replaceState(null, '', '/#/n/unregisteredNb');
    const bridge = createFakeBridge();
    const composition = await compose({ bridge, pwa: pwaStatus, allowGallery: false });

    render(
      <ServicesProvider services={composition.services}>
        <App boot={{ bridge, pwa: pwaStatus }} composition={composition} />
      </ServicesProvider>,
    );

    // Unregistered editor route redirects to #/ and renders EmptyLibrary
    expect(composition.router.current()).toEqual({ kind: 'library' });
    expect(await screen.findByRole('heading', { level: 1, name: 'All notebooks' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Skip to notebooks' })).toBeTruthy();
    expect(screen.getAllByRole('main')).toHaveLength(1);

    // Register a settings screen and navigate to it: renders over inert base
    act(() => {
      composition.screens.register('settings', {
        load: () =>
          Promise.resolve({
            default: () => <div data-testid="settings-panel">Settings panel</div>,
          }),
        skipLink: { targetId: 'nen-main', labelKey: 'a11y.skipToContent' },
      });
      composition.router.navigate({ kind: 'settings', section: 'general' });
    });

    expect(await screen.findByTestId('settings-panel')).toBeTruthy();

    // themeStore exposed on composition updates document attribute
    act(() => {
      themeStore.getState().setTheme('dark');
    });
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    composition.dispose();
  });

  it('F2: opening and closing Settings twice never unmounts/remounts the base screen, toggles inert, and restores focus', async () => {
    let libraryMounts = 0;
    let libraryUnmounts = 0;

    function CountingLibrary() {
      useEffect(() => {
        libraryMounts += 1;
        return () => {
          libraryUnmounts += 1;
        };
      }, []);
      return (
        <main id="nen-main" tabIndex={-1}>
          <h1>Library Root</h1>
          <button type="button">Open Settings</button>
        </main>
      );
    }

    function TestSettings() {
      return (
        <div data-testid="settings-screen">
          <button type="button">Close Settings</button>
        </div>
      );
    }

    const bridge = createFakeBridge();
    const composition = await compose({ bridge, pwa: pwaStatus, allowGallery: false });
    composition.screens.register('library', {
      load: () => Promise.resolve({ default: CountingLibrary }),
      skipLink: { targetId: 'nen-main', labelKey: 'a11y.skipToNotebooks' },
    });
    composition.screens.register('settings', {
      load: () => Promise.resolve({ default: TestSettings }),
      skipLink: { targetId: 'nen-main', labelKey: 'a11y.skipToContent' },
    });

    const { container } = render(
      <ServicesProvider services={composition.services}>
        <App boot={{ bridge, pwa: pwaStatus }} composition={composition} />
      </ServicesProvider>,
    );

    const openBtn = await screen.findByRole('button', { name: 'Open Settings' });
    const baseWrapper = container.querySelector<HTMLElement>('[data-base-outlet="true"]');
    expect(baseWrapper).toBeTruthy();
    expect(libraryMounts).toBe(1);
    expect(libraryUnmounts).toBe(0);
    expect(baseWrapper?.hasAttribute('inert')).toBe(false);

    // Open and close Settings TWICE
    for (let i = 0; i < 2; i++) {
      openBtn.focus();
      expect(document.activeElement).toBe(openBtn);

      act(() => {
        composition.router.navigate({ kind: 'settings', section: 'general' });
      });

      const closeSettingsBtn = await screen.findByRole('button', { name: 'Close Settings' });
      expect(baseWrapper?.hasAttribute('inert')).toBe(true);
      expect(libraryMounts).toBe(1);
      expect(libraryUnmounts).toBe(0);
      // Focus moved into Settings
      expect(document.activeElement).toBe(closeSettingsBtn);

      act(() => {
        composition.router.back();
      });

      expect(screen.queryByTestId('settings-screen')).toBeNull();
      expect(baseWrapper?.hasAttribute('inert')).toBe(false);
      expect(libraryMounts).toBe(1);
      expect(libraryUnmounts).toBe(0);
      // Focus returned to invoker
      expect(document.activeElement).toBe(openBtn);
    }

    composition.dispose();
  });

  it('P1: Settings focus observer disconnects after placement and never steals focus from an outside-layer surface on Settings mutations', async () => {
    let mutateSettings!: () => void;

    function MutatingSettings() {
      const [rows, setRows] = useState<readonly string[]>(['Initial row']);
      mutateSettings = () => {
        setRows((prev) => [...prev, `Async row ${String(prev.length + 1)}`]);
      };
      return (
        <div data-testid="mutating-settings">
          <button type="button">Settings primary</button>
          {rows.map((label) => (
            <div key={label}>
              <button type="button">{label}</button>
            </div>
          ))}
        </div>
      );
    }

    const bridge = createFakeBridge();
    const composition = await compose({ bridge, pwa: pwaStatus, allowGallery: false });
    composition.screens.register('settings', {
      load: () => Promise.resolve({ default: MutatingSettings }),
      skipLink: { targetId: 'nen-main', labelKey: 'a11y.skipToContent' },
    });
    registerSlotFill('app.overlay', {
      id: 'outside-banner',
      Component: () => (
        <div data-testid="outside-overlay">
          <button type="button">Outside overlay action</button>
        </div>
      ),
    });

    render(
      <ServicesProvider services={composition.services}>
        <App boot={{ bridge, pwa: pwaStatus }} composition={composition} />
      </ServicesProvider>,
    );

    // Open Settings and confirm initial focus lands inside Settings
    act(() => {
      composition.router.navigate({ kind: 'settings', section: 'general' });
    });
    const settingsBtn = await screen.findByRole('button', { name: 'Settings primary' });
    expect(document.activeElement).toBe(settingsBtn);

    // Move focus to a button in an outside-layer surface (app.overlay)
    const outsideBtn = screen.getByRole('button', { name: 'Outside overlay action' });
    outsideBtn.focus();
    expect(document.activeElement).toBe(outsideBtn);

    // Mutate Settings content twice and flush MutationObserver microtasks: focus must stay outside
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        mutateSettings();
        await Promise.resolve();
      });
      expect(document.activeElement).toBe(outsideBtn);
    }
    expect(screen.getByRole('button', { name: 'Async row 3' })).toBeTruthy();

    // Also verify when Settings initially renders with no focusable children (observer still attached):
    // focusing an outside surface before Settings renders controls must still keep focus there.
    act(() => {
      composition.router.back();
    });
    let revealControls!: () => void;
    function DelayedControlSettings() {
      const [ready, setReady] = useState(0);
      revealControls = () => {
        setReady((n) => n + 1);
      };
      return (
        <div data-testid="delayed-settings">
          {ready >= 1 ? <button type="button">Delayed control 1</button> : <span>Loading</span>}
          {ready >= 2 ? <button type="button">Delayed control 2</button> : null}
        </div>
      );
    }
    composition.screens.register('settings', {
      load: () => Promise.resolve({ default: DelayedControlSettings }),
      skipLink: { targetId: 'nen-main', labelKey: 'a11y.skipToContent' },
    });

    act(() => {
      composition.router.navigate({ kind: 'settings', section: 'sync' });
    });
    await screen.findByTestId('delayed-settings');

    outsideBtn.focus();
    expect(document.activeElement).toBe(outsideBtn);

    for (let i = 0; i < 2; i++) {
      await act(async () => {
        revealControls();
        await Promise.resolve();
      });
      expect(document.activeElement).toBe(outsideBtn);
    }
    expect(screen.getByRole('button', { name: 'Delayed control 2' })).toBeTruthy();

    composition.dispose();
  });

  it('P2: programmatic router.navigate to Settings from a timer captures the focused base invoker and restores it on close', async () => {
    function BaseScreen() {
      return (
        <main id="nen-main" tabIndex={-1}>
          <h1>Base Library</h1>
          <button type="button">Focused Base Control</button>
        </main>
      );
    }

    function TimerSettings() {
      return (
        <div data-testid="timer-settings">
          <button type="button">Done</button>
        </div>
      );
    }

    const bridge = createFakeBridge();
    const composition = await compose({ bridge, pwa: pwaStatus, allowGallery: false });
    composition.screens.register('library', {
      load: () => Promise.resolve({ default: BaseScreen }),
      skipLink: { targetId: 'nen-main', labelKey: 'a11y.skipToNotebooks' },
    });
    composition.screens.register('settings', {
      load: () => Promise.resolve({ default: TimerSettings }),
      skipLink: { targetId: 'nen-main', labelKey: 'a11y.skipToContent' },
    });

    render(
      <ServicesProvider services={composition.services}>
        <App boot={{ bridge, pwa: pwaStatus }} composition={composition} />
      </ServicesProvider>,
    );

    const baseControl = await screen.findByRole('button', { name: 'Focused Base Control' });
    baseControl.focus();
    expect(document.activeElement).toBe(baseControl);

    // Trigger programmatic router.navigate from a timer while baseControl holds focus
    await new Promise<void>((resolve) => {
      window.setTimeout(() => {
        act(() => {
          composition.router.navigate({ kind: 'settings', section: 'general' });
        });
        resolve();
      }, 10);
    });

    const doneBtn = await screen.findByRole('button', { name: 'Done' });
    expect(document.activeElement).toBe(doneBtn);

    // Closing Settings returns focus directly to baseControl
    act(() => {
      composition.router.back();
    });
    expect(screen.queryByTestId('timer-settings')).toBeNull();
    expect(document.activeElement).toBe(baseControl);

    composition.dispose();
  });
});
