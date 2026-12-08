import { StrictMode, type ReactNode } from 'react';
import { systemClock, type Clock } from '@/lib/clock';
import { createIdFactory, type IdFactory } from '@/lib/ids';
import { createPlatformBridge, type PlatformBridge } from '@/platform';
import {
  type DeviceInfo,
  loadDevice,
  type LoadDeviceOptions,
  type LocalStore,
  openLocalStore,
  type OpenLocalStoreOptions,
  type StorageProblem,
} from '@/storage';
import { App } from '../App';
import { compose, type ComposeInput, type Composition } from '../compose';
import { pwaStatus } from '../pwaEvents';
import { Splash } from '../splash';
import { statusStore } from '../status';
import { BootFailureScreen, type BootFailureReason } from './BootFailureScreen';
import { ServicesProvider } from './context';
import { forwardProblemToServices, notifyServicesFirstRender } from './createAppServices';
import type { AppStorageProblem } from './types';

function readErrorName(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = (error as { readonly name?: unknown }).name;
    if (typeof name === 'string') {
      return name;
    }
  }
  return '';
}

/**
 * Maps a non-retryable storage boot error (step 1 or step 3) to the terminal failure screen variant.
 * `VersionError` maps to `'anotherTab'`; `StorageUnavailableError`, `SecurityError`, and any other
 * terminal rejection map to `'storageUnavailable'` (B2w §1).
 */
export function classifyBootFailure(error: unknown): BootFailureReason {
  return readErrorName(error) === 'VersionError' ? 'anotherTab' : 'storageUnavailable';
}

export interface BootProblemBuffer {
  readonly onProblem: (problem: AppStorageProblem) => void;
  attachConsumer(consumer: (problem: AppStorageProblem) => void): void;
  readonly recorded: readonly AppStorageProblem[];
}

export function createBootProblemBuffer(
  externalListener?: (problem: AppStorageProblem) => void,
): BootProblemBuffer {
  const recorded: AppStorageProblem[] = [];
  const pendingForConsumer: AppStorageProblem[] = [];
  let consumer: ((problem: AppStorageProblem) => void) | null = null;

  return {
    recorded,
    onProblem(problem: AppStorageProblem): void {
      recorded.push(problem);
      externalListener?.(problem);
      if (consumer !== null) {
        consumer(problem);
      } else {
        pendingForConsumer.push(problem);
      }
    },
    attachConsumer(nextConsumer: (problem: AppStorageProblem) => void): void {
      consumer = nextConsumer;
      for (const item of pendingForConsumer) {
        nextConsumer(item);
      }
      pendingForConsumer.length = 0;
    },
  };
}

export function handleBootBlocked(onReload?: () => void): void {
  if (onReload !== undefined) {
    statusStore.getState().setHandlers({ onReload });
  }
  statusStore.getState().setAnotherTab(true);
}

export function createBootLoadDeviceOptions(options?: {
  readonly clock?: Clock;
  readonly ids?: IdFactory;
  readonly onProblem?: (problem: StorageProblem) => void;
}): LoadDeviceOptions {
  return {
    clock: options?.clock ?? systemClock,
    ids: options?.ids ?? createIdFactory(),
    ...(import.meta.env.MODE === 'e2e' &&
    (globalThis as unknown as { readonly __nenSkipFirstRun?: unknown }).__nenSkipFirstRun === true
      ? {}
      : { loadSeed: () => import('@/app/onboarding/welcomeSeed').then((m) => m.default()) }), // B13
    ...(options?.onProblem !== undefined ? { onProblem: options.onProblem } : {}),
  };
}

export interface RootRenderer {
  render(children: ReactNode): void;
}

export interface RunAppBootOptions {
  readonly root: RootRenderer;
  readonly indexedDB?: IDBFactory;
  readonly clock?: Clock;
  readonly ids?: IdFactory;
  readonly openLocalStoreFn?: (opts?: OpenLocalStoreOptions) => Promise<LocalStore>;
  readonly loadDeviceFn?: (store: LocalStore, opts: LoadDeviceOptions) => Promise<DeviceInfo>;
  readonly createPlatformBridgeFn?: () => Promise<PlatformBridge>;
  readonly initServiceWorkerFn?: () => void;
  readonly composeFn?: (input: ComposeInput) => Promise<Composition>;
  readonly onReload?: () => void;
  readonly onProblem?: (problem: AppStorageProblem) => void;
  readonly onReady?: () => void;
  readonly onComposed?: (composition: Composition) => void;
  readonly allowGallery?: boolean;
}

