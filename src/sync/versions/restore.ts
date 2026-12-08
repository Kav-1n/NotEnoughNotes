import type * as Y from 'yjs';
import type { Scheduler } from '@/lib/scheduler';
import {
  isHlc,
  isPurgeValid,
  type LibraryAccessor,
  libraryOf,
  LOCAL_ORIGIN,
  type ModelContext,
  notebookDocId,
  pageDocId,
} from '@/model';
import type { BlobStore, DocStore, LocalStore, ScratchNotebookSource } from '@/storage';
import { copyNotebookFromScratch } from '@/storage/purge';
import {
  collectNotebookBlobHashes,
  decodeScratchDoc,
  getLocalVersion,
  listKeptPageIds,
  LocalVersionCorruptError,
  readVerifiedLocalVersionDocs,
  ScratchDocError,
  withLocalVersionRead,
} from '@/storage/versions';

/**
 * "Restore as copy" (B11v deliverable 2; ADR-0003 §10, S5, D3, D5): a version's docs are verified and decoded into
 * scratch `Y.Doc`s (with `runMigrations`), every blob they reference must be in `BlobStore` (fetched first when
 * missing), and only then does `copyNotebookFromScratch` write a new notebook: pages, then the notebook, then the
 * `lib` entry last. Anything missing or corrupt aborts before the first doc write. The original is only read.
 */

export type VersionRestoreErrorCode = 'notFound' | 'corrupt' | 'newerSchema' | 'missing';

export class VersionRestoreError extends Error {
  readonly code: VersionRestoreErrorCode;
  /** The doc id or blob hash at fault, when one is known. */
  readonly detail: string | null;

  constructor(code: VersionRestoreErrorCode, detail: string | null = null) {
    super(`Version restore failed: ${code}${detail === null ? '' : ` (${detail})`}`);
    this.name = 'VersionRestoreError';
    this.code = code;
    this.detail = detail;
  }
}

export interface VersionRestoreDeps {
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly blobStore: Pick<BlobStore, 'has'>;
  readonly model: ModelContext;
  readonly scheduler?: Scheduler;
  /**
   * Downloads a referenced blob that is not in `BlobStore` yet (the sync engine's on-demand fetch) and resolves
   * whether it is stored now. Without it, a missing blob aborts the restore.
   */
  readonly fetchBlob?: (sha256: string, signal?: AbortSignal) => Promise<boolean>;
  /** The copy's title from the version's title and date (`sync.restoredNotebookTitle`, V10). */
  readonly restoredTitle: (title: string, createdAt: number) => string;
}

export interface VersionRestoreResult {
  readonly notebookId: string;
  readonly title: string;
  readonly pageIds: readonly string[];
}

/** What a version says about itself, for the copy's title. */
export interface RestoredVersionInfo {
  readonly notebookId: string;
  readonly title: string;
  readonly createdAt: number;
}

/** Decoded scratch docs of one version; the caller destroys them. */
export interface DecodedVersion extends ScratchNotebookSource {
  readonly pages: ReadonlyMap<string, Y.Doc>;
  destroy(): void;
}

/** A row of the local `versions` store. */
export interface LocalVersionSource {
  readonly kind: 'local';
  readonly notebookId: string;
  readonly versionId: string;
}

/** A Drive version (a `k=ver` manifest): `loadStates` downloads and verifies the snapshots it names. */
export interface DriveVersionSource {
  readonly kind: 'drive';
  readonly notebookId: string;
  readonly title: string;
  readonly createdAt: number;
  readonly loadStates: (signal?: AbortSignal) => Promise<ReadonlyMap<string, Uint8Array>>;
}

export type VersionRestoreSource = LocalVersionSource | DriveVersionSource;

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function decodeOne(docId: string, bytes: Uint8Array): ReturnType<typeof decodeScratchDoc> {
  try {
    return decodeScratchDoc(docId, bytes);
  } catch (error) {
    if (error instanceof ScratchDocError) {
      throw new VersionRestoreError(error.code, error.docId);
    }
    throw error;
  }
}

