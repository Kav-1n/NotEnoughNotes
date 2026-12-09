/**
 * PDF import as new notebooks (B7 item 2, `PDF-1`, ADR-0005 §2). Loaded by the PDF boot's `importPdfNotebooks` with a
 * literal `import()`. Writes follow `D5` (blob and asset before any page refers to them) and publish the library entry
 * last, after the notebook doc is durable, so a failed or interrupted import never shows a half-built notebook. The
 * pending-import journal (`pendingImports.ts`, fix round 1) makes sure none of it stays behind either.
 */
import { PAPER_TOKENS } from '@/design/tokens';
import type { Scheduler } from '@/lib/scheduler';
import {
  DEFAULT_PAGE_SIZE,
  notebookDocId,
  notebookOf,
  type LibraryAccessor,
  type ModelContext,
  type NotebookDefaults,
  type PageSize,
} from '@/model';
import type { PlatformBridge } from '@/platform';
import type { BlobStore, DocStore } from '@/storage';
import { PDF_ASSET_KIND, PDF_IMPORT_BATCH, PDF_MIME } from './constants';
import { isPdfError, PdfError, toPdfError } from './errors';
import type { PdfHostStore } from './hostStore';
import { pageOrders } from './orders';
import {
  defaultPdfLocks,
  discardPendingImport,
  holdImportLock,
  pendingImportJournal,
  type DeleteForever,
  type PdfLockManager,
  type PendingImportServices,
  type PendingPdfImport,
} from './pendingImports';
import { preflightPdf, type Preflight } from './preflight';

export interface IdleBlockerLike {
  readonly id: string;
  isBusy(): boolean;
  subscribe(listener: () => void): () => void;
}

/** What the import reads from `AppServices` (`store` and `device` hold the pending-import journal). */
export interface PdfLibraryDeps extends PendingImportServices {
  readonly bridge: Pick<PlatformBridge, 'pickFiles'>;
  readonly blobStore: Pick<BlobStore, 'put'>;
  readonly docStore: Pick<DocStore, 'open' | 'release' | 'flush'>;
  readonly model: ModelContext;
  readonly ids: { newId(): string };
  readonly scheduler: Pick<Scheduler, 'enqueue'>;
  readonly idle: { registerBlocker(blocker: IdleBlockerLike): () => void };
  readonly library: { readonly accessor: LibraryAccessor };
  readonly prefs: { readonly accessor: { get(key: string): unknown } };
  /** Test seam: the Web Locks manager (default `navigator.locks`; null runs without locks). */
  readonly locks?: PdfLockManager | null;
}

export interface PdfImportRequest {
  readonly folderId: string | null;
  /** Opens the imported notebook (`#/n/<id>`). */
  readonly open: (notebookId: string) => void;
  /** The PDF host: password dialog, progress and error pills. */
  readonly host: PdfHostStore;
  /** After each notebook is published (the text job extracts its pages first). */
  readonly onImported?: (notebookId: string, blobHash: string) => void;
  /** Compose's permanent delete, which removes a failed or cancelled import's notebook. */
  readonly deleteForever: DeleteForever;
  /** Cancels the import: the notebook being written is removed and the remaining files are skipped. */
  readonly signal?: AbortSignal;
}

/** Runs `write(start, end)` over `[0, total)` in batches on the scheduler's visible lane (one batch per slice). */
export async function runInBatches(
  scheduler: Pick<Scheduler, 'enqueue'>,
  total: number,
  write: (start: number, end: number) => void,
  options: { readonly batch?: number; readonly signal?: AbortSignal; readonly label?: string } = {},
): Promise<void> {
  const batch = Math.max(1, options.batch ?? PDF_IMPORT_BATCH);
  let next = 0;
  if (total <= 0) return;
  await scheduler.enqueue(
    {
      lane: 'visible',
      label: options.label ?? 'pdf.import',
      run() {
        if (options.signal?.aborted === true) return false;
        const end = Math.min(total, next + batch);
        write(next, end);
        next = end;
        return next < total;
      },
    },
    options.signal,
  );
  if (next < total) throw new PdfError('cancelled');
}

