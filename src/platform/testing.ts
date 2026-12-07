import type {
  PencilEvent,
  PencilSqueezeEvent,
  PlatformBridge,
  PlatformCaps,
  Unsubscribe,
} from './types';

export interface BridgeEmitters {
  emitVisibility(state: 'visible' | 'hidden'): void;
  emitOnline(online: boolean): void;
  emitPencilTap(event: PencilEvent): void;
  emitPencilSqueeze(event: PencilSqueezeEvent): void;
  setCaps(patch: Partial<PlatformCaps>): void;
  setPenActive(active: boolean): void;
}

export interface E2eWrappedBridge extends PlatformBridge, BridgeEmitters {}

export interface FakeBridgeOptions {
  readonly kind?: 'web' | 'capacitor';
  readonly caps?: Partial<PlatformCaps>;
  readonly persistResult?: boolean;
  readonly estimateResult?: { usage: number; quota: number } | null;
  readonly pickFilesResult?: File[];
  readonly shareResult?: 'shared' | 'cancelled' | 'unsupported';
}

export interface FakeBridge extends PlatformBridge, BridgeEmitters {
  readonly activeWakeLocks: ReadonlySet<symbol>;
  readonly haptics: readonly {
    kind: 'alignment' | 'pathCompleted';
    point: { x: number; y: number };
  }[];
  readonly edgeDeferrals: readonly ('none' | 'bottom' | 'all')[];
  readonly savedFiles: readonly { blob: Blob; name: string }[];
  readonly sharedPayloads: readonly { files?: File[]; title?: string; url?: string }[];
  setPersistResult(result: boolean): void;
  setEstimateResult(result: { usage: number; quota: number } | null): void;
  setPickFilesResult(files: File[]): void;
  setShareResult(result: 'shared' | 'cancelled' | 'unsupported'): void;
}

const DEFAULT_FAKE_CAPS: PlatformCaps = {
  coalescedEvents: true,
  predictedEvents: true,
  offscreenCanvas: true,
  wakeLock: true,
  persist: true,
  share: true,
  standalone: false,
  pencilInteraction: false,
  haptics: false,
  edgeDeferral: false,
  hoverSeen: false,
  twistSeen: false,
};

function applyPenActiveAttr(active: boolean): void {
  const doc = (globalThis as unknown as { document?: Document }).document;
  if (!doc) return;
  if (active) {
    doc.documentElement.setAttribute('data-pen-active', 'true');
  } else {
    doc.documentElement.removeAttribute('data-pen-active');
  }
}

/**
 * Deterministic in-memory `PlatformBridge` for Vitest and contract testing (ADR-0006 §8).
 */
export function createFakeBridge(options: FakeBridgeOptions = {}): FakeBridge {
  let caps: PlatformCaps = { ...DEFAULT_FAKE_CAPS, ...options.caps };
  let persistResult = options.persistResult ?? true;
  let estimateResult: { usage: number; quota: number } | null =
    options.estimateResult !== undefined
      ? options.estimateResult
      : { usage: 1024, quota: 1024 * 1024 };
  let pickFilesResult: File[] = options.pickFilesResult ?? [];
  let shareResult: 'shared' | 'cancelled' | 'unsupported' = options.shareResult ?? 'shared';

  let lastVisibility: 'visible' | 'hidden' = 'visible';
  const visListeners = new Set<(state: 'visible' | 'hidden') => void>();
  const onlineListeners = new Set<(online: boolean) => void>();
  const tapListeners = new Set<(e: PencilEvent) => void>();
  const squeezeListeners = new Set<(e: PencilSqueezeEvent) => void>();

  const activeWakeLocks = new Set<symbol>();
  const haptics: { kind: 'alignment' | 'pathCompleted'; point: { x: number; y: number } }[] = [];
  const edgeDeferrals: ('none' | 'bottom' | 'all')[] = [];
  const savedFiles: { blob: Blob; name: string }[] = [];
  const sharedPayloads: { files?: File[]; title?: string; url?: string }[] = [];

  return {
    kind: options.kind ?? 'web',
    get caps(): Readonly<PlatformCaps> {
      return caps;
    },

    onVisibility(cb): Unsubscribe {
      visListeners.add(cb);
      return () => {
        visListeners.delete(cb);
      };
    },

    onOnline(cb): Unsubscribe {
      onlineListeners.add(cb);
      return () => {
        onlineListeners.delete(cb);
      };
    },

    async runInBackground<T>(_name: string, task: () => Promise<T>): Promise<T> {
      return task();
    },

    persistStorage(): Promise<boolean> {
      return Promise.resolve(persistResult);
    },

    storageEstimate(): Promise<{ usage: number; quota: number } | null> {
      return Promise.resolve(estimateResult ? { ...estimateResult } : null);
    },

    acquireWakeLock(_reason: 'recording' | 'presenting'): Promise<() => void> {
      const token = Symbol('fakeWakeLock');
      activeWakeLocks.add(token);
      let released = false;
      return Promise.resolve(() => {
        if (released) return;
        released = true;
        activeWakeLocks.delete(token);
      });
    },

    pickFiles(): Promise<File[]> {
      return Promise.resolve([...pickFilesResult]);
    },

    share(data): Promise<'shared' | 'cancelled' | 'unsupported'> {
      sharedPayloads.push(data);
      return Promise.resolve(shareResult);
    },

    saveFile(blob: Blob, name: string): Promise<void> {
      savedFiles.push({ blob, name });
      return Promise.resolve();
    },

    onPencilTap(cb): Unsubscribe {
      tapListeners.add(cb);
      return () => {
        tapListeners.delete(cb);
      };
    },

    onPencilSqueeze(cb): Unsubscribe {
      squeezeListeners.add(cb);
      return () => {
        squeezeListeners.delete(cb);
      };
    },

    triggerCanvasHaptic(kind, point): void {
      haptics.push({ kind, point: { ...point } });
    },

    setEdgeDeferral(edges): void {
      edgeDeferrals.push(edges);
    },

    emitVisibility(state): void {
      if (state === lastVisibility) return;
      lastVisibility = state;
      for (const cb of [...visListeners]) {
        cb(state);
      }
    },

    emitOnline(online): void {
      for (const cb of [...onlineListeners]) {
        cb(online);
      }
    },

    emitPencilTap(event): void {
      for (const cb of [...tapListeners]) {
        cb(event);
      }
    },

    emitPencilSqueeze(event): void {
      for (const cb of [...squeezeListeners]) {
        cb(event);
      }
    },

    setCaps(patch): void {
      caps = { ...caps, ...patch };
    },

    setPenActive(active): void {
      applyPenActiveAttr(active);
    },

    activeWakeLocks,
    haptics,
    edgeDeferrals,
    savedFiles,
    sharedPayloads,

    setPersistResult(result): void {
      persistResult = result;
    },

    setEstimateResult(result): void {
      estimateResult = result;
    },

    setPickFilesResult(files): void {
      pickFilesResult = [...files];
    },

    setShareResult(result): void {
      shareResult = result;
    },
  };
}

