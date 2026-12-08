import { afterEach, describe, expect, it } from 'vitest';
import { INPUT_CONFIG, PALM_CONFIG_NAMES } from '@/engine/input/config';
import {
  DEFAULT_PENCIL_PREFS,
  readPencilPrefs,
  setHoldRepeat,
  setPencilAction,
  setTapChoice,
} from '@/engine/gestures/prefs';
import { DEFAULT_GESTURES } from '@/model';
import { createTestServices } from '@/test/services';
import { PALM_KEY_RANGES } from '../services/device';
import {
  DELAY_STEP_MS,
  HOLD_DELAY_RANGE,
  PALM_SLIDERS,
  resetGestureDefaults,
  SNAP_DELAY_RANGE,
} from './settingsRows';

type Handle = Awaited<ReturnType<typeof createTestServices>>;
let handle: Handle | null = null;

afterEach(async () => {
  await handle?.dispose();
  handle = null;
});

/** The device key B2w's `keys.ts` uses for config entry `name`. */
function deviceKey(name: (typeof PALM_CONFIG_NAMES)[number]): keyof typeof PALM_KEY_RANGES {
  return `palm.${name}`;
}

describe('[GEST-1][GEST-3] palm thresholds: keys.ts and config.ts', () => {
  // B12 Tests: "keys.ts vs config.ts equality for all 8 palm.* keys". The engine may not import app code, so this
  // check lives on the app side, where both modules are visible.
  it.each(PALM_CONFIG_NAMES.map((name) => [name]))(
    '%s has the same default and range on both sides',
    (name) => {
      const config = INPUT_CONFIG[name];
      expect(PALM_KEY_RANGES[deviceKey(name)]).toEqual({
        defaultValue: config.value,
        min: config.min,
        max: config.max,
      });
    },
  );

  it('declares exactly the eight palm keys, and the sliders show them in ADR-0006 §2 rule order', () => {
    const keys = PALM_CONFIG_NAMES.map(deviceKey);
    expect(Object.keys(PALM_KEY_RANGES)).toEqual(keys);
    expect(PALM_SLIDERS.map((slider) => slider.key)).toEqual(keys);
    expect(new Set(PALM_SLIDERS.map((slider) => slider.label)).size).toBe(8);
  });

  it.each(PALM_SLIDERS.map((slider) => [slider.key, slider]))(
    '%s: the default and both bounds sit on the slider grid, in the unit its name carries',
    (_key, slider) => {
      const { defaultValue, min, max } = PALM_KEY_RANGES[slider.key];
      expect((defaultValue - min) % slider.step).toBe(0);
      expect((max - min) % slider.step).toBe(0);
      expect(slider.key.endsWith(slider.unit === 'ms' ? 'Ms' : 'Pt')).toBe(true);
    },
  );
});

describe('[GEST-3] synced delay sliders', () => {
  it.each([
    ['hold.delayMs', HOLD_DELAY_RANGE],
    ['snap.delayMs', SNAP_DELAY_RANGE],
  ] as const)('%s: the bounds and the default sit on the 50 ms grid', (key, range) => {
    expect(DELAY_STEP_MS).toBe(50);
    expect((range.max - range.min) % DELAY_STEP_MS).toBe(0);
    expect((DEFAULT_GESTURES[key] - range.min) % DELAY_STEP_MS).toBe(0);
    expect(DEFAULT_GESTURES[key]).toBeGreaterThanOrEqual(range.min);
    expect(DEFAULT_GESTURES[key]).toBeLessThanOrEqual(range.max);
  });
});

describe('[GEST-3] resetGestureDefaults on createTestServices()', () => {
  it('restores the synced gestures and Pencil choices and the 8 palm thresholds, and keeps the other choices', async () => {
    handle = await createTestServices();
    const { prefs, device } = handle.services;
    setTapChoice(prefs.accessor, 2, 'off');
    setHoldRepeat(prefs.accessor, false);
    prefs.accessor.setGesture('snap.delayMs', 900);
    setPencilAction(prefs.accessor, 'doubleTap', 'off');
    for (const slider of PALM_SLIDERS) {
      await device.set(slider.key, PALM_KEY_RANGES[slider.key].max);
    }
    await device.set('oneFingerMode', 'draw');
    await device.set('edgeProtection', 'all');
    await device.set('diagnostics.hud', true);
    expect(prefs.accessor.get('gestures')).not.toEqual(DEFAULT_GESTURES);

    await resetGestureDefaults({ prefs, device });

    expect(prefs.accessor.get('gestures')).toEqual(DEFAULT_GESTURES);
    expect(readPencilPrefs(prefs.accessor.get('pencil'))).toEqual(DEFAULT_PENCIL_PREFS);
    for (const slider of PALM_SLIDERS) {
      expect(device.get(slider.key)).toBe(PALM_KEY_RANGES[slider.key].defaultValue);
    }
    expect(device.get('oneFingerMode')).toBe('draw');
    expect(device.get('edgeProtection')).toBe('all');
    expect(device.get('diagnostics.hud')).toBe(true);
  });

  it('is idempotent on defaults', async () => {
    handle = await createTestServices();
    const { prefs, device } = handle.services;
    await resetGestureDefaults({ prefs, device });
    await resetGestureDefaults({ prefs, device });
    expect(prefs.accessor.get('gestures')).toEqual(DEFAULT_GESTURES);
    for (const slider of PALM_SLIDERS) {
      expect(device.get(slider.key)).toBe(PALM_KEY_RANGES[slider.key].defaultValue);
    }
  });
});
