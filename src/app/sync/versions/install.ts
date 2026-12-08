import type { registerLibraryImportAction } from '@/app/library';
import type { AppServices } from '@/app/services';
import { registerSlotFill } from '@/app/slots';
import { createLocalVersions, type LocalVersionsManager } from '@/sync';
import { backupExportEntry, versionHistoryEntry } from '../extensions';
import {
  openVersionHistory,
  pickBackupFile,
  resetVersionsState,
  versionsRuntime,
  type VersionsDrive,
} from './state';
import { VersionsOverlay } from './VersionsOverlay';

/** The Library's import action type (not exported by name from `@/app/library`). */
type LibraryAction = Parameters<typeof registerLibraryImportAction>[1];

/** What B11v needs from the library chunk. */
export interface VersionsLibrarySeams {
  readonly registerLibraryImportAction: typeof registerLibraryImportAction;
}

export interface InstallVersionsOptions {
  readonly services: AppServices;
  readonly appVersion: string;
  /** Rows show it ("iPad", "Mac"); local versions record it. */
  readonly deviceName: string;
  /** Real failures only (a skipped version is not one). */
  readonly onDiagnostic?: (code: string) => void;
  /**
   * The library chunk's exports; defaults to `import('@/app/library')`, which compose preloads anyway. A static import
   * of `@/app/library/extensions` would split it into a chunk the library entry then loads as one more initial file
   * (B11w-fix ruling 1).
   */
  readonly loadLibrary?: () => Promise<VersionsLibrarySeams>;
}

export interface VersionsInstall {
  readonly local: LocalVersionsManager;
  /** Adds Drive once sync is composed (the Drive section, Drive restores, on-demand blobs); returns the detach. */
  readonly attachDrive: (drive: VersionsDrive) => () => void;
  /** Idempotent: unregisters everything, stops local versions, cancels a backup job and closes B11v's sheets. */
  readonly dispose: () => void;
}

const loadLibraryChunk = (): Promise<VersionsLibrarySeams> => import('@/app/library');

/** `registerSlotFill` rejects a duplicate id in dev and test builds; each install gets its own. */
let installCount = 0;

/**
 * Installs B11v in step 6 (B11v Deliverables 1 to 4), in every build: local versions (D1), version history (the
 * popover, Settings and the editor open it through `versionHistoryEntry`), the popover footer's Export backup, the
 * `.nen` / `.nenbackup` importer behind the Library "+" menu (V6), and the overlay fill that hosts both sheets.
 */
export function installVersions(options: InstallVersionsOptions): VersionsInstall {
  const { services } = options;
  const local = createLocalVersions({
    store: services.store,
    docStore: services.docStore,
    model: services.model,
    library: () => services.library.accessor,
    scheduler: services.scheduler,
    clock: services.clock,
    deviceId: services.deviceId,
    deviceName: options.deviceName,
    idle: services.idle,
    session: services.session,
    estimate: () => services.bridge.storageEstimate(),
    visible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
    ...(options.onDiagnostic === undefined ? {} : { onDiagnostic: options.onDiagnostic }),
  });
  versionsRuntime.set({ services, appVersion: options.appVersion, local, drive: null });

  installCount += 1;
  let disposed = false;
  const cleanups: (() => void)[] = [
    versionHistoryEntry.register(openVersionHistory),
    backupExportEntry.register(() =>
      import('./backupJobs').then((jobs) => jobs.runExport('sheet')),
    ),
    registerSlotFill('app.overlay', {
      id: `b11v.versions.${String(installCount)}`,
      Component: VersionsOverlay,
    }),
  ];

  const importAction: LibraryAction = (context) => {
    // Before any await: Safari opens a file picker only inside the tap.
    const files = pickBackupFile(context.services);
    return import('./backupJobs').then((jobs) =>
      jobs.runImport(files, { origin: 'sheet', folderId: context.folderId }),
    );
  };
  (options.loadLibrary ?? loadLibraryChunk)().then(
    (library) => {
      if (!disposed) {
        cleanups.push(library.registerLibraryImportAction('notebook', importAction));
      }
    },
    () => {
      // The library chunk did not load: B11w records `app.libraryUnavailable`, and the Library cannot render.
    },
  );

  return {
    local,
    attachDrive: (drive) => {
      const current = versionsRuntime.get();
      if (disposed || current?.local !== local) {
        return () => undefined;
      }
      const attached = { ...current, drive };
      versionsRuntime.set(attached);
      return () => {
        if (versionsRuntime.get() === attached) {
          versionsRuntime.set({ ...attached, drive: null });
        }
      };
    },
    dispose: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const cleanup of cleanups.splice(0)) {
        cleanup();
      }
      local.dispose();
      if (versionsRuntime.get()?.local === local) {
        resetVersionsState();
      }
    },
  };
}
