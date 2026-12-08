/**
 * PDF import as new notebooks (B7 item 2, `PDF-1`, ADR-0005 §2). Loaded by the PDF boot's `importPdfNotebooks` with a
 * literal `import()`. Writes follow `D5` (blob and asset before any page refers to them) and publish the library entry
 * last, after the notebook doc is durable, so a failed or interrupted import never shows a half-built notebook.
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
import { preflightPdf, type Preflight } from './preflight';

export interface IdleBlockerLike {
  readonly id: string;
  isBusy(): boolean;
  subscribe(listener: () => void): () => void;
}

export interface PdfLibraryDeps {
  readonly bridge: Pick<PlatformBridge, 'pickFiles'>;
  readonly blobStore: Pick<BlobStore, 'put'>;
  readonly docStore: Pick<DocStore, 'open' | 'release' | 'flush'>;
  readonly model: ModelContext;
  readonly ids: { newId(): string };
  readonly scheduler: Pick<Scheduler, 'enqueue'>;
  readonly idle: { registerBlocker(blocker: IdleBlockerLike): () => void };
  readonly library: { readonly accessor: LibraryAccessor };
  readonly prefs: { readonly accessor: { get(key: string): unknown } };
}

export interface PdfImportRequest {
  readonly folderId: string | null;
  /** Opens the imported notebook (`#/n/<id>`). */
  readonly open: (notebookId: string) => void;
  /** The PDF host: password dialog, progress and error pills. */
  readonly host: PdfHostStore;
  /** After each notebook is published (the text job extracts its pages first). */
  readonly onImported?: (notebookId: string, blobHash: string) => void;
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

/**
 * Writes one preflighted PDF as a new notebook and returns its id. Order: blob → notebook doc (meta and asset, then
 * pages in batches) → flush → library entry, so the Library never lists a partial notebook. A blob written before a
 * failure is unreferenced and blob GC collects it. A failure or reload after the first doc write leaves an unlisted
 * `nb:` doc that keeps its blob: storage has no call that discards an unpublished doc, and ADR-0003 §10's orphan rule
 * may later re-link it as "Recovered notebook" (docs/notes/B7.md, open issues).
 */
export async function writePdfNotebook(
  deps: PdfLibraryDeps,
  pre: Preflight,
  folderId: string | null,
  title: string,
  onProgress?: WriteProgress,
): Promise<string> {
  let blobHash: string;
  try {
    blobHash = await deps.blobStore.put(new Blob([pre.bytes], { type: PDF_MIME }), PDF_MIME);
  } catch (error) {
    throw toPdfError(error, 'storage');
  }
  const id = deps.ids.newId();
  const docId = notebookDocId(id);
  const doc = await deps.docStore.open(docId);
  try {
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
    await runInBatches(deps.scheduler, total, (start, end) => {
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
      onProgress?.(end, total);
    });
    // The pages must be durable before the notebook appears in the library.
    await deps.docStore.flush();
    const lib = deps.library.accessor;
    const folder =
      folderId !== null && lib.folders.list().some((entry) => entry.id === folderId)
        ? folderId
        : null;
    lib.create({ id, title, folder, cover: { kind: 'page1' }, pageCount: total }, 'local');
    deps.docStore.flush().catch(() => undefined);
    return id;
  } finally {
    deps.docStore.release(docId);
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

/** Imports the given files, one notebook each, in order. Returns the ids of the notebooks created. */
export async function importPdfFiles(
  deps: PdfLibraryDeps,
  files: readonly File[],
  request: PdfImportRequest,
  untitled: string,
): Promise<string[]> {
  const created: string[] = [];
  await withImportBlocker(deps.idle, async () => {
    for (const file of files) {
      const filename = file.name;
      let pre: Preflight | null = null;
      try {
        pre = await preflightPdf(file, filename);
        const progress = request.host.startProgress(pre.pages.length);
        try {
          const title = pre.title.length > 0 ? pre.title : untitled;
          const id = await writePdfNotebook(deps, pre, request.folderId, title, (done) => {
            progress.update(done);
          });
          created.push(id);
          request.onImported?.(id, pre.blobHash);
        } finally {
          progress.end();
        }
      } catch (error) {
        if (isPdfError(error, 'password-cancelled') || isPdfError(error, 'cancelled')) continue;
        request.host.showError(filename, () => {
          void pickAndImportPdfs(deps, request, untitled);
        });
      } finally {
        pre?.lease.release();
      }
    }
  });
  const first = created[0];
  if (first !== undefined) request.open(first);
  return created;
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
