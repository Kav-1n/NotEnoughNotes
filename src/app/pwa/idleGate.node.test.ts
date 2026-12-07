import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmitter } from '@/lib/emitter';
import { createIdleGate, IDLE_QUIET_MS } from './idleGate';

// Node environment: no `window`, so the gate must use `globalThis` timers for set AND clear.
function fakeScheduler() {
  const events = createEmitter();
  let inContact = false;
  return {
    get inContact() {
      return inContact;
    },
    setContact(v: boolean) {
      inContact = v;
      events.emit();
    },
    subscribe: (l: () => void) => events.subscribe(l),
  };
}

const docStore = { status: () => 'saved' as const, subscribe: () => () => undefined };

describe('createIdleGate in a Node environment (no window)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('has no window in this environment', () => {
    expect(typeof window).toBe('undefined');
  });

  it('two contacts inside IDLE_QUIET_MS keep the gate busy for a full quiet window after the second', () => {
    const scheduler = fakeScheduler();
    const gate = createIdleGate({ scheduler, docStore });
    scheduler.setContact(true);
    scheduler.setContact(false);
    vi.advanceTimersByTime(IDLE_QUIET_MS / 3);
    scheduler.setContact(true);
    vi.advanceTimersByTime(10);
    scheduler.setContact(false);
    // Now 10 ms past the first contact's quiet window and 50 ms before the second one ends: the old code's stale
    // first timer has fired here and wrongly reported idle.
    vi.advanceTimersByTime((IDLE_QUIET_MS * 2) / 3);
    expect(gate.isIdle()).toBe(false);
    vi.advanceTimersByTime(IDLE_QUIET_MS);
    expect(gate.isIdle()).toBe(true);
    gate.dispose();
  });

  it('dispose() clears the pending quiet timer', () => {
    const scheduler = fakeScheduler();
    const gate = createIdleGate({ scheduler, docStore });
    scheduler.setContact(true);
    scheduler.setContact(false);
    expect(vi.getTimerCount()).toBe(1);
    gate.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('whenIdle() on a disposed gate never resolves, like isIdle()', async () => {
    const gate = createIdleGate({ scheduler: fakeScheduler(), docStore });
    gate.dispose();
    expect(gate.isIdle()).toBe(false);
    const spy = vi.fn();
    void gate.whenIdle().then(spy);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(spy).not.toHaveBeenCalled();
  });

  it('waiters pending at dispose stay pending', async () => {
    const scheduler = fakeScheduler();
    const gate = createIdleGate({ scheduler, docStore });
    scheduler.setContact(true);
    const spy = vi.fn();
    void gate.whenIdle().then(spy);
    gate.dispose();
    scheduler.setContact(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(spy).not.toHaveBeenCalled();
  });
});