/** The notebook defaults for an imported PDF: page 1's size, the user's template and paper. */
export function importDefaults(
  prefs: { get(key: string): unknown },
  firstSize: PageSize,
): NotebookDefaults {
  const raw: unknown = prefs.get('defaults');
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const template = record.template ?? { kind: 'lined' };
  const paper =
    typeof record.paper === 'string' && Object.hasOwn(PAPER_TOKENS, record.paper)
      ? record.paper
      : 'white';
  const size =
    Number.isFinite(firstSize.w) &&
    Number.isFinite(firstSize.h) &&
    firstSize.w > 0 &&
    firstSize.h > 0
      ? firstSize
      : DEFAULT_PAGE_SIZE;
  return { size, template, paper };
}

export type WriteProgress = (done: number, total: number) => void;

function throwIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new PdfError('cancelled');
}

export interface WritePdfOptions {
  readonly folderId: string | null;
  readonly title: string;
  /** The picked file's name: the journal keeps it for the next launch's notice. */
  readonly filename: string;
  readonly deleteForever: DeleteForever;
  readonly onProgress?: WriteProgress;
  readonly signal?: AbortSignal;
}

/**
 * Writes one preflighted PDF as a new notebook and returns its id. Order: blob → journal entry (read back) → notebook
 * doc (meta and asset, then pages in batches) → flush → library entry → flush → journal entry dropped, so the Library
 * never lists a partial notebook and no notebook doc is ever left without either a durable library entry or a journal
 * entry (nothing for ADR-0003 §10's orphan rule to re-link). On a failure or a cancel the doc handle is released and
 * the notebook deleted for good before the error is rethrown; after a reload the next launch's sweep (`importSweep.ts`)
 * deletes it, unless the Library lists it (the reload came after the library entry was written). Either way the blob
 * is left unreferenced and blob GC collects it. The notebook's import lock is held throughout, so no other tab's sweep
 * touches a running import. The notebook opens only after its journal entry is gone, so no sweep can delete what the
 * user has written in it.
 */
export async function writePdfNotebook(
  deps: PdfLibraryDeps,
  pre: Preflight,
  options: WritePdfOptions,
): Promise<string> {
  throwIfCancelled(options.signal);
  let blobHash: string;
  try {
    blobHash = await deps.blobStore.put(new Blob([pre.bytes], { type: PDF_MIME }), PDF_MIME);
  } catch (error) {
    throw toPdfError(error, 'storage');
  }
  const locks = deps.locks === undefined ? defaultPdfLocks() : deps.locks;
  const journal = pendingImportJournal(deps, locks);
  const id = deps.ids.newId();
  const docId = notebookDocId(id);
  const pending: PendingPdfImport = {
    notebookId: id,
    filename: options.filename,
    startedAt: deps.model.clock.now(),
  };
  const releaseLock = await holdImportLock(locks, id);
  let opened = false;
  let released = false;
  let published = false;
  const releaseDoc = (): void => {
    if (!opened || released) return;
    released = true;
    deps.docStore.release(docId);
  };
  try {
    await journal.put(pending);
    const doc = await deps.docStore.open(docId);
    opened = true;
    const nb = notebookOf(doc, deps.model);
    const first = pre.pages[0];
    const defaults = importDefaults(deps.prefs.accessor, first ? first.size : DEFAULT_PAGE_SIZE);
    doc.transact(() => {
      nb.ensureMeta({ notebookId: id, defaults }, 'local');
      nb.registerAsset(
        { sha256: blobHash, kind: PDF_ASSET_KIND, mime: PDF_MIME, bytes: pre.bytes.byteLength },
        'local',
      );
    }, 'local');
    const total = pre.pages.length;
    const orders = pageOrders(null, null, total);
    await runInBatches(
      deps.scheduler,
      total,
      (start, end) => {
        doc.transact(() => {
          for (let index = start; index < end; index++) {
            const page = pre.pages[index];
            const order = orders[index];
            if (page === undefined || order === undefined) continue;
            nb.pages.create(
              {
                order,
                size: page.size,
                pdf: { blob: blobHash, pageIndex: index, rotation: page.rotation },
              },
              'local',
            );
          }
        }, 'local');
        options.onProgress?.(end, total);
      },
      options.signal === undefined ? {} : { signal: options.signal },
    );
    // The pages must be durable before the notebook appears in the library.
    await deps.docStore.flush();
    throwIfCancelled(options.signal);
    const lib = deps.library.accessor;
    const { folderId } = options;
    const folder =
      folderId !== null && lib.folders.list().some((entry) => entry.id === folderId)
        ? folderId
        : null;
    lib.create(
      { id, title: options.title, folder, cover: { kind: 'page1' }, pageCount: total },
      'local',
    );
    published = true;
    // The journal entry goes once the library entry is durable. A failure here keeps the notebook: if the library
    // entry never lands, the worst left is a complete notebook doc that the orphan rule re-links.
    await deps.docStore.flush().catch(() => undefined);
    await journal.remove(id).catch(() => undefined);
    return id;
  } catch (error) {
    releaseDoc();
    if (!published) {
      try {
        if (opened) {
          await discardPendingImport(
            {
              journal,
              library: deps.library.accessor,
              model: deps.model,
              deleteForever: options.deleteForever,
            },
            pending,
          );
        } else {
          await journal.remove(id);
        }
      } catch {
        // The entry stays in the journal, and the next launch's sweep deletes the notebook.
      }
    }
    throw error;
  } finally {
    releaseDoc();
    releaseLock();
  }
}

