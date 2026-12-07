/**
 * B14's provisional service-worker update cadence (Q1 may tune it): `registration.update()` every hour while the
 * page is visible and online, plus once on `visible` / `online` when >= 1 h has passed since the last check.
 */
export const SW_UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

export interface UpdateCadenceOptions {
  readonly check: () => Promise<unknown>;
  readonly win?: Window;
  readonly now?: () => number;
  readonly intervalMs?: number;
}

/** Starts the cadence; returns its stop function. Offline errors are swallowed silently. */
export function startUpdateCadence(options: UpdateCadenceOptions): () => void {
  const win = options.win ?? window;
  const now = options.now ?? Date.now;
  const interval = options.intervalMs ?? SW_UPDATE_CHECK_INTERVAL_MS;
  let lastCheckAt = now();

  const canCheck = (): boolean =>
    win.document.visibilityState === 'visible' && win.navigator.onLine;

  const run = (): void => {
    lastCheckAt = now();
    options.check().catch(() => undefined);
  };
  const timer = win.setInterval(() => {
    if (canCheck()) run();
  }, interval);
  const onWake = (): void => {
    if (canCheck() && now() - lastCheckAt >= interval) run();
  };
  win.document.addEventListener('visibilitychange', onWake);
  win.addEventListener('online', onWake);

  return () => {
    win.clearInterval(timer);
    win.document.removeEventListener('visibilitychange', onWake);
    win.removeEventListener('online', onWake);
  };
}