/**
 * Wraps a live `PlatformBridge` in E2E builds only (`window.__nen.bridge`) so Playwright tests
 * can trigger synthetic visibility, online, Pencil tap/squeeze, caps and pen-active changes
 * while keeping all real bridge methods intact.
 */
export function wrapBridgeForE2e(inner: PlatformBridge): E2eWrappedBridge {
  let capsOverride: Partial<PlatformCaps> = {};
  const visListeners = new Set<(state: 'visible' | 'hidden') => void>();
  const onlineListeners = new Set<(online: boolean) => void>();
  const tapListeners = new Set<(e: PencilEvent) => void>();
  const squeezeListeners = new Set<(e: PencilSqueezeEvent) => void>();

  return {
    get kind() {
      return inner.kind;
    },
    get caps(): Readonly<PlatformCaps> {
      return { ...inner.caps, ...capsOverride };
    },
    onVisibility(cb): Unsubscribe {
      visListeners.add(cb);
      const unsubInner = inner.onVisibility(cb);
      return () => {
        visListeners.delete(cb);
        unsubInner();
      };
    },
    onOnline(cb): Unsubscribe {
      onlineListeners.add(cb);
      const unsubInner = inner.onOnline(cb);
      return () => {
        onlineListeners.delete(cb);
        unsubInner();
      };
    },
    runInBackground(name, task) {
      return inner.runInBackground(name, task);
    },
    persistStorage() {
      return inner.persistStorage();
    },
    storageEstimate() {
      return inner.storageEstimate();
    },
    acquireWakeLock(reason) {
      return inner.acquireWakeLock(reason);
    },
    pickFiles(opts) {
      return inner.pickFiles(opts);
    },
    share(data) {
      return inner.share(data);
    },
    saveFile(blob, name) {
      return inner.saveFile(blob, name);
    },
    onPencilTap(cb): Unsubscribe {
      tapListeners.add(cb);
      const unsubInner = inner.onPencilTap(cb);
      return () => {
        tapListeners.delete(cb);
        unsubInner();
      };
    },
    onPencilSqueeze(cb): Unsubscribe {
      squeezeListeners.add(cb);
      const unsubInner = inner.onPencilSqueeze(cb);
      return () => {
        squeezeListeners.delete(cb);
        unsubInner();
      };
    },
    triggerCanvasHaptic(kind, point) {
      inner.triggerCanvasHaptic(kind, point);
    },
    setEdgeDeferral(edges) {
      inner.setEdgeDeferral(edges);
    },
    emitVisibility(state) {
      for (const cb of [...visListeners]) {
        cb(state);
      }
    },
    emitOnline(online) {
      for (const cb of [...onlineListeners]) {
        cb(online);
      }
    },
    emitPencilTap(event) {
      for (const cb of [...tapListeners]) {
        cb(event);
      }
    },
    emitPencilSqueeze(event) {
      for (const cb of [...squeezeListeners]) {
        cb(event);
      }
    },
    setCaps(patch) {
      capsOverride = { ...capsOverride, ...patch };
    },
    setPenActive(active) {
      applyPenActiveAttr(active);
    },
  };
}
