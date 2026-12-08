import { createEditorRegistries } from '@/engine/registries';
import { bindSearchResults, createSearchClient } from '@/features/search/boot'; // B10
import { bootTemplates } from '@/features/templates/boot'; // B4
import type { Clock } from '@/lib/clock'; // B2w
import type { IdFactory } from '@/lib/ids'; // B2w
import type { FrameSource } from '@/lib/scheduler'; // B2w
import type { PlatformBridge } from '@/platform';
import { type DeviceInfo, type DocBroadcast, loadDevice, type LocalStore } from '@/storage'; // B2w
import { announce } from '@/ui/a11y';
import { t } from '@/ui/strings';
import { dropHudLaunch, noteHudLaunch } from './editor/hud/launchFlag'; // B12
import { createLazyKeymap } from './keyboard/lazyKeymap'; // B12
import { startLayoutObserver, startVisualViewportSync } from './layout';
import { registerShortcutSheetAction } from './library/extensions'; // B12
import { bindUpdateController, createIdleGate } from './pwa'; // B14
import { pwaStatus as sharedPwaStatus, type pwaStatus } from './pwaEvents'; // B14
import {
  createRouter,
  getRegisteredScreen,
  listRegisteredScreens,
  preloadScreen,
  registerScreen,
  resetScreens,
  type Router,
  type ScreenKind,
  type ScreenRegistration,
} from './router';
import {
  type AppServices,
  type AppStorageProblem,
  beginAppServices,
  createBootLoadDeviceOptions,
  createFallbackMemoryLocalStore,
  type DeviceBroadcast,
} from './services'; // B2w
import { resetSlots } from './slots';
import { resetStatusStore, resetToasts, statusStore } from './status';
import { bindThemeToDocument, themeStore } from './theme';
import { LibraryCoverThumbnailFill } from './library/coverThumbnail'; // B4
import { registerThumbnailProvider } from './library/extensions'; // B4
import { registerLibraryTemplates } from './library/templates'; // B4
import { COVERS, readCover } from './library/covers'; // B10
import { registerLibrarySearchProvider } from './library/search'; // B10
import { bindRecognitionCard, createRecognitionClient } from '@/features/recognition/boot'; // B10
import { registerSlotFill } from './slots'; // B10

export interface ComposeInput {
  readonly bridge: PlatformBridge;
  readonly pwa?: typeof pwaStatus;
  readonly win?: Window;
  readonly allowGallery?: boolean;
  readonly store?: LocalStore; // B2w
  readonly device?: DeviceInfo; // B2w
  readonly clock?: Clock; // B2w
  readonly ids?: IdFactory; // B2w
  readonly frames?: FrameSource; // B2w
  readonly broadcast?: DocBroadcast; // B2w
  readonly deviceBroadcast?: DeviceBroadcast; // B2w
  readonly onProblem?: (problem: AppStorageProblem) => void; // B2w
}

export interface ScreenRegistryFacade {
  register(kind: ScreenKind, registration: ScreenRegistration): () => void;
  get(kind: ScreenKind): ReturnType<typeof getRegisteredScreen>;
  list(): readonly ScreenKind[];
}

export interface Composition {
  readonly router: Router;
  readonly screens: ScreenRegistryFacade;
  readonly announce: typeof announce;
  readonly status: typeof statusStore;
  readonly theme: typeof themeStore;
  readonly services: AppServices; // B2w
  dispose(): void;
}

/**
 * Application composition root (ARCH §5, U1 §12, B2w §2, A4x F11).
 * Async from day one; awaited once per page load in `src/main.tsx` outside React.
 */
