import type { DeviceSettingsStore } from '@/app/services';

/**
 * `beforeLeave` for the sign-in provider (B11w Deliverables 3 and 4). The provider has already awaited
 * `docStore.flush()`; this keeps the camera. The editor writes `editor.lastView` on every viewport change through a
 * strict `prefs` transaction it does not await, so a write of the same value acts as a barrier: IndexedDB commits
 * overlapping read-write transactions in order, so once it commits the latest camera is on disk and B1b item 14 can
 * restore the page and zoom after the redirect. It never throws and never blocks sign-in.
 */
export function createBeforeLeave(
  device: Pick<DeviceSettingsStore, 'get' | 'set'>,
): () => Promise<void> {
  return async () => {
    try {
      await device.set('editor.lastView', device.get('editor.lastView'));
    } catch {
      // The camera is a convenience; leaving for Google must still work.
    }
  };
}
