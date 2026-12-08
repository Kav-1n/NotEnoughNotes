import type {
  NenBlobInput,
  NenDocInput,
  NenManifest,
  NenManifestBlob,
  NenManifestDoc,
  NenOmittedEntry,
  WriteNenFn,
  WriteNenInput,
} from './nen/types';

export type {
  NenBlobInput,
  NenDocInput,
  NenManifest,
  NenManifestBlob,
  NenManifestDoc,
  NenOmittedEntry,
  WriteNenFn,
  WriteNenInput,
};

/**
 * Lazily loads the `.nen` archive writer so `fflate` stays out of the initial Library JS chunk
 * (`<= 200 KB` gzip, ADR-0003 §10, B2w §6). Extended by B7 in wave 3b.
 */
export async function loadNenWriter(): Promise<WriteNenFn> {
  const { writeNen } = await import('./nen/writer');
  return writeNen;
}

// B11v: library backups (`.nenbackup`) and the `.nen` importer (Deliverable 3, V6, V7, V12–V14). Types, two lazy
// loaders and two error guards only, so the backup code and `fflate` stay out of the library entry.
import type {
  BackupExportError,
  BackupExportErrorCode,
  BackupFormat,
  BackupIdle,
  BackupIdleBlocker,
  BackupImportError,
  BackupImportErrorCode,
  BackupOmittedEntry,
  BackupProgress,
  BackupRunOptions,
  ImportNenBackupDeps,
  ImportNenBackupOptions,
  ImportNenBackupResult,
  NenBackupManifest,
  WriteNenBackupDeps,
  WriteNenBackupResult,
} from './backup/types';
import type { BackupExportLimits, WriteNenBackupOptions } from './backup/writer';

export type {
  BackupExportError,
  BackupExportErrorCode,
  BackupExportLimits,
  BackupFormat,
  BackupIdle,
  BackupIdleBlocker,
  BackupImportError,
  BackupImportErrorCode,
  BackupOmittedEntry,
  BackupProgress,
  BackupRunOptions,
  ImportNenBackupDeps,
  ImportNenBackupOptions,
  ImportNenBackupResult,
  NenBackupManifest,
  WriteNenBackupDeps,
  WriteNenBackupOptions,
  WriteNenBackupResult,
};

/**
 * Exports the whole library to a `.nenbackup` file and saves it through `bridge.saveFile`. Throws a
 * `BackupExportError` when the library is over a backup limit, and the signal's `AbortError` when cancelled; in both
 * cases nothing is saved. Loads the backup writer on first use.
 */
export async function writeNenBackup(
  deps: WriteNenBackupDeps,
  options?: WriteNenBackupOptions,
): Promise<WriteNenBackupResult> {
  const { writeNenBackup: write } = await import('./backup/writer');
  return write(deps, options);
}

/**
 * Imports a `.nenbackup` or `.nen` file into the library as new notebooks. Throws a `BackupImportError` (nothing
 * written unless its code is `writeFailed`), or the signal's `AbortError` when cancelled before the first write.
 * Loads the importer on first use.
 */
export async function importNenBackup(
  deps: ImportNenBackupDeps,
  file: Blob,
  options?: ImportNenBackupOptions,
): Promise<ImportNenBackupResult> {
  const { importNenBackup: run } = await import('./backup/importer');
  return run(deps, file, options);
}

/** True for the error `writeNenBackup` (and the `.nen` writer) throw when an archive would break a limit. */
export function isBackupExportError(error: unknown): error is BackupExportError {
  return error instanceof Error && error.name === 'BackupExportError';
}

/** True for the error `importNenBackup` throws when a file cannot be imported. */
export function isBackupImportError(error: unknown): error is BackupImportError {
  return error instanceof Error && error.name === 'BackupImportError';
}
// End B11v.
