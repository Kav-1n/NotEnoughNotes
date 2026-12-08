import type { AppServices } from '@/app/services';
import { importNenBackup, writeNenBackup, type BackupFormat } from '@/features/export';
import {
  requestDriveVersion,
  type DriveVersionResult,
  type LocalVersionsManager,
  type SyncHandle,
} from '@/sync';
import type { NenSyncHook } from '../e2eHooks';
import { readAppVersion } from '../device';

/**
 * E2E-only members B11v adds to `window.__nen.sync` (B11v Deliverable 4). `composeVersions` loads this module through
 * a literal `import()` only when `import.meta.env.MODE === 'e2e'`, so it is absent from `dist/`. Every member returns
 * plain, structured-cloneable data.
 */

export interface NenLocalVersionInfo {
  readonly versionId: string;
  readonly createdAt: number;
  readonly title: string;
  readonly bytes: number;
  readonly docCount: number;
}

export interface NenBackupExportInfo {
  readonly filename: string;
  readonly bytes: number;
  readonly notebooks: number;
  readonly entries: number;
  /** The archive itself, base64-encoded (it crosses `page.evaluate`). */
  readonly base64: string;
}

export interface NenBackupImportInfo {
  readonly format: BackupFormat;
  readonly notebookIds: readonly string[];
  readonly imported: number;
  readonly total: number;
  readonly skipped: number;
  readonly cancelled: boolean;
}

declare module '../e2eHooks' {
  interface NenSyncHook {
    /** Takes a local version now (`explicit`: no edit or interval rule); `null` when skipped. */
    createLocalVersion?(notebookId: string): Promise<NenLocalVersionInfo | null>;
    /** Asks for a Drive version at the next version step, then runs a repair cycle and returns the outcome. */
    createDriveVersion?(notebookId: string): Promise<DriveVersionResult>;
    /** Exports the library as a `.nenbackup` without saving it; returns the archive. */
    exportBackup?(): Promise<NenBackupExportInfo>;
    /** Imports a `.nen` or `.nenbackup` archive (base64 or bytes) as new notebooks. */
    importBackup?(
      bytes: string | ArrayLike<number>,
      filename?: string,
    ): Promise<NenBackupImportInfo>;
  }
}

/** A Drive version request that no version step answered settles `cancelled` after this long. */
export const E2E_DRIVE_VERSION_WAIT_MS = 60_000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export interface VersionsE2eDeps {
  readonly services: AppServices;
  readonly local: LocalVersionsManager;
  readonly sync: Pick<SyncHandle, 'resolve'>;
  /** Defaults to `window`; a target without `__nen.sync` installs nothing. */
  readonly target?: { __nen?: NenTestHooks } | undefined;
}

type VersionsMembers = Required<
  Pick<NenSyncHook, 'createLocalVersion' | 'createDriveVersion' | 'exportBackup' | 'importBackup'>
>;

/** Adds the members to `__nen.sync` when it exists; returns the uninstall (removes only what it added). */
export function installVersionsE2e(deps: VersionsE2eDeps): () => void {
  const target = 'target' in deps ? deps.target : globalThis.window;
  const hook = target?.__nen?.sync;
  if (hook === undefined) {
    return () => undefined;
  }
  const { services, local, sync } = deps;
  const members: VersionsMembers = {
    async createLocalVersion(notebookId) {
      const summary = await local.create(notebookId, 'explicit');
      if (summary === null) {
        return null;
      }
      const { versionId, createdAt, title, bytes, docCount } = summary;
      return { versionId, createdAt, title, bytes, docCount };
    },
    async createDriveVersion(notebookId) {
      const request = requestDriveVersion(services.store, notebookId);
      const timer = globalThis.setTimeout(request.cancel, E2E_DRIVE_VERSION_WAIT_MS);
      try {
        await sync.resolve('repair');
        return await request.promise;
      } finally {
        globalThis.clearTimeout(timer);
        request.cancel();
      }
    },
    async exportBackup() {
      const saved: Blob[] = [];
      const result = await writeNenBackup({
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        bridge: {
          saveFile: (blob) => {
            saved.push(blob);
            return Promise.resolve();
          },
        },
        appVersion: readAppVersion(),
        // As `runExport`: the `'backup'` idle blocker and the compaction-lane yields.
        scheduler: services.scheduler,
        idle: services.idle,
        now: () => services.clock.now(),
      });
      const [archive] = saved;
      if (archive === undefined) {
        throw new Error('The backup was not saved');
      }
      return {
        filename: result.filename,
        bytes: result.bytes,
        notebooks: result.notebooks,
        entries: result.entries,
        base64: toBase64(new Uint8Array(await archive.arrayBuffer())),
      };
    },
    async importBackup(bytes, filename = 'e2e.nenbackup') {
      const data = typeof bytes === 'string' ? fromBase64(bytes) : Uint8Array.from(bytes);
      const file = new File([data], filename, { type: 'application/zip' });
      const result = await importNenBackup(
        {
          store: services.store,
          docStore: services.docStore,
          blobStore: services.blobStore,
          model: services.model,
          scheduler: services.scheduler,
          idle: services.idle,
        },
        file,
      );
      return {
        format: result.format,
        notebookIds: [...result.notebookIds],
        imported: result.imported,
        total: result.total,
        skipped: result.skipped,
        cancelled: result.cancelled,
      };
    },
  };
  Object.assign(hook, members);
  return () => {
    if (hook.createLocalVersion === members.createLocalVersion) {
      delete hook.createLocalVersion;
    }
    if (hook.createDriveVersion === members.createDriveVersion) {
      delete hook.createDriveVersion;
    }
    if (hook.exportBackup === members.exportBackup) {
      delete hook.exportBackup;
    }
    if (hook.importBackup === members.importBackup) {
      delete hook.importBackup;
    }
  };
}
