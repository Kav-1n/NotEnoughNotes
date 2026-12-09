/**
 * B7's pending-import journal (fix round 1, docs/notes/B7-review.md #1). An import writes the notebook doc before its
 * library entry, so a failure, a cancel or a reload in between used to leave an unlisted `nb:` doc that sync uploads
 * and ADR-0003 §10's orphan rule later re-links as "Recovered notebook". The import now journals the notebook id in the
 * device key `pdf.pendingImports` (verified durable before the doc opens) and clears it once the pages are durable,
 * just before it publishes the library entry. A journalled notebook that never got there is deleted through the
 * app's permanent delete: a library entry is created, trashed and deleted from the Trash, so its purge marker reaches
 * Drive and the other devices like any deleted notebook's.
 *
 * Loaded by the import pipeline and the launch sweep (both lazy). Holds no strings.
 */
import { isId } from '@/lib/ids';
import {
  isPurgeValid,
  isTrashed,
  type LibraryAccessor,
  type ModelContext,
  type TrashItem,
} from '@/model';
import type { LocalStore } from '@/storage';
import { PdfError } from './errors';

export const PENDING_IMPORTS_KEY = 'pdf.pendingImports';
/** Serialises the journal's read-modify-write across this origin's tabs. */
export const JOURNAL_LOCK = 'nen-pdf-journal';
/** Held by the tab that imports the notebook for the whole import: a launch sweep elsewhere skips the notebook. */
export const IMPORT_LOCK_PREFIX = 'nen-pdf-import:';

export interface PendingPdfImport {
  readonly notebookId: string;
  /** The picked file's name, for the next launch's notice. */
  readonly filename: string;
  readonly startedAt: number;
  /** Written (and verified) before the removal creates the library entry that it trashes and deletes. */
  readonly discarding?: true;
}

const MAX_FILENAME = 255;

/** Keeps the well-formed entries, one per notebook id, in stored order. */
export function parsePendingImports(raw: unknown): readonly PendingPdfImport[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const entries: PendingPdfImport[] = [];
  for (const item of raw as readonly unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const { notebookId, filename, startedAt, discarding } = item as Record<string, unknown>;
    if (!isId(notebookId) || seen.has(notebookId)) continue;
    if (
      typeof filename !== 'string' ||
      typeof startedAt !== 'number' ||
      !Number.isFinite(startedAt)
    ) {
      continue;
    }
    seen.add(notebookId);
    entries.push({
      notebookId,
      filename: filename.slice(0, MAX_FILENAME),
      startedAt,
      ...(discarding === true ? { discarding: true as const } : {}),
    });
  }
  return entries;
}

/** The part of `navigator.locks` the journal and the import use (audio's `LockManagerLike` fits it). */
export interface PdfLockManager {
  request<T>(
    name: string,
    options: { readonly ifAvailable?: boolean },
    callback: (lock: object | null) => Promise<T>,
  ): Promise<T>;
}

/** `navigator.locks`, or null where Web Locks are missing (then one tab is assumed, as audio's recovery does). */
export function defaultPdfLocks(): PdfLockManager | null {
  if (typeof navigator !== 'undefined' && 'locks' in navigator) {
    return navigator.locks;
  }
  return null;
}

function withLock<T>(
  locks: PdfLockManager | null,
  name: string,
  run: () => Promise<T>,
): Promise<T> {
  return locks === null ? run() : locks.request(name, {}, run);
}

/** Takes the notebook's import lock; resolves with its release once it is held. */
export function holdImportLock(
  locks: PdfLockManager | null,
  notebookId: string,
): Promise<() => void> {
  if (locks === null) return Promise.resolve(() => undefined);
  return new Promise((resolveHeld, rejectHeld) => {
    let release = (): void => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    locks
      .request(IMPORT_LOCK_PREFIX + notebookId, {}, () => {
        resolveHeld(release);
        return released;
      })
      .catch(rejectHeld);
  });
}

/** Runs `run` under the notebook's import lock if no tab holds it; resolves null when one does. */
export function ifImportLockFree<T>(
  locks: PdfLockManager | null,
  notebookId: string,
  run: () => Promise<T>,
): Promise<T | null> {
  if (locks === null) return run();
  return locks.request(IMPORT_LOCK_PREFIX + notebookId, { ifAvailable: true }, (lock) =>
    lock === null ? Promise.resolve(null) : run(),
  );
}

