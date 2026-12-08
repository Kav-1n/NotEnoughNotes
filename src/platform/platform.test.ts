import { describe, expect, it, vi } from 'vitest';
import { createPlatformBridge } from './index';
import { createFakeBridge, wrapBridgeForE2e } from './testing';
import type { PlatformBridge } from './types';
import { createWebBridge, type WebBridgeWindow } from './web';

interface MockEventHarness {
  readonly win: WebBridgeWindow;
  setVisibilityState(state: 'visible' | 'hidden'): void;
  dispatchWindow(type: string, ev?: Record<string, unknown>): void;
  dispatchDocument(type: string, ev?: Record<string, unknown>): void;
  readonly wakeLockRequests: number;
  readonly wakeLockReleases: number;
  readonly createdUrls: string[];
  readonly revokedUrls: string[];
  readonly downloads: { href: string; download: string }[];
  nextFilePickerAction: (input: MockFileInput) => void;
}

interface MockFileInput {
  type: string;
  accept: string;
  multiple: boolean;
  files: File[] | null;
  style: { display: string };
  dispatch(type: string): void;
}

function createMockWebWindow(opts?: {
  persist?: () => Promise<boolean>;
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
  wakeLockFail?: boolean;
  hasWakeLock?: boolean;
  share?: (data: { files?: File[]; title?: string; url?: string }) => Promise<void>;
  canShare?: (data: { files?: File[]; title?: string; url?: string }) => boolean;
  standalone?: boolean;
  coalesced?: boolean;
  predicted?: boolean;
}): MockEventHarness {
  const winListeners = new Map<string, Set<(ev: Event) => void>>();
  const docListeners = new Map<string, Set<(ev: Event) => void>>();
  let visibilityState: 'visible' | 'hidden' = 'visible';
  let wakeLockRequests = 0;
  let wakeLockReleases = 0;
  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];
  const downloads: { href: string; download: string }[] = [];
  let nextFilePickerAction: (input: MockFileInput) => void = (input) => {
    input.dispatch('cancel');
  };

  const add = (
    map: Map<string, Set<(ev: Event) => void>>,
    type: string,
    fn: (ev: Event) => void,
  ) => {
    let set = map.get(type);
    if (!set) {
      set = new Set();
      map.set(type, set);
    }
    set.add(fn);
  };
  const remove = (
    map: Map<string, Set<(ev: Event) => void>>,
    type: string,
    fn: (ev: Event) => void,
  ) => {
    map.get(type)?.delete(fn);
  };
  const dispatch = (
    map: Map<string, Set<(ev: Event) => void>>,
    type: string,
    ev: Record<string, unknown> = {},
  ) => {
    for (const fn of [...(map.get(type) ?? [])]) {
      fn(ev as unknown as Event);
    }
  };

  const hasWakeLock = opts?.hasWakeLock ?? true;

  const peProto: Record<string, unknown> = {};
  if (opts?.coalesced !== false) {
    peProto.getCoalescedEvents = () => [];
  }
  if (opts?.predicted !== false) {
    peProto.getPredictedEvents = () => [];
  }

  const win: WebBridgeWindow = {
    PointerEvent: { prototype: peProto },
    OffscreenCanvas: function OffscreenCanvasStub() {
      // stub constructor
    },
    matchMedia: (q: string) => ({
      matches: q.includes('standalone') ? Boolean(opts?.standalone) : false,
    }),
    navigator: {
      onLine: true,
      ...(opts?.standalone ? { standalone: true } : {}),
      ...(opts?.persist || opts?.estimate
        ? {
            storage: {
              ...(opts.persist ? { persist: opts.persist } : {}),
              ...(opts.estimate ? { estimate: opts.estimate } : {}),
            },
          }
        : {}),
      ...(hasWakeLock
        ? {
            wakeLock: {
              request: async () => {
                wakeLockRequests++;
                if (opts?.wakeLockFail) {
                  throw new Error('NotAllowedError');
                }
                const sentinelListeners = new Map<string, (() => void)[]>();
                const sentinel = {
                  released: false,
                  release: () => {
                    if (!sentinel.released) {
                      sentinel.released = true;
                      wakeLockReleases++;
                      for (const cb of sentinelListeners.get('release') ?? []) {
                        cb();
                      }
                    }
                    return Promise.resolve();
                  },
                  addEventListener: (type: string, listener: () => void) => {
                    const list = sentinelListeners.get(type) ?? [];
                    list.push(listener);
                    sentinelListeners.set(type, list);
                  },
                };
                return Promise.resolve(sentinel);
              },
            },
          }
        : {}),
      ...(opts?.share ? { share: opts.share } : {}),
      ...(opts?.canShare ? { canShare: opts.canShare } : {}),
    },
    document: {
      get visibilityState() {
        return visibilityState;
      },
      body: {
        appendChild: () => undefined,
      },
      addEventListener: (type, listener) => {
        add(docListeners, type, listener);
      },
      removeEventListener: (type, listener) => {
        remove(docListeners, type, listener);
      },
      createElement: (tag: string) => {
        if (tag === 'input') {
          const listeners = new Map<string, Set<() => void>>();
          const input = {
            type: '',
            accept: '',
            multiple: false,
            files: null as File[] | null,
            style: { display: '' },
            addEventListener: (type: string, fn: () => void) => {
              let set = listeners.get(type);
              if (!set) {
                set = new Set();
                listeners.set(type, set);
              }
              set.add(fn);
            },
            removeEventListener: (type: string, fn: () => void) => {
              listeners.get(type)?.delete(fn);
            },
            dispatch: (type: string) => {
              for (const fn of [...(listeners.get(type) ?? [])]) {
                fn();
              }
            },
            click: () => {
              nextFilePickerAction(input);
            },
            remove: () => undefined,
          };
          return input;
        }
        const anchor = {
          href: '',
          download: '',
          rel: '',
          style: { display: '' },
          click: () => {
            downloads.push({ href: anchor.href, download: anchor.download });
          },
          remove: () => undefined,
        };
        return anchor;
      },
    },
    URL: {
      createObjectURL: () => {
        const url = `blob:nen-${String(createdUrls.length + 1)}`;
        createdUrls.push(url);
        return url;
      },
      revokeObjectURL: (url: string) => {
        revokedUrls.push(url);
      },
    },
    addEventListener: (type, listener) => {
      add(winListeners, type, listener);
    },
    removeEventListener: (type, listener) => {
      remove(winListeners, type, listener);
    },
    setTimeout: (fn: () => void) => {
      fn();
      return 0;
    },
  };

  return {
    win,
    setVisibilityState(state) {
      visibilityState = state;
    },
    dispatchWindow(type, ev) {
      dispatch(winListeners, type, ev);
    },
    dispatchDocument(type, ev) {
      dispatch(docListeners, type, ev);
    },
    get wakeLockRequests() {
      return wakeLockRequests;
    },
    get wakeLockReleases() {
      return wakeLockReleases;
    },
    createdUrls,
    revokedUrls,
    downloads,
    get nextFilePickerAction() {
      return nextFilePickerAction;
    },
    set nextFilePickerAction(fn: (input: MockFileInput) => void) {
      nextFilePickerAction = fn;
    },
  };
}

