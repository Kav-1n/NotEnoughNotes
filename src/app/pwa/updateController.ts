import type { Unsubscribe } from '@/lib/emitter';
import type { DocStore } from '@/storage';
import type { PwaOutdatedReason, PwaStatusStore } from '../pwaEvents';
import type { statusStore as StatusStoreInstance } from '../status';
import type { IdleGate } from './idleGate';
import { startUpdateCadence } from './updateCadence';

/** ARCH §8: matches the Can't save threshold; a longer flush aborts the reload. */
export const RELOAD_FLUSH_TIMEOUT_MS = 2_000;

export interface UpdateControllerDeps {
  readonly pwa: PwaStatusStore;
  readonly idle: Pick<IdleGate, 'isIdle' | 'subscribe'>;
  readonly docStore: Pick<DocStore, 'flush'>;
  readonly status: typeof StatusStoreInstance;
  readonly win?: Window;
  readonly flushTimeoutMs?: number;
}

/**
 * Races `docStore.flush()` against a 2 s timeout. Resolves `true` only when the flush completed in time;
 * a rejection or a hang resolves `false` and the caller must not reload (invariants D1, D7).
 */
export function flushBeforeReload(
  docStore: Pick<DocStore, 'flush'>,
  timeoutMs: number = RELOAD_FLUSH_TIMEOUT_MS,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      resolve(false);
    }, timeoutMs);
    docStore.flush().then(
      () => {
        clearTimeout(timer);
        resolve(true);
      },
      () => {
        clearTimeout(timer);
        resolve(false);
      },
    );
  });
}

/**
 * Binds the update flow (B14 §2): idle-gated `Update ready`, flush-guarded reload, other-tab and
 * `vite:preloadError` banners. Returns the unbind function registered in `compose().dispose()`.
 */
export function bindUpdateController(deps: UpdateControllerDeps): Unsubscribe {
  const { pwa, idle, docStore, status } = deps;
  const win = deps.win ?? window;
  const timeoutMs = deps.flushTimeoutMs ?? RELOAD_FLUSH_TIMEOUT_MS;
  const cleanups: Unsubscribe[] = [];
  let settingReady = false;

  const flush = (): Promise<boolean> => flushBeforeReload(docStore, timeoutMs);

  const setReady = (ready: boolean): void => {
    if (status.getState().updateReady === ready) return;
    settingReady = true;
    try {
      status.getState().setUpdateReady(ready);
    } finally {
      settingReady = false;
    }
  };

  /**
   * `Update ready` appears only at an idle moment while an update waits and was not dismissed. Once shown it
   * stays (a tap on `Reload` itself is contact, so hiding on contact would pull the button from under the finger).
   */
  const sync = (): void => {
    const snap = pwa.getSnapshot();
    const wanted = snap.needRefresh && !snap.dismissed;
    if (!wanted) setReady(false);
    else if (idle.isIdle()) setReady(true);
  };

  pwa.setPreflight(flush);
  cleanups.push(() => {
    pwa.setPreflight(null);
  });
  cleanups.push(pwa.subscribe(sync));
  cleanups.push(idle.subscribe(sync));

  // `Later` (StatusHost) clears `updateReady` directly; treat an external clear while waiting as dismissal.
  let wasReady = status.getState().updateReady;
  cleanups.push(
    status.subscribe((state) => {
      if (wasReady && !state.updateReady && !settingReady && pwa.getSnapshot().needRefresh) {
        pwa.dismissUpdate();
      }
      wasReady = state.updateReady;
    }),
  );

  const onOutdated = (_reason: PwaOutdatedReason): void => {
    void flush().then(() => {
      status.getState().setAnotherTab(true);
    });
  };
  pwa.setOutdatedHandler(onOutdated);
  cleanups.push(() => {
    pwa.setOutdatedHandler(null);
  });

  // One Reload handler serves both banners: `Update ready` applies the waiting worker, `anotherTab` reloads.
  const onReload = (): void => {
    if (status.getState().activeBanner() === 'updateReady') {
      void pwa.applyUpdate();
      return;
    }
    void flush().then((ok) => {
      if (ok) pwa.reloadOnce();
    });
  };
  status.getState().setHandlers({ onReload });
  cleanups.push(() => {
    // Only clear what this binding set (a later owner's handler must survive).
    if (status.getState().handlers.onReload !== onReload) return;
    status.setState((prev) => {
      const handlers = { ...prev.handlers };
      delete handlers.onReload;
      return { handlers };
    });
  });

  cleanups.push(
    startUpdateCadence({
      check: () => pwa.checkForUpdate(),
      win,
    }),
  );

  sync();
  return () => {
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]?.();
    cleanups.length = 0;
  };
}
