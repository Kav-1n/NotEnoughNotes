import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from '@/app/App';
import { pwaStatus } from '@/app/pwaEvents';
import '@/design/tokens.css';
import '@/design/fonts.css';
import '@/design/global.css';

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

function ReadySignal({ onReady }: { readonly onReady: () => void }): null {
  useEffect(() => {
    onReady();
  }, [onReady]);
  return null;
}

async function boot(): Promise<void> {
  let resolveE2eReady: (() => void) | null = null;

  if (import.meta.env.MODE === 'e2e') {
    const { installE2eHooks } = await import('@/app/e2eHooks');
    const hooks = installE2eHooks(appVersion, import.meta.env.MODE);
    resolveE2eReady = hooks.resolveReady;
  }

  initServiceWorker();

  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Missing #root mount container in index.html.');
  }

  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      <App />
      {resolveE2eReady !== null ? <ReadySignal onReady={resolveE2eReady} /> : null}
    </StrictMode>,
  );
}

void boot();