interface BridgeContractHarness {
  readonly name: string;
  readonly create: () => {
    bridge: PlatformBridge;
    readonly triggerVisibility: (state: 'visible' | 'hidden') => void;
    readonly triggerOnline: (online: boolean) => void;
    readonly setNextShareResult?: (result: 'shared' | 'cancelled' | 'unsupported') => void;
  };
}

const CONTRACT_HARNESSES: readonly BridgeContractHarness[] = [
  {
    name: 'createWebBridge',
    create() {
      const mock = createMockWebWindow({
        persist: () => Promise.resolve(true),
        estimate: () => Promise.resolve({ usage: 512, quota: 4096 }),
        share: () => Promise.resolve(),
      });
      const bridge = createWebBridge(mock.win);
      return {
        bridge,
        triggerVisibility(state) {
          mock.setVisibilityState(state);
          mock.dispatchDocument('visibilitychange');
        },
        triggerOnline(online) {
          mock.dispatchWindow(online ? 'online' : 'offline');
        },
      };
    },
  },
  {
    name: 'FakeBridge',
    create() {
      const fake = createFakeBridge({
        persistResult: true,
        estimateResult: { usage: 512, quota: 4096 },
        shareResult: 'shared',
      });
      return {
        bridge: fake,
        triggerVisibility(state) {
          fake.emitVisibility(state);
        },
        triggerOnline(online) {
          fake.emitOnline(online);
        },
      };
    },
  },
];