let activeImports = 0;
const blockerListeners = new Set<() => void>();
const importBlocker: IdleBlockerLike = {
  id: 'b7.import',
  isBusy: () => activeImports > 0,
  subscribe(listener) {
    blockerListeners.add(listener);
    return () => {
      blockerListeners.delete(listener);
    };
  },
};

function setImporting(delta: number): void {
  activeImports += delta;
  for (const listener of [...blockerListeners]) listener();
}

/** Holds the `'b7.import'` idle blocker while `run` is pending. */
export async function withImportBlocker<T>(
  idle: { registerBlocker(blocker: IdleBlockerLike): () => void },
  run: () => Promise<T>,
): Promise<T> {
  const unregister = idle.registerBlocker(importBlocker);
  setImporting(1);
  try {
    return await run();
  } finally {
    setImporting(-1);
    unregister();
  }
}

/**
 * Imports the given files, one notebook each, in order, and opens the first one created. Returns the ids of the
 * notebooks created. The progress pill's Cancel (or `request.signal`) stops the import: the notebook being written is
 * removed, the other files are skipped and nothing opens (the notebooks already imported stay in the Library).
 */
export async function importPdfFiles(
  deps: PdfLibraryDeps,
  files: readonly File[],
  request: PdfImportRequest,
  untitled: string,
): Promise<string[]> {
  const created: string[] = [];
  const cancel = new AbortController();
  const stop = (): void => {
    cancel.abort();
  };
  if (request.signal?.aborted === true) stop();
  request.signal?.addEventListener('abort', stop, { once: true });
  try {
    await importEach(deps, files, request, untitled, cancel.signal, stop, created);
  } finally {
    request.signal?.removeEventListener('abort', stop);
  }
  const first = created[0];
  if (first !== undefined && !cancel.signal.aborted) request.open(first);
  return created;
}

function importEach(
  deps: PdfLibraryDeps,
  files: readonly File[],
  request: PdfImportRequest,
  untitled: string,
  signal: AbortSignal,
  stop: () => void,
  created: string[],
): Promise<void> {
  // A function, not the property: the cancel can land during any await below.
  const stopped = (): boolean => signal.aborted;
  return withImportBlocker(deps.idle, async () => {
    for (const file of files) {
      if (stopped()) break;
      const filename = file.name;
      let pre: Preflight | null = null;
      try {
        pre = await preflightPdf(file, filename);
        const progress = request.host.startProgress(pre.pages.length, stop);
        try {
          const id = await writePdfNotebook(deps, pre, {
            folderId: request.folderId,
            title: pre.title.length > 0 ? pre.title : untitled,
            filename,
            deleteForever: request.deleteForever,
            onProgress: (done) => {
              progress.update(done);
            },
            signal,
          });
          created.push(id);
          request.onImported?.(id, pre.blobHash);
        } finally {
          progress.end();
        }
      } catch (error) {
        if (stopped()) break;
        if (isPdfError(error, 'password-cancelled') || isPdfError(error, 'cancelled')) continue;
        request.host.showError(filename, () => {
          void pickAndImportPdfs(deps, request, untitled);
        });
      } finally {
        pre?.lease.release();
      }
    }
  });
}

/** The Library's "Import PDF" action: pick one or more PDFs, then import them. */
export async function pickAndImportPdfs(
  deps: PdfLibraryDeps,
  request: PdfImportRequest,
  untitled: string,
): Promise<string[]> {
  let files: File[];
  try {
    files = await deps.bridge.pickFiles({ accept: [PDF_MIME, '.pdf'], multiple: true });
  } catch {
    return [];
  }
  if (files.length === 0) return [];
  return importPdfFiles(deps, files, request, untitled);
}
