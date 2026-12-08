import { describe, expect, it, vi } from 'vitest';
import {
  createInertKeymap,
  createLazyKeymap,
  detectKeymapPlatform,
  type KeyHandler,
  type KeyInput,
  type KeymapPlatform,
  type LazyKeymapOptions,
  whenIdle,
} from './lazyKeymap';

/** A dispatched `KeyboardEvent` as the entry listener sees it (`preventDefault()` sets `defaultPrevented`). */
interface FakeKey extends KeyInput {
  defaultPrevented: boolean;
}

function key(init: Partial<Omit<FakeKey, 'preventDefault'>> & { readonly key: string }): FakeKey {
  const event: FakeKey = {
    code: '',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    isComposing: false,
    target: null,
    defaultPrevented: false,
    ...init,
    preventDefault() {
      event.defaultPrevented = true;
    },
  };
  return event;
}

type Listener = (event: KeyboardEvent) => void;

/** A `window` stand-in: records each listener with its capture flag and dispatches plain events to it. */
function fakeWindow() {
  const listeners: { type: string; listener: Listener; capture: boolean }[] = [];
  return {
    listeners,
    addEventListener(type: string, listener: Listener, capture: boolean): void {
      listeners.push({ type, listener, capture });
    },
    removeEventListener(type: string, listener: Listener, capture: boolean): void {
      const at = listeners.findIndex(
        (entry) => entry.type === type && entry.listener === listener && entry.capture === capture,
      );
      if (at >= 0) listeners.splice(at, 1);
    },
    dispatch(type: 'keydown' | 'keyup' | 'blur', event?: FakeKey): void {
      for (const entry of listeners.filter((candidate) => candidate.type === type)) {
        entry.listener(event as unknown as KeyboardEvent);
      }
    },
  };
}

function fakeDocument() {
  const listeners = new Set<() => void>();
  const doc = {
    activeElement: null,
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener(_type: 'visibilitychange', listener: () => void): void {
      listeners.add(listener);
    },
    removeEventListener(_type: 'visibilitychange', listener: () => void): void {
      listeners.delete(listener);
    },
    setVisibility(state: DocumentVisibilityState): void {
      doc.visibilityState = state;
      for (const listener of [...listeners]) listener();
    },
    listenerCount: (): number => listeners.size,
  };
  return doc;
}

function chord(event: KeyInput): string {
  const name = event.key === ' ' ? 'Space' : event.key;
  return `${event.shiftKey ? '⇧' : ''}${event.metaKey ? '⌘' : ''}${name}`;
}

interface RecordingHandler extends KeyHandler {
  disposals(): number;
}

