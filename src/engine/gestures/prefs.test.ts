import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_GESTURES,
  GESTURE_RANGES,
  type GestureSettings,
  type PrefsAccessor,
} from '@/model';
import { createTestServices } from '@/test/services';
import type { ActionRegistry } from '../actions/types';
import {
  DEFAULT_PENCIL_PREFS,
  holdRepeatOn,
  longPressChoice,
  PENCIL_ACTIONS,
  readPencilPrefs,
  resetGesturePrefs,
  resolveGestureAction,
  setHoldRepeat,
  setLongPressChoice,
  setPencilAction,
  setTap4Focus,
  setTapChoice,
  tap4FocusOn,
  tapChoice,
} from './prefs';

type Handle = Awaited<ReturnType<typeof createTestServices>>;
let handle: Handle | null = null;

afterEach(async () => {
  await handle?.dispose();
  handle = null;
});

async function prefs(): Promise<PrefsAccessor> {
  handle = await createTestServices();
  return handle.services.prefs.accessor;
}

function registry(...ids: string[]): Pick<ActionRegistry, 'get'> {
  return {
    get: (id) =>
      ids.includes(id) ? ({ id } as unknown as ReturnType<ActionRegistry['get']>) : undefined,
  };
}

function settings(patch: Partial<GestureSettings>): GestureSettings {
  return { ...DEFAULT_GESTURES, ...patch };
}

describe('[GEST-3] resolveGestureAction', () => {
  it('maps none to null and keeps a registered id', () => {
    const actions = registry('history.undo', 'view.focusToggle');
    expect(
      resolveGestureAction(settings({ 'touch.tap2': 'none' }), 'touch.tap2', actions),
    ).toBeNull();
    expect(
      resolveGestureAction(settings({ 'touch.tap4': 'view.focusToggle' }), 'touch.tap4', actions),
    ).toBe('view.focusToggle');
  });

  it('falls back to the default for a stale or unknown id when the default is registered', () => {
    const actions = registry('history.undo');
    for (const stale of ['history.removed', 'not an id', '']) {
      expect(resolveGestureAction(settings({ 'touch.tap2': stale }), 'touch.tap2', actions)).toBe(
        'history.undo',
      );
    }
  });

  it('resolves to null when neither the stored id nor the default is registered', () => {
    expect(
      resolveGestureAction(settings({ 'touch.tap2': 'history.removed' }), 'touch.tap2', registry()),
    ).toBeNull();
    // `touch.tap4` defaults to none: a stale id never falls back to an action.
    expect(
      resolveGestureAction(
        settings({ 'touch.tap4': 'view.removed' }),
        'touch.tap4',
        registry('view.focusToggle'),
      ),
    ).toBeNull();
  });
});

describe('[GEST-2][GEST-3] readPencilPrefs', () => {
  it.each([undefined, null, 42, 'eraserToggle', ['off', 'off']])(
    'reads %o as the defaults',
    (raw) => {
      expect(readPencilPrefs(raw)).toEqual(DEFAULT_PENCIL_PREFS);
    },
  );

  it('keeps every known action and maps garbage to system per field', () => {
    for (const action of PENCIL_ACTIONS) {
      expect(readPencilPrefs({ doubleTap: action, squeeze: action })).toEqual({
        doubleTap: action,
        squeeze: action,
      });
    }
    expect(readPencilPrefs({ doubleTap: 'off', squeeze: 'teleport' })).toEqual({
      doubleTap: 'off',
      squeeze: 'system',
    });
    expect(readPencilPrefs({ squeeze: 3 })).toEqual({ doubleTap: 'system', squeeze: 'system' });
  });
});

