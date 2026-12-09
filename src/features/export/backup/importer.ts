import { sha256Hex } from '@/lib/sha256';
import {
  type DocId,
  isTrashed,
  libraryOf,
  LOCAL_ORIGIN,
  notebookDocId,
  pageDocId,
  parseDocId,
} from '@/model';
import type { ScratchDoc, ScratchPageSource } from '@/storage';
import { copyNotebookFromScratch } from '@/storage/purge';
import { decodeScratchDoc, ScratchDocError } from '@/storage/versions';
import {
  isFolderChainLive,
  type LibraryMergeResult,
  mapNotebookFolder,
  mapNotebookTags,
  mergeLibrary,
} from './libMerge';
import {
  type ArchiveLayout,
  checkInventory,
  classifyEntries,
  parseManifest,
  type ValidatedManifest,
} from './manifest';
import {
  type BackupFormat,
  type BackupIdleBlocker,
  BackupImportError,
  type BackupProgress,
  type ImportNenBackupDeps,
  type ImportNenBackupOptions,
  type ImportNenBackupResult,
} from './types';
import { readZipDirectory, readZipEntry, readZipEntryBytes, type ZipEntry } from './zipReader';

/**
 * One importer for library backups (`.nenbackup`) and single-notebook exports (`.nen`), told apart by
 * `manifest.json`'s `format` (B11v Deliverable 3, rulings V6, V7, V12–V14). Two passes over the file:
 *
 * 1. **verify** — the ZIP guards (size, entry count, path whitelist, per-entry limits), the manifest and its exact
 *    inventory, then the length and SHA-256 of every doc and blob and a scratch decode (schema check and migrations)
 *    of every doc. Any failure throws `BackupImportError` with **zero writes**.
 * 2. **write** — every blob into the blob store, the backup's tags, folders and smart views into the live library
 *    (one transaction), then one notebook at a time through `copyNotebookFromScratch` (fresh ids; page docs, then
 *    the `nb:` doc, then the `lib` entry), reading and re-verifying each doc from the file again so no more than one
 *    page is decoded at a time. A failure after the first write throws `writeFailed` with the number of complete
 *    notebooks; a cancel stops between notebooks and returns `cancelled: true`.
 *
 * Existing notebooks are never touched: every imported notebook is a new copy. `prefs` is verified, never written.
 */

type YDoc = ScratchDoc['doc'];

const LABEL = 'backup.import';
const YIELD_ENTRIES = 16;
const YIELD_BYTES = 2 * 1024 * 1024;
const MAX_COVER_ID_LENGTH = 64;

/** A call, so TypeScript does not keep an earlier `aborted` check's narrowing across awaits. */
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new DOMException('The import was cancelled.', 'AbortError');
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function decodeOrThrow(docId: DocId, bytes: Uint8Array): ScratchDoc {
  try {
    return decodeScratchDoc(docId, bytes);
  } catch (error) {
    if (error instanceof ScratchDocError) {
      throw new BackupImportError(
        error.code === 'newerSchema' ? 'newerSchema' : 'badDoc',
        `"${docId}" ${error.code === 'newerSchema' ? 'needs a newer version of the app' : 'does not decode'}.`,
      );
    }
    throw error;
  }
}

/** Keeps a palette cover (as plain data); anything else becomes the first-page cover. */
export function sanitizeCover(
  cover: unknown,
): { readonly kind: 'page1' } | { readonly kind: 'palette'; readonly id: string } {
  if (typeof cover === 'object' && cover !== null) {
    const { kind, id } = cover as { readonly kind?: unknown; readonly id?: unknown };
    if (kind === 'palette' && typeof id === 'string' && id.length <= MAX_COVER_ID_LENGTH) {
      return { kind: 'palette', id };
    }
  }
  return { kind: 'page1' };
}

interface VerifiedArchive {
  readonly format: BackupFormat;
  readonly manifest: ValidatedManifest;
  readonly layout: ArchiveLayout;
  readonly docSha: ReadonlyMap<DocId, string>;
  /** `.nenbackup` only: the backup's library, decoded. */
  readonly lib: ScratchDoc | null;
}

