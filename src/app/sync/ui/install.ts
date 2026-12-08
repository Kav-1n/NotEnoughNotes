// Types only (B11w-fix ruling 1): the seams arrive with the library chunk (`../compose`), so this chunk shares no module
// with it.
import type { registerNotebookProblemSource, registerRestoreFromDriveHandler } from '@/app/library';
import type { AppServices } from '@/app/services';
import { registerSlotFill } from '@/app/slots';
import type { OnlineSource, SyncHandle } from '@/sync';
import type { AuthRedirectResult, WebTokenAuth } from '@/sync/auth';
import { t } from '@/ui/strings';
import { openDriveConnect, resetSyncOverlays, setMergeAnswered } from '../overlays';
import { bindSyncView, syncViewStore, type SyncView, type SyncViewSources } from '../store';
import { createSyncControls, type SyncControlsDeps } from './controls';
import { LibrarySyncFill } from './LibrarySyncFill';
import { createSyncProblemSource } from './problemSource';
import { SyncBannerFill } from './SyncBannerFill';
import { SyncChipFill } from './SyncChipFill';
import { SyncOverlays } from './SyncOverlays';
import { SyncStatusRowFill } from './SyncStatusRowFill';

/** Every B11w slot fill uses this id (one fill per slot). */
export const SYNC_FILL_ID = 'b11w.sync';

/** The two B9 library seams B11w fills, as `@/app/library` exports them. */
export interface SyncLibrarySeams {
  readonly registerNotebookProblemSource: typeof registerNotebookProblemSource;
  readonly registerRestoreFromDriveHandler: typeof registerRestoreFromDriveHandler;
}

export interface InstallSyncUiDeps {
  readonly auth: Pick<
    WebTokenAuth,
    'state' | 'problem' | 'subscribe' | 'confirmAccount' | 'persistVerified'
  >;
  readonly sync: Pick<SyncHandle, 'engine' | 'resolve'>;
  readonly online: OnlineSource;
  readonly services: Pick<AppServices, 'device' | 'library' | 'clock'>;
  /**
   * B9's seams, from the library chunk. `null` when that chunk failed to load: the library cannot render then, so it
   * has no problem rows to show and no Restore from Google Drive to offer.
   */
  readonly library: SyncLibrarySeams | null;
  /** Records an `app` diagnostic code. */
  readonly record: (code: string) => void;
  /** Boot step 2's result: S8 opens by itself after an interactive sign-in that lacked `drive.file`. */
  readonly redirectResult?: AuthRedirectResult | undefined;
  /** Tests: the live region, statusStore's setter, U1's announcements and the offline toast. */
  readonly announce?: SyncControlsDeps['announce'];
  readonly notifyOffline?: SyncControlsDeps['notifyOffline'];
  readonly setSyncState?: SyncViewSources['setSyncState'];
  readonly announceTransition?: SyncViewSources['announceTransition'];
}

/**
 * Step 6's UI half (B11w Deliverables 5 and 6): binds the view, registers the five slot fills, B9's problem feed and
 * the first-run Restore from Google Drive handler, and opens S8 after a sign-in that came back without the Drive
 * permission. Returns the uninstall, which undoes all of it.
 */
export function installSyncUi(deps: InstallSyncUiDeps): () => void {
  const { services } = deps;
  const notebookTitle = (notebookId: string): string => {
    if (notebookId === 'lib') {
      return t('nav.allNotebooks');
    }
    if (notebookId === 'prefs') {
      return t('nav.settings');
    }
    const title = services.library.accessor.notebooks.get(notebookId)?.title.trim() ?? '';
    return title === '' ? t('library.untitled') : title;
  };
  const controls = createSyncControls({
    auth: deps.auth,
    sync: deps.sync,
    hand: () => services.device.get('handedness'),
    notebookTitle,
    now: () => services.clock.now(),
    record: deps.record,
    online: () => deps.online.online(),
    ...(deps.announce === undefined ? {} : { announce: deps.announce }),
    ...(deps.notifyOffline === undefined ? {} : { notifyOffline: deps.notifyOffline }),
  });
  const unbindView = bindSyncView({
    auth: deps.auth,
    engine: deps.sync.engine,
    online: deps.online,
    controls,
    ...(deps.setSyncState === undefined ? {} : { setSyncState: deps.setSyncState }),
    ...(deps.announceTransition === undefined
      ? {}
      : { announceTransition: deps.announceTransition }),
  });

  const unregisters = [
    registerSlotFill('editor.documentPill.sync', { id: SYNC_FILL_ID, Component: SyncChipFill }),
    registerSlotFill('editor.more.statusRow', { id: SYNC_FILL_ID, Component: SyncStatusRowFill }),
    registerSlotFill('editor.banner', { id: SYNC_FILL_ID, Component: SyncBannerFill }),
    registerSlotFill('library.sync', { id: SYNC_FILL_ID, Component: LibrarySyncFill }),
    registerSlotFill('app.overlay', { id: SYNC_FILL_ID, Component: SyncOverlays }),
  ];
  const { library } = deps;
  if (library !== null) {
    unregisters.push(library.registerNotebookProblemSource(createSyncProblemSource(controls)));
  }

  // B9's first-run Restore from Google Drive opens the connect sheet; it is offered only while signed out.
  let unregisterRestore: (() => void) | null = null;
  const syncRestoreHandler = (view: SyncView): void => {
    const signedOut = view.auth.status === 'signedOut';
    if (signedOut && unregisterRestore === null && library !== null) {
      unregisterRestore = library.registerRestoreFromDriveHandler(() => {
        openDriveConnect();
      });
    } else if (!signedOut && unregisterRestore !== null) {
      unregisterRestore();
      unregisterRestore = null;
    }
  };

  // S8 opens by itself once, when this boot completed an interactive sign-in and verify then finds no `drive.file`.
  const redirect = deps.redirectResult;
  let awaitingPermissionCheck =
    redirect?.handled === true && redirect.mode === 'interactive' && redirect.outcome === 'ok';
  const watchPermission = (view: SyncView): void => {
    if (!awaitingPermissionCheck) {
      return;
    }
    if (view.authProblem === 'missingPermission') {
      awaitingPermissionCheck = false;
      openDriveConnect();
    } else if (
      view.auth.status === 'verified' ||
      view.auth.status === 'reconnect' ||
      view.authProblem !== null
    ) {
      // `signedOut` may only mean the stored state is still loading, so it does not end the wait.
      awaitingPermissionCheck = false;
    }
  };

  const onView = (view: SyncView): void => {
    syncRestoreHandler(view);
    // S7 asks once per mismatch; a later mismatch (another sign-in) asks again.
    if (view.authProblem !== 'mismatch') {
      setMergeAnswered(false);
    }
    watchPermission(view);
  };
  onView(syncViewStore.getState());
  const unsubscribeView = syncViewStore.subscribe(onView);

  let installed = true;
  return () => {
    if (!installed) {
      return;
    }
    installed = false;
    unsubscribeView();
    unregisterRestore?.();
    unregisterRestore = null;
    for (const unregister of unregisters) {
      unregister();
    }
    unbindView();
    resetSyncOverlays();
  };
}
