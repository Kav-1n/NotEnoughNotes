import type { DeviceSettingsStore } from '../services/device';
import { themeStore as defaultThemeStore, type ThemePreference, type ThemeState } from '../theme';
import type { StoreApi } from 'zustand/vanilla';

export const THEME_HINT_KEY = 'nen.themeHint';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Mirrors the explicit theme choice into `localStorage['nen.themeHint']` for `public/theme-hint.js` (R6).
 * Removes the key when `theme === 'system'` so the pre-JS script follows OS `prefers-color-scheme`.
 * Swallows storage errors (private mode / quota).
 */
export function writeThemeHint(theme: ThemePreference, storage?: StorageLike | null): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    if (theme === 'system') {
      target.removeItem(THEME_HINT_KEY);
    } else {
      target.setItem(THEME_HINT_KEY, theme);
    }
  } catch {
    // Ignore private-mode / blocked storage failures; DeviceSettings remains source of truth.
  }
}

/**
 * Hydrates `themeStore` from persisted device settings and re-syncs the pre-JS hint.
 * Called in `compose()` immediately before `bindThemeToDocument()` so first paint matches (R4, R6).
 */
export function hydrateTheme(
  device: Pick<DeviceSettingsStore, 'get'>,
  store: StoreApi<ThemeState> = defaultThemeStore,
  storage?: StorageLike | null,
): void {
  const theme = device.get('appearance.theme');
  const reduceTransparency = device.get('appearance.reduceTransparency');
  const state = store.getState();
  if (state.theme !== theme) {
    state.setTheme(theme);
  }
  if (state.reduceTransparency !== reduceTransparency) {
    state.setReduceTransparency(reduceTransparency);
  }
  writeThemeHint(theme, storage);
}

/**
 * Persists `themeStore` changes into `device` (`appearance.theme`, `appearance.reduceTransparency`)
 * and mirrors `appearance.theme` to `nen.themeHint`, while staying in sync with cross-tab device updates.
 */
export function persistTheme(
  device: Pick<DeviceSettingsStore, 'get' | 'set' | 'subscribe'>,
  store: StoreApi<ThemeState> = defaultThemeStore,
  storage?: StorageLike | null,
): () => void {
  let syncingFromDevice = false;

  const unsubStore = store.subscribe((next, prev) => {
    if (syncingFromDevice) return;
    if (next.theme !== prev.theme) {
      writeThemeHint(next.theme, storage);
      void device.set('appearance.theme', next.theme);
    }
    if (next.reduceTransparency !== prev.reduceTransparency) {
      void device.set('appearance.reduceTransparency', next.reduceTransparency);
    }
  });

  const syncFromDevice = (): void => {
    syncingFromDevice = true;
    try {
      hydrateTheme(device, store, storage);
    } finally {
      syncingFromDevice = false;
    }
  };

  const unsubTheme = device.subscribe('appearance.theme', syncFromDevice);
  const unsubRt = device.subscribe('appearance.reduceTransparency', syncFromDevice);

  return () => {
    unsubStore();
    unsubTheme();
    unsubRt();
  };
}
