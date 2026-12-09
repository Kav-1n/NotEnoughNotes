import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import type { InstalledE2eHooks } from '@/app/e2eHooks';
import { pwaStatus } from '@/app/pwaEvents';
import { runAppBoot } from '@/app/services'; // B2w
import type { ServicesE2eInstaller } from '@/app/services/e2e'; // B2w
import { completeBootAuthRedirect, scrubBootAuthFragment } from '@/app/sync/bootRedirect'; // B11w; S1: scrub
import '@/design/tokens.css';
import '@/design/fonts.css';
import '@/design/global.css';
import { createPlatformBridge } from '@/platform';
import { openLocalStore } from '@/storage'; // B11w

declare const __NEN_APP_VERSION__: string;

const appVersion = typeof __NEN_APP_VERSION__ === 'string' ? __NEN_APP_VERSION__ : '0.1.0';

function initServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  // B14 boot step 6: runs before compose(); every callback only writes to `pwaStatus`, which buffers.
  pwaStatus.setHadControllerAtBoot(navigator.serviceWorker.controller !== null); // B14
  window.addEventListener('vite:preloadError', (event) => {
    // B14: never reload from here (no loop); online, the update controller shows the banner. T9a: offline, it is not
    // prevented, so the import rejects to its caller instead of resolving `undefined`.
    if (pwaStatus.notifyPreloadError()) event.preventDefault();
  });
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      pwaStatus.notifyNeedRefresh();
    },
    onOfflineReady() {
      pwaStatus.notifyOfflineReady();
    },
    onRegisteredSW(_swUrl, registration) {
      pwaStatus.setRegistration(registration ?? null); // B14
    },
    onNeedReload() {
      pwaStatus.notifyControllerChange(); // B14: initiator reloads once, other tabs show `anotherTab`
    },
  });
  pwaStatus.setUpdateHandler(updateSW);
  // B14: a sibling tab that never saw `waiting` gets no `onNeedReload` from vite-plugin-pwa, so listen directly.
  if (navigator.serviceWorker.controller !== null) {
    // B14
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      pwaStatus.notifyControllerChange(); // B14: idempotent with onNeedReload
    });
  }
  if (import.meta.env.MODE === 'e2e') {
    void import('@/app/pwa/e2e').then((m) => {
      m.installPwaE2eHook(pwaStatus);
    }); // B14
  }
}

/**
 * Application boot sequence (ARCH §5, U1 §13, B2w §1):
 * Renders Splash immediately, runs boot steps 1–7 outside React, then mounts `<App />`.
 */
async function boot(): Promise<void> {
  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Missing #root mount container in index.html.');
  }

  if (import.meta.env.VITE_NEN_SP1 === '1') {
    // B11w: SP1a check page; only builds made with VITE_NEN_SP1=1 contain it (check-dist enforces)
    const sp1 = await import('@/app/sync/sp1'); // B11w
    if (sp1.shouldRunSp1(window)) {
      // B11w
      await sp1.runSp1(rootElement); // B11w
      return; // B11w
    } // B11w
  } // B11w

  // S1 fix round 1: an OAuth fragment leaves the address bar before boot awaits or renders anything, so a store that
  // fails or never opens cannot leave the token in the URL; until boot step 2 it lives only in `bootHash`.
  let bootHash = scrubBootAuthFragment(); // S1

  let e2eHooks: InstalledE2eHooks | null = null;
  let servicesE2e: ServicesE2eInstaller | null = null; // B2w
  if (import.meta.env.MODE === 'e2e') {
    const { installE2eHooks } = await import('@/app/e2eHooks');
    e2eHooks = installE2eHooks(appVersion, import.meta.env.MODE);
    const { prepareServicesE2e } = await import('@/app/services/e2e'); // B2w
    servicesE2e = prepareServicesE2e(); // B2w
  }

  await runAppBoot({
    root: createRoot(rootElement),
    ...(servicesE2e?.indexedDB !== undefined ? { indexedDB: servicesE2e.indexedDB } : {}),
    allowGallery: import.meta.env.MODE === 'e2e',
    async openLocalStoreFn(opts) {
      const store = await openLocalStore(opts); // B11w: boot step 1
      const hash = bootHash; // S1: the fragment captured before boot awaited anything
      bootHash = ''; // S1: handed over once; no copy stays behind
      // B11w: boot step 2, before the device loads and the router starts; S1: completes the fragment scrubbed above
      await completeBootAuthRedirect(store, { location: { hash } }); // B11w, S1
      return store; // B11w
    }, // B11w
    async createPlatformBridgeFn() {
      const bridge = await createPlatformBridge();
      if (import.meta.env.MODE === 'e2e') {
        const { wrapBridgeForE2e } = await import('@/platform/testing');
        const wrapped = wrapBridgeForE2e(bridge);
        e2eHooks?.setBridge(wrapped);
        return wrapped;
      }
      return bridge;
    },
    initServiceWorkerFn: initServiceWorker,
    onProblem: (problem) => servicesE2e?.recordProblem(problem),
    onComposed(composition) {
      e2eHooks?.setComposition(composition);
      servicesE2e?.attachServices(composition.services);
    },
    onReady: () => e2eHooks?.resolveReady(),
  });
}

void boot();