export async function compose(input: ComposeInput): Promise<Composition> {
  const win = input.win ?? window;
  const allowGallery = input.allowGallery ?? import.meta.env.MODE === 'e2e';
  const cleanups: (() => void)[] = [];

  // Only shell unit tests may compose without an IndexedDB-backed store.
  const store =
    input.store ?? (import.meta.env.MODE === 'test' ? createFallbackMemoryLocalStore() : undefined); // B2w
  if (store === undefined) throw new Error('compose() requires a LocalStore.'); // B2w
  const device =
    input.device ??
    (await loadDevice(
      store,
      createBootLoadDeviceOptions({
        ...(input.clock !== undefined ? { clock: input.clock } : {}),
        ...(input.ids !== undefined ? { ids: input.ids } : {}),
      }),
    )); // B2w

  // Step 1 & Step 2 [B2w]: scheduler, origins, nen-docs broadcast, docStore, blobStore
  const servicesFoundation = beginAppServices({
    store,
    device,
    bridge: input.bridge,
    win,
    ...(input.clock !== undefined ? { clock: input.clock } : {}),
    ...(input.ids !== undefined ? { ids: input.ids } : {}),
    ...(input.frames !== undefined ? { frames: input.frames } : {}),
    ...(input.broadcast !== undefined ? { broadcast: input.broadcast } : {}),
    ...(input.deviceBroadcast !== undefined ? { deviceBroadcast: input.deviceBroadcast } : {}),
    ...(input.onProblem !== undefined ? { onProblem: input.onProblem } : {}),
  }); // B2w

  // Seam [B14]: right after step 2 — create shared idle gate (`idle = createIdleGate({ scheduler, docStore, win })`)
  const idle = createIdleGate({
    scheduler: servicesFoundation.scheduler,
    docStore: servicesFoundation.docStore,
    win,
  }); // B14
  servicesFoundation.attachIdle(idle); // B14
  // Step 3 [B1b]: editor registries and lazy route.
  const editor = createEditorRegistries();
  // Seam [B4..B10]: step 4 — feature install(deps) descriptors & servicesFoundation.blobPins.register(...)
  // region B6
  // endregion B6
  // region B7
  // endregion B7
  // region B8
  // endregion B8
  // Seam [B12]: step 5 — keymap (src/app/keyboard) bound to actions + closeTopOverlay
  noteHudLaunch(win.location); // B12: `?hud=1` before step 8's router normalizes the URL
  const keymap = createLazyKeymap({
    target: win,
    doc: win.document,
    load: async () => {
      const { installAppKeyboard } = await import('./keyboard/appKeyboard');
      return (platform) => installAppKeyboard(win, editor.actions, platform);
    },
  }); // B12: the matcher, app actions and `⌘/` overlay load once the page is idle after first paint
  servicesFoundation.attachKeymap(keymap, {
    firstRender: () => {
      keymap.loadWhenIdle();
    },
    ready: () => {
      // Runs once step 7 has built the services, so a failed boot leaves nothing behind.
      cleanups.push(
        registerShortcutSheetAction(() => {
          void keymap.whenLoaded().then((keyboard) => {
            keyboard?.openShortcuts();
          });
        }),
        dropHudLaunch,
      );
      if (import.meta.env.MODE === 'e2e') {
        let offHudHooks: (() => void) | null = null;
        let hudHooksDisposed = false;
        void import('./editor/hud/e2e').then(({ installHudHooks }) => {
          if (!hudHooksDisposed) offHudHooks = installHudHooks();
        });
        cleanups.push(() => {
          hudHooksDisposed = true;
          offHudHooks?.();
        });
      }
    },
  }); // B12

  // Step 7 [B2w]: open `lib` & `prefs` docs, build ModelContext & accessors, load DeviceSettings
  const servicesRuntime = await servicesFoundation.finishStep7(editor); // B2w
  const { services } = servicesRuntime; // B2w

  // region B4
  // Placed after step 7 because bootTemplates needs services.device, services.store,
  // services.docStore, services.blobStore, and services.model; blob GC cannot run until
  // after first render and scheduler.quiet().
  cleanups.push(
    bootTemplates({
      backgrounds: services.backgrounds,
      blobPins: services.blobPins,
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      model: services.model,
      device: services.device,
      scheduler: services.scheduler,
      clock: services.clock,
      ids: services.ids,
      bridge: services.bridge,
      createWorker: () =>
        new Worker(new URL('../workers/thumbs.ts', import.meta.url), { type: 'module' }),
      registerLibraryTemplates,
      registerThumbnailProvider: () => registerThumbnailProvider(LibraryCoverThumbnailFill),
    }),
  );
  // endregion B4
  // region B10
  // After step 7 (R1, the B4 precedent): the search client reads services.library, services.device and the store.
  // Only the boots are imported; the runtime, the worker connection and minisearch load with `import()`.
  const search = createSearchClient({
    docStore: services.docStore,
    store: services.store,
    model: services.model,
    library: services.library,
    session: services.session,
    scheduler: services.scheduler,
    clock: services.clock,
    createWorker: () =>
      new Worker(new URL('../workers/search.ts', import.meta.url), { type: 'module' }),
  });
  services.search = search;
  cleanups.push(() => {
    search.dispose();
    delete services.search;
  });
  // Handwriting recognition: without an installed model nothing loads; with one, the runtime loads at the first
  // `scheduler.quiet()`. Every model and ORT file comes from our origin's `BASE_URL` (B10 item 8, R5).
  const recognition = createRecognitionClient({
    device: services.device,
    scheduler: services.scheduler,
    clock: services.clock,
    createWorker: () =>
      new Worker(new URL('../workers/recognition.ts', import.meta.url), { type: 'module' }),
    baseUrl: new URL(import.meta.env.BASE_URL, win.location.href).href,
    online: () => win.navigator.onLine,
    caches: 'caches' in win ? win.caches : null,
    store: services.store,
    docStore: services.docStore,
    model: services.model,
    library: services.library,
    session: services.session,
    search,
    idle: services.idle,
  });
  services.recognition = recognition;
  cleanups.push(() => {
    recognition.dispose();
    delete services.recognition;
  });
  cleanups.push(
    registerLibrarySearchProvider(
      bindSearchResults({
        search,
        recognition,
        library: services.library,
        coverColor: (value) => {
          const cover = readCover(value);
          return cover.kind === 'palette' ? COVERS[cover.id].color : null;
        },
      }),
    ),
    registerSlotFill('settings.recognition', {
      id: 'b10.recognition',
      Component: bindRecognitionCard(recognition),
    }),
  );
  // endregion B10

  // Bind layout width classes, visualViewport CSS variables, and theme/meta tags
  cleanups.push(startLayoutObserver(win));
  cleanups.push(startVisualViewportSync(win));
  // region B13 theme
  // endregion B13 theme
  cleanups.push(bindThemeToDocument(win.document));

  // Seam [B14]: after step 7 — bind update controller to pwaStatus, idle, services.docStore, and statusStore
  cleanups.push(
    bindUpdateController({
      pwa: input.pwa ?? sharedPwaStatus,
      idle,
      docStore: services.docStore,
      status: statusStore,
      win,
    }),
  ); // B14
  // Seam [B8]: step 6 — AudioService
  // region B8 step6
  // endregion B8 step6
  // Seam [B11w]: step 6 — AuthProvider + SyncEngine, services.canCollect = createCanCollect(services.store), pushOnHide beside hidden flush, sync slot fills
  // region B13 onboarding
  // endregion B13 onboarding
  // B9
  cleanups.push(
    registerScreen('library', {
      load: () => import('@/app/library'),
      skipLink: { targetId: 'main-content', labelKey: 'a11y.skipToNotebooks' },
    }),
    services.storageActions.register('emptyTrash', async () => {
      const { emptyTrash } = await import('@/app/library/trash');
      await emptyTrash(services);
    }),
  );

  // Warm the Library chunk before first render so the root screen paints its heading and skip target at once.
  await preloadScreen('library');

  cleanups.push(
    registerScreen('editor', {
      load: () => import('@/app/editor'),
      skipLink: { targetId: 'nen-main', labelKey: 'a11y.skipToPage' },
    }),
  );
  // region B13 screen
  // endregion B13 screen

  // E2E-only UI-kit gallery screen registration (dead-code eliminated from production `dist/`).
  if (allowGallery && import.meta.env.MODE === 'e2e') {
    cleanups.push(
      registerScreen('gallery', {
        load: () => import('@/app/gallery/GalleryScreen'),
        skipLink: { targetId: 'nen-main', labelKey: 'a11y.skipToContent' },
      }),
    );
  }

  // Step 8 [U1]: build router from registered screens and start it (after boot step 2 completeAuthRedirect)
  const router = createRouter(win, { allowGallery });
  router.setFolderParentLookup((id) => {
    const folders = services.library.accessor.folders.list();
    const parent = folders.find((folder) => folder.id === id)?.parent;
    return folders.some((folder) => folder.id === parent) ? (parent ?? null) : null;
  }); // B9
  router.start();
  const initialRoute = router.current();
  if (
    initialRoute.kind === 'editor' &&
    services.library.accessor.notebooks.get(initialRoute.notebookId) === null
  ) {
    router.navigate({ kind: 'library' }, { replace: true });
    announce(t('editor.notFound'));
  }
  servicesRuntime.bindRouter(router); // B2w
  cleanups.push(() => {
    router.dispose();
  });

  const screensFacade: ScreenRegistryFacade = {
    register(kind, registration) {
      const unsub = registerScreen(kind, registration);
      cleanups.push(unsub);
      return unsub;
    },
    get: getRegisteredScreen,
    list: listRegisteredScreens,
  };

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (let i = cleanups.length - 1; i >= 0; i--) {
      cleanups[i]?.();
    }
    cleanups.length = 0;
    resetSlots();
    resetToasts();
    resetStatusStore();
    resetScreens();
    void services.dispose(); // B2w: called last
  };

  return {
    router,
    screens: screensFacade,
    announce,
    status: statusStore,
    theme: themeStore,
    services, // B2w
    dispose,
  };
}
