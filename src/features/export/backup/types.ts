import type { Scheduler } from '@/lib/scheduler';
import type { DocId, ModelContext } from '@/model';
import type { PlatformBridge } from '@/platform';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import type { NenManifest, NenManifestBlob, NenManifestDoc, NenOmittedEntry } from '../nen/types';

/** The archive formats the backup importer reads: a whole library (`.nenbackup`) or one notebook (`.nen`). */
export type BackupFormat = 'nenbackup' | 'nen';

/** A document entry of a backup manifest (same shape as the `.nen` manifest's). */
export type BackupManifestDoc = NenManifestDoc;

/** A blob entry of a backup manifest (same shape as the `.nen` manifest's). */
export type BackupManifestBlob = NenManifestBlob;

/** Something the export left out, and why (same shape as the `.nen` manifest's). */
export type BackupOmittedEntry = NenOmittedEntry;

/** `manifest.json` of a `.nenbackup` archive (ADR-0003 §10, B11v Deliverable 3). */
export interface NenBackupManifest {
  readonly format: 'nenbackup';
  readonly version: 1;
  readonly appVersion: string;
  readonly exportedAt: number;
  readonly docs: readonly BackupManifestDoc[];
  readonly blobs: readonly BackupManifestBlob[];
  /** Sum of the uncompressed sizes of every entry, `manifest.json` included. */
  readonly totalBytes: number;
  readonly omitted: readonly BackupOmittedEntry[];
}

/** A validated manifest of either format. */
export type BackupManifest = NenBackupManifest | NenManifest;

/** Progress of an export (`scan`, `pack`, `save`) or an import (`verify`, `write`). */
export interface BackupProgress {
  readonly phase: 'scan' | 'pack' | 'save' | 'verify' | 'write';
  readonly done: number;
  readonly total: number;
}

/** One blocker of the app's idle gate (structural, so this feature does not import the app layer). */
export interface BackupIdleBlocker {
  readonly id: string;
  isBusy(): boolean;
  subscribe(listener: () => void): () => void;
}

/** The part of the app's idle gate a backup uses: it keeps the app from reloading for an update meanwhile. */
export interface BackupIdle {
  registerBlocker(blocker: BackupIdleBlocker): () => void;
}

export type BackupExportErrorCode = 'tooLarge' | 'tooManyEntries';

/** The library is too big for one backup (V7, V12). Nothing was saved. */
export class BackupExportError extends Error {
  readonly code: BackupExportErrorCode;
  /** Estimated archive bytes (`tooLarge`) or the uncompressed total. */
  readonly totalBytes: number;
  readonly entries: number;

  constructor(code: BackupExportErrorCode, totalBytes: number, entries: number) {
    super(
      code === 'tooLarge'
        ? `The library backup would be ${String(totalBytes)} bytes, over the limit.`
        : `The library backup would have ${String(entries)} entries, over the limit.`,
    );
    this.name = 'BackupExportError';
    this.code = code;
    this.totalBytes = totalBytes;
    this.entries = entries;
  }
}

export type BackupImportErrorCode =
  /** The archive or its declared contents exceed `MAX_BACKUP_TOTAL_BYTES`. */
  | 'tooLarge'
  /** More central-directory entries than `MAX_ARCHIVE_ENTRIES`. */
  | 'tooManyEntries'
  /** An entry name outside the whitelist, a duplicate, or a path trick. */
  | 'badPath'
  /** `manifest.json` or a `.ybin` entry over its own limit. */
  | 'entryTooLarge'
  /** Not a ZIP this app can read (truncated, zip64, encrypted, overlapping entries, bad deflate data). */
  | 'corrupt'
  /** `manifest.json` is missing, malformed, or does not match the archive's entries. */
  | 'manifest'
  /** An entry's length or SHA-256 differs from its name or the manifest. */
  | 'checksum'
  /** A document does not decode or fails its schema check. */
  | 'badDoc'
  /** A document was written by a newer version of the app. */
  | 'newerSchema'
  /** Writing failed after the import had started writing; `imported` notebooks are complete. */
  | 'writeFailed';

/** An import that could not finish. Every code but `writeFailed` means nothing was written. */
export class BackupImportError extends Error {
  readonly code: BackupImportErrorCode;
  readonly detail: string;
  /** Notebooks completely imported before the failure (always 0 unless `code === 'writeFailed'`). */
  readonly imported: number;

  constructor(code: BackupImportErrorCode, detail: string, imported = 0) {
    super(`Backup import failed (${code}): ${detail}`);
    this.name = 'BackupImportError';
    this.code = code;
    this.detail = detail;
    this.imported = imported;
  }
}

export interface WriteNenBackupDeps {
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly model: ModelContext;
  readonly bridge: Pick<PlatformBridge, 'saveFile'>;
  readonly appVersion: string;
  /** Yields between notebooks on the compaction lane when given. */
  readonly scheduler?: Pick<Scheduler, 'enqueue'>;
  readonly idle?: BackupIdle;
  /** Epoch milliseconds for `exportedAt` and the file name; defaults to `Date.now()`. */
  readonly now?: () => number;
}

export interface BackupRunOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: BackupProgress) => void;
}

export interface ImportNenBackupOptions extends BackupRunOptions {
  /** `.nen` only: the folder the notebook goes into when it is live (the library's current folder); else the root. */
  readonly folderId?: string | null;
}

export interface WriteNenBackupResult {
  readonly filename: string;
  /** Size of the saved archive. */
  readonly bytes: number;
  readonly notebooks: number;
  readonly entries: number;
  readonly totalBytes: number;
  readonly omitted: readonly BackupOmittedEntry[];
}

export interface ImportNenBackupDeps {
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly model: ModelContext;
  /** Yields between notebooks on the compaction lane when given. */
  readonly scheduler?: Scheduler;
  readonly idle?: BackupIdle;
}

export interface ImportNenBackupResult {
  readonly format: BackupFormat;
  /** Ids of the new notebooks, in import order. */
  readonly notebookIds: readonly string[];
  readonly imported: number;
  /** Notebooks the archive offered for import. */
  readonly total: number;
  /** Library entries left out because the archive has no notebook document for them. */
  readonly skipped: number;
  readonly elements?: number; // B3e (E6)
  readonly elementsSkipped?: number; // B3e (E6)
  /** True when the signal stopped the import between notebooks; `imported` finished first. */
  readonly cancelled: boolean;
}

/** A validated `docs/` entry id. */
export type BackupDocId = DocId;
