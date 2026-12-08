import { createEditorRegistries } from '@/engine/registries';
import {
  createAudioService,
  type AudioService,
  type AudioServiceDeps,
} from '@/features/audio/boot'; // B8
import { systemClock } from '@/lib/clock';
import { createIdFactory } from '@/lib/ids';
import { createFrameSource, createScheduler, type Scheduler } from '@/lib/scheduler';
import {
  createOriginRegistry,
  libraryOf,
  type ModelContext,
  type OriginRegistry,
  prefsOf,
} from '@/model';
import {
  type BlobStore,
  createBlobStore,
  createDocBroadcast,
  createDocStore,
  type CreateDocStoreOptions,
  type DocBroadcast,
  type DocStore,
  requestPersistence,
  type StorageProblem,
} from '@/storage';
import { t } from '@/ui/strings';
import type { Router } from '../router';
import { statusStore } from '../status';
import { type BlobPins, createBlobPins } from './blobPins';
import { createInertKeymap, type Keymap } from '../keyboard/lazyKeymap'; // B12
import { createIdleGate, type IdleGate } from '../pwa'; // B14
import { openDeviceSettings } from './device';
import { createSessionController } from './session';
import { wireStatusFeeds } from './statusFeeds';
import { createStorageActionsController } from './storageActions';
import type { AppServices, AppStorageProblem, CreateAppServicesOptions } from './types';

declare const __NEN_APP_VERSION__: string;

const DEFAULT_APP_VERSION = typeof __NEN_APP_VERSION__ === 'string' ? __NEN_APP_VERSION__ : '0.1.0';

const firstRenderHooks = new WeakMap<AppServices, () => void>();
const problemSinks = new WeakMap<AppServices, (problem: AppStorageProblem) => void>();

/** The `localStorage` shape DocStore's unload stash takes (named in `@/storage/docStore`). */
type UnloadStashStorage = NonNullable<NonNullable<CreateDocStoreOptions['unloadStash']>['storage']>;

/**
 * `win.localStorage` for the unload stash (ADR-0003 §11 invariant 11), or `null` when it is
 * missing or reading it throws (Safari private mode, blocked storage).
 */
function readUnloadStashStorage(win: unknown): UnloadStashStorage | null {
  try {
    const storage = (win as { readonly localStorage?: unknown } | undefined)?.localStorage;
    if (typeof storage !== 'object' || storage === null) {
      return null;
    }
    const s = storage as Record<string, unknown>;
    return typeof s.getItem === 'function' &&
      typeof s.setItem === 'function' &&
      typeof s.removeItem === 'function' &&
      typeof s.key === 'function'
      ? (storage as UnloadStashStorage)
      : null;
  } catch {
    return null;
  }
}

export function notifyServicesFirstRender(services: AppServices): void {
  firstRenderHooks.get(services)?.();
}

export function forwardProblemToServices(services: AppServices, problem: AppStorageProblem): void {
  problemSinks.get(services)?.(problem);
}

export interface AppServicesRuntime {
  readonly services: AppServices;
  bindRouter(router: Router): void;
  initAudio(extra: Pick<AudioServiceDeps, 'announce' | 'showToast' | 'requestBlob'>): AudioService; // B8
  onFirstRender(): void;
  recordProblem(problem: AppStorageProblem): void;
}

/** B12: the keymap's composition hooks (`attachKeymap`). */
export interface KeymapHooks {
  readonly ready?: (services: AppServices) => void;
  readonly firstRender?: () => void;
} // B12

export interface ServicesFoundation {
  readonly scheduler: Scheduler;
  readonly origins: OriginRegistry;
  readonly broadcast: DocBroadcast;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly model: ModelContext;
  readonly blobPins: BlobPins;
  /** B14: compose.ts creates the shared idle gate right after step 2 and hands it over before step 7. */
  attachIdle(idle: IdleGate): void; // B14
  /**
   * B12: compose.ts creates the keymap at step 5 and hands it over before step 7. `ready` runs once the services
   * exist and `firstRender` after the first render (the lazy keymap loads its matcher when the page is idle). The
   * services own the keymap and dispose it.
   */
  attachKeymap(keymap: Keymap, hooks?: KeymapHooks): void; // B12
  finishStep7(editor?: ReturnType<typeof createEditorRegistries>): Promise<AppServicesRuntime>;
}

