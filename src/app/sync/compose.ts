import type { AppServices } from '@/app/services';
import type { PlatformBridge } from '@/platform';
import { createCanCollect, createSyncEngine, type SyncHandle } from '@/sync';
import {
  createActivityTracker,
  createRenewalScheduler,
  createWebTokenAuth,
  type AuthRedirectResult,
  type RenewalWork,
  type WebTokenAuth,
} from '@/sync/auth';
import { t as translate } from '@/ui/strings';
import { takeBootRedirectResult } from './bootRedirect';
import { parseDeviceFamily, readAppVersion } from './device';
import {
  createSyncDiagnostics,
  type SyncDiagnosticEntry,
  type SyncDiagnostics,
} from './diagnostics';
import type { SyncE2eHookDeps, SyncEventLog } from './e2eHooks';
import { createEditorActivity } from './editorActivity';
import { readGoogleClientId, readRedirectUri } from './env';
import { createSyncEventHandler } from './events';
import type { SyncComposition } from './lazy';
import { createBeforeLeave } from './leave';
import { browserSyncPlatform, type SyncPlatform } from './platform';
import { bindPushOnHide } from './pushOnHide';
import { createSyncSession } from './session';
import { createOnlineSource, createVisibilitySource } from './sources';
import { installSyncUi, type SyncLibrarySeams } from './ui/install';
import { composeVersions } from './versions/compose'; // B11v

/**
 * Composition step 6 (ARCH §5; B11w Deliverable 4): fills the B11w block of `AppServices`. Always
 * `services.canCollect = createCanCollect(services.store)`, so B2w's GC never collects a blob sync still needs. With a
 * Google client id and Web Locks it also creates the sign-in provider, the engine and their wiring, and assigns
 * `services.auth` and `services.sync`; without either the app stays local-only and shows no sign-in entry.
 * The app loads this module lazily (`./lazy`), so the engine stays out of the initial chunk.
 */

export interface ComposeSyncOptions {
  /** Defaults to `services.bridge`. */
  readonly bridge?: PlatformBridge;
  readonly t?: typeof translate;
  /** Browser facilities; defaults to `browserSyncPlatform(window)`, read only when a client id exists. */
  readonly platform?: SyncPlatform;
  /** `null` keeps the app local-only; defaults to `readGoogleClientId()`. */
  readonly clientId?: string | null;
  /** Defaults to `readRedirectUri()` (origin plus base). */
  readonly redirectUri?: string;
  /** Boot step 2's result; defaults to `takeBootRedirectResult()`. */
  readonly redirectResult?: AuthRedirectResult | undefined;
  readonly appVersion?: string;
  readonly onDiagnostic?: (entry: SyncDiagnosticEntry) => void;
  /** Upper bound on the wait for the stored sign-in state before the first render. */
  readonly readyWaitMs?: number;
  /** Registers the sync UI (slot fills, overlays, B9's feeds); defaults to `true`. Engine-only tests pass `false`. */
  readonly installUi?: boolean;
  /** B9's seams for the sync UI; defaults to the library chunk's own exports (`import('@/app/library')`). */
  readonly librarySeams?: () => Promise<SyncLibrarySeams>;
}

/**
 * The first render waits at most this long for the stored sign-in state (one IndexedDB read), so a signed-in device
 * never flashes "Turn on sync" and a stuck read never holds boot.
 */
export const AUTH_READY_WAIT_MS = 1000;

const NO_WORK: RenewalWork = { pendingChanges: 0, pendingFiles: 0, lastSyncAt: null };

/**
 * B9's seams come from the library chunk itself (B11w-fix ruling 1). Compose preloads that chunk before every first
 * render anyway, and a static import of its seam modules would split them into a chunk shared with this one, which
 * the library entry would then load as one more initial file.
 */
const loadLibrarySeams = (): Promise<SyncLibrarySeams> => import('@/app/library');

/** E2E builds only: the `window.__nen.sync` hook and its event log (`./e2eHooks`). */
interface SyncE2e {
  readonly events: SyncEventLog;
  readonly install: (deps: SyncE2eHookDeps) => () => void;
}

