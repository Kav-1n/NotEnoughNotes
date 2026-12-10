import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PENCIL_PREFS,
  readPencilPrefs,
  setPencilAction,
  tapChoice,
} from '@/engine/gestures/prefs';
import { INPUT_CONFIG } from '@/engine/input/config';
import { DEFAULT_GESTURES } from '@/model';
import { parseTrace, type NenTrace, type TraceRecorder } from '@/engine/traces/trace';
import { createFakeBridge, type FakeBridge } from '@/platform/testing';
import { createTestServices } from '@/test/services';
import { getLiveRegionSnapshot } from '@/ui/a11y';
import { t } from '@/ui/strings';
import type { Diagnostics } from '@/engine/diagnostics/diagnostics';
import { registerHudEngine } from '../editor/hud/hudEngine';
import { clearHudForced, setHudForcedByHook } from '../editor/hud/hudParam';
import { noteHudLaunch } from '../editor/hud/launchFlag';
import { traceFileName } from '../editor/hud/traceExport';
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
  clearHudForced();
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

  it('[GEST-1] Contact size shows the owner-approved helper line linked via aria-describedby, and no other palm slider has one (HF8)', async () => {
    const EXPECTED_HINT =
      'Touches wider than this count as your resting hand while Apple Pencil is on or near the screen, for 1.5 seconds after it lifts, and always when One-finger drag is set to Draw. At other times, flat fingers up to 112 pt can still scroll and zoom, but never tap, select or edit.';

    await renderWith(<GestureSettingsSection />);

    const contactRow = screen.getByTestId('b12-row-palm.contactSizePt');
    const contactInput = within(contactRow).getByRole('slider');
    const describedBy = contactInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();

    const hintEl = describedBy ? document.getElementById(describedBy) : null;
    expect(hintEl).not.toBeNull();
    expect(contactRow.contains(hintEl)).toBe(true);
    expect(hintEl?.textContent).toBe(EXPECTED_HINT);
    expect(within(contactRow).getByText(EXPECTED_HINT)).toBe(hintEl);

    for (const slider of PALM_SLIDERS.slice(1)) {
      const row = screen.getByTestId(`b12-row-${slider.key}`);
      const input = within(row).getByRole('slider');
      expect(input.hasAttribute('aria-describedby')).toBe(false);
      // SliderRow renders only the Slider wrapper when there is no hint.
      expect(row.children).toHaveLength(1);
    }
  });

  it('[GEST-1] Contact size helper copy stays in sync with INPUT_CONFIG bounds and pen-window default (HF8)', () => {
    const hint = t('settings.palmContactSizeHint');
    expect(INPUT_CONFIG.contactSizePt.max).toBe(112);
    expect(INPUT_CONFIG.penWindowMs.value).toBe(1500);
    expect(hint).toContain(`${String(INPUT_CONFIG.contactSizePt.max)} pt`);
    expect(hint).toContain(`${String(INPUT_CONFIG.penWindowMs.value / 1000)} seconds`);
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

  it('[INK-9] shows Stroke prediction and Export ink trace directly below the HUD switch while it is on, with no force', async () => {
    const { services } = await renderWith(<GestureSettingsSection testPad={touchDetails()} />);
    const hudRow = screen.getByTestId('b12-row-hud');
    expect(screen.queryByTestId('q1-row-prediction')).toBeNull();
    expect(screen.queryByTestId('q1-row-export-trace')).toBeNull();

    fireEvent.click(within(hudRow).getByRole('switch'));
    await settle();
    const rows = [...(hudRow.parentElement?.children ?? [])].map((row) =>
      row.getAttribute('data-testid'),
    );
    expect(rows).toEqual([
      'b12-row-hud',
      'q1-row-prediction',
      'q1-row-export-trace',
      'b12-row-touch-details',
    ]);
    const prediction = screen.getByRole('switch', { name: t('settings.diagnosticsPrediction') });
    expect(within(screen.getByTestId('q1-row-prediction')).getByRole('switch')).toBe(prediction);
    expect(prediction.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(t('settings.diagnosticsPredictionHint'))).toBeTruthy();

    fireEvent.click(prediction);
    await settle();
    expect(services.device.get('diagnostics.prediction')).toBe(false);
    expect(prediction.getAttribute('aria-checked')).toBe('false');
    await act(async () => {
      await services.device.set('diagnostics.prediction', true);
    });
    expect(prediction.getAttribute('aria-checked')).toBe('true');

    // Turning the HUD off hides both rows and leaves the prediction choice as it was.
    fireEvent.click(within(hudRow).getByRole('switch'));
    await settle();
    expect(screen.queryByTestId('q1-row-prediction')).toBeNull();
    expect(screen.queryByTestId('q1-row-export-trace')).toBeNull();
    expect(services.device.get('diagnostics.prediction')).toBe(true);
  });

  it('[INK-9] shows both rows while ?hud=1 forces the HUD with its switch off, and drops them with the force', async () => {
    // compose() notes the launch URL before anything renders; the force never writes the setting.
    noteHudLaunch({ hash: '', search: '?hud=1' });
    const { services } = await renderWith(<GestureSettingsSection />);
    const hudRow = screen.getByTestId('b12-row-hud');
    expect(services.device.get('diagnostics.hud')).toBe(false);
    expect(within(hudRow).getByRole('switch').getAttribute('aria-checked')).toBe('false');
    const rows = [...(hudRow.parentElement?.children ?? [])].map((row) =>
      row.getAttribute('data-testid'),
    );
    expect(rows).toEqual(['b12-row-hud', 'q1-row-prediction', 'q1-row-export-trace']);
    expect(screen.getByRole('switch', { name: t('settings.diagnosticsPrediction') })).toBeTruthy();
    expect(screen.getByRole('button', { name: t('settings.diagnosticsExportTrace') })).toBeTruthy();

    // Dropping the force (the ⌥⇧⌘D toggle hiding the HUD) takes both rows away while Settings stays open.
    act(() => {
      clearHudForced();
    });
    expect(screen.queryByTestId('q1-row-prediction')).toBeNull();
    expect(screen.queryByTestId('q1-row-export-trace')).toBeNull();
    expect(services.device.get('diagnostics.hud')).toBe(false);
  });

  it('[INK-9] shows neither row with the HUD switch off and no force, and follows the e2e hook live', async () => {
    await renderWith(<GestureSettingsSection />);
    expect(screen.queryByTestId('q1-row-prediction')).toBeNull();
    expect(screen.queryByTestId('q1-row-export-trace')).toBeNull();

    act(() => {
      setHudForcedByHook(true);
    });
    expect(screen.getByTestId('q1-row-prediction')).toBeTruthy();
    expect(screen.getByTestId('q1-row-export-trace')).toBeTruthy();
    act(() => {
      setHudForcedByHook(false);
    });
    expect(screen.queryByTestId('q1-row-prediction')).toBeNull();
    expect(screen.queryByTestId('q1-row-export-trace')).toBeNull();
  });

  it('[INK-9] Export ink trace is a keyboard-reachable button that downloads a valid 0-event trace with no editor', async () => {
    const handle = await renderWith(<GestureSettingsSection />);
    const bridge = handle.bridge as FakeBridge;
    await act(async () => {
      await handle.services.device.set('diagnostics.hud', true);
    });
    const button = screen.getByRole('button', { name: t('settings.diagnosticsExportTrace') });
    const row = screen.getByTestId('q1-row-export-trace');
    expect(within(row).getByRole('button')).toBe(button);
    // The button names the row, so its text shows once; the download icon is the button's own leading icon (a
    // direct child, spaced from the text by the button's gap) and is hidden from assistive tech.
    expect(within(row).getAllByText(t('settings.diagnosticsExportTrace'))).toHaveLength(1);
    expect(button.children).toHaveLength(2);
    expect(button.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(button.lastElementChild?.textContent).toBe(t('settings.diagnosticsExportTrace'));
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.tabIndex).toBe(0);
    button.focus();
    expect(document.activeElement).toBe(button);
    const before = getLiveRegionSnapshot().seq;

    fireEvent.click(button);
    await vi.waitFor(() => {
      expect(bridge.savedFiles).toHaveLength(1);
    });
    const saved = bridge.savedFiles[0];
    expect(saved?.name).toMatch(/^notenoughnotes-\d{8}-\d{6}\.nentrace\.json$/);
    expect(saved?.name).toBe(traceFileName(handle.clock.now()));
    expect(saved?.blob.type).toBe('application/json');
    const trace = parseTrace(JSON.parse((await saved?.blob.text()) ?? 'null'));
    expect(trace.events).toEqual([]);
    expect(trace.viewport.pageId).toBeNull();
    // Ruling 5: nothing recorded is not an error, so nothing is announced.
    expect(getLiveRegionSnapshot().seq).toBe(before);
  });

  it("[INK-9] Export ink trace downloads the mounted editor's rolling ring", async () => {
    const ring: NenTrace = {
      format: 'nentrace',
      version: 1,
      recordedAt: '2026-12-09T05:00:00.000Z',
      userAgent: 'test',
      viewport: {
        width: 1024,
        height: 768,
        dpr: 2,
        zoom: 1.5,
        fitWidth: false,
        pageId: 'pg:1',
        topPt: 12,
      },
      events: [
        {
          kind: 'down',
          pointerId: 1,
          pointerType: 'pen',
          button: 0,
          buttons: 1,
          t: 0,
          x: 10,
          y: 20,
          width: 1,
          height: 1,
          pressure: 0.5,
          shiftKey: false,
          altKey: false,
          samples: [
            { x: 10, y: 20, t: 0, pressure: 0.5, tiltX: 12, tiltY: -8, twist: 0, buttons: 1 },
          ],
          predicted: [],
        },
      ],
    };
    const unregister = registerHudEngine({
      diagnostics: {} as Diagnostics,
      trace: { recent: () => ring } as unknown as TraceRecorder,
      pageDocs: () => 0,
      tileBytes: () => 0,
    });
    try {
      const handle = await renderWith(<GestureSettingsSection />);
      const bridge = handle.bridge as FakeBridge;
      await act(async () => {
        await handle.services.device.set('diagnostics.hud', true);
      });
      fireEvent.click(screen.getByRole('button', { name: t('settings.diagnosticsExportTrace') }));
      await vi.waitFor(() => {
        expect(bridge.savedFiles).toHaveLength(1);
      });
      const text = (await bridge.savedFiles[0]?.blob.text()) ?? 'null';
      expect(parseTrace(JSON.parse(text))).toEqual(ring);
    } finally {
      unregister();
    }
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

  it('[SEL-2][SET-1] renders the Alignment guides switch last in Canvas & pen gestures, toggles it, and resets it (C4)', async () => {
    const { services } = await renderWith(<GestureSettingsSection />);
    const row = screen.getByTestId('c4-row-smart-guides');
    expect(within(row).getByText(t('settings.smartGuidesLabel'))).toBeTruthy();
    expect(within(row).getByText(t('settings.smartGuidesSub'))).toBeTruthy();
    const toggle = within(row).getByRole('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(toggle);
    await settle();
    expect(services.device.get('selection.smartGuides')).toBe(false);
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: t('settings.resetDefaults') }));
    await settle();
    expect(services.device.get('selection.smartGuides')).toBe(true);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });
});
