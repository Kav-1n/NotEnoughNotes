// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeBridge } from '@/platform/testing';
import { loadDevice, openLocalStore, type DocsMessage } from '@/storage';
import type { DeviceBroadcastMessage } from '../services/device';
import {
  createFakeClock,
  createIsolatedIdb,
  createManualFrames,
  createMemoryBroadcastHub,
} from '@/test/data';
import { createBootLoadDeviceOptions } from '../services/boot';
import { resetScreens } from '../router';
import { resetSlots } from '../slots';
import { resetStatusStore, resetToasts } from '../status';
import { resetThemeStore } from '../theme';

describe('[ONB-1] Ruling 10: compose() first-run and onboarding install hooks', () => {
  afterEach(() => {
    vi.doUnmock('./firstRun');
    vi.doUnmock('./install');
    vi.resetModules();
    vi.restoreAllMocks();
    resetScreens();
    resetSlots();
    resetStatusStore();
    resetToasts();
    resetThemeStore();
    window.location.hash = '';
  });

  it('resolves on the Library when the firstRun import rejects and produces no unhandled rejection when install rejects', async () => {
    vi.doMock('./firstRun', () => {
      throw new Error('offline chunk failure');
    });
    vi.doMock('./install', () => {
      throw new Error('offline install chunk failure');
    });

    const { compose } = await import('../compose');
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const device = await loadDevice(store, {
      clock,
      ids: createBootLoadDeviceOptions({ clock }).ids,
    });
    expect(device.firstRun).toBe(true);

    const unhandled: unknown[] = [];
    const onUnhandled = (ev: PromiseRejectionEvent): void => {
      unhandled.push(ev.reason);
    };
    window.addEventListener('unhandledrejection', onUnhandled);

    const composed = await compose({
      store,
      device,
      bridge: createFakeBridge(),
      clock,
      frames: createManualFrames(),
      broadcast: createMemoryBroadcastHub<DocsMessage>().connect(),
      deviceBroadcast: createMemoryBroadcastHub<DeviceBroadcastMessage>().connect(),
      win: window,
    });

    try {
      expect(composed.router.current().kind).toBe('library');
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).toEqual([]);
    } finally {
      window.removeEventListener('unhandledrejection', onUnhandled);
      composed.dispose();
      store.close();
    }
  });

  it('leaves no unhandled rejection when the onboarding install hook throws', async () => {
    // In the app, B14's `vite:preloadError` listener calls preventDefault(), so a failed chunk import resolves
    // undefined instead of rejecting and the failure surfaces inside the success callback. A throwing hook takes
    // the same path (a Vitest mock factory cannot resolve undefined).
    vi.doMock('./install', () => ({
      installOnboarding: () => {
        throw new Error('install hook failure');
      },
    }));

    const { compose } = await import('../compose');
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    await loadDevice(store, { clock, ids: createBootLoadDeviceOptions({ clock }).ids });
    const returningDevice = await loadDevice(store, {
      clock,
      ids: createBootLoadDeviceOptions({ clock }).ids,
    });

    const unhandled: unknown[] = [];
    const onUnhandled = (ev: PromiseRejectionEvent): void => {
      unhandled.push(ev.reason);
    };
    window.addEventListener('unhandledrejection', onUnhandled);

    const composed = await compose({
      store,
      device: returningDevice,
      bridge: createFakeBridge(),
      clock,
      frames: createManualFrames(),
      broadcast: createMemoryBroadcastHub<DocsMessage>().connect(),
      deviceBroadcast: createMemoryBroadcastHub<DeviceBroadcastMessage>().connect(),
      win: window,
    });

    try {
      expect(composed.router.current().kind).toBe('library');
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).toEqual([]);
    } finally {
      window.removeEventListener('unhandledrejection', onUnhandled);
      composed.dispose();
      store.close();
    }
  });

  it('never loads firstRun on a returning device (firstRun: false)', async () => {
    const firstRunLoaded = vi.fn();
    vi.doMock('./firstRun', () => {
      firstRunLoaded();
      return {
        isE2eFirstRunSkipped: () => false,
        maybeAutoOpenWelcome: () => false,
      };
    });

    const { compose } = await import('../compose');
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    // First boot creates the device record; second loadDevice returns firstRun: false.
    await loadDevice(store, { clock, ids: createBootLoadDeviceOptions({ clock }).ids });
    const returningDevice = await loadDevice(store, {
      clock,
      ids: createBootLoadDeviceOptions({ clock }).ids,
    });
    expect(returningDevice.firstRun).toBe(false);

    const composed = await compose({
      store,
      device: returningDevice,
      bridge: createFakeBridge(),
      clock,
      frames: createManualFrames(),
      broadcast: createMemoryBroadcastHub<DocsMessage>().connect(),
      deviceBroadcast: createMemoryBroadcastHub<DeviceBroadcastMessage>().connect(),
      win: window,
    });

    try {
      expect(firstRunLoaded).not.toHaveBeenCalled();
      expect(composed.router.current().kind).toBe('library');
    } finally {
      composed.dispose();
      store.close();
    }
  });
});
