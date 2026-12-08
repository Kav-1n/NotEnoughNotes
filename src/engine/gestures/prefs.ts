/**
 * Gesture and Pencil preference helpers (B12 item 1). Reads are pure and never write defaults back; Settings choices
 * write through `prefs.setGesture` (and `prefs.set('pencil', …)`) only. B2's `model/prefs.ts` owns the synced keys,
 * their defaults and ranges.
 */
import {
  DEFAULT_GESTURES,
  type GestureActionKey,
  type GestureSettings,
  type PrefsAccessor,
} from '@/model';
import type { ActionRegistry } from '../actions/types';

/**
 * The action a gesture key runs: `null` for `'none'`; a registered id as stored; a stale or unknown id falls back to
 * the key's default when that is registered, else `null` (never throws, never writes).
 */
export function resolveGestureAction(
  settings: GestureSettings,
  key: GestureActionKey,
  actions: Pick<ActionRegistry, 'get'>,
): string | null {
  const value = settings[key];
  if (value === 'none') return null;
  if (actions.get(value) !== undefined) return value;
  const fallback = DEFAULT_GESTURES[key];
  return fallback !== 'none' && actions.get(fallback) !== undefined ? fallback : null;
}

// --- Pencil (ADR-0006 §4) ------------------------------------------------------------------------------------------

export const PENCIL_ACTIONS = [
  'system',
  'eraserToggle',
  'previousTool',
  'colorPalette',
  'radialPalette',
  'off',
] as const;

export type PencilAction = (typeof PENCIL_ACTIONS)[number];

export interface PencilPrefs {
  readonly doubleTap: PencilAction;
  readonly squeeze: PencilAction;
}

export const DEFAULT_PENCIL_PREFS: PencilPrefs = Object.freeze({
  doubleTap: 'system',
  squeeze: 'system',
});

function isPencilAction(value: unknown): value is PencilAction {
  return typeof value === 'string' && (PENCIL_ACTIONS as readonly string[]).includes(value);
}

function asRecord(raw: unknown): Readonly<Record<string, unknown>> | null {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

/** The synced `pencil` value with garbage mapped to `'system'` per field. */
export function readPencilPrefs(raw: unknown): PencilPrefs {
  const r = asRecord(raw);
  if (r === null) return DEFAULT_PENCIL_PREFS;
  const doubleTap = r.doubleTap;
  const squeeze = r.squeeze;
  return {
    doubleTap: isPencilAction(doubleTap) ? doubleTap : 'system',
    squeeze: isPencilAction(squeeze) ? squeeze : 'system',
  };
}

/** Sets one Pencil action, keeping any other fields of the stored value. */
export function setPencilAction(
  prefs: PrefsAccessor,
  which: keyof PencilPrefs,
  value: PencilAction,
): void {
  prefs.set('pencil', { ...(asRecord(prefs.get('pencil')) ?? {}), [which]: value });
}

// --- Settings choices (11-settings.md §2.2) -----------------------------------------------------------------------

export type TapChoice = 'single' | 'double' | 'off';
export type LongPressChoice = 'context' | 'radial' | 'off';

const TAP_KEYS = {
  2: { tap: 'touch.tap2', double: 'touch.doubleTap2', action: 'history.undo' },
  3: { tap: 'touch.tap3', double: 'touch.doubleTap3', action: 'history.redo' },
} as const;

/** The 2-finger (Undo) or 3-finger (Redo) tap variant. */
export function tapChoice(settings: GestureSettings, fingers: 2 | 3): TapChoice {
  const keys = TAP_KEYS[fingers];
  if (settings[keys.tap] !== 'none') return 'single';
  if (settings[keys.double] !== 'none') return 'double';
  return 'off';
}

/** Single fires on lift; Double maps the single key to `none` so a single tap waits for nothing (ADR-0006 §3). */
export function setTapChoice(prefs: PrefsAccessor, fingers: 2 | 3, choice: TapChoice): void {
  const keys = TAP_KEYS[fingers];
  prefs.setGesture(keys.tap, choice === 'single' ? keys.action : 'none');
  prefs.setGesture(keys.double, choice === 'double' ? keys.action : 'none');
}

export function longPressChoice(settings: GestureSettings): LongPressChoice {
  const value = settings['touch.longPress1'];
  if (value === 'none') return 'off';
  return value === 'palette.radial' ? 'radial' : 'context';
}

export function setLongPressChoice(prefs: PrefsAccessor, choice: LongPressChoice): void {
  prefs.setGesture(
    'touch.longPress1',
    choice === 'context' ? 'menu.context' : choice === 'radial' ? 'palette.radial' : 'none',
  );
}

/** Hold to repeat Undo/Redo: on while either hold key runs an action. */
export function holdRepeatOn(settings: GestureSettings): boolean {
  return settings['touch.hold2'] !== 'none' || settings['touch.hold3'] !== 'none';
}

export function setHoldRepeat(prefs: PrefsAccessor, on: boolean): void {
  prefs.setGesture('touch.hold2', on ? 'history.undo' : 'none');
  prefs.setGesture('touch.hold3', on ? 'history.redo' : 'none');
}

export function tap4FocusOn(settings: GestureSettings): boolean {
  return settings['touch.tap4'] === 'view.focusToggle';
}

export function setTap4Focus(prefs: PrefsAccessor, on: boolean): void {
  prefs.setGesture('touch.tap4', on ? 'view.focusToggle' : 'none');
}

/** Reset gestures to defaults: deletes the stored gesture and Pencil keys (defaults are never written). */
export function resetGesturePrefs(prefs: PrefsAccessor): void {
  prefs.reset('gestures');
  prefs.reset('pencil');
}