function createPause(
  deps: ImportNenBackupDeps,
  signal: AbortSignal | undefined,
): () => Promise<void> {
  return async () => {
    throwIfAborted(signal);
    if (deps.scheduler !== undefined) {
      await deps.scheduler.enqueue(
        {
          lane: 'compaction',
          label: LABEL,
          run(): boolean {
            return false;
          },
        },
        signal,
      );
    } else {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    }
    throwIfAborted(signal);
  };
}

/** Pass 1: every guard and check, with zero writes. */
async function verifyArchive(
  file: Blob,
  signal: AbortSignal | undefined,
  pause: () => Promise<void>,
  report: (progress: BackupProgress) => void,
): Promise<VerifiedArchive> {
  const dir = await readZipDirectory(file);
  const layout = classifyEntries(dir);
  const manifest = parseManifest(await readZipEntryBytes(file, layout.manifest, signal));
  checkInventory(dir, layout, manifest);

  const total = manifest.docs.length + manifest.blobs.length;
  let done = 0;
  let sinceEntries = 0;
  let sinceBytes = 0;
  const step = async (bytes: number): Promise<void> => {
    done += 1;
    sinceEntries += 1;
    sinceBytes += bytes;
    if (sinceEntries >= YIELD_ENTRIES || sinceBytes >= YIELD_BYTES) {
      sinceEntries = 0;
      sinceBytes = 0;
      report({ phase: 'verify', done, total });
      await pause();
    }
  };
  report({ phase: 'verify', done, total });

  const docSha = new Map<DocId, string>();
  let lib: ScratchDoc | null = null;
  try {
    for (const doc of manifest.docs) {
      const entry = requireEntry(layout.docs.get(doc.docId), doc.docId);
      const bytes = await readZipEntryBytes(file, entry, signal);
      if (bytes.byteLength !== doc.bytes || (await sha256Hex(bytes)) !== doc.sha256) {
        throw new BackupImportError('checksum', `"${doc.docId}" does not match the manifest.`);
      }
      const scratch = decodeOrThrow(doc.docId, bytes);
      if (doc.docId === 'lib') {
        lib = scratch;
      } else {
        scratch.doc.destroy();
      }
      docSha.set(doc.docId, doc.sha256);
      await step(bytes.byteLength);
    }
    for (const blob of manifest.blobs) {
      const entry = requireEntry(layout.blobs.get(blob.sha256), blob.sha256);
      const data = await readZipEntry(file, entry, signal);
      const size = data.kind === 'stored' ? data.blob.size : data.bytes.byteLength;
      const sha = await sha256Hex(data.kind === 'stored' ? data.blob : data.bytes);
      if (size !== blob.bytes || sha !== blob.sha256) {
        throw new BackupImportError('checksum', `Blob "${blob.sha256}" does not match its name.`);
      }
      await step(size);
    }
    report({ phase: 'verify', done, total });
    return { format: manifest.format, manifest, layout, docSha, lib };
  } catch (error) {
    lib?.doc.destroy();
    throw error;
  }
}

function requireEntry(entry: ZipEntry | undefined, name: string): ZipEntry {
  if (entry === undefined) throw new BackupImportError('manifest', `"${name}" is missing.`);
  return entry;
}

/** Reads a doc from the file again and checks it against the manifest (the file may have changed since pass 1). */
async function readVerifiedDoc(
  file: Blob,
  verified: VerifiedArchive,
  docId: DocId,
): Promise<Uint8Array> {
  const entry = requireEntry(verified.layout.docs.get(docId), docId);
  const bytes = await readZipEntryBytes(file, entry);
  if ((await sha256Hex(bytes)) !== verified.docSha.get(docId)) {
    throw new BackupImportError('checksum', `"${docId}" changed during the import.`);
  }
  return bytes;
}

interface PlannedNotebook {
  readonly docId: DocId;
  readonly title: string;
  readonly folder: string | null;
  readonly tags: readonly string[];
  readonly starred: boolean;
  readonly cover: unknown;
  readonly trashed: boolean;
}

interface ImportPlan {
  readonly notebooks: readonly PlannedNotebook[];
  readonly skipped: number;
}