export type RunAppBootResult =
  | {
      readonly ok: true;
      readonly store: LocalStore;
      readonly device: DeviceInfo;
      readonly bridge: PlatformBridge;
      readonly composition: Composition;
    }
  | {
      readonly ok: false;
      readonly reason: BootFailureReason;
      readonly error: unknown;
    };

/**
 * Testable boot runner executing ARCH §5 steps 1, 3–4, 5, 6, and 7 in strict order while rendering
 * cold-boot `<Splash />` first and replacing it with `<BootFailureScreen />` on non-retryable failure.
 */
export async function runAppBoot(options: RunAppBootOptions): Promise<RunAppBootResult> {
  const openStore = options.openLocalStoreFn ?? openLocalStore;
  const loadDev = options.loadDeviceFn ?? loadDevice;
  const makeBridge = options.createPlatformBridgeFn ?? createPlatformBridge;
  const runCompose = options.composeFn ?? compose;

  // Render cold-boot Splash immediately (no indicator before 400 ms; ready never resolves here).
  options.root.render(
    <StrictMode>
      <Splash />
    </StrictMode>,
  );

  const problemBuffer = createBootProblemBuffer(options.onProblem);
  let store: LocalStore | null = null;
  let composition: Composition | undefined;
  let openingStorage = true;

  try {
    // Boot step 1 [B2w]: open LocalStore
    store = await openStore({
      ...(options.indexedDB !== undefined ? { indexedDB: options.indexedDB } : {}),
      onBlocked: () => {
        handleBootBlocked(options.onReload);
      },
      onProblem: problemBuffer.onProblem,
    });

    // Boot step 2 [B11w]: complete the local auth redirect before the router starts.

    // Boot steps 3–4 [B2w, B13]: load/create device id, HLC, and clean-first-run Welcome seed
    const device = await loadDev(
      store,
      createBootLoadDeviceOptions({
        ...(options.clock !== undefined ? { clock: options.clock } : {}),
        ...(options.ids !== undefined ? { ids: options.ids } : {}),
        onProblem: problemBuffer.onProblem,
      }),
    );
    openingStorage = false;

    // Boot step 5 [U1]: platform bridge
    const bridge = await makeBridge();

    // Boot step 6 [B0, B14]: service worker registration
    options.initServiceWorkerFn?.();

    // Boot step 7 [U1, B2w]: await compose() once per page load outside React, then mount <App />
    const appComposition = await runCompose({
      store,
      device,
      bridge,
      pwa: pwaStatus,
      ...(options.allowGallery !== undefined ? { allowGallery: options.allowGallery } : {}),
      ...(options.clock !== undefined ? { clock: options.clock } : {}),
      ...(options.ids !== undefined ? { ids: options.ids } : {}),
      ...(options.onProblem !== undefined ? { onProblem: options.onProblem } : {}),
    });

    composition = appComposition;
    if (options.onReload !== undefined) {
      statusStore.getState().setHandlers({ onReload: options.onReload });
    }
    problemBuffer.attachConsumer((problem) => {
      forwardProblemToServices(appComposition.services, problem);
    });

    options.onComposed?.(appComposition);

    options.root.render(
      <StrictMode>
        <ServicesProvider services={appComposition.services}>
          <App
            boot={{
              store,
              device,
              bridge,
              pwa: pwaStatus,
              onFirstRender() {
                notifyServicesFirstRender(appComposition.services);
                options.onReady?.();
              },
            }}
            composition={appComposition}
          />
        </ServicesProvider>
      </StrictMode>,
    );

    return {
      ok: true,
      store,
      device,
      bridge,
      composition: appComposition,
    };
  } catch (error: unknown) {
    composition?.dispose();
    store?.close();
    const reason = openingStorage ? classifyBootFailure(error) : 'storageUnavailable';
    options.root.render(
      <StrictMode>
        <BootFailureScreen
          reason={reason}
          {...(options.onReload !== undefined ? { onReload: options.onReload } : {})}
          {...(options.onReady !== undefined ? { onFirstRender: options.onReady } : {})}
        />
      </StrictMode>,
    );
    return { ok: false, reason, error };
  }
}
