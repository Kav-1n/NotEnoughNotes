import type { PlatformBridge } from '@/platform';
import { announce } from '@/ui/a11y';
import { startLayoutObserver, startVisualViewportSync } from './layout';
import { type pwaStatus } from './pwaEvents';
import {
  createRouter,
  getRegisteredScreen,
  listRegisteredScreens,
  registerScreen,
  resetScreens,
  type Router,
  type ScreenKind,
  type ScreenRegistration,
} from './router';
import { resetSlots } from './slots';
import { resetStatusStore, resetToasts, statusStore } from './status';
import { bindThemeToDocument, themeStore } from './theme';

export interface ComposeInput {
  readonly bridge: PlatformBridge;
  readonly pwa?: typeof pwaStatus;
  readonly win?: Window;
  readonly allowGallery?: boolean;
  // Seam [B2w]: store?: LocalStore; device?: DeviceIdentity;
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
  // Seam [B2w]: readonly services: AppServices;
  dispose(): void;
}

/**
 * Application composition root (ARCH §5, U1 §12, A4x F11).
 * Async from day one; awaited once per page load in `src/main.tsx` outside React.
 * Steps 1–7 are typed seams filled by later tasks without breaking U1's contract.
 */
export async function compose(input: ComposeInput): Promise<Composition> {
  const win = input.win ?? window;
  const allowGallery = input.allowGallery ?? import.meta.env.MODE === 'e2e';
  const cleanups: (() => void)[] = [];

  // Bind layout width classes, visualViewport CSS variables, and theme/meta tags
  cleanups.push(startLayoutObserver(win));
  cleanups.push(startVisualViewportSync(win));
  cleanups.push(bindThemeToDocument(win.document));

  // Step 1 [B2w]: scheduler = createScheduler({ clock, frames })
  // Step 2 [B2w]: origins = createOriginRegistry(); docStore = createDocStore(...); blobStore = createBlobStore(...); nen-docs broadcast
  // Step 2b [B14]: idle = createIdleGate({ scheduler, docStore })
  // Step 3 [B1b]: actions = createActionRegistry() + ToolRegistry, PageBackgroundRegistry, ItemKindRegistry, StrokeFilterRegistry
  //               (engine & built-in tools stay out of compose so they load with the lazy editor chunk <= 200 KB Library budget)
  // Step 4 [B4..B10]: feature install(deps) descriptors passing origins & createWorker factories (thin lazy descriptors per A4x F11)
  // Step 5 [B12]: keymap (src/app/keyboard) bound to actions + closeTopOverlay
  // Step 6 [B11w, B8]: AuthProvider + SyncEngine (started only when signed in), sync slot fills, AudioService
  // Step 7 [B2w, B14]: open lib & prefs docs, build ModelContext & accessors, bind B14 update controller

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
  router.start();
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
  };

  await Promise.resolve();

  return {
    router,
    screens: screensFacade,
    announce,
    status: statusStore,
    theme: themeStore,
    dispose,
  };
}
