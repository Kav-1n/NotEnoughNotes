/**
 * The launch sweep of B7's pending-import journal (fix round 1, docs/notes/B7-review.md #1): every journalled import
 * that no tab is still running is deleted for good (`discardPendingImport`), then one notice names what was removed.
 * Loaded by `lateBoot.ts` only when the journal has entries, after the first idle moment.
 */
import '@/ui/strings/registerEditor';
import type { LibraryAccessor, ModelContext } from '@/model';
import {
  defaultPdfLocks,
  discardPendingImport,
  ifImportLockFree,
  pendingImportJournal,
  type DeleteForever,
  type PdfLockManager,
  type PendingImportServices,
} from './pendingImports';

/** The launch notice (compose shows it with `showToast`). */
export type PendingImportToast =
  | { readonly key: 'state.pdfImportInterrupted'; readonly params: { readonly name: string } }
  | { readonly key: 'state.pdfImportsInterrupted'; readonly params: { readonly count: number } };

export interface PendingImportSweepDeps {
  readonly services: PendingImportServices & {
    readonly library: { readonly accessor: LibraryAccessor };
    readonly model: Pick<ModelContext, 'isReadOnly'>;
  };
  /** The Web Locks manager: undefined uses `navigator.locks`, null runs without locks. */
  readonly locks?: PdfLockManager | null | undefined;
  readonly deleteForever: DeleteForever;
  readonly showToast: (toast: PendingImportToast) => void;
  /** Stops the sweep between entries (the boot's teardown). */
  readonly signal?: AbortSignal;
}

/** The notice for the removed imports' file names, or null when nothing was removed. */
export function interruptedImportsToast(filenames: readonly string[]): PendingImportToast | null {
  const [first] = filenames;
  if (first === undefined) return null;
  return filenames.length === 1
    ? { key: 'state.pdfImportInterrupted', params: { name: first } }
    : { key: 'state.pdfImportsInterrupted', params: { count: filenames.length } };
}

/**
 * Deletes each journalled import whose import lock no tab holds (a running import holds it from before its journal
 * entry until its end), re-reading the journal under the lock, then shows one notice. An entry that fails stays for
 * the next launch. Resolves with the removed imports' file names.
 */
export async function sweepPendingImports(
  deps: PendingImportSweepDeps,
): Promise<readonly string[]> {
  const { services, signal } = deps;
  const locks = deps.locks === undefined ? defaultPdfLocks() : deps.locks;
  const journal = pendingImportJournal(services, locks);
  const removed: string[] = [];
  for (const pending of await journal.read()) {
    if (signal?.aborted === true) break;
    try {
      const outcome = await ifImportLockFree(locks, pending.notebookId, async () => {
        const current = (await journal.read()).find(
          (entry) => entry.notebookId === pending.notebookId,
        );
        if (current === undefined) return null;
        return discardPendingImport(
          {
            journal,
            library: services.library.accessor,
            model: services.model,
            deleteForever: deps.deleteForever,
          },
          current,
        );
      });
      if (outcome === 'removed') removed.push(pending.filename);
    } catch (error) {
      console.warn('[b7.pdf] an interrupted import was not removed', error);
    }
  }
  const toast = interruptedImportsToast(removed);
  if (toast !== null) deps.showToast(toast);
  return removed;
}
