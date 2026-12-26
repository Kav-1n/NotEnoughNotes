/**
 * Insert a PDF's pages into the open notebook (B7 item 3, `pdf.insertPages`). Same preflight and `D5` order as an
 * import; the pages are written in batches inside one `history.group` (one undo step; its busy lock pauses the tools
 * only while the batches run, after the slow preflight). Cancel or any failure leaves the notebook exactly as it was.
 */
import type { EngineExtensionContext, HistoryMeta } from '@/engine';
import type { Scheduler } from '@/lib/scheduler';
import type { PlatformBridge } from '@/platform';
import type { BlobStore } from '@/storage';
import { formatNumber, t } from '@/ui/strings';
import { PDF_ASSET_KIND, PDF_MIME } from './constants';
import { isPdfError, PdfError, toPdfError } from './errors';
import type { PdfHostStore } from './hostStore';
import { runInBatches, withImportBlocker, type IdleBlockerLike } from './import';
import { pageOrders } from './orders';
import { preflightPdf, type Preflight } from './preflight';
import '@/ui/strings/registerEditor';

export interface PdfInsertDeps {
  readonly bridge: Pick<PlatformBridge, 'pickFiles'>;
  readonly blobStore: Pick<BlobStore, 'put'>;
  readonly scheduler: Pick<Scheduler, 'enqueue'>;
  readonly idle: { registerBlocker(blocker: IdleBlockerLike): () => void };
  readonly host: PdfHostStore;
  /** After the insert commits (the text job reads the new pages first). */
  readonly onInserted?: (notebookId: string, blobHash: string) => void;
}

export interface InsertOptions {
  readonly afterPageId?: string | undefined;
  /** Aborts when the editor goes away. */
  readonly signal?: AbortSignal;
  /** Test seam: skip the picker. */
  readonly file?: File;
}

function isReadOnly(ctx: EngineExtensionContext): boolean {
  return ctx.engine.getSnapshot('status').readOnly;
}

function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted ?? false;
}

/** Picks one PDF and inserts its pages after `afterPageId` (default: the current page). Resolves `true` on success. */
export async function insertPdfPages(
  ctx: EngineExtensionContext,
  deps: PdfInsertDeps,
  options: InsertOptions = {},
): Promise<boolean> {
  if (ctx.pages.notebook() === null || isReadOnly(ctx)) return false;
  let file = options.file;
  if (file === undefined) {
    try {
      [file] = await deps.bridge.pickFiles({ accept: [PDF_MIME, '.pdf'], multiple: false });
    } catch {
      return false;
    }
  }
  if (file === undefined || isAborted(options.signal)) return false;
  const picked = file;
  const since = ctx.camera.holdCount;
  return withImportBlocker(deps.idle, async () => {
    let pre: Preflight | null = null;
    try {
      pre = await preflightPdf(
        picked,
        picked.name,
        options.signal ? { signal: options.signal } : {},
      );
      return await writeInsert(ctx, deps, pre, options, since);
    } catch (error) {
      const failure = toPdfError(error);
      if (!isPdfError(failure, 'password-cancelled') && !isPdfError(failure, 'cancelled')) {
        deps.host.showError(picked.name, () => {
          void insertPdfPages(ctx, deps, {
            ...(options.afterPageId !== undefined ? { afterPageId: options.afterPageId } : {}),
            ...(options.signal ? { signal: options.signal } : {}),
          });
        });
      }
      return false;
    } finally {
      pre?.lease.release();
    }
  });
}

async function writeInsert(
  ctx: EngineExtensionContext,
  deps: PdfInsertDeps,
  pre: Preflight,
  options: InsertOptions,
  since: number | undefined,
): Promise<boolean> {
  const nb = ctx.pages.notebook();
  if (nb === null || isReadOnly(ctx) || isAborted(options.signal)) {
    throw new PdfError('cancelled');
  }
  let blobHash: string;
  try {
    blobHash = await deps.blobStore.put(new Blob([pre.bytes], { type: PDF_MIME }), PDF_MIME);
  } catch (error) {
    throw toPdfError(error, 'storage');
  }
  if (ctx.pages.notebook() !== nb || isAborted(options.signal)) {
    throw new PdfError('cancelled');
  }

  // D5: the asset entry exists before any page refers to it. `system` keeps it out of undo, so undoing the insert
  // leaves the entry for GC's unref grace (a redo still finds its blob).
  const prior = nb.asset(blobHash);
  nb.registerAsset(
    { sha256: blobHash, kind: PDF_ASSET_KIND, mime: PDF_MIME, bytes: pre.bytes.byteLength },
    'system',
  );
  const restoreAsset = (): void => {
    try {
      if (prior === null) nb.deleteAsset(blobHash, 'system');
      else if (prior.unrefAt !== undefined) nb.markUnref(blobHash, prior.unrefAt, 'system');
    } catch {
      // The doc closed with the editor; GC's unref sweep handles the entry.
    }
  };

  const list = ctx.pages.list();
  const anchorId = options.afterPageId ?? ctx.pages.currentId();
  const found = anchorId === null ? -1 : list.findIndex((page) => page.id === anchorId);
  const anchorIndex = found >= 0 ? found : list.length - 1;
  const prevOrder = anchorIndex >= 0 ? (list[anchorIndex]?.order ?? null) : null;
  const nextOrder = list[anchorIndex + 1]?.order ?? null;
  const total = pre.pages.length;
  const orders = pageOrders(prevOrder, nextOrder, total);
  const meta: HistoryMeta = {
    pageId: anchorIndex >= 0 ? (list[anchorIndex]?.id ?? null) : null,
    camera: ctx.camera.state(),
    selection: ctx.selection.toMeta(),
  };

  let group: ReturnType<EngineExtensionContext['history']['group']>;
  try {
    group = ctx.history.group(t('pages.insertPdf'));
  } catch {
    restoreAsset();
    throw new PdfError('cancelled');
  }

  const cancel = new AbortController();
  const onOuterAbort = (): void => {
    cancel.abort();
  };
  options.signal?.addEventListener('abort', onOuterAbort, { once: true });
  const progress = deps.host.startProgress(total, () => {
    cancel.abort();
  });
  const created: string[] = [];
  try {
    await runInBatches(
      deps.scheduler,
      total,
      (start, end) => {
        group.run(() => {
          for (let index = start; index < end; index++) {
            const page = pre.pages[index];
            const order = orders[index];
            if (page === undefined || order === undefined) continue;
            const record = nb.pages.create(
              {
                order,
                size: page.size,
                pdf: { blob: blobHash, pageIndex: index, rotation: page.rotation },
              },
              'local',
            );
            created.push(record.id);
          }
        });
        progress.update(end);
      },
      { signal: cancel.signal, label: 'pdf.insert' },
    );
    group.end(meta);
  } catch (error) {
    try {
      group.cancel();
    } finally {
      restoreAsset();
    }
    throw isPdfError(error)
      ? error
      : toPdfError(error, cancel.signal.aborted ? 'cancelled' : 'storage');
  } finally {
    progress.end();
    options.signal?.removeEventListener('abort', onOuterAbort);
  }
  deps.onInserted?.(ctx.notebookId, blobHash);
  const firstId = created[0];
  if (firstId !== undefined && ctx.pages.scrollToPage(firstId, { smooth: true, since }) === false) {
    // The view stayed for the Pencil: say how many pages there are now.
    const current = formatNumber(ctx.pages.indexOf(ctx.pages.currentId() ?? '') + 1);
    ctx.announce(t('editor.pageLabel', { current, total: formatNumber(ctx.pages.list().length) }));
  }
  return true;
}