function localOnly(diagnostics: SyncDiagnostics): SyncComposition {
  return {
    auth: null,
    sync: null,
    diagnostics,
    bindPushOnHide: () => () => undefined,
    dispose: () => Promise.resolve(),
  };
}

function waitAtMost(
  promise: Promise<void>,
  ms: number,
  timers: SyncPlatform['timers'],
): Promise<void> {
  return new Promise<void>((resolve) => {
    const handle = timers.setTimeout(resolve, ms);
    const done = (): void => {
      timers.clearTimeout(handle);
      resolve();
    };
    promise.then(done, done);
  });
}

async function composeSyncCore(
  services: AppServices,
  options: ComposeSyncOptions,
): Promise<SyncComposition> {
  services.canCollect = createCanCollect(services.store);
  const diagnostics = createSyncDiagnostics({
    now: () => services.clock.now(),
    onEntry: options.onDiagnostic,
  });
  const clientId = options.clientId !== undefined ? options.clientId : readGoogleClientId();
  if (clientId === null) {
    return localOnly(diagnostics);
  }
  const platform = options.platform ?? browserSyncPlatform(window);
  const locks = platform.locks;
  if (locks === null) {
    // The engine elects its leader through Web Locks (`nen-sync`); without them two tabs could both push.
    diagnostics.record('app', 'app.noWebLocks');
    return localOnly(diagnostics);
  }

  let e2e: SyncE2e | null = null;
  if (import.meta.env.MODE === 'e2e') {
    // Loaded before the engine exists, so the hook's log sees every event; absent from dist/.
    const hooks = await import('./e2eHooks');
    e2e = { events: hooks.createSyncEventLog(), install: hooks.installSyncE2eHook };
  }
  const e2eEvents = e2e?.events ?? null;

  const t = options.t ?? translate;
  const bridge = options.bridge ?? services.bridge;
  const { clock } = services;
  const visibility = createVisibilitySource(bridge, platform.initiallyVisible);
  const online = createOnlineSource(bridge, platform.initiallyOnline);
  const activity = createActivityTracker({ clock, idle: services.idle, visibility });

  let handle: SyncHandle | null = null;
  const work = (): RenewalWork => handle?.engine.status() ?? NO_WORK;
  const redirectResult =
    'redirectResult' in options ? options.redirectResult : takeBootRedirectResult();

  const auth: WebTokenAuth = createWebTokenAuth({
    store: services.store,
    fetch: platform.fetch,
    clock,
    timers: platform.timers,
    randomBytes: platform.randomBytes,
    docStore: services.docStore,
    nav: platform.nav,
    clientId,
    redirectUri: options.redirectUri ?? readRedirectUri(),
    online,
    visibility,
    idle: services.idle,
    work,
    beforeLeave: createBeforeLeave(services.device),
    activity,
    redirectResult,
    onDiagnostic: (id) => {
      diagnostics.record('auth', id);
    },
  });

  const editorActivity = createEditorActivity({
    clock,
    scheduler: services.scheduler,
    docStore: services.docStore,
    session: services.session,
  });
  const handleEvent = createSyncEventHandler({
    library: () => services.library.accessor,
    // Loaded on tap from the library chunk's own exports (B11w-fix ruling 1), as the seams are, so this chunk never
    // pulls B9's restore out of `library`. A failed load rejects, and the handler records `app.restoreFailed` as it
    // does for a failed restore.
    restore: async (notebookId) => {
      const { restoreTrashedNotebook } = await import('@/app/library');
      await restoreTrashedNotebook(services, notebookId);
    },
    untitled: t('library.untitled'),
    onDiagnostic: (code) => {
      diagnostics.record('app', code);
    },
  });
  const channel = platform.openStatusChannel();
  const sync = createSyncEngine({
    store: services.store,
    docStore: services.docStore,
    blobStore: services.blobStore,
    library: () => services.library.accessor,
    model: services.model,
    hlc: services.hlc,
    ids: services.ids,
    deviceId: services.deviceId,
    auth,
    fetch: platform.fetch,
    online,
    clock,
    timers: platform.timers,
    random: platform.random,
    scheduler: services.scheduler,
    locks,
    visibility,
    statusChannel: channel,
    editorActivity: editorActivity.read,
    device: {
      ...parseDeviceFamily(platform.userAgent),
      appVersion: options.appVersion ?? readAppVersion(),
    },
    titles: {
      recovered: (title) => t('library.recoveredNotebookTitle', { title }),
      orphan: () => t('library.recoveredOrphanTitle'),
    },
    onEvent: (event) => {
      e2eEvents?.record(event);
      handleEvent(event);
    },
    onDiagnostic: (code, detail) => {
      diagnostics.record('engine', code, detail);
    },
  });
  handle = sync;
  const { engine } = sync;

  const renewal = createRenewalScheduler({
    clock,
    timers: platform.timers,
    online,
    activity,
    auth,
    work,
    subscribeWork: (listener) => engine.subscribe(listener),
    onDiagnostic: (id) => {
      diagnostics.record('renewal', id);
    },
  });
  const session = createSyncSession({
    auth,
    engine,
    onDiagnostic: (code) => {
      diagnostics.record('app', code);
    },
  });

  services.auth = auth;
  services.sync = sync;
  const uninstallE2e =
    e2e === null
      ? null
      : e2e.install({
          auth,
          sync,
          store: services.store,
          now: () => clock.now(),
          events: e2e.events,
          diagnostics,
        });

  let unbindPushOnHide: (() => void) | null = null;
  const unbindPush = (): void => {
    unbindPushOnHide?.();
    unbindPushOnHide = null;
  };
  let disposing: Promise<void> | null = null;
  let uninstallUi: (() => void) | null = null;
  // Read through a function: control-flow narrowing would keep `disposing` at its initial `null` after the await.
  const disposed = (): boolean => disposing !== null;

  const dispose = (): Promise<void> => {
    disposing ??= (async () => {
      uninstallE2e?.();
      uninstallUi?.();
      uninstallUi = null;
      unbindPush();
      renewal.dispose();
      session.dispose();
      editorActivity.dispose();
      // ADR-0004 §15: stop the engine, close the channel, then dispose the handle.
      try {
        await engine.stop();
      } catch {
        diagnostics.record('app', 'app.stopFailed');
      }
      channel.close();
      try {
        await sync.dispose();
      } catch {
        diagnostics.record('app', 'app.disposeFailed');
      }
      auth.dispose();
      activity.dispose();
      visibility.dispose();
      online.dispose();
      if (services.sync === sync) {
        delete services.sync;
      }
      if (services.auth === auth) {
        delete services.auth;
      }
    })();
    return disposing;
  };

  // The library chunk loads beside the ready wait; a failed load leaves B9's seams empty (the library cannot render).
  const library =
    options.installUi === false
      ? null
      : (options.librarySeams ?? loadLibrarySeams)().catch(() => {
          diagnostics.record('app', 'app.libraryUnavailable');
          return null;
        });
  await waitAtMost(auth.whenReady(), options.readyWaitMs ?? AUTH_READY_WAIT_MS, platform.timers);
  if (library !== null) {
    const seams = await library;
    if (!disposed()) {
      uninstallUi = installSyncUi({
        auth,
        sync,
        online,
        services,
        library: seams,
        record: (code) => {
          diagnostics.record('app', code);
        },
        redirectResult,
      });
    }
  }

  return {
    auth,
    sync,
    diagnostics,
    bindPushOnHide: () => {
      unbindPush();
      if (disposing !== null) {
        return () => undefined;
      }
      unbindPushOnHide = bindPushOnHide({
        bridge,
        sync,
        onResult: (result) => {
          diagnostics.record('app', `app.pushOnHide.${result}`);
        },
      });
      return unbindPush;
    },
    dispose,
  };
}

// B11v: step 6 then installs versions and backups (B11v Deliverables 1 to 4), in local-only builds too (D1).
// Engine-only callers (`installUi: false`) get no B11v either.
export async function composeSync(
  services: AppServices,
  options: ComposeSyncOptions = {},
): Promise<SyncComposition> {
  const composition = await composeSyncCore(services, options);
  return options.installUi === false
    ? composition
    : composeVersions(services, composition, options);
}
// End B11v.
