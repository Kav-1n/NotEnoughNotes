/**
 * Typed event source for the PWA service-worker lifecycle (`needRefresh`, `offlineReady`, update application,
 * another-tab / preload-error signals). Populated by `src/main.tsx` (boot step 6, before `compose()`) via
 * `registerSW`; consumed by `src/app/pwa/updateController.ts`, bound in `compose()` after step 7 (B14 §2).
 * Events that fire before composition are buffered, never lost.
 */

export interface PwaStatusSnapshot {
  readonly needRefresh: boolean;
  readonly offlineReady: boolean;
  /** `Later` was chosen for the current waiting worker. */
  readonly dismissed: boolean;
}

export type PwaUpdateCheckResult = 'updateFound' | 'upToDate' | 'offline' | 'unsupported';

/** `aborted`: the pre-reload flush failed or took > 2 s, so no `SKIP_WAITING` was sent (D1, D7). */
export type PwaApplyResult = 'applied' | 'aborted' | 'unavailable';

/** Why this tab is outdated without having started the update itself. */
export type PwaOutdatedReason = 'controllerChange' | 'preloadError';

export interface PwaRegistrationLike {
  update(): Promise<unknown>;
  readonly waiting?: unknown;
  readonly installing?: unknown;
}

type PwaStatusListener = (snapshot: PwaStatusSnapshot) => void;

/** Single-flight fallback: reload anyway if `controlling` never arrives after `SKIP_WAITING`. */
export const PWA_CONTROLLING_FALLBACK_MS = 2_000;

export class PwaStatusStore {
  private snapshot: PwaStatusSnapshot = {
    needRefresh: false,
    offlineReady: false,
    dismissed: false,
  };
  private updateCallback: ((reloadPage?: boolean) => Promise<void>) | null = null;
  private preflight: (() => Promise<boolean>) | null = null;
  private registration: PwaRegistrationLike | null = null;
  private hadController = false;
  private selfInitiated = false;
  private reloadStarted = false;
  private controllerChangeNotified = false;
  private applying: Promise<PwaApplyResult> | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private reloadFn: () => void = () => {
    window.location.reload();
  };
  private outdatedHandler: ((reason: PwaOutdatedReason) => void) | null = null;
  private pendingOutdated: PwaOutdatedReason | null = null;
  private readonly listeners = new Set<PwaStatusListener>();

  public getSnapshot(): PwaStatusSnapshot {
    return this.snapshot;
  }

