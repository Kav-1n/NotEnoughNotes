import { describe, expect, it, vi } from 'vitest';
import { browserSyncPlatform, SYNC_STATUS_CHANNEL } from './platform';

interface FakeWindowOptions {
  readonly locks?: boolean;
  readonly channel?: boolean;
  readonly hidden?: boolean;
  readonly online?: boolean;
}

class FakeChannel {
  static readonly opened: FakeChannel[] = [];
  readonly name: string;
  constructor(name: string) {
    this.name = name;
    FakeChannel.opened.push(this);
  }
  postMessage(): void {
    // Not exercised: the engine owns the channel's messages.
  }
  addEventListener(): void {
    // Not exercised.
  }
  removeEventListener(): void {
    // Not exercised.
  }
  close(): void {
    // Not exercised.
  }
}

function fakeWindow(options: FakeWindowOptions = {}) {
  const fetch = vi.fn((request: Request) => Promise.resolve(new Response(request.url)));
  const setTimeout = vi.fn((_callback: () => void, _ms: number) => 42);
  const clearTimeout = vi.fn((_handle: number) => undefined);
  const assign = vi.fn((_url: string) => undefined);
  const replaceState = vi.fn((_state: unknown, _unused: string, _url?: string) => undefined);
  const request = vi.fn(
    (_name: string, _options: unknown, callback: (lock: { name: string } | null) => unknown) =>
      Promise.resolve(callback({ name: 'nen-sync' })),
  );
  const win = {
    fetch,
    setTimeout,
    clearTimeout,
    crypto: { getRandomValues: (array: Uint8Array) => array.fill(7) },
    navigator: {
      onLine: options.online ?? true,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      maxTouchPoints: 5,
      ...(options.locks === true ? { locks: { request } } : {}),
    },
    BroadcastChannel: options.channel === true ? FakeChannel : undefined,
    location: { href: 'https://nen.test/#/notebook/nb-1', hash: '#/notebook/nb-1', assign },
    history: { state: { idx: 3 }, replaceState },
    document: { visibilityState: options.hidden === true ? 'hidden' : 'visible' },
  };
  return {
    win: win as unknown as Window,
    fetch,
    setTimeout,
    clearTimeout,
    assign,
    replaceState,
    request,
  };
}

describe('browserSyncPlatform', () => {
  it('wraps fetch, timers, randomness and navigation over the window', async () => {
    const fake = fakeWindow();
    const platform = browserSyncPlatform(fake.win);

    const response = await platform.fetch(new Request('https://www.googleapis.com/drive/v3/files'));
    expect(await response.text()).toBe('https://www.googleapis.com/drive/v3/files');
    expect(fake.fetch).toHaveBeenCalledTimes(1);

    const callback = (): void => undefined;
    expect(platform.timers.setTimeout(callback, 250)).toBe(42);
    expect(fake.setTimeout).toHaveBeenCalledWith(callback, 250);
    platform.timers.clearTimeout(42);
    platform.timers.clearTimeout('42');
    platform.timers.clearTimeout(null);
    expect(fake.clearTimeout).toHaveBeenCalledTimes(1);
    expect(fake.clearTimeout).toHaveBeenCalledWith(42);

    expect(platform.randomBytes(16)).toEqual(new Uint8Array(16).fill(7));
    const random = platform.random();
    expect(random).toBeGreaterThanOrEqual(0);
    expect(random).toBeLessThan(1);

    expect(platform.nav.href()).toBe('https://nen.test/#/notebook/nb-1');
    expect(platform.nav.hash()).toBe('#/notebook/nb-1');
    platform.nav.assign('https://accounts.google.com/o/oauth2/v2/auth?x=1');
    expect(fake.assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?x=1');
    platform.nav.replaceState('https://nen.test/#/');
    expect(fake.replaceState).toHaveBeenCalledWith({ idx: 3 }, '', 'https://nen.test/#/');

    expect(platform.initiallyVisible).toBe(true);
    expect(platform.initiallyOnline).toBe(true);
    expect(platform.userAgent).toEqual({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      maxTouchPoints: 5,
    });
  });

  it('has no locks and a silent status channel when the browser lacks them', () => {
    const platform = browserSyncPlatform(fakeWindow().win);

    expect(platform.locks).toBeNull();
    const channel = platform.openStatusChannel();
    expect(() => {
      channel.postMessage({ state: 'synced' });
      channel.addEventListener('message', () => undefined);
      channel.removeEventListener('message', () => undefined);
      channel.close();
    }).not.toThrow();
    expect(FakeChannel.opened).toHaveLength(0);
  });

  it('wraps Web Locks and opens the nen-sync-status channel when present', async () => {
    const fake = fakeWindow({ locks: true, channel: true, hidden: true, online: false });
    const platform = browserSyncPlatform(fake.win);

    const locks = platform.locks;
    expect(locks).not.toBeNull();
    const result = await locks?.request('nen-sync', { ifAvailable: true }, (lock) =>
      Promise.resolve(lock?.name ?? 'none'),
    );
    expect(result).toBe('nen-sync');
    expect(fake.request).toHaveBeenCalledWith(
      'nen-sync',
      { ifAvailable: true },
      expect.any(Function),
    );

    const channel = platform.openStatusChannel();
    expect(channel).toBeInstanceOf(FakeChannel);
    expect(FakeChannel.opened.map((opened) => opened.name)).toEqual([SYNC_STATUS_CHANNEL]);
    expect(SYNC_STATUS_CHANNEL).toBe('nen-sync-status');

    expect(platform.initiallyVisible).toBe(false);
    expect(platform.initiallyOnline).toBe(false);
  });
});
