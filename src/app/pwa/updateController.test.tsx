import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestIdleGate } from '@/test/idle';
import { PWA_CONTROLLING_FALLBACK_MS, PwaStatusStore } from '../pwaEvents';
import { resetStatusStore, statusStore } from '../status';
import { SW_UPDATE_CHECK_INTERVAL_MS, startUpdateCadence } from './updateCadence';
import {
  bindUpdateController,
  flushBeforeReload,
  RELOAD_FLUSH_TIMEOUT_MS,
} from './updateController';

function setup(flush: () => Promise<void> = () => Promise.resolve()) {
  const pwa = new PwaStatusStore();
  const log: string[] = [];
  pwa.setUpdateHandler(() => {
    log.push('skipWaiting');
    return Promise.resolve();
  });
  pwa.setReloadFn(() => {
    log.push('reload');
  });
  pwa.setHadControllerAtBoot(true);
  const idle = createTestIdleGate(true);
  const docStore = {
    flush: vi.fn(() => {
      log.push('flush');
      return flush();
    }),
  };
  return { pwa, idle, docStore, log };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  resetStatusStore();
  vi.useRealTimers();
});

describe('bindUpdateController — idle-gated Update ready', () => {
  it('buffers needRefresh before binding and shows Update ready only once idle', () => {
    const { pwa, idle, docStore } = setup();
    idle.setIdle(false);
    pwa.notifyNeedRefresh(); // fires before compose() finished
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    expect(statusStore.getState().updateReady).toBe(false);
    idle.setIdle(true);
    expect(statusStore.getState().updateReady).toBe(true);
    unbind();
  });

  it('keeps the banner once shown, even when contact starts (a tap on Reload is contact)', () => {
    const { pwa, idle, docStore } = setup();
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    pwa.notifyNeedRefresh();
    expect(statusStore.getState().updateReady).toBe(true);
    idle.setIdle(false);
    expect(statusStore.getState().updateReady).toBe(true);
    unbind();
  });

  it('Later suppresses the banner for the waiting worker', () => {
    const { pwa, idle, docStore } = setup();
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    pwa.notifyNeedRefresh();
    statusStore.getState().setUpdateReady(false); // StatusHost `Later`
    expect(pwa.getSnapshot().dismissed).toBe(true);
    idle.setIdle(false);
    idle.setIdle(true);
    expect(statusStore.getState().updateReady).toBe(false);
    unbind();
  });

  it('[D1] Reload flushes before SKIP_WAITING, then reloads once on controlling', async () => {
    const { pwa, idle, docStore, log } = setup();
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    pwa.notifyNeedRefresh();
    statusStore.getState().handlers.onReload?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toEqual(['flush', 'skipWaiting']);
    pwa.notifyControllerChange();
    pwa.notifyControllerChange();
    await vi.advanceTimersByTimeAsync(PWA_CONTROLLING_FALLBACK_MS + 10);
    expect(log).toEqual(['flush', 'skipWaiting', 'reload']);
    unbind();
  });

  it('falls back to one reload when controlling never arrives', async () => {
    const { pwa, idle, docStore, log } = setup();
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    await pwa.applyUpdate();
    await vi.advanceTimersByTimeAsync(PWA_CONTROLLING_FALLBACK_MS);
    expect(log.filter((l) => l === 'reload')).toHaveLength(1);
    unbind();
  });

  it('[D7] aborts without SKIP_WAITING or reload when flush rejects', async () => {
    const { pwa, idle, docStore, log } = setup(() => Promise.reject(new Error('disk full')));
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    pwa.notifyNeedRefresh();
    expect(statusStore.getState().updateReady).toBe(true);
    await expect(pwa.applyUpdate()).resolves.toBe('aborted');
    expect(log).toEqual(['flush']);
    expect(statusStore.getState().updateReady).toBe(true);
    unbind();
  });

  it('[D7] aborts when flush hangs longer than 2 s', async () => {
    const { pwa, idle, docStore, log } = setup(() => new Promise<void>(() => undefined));
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    pwa.notifyNeedRefresh();
    const result = pwa.applyUpdate();
    await vi.advanceTimersByTimeAsync(RELOAD_FLUSH_TIMEOUT_MS);
    await expect(result).resolves.toBe('aborted');
    expect(log).toEqual(['flush']);
    unbind();
  });

  it('sibling tab flushes and shows anotherTab without reloading; Reload then reloads after a flush', async () => {
    const { pwa, idle, docStore, log } = setup();
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    pwa.notifyControllerChange();
    await vi.advanceTimersByTimeAsync(0);
    expect(statusStore.getState().anotherTab).toBe(true);
    expect(log).toEqual(['flush']);
    statusStore.getState().handlers.onReload?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toEqual(['flush', 'flush', 'reload']);
    unbind();
  });

  it('anotherTab Reload aborts when flush fails', async () => {
    const { pwa, idle, docStore, log } = setup(() => Promise.reject(new Error('x')));
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    pwa.notifyControllerChange();
    await vi.advanceTimersByTimeAsync(0);
    statusStore.getState().handlers.onReload?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(log).not.toContain('reload');
    unbind();
  });

  it('first install (no controller at boot) sets neither banner', async () => {
    const { pwa, idle, docStore } = setup();
    pwa.setHadControllerAtBoot(false);
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    pwa.notifyControllerChange();
    await vi.advanceTimersByTimeAsync(0);
    expect(statusStore.getState().anotherTab).toBe(false);
    expect(statusStore.getState().updateReady).toBe(false);
    unbind();
  });

  it('buffers a controller change that fires before composition', async () => {
    const { pwa, idle, docStore } = setup();
    pwa.notifyControllerChange();
    pwa.notifyPreloadError();
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    await vi.advanceTimersByTimeAsync(0);
    expect(statusStore.getState().anotherTab).toBe(true);
    unbind();
  });

  it('preload errors never reload (no loop) and keep flushing safe', async () => {
    const { pwa, idle, docStore, log } = setup();
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    pwa.notifyPreloadError();
    pwa.notifyPreloadError();
    await vi.advanceTimersByTimeAsync(0);
    expect(log.filter((l) => l === 'reload')).toHaveLength(0);
    expect(statusStore.getState().anotherTab).toBe(true);
    unbind();
  });

  it('unbind clears hooks', () => {
    const { pwa, idle, docStore } = setup();
    const unbind = bindUpdateController({ pwa, idle, docStore, status: statusStore, win: window });
    unbind();
    pwa.notifyNeedRefresh();
    expect(statusStore.getState().updateReady).toBe(false);
  });
});

