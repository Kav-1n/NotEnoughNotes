import type { StoreApi } from 'zustand/vanilla';
import type { DeviceSettingsStore } from '../services/device';
import { themeStore as defaultThemeStore, type ThemeState } from '../theme';
import {
  hydrateTheme,
  THEME_HINT_KEY,
  writeThemeHint,
  type StorageLike,
} from '../theme/hydrateTheme';

export { hydrateTheme, THEME_HINT_KEY, writeThemeHint, type StorageLike };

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
