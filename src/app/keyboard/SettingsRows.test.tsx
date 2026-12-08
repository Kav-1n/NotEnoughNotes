import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PENCIL_PREFS,
  readPencilPrefs,
  setPencilAction,
  tapChoice,
} from '@/engine/gestures/prefs';
import { DEFAULT_GESTURES } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { createTestServices } from '@/test/services';
import { getLiveRegionSnapshot } from '@/ui/a11y';
import { t } from '@/ui/strings';
import { type AppServices, ServicesProvider } from '../services';
import { PALM_KEY_RANGES } from '../services/device';
import { PALM_SLIDERS } from './settingsRows';
import {
  GestureSettingsSection,
  OneFingerDragRowGroup,
  PencilActionRows,
  type TestPadTouchDetailsControl,
} from './SettingsRows';

type Handle = Awaited<ReturnType<typeof createTestServices>>;
let handle: Handle | null = null;

afterEach(async () => {
  cleanup();
  await handle?.dispose();
  handle = null;
});

async function renderWith(
  ui: JSX.Element,
  caps: { edgeDeferral?: boolean; pencilInteraction?: boolean } = {},
): Promise<Handle> {
  handle = await createTestServices({
    bridge: createFakeBridge({ caps: { edgeDeferral: false, pencilInteraction: false, ...caps } }),
  });
  render(
    <ServicesProvider services={handle.services as unknown as AppServices}>{ui}</ServicesProvider>,
  );
  return handle;
}

function radio(group: string, option: string): HTMLElement {
  return within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', {
    name: option,
  });
}

/** Lets the device store's async write and its notification settle. */
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('[GEST-3] OneFingerDragRowGroup', () => {
  it('writes oneFingerMode and follows changes made elsewhere', async () => {
    const { services } = await renderWith(<OneFingerDragRowGroup />);
    const group = t('settings.oneFingerLabel');
    expect(radio(group, t('settings.oneFingerScroll')).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(t('settings.oneFingerFootnote'))).toBeTruthy();

    fireEvent.click(radio(group, t('settings.oneFingerDraw')));
    await settle();
    expect(services.device.get('oneFingerMode')).toBe('draw');
    expect(radio(group, t('settings.oneFingerDraw')).getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      await services.device.set('oneFingerMode', 'nothing');
    });
    expect(radio(group, t('settings.oneFingerNothing')).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('b12-row-usbc-note').textContent).toBe(t('settings.usbcPencilNote'));
  });

  it('shows edge protection only where the shell can defer edge gestures, and writes it', async () => {
    const { services } = await renderWith(<OneFingerDragRowGroup />, { edgeDeferral: true });
    const group = t('settings.edgeProtectionLabel');
    expect(radio(group, t('settings.edgeProtectionBottom')).getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.click(radio(group, t('settings.edgeProtectionAll')));
    await settle();
    expect(services.device.get('edgeProtection')).toBe('all');
  });

  it('hides edge protection in a browser', async () => {
    await renderWith(<OneFingerDragRowGroup />);
    expect(screen.queryByTestId('b12-row-edge-protection')).toBeNull();
  });
});

describe('[GEST-2][GEST-3] PencilActionRows', () => {
  it('writes the synced Pencil choices and shows the web note where Pencil events cannot arrive', async () => {
    const { services } = await renderWith(<PencilActionRows />);
    const doubleTap = screen.getByLabelText<HTMLSelectElement>(t('settings.pencilDoubleTapLabel'));
    expect(doubleTap.value).toBe(DEFAULT_PENCIL_PREFS.doubleTap);
    fireEvent.change(doubleTap, { target: { value: 'eraserToggle' } });
    expect(readPencilPrefs(services.prefs.accessor.get('pencil')).doubleTap).toBe('eraserToggle');

    act(() => {
      setPencilAction(services.prefs.accessor, 'squeeze', 'off');
    });
    expect(screen.getByLabelText<HTMLSelectElement>(t('settings.pencilSqueezeLabel')).value).toBe(
      'off',
    );
    expect(screen.getByTestId('b12-row-pencil-web-note')).toBeTruthy();
  });

  it('drops the web note when the shell reports Pencil interactions', async () => {
    await renderWith(<PencilActionRows />, { pencilInteraction: true });
    expect(screen.queryByTestId('b12-row-pencil-web-note')).toBeNull();
  });
});

