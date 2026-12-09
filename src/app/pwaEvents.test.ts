import { describe, expect, it, vi } from 'vitest';
import { type PwaOutdatedReason, PwaStatusStore } from './pwaEvents';

function storeWithHandler() {
  const pwa = new PwaStatusStore();
  const outdated = vi.fn<(reason: PwaOutdatedReason) => void>();
  pwa.setOutdatedHandler(outdated);
  return { pwa, outdated };
}

describe('[APP-1] PwaStatusStore.notifyPreloadError (T9a)', () => {
  it('offline, reports nothing and asks the caller not to prevent the event', () => {
    vi.stubGlobal('navigator', { onLine: false });
    const { pwa, outdated } = storeWithHandler();
    expect(pwa.notifyPreloadError()).toBe(false);
    expect(pwa.notifyPreloadError()).toBe(false);
    expect(outdated).not.toHaveBeenCalled();
  });

  it('offline before composition, buffers nothing for the update controller to replay', () => {
    vi.stubGlobal('navigator', { onLine: false });
    const pwa = new PwaStatusStore();
    expect(pwa.notifyPreloadError()).toBe(false);
    const outdated = vi.fn<(reason: PwaOutdatedReason) => void>();
    pwa.setOutdatedHandler(outdated);
    expect(outdated).not.toHaveBeenCalled();
  });

  it('online, reports this tab outdated and asks the caller to prevent the event (B14 §2)', () => {
    vi.stubGlobal('navigator', { onLine: true });
    const { pwa, outdated } = storeWithHandler();
    expect(pwa.notifyPreloadError()).toBe(true);
    expect(outdated).toHaveBeenCalledExactlyOnceWith('preloadError');
  });

  it('online before composition, buffers the report and replays it once the controller binds', () => {
    vi.stubGlobal('navigator', { onLine: true });
    const pwa = new PwaStatusStore();
    expect(pwa.notifyPreloadError()).toBe(true);
    const outdated = vi.fn<(reason: PwaOutdatedReason) => void>();
    pwa.setOutdatedHandler(outdated);
    expect(outdated).toHaveBeenCalledExactlyOnceWith('preloadError');
  });

  it('reports as online when the browser gives no online state', () => {
    vi.stubGlobal('navigator', {});
    expect(storeWithHandler().pwa.notifyPreloadError()).toBe(true);
    vi.stubGlobal('navigator', undefined);
    const { pwa, outdated } = storeWithHandler();
    expect(pwa.notifyPreloadError()).toBe(true);
    expect(outdated).toHaveBeenCalledExactlyOnceWith('preloadError');
  });

  it('a report after reconnecting still raises the banner', () => {
    const online = { onLine: false };
    vi.stubGlobal('navigator', online);
    const { pwa, outdated } = storeWithHandler();
    expect(pwa.notifyPreloadError()).toBe(false);
    online.onLine = true;
    expect(pwa.notifyPreloadError()).toBe(true);
    expect(outdated).toHaveBeenCalledExactlyOnceWith('preloadError');
  });
});