/**
 * Stages composition steps 1 & 2 synchronously (`scheduler`, `origins`, `nen-docs` broadcast,
 * `docStore`, `blobStore`, `model`, `blobPins`), exposing `finishStep7()` to open `lib`/`prefs`
 * and load `DeviceSettings` so `compose.ts` seams between steps 2 and 7 sit in exact ARCH §5 order.
 */
export function beginAppServices(options: CreateAppServicesOptions): ServicesFoundation {
  const { store, device: deviceInfo, bridge } = options;
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? createIdFactory();
  const frames = options.frames ?? createFrameSource();
  const appVersion = options.appVersion ?? DEFAULT_APP_VERSION;
  const win = options.win ?? (typeof window !== 'undefined' ? window : undefined);

  let statusFeedsRef: ReturnType<typeof wireStatusFeeds> | null = null;
  const pendingEarlyProblems: AppStorageProblem[] = [];

  const emitProblem = (problem: AppStorageProblem): void => {
    options.onProblem?.(problem);
    if (statusFeedsRef !== null) {
      statusFeedsRef.handleProblem(problem);
    } else {
      pendingEarlyProblems.push(problem);
    }
  };

  const forwardStorageProblem = (problem: StorageProblem): void => {
    emitProblem(problem);
  };

  // Composition step 1 [B2w]: ink-first scheduler
  const scheduler = createScheduler({ clock, frames });

  // Composition step 2 [B2w]: origin registry, nen-docs broadcast, DocStore, and BlobStore
  const origins = createOriginRegistry();
  const broadcast =
    options.broadcast ??
    createDocBroadcast('nen-docs', {
      onProblem: forwardStorageProblem,
    });

  const docStore = createDocStore({
    store,
    scheduler,
    hlc: deviceInfo.hlc,
    clock,
    broadcast,
    origins,
    frames,
    onProblem: forwardStorageProblem,
    // Ruling 15: `pagehide` and hidden stash uncommitted ops; boot recovers every stash key.
    unloadStash: { storage: readUnloadStashStorage(win) },
  });

  const blobStore = createBlobStore({ store, clock });

  const model: ModelContext = {
    origins,
    hlc: deviceInfo.hlc,
    clock,
    ids,
    deviceId: deviceInfo.deviceId,
    isReadOnly: (id) => docStore.isReadOnly(id),
  };

  const blobPins = createBlobPins();
  const storageActionsController = createStorageActionsController();
  const sessionController = createSessionController();

  let attachedIdle: IdleGate | null = null; // B14
  let attachedKeymap: Keymap | null = null; // B12
  let keymapHooks: KeymapHooks | undefined; // B12

  return {
    scheduler,
    origins,
    broadcast,
    docStore,
    blobStore,
    model,
    blobPins,

    attachIdle(idle: IdleGate): void {
      attachedIdle = idle; // B14
    },

    attachKeymap(keymap: Keymap, hooks?: KeymapHooks): void {
      attachedKeymap = keymap; // B12
      keymapHooks = hooks; // B12
    },

    async finishStep7(editor = createEditorRegistries()): Promise<AppServicesRuntime> {
      // B14: services.idle (fallback only for callers that bypass compose(), e.g. unit tests)
      const idle = attachedIdle ?? createIdleGate({ scheduler, docStore });
      const keymap = attachedKeymap ?? createInertKeymap(); // B12: inert outside compose()
      // Composition step 7 [B2w]: open `lib` and `prefs` docs + load device-only settings before router starts
      const [libDoc, prefsDoc, deviceResult] = await (async () => {
        try {
          const [lib, prefs] = await Promise.all([docStore.open('lib'), docStore.open('prefs')]);
          const device = await openDeviceSettings({
            store,
            ...(options.deviceBroadcast !== undefined
              ? { broadcast: options.deviceBroadcast }
              : {}),
            onProblem: emitProblem,
          });
          return [lib, prefs, device] as const;
        } catch (error) {
          idle.dispose(); // B14: failed boot must not leave idle listeners attached
          keymap.dispose(); // B12: nor keymap listeners
          docStore.destroy();
          broadcast.close();
          throw error;
        }
      })();

      const libraryAccessor = libraryOf(libDoc, model);
      const prefsAccessor = prefsOf(prefsDoc, model);

      let disposed = false;
      let firstRenderStarted = false;
      const isStopped = (): boolean => disposed || store.closed;
      let disposePromise: Promise<void> | null = null;
      const startupAbort = new AbortController();

      const runExportNotebook = async (explicitId?: string): Promise<void> => {
        if (disposed) return;
        // Loaded on the first export: the module is not needed for the first paint (P1 slice B).
        const { exportNotebookFromMemory } = await import('./exportNotebook');
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- dispose() can run while the chunk loads
        if (disposed) return;
        await exportNotebookFromMemory(
          {
            docStore,
            blobStore,
            model,
            library: libraryAccessor,
            session: sessionController.session,
            bridge,
            clock,
            appVersion,
          },
          explicitId,
        );
      };

      const statusFeeds = wireStatusFeeds({
        docStore,
        library: libraryAccessor,
        session: sessionController.session,
        storageActions: storageActionsController,
        bridge,
        exportNotebook: () => runExportNotebook(),
        status: statusStore,
      });
      statusFeedsRef = statusFeeds;

      for (const early of pendingEarlyProblems) {
        statusFeeds.handleProblem(early);
      }
      pendingEarlyProblems.length = 0;

      // A pagehide is also forwarded as hidden by the web bridge. Suppress only that
      // forwarding, even if the browser runs microtasks between the event listeners.
      let dispatchingPageHide = false;
      const markPageHide = (): void => {
        dispatchingPageHide = true;
      };
      win?.addEventListener('pagehide', markPageHide, { capture: true });

      const flushDirectlyOnHide = (): void => {
        if (!isStopped()) {
          // B2 accepts overlapping flush requests and retries a stalled commit immediately.
          void docStore.flush();
          // WebKit drops an `ops` transaction still open at unload: copy what is not committed yet
          // to `localStorage` synchronously, after flush() drained the text buffers (ruling 15).
          docStore.stashUncommitted();
        }
      };

      const unsubVisibility = bridge.onVisibility((state) => {
        if (disposed) return;
        if (state === 'hidden') {
          if (!dispatchingPageHide) flushDirectlyOnHide();
        } else {
          void statusFeeds.checkStorageQuota();
        }
      });

      const onPageHide = (): void => {
        dispatchingPageHide = false;
        flushDirectlyOnHide();
      };
      win?.addEventListener('pagehide', onPageHide);

      // Flush queued ops on `versionchange` before setting `anotherTab` (B2w §1; <= 1 s budget in B2).
      const unsubVersionChange = store.onVersionChange(async () => {
        if (!disposed) {
          try {
            await docStore.flush();
          } catch {
            // Connection closing; proceed to anotherTab banner.
          }
          statusStore.getState().setAnotherTab(true);
        }
      });

      let audioService: AudioService | null = null;
      const makeAudio = (extra: Partial<AudioServiceDeps>): AudioService =>
        createAudioService({
          store,
          docStore,
          blobStore,
          model,
          library: libraryAccessor,
          device: deviceResult.device,
          bridge,
          scheduler,
          idle,
          clock,
          ids,
          ...extra,
        });
      const getAudioService = (): AudioService =>
        (audioService ??= makeAudio({ autoRecover: false })); // B8

      const dispose = (): Promise<void> => {
        if (disposePromise !== null) {
          return disposePromise;
        }
        disposed = true;
        startupAbort.abort();

        disposePromise = (async () => {
          // 1. Unsubscribe feeds and listeners
          if (audioService !== null) await audioService.dispose(); // B8
          statusFeeds.dispose();
          idle.dispose(); // B14
          keymap.dispose(); // B12
          unsubVisibility();
          win?.removeEventListener('pagehide', markPageHide, { capture: true });
          win?.removeEventListener('pagehide', onPageHide);
          unsubVersionChange();
          sessionController.dispose();
          storageActionsController.dispose();
          deviceResult.dispose();

          // 2. Await docStore.flush() (then release/destroy docStore timers cleanly)
          try {
            if (!store.closed) {
              await docStore.flush();
            }
          } catch {
            // Ignore flush error when closing an already-closed store.
          }
          docStore.release('lib');
          docStore.release('prefs');
          docStore.destroy();

          // 3. Close the broadcasts
          broadcast.close();
          deviceResult.broadcast.close();

          // 4. Close LocalStore
          store.close();
        })();

        return disposePromise;
      };

      const services: AppServices = {
        ...editor,
        bridge,
        store,
        deviceId: deviceInfo.deviceId,
        clock,
        ids,
        hlc: deviceInfo.hlc,
        scheduler,
        origins,
        docStore,
        blobStore,
        broadcast,
        model,
        library: {
          doc: libDoc,
          accessor: libraryAccessor,
        },
        prefs: {
          doc: prefsDoc,
          accessor: prefsAccessor,
        },
        device: deviceResult.device,
        session: sessionController.session,
        storageActions: storageActionsController.storageActions,
        blobPins,
        exportNotebook: runExportNotebook,
        get audio(): AudioService {
          return getAudioService();
        }, // B8
        idle, // B14
        keymap, // B12
        dispose,
      };

      const onFirstRender = (): void => {
        if (disposed || firstRenderStarted) {
          return;
        }
        firstRenderStarted = true;
        keymapHooks?.firstRender?.(); // B12

        // 1. Request storage persistence asynchronously after first render (SYNC-1, A4x F12)
        void requestPersistence({
          store,
          persist: () => bridge.persistStorage(),
          clock,
        }).catch(() => {
          /* ignore if store closes during startup */
        });

        // 2. Check initial storage quota estimate after first render (B2w §3)
        void statusFeeds.checkStorageQuota();

        // 3. After first `scheduler.quiet()`: run `reconcilePurges` then `runBlobGc` once per session.
        // Note: `scheduler` is intentionally omitted from `reconcilePurges` deps so `purgeLocal` does
        // not spawn a second unpinned background GC; the single `runBlobGc` below passes `pinned`.
        void (async () => {
          try {
            await scheduler.quiet(undefined, startupAbort.signal);
            if (isStopped()) return;

            // Ruling 15: purge and blob GC never run before every stashed op is in `ops`; after a
            // failed recovery they wait for the next start, when the recovery is retried.
            const recoveredAll = await docStore.recovered();
            if (isStopped() || !recoveredAll) return;

            // Loaded here, not statically: purge and blob GC stay out of the library entry (P1 slice B).
            // A rejected import runs and deletes nothing and ends in the catch below.
            const { reconcilePurges } = await import('@/storage/purge');
            if (isStopped()) return;

            await reconcilePurges(
              {
                store,
                docStore,
                model,
                ...(services.canCollect !== undefined ? { canCollect: services.canCollect } : {}),
              },
              {
                recoveredTitle: (title) => t('library.recoveredNotebookTitle', { title }),
              },
            );

            if (isStopped()) return;

            const { runBlobGc } = await import('@/storage/blobGc');
            if (isStopped()) return;

            // Read `services.canCollect` at run time (B11w assigns it in compose step 6; absent = B2 default).
            await runBlobGc({
              store,
              docs: docStore,
              scheduler,
              clock,
              pinned: () => blobPins.collect(),
              ...(services.canCollect !== undefined ? { canCollect: services.canCollect } : {}),
            });
          } catch {
            // Aborted on dispose or closed store; never log console.error for expected lifecycle stops.
          }
        })();
      };

      firstRenderHooks.set(services, onFirstRender);
      problemSinks.set(services, (problem) => {
        statusFeeds.handleProblem(problem);
      });
      keymapHooks?.ready?.(services); // B12

      return {
        services,
        bindRouter(router: Router): void {
          sessionController.bindRouter(router);
        },
        initAudio(extra): AudioService {
          const prev = audioService;
          audioService = makeAudio(extra);
          if (prev !== null) void prev.dispose();
          return audioService;
        }, // B8
        onFirstRender,
        recordProblem: emitProblem,
      };
    },
  };
}

/**
 * Builds `AppServices` (composition steps 1, 2, and 7; ARCH §5, B2w §2).
 */
export async function createAppServices(options: CreateAppServicesOptions): Promise<AppServices> {
  const runtime = await beginAppServices(options).finishStep7();
  return runtime.services;
}

export { createAppServicesWithRuntime };

async function createAppServicesWithRuntime(
  options: CreateAppServicesOptions,
): Promise<AppServicesRuntime> {
  return beginAppServices(options).finishStep7();
}