describe('flushBeforeReload', () => {
  it('resolves true on success, false on reject', async () => {
    await expect(flushBeforeReload({ flush: () => Promise.resolve() })).resolves.toBe(true);
    await expect(flushBeforeReload({ flush: () => Promise.reject(new Error('x')) })).resolves.toBe(
      false,
    );
  });
});

describe('PwaStatusStore.checkForUpdate', () => {
  it('reports unsupported, offline, updateFound and upToDate', async () => {
    const pwa = new PwaStatusStore();
    await expect(pwa.checkForUpdate()).resolves.toBe('unsupported');
    const reg = {
      update: vi.fn(() => Promise.resolve()),
      waiting: null as unknown,
      installing: null as unknown,
    };
    pwa.setRegistration(reg);
    await expect(pwa.checkForUpdate()).resolves.toBe('upToDate');
    reg.waiting = {};
    await expect(pwa.checkForUpdate()).resolves.toBe('updateFound');
    reg.update.mockRejectedValueOnce(new Error('offline'));
    await expect(pwa.checkForUpdate()).resolves.toBe('offline');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(pwa.checkForUpdate()).resolves.toBe('offline');
  });

  it('applyUpdate is unavailable without a handler and subscribers get snapshots', async () => {
    const pwa = new PwaStatusStore();
    await expect(pwa.applyUpdate()).resolves.toBe('unavailable');
    const seen: boolean[] = [];
    const off = pwa.subscribe((s) => seen.push(s.offlineReady));
    pwa.notifyOfflineReady();
    pwa.notifyOfflineReady();
    off();
    expect(seen).toEqual([true]);
  });
});

describe('startUpdateCadence', () => {
  it('checks hourly while visible+online and on wake after >= 1 h, swallowing errors', async () => {
    let t = 0;
    const check = vi.fn(() => Promise.reject(new Error('offline')));
    const stop = startUpdateCadence({ check, win: window, now: () => t });
    expect(SW_UPDATE_CHECK_INTERVAL_MS).toBe(3_600_000);
    t = SW_UPDATE_CHECK_INTERVAL_MS;
    await vi.advanceTimersByTimeAsync(SW_UPDATE_CHECK_INTERVAL_MS);
    expect(check).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('online'));
    expect(check).toHaveBeenCalledTimes(1); // < 1 h since last
    t += SW_UPDATE_CHECK_INTERVAL_MS;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(check).toHaveBeenCalledTimes(2);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await vi.advanceTimersByTimeAsync(SW_UPDATE_CHECK_INTERVAL_MS);
    expect(check).toHaveBeenCalledTimes(2);
    stop();
  });
});