/** `.nenbackup`: every library notebook (not purged) whose `nb:` doc is in the archive, mapped to live ids. */
function planBackup(
  verified: VerifiedArchive,
  lib: YDoc,
  merge: LibraryMergeResult,
  deps: ImportNenBackupDeps,
): ImportPlan {
  const scratch = libraryOf(lib, deps.model);
  const entries = scratch.notebooks.list({ includeTrashed: true });
  const notebooks: PlannedNotebook[] = [];
  for (const entry of entries) {
    const docId = notebookDocId(entry.id);
    if (!verified.layout.docs.has(docId)) continue;
    notebooks.push({
      docId,
      title: entry.title,
      folder: mapNotebookFolder(scratch, merge.folders, entry.folder),
      tags: mapNotebookTags(merge.tags, entry.tags),
      starred: entry.starred,
      cover: sanitizeCover(entry.cover),
      trashed: isTrashed(entry),
    });
  }
  return { notebooks, skipped: entries.length - notebooks.length };
}

/** `.nen`: its one notebook, live, in the given folder when that folder is live (else the root). */
async function planNotebook(
  verified: VerifiedArchive,
  deps: ImportNenBackupDeps,
  folderId: string | null | undefined,
): Promise<ImportPlan> {
  const nbDoc = verified.manifest.docs.find((doc) => parseDocId(doc.docId)?.kind === 'nb');
  if (nbDoc === undefined || verified.manifest.notebook === null) {
    throw new BackupImportError('manifest', 'The notebook export has no notebook.');
  }
  let folder: string | null = null;
  if (folderId !== undefined && folderId !== null) {
    const libDoc = await deps.docStore.open('lib');
    try {
      folder = isFolderChainLive(libraryOf(libDoc, deps.model), folderId) ? folderId : null;
    } finally {
      deps.docStore.release('lib');
    }
  }
  return {
    notebooks: [
      {
        docId: nbDoc.docId,
        title: verified.manifest.notebook.title,
        folder,
        tags: [],
        starred: false,
        cover: sanitizeCover(verified.manifest.notebook.cover),
        trashed: false,
      },
    ],
    skipped: 0,
  };
}

/** Puts every verified blob into the blob store. Returns false when the signal stopped it. */
async function putBlobs(
  deps: ImportNenBackupDeps,
  file: Blob,
  verified: VerifiedArchive,
  signal: AbortSignal | undefined,
  pause: () => Promise<void>,
): Promise<boolean> {
  let sinceBytes = 0;
  for (const blob of verified.manifest.blobs) {
    if (isAborted(signal)) return false;
    const entry = requireEntry(verified.layout.blobs.get(blob.sha256), blob.sha256);
    const data = await readZipEntry(file, entry);
    const payload =
      data.kind === 'stored' ? data.blob : new Blob([data.bytes as BlobPart], { type: blob.mime });
    const sha = await deps.blobStore.put(payload, blob.mime);
    if (sha !== blob.sha256) {
      throw new BackupImportError('checksum', `Blob "${blob.sha256}" changed during the import.`);
    }
    sinceBytes += blob.bytes;
    if (sinceBytes >= YIELD_BYTES) {
      sinceBytes = 0;
      try {
        await pause();
      } catch (error) {
        if (isAbortError(error) || isAborted(signal)) return false;
        throw error;
      }
    }
  }
  return true;
}

/** Copies one notebook, decoding its pages one at a time. */
async function importNotebook(
  deps: ImportNenBackupDeps,
  file: Blob,
  verified: VerifiedArchive,
  planned: PlannedNotebook,
): Promise<string> {
  const nb = decodeOrThrow(planned.docId, await readVerifiedDoc(file, verified, planned.docId));
  let current: ScratchDoc | null = null;
  const pages: ScratchPageSource = {
    async get(pageId: string): Promise<YDoc | undefined> {
      current?.doc.destroy();
      current = null;
      const docId = pageDocId(pageId);
      if (!verified.layout.docs.has(docId)) return undefined;
      const scratch = decodeOrThrow(docId, await readVerifiedDoc(file, verified, docId));
      if (scratch.empty) {
        scratch.doc.destroy();
        return undefined;
      }
      current = scratch;
      return scratch.doc;
    },
  };
  try {
    const result = await copyNotebookFromScratch(
      {
        store: deps.store,
        docStore: deps.docStore,
        model: deps.model,
        ...(deps.scheduler !== undefined ? { scheduler: deps.scheduler } : {}),
      },
      { nb: nb.doc, pages },
      {
        title: planned.title,
        folder: planned.folder,
        origin: LOCAL_ORIGIN,
        trashed: planned.trashed,
        tags: planned.tags,
        starred: planned.starred,
        cover: planned.cover,
      },
    );
    return result.notebookId;
  } finally {
    (current as ScratchDoc | null)?.doc.destroy();
    nb.doc.destroy();
  }
}