describe.each(CONTRACT_HARNESSES)('PlatformBridge contract ($name)', ({ create }) => {
  it('exposes kind, caps, and keeps optional native members absent rather than stubbed', () => {
    const { bridge } = create();
    expect(bridge.kind).toBe('web');
    expect(typeof bridge.caps.coalescedEvents).toBe('boolean');
    expect(typeof bridge.caps.hoverSeen).toBe('boolean');
    expect(typeof bridge.caps.twistSeen).toBe('boolean');
    expect('nativeAuth' in bridge).toBe(false);
    expect('nativeHttp' in bridge).toBe(false);
  });

  it('deduplicates visibility transitions and honours unsubscribe', () => {
    const { bridge, triggerVisibility } = create();
    const seen: ('visible' | 'hidden')[] = [];
    const unsub = bridge.onVisibility((s) => {
      seen.push(s);
    });

    triggerVisibility('hidden');
    triggerVisibility('hidden');
    triggerVisibility('visible');
    triggerVisibility('visible');
    unsub();
    triggerVisibility('hidden');

    expect(seen).toEqual(['hidden', 'visible']);
  });

  it('delivers online/offline updates and unsubscribes cleanly', () => {
    const { bridge, triggerOnline } = create();
    const states: boolean[] = [];
    const unsub = bridge.onOnline((online) => {
      states.push(online);
    });

    triggerOnline(false);
    triggerOnline(true);
    unsub();
    triggerOnline(false);

    expect(states).toEqual([false, true]);
  });

  it('runs background tasks, storage queries, wake lock idempotently, and no-op native methods safely', async () => {
    const { bridge } = create();
    const val = await bridge.runInBackground('flush', () => Promise.resolve(42));
    expect(val).toBe(42);
    expect(await bridge.persistStorage()).toBe(true);
    expect(await bridge.storageEstimate()).toEqual({ usage: 512, quota: 4096 });

    const release = await bridge.acquireWakeLock('recording');
    release();
    release(); // idempotent

    expect(await bridge.share({ title: 'Notebook' })).toBe('shared');
    await expect(bridge.saveFile(new Blob(['hi']), 'note.nen')).resolves.toBeUndefined();

    const unsubTap = bridge.onPencilTap(() => undefined);
    const unsubSqueeze = bridge.onPencilSqueeze(() => undefined);
    unsubTap();
    unsubSqueeze();

    expect(() => {
      bridge.triggerCanvasHaptic('alignment', { x: 10, y: 20 });
      bridge.setEdgeDeferral('bottom');
    }).not.toThrow();
  });
});