describe('[GEST-3] gesture prefs on createTestServices()', () => {
  it.each([
    [399, 600],
    [400, 400],
    [1200, 1200],
    [1201, 600],
  ])('hold.delayMs %d reads back as %d', async (value, expected) => {
    const p = await prefs();
    p.setGesture('hold.delayMs', value);
    expect(p.get('gestures')['hold.delayMs']).toBe(expected);
  });

  it.each([
    [299, 450],
    [300, 300],
    [1000, 1000],
    [1001, 450],
  ])('snap.delayMs %d reads back as %d', async (value, expected) => {
    const p = await prefs();
    p.setGesture('snap.delayMs', value);
    expect(p.get('gestures')['snap.delayMs']).toBe(expected);
  });

  it('uses the ranges B2 declares', () => {
    expect(GESTURE_RANGES['hold.delayMs']).toEqual({ min: 400, max: 1200 });
    expect(GESTURE_RANGES['snap.delayMs']).toEqual({ min: 300, max: 1000 });
  });

  it.each([
    [2, 'touch.tap2', 'touch.doubleTap2', 'history.undo'],
    [3, 'touch.tap3', 'touch.doubleTap3', 'history.redo'],
  ] as const)('round-trips the %d-finger tap choice', async (fingers, tap, double, action) => {
    const p = await prefs();
    expect(tapChoice(p.get('gestures'), fingers)).toBe('single');
    setTapChoice(p, fingers, 'double');
    expect(tapChoice(p.get('gestures'), fingers)).toBe('double');
    expect(p.get('gestures')[tap]).toBe('none');
    expect(p.get('gestures')[double]).toBe(action);
    setTapChoice(p, fingers, 'off');
    expect(tapChoice(p.get('gestures'), fingers)).toBe('off');
    setTapChoice(p, fingers, 'single');
    expect(p.get('gestures')[tap]).toBe(action);
    expect(p.get('gestures')[double]).toBe('none');
  });

  it('round-trips the long-press, hold-repeat and 4-finger choices', async () => {
    const p = await prefs();
    expect(longPressChoice(p.get('gestures'))).toBe('context');
    setLongPressChoice(p, 'radial');
    expect(p.get('gestures')['touch.longPress1']).toBe('palette.radial');
    expect(longPressChoice(p.get('gestures'))).toBe('radial');
    setLongPressChoice(p, 'off');
    expect(longPressChoice(p.get('gestures'))).toBe('off');
    setLongPressChoice(p, 'context');
    expect(p.get('gestures')['touch.longPress1']).toBe('menu.context');

    expect(holdRepeatOn(p.get('gestures'))).toBe(true);
    setHoldRepeat(p, false);
    expect(holdRepeatOn(p.get('gestures'))).toBe(false);
    p.setGesture('touch.hold3', 'history.redo');
    expect(holdRepeatOn(p.get('gestures'))).toBe(true);
    setHoldRepeat(p, true);
    expect(p.get('gestures')['touch.hold2']).toBe('history.undo');

    expect(tap4FocusOn(p.get('gestures'))).toBe(false);
    setTap4Focus(p, true);
    expect(tap4FocusOn(p.get('gestures'))).toBe(true);
    setTap4Focus(p, false);
    expect(p.get('gestures')['touch.tap4']).toBe('none');
  });

  it('sets one Pencil action at a time and resets gestures and Pencil to defaults', async () => {
    const p = await prefs();
    setPencilAction(p, 'doubleTap', 'eraserToggle');
    setPencilAction(p, 'squeeze', 'off');
    expect(readPencilPrefs(p.get('pencil'))).toEqual({ doubleTap: 'eraserToggle', squeeze: 'off' });
    setPencilAction(p, 'doubleTap', 'radialPalette');
    expect(readPencilPrefs(p.get('pencil'))).toEqual({
      doubleTap: 'radialPalette',
      squeeze: 'off',
    });

    setTapChoice(p, 2, 'off');
    p.setGesture('hold.delayMs', 900);
    resetGesturePrefs(p);
    expect(p.get('gestures')).toEqual(DEFAULT_GESTURES);
    expect(readPencilPrefs(p.get('pencil'))).toEqual(DEFAULT_PENCIL_PREFS);
  });
});