  public subscribe(listener: PwaStatusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setUpdateHandler(fn: (reloadPage?: boolean) => Promise<void>): void {
    this.updateCallback = fn;
  }

  public setRegistration(registration: PwaRegistrationLike | null): void {
    this.registration = registration;
  }

  /** True when a service worker already controlled this page at boot (a first install is not an update). */
  public setHadControllerAtBoot(had: boolean): void {
    this.hadController = had;
  }

  public setReloadFn(fn: () => void): void {
    this.reloadFn = fn;
  }

  /** Set by the update controller: flush `docStore` within 2 s; resolves `false` to abort the reload. */
  public setPreflight(fn: (() => Promise<boolean>) | null): void {
    this.preflight = fn;
  }

  /** Controller registers its handler; an outdated signal buffered before composition is replayed. */
  public setOutdatedHandler(fn: ((reason: PwaOutdatedReason) => void) | null): void {
    this.outdatedHandler = fn;
    if (fn !== null && this.pendingOutdated !== null) {
      const reason = this.pendingOutdated;
      this.pendingOutdated = null;
      fn(reason);
    }
  }

  public notifyNeedRefresh(): void {
    if (this.snapshot.needRefresh) return;
    this.snapshot = { ...this.snapshot, needRefresh: true };
    this.emit();
  }

  public notifyOfflineReady(): void {
    if (this.snapshot.offlineReady) return;
    this.snapshot = { ...this.snapshot, offlineReady: true };
    this.emit();
  }

  /** `Later`: hides `Update ready` for this waiting worker. */
  public dismissUpdate(): void {
    if (this.snapshot.dismissed) return;
    this.snapshot = { ...this.snapshot, dismissed: true };
    this.emit();
  }

  /**
   * `onNeedReload` from `registerSW` (the new worker now controls the page). The initiating tab reloads once;
   * every other tab only reports itself outdated, never auto-reloading. A first install is ignored.
   */
  public notifyControllerChange(): void {
    if (this.selfInitiated) {
      this.reloadOnce();
      return;
    }
    if (!this.hadController) return;
    if (this.controllerChangeNotified) return; // once per page life (onNeedReload and the raw controllerchange)
    this.controllerChangeNotified = true;
    this.reportOutdated('controllerChange');
  }

  /**
   * `vite:preloadError`: a lazy chunk failed to load. Online, a chunk of an older build is gone: report this tab
   * outdated and return `true`, so the caller prevents the event (never reload from here, no loops).
   * Offline (`navigator.onLine` false), the failure is the missing connection, not an update: report nothing and return
   * `false`, so the event is not prevented and the import rejects to its caller, which retries later (T9a).
   */
  public notifyPreloadError(): boolean {
    // A `navigator` without `onLine` (outside a browser) counts as online, as in `features/images/runtime.ts`.
    const online =
      typeof navigator === 'undefined' || ((navigator as { onLine?: boolean }).onLine ?? true);
    if (!online) return false;
    this.reportOutdated('preloadError');
    return true;
  }

  /**
   * Applies the waiting update: flush first (abort without `SKIP_WAITING` when the flush fails or takes > 2 s),
   * then message the worker; the reload happens once on `controlling` (or after a 2 s fallback).
   */
  public applyUpdate(): Promise<PwaApplyResult> {
    if (this.updateCallback === null) return Promise.resolve('unavailable');
    if (this.selfInitiated) return Promise.resolve('applied');
    // Single flight: taps while a flush is pending share the in-flight promise (cleared on any outcome).
    if (this.applying !== null) return this.applying;
    const run = this.runApply().finally(() => {
      this.applying = null;
    });
    this.applying = run;
    return run;
  }

  private async runApply(): Promise<PwaApplyResult> {
    const callback = this.updateCallback;
    if (callback === null) return 'unavailable';
    if (this.preflight !== null) {
      const ok = await this.preflight().catch(() => false);
      if (!ok) return 'aborted';
    }
    this.selfInitiated = true;
    this.clearFallback();
    this.fallbackTimer = setTimeout(() => {
      this.reloadOnce();
    }, PWA_CONTROLLING_FALLBACK_MS);
    try {
      await callback(false);
    } catch {
      this.selfInitiated = false;
      this.clearFallback();
      return 'aborted';
    }
    return 'applied';
  }

  /** Reloads this tab once (used by the guarded `anotherTab` Reload after its own flush). */
  public reloadOnce(): void {
    this.clearFallback();
    if (this.reloadStarted) return;
    this.reloadStarted = true;
    this.reloadFn();
  }

  public async checkForUpdate(): Promise<PwaUpdateCheckResult> {
    const reg = this.registration;
    if (reg === null) return 'unsupported';
    if (typeof navigator !== 'undefined' && !navigator.onLine) return 'offline';
    try {
      await reg.update();
    } catch {
      return 'offline';
    }
    return this.snapshot.needRefresh || reg.waiting != null || reg.installing != null
      ? 'updateFound'
      : 'upToDate';
  }

  private reportOutdated(reason: PwaOutdatedReason): void {
    if (this.outdatedHandler === null) {
      this.pendingOutdated = this.pendingOutdated ?? reason;
      return;
    }
    this.outdatedHandler(reason);
  }

  private clearFallback(): void {
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}

export const pwaStatus = new PwaStatusStore();
