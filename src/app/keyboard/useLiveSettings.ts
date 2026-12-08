/**
 * Live, render-stable reads of the settings B12's surfaces show: the overlay's Touch & Pencil tab, the Settings row
 * groups and the Test Pad (B12 items 6 and 7). `prefs.get()` builds a fresh object on every call, so the snapshots
 * are cached by shallow equality for `useSyncExternalStore`.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { type PencilPrefs, readPencilPrefs } from '@/engine/gestures/prefs';
import type { GestureSettings, PrefsAccessor, PrefsKey } from '@/model';
import type { DeviceSettingKey, DeviceSettingsStore, DeviceSettingValue } from '../services/device';

function shallowEqual(a: object, b: object): boolean {
  const left = a as Readonly<Record<string, unknown>>;
  const right = b as Readonly<Record<string, unknown>>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.is(left[key], right[key]))
  );
}

interface SnapshotStore<T> {
  readonly subscribe: (onChange: () => void) => () => void;
  readonly getSnapshot: () => T;
}

function prefsStore<T extends object>(
  prefs: PrefsAccessor,
  key: PrefsKey,
  read: (prefs: PrefsAccessor) => T,
): SnapshotStore<T> {
  let cached: T | null = null;
  return {
    subscribe: (onChange) =>
      prefs.observe((change) => {
        if (change.keys.includes(key)) onChange();
      }),
    getSnapshot: () => {
      const next = read(prefs);
      if (cached !== null && shallowEqual(cached, next)) return cached;
      cached = next;
      return next;
    },
  };
}

const readGestures = (prefs: PrefsAccessor): GestureSettings => prefs.get('gestures');
const readPencil = (prefs: PrefsAccessor): PencilPrefs => readPencilPrefs(prefs.get('pencil'));

/** The synced gesture settings (`prefs.gestures`), re-rendering on local and remote changes. */
export function useGestureSettings(prefs: PrefsAccessor): GestureSettings {
  const store = useMemo(() => prefsStore(prefs, 'gestures', readGestures), [prefs]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

/** The synced Pencil double-tap and squeeze actions (`prefs.pencil`). */
export function usePencilPrefs(prefs: PrefsAccessor): PencilPrefs {
  const store = useMemo(() => prefsStore(prefs, 'pencil', readPencil), [prefs]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}

/** One per-device setting (`services.device`); every B12 key holds a primitive, so snapshots compare by value. */
export function useDeviceSetting<K extends DeviceSettingKey>(
  device: DeviceSettingsStore,
  key: K,
): DeviceSettingValue<K> {
  const store = useMemo<SnapshotStore<DeviceSettingValue<K>>>(
    () => ({
      subscribe: (onChange) => device.subscribe(key, onChange),
      getSnapshot: () => device.get(key),
    }),
    [device, key],
  );
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
