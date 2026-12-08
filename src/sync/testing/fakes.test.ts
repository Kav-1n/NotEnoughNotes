import { describe, expect, it } from 'vitest';
import { createFakeClock } from '@/test/data';
import type { AuthAccount } from '../auth/types';
import type { SyncLock } from '../engine/types';
import { type FakeAuth, createFakeAuth } from './fakeAuth';
import { createFakeDrive } from './fakeDrive';
import {
  createClockTimers,
  createFakeLockManager,
  createFakeOnline,
  createFakeVisibility,
  createStatusChannelHub,
} from './fakes';
import { createPrng, createSeededIds } from './prng';

/**
 * The small browser doubles the engine runs on in tests (B11 Deliverable 10): Web Locks, page
 * visibility, online state, the `nen-sync-status` channel, timers over the fake clock, the
 * scriptable `AuthProvider` and the seeded PRNG. B11w and Q3 reuse them, so their contracts are
 * pinned here rather than only through the engine tests.
 */

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Lets queued microtasks and promise callbacks run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

describe('createClockTimers', () => {
  it('fires on the fake clock, cancels by handle and ignores foreign handles', () => {
    const clock = createFakeClock();
    const timers = createClockTimers(clock);
    const fired: string[] = [];
    timers.setTimeout(() => fired.push('a'), 100);
    const cancelled = timers.setTimeout(() => fired.push('b'), 100);
    timers.clearTimeout(cancelled);
    timers.clearTimeout(42);
    timers.clearTimeout(undefined);
    clock.advance(99);
    expect(fired).toEqual([]);
    clock.advance(1);
    expect(fired).toEqual(['a']);
    expect(clock.pendingTimers()).toBe(0);
  });
});

describe('createFakeLockManager', () => {
  it('grants a free lock at once and queues later requests in order', async () => {
    const locks = createFakeLockManager();
    const one = locks.provider('one');
    const two = locks.provider('two');
    const three = locks.provider('three');
    const order: string[] = [];
    const releaseOne = deferred<undefined>();
    const first = one.request('nen-sync', {}, (lock) => {
      order.push(`one:${lock?.name ?? 'none'}`);
      return releaseOne.promise;
    });
    const second = two.request('nen-sync', { mode: 'exclusive' }, (lock) => {
      order.push(`two:${lock?.name ?? 'none'}`);
      return Promise.resolve('two done');
    });
    const third = three
      .request('nen-sync', {}, () => {
        order.push('three');
        return Promise.reject(new Error('callback failed'));
      })
      .then(
        () => 'resolved',
        (error: unknown) => (error instanceof Error ? error.message : 'not an Error'),
      );
    await flush();
    expect(locks.holder('nen-sync')).toBe('one');
    expect(locks.queued('nen-sync')).toBe(2);
    expect(locks.holder('other')).toBeNull();
    expect(locks.queued('other')).toBe(0);

    releaseOne.resolve(undefined);
    await expect(first).resolves.toBeUndefined();
    await expect(second).resolves.toBe('two done');
    // A failing callback rejects its request and still releases the lock.
    expect(await third).toBe('callback failed');
    expect(order).toEqual(['one:nen-sync', 'two:nen-sync', 'three']);
    expect(locks.holder('nen-sync')).toBeNull();
    expect(locks.queued('nen-sync')).toBe(0);
  });

  it('answers ifAvailable with null while the lock is held or queued for', async () => {
    const locks = createFakeLockManager();
    const release = deferred<undefined>();
    const held = locks.provider('leader').request('nen-sync', {}, () => release.promise);
    const seen: (SyncLock | null)[] = [];
    const probe = locks.provider('hidden').request('nen-sync', { ifAvailable: true }, (lock) => {
      seen.push(lock);
      return Promise.resolve('probed');
    });
    await expect(probe).resolves.toBe('probed');
    expect(seen).toEqual([null]);
    release.resolve(undefined);
    await held;
    const free = await locks
      .provider('hidden')
      .request('nen-sync', { ifAvailable: true }, (lock) => Promise.resolve(lock?.name ?? null));
    expect(free).toBe('nen-sync');
  });

  it('rejects an aborted request with AbortError and drops it from the queue', async () => {
    const locks = createFakeLockManager();
    const release = deferred<undefined>();
    const held = locks.provider('leader').request('nen-sync', {}, () => release.promise);

    const early = new AbortController();
    early.abort();
    const ranEarly: string[] = [];
    const rejectedEarly = locks.provider('a').request('nen-sync', { signal: early.signal }, () => {
      ranEarly.push('a');
      return Promise.resolve();
    });
    await expect(rejectedEarly).rejects.toSatisfy(isAbortError);
    expect(locks.queued('nen-sync')).toBe(0);

    const later = new AbortController();
    const waiting = locks.provider('b').request('nen-sync', { signal: later.signal }, () => {
      ranEarly.push('b');
      return Promise.resolve();
    });
    expect(locks.queued('nen-sync')).toBe(1);
    later.abort();
    await expect(waiting).rejects.toSatisfy(isAbortError);
    expect(locks.queued('nen-sync')).toBe(0);

    // A granted waiter stops listening for abort.
    const granted = new AbortController();
    const next = locks
      .provider('c')
      .request('nen-sync', { signal: granted.signal }, () => Promise.resolve('c'));
    release.resolve(undefined);
    await held;
    await expect(next).resolves.toBe('c');
    granted.abort();
    expect(ranEarly).toEqual([]);
    expect(locks.holder('nen-sync')).toBeNull();
  });
});