/**
 * Decodes a version's doc states (keyed `nb:<id>` / `pg:<id>`) into scratch docs. The notebook doc must be present
 * and non-empty. A page the notebook keeps but the states lack is `missing` when `requireAllPages` (local rows hold
 * every kept page) and blank otherwise (a Drive version omits pages that were never written). Blank pages are left
 * out, so the copy shows them blank too. Nothing is written anywhere.
 */
export function decodeVersionDocs(
  notebookId: string,
  states: ReadonlyMap<string, Uint8Array>,
  model: ModelContext,
  options: { readonly requireAllPages: boolean },
): DecodedVersion {
  const nbId = notebookDocId(notebookId);
  const nbState = states.get(nbId);
  if (nbState === undefined) {
    throw new VersionRestoreError('missing', nbId);
  }
  const opened: Y.Doc[] = [];
  const destroy = (): void => {
    for (const doc of opened.splice(0)) {
      doc.destroy();
    }
  };
  try {
    const nb = decodeOne(nbId, nbState);
    opened.push(nb.doc);
    if (nb.empty) {
      throw new VersionRestoreError('corrupt', nbId);
    }
    const pages = new Map<string, Y.Doc>();
    for (const pageId of listKeptPageIds(nb.doc, model)) {
      const pgId = pageDocId(pageId);
      const state = states.get(pgId);
      if (state === undefined) {
        if (options.requireAllPages) {
          throw new VersionRestoreError('missing', pgId);
        }
        continue;
      }
      const page = decodeOne(pgId, state);
      opened.push(page.doc);
      if (!page.empty) {
        pages.set(pageId, page.doc);
      }
    }
    return { nb: nb.doc, pages, destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}

/** Every blob the decoded docs reference must be stored before a doc references it (D5). */
async function ensureBlobs(
  deps: VersionRestoreDeps,
  decoded: DecodedVersion,
  signal: AbortSignal | undefined,
): Promise<void> {
  const hashes = collectNotebookBlobHashes(decoded.nb, decoded.pages.values(), deps.model);
  for (const sha256 of hashes) {
    signal?.throwIfAborted();
    if (await deps.blobStore.has(sha256)) {
      continue;
    }
    let fetched = false;
    if (deps.fetchBlob !== undefined) {
      try {
        fetched = await deps.fetchBlob(sha256, signal);
      } catch (error) {
        if (isAbortError(error)) {
          throw error;
        }
        fetched = false;
      }
    }
    if (!fetched || !(await deps.blobStore.has(sha256))) {
      throw new VersionRestoreError('missing', sha256);
    }
  }
}

/** The folder when it and every ancestor are live (not in Trash, not purged), else `null` (the root). */
function liveFolder(lib: LibraryAccessor, folderId: string | null): string | null {
  const seen = new Set<string>();
  let id = folderId;
  while (id !== null) {
    if (seen.has(id)) {
      return null;
    }
    seen.add(id);
    const folder = lib.folders.get(id);
    if (folder === null || isHlc(folder.deletedAt)) {
      return null;
    }
    id = folder.parent;
  }
  return folderId;
}

/**
 * A validly purged notebook keeps no versions (V4): restoring one is `notFound` (detail: the notebook id), checked
 * before anything is read or written and again just before the copy is written.
 */
function assertNotPurged(lib: LibraryAccessor, notebookId: string): void {
  if (isPurgeValid(lib.notebooks.get(notebookId))) {
    throw new VersionRestoreError('notFound', notebookId);
  }
}

async function checkNotPurged(deps: VersionRestoreDeps, notebookId: string): Promise<void> {
  const libDoc = await deps.docStore.open('lib');
  try {
    assertNotPurged(libraryOf(libDoc, deps.model), notebookId);
  } finally {
    deps.docStore.release('lib');
  }
}

async function placement(
  deps: VersionRestoreDeps,
  version: RestoredVersionInfo,
): Promise<{ readonly title: string; readonly folder: string | null }> {
  const libDoc = await deps.docStore.open('lib');
  try {
    const lib = libraryOf(libDoc, deps.model);
    assertNotPurged(lib, version.notebookId);
    const original = lib.notebooks.get(version.notebookId);
    const title = version.title.trim() !== '' ? version.title : (original?.title ?? '');
    return {
      title: deps.restoredTitle(title, version.createdAt),
      folder: liveFolder(lib, original?.folder ?? null),
    };
  } finally {
    deps.docStore.release('lib');
  }
}

/**
 * Writes a copy of decoded version docs (blobs checked first). `signal` cancels only before the first doc write;
 * once the copy starts it runs to the end, so it never leaves half a notebook behind.
 */
export async function restoreDecodedVersion(
  deps: VersionRestoreDeps,
  version: RestoredVersionInfo,
  decoded: DecodedVersion,
  signal?: AbortSignal,
): Promise<VersionRestoreResult> {
  await ensureBlobs(deps, decoded, signal);
  const { title, folder } = await placement(deps, version);
  signal?.throwIfAborted();
  const copy = await copyNotebookFromScratch(
    {
      store: deps.store,
      docStore: deps.docStore,
      model: deps.model,
      ...(deps.scheduler !== undefined ? { scheduler: deps.scheduler } : {}),
    },
    decoded,
    { title, folder, origin: LOCAL_ORIGIN },
  );
  return { notebookId: copy.notebookId, title, pageIds: copy.pageIds };
}

/** Restores a row of the local `versions` store as a new notebook (works fully offline). */
export async function restoreLocalVersion(
  deps: VersionRestoreDeps,
  notebookId: string,
  versionId: string,
  signal?: AbortSignal,
): Promise<VersionRestoreResult> {
  await checkNotPurged(deps, notebookId);
  // The read guard keeps a purge from deleting the row while its bytes are read (fix round 1).
  const { row, states } = await withLocalVersionRead(deps.store, notebookId, async () => {
    const found = await getLocalVersion(deps.store, notebookId, versionId);
    if (found === null) {
      throw new VersionRestoreError('notFound', versionId);
    }
    try {
      return { row: found, states: await readVerifiedLocalVersionDocs(found) };
    } catch (error) {
      if (error instanceof LocalVersionCorruptError) {
        throw new VersionRestoreError('corrupt', error.docId);
      }
      throw error;
    }
  });
  signal?.throwIfAborted();
  const decoded = decodeVersionDocs(notebookId, states, deps.model, { requireAllPages: true });
  try {
    return await restoreDecodedVersion(
      deps,
      { notebookId, title: row.title, createdAt: row.createdAt },
      decoded,
      signal,
    );
  } finally {
    decoded.destroy();
  }
}

/**
 * Restores a Drive version as a new notebook: its snapshots are downloaded and verified, missing blobs fetched, and
 * nothing is written unless all of that succeeded. A listed snapshot that is gone aborts (`missing`); a page the
 * manifest does not list was never written and shows blank in the copy.
 */
export async function restoreDriveVersion(
  deps: VersionRestoreDeps,
  source: DriveVersionSource,
  signal?: AbortSignal,
): Promise<VersionRestoreResult> {
  await checkNotPurged(deps, source.notebookId);
  const states = await source.loadStates(signal);
  signal?.throwIfAborted();
  const decoded = decodeVersionDocs(source.notebookId, states, deps.model, {
    requireAllPages: false,
  });
  try {
    return await restoreDecodedVersion(
      deps,
      { notebookId: source.notebookId, title: source.title, createdAt: source.createdAt },
      decoded,
      signal,
    );
  } finally {
    decoded.destroy();
  }
}

/** `restoreVersionAsCopy` (B11v deliverable 2): one entry point for every kind of version. */
export async function restoreVersionAsCopy(
  deps: VersionRestoreDeps,
  source: VersionRestoreSource,
  signal?: AbortSignal,
): Promise<VersionRestoreResult> {
  return source.kind === 'local'
    ? restoreLocalVersion(deps, source.notebookId, source.versionId, signal)
    : restoreDriveVersion(deps, source, signal);
}