describe('[GEST-3] GestureSettingsSection', () => {
  function touchDetails(): TestPadTouchDetailsControl & { readonly on: () => boolean } {
    let on = false;
    const listeners = new Set<() => void>();
    let snapshot = { showTouchDetails: on };
    return {
      on: () => on,
      subscribe(cb) {
        listeners.add(cb);
        return () => {
          listeners.delete(cb);
        };
      },
      getSnapshot: () => snapshot as ReturnType<TestPadTouchDetailsControl['getSnapshot']>,
      setShowTouchDetails(next) {
        on = next;
        snapshot = { showTouchDetails: on };
        for (const cb of [...listeners]) cb();
      },
    };
  }

  it('orders the cards like 11-settings.md §2.3, with the Test Pad between the gesture rows and Advanced', async () => {
    await renderWith(
      <GestureSettingsSection>
        <div data-testid="pad-slot" />
      </GestureSettingsSection>,
    );
    const section = screen.getByTestId('b12-gesture-settings');
    const headings = within(section)
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent);
    expect(headings).toEqual([
      t('settings.touchHistoryHeading'),
      t('settings.canvasGesturesHeading'),
      t('settings.advancedHeading'),
    ]);
    const order = [...section.children].map(
      (child) => child.querySelector('h2')?.textContent ?? child.getAttribute('data-testid'),
    );
    expect(order).toEqual([
      t('settings.touchHistoryHeading'),
      t('settings.canvasGesturesHeading'),
      'pad-slot',
      t('settings.advancedHeading'),
      null,
    ]);
    expect(screen.getByRole('button', { name: t('settings.resetDefaults') })).toBeTruthy();
  });

  it('writes the synced gesture choices and re-renders on changes from other devices', async () => {
    const { services } = await renderWith(<GestureSettingsSection />);
    const prefs = services.prefs.accessor;

    fireEvent.click(radio(t('settings.tap2UndoLabel'), t('settings.optOff')));
    expect(tapChoice(prefs.get('gestures'), 2)).toBe('off');
    fireEvent.click(radio(t('settings.tap3RedoLabel'), t('settings.optDouble')));
    expect(tapChoice(prefs.get('gestures'), 3)).toBe('double');

    const scribble = within(screen.getByTestId('b12-row-scribble')).getByRole('switch');
    expect(scribble.getAttribute('aria-checked')).toBe('true');
    act(() => {
      prefs.setGesture('scribbleErase.enabled', false);
    });
    expect(scribble.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(scribble);
    expect(prefs.get('gestures')['scribbleErase.enabled']).toBe(true);
  });

  it('shows each delay slider only while its switch is on, on the GESTURE_RANGES grid', async () => {
    const { services } = await renderWith(<GestureSettingsSection />);
    const prefs = services.prefs.accessor;
    const hold = screen.getByLabelText<HTMLInputElement>(t('settings.holdDelayLabel'));
    expect([hold.min, hold.max, hold.step, hold.value]).toEqual(['400', '1200', '50', '600']);
    fireEvent.change(hold, { target: { value: '700' } });
    expect(prefs.get('gestures')['hold.delayMs']).toBe(700);
    expect(hold.getAttribute('aria-valuetext')).toBe(t('settings.msValue', { value: 700 }));

    fireEvent.click(within(screen.getByTestId('b12-row-hold-repeat')).getByRole('switch'));
    expect(screen.queryByLabelText(t('settings.holdDelayLabel'))).toBeNull();

    const snap = screen.getByLabelText<HTMLInputElement>(t('settings.snapDelayLabel'));
    expect([snap.min, snap.max, snap.step, snap.value]).toEqual(['300', '1000', '50', '450']);
    fireEvent.click(within(screen.getByTestId('b12-row-hold-snap')).getByRole('switch'));
    expect(prefs.get('gestures')['snap.enabled']).toBe(false);
    expect(screen.queryByLabelText(t('settings.snapDelayLabel'))).toBeNull();
  });

  it('lists the 8 palm thresholds under Advanced and writes each to this device only', async () => {
    const { services } = await renderWith(<GestureSettingsSection />);
    const details = screen.getByTestId('b12-palm-details');
    const sliders = within(details).getAllByRole('slider');
    expect(sliders).toHaveLength(8);
    PALM_SLIDERS.forEach((slider, index) => {
      const input = sliders[index] as HTMLInputElement;
      const range = PALM_KEY_RANGES[slider.key];
      expect(input.labels?.[0]?.textContent).toBe(t(slider.label));
      expect([input.min, input.max, input.step, input.value]).toEqual(
        [range.min, range.max, slider.step, range.defaultValue].map(String),
      );
    });

    const lockout = sliders[1] as HTMLInputElement;
    fireEvent.change(lockout, { target: { value: '400' } });
    await settle();
    expect(services.device.get('palm.penLockoutMs')).toBe(400);
    await act(async () => {
      await services.device.set('palm.penLockoutMs', 200);
    });
    expect(lockout.value).toBe('200');
  });

  it('writes the HUD switch and shows the touch-details switch only with a Test Pad session', async () => {
    const pad = touchDetails();
    const { services } = await renderWith(<GestureSettingsSection testPad={pad} />);
    fireEvent.click(within(screen.getByTestId('b12-row-hud')).getByRole('switch'));
    await settle();
    expect(services.device.get('diagnostics.hud')).toBe(true);

    const details = within(screen.getByTestId('b12-row-touch-details')).getByRole('switch');
    expect(details.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(details);
    expect(pad.on()).toBe(true);
    expect(details.getAttribute('aria-checked')).toBe('true');
  });

  it('has no touch-details switch without a Test Pad session', async () => {
    await renderWith(<GestureSettingsSection />);
    expect(screen.queryByTestId('b12-row-touch-details')).toBeNull();
  });

  it('Reset restores the gestures, Pencil choices and palm thresholds and announces it', async () => {
    const { services } = await renderWith(<GestureSettingsSection />);
    const prefs = services.prefs.accessor;
    fireEvent.click(radio(t('settings.tap2UndoLabel'), t('settings.optOff')));
    fireEvent.change(screen.getAllByRole('slider').at(-1) as HTMLInputElement, {
      target: { value: '300' },
    });
    setPencilAction(prefs, 'doubleTap', 'off');
    await settle();
    expect(services.device.get('palm.handoverMs')).toBe(300);
    const before = getLiveRegionSnapshot().seq;

    fireEvent.click(screen.getByRole('button', { name: t('settings.resetDefaults') }));
    await vi.waitFor(() => {
      expect(getLiveRegionSnapshot().seq).toBe(before + 1);
    });
    expect(getLiveRegionSnapshot().message).toBe(t('settings.resetDone'));
    expect(prefs.get('gestures')).toEqual(DEFAULT_GESTURES);
    expect(readPencilPrefs(prefs.get('pencil'))).toEqual(DEFAULT_PENCIL_PREFS);
    expect(services.device.get('palm.handoverMs')).toBe(250);
    expect(
      radio(t('settings.tap2UndoLabel'), t('settings.optSingle')).getAttribute('aria-checked'),
    ).toBe('true');
  });
});