describe('createFakeVisibility and createFakeOnline', () => {
  it('notify subscribers only on a change, until they unsubscribe', () => {
    const visibility = createFakeVisibility(false);
    const online = createFakeOnline();
    const events: string[] = [];
    const stopVisible = visibility.subscribe(() =>
      events.push(`visible:${String(visibility.visible())}`),
    );
    const stopOnline = online.subscribe(() => events.push(`online:${String(online.online())}`));
    expect(visibility.visible()).toBe(false);
    expect(online.online()).toBe(true);

    visibility.setVisible(false);
    online.setOnline(true);
    expect(events).toEqual([]);
    visibility.setVisible(true);
    online.setOnline(false);
    expect(events).toEqual(['visible:true', 'online:false']);

    stopVisible();
    stopOnline();
    visibility.setVisible(false);
    online.setOnline(true);
    expect(events).toEqual(['visible:true', 'online:false']);
    expect(createFakeVisibility().visible()).toBe(true);
    expect(createFakeOnline(false).online()).toBe(false);
  });
});

describe('createStatusChannelHub', () => {
  it('delivers structured clones to every other endpoint asynchronously and records them', async () => {
    const hub = createStatusChannelHub();
    const sender = hub.channel();
    const receiver = hub.channel();
    const deaf = hub.channel();
    const received: unknown[] = [];
    const ownEcho: unknown[] = [];
    const ignored: unknown[] = [];
    sender.addEventListener('message', (event) => ownEcho.push(event.data));
    receiver.addEventListener('message', (event) => received.push(event.data));
    const deafListener = (event: { readonly data: unknown }): void => {
      ignored.push(event.data);
    };
    deaf.addEventListener('message', deafListener);
    deaf.removeEventListener('message', deafListener);

    const message = { type: 'status', v: 1, counts: [1, 2] };
    sender.postMessage(message);
    message.counts.push(3);
    expect(received).toEqual([]);
    await flush();

    expect(received).toEqual([{ type: 'status', v: 1, counts: [1, 2] }]);
    expect(received[0]).not.toBe(message);
    expect(ownEcho).toEqual([]);
    expect(ignored).toEqual([]);
    expect(hub.posted).toEqual([{ type: 'status', v: 1, counts: [1, 2] }]);
  });
});

