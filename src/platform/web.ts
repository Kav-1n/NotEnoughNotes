import type { PlatformBridge, PlatformCaps, Unsubscribe } from './types';

interface WakeLockSentinelLike {
  released?: boolean;
  release(): Promise<void>;
  addEventListener?(type: string, listener: () => void): void;
}

interface NavigatorLike {
  readonly onLine?: boolean;
  readonly standalone?: boolean;
  readonly storage?: {
    persist?: () => Promise<boolean>;
    estimate?: () => Promise<{ usage?: number; quota?: number }>;
  };
  readonly wakeLock?: {
    request?: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
  readonly share?: (data: { files?: File[]; title?: string; url?: string }) => Promise<void>;
  readonly canShare?: (data: { files?: File[]; title?: string; url?: string }) => boolean;
}

interface FileInputLike {
  type: string;
  accept: string;
  multiple: boolean;
  files: ArrayLike<File> | null;
  style: { display: string };
  addEventListener(type: string, listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: string, listener: () => void): void;
  click(): void;
  remove?(): void;
}

interface AnchorLike {
  href: string;
  download: string;
  rel: string;
  style: { display: string };
  click(): void;
  remove?(): void;
}

interface DocumentLike {
  readonly visibilityState: string;
  readonly body?: {
    appendChild(node: unknown): void;
  } | null;
  addEventListener(
    type: string,
    listener: (ev: Event) => void,
    options?: AddEventListenerOptions,
  ): void;
  removeEventListener(type: string, listener: (ev: Event) => void): void;
  createElement(tag: string): unknown;
}

export interface WebBridgeWindow {
  readonly document: DocumentLike;
  readonly navigator: NavigatorLike;
  readonly URL: {
    createObjectURL(blob: Blob): string;
    revokeObjectURL(url: string): void;
  };
  readonly PointerEvent?: {
    readonly prototype?: Record<string, unknown>;
  };
  readonly OffscreenCanvas?: unknown;
  matchMedia?(query: string): { readonly matches: boolean };
  addEventListener(
    type: string,
    listener: (ev: Event) => void,
    options?: AddEventListenerOptions,
  ): void;
  removeEventListener(type: string, listener: (ev: Event) => void): void;
  setTimeout(fn: () => void, ms: number): unknown;
}

interface MutableCaps {
  coalescedEvents: boolean;
  predictedEvents: boolean;
  offscreenCanvas: boolean;
  wakeLock: boolean;
  persist: boolean;
  share: boolean;
  standalone: boolean;
  pencilInteraction: boolean;
  haptics: boolean;
  edgeDeferral: boolean;
  hoverSeen: boolean;
  twistSeen: boolean;
}

function detectInitialCaps(win: WebBridgeWindow): MutableCaps {
  const peProto = win.PointerEvent?.prototype;
  const coalescedEvents = Boolean(peProto && typeof peProto.getCoalescedEvents === 'function');
  const predictedEvents = Boolean(peProto && typeof peProto.getPredictedEvents === 'function');
  const offscreenCanvas = typeof win.OffscreenCanvas === 'function';
  const wakeLock = typeof win.navigator.wakeLock?.request === 'function';
  const persist = typeof win.navigator.storage?.persist === 'function';
  const share = typeof win.navigator.share === 'function';
  const standalone =
    win.navigator.standalone === true ||
    win.matchMedia?.('(display-mode: standalone)').matches === true;

  return {
    coalescedEvents,
    predictedEvents,
    offscreenCanvas,
    wakeLock,
    persist,
    share,
    standalone,
    pencilInteraction: false,
    haptics: false,
    edgeDeferral: false,
    hoverSeen: false,
    twistSeen: false,
  };
}

/**
 * Web/PWA implementation of `PlatformBridge` (ADR-0006 §8).
 * Optional native-only members (`nativeAuth`, `nativeHttp`) remain absent rather than stubbed.
 */
export function createWebBridge(
  win: WebBridgeWindow = window as unknown as WebBridgeWindow,
): PlatformBridge {
  const caps: MutableCaps = detectInitialCaps(win);

  const onPointerObserve = (rawEv: Event): void => {
    const ev = rawEv as unknown as {
      pointerType?: string;
      buttons?: number;
      twist?: number;
    };
    if (!caps.hoverSeen && ev.pointerType === 'pen' && ev.buttons === 0) {
      caps.hoverSeen = true;
    }
    if (!caps.twistSeen && typeof ev.twist === 'number' && ev.twist !== 0) {
      caps.twistSeen = true;
    }
    if (caps.hoverSeen && caps.twistSeen) {
      win.removeEventListener('pointermove', onPointerObserve);
      win.removeEventListener('pointerover', onPointerObserve);
    }
  };
  win.addEventListener('pointermove', onPointerObserve, { passive: true });
  win.addEventListener('pointerover', onPointerObserve, { passive: true });

  // Visibility deduplication across visibilitychange, pagehide and pageshow
  const visibilityListeners = new Set<(state: 'visible' | 'hidden') => void>();
  let lastVisibility: 'visible' | 'hidden' =
    win.document.visibilityState === 'hidden' ? 'hidden' : 'visible';
  let visibilityAttached = false;

  const emitVisibility = (next: 'visible' | 'hidden'): void => {
    if (next === lastVisibility) {
      return;
    }
    lastVisibility = next;
    for (const cb of [...visibilityListeners]) {
      cb(next);
    }
  };

  const handleVisibilityChange = (): void => {
    emitVisibility(win.document.visibilityState === 'hidden' ? 'hidden' : 'visible');
  };
  const handlePageHide = (): void => {
    emitVisibility('hidden');
  };
  const handlePageShow = (): void => {
    emitVisibility(win.document.visibilityState === 'hidden' ? 'hidden' : 'visible');
  };

  const ensureVisibilityListeners = (): void => {
    if (visibilityAttached) return;
    visibilityAttached = true;
    lastVisibility = win.document.visibilityState === 'hidden' ? 'hidden' : 'visible';
    win.document.addEventListener('visibilitychange', handleVisibilityChange);
    win.addEventListener('pagehide', handlePageHide);
    win.addEventListener('pageshow', handlePageShow);
  };

  const detachVisibilityIfEmpty = (): void => {
    if (!visibilityAttached || visibilityListeners.size > 0) return;
    visibilityAttached = false;
    win.document.removeEventListener('visibilitychange', handleVisibilityChange);
    win.removeEventListener('pagehide', handlePageHide);
    win.removeEventListener('pageshow', handlePageShow);
  };

  // Online/offline listeners
  const onlineListeners = new Set<(online: boolean) => void>();
  let onlineAttached = false;
  const handleOnline = (): void => {
    for (const cb of [...onlineListeners]) {
      cb(true);
    }
  };
  const handleOffline = (): void => {
    for (const cb of [...onlineListeners]) {
      cb(false);
    }
  };

  const ensureOnlineListeners = (): void => {
    if (onlineAttached) return;
    onlineAttached = true;
    win.addEventListener('online', handleOnline);
    win.addEventListener('offline', handleOffline);
  };

  const detachOnlineIfEmpty = (): void => {
    if (!onlineAttached || onlineListeners.size > 0) return;
    onlineAttached = false;
    win.removeEventListener('online', handleOnline);
    win.removeEventListener('offline', handleOffline);
  };

  // Ref-counted screen wake lock with automatic re-acquire on visibility -> visible
  const activeWakeTokens = new Set<symbol>();
  let wakeSentinel: WakeLockSentinelLike | null = null;
  let wakeReacquireUnsub: Unsubscribe | null = null;

  const requestWakeLockIfNeeded = async (): Promise<void> => {
    if (activeWakeTokens.size === 0) return;
    if (wakeSentinel && !wakeSentinel.released) return;
    const req = win.navigator.wakeLock?.request;
    if (typeof req !== 'function') return;
    try {
      const sentinel = await req.call(win.navigator.wakeLock, 'screen');
      if (activeWakeTokens.size === 0) {
        await sentinel.release().catch(() => undefined);
        return;
      }
      wakeSentinel = sentinel;
      sentinel.addEventListener?.('release', () => {
        if (wakeSentinel === sentinel) {
          wakeSentinel = null;
        }
      });
    } catch {
      // Wake lock acquisition is best-effort and must never throw.
    }
  };

  const onVisibility = (cb: (state: 'visible' | 'hidden') => void): Unsubscribe => {
    visibilityListeners.add(cb);
    ensureVisibilityListeners();
    return () => {
      visibilityListeners.delete(cb);
      detachVisibilityIfEmpty();
    };
  };

  const bridge: PlatformBridge = {
    kind: 'web',
    get caps(): Readonly<PlatformCaps> {
      return caps;
    },

    onVisibility,

    onOnline(cb) {
      onlineListeners.add(cb);
      ensureOnlineListeners();
      return () => {
        onlineListeners.delete(cb);
        detachOnlineIfEmpty();
      };
    },

    async runInBackground<T>(_name: string, task: () => Promise<T>): Promise<T> {
      return task();
    },

    async persistStorage(): Promise<boolean> {
      const fn = win.navigator.storage?.persist;
      if (typeof fn !== 'function') {
        return false;
      }
      try {
        return await fn.call(win.navigator.storage);
      } catch {
        return false;
      }
    },

    async storageEstimate(): Promise<{ usage: number; quota: number } | null> {
      const fn = win.navigator.storage?.estimate;
      if (typeof fn !== 'function') {
        return null;
      }
      try {
        const result = await fn.call(win.navigator.storage);
        return {
          usage: typeof result.usage === 'number' ? result.usage : 0,
          quota: typeof result.quota === 'number' ? result.quota : 0,
        };
      } catch {
        return null;
      }
    },

    async acquireWakeLock(_reason: 'recording' | 'presenting'): Promise<() => void> {
      const token = Symbol('wakeLock');
      activeWakeTokens.add(token);

      wakeReacquireUnsub ??= onVisibility((state) => {
        if (state === 'visible' && activeWakeTokens.size > 0) {
          void requestWakeLockIfNeeded();
        }
      });

      await requestWakeLockIfNeeded();

      let released = false;
      return () => {
        if (released) return;
        released = true;
        activeWakeTokens.delete(token);
        if (activeWakeTokens.size === 0) {
          wakeReacquireUnsub?.();
          wakeReacquireUnsub = null;
          const sentinel = wakeSentinel;
          wakeSentinel = null;
          if (sentinel) {
            void sentinel.release().catch(() => undefined);
          }
        }
      };
    },

    pickFiles(opts: { accept: string[]; multiple: boolean }): Promise<File[]> {
      return new Promise<File[]>((resolve) => {
        const input = win.document.createElement('input') as FileInputLike;
        input.type = 'file';
        input.accept = opts.accept.join(',');
        input.multiple = opts.multiple;
        input.style.display = 'none';

        let settled = false;
        const finish = (files: File[]): void => {
          if (settled) return;
          settled = true;
          input.removeEventListener('change', onChange);
          input.removeEventListener('cancel', onCancel);
          input.remove?.();
          resolve(files);
        };

        const onChange = (): void => {
          const list = input.files ? Array.from(input.files) : [];
          finish(list);
        };
        const onCancel = (): void => {
          finish([]);
        };

        input.addEventListener('change', onChange, { once: true });
        input.addEventListener('cancel', onCancel, { once: true });
        win.document.body?.appendChild(input);
        input.click();
      });
    },

    async share(data: {
      files?: File[];
      title?: string;
      url?: string;
    }): Promise<'shared' | 'cancelled' | 'unsupported'> {
      const shareFn = win.navigator.share;
      if (typeof shareFn !== 'function') {
        return 'unsupported';
      }
      if (
        data.files &&
        typeof win.navigator.canShare === 'function' &&
        !win.navigator.canShare(data)
      ) {
        return 'unsupported';
      }
      try {
        await shareFn.call(win.navigator, data);
        return 'shared';
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled';
        }
        return 'unsupported';
      }
    },

    saveFile(blob: Blob, name: string): Promise<void> {
      const url = win.URL.createObjectURL(blob);
      const anchor = win.document.createElement('a') as AnchorLike;
      anchor.href = url;
      anchor.download = name;
      anchor.rel = 'noopener';
      anchor.style.display = 'none';
      win.document.body?.appendChild(anchor);
      anchor.click();
      anchor.remove?.();
      win.setTimeout(() => {
        win.URL.revokeObjectURL(url);
      }, 0);
      return Promise.resolve();
    },

    onPencilTap(): Unsubscribe {
      return () => undefined;
    },

    onPencilSqueeze(): Unsubscribe {
      return () => undefined;
    },

    triggerCanvasHaptic(): void {
      // No-op on web platform (ADR-0006 §8)
    },

    setEdgeDeferral(): void {
      // No-op on web platform (ADR-0006 §8)
    },
  };

  return bridge;
}