function recordingHandler(log: string[]): RecordingHandler {
  let disposals = 0;
  return {
    keydown: (event, prevented) => {
      log.push(`down ${chord(event)}${prevented ? ' (prevented)' : ''}`);
    },
    keyup: (event) => {
      log.push(`up ${event.key === ' ' ? 'Space' : event.key}`);
    },
    release: () => {
      log.push('release');
    },
    conflicts: () => [{ chord: 'mod+z', ids: ['a', 'b'] }],
    dispose: () => {
      disposals += 1;
    },
    disposals: () => disposals,
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** Lets every pending promise reaction run. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function setup(overrides: Partial<LazyKeymapOptions<RecordingHandler>> = {}) {
  const log: string[] = [];
  const win = fakeWindow();
  const doc = fakeDocument();
  const handler = recordingHandler(log);
  const install = vi.fn((platform: KeymapPlatform) => {
    log.push(`install ${platform}`);
    return handler;
  });
  const module = deferred<typeof install>();
  const load = vi.fn(() => module.promise);
  let idleRun: (() => void) | null = null;
  const cancelIdle = vi.fn();
  const idle = vi.fn((run: () => void) => {
    idleRun = run;
    return cancelIdle;
  });
  const keymap = createLazyKeymap({
    target: win,
    doc,
    load,
    platform: 'apple',
    idle,
    ...overrides,
  });
  return {
    log,
    win,
    doc,
    handler,
    install,
    load,
    idle,
    cancelIdle,
    keymap,
    resolveModule: () => {
      module.resolve(install);
    },
    runIdle: () => {
      idleRun?.();
    },
  };
}

describe('[GEST-4] createLazyKeymap', () => {
  it('listens at once (capture-phase keys, window blur, visibility) and imports nothing yet', () => {
    const { win, doc, load } = setup();
    expect(win.listeners.map(({ type, capture }) => `${type} ${String(capture)}`)).toEqual([
      'keydown true',
      'keyup true',
      'blur false',
    ]);
    expect(doc.listenerCount()).toBe(1);
    expect(load).not.toHaveBeenCalled();
  });

  it('runs a shortcut pressed before the module resolves once, right after the install, keys in order', async () => {
    const { win, log, load, install, keymap, resolveModule } = setup();
    win.dispatch('keydown', key({ key: '/', metaKey: true }));
    win.dispatch('keydown', key({ key: 'z', metaKey: true, shiftKey: true }));
    win.dispatch('keyup', key({ key: 'z' }));
    expect(load).toHaveBeenCalledTimes(1);
    expect(log).toEqual([]);

    resolveModule();
    await keymap.whenLoaded();
    expect(log).toEqual(['install apple', 'down ⌘/', 'down ⇧⌘z', 'up z']);

    // Installed: the listener calls the handler directly, and nothing queued runs again.
    win.dispatch('keydown', key({ key: 'a' }));
    expect(log).toEqual(['install apple', 'down ⌘/', 'down ⇧⌘z', 'up z', 'down a']);
    await settle();
    expect(log).toHaveLength(5);
    expect(load).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledTimes(1);
  });

  it('hands the replayed handler the defaultPrevented state the event had when it was pressed', async () => {
    const { win, log, keymap, resolveModule } = setup();
    win.dispatch('keydown', key({ key: 'f', metaKey: true, defaultPrevented: true }));
    win.dispatch('keydown', key({ key: 'f', metaKey: true }));
    resolveModule();
    await keymap.whenLoaded();
    expect(log).toEqual(['install apple', 'down ⌘f (prevented)', 'down ⌘f']);
    win.dispatch('keydown', key({ key: 'g', metaKey: true, defaultPrevented: true }));
    expect(log.at(-1)).toBe('down ⌘g (prevented)');
  });

  it('prevents a plain Escape before the load and replays it as unprevented; other keys keep their defaults', async () => {
    const { win, log, keymap, resolveModule } = setup();
    const escape = key({ key: 'Escape' });
    const shiftEscape = key({ key: 'Escape', shiftKey: true });
    const find = key({ key: 'f', metaKey: true });
    const commandEscape = key({ key: 'Escape', metaKey: true });
    const altEscape = key({ key: 'Escape', altKey: true });
    const composing = key({ key: 'Escape', isComposing: true });
    const events = [escape, shiftEscape, find, commandEscape, altEscape, composing];
    for (const event of events) win.dispatch('keydown', event);
    expect(events.map((event) => event.defaultPrevented)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);

    resolveModule();
    await keymap.whenLoaded();
    expect(log).toEqual([
      'install apple',
      'down Escape',
      'down ⇧Escape',
      'down ⌘f',
      'down ⌘Escape',
      'down Escape',
      'down Escape',
    ]);
  });

  it('keeps one import whether the idle callback or a key comes first, and schedules one idle callback', async () => {
    const { win, log, load, idle, keymap, resolveModule, runIdle } = setup();
    keymap.loadWhenIdle();
    keymap.loadWhenIdle();
    expect(idle).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();

    runIdle();
    expect(load).toHaveBeenCalledTimes(1);
    keymap.loadWhenIdle();
    win.dispatch('keydown', key({ key: '/', metaKey: true }));
    expect(idle).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);

    resolveModule();
    await keymap.whenLoaded();
    expect(log).toEqual(['install apple', 'down ⌘/']);
    keymap.loadWhenIdle();
    expect(idle).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('lets a key start the import before the idle moment; the idle callback then adds nothing', async () => {
    const { win, log, load, keymap, resolveModule, runIdle } = setup();
    keymap.loadWhenIdle();
    win.dispatch('keydown', key({ key: '/', metaKey: true }));
    expect(load).toHaveBeenCalledTimes(1);
    runIdle();
    expect(load).toHaveBeenCalledTimes(1);
    resolveModule();
    await keymap.whenLoaded();
    expect(log).toEqual(['install apple', 'down ⌘/']);
  });

  it('installs nothing when disposed before the module resolves, and drops the queued keys', async () => {
    const { win, doc, log, load, idle, install, cancelIdle, keymap, resolveModule } = setup();
    keymap.loadWhenIdle();
    win.dispatch('keydown', key({ key: '/', metaKey: true }));
    keymap.dispose();
    expect(cancelIdle).toHaveBeenCalledTimes(1);
    expect(win.listeners).toEqual([]);
    expect(doc.listenerCount()).toBe(0);

    resolveModule();
    await settle();
    expect(install).not.toHaveBeenCalled();
    expect(log).toEqual([]);
    await expect(keymap.whenLoaded()).resolves.toBeNull();
    keymap.loadWhenIdle();
    expect(idle).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('never imports when disposed before the idle callback runs', () => {
    const { load, cancelIdle, keymap, runIdle } = setup();
    keymap.loadWhenIdle();
    keymap.dispose();
    expect(cancelIdle).toHaveBeenCalledTimes(1);
    runIdle();
    expect(load).not.toHaveBeenCalled();
  });

  it('disposes the installed handler once and stops listening', async () => {
    const { win, log, handler, keymap, resolveModule } = setup();
    const loaded = keymap.whenLoaded();
    resolveModule();
    await expect(loaded).resolves.toBe(handler);
    keymap.dispose();
    keymap.dispose();
    expect(handler.disposals()).toBe(1);
    expect(win.listeners).toEqual([]);
    win.dispatch('keydown', key({ key: 'a' }));
    expect(log).toEqual(['install apple']);
    expect(keymap.conflicts()).toEqual([]);
  });

  it('replays keyups, window blur and a hidden page behind the queued keydowns, so a Space hold ends', async () => {
    const { win, doc, log, keymap, resolveModule } = setup();
    win.dispatch('keydown', key({ key: ' ', code: 'Space' }));
    win.dispatch('keyup', key({ key: ' ', code: 'Space' }));
    win.dispatch('keydown', key({ key: ' ', code: 'Space' }));
    win.dispatch('blur');
    doc.setVisibility('visible');
    doc.setVisibility('hidden');
    resolveModule();
    await keymap.whenLoaded();
    expect(log).toEqual([
      'install apple',
      'down Space',
      'up Space',
      'down Space',
      'release',
      'release',
    ]);

    doc.setVisibility('visible');
    win.dispatch('blur');
    expect(log.at(-1)).toBe('release');
    expect(log).toHaveLength(7);
  });

  it('does not start the import for a keyup, a window blur or a hidden page alone', () => {
    const { win, doc, load } = setup();
    win.dispatch('keyup', key({ key: 'a' }));
    win.dispatch('blur');
    doc.setVisibility('hidden');
    expect(load).not.toHaveBeenCalled();
  });

  it('leaves Escape to the page after a failed import, and tries again on the next key', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log: string[] = [];
    const handler = recordingHandler(log);
    const install = (platform: KeymapPlatform): RecordingHandler => {
      log.push(`install ${platform}`);
      return handler;
    };
    const load = vi
      .fn<() => Promise<typeof install>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(install);
    const win = fakeWindow();
    const keymap = createLazyKeymap({
      target: win,
      load,
      platform: 'other',
      idle: () => () => undefined,
    });

    const first = key({ key: 'Escape' });
    win.dispatch('keydown', first);
    expect(first.defaultPrevented).toBe(true);
    await settle();
    expect(error).toHaveBeenCalledTimes(1);
    expect(log).toEqual([]);

    const second = key({ key: 'Escape' });
    win.dispatch('keydown', second);
    expect(second.defaultPrevented).toBe(false);
    expect(load).toHaveBeenCalledTimes(2);
    await settle();
    expect(log).toEqual(['install other']);

    win.dispatch('keydown', key({ key: 'b' }));
    expect(log).toEqual(['install other', 'down b']);
    keymap.dispose();
  });

  it('logs an installer that throws, and the next key installs again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log: string[] = [];
    const handler = recordingHandler(log);
    const install = vi
      .fn<(platform: KeymapPlatform) => RecordingHandler>()
      .mockImplementationOnce(() => {
        throw new Error('broken');
      })
      .mockReturnValue(handler);
    const win = fakeWindow();
    const keymap = createLazyKeymap({
      target: win,
      load: () => Promise.resolve(install),
      idle: () => () => undefined,
    });
    win.dispatch('keydown', key({ key: 'a' }));
    await settle();
    expect(error).toHaveBeenCalledTimes(1);
    win.dispatch('keydown', key({ key: 'b' }));
    await expect(keymap.whenLoaded()).resolves.toBe(handler);
    expect(log).toEqual(['down b']);
    keymap.dispose();
  });

  it('reports no conflicts until the handler is installed, then the handler’s', async () => {
    const { keymap, resolveModule } = setup();
    expect(keymap.conflicts()).toEqual([]);
    const loaded = keymap.whenLoaded();
    resolveModule();
    await loaded;
    expect(keymap.conflicts()).toEqual([{ chord: 'mod+z', ids: ['a', 'b'] }]);
  });

  it('knows its platform before anything loads', () => {
    const { keymap, load } = setup({ platform: 'other' });
    expect(keymap.platform).toBe('other');
    expect(load).not.toHaveBeenCalled();
  });

  it('leaves an Escape that a registered owner claims to the page, before and after the load, until removed', async () => {
    const { win, log, load, keymap, resolveModule } = setup();
    let claimed = true;
    const owns = vi.fn(() => claimed);
    const release = keymap.registerEscapeOwner(owns);

    const early = key({ key: 'Escape' });
    win.dispatch('keydown', early);
    expect(early.defaultPrevented).toBe(false);
    // Neither queued nor a reason to import: the owner's element has handled it by the time the handler could run.
    expect(load).not.toHaveBeenCalled();
    const loaded = keymap.whenLoaded();
    resolveModule();
    await loaded;
    expect(log).toEqual(['install apple']);

    const late = key({ key: 'Escape' });
    win.dispatch('keydown', late);
    expect(late.defaultPrevented).toBe(false);
    expect(log).toEqual(['install apple']);
    // The owner is asked about Escape only; every other key reaches the handler.
    win.dispatch('keydown', key({ key: 'z', metaKey: true }));
    expect(log).toEqual(['install apple', 'down ⌘z']);
    expect(owns).toHaveBeenCalledTimes(2);

    claimed = false;
    win.dispatch('keydown', key({ key: 'Escape' }));
    expect(log).toEqual(['install apple', 'down ⌘z', 'down Escape']);
    claimed = true;
    release();
    win.dispatch('keydown', key({ key: 'Escape' }));
    expect(log).toEqual(['install apple', 'down ⌘z', 'down Escape', 'down Escape']);
  });

  it('counts each registration of the same owner on its own, and any one claim is enough', () => {
    const { win, keymap } = setup();
    const owns = (): boolean => true;
    const first = keymap.registerEscapeOwner(owns);
    const second = keymap.registerEscapeOwner(owns);
    const never = keymap.registerEscapeOwner(() => false);
    first();
    const claimed = key({ key: 'Escape' });
    win.dispatch('keydown', claimed);
    expect(claimed.defaultPrevented).toBe(false);
    second();
    // No owner claims it now: the entry prevents the plain Escape and queues it for the handler.
    const unclaimed = key({ key: 'Escape' });
    win.dispatch('keydown', unclaimed);
    expect(unclaimed.defaultPrevented).toBe(true);
    never();
  });
});

describe('[GEST-4] whenIdle', () => {
  it('uses requestIdleCallback with a 1 s timeout where the browser has it', () => {
    const request = vi.fn((_run: () => void, _options?: IdleRequestOptions) => 7);
    const cancel = vi.fn();
    vi.stubGlobal('requestIdleCallback', request);
    vi.stubGlobal('cancelIdleCallback', cancel);
    const run = vi.fn();
    const stop = whenIdle(run);
    expect(request).toHaveBeenCalledWith(run, { timeout: 1000 });
    stop();
    expect(cancel).toHaveBeenCalledWith(7);
    expect(run).not.toHaveBeenCalled();
  });

  it('falls back to a 100 ms timer without requestIdleCallback (WebKit)', () => {
    vi.useFakeTimers();
    try {
      const run = vi.fn();
      whenIdle(run);
      vi.advanceTimersByTime(99);
      expect(run).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(run).toHaveBeenCalledTimes(1);

      const cancelled = vi.fn();
      whenIdle(cancelled)();
      vi.advanceTimersByTime(200);
      expect(cancelled).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('[GEST-4] createInertKeymap', () => {
  it('has a platform, no listeners, no conflicts and Escape owners that nothing consults', () => {
    const keymap = createInertKeymap();
    expect(keymap.platform).toBe('apple');
    expect(keymap.conflicts()).toEqual([]);
    const owns = vi.fn(() => true);
    const release = keymap.registerEscapeOwner(owns);
    expect(() => {
      release();
      keymap.dispose();
    }).not.toThrow();
    expect(owns).not.toHaveBeenCalled();
    expect(createInertKeymap('other').platform).toBe('other');
  });
});

describe('[GEST-4] detectKeymapPlatform', () => {
  it.each([
    [{ platform: 'MacIntel' }, 'apple'],
    [{ platform: 'iPad' }, 'apple'],
    [{ userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)' }, 'apple'],
    [{ platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, 'other'],
    [{ platform: 'Linux x86_64' }, 'other'],
    [{}, 'other'],
  ] as const)('reads %o as %s', (nav, platform) => {
    expect(detectKeymapPlatform(nav)).toBe(platform);
  });
});
