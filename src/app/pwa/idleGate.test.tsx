import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmitter } from '@/lib/emitter';
import { createTestIdleGate } from '@/test/idle';
import { createIdleGate, IDLE_QUIET_MS, type IdleBlocker } from './idleGate';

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

function fakeDocStore() {
  const events = createEmitter();
  let status: 'saved' | 'saving' | 'error' = 'saved';
  return {
    status: () => status,
    set(v: 'saved' | 'saving' | 'error') {
      status = v;
      events.emit();
    },
    subscribe: (l: () => void) => events.subscribe(l),
  };
}

function pointer(type: string, id = 1): Event {
  const e = new Event(type, { bubbles: true });
  Object.defineProperty(e, 'pointerId', { value: id });
  return e;
}

describe('createIdleGate', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  function make() {
    const scheduler = fakeScheduler();
    const docStore = fakeDocStore();
    const gate = createIdleGate({ scheduler, docStore, win: window });
    return { scheduler, docStore, gate };
  }

  it('is idle at rest', () => {
    const { gate } = make();
    expect(gate.isIdle()).toBe(true);
    gate.dispose();
  });

  it('[E4] is not idle during scheduler contact nor the 150 ms quiet window after it', () => {
    const { scheduler, gate } = make();
    const seen: boolean[] = [];
    gate.subscribe(() => seen.push(gate.isIdle()));
    scheduler.setContact(true);
    expect(gate.isIdle()).toBe(false);
    scheduler.setContact(false);
    vi.advanceTimersByTime(IDLE_QUIET_MS - 1);
    expect(gate.isIdle()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(gate.isIdle()).toBe(true);
    expect(seen).toEqual([false, true]);
    gate.dispose();
  });

  it('counts window pointers outside the canvas and resets on blur / hidden', () => {
    const { gate } = make();
    window.dispatchEvent(pointer('pointerdown'));
    expect(gate.isIdle()).toBe(false);
    window.dispatchEvent(pointer('pointerup'));
    expect(gate.isIdle()).toBe(false);
    vi.advanceTimersByTime(IDLE_QUIET_MS);
    expect(gate.isIdle()).toBe(true);

    window.dispatchEvent(pointer('pointerdown', 2));
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(IDLE_QUIET_MS);
    expect(gate.isIdle()).toBe(true);

    window.dispatchEvent(pointer('pointerdown', 3));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(IDLE_QUIET_MS);
    expect(gate.isIdle()).toBe(true);
    gate.dispose();
  });

  it('pointercancel ends a contact', () => {
    const { gate } = make();
    window.dispatchEvent(pointer('pointerdown'));
    window.dispatchEvent(pointer('pointercancel'));
    vi.advanceTimersByTime(IDLE_QUIET_MS);
    expect(gate.isIdle()).toBe(true);
    gate.dispose();
  });

  it('[D1][D9] is not idle unless docStore is saved', () => {
    const { docStore, gate } = make();
    docStore.set('saving');
    expect(gate.isIdle()).toBe(false);
    docStore.set('error');
    expect(gate.isIdle()).toBe(false);
    docStore.set('saved');
    expect(gate.isIdle()).toBe(true);
    gate.dispose();
  });

  it.each([
    ['input', () => document.createElement('input')],
    ['textarea', () => document.createElement('textarea')],
    ['select', () => document.createElement('select')],
    [
      'contenteditable',
      () => {
        const d = document.createElement('div');
        d.setAttribute('contenteditable', 'true');
        d.tabIndex = 0;
        return d;
      },
    ],
  ])('is not idle while a %s is focused', (_n, build) => {
    const { gate } = make();
    const el = build();
    document.body.appendChild(el);
    el.focus();
    expect(gate.isIdle()).toBe(false);
    el.blur();
    expect(gate.isIdle()).toBe(true);
    gate.dispose();
  });

  it('is not idle during IME composition', () => {
    const { gate } = make();
    document.dispatchEvent(new Event('compositionstart'));
    expect(gate.isIdle()).toBe(false);
    document.dispatchEvent(new Event('compositionend'));
    expect(gate.isIdle()).toBe(true);
    gate.dispose();
  });

  it('honours registered blockers (B5 / B7 / B8) and unregisters them', () => {
    const { gate } = make();
    let busy = false;
    const listeners = new Set<() => void>();
    const blocker: IdleBlocker = {
      id: 'audio',
      isBusy: () => busy,
      subscribe(l) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    const off = gate.registerBlocker(blocker);
    expect(gate.isIdle()).toBe(true);
    busy = true;
    listeners.forEach((l) => {
      l();
    });
    expect(gate.isIdle()).toBe(false);
    busy = false;
    listeners.forEach((l) => {
      l();
    });
    expect(gate.isIdle()).toBe(true);
    busy = true;
    off();
    expect(gate.isIdle()).toBe(true);
    expect(listeners.size).toBe(0);
    gate.dispose();
  });

  it('whenIdle resolves when idle, waits otherwise, and aborts', async () => {
    const { docStore, gate } = make();
    await expect(gate.whenIdle()).resolves.toBeUndefined();
    docStore.set('saving');
    let done = false;
    const p = gate.whenIdle().then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    docStore.set('saved');
    await p;
    expect(done).toBe(true);

    docStore.set('saving');
    const ac = new AbortController();
    const aborted = gate.whenIdle(ac.signal);
    ac.abort();
    await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
    await expect(gate.whenIdle(ac.signal)).rejects.toMatchObject({ name: 'AbortError' });
    gate.dispose();
  });

  it('dispose detaches listeners', () => {
    const { gate } = make();
    gate.dispose();
    window.dispatchEvent(pointer('pointerdown'));
    expect(gate.isIdle()).toBe(false); // disposed gates never report idle
  });
});

describe('createTestIdleGate', () => {
  it('tracks setIdle, whenIdle and registered blockers', async () => {
    const gate = createTestIdleGate(false);
    expect(gate.isIdle()).toBe(false);
    const p = gate.whenIdle();
    const off = gate.registerBlocker({
      id: 'b',
      isBusy: () => false,
      subscribe: () => () => undefined,
    });
    expect(gate.blockers.map((b) => b.id)).toEqual(['b']);
    gate.setIdle(true);
    await p;
    gate.setIdle(true);
    off();
    expect(gate.blockers).toEqual([]);
    gate.setIdle(false);
    const ac = new AbortController();
    const q = gate.whenIdle(ac.signal);
    ac.abort();
    await expect(q).rejects.toMatchObject({ name: 'AbortError' });
    await expect(gate.whenIdle(ac.signal)).rejects.toMatchObject({ name: 'AbortError' });
    gate.dispose();
  });
});