describe('createFakeAuth', () => {
  function setup(account: AuthAccount | null = { sub: 'u1', email: 'u1@example.com' }): {
    readonly auth: FakeAuth;
    readonly notified: string[];
  } {
    const clock = createFakeClock();
    const drive = createFakeDrive({ clock, seed: 1 });
    drive.addAccount('u1', 'u1@example.com');
    drive.addAccount('u2', 'u2@example.com');
    const auth = createFakeAuth({ drive, account });
    const notified: string[] = [];
    auth.subscribe(() => notified.push(auth.state().status));
    return { auth, notified };
  }

  it('starts verified with a token for an account and signed out without one', async () => {
    const { auth } = setup();
    expect(auth.kind).toBe('web-token');
    expect(auth.state()).toEqual({
      status: 'verified',
      account: { sub: 'u1', email: 'u1@example.com' },
    });
    expect(typeof (await auth.getAccessToken())).toBe('string');

    const out = setup(null);
    expect(out.auth.state()).toEqual({ status: 'signedOut', account: null });
    expect(await out.auth.getAccessToken()).toBeNull();
    await out.auth.signIn();
    expect(out.auth.state().status).toBe('signedOut');
    expect(out.notified).toEqual(['signedOut']);
    expect(out.auth.calls).toEqual({ renew: 0, signIn: 1, signOut: 0, token: 1 });
  });

  it('renews, fails renewal into reconnect, signs out and back in', async () => {
    const { auth, notified } = setup();
    const first = await auth.getAccessToken();
    expect(await auth.renewSilently()).toBe('renewed');
    const renewed = await auth.getAccessToken();
    expect(renewed).not.toBe(first);

    auth.setRenewResult('navigating');
    expect(await auth.renewSilently()).toBe('navigating');
    expect(auth.state().status).toBe('verified');
    expect(await auth.getAccessToken()).toBe(renewed);

    auth.setRenewResult('unavailable');
    expect(await auth.renewSilently()).toBe('unavailable');
    expect(auth.state().status).toBe('reconnect');
    expect(await auth.getAccessToken()).toBeNull();

    await auth.signOut();
    expect(auth.state()).toEqual({ status: 'signedOut', account: null });
    expect(await auth.getAccessToken()).toBeNull();
    // A token is issued again when the status returns to a signed-in one.
    auth.setStatus('unverified');
    expect(typeof (await auth.getAccessToken())).toBe('string');
    await auth.signIn();
    expect(auth.state().status).toBe('verified');
    expect(notified).toEqual(['reconnect', 'signedOut', 'unverified', 'verified']);
    expect(auth.calls.renew).toBe(3);
    expect(auth.calls.signOut).toBe(1);
  });

  it('switches accounts and scopes by issuing a fresh token each time', async () => {
    const { auth, notified } = setup();
    const before = await auth.getAccessToken();
    auth.setAccount({ sub: 'u2', email: 'u2@example.com' });
    const switched = await auth.getAccessToken();
    expect(switched).not.toBe(before);
    expect(auth.state().account).toEqual({ sub: 'u2', email: 'u2@example.com' });
    auth.setInsufficientScope(true);
    const narrow = await auth.getAccessToken();
    expect(narrow).not.toBe(switched);
    auth.refreshToken();
    expect(await auth.getAccessToken()).not.toBe(narrow);
    auth.setStatus('verified');
    expect(notified).toEqual(['verified', 'verified']);
  });
});

describe('createPrng', () => {
  it('is deterministic per seed and stays within its ranges', () => {
    const a = createPrng(42);
    const b = createPrng(42);
    const draws = Array.from({ length: 50 }, () => a.next());
    expect(Array.from({ length: 50 }, () => b.next())).toEqual(draws);
    expect(draws.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(createPrng(43).next()).not.toBe(draws[0]);

    const prng = createPrng(7);
    for (let i = 0; i < 100; i++) {
      const n = prng.int(5);
      expect(Number.isInteger(n) && n >= 0 && n < 5).toBe(true);
    }
    expect(prng.int(0)).toBe(0);
    expect(prng.chance(0)).toBe(false);
    expect(prng.chance(1)).toBe(true);
    expect(['x', 'y', 'z']).toContain(prng.pick(['x', 'y', 'z']));
    expect(() => prng.pick([])).toThrow(RangeError);
    expect(prng.id()).toMatch(/^[0-9a-z]{16}$/);
    expect(prng.id(4)).toMatch(/^[0-9a-z]{4}$/);
  });

  it('builds seeded 21-character ids', () => {
    const one = createSeededIds(9);
    const two = createSeededIds(9);
    const ids = [one.newId(), one.newId()];
    expect(ids[0]).toMatch(/^[0-9a-z]{21}$/);
    expect(ids[0]).not.toBe(ids[1]);
    expect([two.newId(), two.newId()]).toEqual(ids);
  });
});
