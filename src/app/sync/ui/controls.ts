import { showToast } from '@/app/status';
import type { SyncHandle } from '@/sync';
import type { WebTokenAuth } from '@/sync/auth';
import { announce as announceToLiveRegion } from '@/ui/a11y';
import type { WritingHand } from '@/ui/overlays';
import type { SyncControls } from '../store';
import { syncText } from '../strings';

/**
 * The one place the sync UI calls the provider and the engine (B11w Deliverables 5 and 6). Every action resolves:
 * a throw is recorded as `app.action.<name>Failed` and the engine's status shows the outcome, so no click handler
 * ever leaves an unhandled rejection behind.
 */
export interface SyncControlsDeps {
  readonly auth: Pick<WebTokenAuth, 'state' | 'confirmAccount' | 'persistVerified'>;
  readonly sync: Pick<SyncHandle, 'engine' | 'resolve'>;
  readonly hand: () => WritingHand;
  readonly notebookTitle: (notebookId: string) => string;
  readonly now: () => number;
  /** Records an `app` diagnostic code (no token, email or title ever goes in a code). */
  readonly record: (code: string) => void;
  /** Polite announcements; defaults to U1's live region. */
  readonly announce?: (message: string) => void;
  /** Whether the device is online; a sign-in redirect offline would land on the browser's offline page. */
  readonly online: () => boolean;
  /** Tells the user why sign-in did not start; defaults to U1's toast queue (`sync.signInOffline`). */
  readonly notifyOffline?: () => void;
}

const defaultNotifyOffline = (): void => {
  showToast({ key: 'sync.signInOffline', icon: 'cloud-off' });
};

export function createSyncControls(deps: SyncControlsDeps): SyncControls {
  const announce = deps.announce ?? announceToLiveRegion;
  const notifyOffline = deps.notifyOffline ?? defaultNotifyOffline;
  const { engine } = deps.sync;

  // Every interactive sign-in goes through here. Offline, the redirect would leave the app for an error page, so the
  // app stays put and says why; the notes stay saved and the user signs in once connected.
  const signIn = async (): Promise<void> => {
    if (!deps.online()) {
      deps.record('app.signInOffline');
      notifyOffline();
      return;
    }
    await engine.signIn();
  };

  const attempt = async (name: string, task: () => void | Promise<void>): Promise<void> => {
    try {
      await task();
    } catch {
      deps.record(`app.action.${name}Failed`);
    }
  };

  return {
    signIn: () => attempt('signIn', signIn),
    signOut: () =>
      attempt('signOut', async () => {
        await engine.signOut();
        announce(syncText('sync.announceMergeCancelled'));
      }),
    // A problem that offers Retry (failing, Drive full) is cleared through `retryNow`, which also resets the backoff;
    // a plain request would wait out the backoff first.
    syncNow: () =>
      attempt('syncNow', () =>
        engine.status().problem?.actions.includes('retryNow') === true
          ? deps.sync.resolve('retryNow')
          : engine.syncNow(),
      ),
    resolve: (action) => attempt(`resolve.${action}`, () => deps.sync.resolve(action)),
    // S7 Merge (ia.md S7): the candidate account is confirmed, adopted (a rebind when the stored binding differs),
    // persisted as verified and started; the announcement follows the first cycle `resolve` waits for, so it never
    // claims a merge that failed.
    confirmMerge: () =>
      attempt('confirmMerge', async () => {
        const email = deps.auth.state().account?.email ?? '';
        const confirmed = await deps.auth.confirmAccount();
        if (!confirmed) {
          // The candidate's tokens expired while the dialog was open: sign in again rather than merge silently.
          deps.record('app.mergeExpired');
          await signIn();
          return;
        }
        await deps.sync.resolve('adoptAccount');
        // B11w-fix ruling 3: only after the rebind, so a reload offline keeps the merged account, while a crash or a
        // failed adopt before this line still shows S7 again. It re-checks the binding and never rejects.
        await deps.auth.persistVerified();
        engine.start();
        announce(syncText('sync.announceMergeConfirmed', { email }));
      }),
    // S7 Cancel: sync stays off; nothing is deleted and the old binding stays as it was.
    cancelMerge: () =>
      attempt('cancelMerge', async () => {
        await engine.signOut();
        announce(syncText('sync.announceMergeCancelled'));
      }),
    hand: deps.hand,
    notebookTitle: deps.notebookTitle,
    now: deps.now,
    run: attempt,
  };
}
