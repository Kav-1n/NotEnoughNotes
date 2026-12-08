import type { StoreApi } from 'zustand/vanilla';
import type { DeviceSettingsStore } from '../services/device';
import { themeStore as defaultThemeStore, type ThemePreference, type ThemeState } from '../theme';

export const THEME_HINT_KEY = 'nen.themeHint';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function writeThemeHint(theme: ThemePreference, storage?: StorageLike | null): void {
  try {
    const target =
      storage !== undefined ? storage : typeof window !== 'undefined' ? window.localStorage : null;
    if (!target) return;
    if (theme === 'system') target.removeItem(THEME_HINT_KEY);
    else target.setItem(THEME_HINT_KEY, theme);
  } catch {
    // Ignore private-mode / blocked storage failures.
  }
}

export function hydrateTheme(
  device: Pick<DeviceSettingsStore, 'get'>,
  store: StoreApi<ThemeState> = defaultThemeStore,
  storage?: StorageLike | null,
): void {
  const theme = device.get('appearance.theme');
  const rt = device.get('appearance.reduceTransparency');
  const s = store.getState();
  if (s.theme !== theme) s.setTheme(theme);
  if (s.reduceTransparency !== rt) s.setReduceTransparency(rt);
  writeThemeHint(theme, storage);
}

export function persistTheme(
  device: Pick<DeviceSettingsStore, 'get' | 'set' | 'subscribe'>,
  store: StoreApi<ThemeState> = defaultThemeStore,
  storage?: StorageLike | null,
): () => void {
  let fromDevice = false;
  const unsubStore = store.subscribe((next, prev) => {
    if (fromDevice) return;
    if (next.theme !== prev.theme) {
      writeThemeHint(next.theme, storage);
      void device.set('appearance.theme', next.theme);
    }
    if (next.reduceTransparency !== prev.reduceTransparency) {
      void device.set('appearance.reduceTransparency', next.reduceTransparency);
    }
  });
  const sync = (): void => {
    fromDevice = true;
    try {
      hydrateTheme(device, store, storage);
    } finally {
      fromDevice = false;
    }
  };
  const u1 = device.subscribe('appearance.theme', sync);
  const u2 = device.subscribe('appearance.reduceTransparency', sync);
  return () => {
    unsubStore();
    u1();
    u2();
  };
}
