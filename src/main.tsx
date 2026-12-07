import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from '@/app/App';
import { compose } from '@/app/compose';
import type { InstalledE2eHooks } from '@/app/e2eHooks';
import { pwaStatus } from '@/app/pwaEvents';
import { Splash } from '@/app/splash';
import '@/design/tokens.css';
import '@/design/fonts.css';
import '@/design/global.css';
import { createPlatformBridge, type PlatformBridge } from '@/platform';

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
 * Application boot sequence (ARCH §5, U1 §13):
 * Renders Splash immediately, runs boot steps 1–7 outside React, then mounts `<App />`.
 */
async function boot(): Promise<void> {
  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Missing #root mount container in index.html.');
  }

  const root = createRoot(rootElement);
  // Render cold-boot Splash immediately (no indicator before 400 ms; __nen.ready never resolves here)
  root.render(
    <StrictMode>
      <Splash />
    </StrictMode>,
  );

  let e2eHooks: InstalledE2eHooks | null = null;
  if (import.meta.env.MODE === 'e2e') {
    const { installE2eHooks } = await import('@/app/e2eHooks');
    e2eHooks = installE2eHooks(appVersion, import.meta.env.MODE);
  }

  // Boot step 1 [B2w]: open LocalStore (idb `notenoughnotes`) & bind onVersionChange -> anotherTab banner
  // Boot step 2 [B11w]: await completeAuthRedirect(localStore) — purely local, BEFORE router starts
  // Boot step 3 [B2w]: load/create device id and HLC from meta
  // Boot step 4 [B2w, B13]: on first run apply frozen Welcome seed (origin `seed`)

  // Boot step 5 [U1, B15]: platform bridge (wrapped with E2E emitters in e2e builds only)
  let bridge: PlatformBridge = await createPlatformBridge();
  if (import.meta.env.MODE === 'e2e') {
    const { wrapBridgeForE2e } = await import('@/platform/testing');
    const wrapped = wrapBridgeForE2e(bridge);
    bridge = wrapped;
    e2eHooks?.setBridge(wrapped);
  }

  // Boot step 6 [B0, later B14]: register service worker
  initServiceWorker();

  // Boot step 7 [U1, B2w]: await compose() once per page load outside React, then mount <App />
  const composition = await compose({
    bridge,
    pwa: pwaStatus,
    allowGallery: import.meta.env.MODE === 'e2e',
  });
  e2eHooks?.setComposition(composition);

  root.render(
    <StrictMode>
      {/* Seam [B2w]: wrap <App /> in <ServicesProvider services={composition.services}> */}
      <App
        boot={{
          bridge,
          pwa: pwaStatus,
          onFirstRender() {
            // Seam [B2w]: requestPersistence(bridge.persistStorage) after first render (A4x F12)
            e2eHooks?.resolveReady();
          },
        }}
        composition={composition}
      />
    </StrictMode>,
  );
}

void boot();
