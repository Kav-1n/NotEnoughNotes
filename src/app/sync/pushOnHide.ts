import type { PlatformBridge } from '@/platform';
import type { SyncHandle } from '@/sync';

/**
 * Push on hide (B11w Deliverable 4; its own seam line beside B2w's hidden flush): on `hidden`,
 * `bridge.runInBackground('sync.pushOnHide', () => sync.pushOnHide())`, one in flight and never through the scheduler.
 * B11 flushes the DocStore first, bounds the push to 4 s and holds `nen-sync` only for it; B11w adds no timer. The
 * result is a diagnostic only: `'nothing'` (for example before the first pull after start) never means "saved".
 */

export type PushOnHideResult = Awaited<ReturnType<SyncHandle['pushOnHide']>> | 'failed';

export interface PushOnHideDeps {
  readonly bridge: Pick<PlatformBridge, 'onVisibility' | 'runInBackground'>;
  readonly sync: Pick<SyncHandle, 'pushOnHide'>;
  readonly onResult?: ((result: PushOnHideResult) => void) | undefined;
}

export function bindPushOnHide(deps: PushOnHideDeps): () => void {
  let inFlight = false;
  let disposed = false;
  const report = (result: PushOnHideResult): void => {
    inFlight = false;
    if (!disposed) {
      deps.onResult?.(result);
    }
  };
  const unsubscribe = deps.bridge.onVisibility((state) => {
    if (state !== 'hidden' || inFlight || disposed) {
      return;
    }
    inFlight = true;
    let run: Promise<Awaited<ReturnType<SyncHandle['pushOnHide']>>>;
    try {
      run = deps.bridge.runInBackground('sync.pushOnHide', () => deps.sync.pushOnHide());
    } catch {
      report('failed');
      return;
    }
    run.then(report, () => {
      report('failed');
    });
  });
  return () => {
    disposed = true;
    unsubscribe();
  };
}