/** Where the journal lives. `AppServices` fits: the raw `prefs` row is read back because the device store's `set`
 * reports a failed write to `onProblem` instead of rejecting. */
export interface PendingImportServices {
  readonly store: Pick<LocalStore, 'tx'>;
  readonly device: {
    set(key: typeof PENDING_IMPORTS_KEY, value: readonly PendingPdfImport[]): Promise<void>;
  };
}

export interface PendingImportJournal {
  /** The journal as stored (a fresh read of the `prefs` row). */
  read(): Promise<readonly PendingPdfImport[]>;
  /** Adds or replaces the notebook's entry; rejects with `PdfError('storage')` unless it reads back. */
  put(entry: PendingPdfImport): Promise<void>;
  /** Drops the notebook's entry; rejects with `PdfError('storage')` if it still reads back. */
  remove(notebookId: string): Promise<void>;
}

export function pendingImportJournal(
  services: PendingImportServices,
  locks: PdfLockManager | null,
): PendingImportJournal {
  const read = async (): Promise<readonly PendingPdfImport[]> =>
    parsePendingImports(
      await services.store.tx(['prefs'], 'readonly', (tx) =>
        tx.objectStore('prefs').get(PENDING_IMPORTS_KEY),
      ),
    );
  const update = (
    change: (entries: readonly PendingPdfImport[]) => readonly PendingPdfImport[],
    stored: (entries: readonly PendingPdfImport[]) => boolean,
  ): Promise<void> =>
    withLock(locks, JOURNAL_LOCK, async () => {
      await services.device.set(PENDING_IMPORTS_KEY, change(await read()));
      if (!stored(await read())) throw new PdfError('storage');
    });
  return {
    read,
    put: (entry) =>
      update(
        (entries) => [...entries.filter((item) => item.notebookId !== entry.notebookId), entry],
        (entries) =>
          entries.some(
            (item) => item.notebookId === entry.notebookId && item.discarding === entry.discarding,
          ),
      ),
    remove: (notebookId) =>
      update(
        (entries) => entries.filter((item) => item.notebookId !== notebookId),
        (entries) => entries.every((item) => item.notebookId !== notebookId),
      ),
  };
}

/** Compose's permanent delete (`deleteFromTrash` in `src/app/library/trash.ts`). */
export type DeleteForever = (item: TrashItem) => Promise<void>;

export interface DiscardDeps {
  readonly journal: PendingImportJournal;
  readonly library: LibraryAccessor;
  readonly model: Pick<ModelContext, 'isReadOnly'>;
  readonly deleteForever: DeleteForever;
}

export type DiscardOutcome =
  /** Deleted for good (the purge marker is set) and the journal entry dropped. */
  | 'removed'
  /** The library lists the notebook (the import published it, or the user has it): only the journal entry went. */
  | 'listed'
  /** Nothing could be done now (the library is read-only, or the delete did not land): the entry waits. */
  | 'kept';

/**
 * Deletes a journalled notebook that never reached the library, through the app's permanent delete. It never touches
 * a notebook whose library entry it did not create itself: an entry without `discarding` was published by the import,
 * and a live entry stays the user's even when the removal made it (a reload between its create and its trash). The
 * caller holds the notebook's import lock and has released its doc handles.
 */
export async function discardPendingImport(
  deps: DiscardDeps,
  pending: PendingPdfImport,
): Promise<DiscardOutcome> {
  const { journal, library } = deps;
  const id = pending.notebookId;
  let entry = library.notebooks.get(id);
  if (entry !== null && pending.discarding !== true) {
    await journal.remove(id);
    return 'listed';
  }
  if (deps.model.isReadOnly('lib')) return 'kept';
  if (entry === null) {
    await journal.put({ ...pending, discarding: true });
    library.create(
      { id, title: pending.filename, folder: null, cover: { kind: 'page1' }, pageCount: 0 },
      'local',
    );
    library.notebooks.trash(id, 'local');
    entry = library.notebooks.get(id);
  }
  if (entry !== null && isTrashed(entry)) {
    await deps.deleteForever({ kind: 'notebook', id, entry });
    entry = library.notebooks.get(id);
  } else if (entry !== null && !isPurgeValid(entry)) {
    await journal.remove(id);
    return 'listed';
  }
  if (!isPurgeValid(entry)) return 'kept';
  await journal.remove(id);
  return 'removed';
}