/** Pass 2. Everything before the first write was verified; failures from here on are `writeFailed`. */
async function writeArchive(
  deps: ImportNenBackupDeps,
  file: Blob,
  verified: VerifiedArchive,
  options: ImportNenBackupOptions,
  pause: () => Promise<void>,
  report: (progress: BackupProgress) => void,
): Promise<ImportNenBackupResult> {
  const { signal } = options;
  throwIfAborted(signal);
  const notebookIds: string[] = [];
  let total = verified.format === 'nen' ? 1 : 0;
  let skipped = 0;
  let elements = 0; // B3e (E6)
  let elementsSkipped = 0; // B3e (E6)
  const result = (cancelled: boolean): ImportNenBackupResult => ({
    format: verified.format,
    notebookIds: [...notebookIds],
    imported: notebookIds.length,
    total,
    skipped,
    elements, // B3e (E6)
    elementsSkipped, // B3e (E6)
    cancelled,
  });

  try {
    if (!(await putBlobs(deps, file, verified, signal, pause))) return result(true);
    if (isAborted(signal)) return result(true);

    let plan: ImportPlan;
    if (verified.format === 'nenbackup') {
      const lib = verified.lib;
      if (lib === null)
        throw new BackupImportError('manifest', 'The backup has no library document.');
      const liveDoc = await deps.docStore.open('lib');
      let merge: LibraryMergeResult;
      try {
        merge = mergeLibrary(liveDoc, lib.doc, deps.model);
        elements = merge.elements; // B3e (E6)
        elementsSkipped = merge.elementsSkipped; // B3e (E6)
      } finally {
        deps.docStore.release('lib');
      }
      // The merged tags, folders and smart views are committed even when the backup has no notebook.
      await deps.docStore.flush();
      plan = planBackup(verified, lib.doc, merge, deps);
    } else {
      plan = await planNotebook(verified, deps, options.folderId);
    }
    total = plan.notebooks.length;
    skipped = plan.skipped;
    report({ phase: 'write', done: 0, total });

    for (const planned of plan.notebooks) {
      if (isAborted(signal)) return result(true);
      try {
        await pause();
      } catch (error) {
        if (isAbortError(error) || isAborted(signal)) return result(true);
        throw error;
      }
      notebookIds.push(await importNotebook(deps, file, verified, planned));
      report({ phase: 'write', done: notebookIds.length, total });
    }
    return result(false);
  } catch (error) {
    if (error instanceof BackupImportError && error.code === 'writeFailed') throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new BackupImportError('writeFailed', detail, notebookIds.length);
  }
}

/**
 * Imports a `.nenbackup` or `.nen` file into the library as new notebooks (B11v Deliverable 3). Throws
 * `BackupImportError` (zero writes unless its code is `writeFailed`), or the signal's `AbortError` when cancelled
 * before anything was written.
 */
export async function importNenBackup(
  deps: ImportNenBackupDeps,
  file: Blob,
  options: ImportNenBackupOptions = {},
): Promise<ImportNenBackupResult> {
  const { signal, onProgress } = options;
  const report = (progress: BackupProgress): void => {
    onProgress?.(progress);
  };
  const blocker: BackupIdleBlocker = {
    id: 'backup',
    isBusy: () => true,
    subscribe: () => () => undefined,
  };
  const release = deps.idle?.registerBlocker(blocker);
  try {
    throwIfAborted(signal);
    const pause = createPause(deps, signal);
    const verified = await verifyArchive(file, signal, pause, report);
    try {
      return await writeArchive(deps, file, verified, options, pause, report);
    } finally {
      verified.lib?.doc.destroy();
    }
  } finally {
    release?.();
  }
}