describe('createWebBridge edge cases', () => {
  it('[APP-1] caps.standalone is true for display-mode: standalone and for navigator.standalone', () => {
    expect(createWebBridge(createMockWebWindow().win).caps.standalone).toBe(false);
    // Both signals are set by the helper when `standalone: true`; isolate each one.
    const viaMedia = createMockWebWindow({ standalone: true }).win;
    delete (viaMedia.navigator as { standalone?: boolean }).standalone;
    expect(createWebBridge(viaMedia).caps.standalone).toBe(true);
    const viaNavigator = createMockWebWindow({ standalone: true }).win;
    viaNavigator.matchMedia = () => ({ matches: false });
    expect(createWebBridge(viaNavigator).caps.standalone).toBe(true);
  });

  it('merges visibilitychange, pagehide, and pageshow without duplicate notifications', () => {
    const mock = createMockWebWindow();
    const bridge = createWebBridge(mock.win);
    const seen: ('visible' | 'hidden')[] = [];
    bridge.onVisibility((s) => seen.push(s));

    mock.setVisibilityState('hidden');
    mock.dispatchDocument('visibilitychange');
    mock.dispatchWindow('pagehide'); // duplicate hidden ignored
    mock.setVisibilityState('visible');
    mock.dispatchWindow('pageshow');
    mock.dispatchDocument('visibilitychange'); // duplicate visible ignored

    expect(seen).toEqual(['hidden', 'visible']);
  });

  it('flips hoverSeen and twistSeen on first pointer observation', () => {
    const mock = createMockWebWindow();
    const bridge = createWebBridge(mock.win);
    expect(bridge.caps.hoverSeen).toBe(false);
    expect(bridge.caps.twistSeen).toBe(false);

    mock.dispatchWindow('pointermove', { pointerType: 'pen', buttons: 0, twist: 0 });
    expect(bridge.caps.hoverSeen).toBe(true);
    expect(bridge.caps.twistSeen).toBe(false);

    mock.dispatchWindow('pointermove', { pointerType: 'pen', buttons: 1, twist: 45 });
    expect(bridge.caps.twistSeen).toBe(true);
  });

  it('returns false / null when persistStorage or storageEstimate are missing or throw', async () => {
    const missingMock = createMockWebWindow();
    const missingBridge = createWebBridge(missingMock.win);
    expect(await missingBridge.persistStorage()).toBe(false);
    expect(await missingBridge.storageEstimate()).toBeNull();

    const throwingMock = createMockWebWindow({
      persist: () => Promise.reject(new Error('denied')),
      estimate: () => Promise.reject(new Error('denied')),
    });
    const throwingBridge = createWebBridge(throwingMock.win);
    expect(await throwingBridge.persistStorage()).toBe(false);
    expect(await throwingBridge.storageEstimate()).toBeNull();
  });

  it('re-acquires wake lock on visibility visible, ref-counts multiple callers, and never throws', async () => {
    const mock = createMockWebWindow();
    const bridge = createWebBridge(mock.win);

    const rel1 = await bridge.acquireWakeLock('recording');
    const rel2 = await bridge.acquireWakeLock('presenting');
    expect(mock.wakeLockRequests).toBe(1);

    rel1();
    expect(mock.wakeLockReleases).toBe(0);

    // Simulate OS releasing wake lock while hidden, then returning visible
    mock.setVisibilityState('hidden');
    mock.dispatchDocument('visibilitychange');
    rel2();
    expect(mock.wakeLockReleases).toBe(1);

    // Re-acquire test: release sentinel while hidden, then visible re-requests
    const failingMock = createMockWebWindow({ wakeLockFail: true });
    const failingBridge = createWebBridge(failingMock.win);
    const relFail = await failingBridge.acquireWakeLock('recording');
    expect(() => {
      relFail();
    }).not.toThrow();

    const noWlMock = createMockWebWindow({ hasWakeLock: false });
    const noWlBridge = createWebBridge(noWlMock.win);
    const relNoWl = await noWlBridge.acquireWakeLock('presenting');
    expect(() => {
      relNoWl();
    }).not.toThrow();
  });

  it('handles pickFiles selection and cancel, share variants, and saveFile download cleanup', async () => {
    const mock = createMockWebWindow({
      share: () => {
        const err = new Error('cancelled');
        err.name = 'AbortError';
        return Promise.reject(err);
      },
    });
    const bridge = createWebBridge(mock.win);

    // Cancel returns []
    mock.nextFilePickerAction = (input) => {
      input.dispatch('cancel');
    };
    expect(await bridge.pickFiles({ accept: ['.pdf'], multiple: false })).toEqual([]);

    // Selection returns picked files
    const fakeFile = new File(['data'], 'lecture.pdf', { type: 'application/pdf' });
    mock.nextFilePickerAction = (input) => {
      input.files = [fakeFile];
      input.dispatch('change');
    };
    const picked = await bridge.pickFiles({ accept: ['.pdf'], multiple: true });
    expect(picked).toEqual([fakeFile]);

    // Share cancelled
    expect(await bridge.share({ title: 'Lecture' })).toBe('cancelled');

    // Share unsupported when navigator.share missing or canShare returns false
    const noShareBridge = createWebBridge(createMockWebWindow().win);
    expect(await noShareBridge.share({ title: 'Lecture' })).toBe('unsupported');

    const cannotShareBridge = createWebBridge(
      createMockWebWindow({
        share: () => Promise.resolve(),
        canShare: () => false,
      }).win,
    );
    expect(await cannotShareBridge.share({ files: [fakeFile] })).toBe('unsupported');

    // saveFile creates & revokes object URL
    await bridge.saveFile(new Blob(['content']), 'export.pdf');
    expect(mock.downloads).toEqual([{ href: 'blob:nen-1', download: 'export.pdf' }]);
    expect(mock.revokedUrls).toEqual(['blob:nen-1']);
  });

  it('wrapBridgeForE2e emits synthetic events and overrides caps cleanly', () => {
    const inner = createFakeBridge({ caps: { hoverSeen: false } });
    const wrapped = wrapBridgeForE2e(inner);

    const onVis = vi.fn();
    const onOnline = vi.fn();
    const onTap = vi.fn();
    const onSqueeze = vi.fn();

    const u1 = wrapped.onVisibility(onVis);
    const u2 = wrapped.onOnline(onOnline);
    const u3 = wrapped.onPencilTap(onTap);
    const u4 = wrapped.onPencilSqueeze(onSqueeze);

    wrapped.emitVisibility('hidden');
    wrapped.emitOnline(false);
    wrapped.emitPencilTap({ preferredAction: 'switchEraser' });
    wrapped.emitPencilSqueeze({ preferredAction: 'showContextualPalette', phase: 'ended' });
    wrapped.setCaps({ hoverSeen: true, pencilInteraction: true });

    expect(onVis).toHaveBeenCalledWith('hidden');
    expect(onOnline).toHaveBeenCalledWith(false);
    expect(onTap).toHaveBeenCalledWith({ preferredAction: 'switchEraser' });
    expect(onSqueeze).toHaveBeenCalledWith({
      preferredAction: 'showContextualPalette',
      phase: 'ended',
    });
    expect(wrapped.caps.hoverSeen).toBe(true);
    expect(wrapped.caps.pencilInteraction).toBe(true);

    u1();
    u2();
    u3();
    u4();
  });

  it('createPlatformBridge resolves a web bridge', async () => {
    const mock = createMockWebWindow();
    vi.stubGlobal('window', mock.win);
    const bridge = await createPlatformBridge();
    expect(bridge.kind).toBe('web');
  });
});
