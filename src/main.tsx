import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import type { InstalledE2eHooks } from '@/app/e2eHooks';
import { pwaStatus } from '@/app/pwaEvents';
import { runAppBoot } from '@/app/services'; // B2w
import type { ServicesE2eInstaller } from '@/app/services/e2e'; // B2w
import '@/design/tokens.css';
import '@/design/fonts.css';
import '@/design/global.css';
import { createPlatformBridge } from '@/platform';

declare const __NEN_APP_VERSION__: string;

const appVersion = typeof __NEN_APP_VERSION__ === 'string' ? __NEN_APP_VERSION__ : '0.1.0';

function initServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      pwaStatus.notifyNeedRefresh();
    },
    onOfflineReady() {
      pwaStatus.notifyOfflineReady();
    },
  });
  pwaStatus.setUpdateHandler(updateSW);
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
