import type { DeviceSettings } from '@/engine';
import { clampConfig, PALM_CONFIG_NAMES } from '@/engine/input/config';
import type { DeviceSettingsStore } from '@/app/services';

// `selection.lassoFilters` is here so the selection extension follows the lasso options panel
// (B3s-fix ruling 11): the panel writes the device store and the engine reads it on `subscribe`.
const keys = [
  'oneFingerMode',
  'hoverPreview',
  'handedness',
  'penSeen',
  'edgeProtection',
  'tools.state',
  'selection.lassoFilters',
] as const;

export function createEngineDeviceSettings(device: DeviceSettingsStore): DeviceSettings {
  return {
    get oneFingerMode() {
      return device.get('oneFingerMode');
    },
    get hoverPreview() {
      return device.get('hoverPreview');
    },
    get handedness() {
      return device.get('handedness');
    },
    get penSeen() {
      return device.get('penSeen');
    },
    get palm() {
      return Object.fromEntries(
        PALM_CONFIG_NAMES.map((key) => [key, clampConfig(key, device.get(`palm.${key}`))]),
      );
    },
    markPenSeen() {
      if (!device.get('penSeen'))
        void device.set('penSeen', true).catch((error: unknown) => {
          console.error('[editor] failed to save Pencil preference', error);
        });
    },
    subscribe(cb) {
      const cleanups = [
        ...keys.map((key) => device.subscribe(key, cb)),
        ...PALM_CONFIG_NAMES.map((key) => device.subscribe(`palm.${key}`, cb)),
      ];
      return () => {
        for (const cleanup of cleanups) cleanup();
      };
    },
    // region B1b
    get edgeProtection() {
      return device.get('edgeProtection');
    },
    // endregion B1b
    // region B3
    get toolsState() {
      return device.get('tools.state');
    },
    setToolsState(value) {
      void device.set('tools.state', value).catch((error: unknown) => {
        console.error('[editor] failed to save tools state', error);
      });
    },
    // endregion B3
    // region B3s
    get lassoFilters() {
      return device.get('selection.lassoFilters');
    },
    setLassoFilters(filters) {
      void device.set('selection.lassoFilters', filters).catch((error: unknown) => {
        console.error('[editor] failed to save lasso filters', error);
      });
    },
    // endregion B3s
    // region B3x
    // endregion B3x
    // region B7
    // endregion B7
    // region B10
    // endregion B10
  };
}
