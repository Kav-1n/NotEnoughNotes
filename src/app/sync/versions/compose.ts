import type { AppServices } from '@/app/services';
import { attachDriveVersionsHost, createDriveVersionsReader } from '@/sync';
import { parseDeviceFamily, readAppVersion, UNKNOWN_DEVICE, type UserAgentFacts } from '../device';
import type { SyncComposition } from '../lazy';
import { browserSyncPlatform, type SyncPlatform } from '../platform';
import { installVersions, type VersionsInstall } from './install';

/** The `ComposeSyncOptions` fields B11v reads (declared here, so this module never imports `../compose`). */
export interface ComposeVersionsOptions {
  /** Defaults to `browserSyncPlatform(window)`, read only when sync is composed. */
  readonly platform?: SyncPlatform;
  readonly appVersion?: string;
}

function userAgentFacts(platform: SyncPlatform | undefined): UserAgentFacts | null {
  if (platform !== undefined) {
    return platform.userAgent;
  }
  if (typeof navigator === 'undefined') {
    return null;
  }
  return { userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints };
}

/**
 * Step 6's B11v part (B11v Deliverables 1 to 4), after B11w's: local versions, version history, the library backup
 * and the importer in every build (D1); with sync composed, also the Drive section, Drive restores and the engine's
 * daily-manifest host. Returns the composition with a `dispose` that removes B11v first. A failure here never fails
 * boot: it records `app.versionsUnavailable` and the app runs without B11v.
 */
export async function composeVersions(
  services: AppServices,
  composition: SyncComposition,
  options: ComposeVersionsOptions = {},
): Promise<SyncComposition> {
  const record = (code: string): void => {
    composition.diagnostics.record('app', code);
  };
  let install: VersionsInstall;
  try {
    const facts = userAgentFacts(options.platform);
    install = installVersions({
      services,
      appVersion: options.appVersion ?? readAppVersion(),
      deviceName: (facts === null ? UNKNOWN_DEVICE : parseDeviceFamily(facts)).name,
      onDiagnostic: record,
    });
  } catch {
    record('app.versionsUnavailable');
    return composition;
  }

  const lifetime = new AbortController();
  const cleanups: (() => void)[] = [];
  const { auth, sync } = composition;
  if (auth !== null && sync !== null) {
    const platform = options.platform ?? browserSyncPlatform(window);
    cleanups.push(
      attachDriveVersionsHost(services.store, { isIdle: () => services.idle.isIdle() }),
    );
    const reader = createDriveVersionsReader({
      fetch: platform.fetch,
      getAccessToken: () => auth.getAccessToken(),
      clock: services.clock,
      timers: platform.timers,
      random: platform.random,
      // As the engine's own client (E4): no Drive request starts during Pencil contact.
      gate: (signal) => services.scheduler.quiet(undefined, signal ?? lifetime.signal),
    });
    cleanups.push(
      install.attachDrive({
        reader,
        fetchBlob: async (sha256) => {
          try {
            await sync.engine.requestBlob(sha256, 'soon');
            return await services.blobStore.has(sha256);
          } catch {
            return false;
          }
        },
      }),
    );
    if (import.meta.env.MODE === 'e2e') {
      // E2E builds only (a literal import, absent from dist/): B11v's members of `window.__nen.sync`.
      try {
        const e2e = await import('./e2e');
        cleanups.push(e2e.installVersionsE2e({ services, local: install.local, sync }));
      } catch {
        record('app.versionsE2eUnavailable');
      }
    }
  }

  let disposing: Promise<void> | null = null;
  return {
    ...composition,
    dispose: () => {
      disposing ??= (async () => {
        for (const cleanup of cleanups.splice(0).reverse()) {
          cleanup();
        }
        lifetime.abort();
        install.dispose();
        await composition.dispose();
      })();
      return disposing;
    },
  };
}
