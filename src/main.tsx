import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from '@/app/App';
import { compose } from '@/app/compose';
import type { InstalledE2eHooks } from '@/app/e2eHooks';
import { pwaStatus } from '@/app/pwaEvents';
import {
  BootFailureScreen,
  classifyBootFailure,
  createBootLoadDeviceOptions,
  createBootProblemBuffer,
  handleBootBlocked,
  notifyServicesFirstRender,
  ServicesProvider,
} from '@/app/services'; // B2w
import type { ServicesE2eInstaller } from '@/app/services/e2e'; // B2w
import { Splash } from '@/app/splash';
import '@/design/tokens.css';
import '@/design/fonts.css';
import '@/design/global.css';
import { createPlatformBridge, type PlatformBridge } from '@/platform';
import { type DeviceInfo, loadDevice, type LocalStore, openLocalStore } from '@/storage'; // B2w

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

  const root = createRoot(rootElement);
  // Render cold-boot Splash immediately (no indicator before 400 ms; __nen.ready never resolves here)
  root.render(
    <StrictMode>
      <Splash />
    </StrictMode>,
  );

  let e2eHooks: InstalledE2eHooks | null = null;
  let servicesE2e: ServicesE2eInstaller | null = null; // B2w
  if (import.meta.env.MODE === 'e2e') {
    const { installE2eHooks } = await import('@/app/e2eHooks');
    e2eHooks = installE2eHooks(appVersion, import.meta.env.MODE);
    const { prepareServicesE2e } = await import('@/app/services/e2e'); // B2w
    servicesE2e = prepareServicesE2e(); // B2w
  }

  const problemBuffer = createBootProblemBuffer((problem) => {
    servicesE2e?.recordProblem(problem);
  }); // B2w
  let store: LocalStore | null = null; // B2w
  let device: DeviceInfo; // B2w

  try {
    // Boot step 1 [B2w]: open LocalStore (idb `notenoughnotes`) & bind onBlocked/onVersionChange -> anotherTab banner
    store = await openLocalStore({
      ...(servicesE2e?.indexedDB !== undefined ? { indexedDB: servicesE2e.indexedDB } : {}),
      onBlocked: () => {
        handleBootBlocked();
      },
      onProblem: problemBuffer.onProblem,
    }); // B2w

    // Boot step 2 [B11w]: await completeAuthRedirect(localStore) — purely local, BEFORE router starts

    // Boot steps 3–4 [B2w, B13]: load/create device id and HLC from meta (`loadSeed` absent until B13)
    device = await loadDevice(
      store,
      createBootLoadDeviceOptions({
        onProblem: problemBuffer.onProblem,
        // Seam [B13]: loadSeed
      }),
    ); // B2w
  } catch (error: unknown) {
    store?.close(); // B2w
    const reason = classifyBootFailure(error); // B2w
    root.render(
      <StrictMode>
        <BootFailureScreen
          reason={reason}
          onFirstRender={() => {
            e2eHooks?.resolveReady();
          }}
        />
      </StrictMode>,
    ); // B2w
    return; // B2w
  }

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
    store, // B2w
    device, // B2w
    bridge,
    pwa: pwaStatus,
    allowGallery: import.meta.env.MODE === 'e2e',
    onProblem: (problem) => {
      servicesE2e?.recordProblem(problem);
    }, // B2w
  });
  problemBuffer.attachConsumer((problem) => {
    if (problem.code === 'storage.full') {
      composition.status.getState().setStorageFull(true);
    }
  }); // B2w
  e2eHooks?.setComposition(composition);
  servicesE2e?.attachServices(composition.services); // B2w

  root.render(
    <StrictMode>
      <ServicesProvider services={composition.services}>
        <App
          boot={{
            store, // B2w
            device, // B2w
            bridge,
            pwa: pwaStatus,
            onFirstRender() {
              notifyServicesFirstRender(composition.services); // B2w
              e2eHooks?.resolveReady();
            },
          }}
          composition={composition}
        />
      </ServicesProvider>
    </StrictMode>,
  );
}

void boot();
