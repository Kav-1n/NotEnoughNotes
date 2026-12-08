import type { PaperId } from '@/design/tokens';
import type { PageBackground, PageBackgroundRegistry, TileView } from '@/engine';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { Scheduler } from '@/lib/scheduler';
import { sha256Hex } from '@/lib/sha256';
import {
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  type ModelContext,
  type PageAccessor,
  type PageEntry,
} from '@/model';
import type { PlatformBridge } from '@/platform';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import type { PaperTemplateId } from '@/ui/paper';
// Catalogue guard 5 (P1): this lazy chunk loads the engine (`import('@/engine')` below), whose closure uses editor
// strings and icons, so it registers the editor catalogues itself.
import '@/ui/strings/registerEditor';
import { paperTokensFor, paperTone, resolvePaperId } from './paper';
import { parseTemplateSpec } from './procedural';
import { getPageMarginGeometry } from './sizes';
import {
  drawSchematicDomItem,
  extractDomItemColor,
  type ThumbWorkerDomItem,
  type ThumbWorkerImageItem,
  type ThumbWorkerRequest,
  type ThumbWorkerResult,
} from './worker';

export const THUMB_RENDERER_VERSION = 1;
export const THUMB_DEFAULT_WIDTH_PX = 280;
export const THUMBNAIL_DEBOUNCE_MS = 1_000;
export const MAX_THUMB_MEMORY_ENTRIES = 64;
export const MAX_THUMB_MEMORY_BYTES = 16 * 1024 * 1024; // 16 MB
export const THUMB_WORKER_TIMEOUT_MS = 10_000;
const MAX_WORKER_RETRIES = 3;
const BASE_RETRY_BACKOFF_MS = 500;
const MAX_RETRY_BACKOFF_MS = 10_000;

export interface ThumbnailEntry {
  readonly pageId: string;
  readonly contentKey: string;
  readonly url: string;
  readonly bytes: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly stale: boolean;
}

export interface NotebookCoverMeta {
  readonly paper: PaperId;
  readonly template: PaperTemplateId;
}

export interface ThumbnailServiceDeps {
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly model: ModelContext;
  readonly backgrounds: PageBackgroundRegistry;
  readonly scheduler: Scheduler;
  readonly clock: Clock;
  readonly ids: IdFactory;
  readonly bridge: PlatformBridge;
  readonly createWorker?: () => Worker;
  readonly debounceMs?: number;
  readonly maxEntries?: number;
  readonly maxBytes?: number;
  readonly workerTimeoutMs?: number;
}

export interface ThumbnailService {
  /** Strictly read-only lookup of the currently cached in-memory thumbnail (no LRU mutation). */
  get(pageId: string): ThumbnailEntry | null;
  /** Subscribes to thumbnail updates (including eviction) for `pageId`. */
  subscribe(pageId: string, cb: () => void): Unsubscribe;
  /**
   * Requests a thumbnail for `page` using stale-while-revalidate.
   * Refreshes LRU recency if already cached and schedules all work in the `thumbnails` lane.
   */
  requestPage(page: PageEntry, options?: { readonly immediate?: boolean }): void;
  /** Requests the cover (page 1) thumbnail for a notebook (used by B9 Library cards). */
  requestNotebookCover(notebookId: string): void;
  /** Gets the cached cover thumbnail for a notebook if known. */
  getNotebookCover(notebookId: string): ThumbnailEntry | null;
  /** Gets the cached paper & template placeholder hint for a notebook cover (nit 28). */
  getNotebookCoverMeta(notebookId: string): NotebookCoverMeta | null;
  /** Subscribes to cover thumbnail updates for a notebook. */
  subscribeNotebookCover(notebookId: string, cb: () => void): Unsubscribe;
  /** Marks a page dirty with `>= 1,000 ms` debounce before regenerating on the `thumbnails` lane. */
  invalidatePage(page: PageEntry): void;
  /** Current in-memory LRU stats (for tests & diagnostics). */
  stats(): { readonly entries: number; readonly bytes: number };
  destroy(): void;
}

const textEncoder = new TextEncoder();

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  }
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(rec[k])}`).join(',')}}`;
}

function digestToHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Builds one length-prefixed binary buffer from the page metadata, sorted strokes (raw bytes,
 * no hex string allocation on the main thread), and sorted canonical item JSON, then hashes it
 * with `crypto.subtle.digest('SHA-256', ...)` (falling back to `@/lib/sha256`).
 */
export async function computeThumbContentKey(
  page: Pick<PageEntry, 'size' | 'template' | 'paper' | 'pdf'>,
  accessor: PageAccessor | null,
): Promise<string> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  const pushChunk = (bytes: Uint8Array): void => {
    chunks.push(bytes);
    totalBytes += 4 + bytes.byteLength;
  };

  const pushText = (text: string): void => {
    pushChunk(textEncoder.encode(text));
  };

  pushText(
    `v:${String(THUMB_RENDERER_VERSION)}\nsize:${canonicalJson(page.size)}\npaper:${page.paper}\ntemplate:${canonicalJson(page.template)}\npdf:${canonicalJson(page.pdf ?? null)}`,
  );

  if (accessor !== null) {
    const strokeIds = [...accessor.strokeIds()].sort();
    for (const id of strokeIds) {
      const bytes = accessor.stroke(id);
      if (bytes) {
        pushText(`s:${id}`);
        pushChunk(bytes);
      }
    }
    const items = [...accessor.items()].sort((a, b) => a.id.localeCompare(b.id));
    for (const item of items) {
      pushText(`i:${canonicalJson(item)}`);
    }
  }

  const buffer = new Uint8Array(totalBytes);
  const view = new DataView(buffer.buffer);
  let offset = 0;
  for (const chunk of chunks) {
    view.setUint32(offset, chunk.byteLength, false);
    offset += 4;
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const subtle = (globalThis as { readonly crypto?: { readonly subtle?: SubtleCrypto } }).crypto
    ?.subtle;
  if (typeof subtle?.digest === 'function') {
    const digest = await subtle.digest('SHA-256', buffer);
    return digestToHex(new Uint8Array(digest));
  }
  return sha256Hex(buffer);
}

interface StoredDerivedThumb {
  readonly blob: Blob;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly updatedAt: number;
}

function isStoredDerivedThumb(val: unknown): val is StoredDerivedThumb {
  if (typeof val !== 'object' || val === null) return false;
  const r = val as Record<string, unknown>;
  return r.blob instanceof Blob && typeof r.widthPx === 'number' && typeof r.heightPx === 'number';
}

interface PendingWorkerJob {
  resolve(res: ThumbWorkerResult): void;
  reject(err: Error): void;
  readonly timer: ReturnType<typeof setTimeout>;
}

function previewForTemplate(template: unknown): PaperTemplateId {
  const spec = parseTemplateSpec(template);
  if (spec.kind === 'custom') return 'blank';
  if (
    spec.kind === 'blank' ||
    spec.kind === 'lined' ||
    spec.kind === 'grid' ||
    spec.kind === 'dot' ||
    spec.kind === 'cornell'
  ) {
    return spec.kind;
  }
  if (spec.kind === 'isometric') return 'grid';
  return 'lined';
}

export function createThumbnailService(deps: ThumbnailServiceDeps): ThumbnailService {
  const debounceMs = Math.max(THUMBNAIL_DEBOUNCE_MS, deps.debounceMs ?? THUMBNAIL_DEBOUNCE_MS);
  const maxEntries = deps.maxEntries ?? MAX_THUMB_MEMORY_ENTRIES;
  const maxBytes = deps.maxBytes ?? MAX_THUMB_MEMORY_BYTES;
  const workerTimeoutMs = deps.workerTimeoutMs ?? THUMB_WORKER_TIMEOUT_MS;

  // LRU cache ordered from oldest (first) to most recently used (last).
  const memoryCache = new Map<string, ThumbnailEntry>();
  let totalMemoryBytes = 0;

  const pageListeners = new Map<string, Set<() => void>>();
  const coverPageMap = new Map<string, string>(); // notebookId -> page1Id
  const coverMetaMap = new Map<string, NotebookCoverMeta>();
  const coverListeners = new Map<string, Set<() => void>>();
  const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const workerRetryCounts = new Map<string, number>();
  const inFlightPages = new Set<string>();
  const pendingRerunPages = new Set<string>();
  const latestPages = new Map<string, PageEntry>();

  let worker: Worker | null = null;
  const workerJobs = new Map<string, PendingWorkerJob>();
  let destroyed = false;
  const isDestroyed = (): boolean => destroyed;

  const notifyPage = (pageId: string): void => {
    const set = pageListeners.get(pageId);
    if (set) {
      for (const cb of [...set]) cb();
    }
    for (const [nbId, pId] of coverPageMap) {
      if (pId === pageId) {
        const cSet = coverListeners.get(nbId);
        if (cSet) {
          for (const cb of [...cSet]) cb();
        }
      }
    }
  };

  const notifyCover = (notebookId: string): void => {
    const cSet = coverListeners.get(notebookId);
    if (cSet) {
      for (const cb of [...cSet]) cb();
    }
  };

  const revokeUrlSafe = (url: string): void => {
    if (
      typeof URL !== 'undefined' &&
      typeof URL.revokeObjectURL === 'function' &&
      url.startsWith('blob:')
    ) {
      URL.revokeObjectURL(url);
    }
  };

  const createObjectUrlSafe = (blob: Blob): string => {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return URL.createObjectURL(blob);
    }
    return `data:${blob.type || 'image/png'};base64,`;
  };

  const evictIfNeeded = (): void => {
    const evictedIds: string[] = [];
    while (memoryCache.size > maxEntries || totalMemoryBytes > maxBytes) {
      const oldestKey = memoryCache.keys().next().value;
      if (oldestKey === undefined) break;
      const entry = memoryCache.get(oldestKey);
      memoryCache.delete(oldestKey);
      if (entry) {
        totalMemoryBytes = Math.max(0, totalMemoryBytes - entry.bytes);
        revokeUrlSafe(entry.url);
        evictedIds.push(oldestKey);
      }
    }
    for (const id of evictedIds) {
      notifyPage(id);
    }
  };

  const putMemory = (entry: ThumbnailEntry): void => {
    const prev = memoryCache.get(entry.pageId);
    if (prev) {
      memoryCache.delete(entry.pageId);
      totalMemoryBytes = Math.max(0, totalMemoryBytes - prev.bytes);
      if (prev.url !== entry.url) {
        revokeUrlSafe(prev.url);
      }
    }
    memoryCache.set(entry.pageId, entry);
    totalMemoryBytes += entry.bytes;
    evictIfNeeded();
    notifyPage(entry.pageId);
  };

  /**
   * Schedules a single step on the `thumbnails` lane so E4 contact pause holds between steps.
   */
  const runInThumbLane = <T>(label: string, fn: () => T | Promise<T>): Promise<T | null> => {
    if (destroyed) return Promise.resolve(null);
    return new Promise<T | null>((resolve, reject) => {
      void deps.scheduler
        .enqueue({
          lane: 'thumbnails',
          label,
          run() {
            if (destroyed) {
              resolve(null);
              return false;
            }
            Promise.resolve()
              .then(fn)
              .then(
                (val) => {
                  resolve(destroyed ? null : val);
                },
                (err: unknown) => {
                  reject(err instanceof Error ? err : new Error(String(err)));
                },
              );
            return false;
          },
        })
        .catch(() => {
          resolve(null);
        });
    });
  };

  const restartWorker = (reason: string): void => {
    const prevWorker = worker;
    worker = null;
    for (const [id, job] of workerJobs) {
      clearTimeout(job.timer);
      workerJobs.delete(id);
      job.reject(new Error(reason));
    }
    try {
      prevWorker?.terminate();
    } catch {
      // Ignore terminate errors.
    }
  };

  const getWorker = (): Worker | null => {
    if (destroyed || !deps.bridge.caps.offscreenCanvas || !deps.createWorker) return null;
    if (worker) return worker;
    try {
      const w = deps.createWorker();
      w.onmessage = (ev: MessageEvent<unknown>) => {
        const msg = ev.data as {
          readonly id?: string;
          readonly ok?: boolean;
          readonly result?: ThumbWorkerResult;
          readonly error?: string;
        } | null;
        if (!msg || typeof msg.id !== 'string') return;
        const job = workerJobs.get(msg.id);
        if (!job) return;
        clearTimeout(job.timer);
        workerJobs.delete(msg.id);
        if (msg.ok && msg.result) {
          job.resolve(msg.result);
        } else {
          job.reject(new Error(msg.error ?? 'Worker render failed'));
        }
      };
      w.onerror = () => {
        restartWorker('Thumbnail worker error');
      };
      worker = w;
      return worker;
    } catch {
      return null;
    }
  };

  const readNewestDerived = async (
    pageId: string,
  ): Promise<{ readonly contentKey: string; readonly record: StoredDerivedThumb } | null> => {
    try {
      return await deps.store.tx(['derived'], 'readonly', async (tx) => {
        const store = tx.objectStore('derived');
        const range =
          typeof IDBKeyRange !== 'undefined'
            ? IDBKeyRange.bound(['thumb', pageId, ''], ['thumb', pageId, '\uffff'])
            : undefined;
        const keys = await store.getAllKeys(range);
        let best: { contentKey: string; record: StoredDerivedThumb } | null = null;
        for (const k of keys) {
          if (
            !Array.isArray(k) ||
            k[0] !== 'thumb' ||
            k[1] !== pageId ||
            typeof k[2] !== 'string'
          ) {
            continue;
          }
          const val = await store.get(k);
          if (!isStoredDerivedThumb(val)) continue;
          if (!best || val.updatedAt >= best.record.updatedAt) {
            best = { contentKey: k[2], record: val };
          }
        }
        return best;
      });
    } catch {
      return null;
    }
  };

  const writeDerivedAndPrune = async (
    pageId: string,
    contentKey: string,
    record: StoredDerivedThumb,
  ): Promise<void> => {
    try {
      await deps.store.tx(
        ['derived'],
        'readwrite',
        async (tx) => {
          const store = tx.objectStore('derived');
          const range =
            typeof IDBKeyRange !== 'undefined'
              ? IDBKeyRange.bound(['thumb', pageId, ''], ['thumb', pageId, '\uffff'])
              : undefined;
          const existingKeys = await store.getAllKeys(range);
          for (const k of existingKeys) {
            if (Array.isArray(k) && k[0] === 'thumb' && k[1] === pageId && k[2] !== contentKey) {
              await store.delete(k);
            }
          }
          await store.put(record, ['thumb', pageId, contentKey]);
        },
        { durability: 'relaxed' },
      );
    } catch {
      // Derived cache writes are best-effort and rebuildable.
    }
  };

  const decodeBlobBitmap = async (sha: string): Promise<ImageBitmap | null> => {
    if (typeof createImageBitmap !== 'function') return null;
    const b = await deps.blobStore.get(sha);
    if (!b) return null;
    try {
      return await createImageBitmap(b);
    } catch {
      return null;
    }
  };

  const renderFallback = async (
    page: PageEntry,
    accessor: PageAccessor | null,
  ): Promise<ThumbWorkerResult | null> => {
    const { renderPageToCanvas, renderedPageSize } = await import('@/engine');
    const zoom = THUMB_DEFAULT_WIDTH_PX / Math.max(1, page.size.w);
    const { widthPx, heightPx } = renderedPageSize(page, zoom, 1);

    let canvas: HTMLCanvasElement | OffscreenCanvas;
    let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (typeof OffscreenCanvas !== 'undefined') {
      canvas = new OffscreenCanvas(widthPx, heightPx);
      ctx = canvas.getContext('2d');
    } else if (typeof document !== 'undefined') {
      canvas = document.createElement('canvas');
      canvas.width = widthPx;
      canvas.height = heightPx;
      ctx = canvas.getContext('2d');
    } else {
      return null;
    }
    if (!ctx) return null;

    // Issue 17: for custom templates, await bitmap decode before drawing and never cache a pending result.
    const spec = parseTemplateSpec(page.template);
    let preDecodedCustom: ImageBitmap | null = null;
    if (spec.kind === 'custom' && page.pdf === undefined) {
      preDecodedCustom = await decodeBlobBitmap(spec.blob);
    }

    const bgFactory = deps.backgrounds.current(page.pdf !== undefined ? 'pdf' : 'template');
    const rawBg = bgFactory
      ? bgFactory.create({
          invalidate: () => undefined,
          paperVar: () => '',
        })
      : null;

    const pendingState = { seen: false };
    const trackedBg: PageBackground | null = rawBg
      ? {
          tone: rawBg.tone.bind(rawBg),
          render(
            drawCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
            drawPage: PageEntry,
            view: TileView,
          ) {
            if (preDecodedCustom && spec.kind === 'custom') {
              const tokens = paperTokensFor(drawPage.paper);
              drawCtx.fillStyle = tokens.surface;
              drawCtx.fillRect(0, 0, drawPage.size.w, drawPage.size.h);
              const geom = getPageMarginGeometry(drawPage);
              drawCtx.drawImage(preDecodedCustom, 0, 0, geom.baseWidthPt, geom.heightPt);
              return 'done' as const;
            }
            const status = rawBg.render(drawCtx, drawPage, view);
            if (status === 'pending') {
              pendingState.seen = true;
            }
            return status;
          },
          release: rawBg.release.bind(rawBg),
          destroy: rawBg.destroy.bind(rawBg),
        }
      : null;

    try {
      renderPageToCanvas(ctx, page, zoom, {
        accessor,
        background: trackedBg,
        dpr: 1,
      });

      if (pendingState.seen) {
        return null;
      }

      // Draw schematic DOM items on fallback path too (N9).
      if (accessor !== null) {
        const tokens = paperTokensFor(page.paper);
        const mode = paperTone(page.paper);
        ctx.save();
        ctx.scale(zoom, zoom);
        for (const item of accessor.items()) {
          if (item.kind === 'text' && 'style' in item) {
            drawSchematicDomItem(
              ctx,
              { frame: item.frame, color: extractDomItemColor(item.style) },
              mode,
              tokens.surface,
            );
          }
        }
        ctx.restore();
      }
    } finally {
      trackedBg?.destroy();
      preDecodedCustom?.close();
    }

    let blob: Blob;
    if ('convertToBlob' in canvas) {
      blob = await canvas.convertToBlob({ type: 'image/png' });
    } else {
      blob = await new Promise<Blob>((resolve) => {
        canvas.toBlob((b) => {
          resolve(b ?? new Blob([], { type: 'image/png' }));
        }, 'image/png');
      });
    }
    return { blob, widthPx, heightPx };
  };

  const renderViaWorker = async (
    w: Worker,
    page: PageEntry,
    accessor: PageAccessor | null,
  ): Promise<ThumbWorkerResult> => {
    const transferables: Transferable[] = [];

    let customTemplateBitmap: ImageBitmap | null = null;
    const spec = parseTemplateSpec(page.template);
    if (spec.kind === 'custom') {
      customTemplateBitmap = await decodeBlobBitmap(spec.blob);
      if (customTemplateBitmap) {
        transferables.push(customTemplateBitmap);
      }
    }

    const strokes: Uint8Array[] = [];
    const imageItems: ThumbWorkerImageItem[] = [];
    const domItems: ThumbWorkerDomItem[] = [];

    if (accessor !== null) {
      for (const id of accessor.strokeIds()) {
        const bytes = accessor.stroke(id);
        if (bytes) strokes.push(new Uint8Array(bytes));
      }
      for (const item of accessor.items()) {
        if (item.kind === 'image' && 'blob' in item) {
          const bitmap = await decodeBlobBitmap(item.blob);
          if (bitmap) {
            transferables.push(bitmap);
            imageItems.push({ frame: item.frame, crop: item.crop, bitmap });
          }
        } else if (item.kind === 'text' && 'style' in item) {
          domItems.push({ frame: item.frame, color: extractDomItemColor(item.style) });
        }
      }
    }

    const payload: ThumbWorkerRequest = {
      page: { size: page.size, paper: page.paper, template: page.template },
      thumbWidthPx: THUMB_DEFAULT_WIDTH_PX,
      customTemplateBitmap,
      strokes,
      imageItems,
      domItems,
    };

    const jobId = deps.ids.newId();
    return new Promise<ThumbWorkerResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (workerJobs.has(jobId)) {
          restartWorker(`Thumbnail worker timeout after ${String(workerTimeoutMs)}ms`);
        }
      }, workerTimeoutMs);
      workerJobs.set(jobId, { resolve, reject, timer });
      try {
        w.postMessage({ id: jobId, type: 'thumb.render', payload }, transferables);
      } catch (err) {
        clearTimeout(timer);
        workerJobs.delete(jobId);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  };

  const scheduleRetry = (page: PageEntry, attempt: number): void => {
    if (destroyed) return;
    const prev = retryTimers.get(page.id);
    if (prev !== undefined) clearTimeout(prev);
    const delay = Math.min(MAX_RETRY_BACKOFF_MS, BASE_RETRY_BACKOFF_MS * 2 ** (attempt - 1));
    const timer = setTimeout(() => {
      retryTimers.delete(page.id);
      if (destroyed) return;
      const latest = latestPages.get(page.id) ?? page;
      void revalidatePage(latest);
    }, delay);
    retryTimers.set(page.id, timer);
  };

  const revalidatePage = async (page: PageEntry): Promise<void> => {
    if (destroyed) return;
    if (inFlightPages.has(page.id)) {
      latestPages.set(page.id, page);
      pendingRerunPages.add(page.id);
      return;
    }
    inFlightPages.add(page.id);

    let scheduledWorkerRetry = false;
    try {
      // Step 1: IDB cache read inside thumbnails lane (yields to E4 contact pause).
      const cachedDerived = await runInThumbLane(`thumbs.cache:${page.id}`, () =>
        readNewestDerived(page.id),
      );
      if (isDestroyed()) return;

      if (cachedDerived && !memoryCache.has(page.id)) {
        putMemory({
          pageId: page.id,
          contentKey: cachedDerived.contentKey,
          url: createObjectUrlSafe(cachedDerived.record.blob),
          bytes: cachedDerived.record.blob.size,
          widthPx: cachedDerived.record.widthPx,
          heightPx: cachedDerived.record.heightPx,
          stale: true,
        });
      }

      // Step 2: Open page doc inside thumbnails lane.
      const pDocId = pageDocId(page.id);
      const doc = await runInThumbLane(`thumbs.open:${page.id}`, () => deps.docStore.open(pDocId));
      if (!doc) return;

      let contentKey: string | null = null;
      let rendered: ThumbWorkerResult | null = null;

      try {
        const accessor = pageOf(doc, deps.model);

        // Step 3: Compute contentKey inside thumbnails lane (length-prefixed binary hash).
        contentKey = await runInThumbLane(`thumbs.hash:${page.id}`, () =>
          computeThumbContentKey(page, accessor),
        );
        if (isDestroyed() || contentKey === null) return;

        if (cachedDerived?.contentKey === contentKey) {
          const mem = memoryCache.get(page.id);
          if (mem?.contentKey === contentKey && mem.stale) {
            putMemory({ ...mem, stale: false });
          } else if (!mem) {
            putMemory({
              pageId: page.id,
              contentKey,
              url: createObjectUrlSafe(cachedDerived.record.blob),
              bytes: cachedDerived.record.blob.size,
              widthPx: cachedDerived.record.widthPx,
              heightPx: cachedDerived.record.heightPx,
              stale: false,
            });
          }
          workerRetryCounts.delete(page.id);
          return;
        }

        // Step 4: Render inside thumbnails lane (one page per lane task).
        const renderOutcome = await runInThumbLane(`thumbs.render:${page.id}`, async () => {
          const useWorker = deps.bridge.caps.offscreenCanvas && page.pdf === undefined;
          const activeWorker = useWorker ? getWorker() : null;
          if (activeWorker) {
            try {
              const res = await renderViaWorker(activeWorker, page, accessor);
              workerRetryCounts.delete(page.id);
              return { kind: 'ok' as const, result: res };
            } catch {
              const nextAttempt = (workerRetryCounts.get(page.id) ?? 0) + 1;
              if (nextAttempt <= MAX_WORKER_RETRIES) {
                workerRetryCounts.set(page.id, nextAttempt);
                return { kind: 'retry' as const, attempt: nextAttempt };
              }
              workerRetryCounts.delete(page.id);
              const fb = await renderFallback(page, accessor);
              return { kind: 'ok' as const, result: fb };
            }
          }
          const fb = await renderFallback(page, accessor);
          return { kind: 'ok' as const, result: fb };
        });

        if (isDestroyed() || !renderOutcome) return;
        if (renderOutcome.kind === 'retry') {
          scheduledWorkerRetry = true;
          scheduleRetry(page, renderOutcome.attempt);
          return;
        }
        rendered = renderOutcome.result;
      } finally {
        deps.docStore.release(pDocId);
      }

      if (isDestroyed() || !rendered) return;

      const finalKey = contentKey;
      const finalRendered = rendered;

      // Step 5: Store in IDB and publish to memory cache inside thumbnails lane.
      await runInThumbLane(`thumbs.store:${page.id}`, async () => {
        await writeDerivedAndPrune(page.id, finalKey, {
          blob: finalRendered.blob,
          widthPx: finalRendered.widthPx,
          heightPx: finalRendered.heightPx,
          updatedAt: deps.clock.now(),
        });
        if (isDestroyed()) return;
        putMemory({
          pageId: page.id,
          contentKey: finalKey,
          url: createObjectUrlSafe(finalRendered.blob),
          bytes: finalRendered.blob.size,
          widthPx: finalRendered.widthPx,
          heightPx: finalRendered.heightPx,
          stale: false,
        });
      });
    } catch {
      // Best-effort thumbnail pipeline; ignore transient or teardown store errors.
    } finally {
      inFlightPages.delete(page.id);
      const canRerun = !isDestroyed() && !scheduledWorkerRetry;
      if (canRerun && pendingRerunPages.delete(page.id)) {
        const latest = latestPages.get(page.id) ?? page;
        void revalidatePage(latest);
      }
    }
  };

  return {
    get(pageId: string): ThumbnailEntry | null {
      return memoryCache.get(pageId) ?? null;
    },

    subscribe(pageId: string, cb: () => void): Unsubscribe {
      let set = pageListeners.get(pageId);
      if (!set) {
        set = new Set();
        pageListeners.set(pageId, set);
      }
      set.add(cb);
      return () => {
        set.delete(cb);
        if (set.size === 0) pageListeners.delete(pageId);
      };
    },

    requestPage(page: PageEntry): void {
      if (destroyed) return;
      latestPages.set(page.id, page);
      // Refresh LRU recency on request (not in get()).
      const existing = memoryCache.get(page.id);
      if (existing) {
        memoryCache.delete(page.id);
        memoryCache.set(page.id, existing);
      }
      void revalidatePage(page);
    },

    requestNotebookCover(notebookId: string): void {
      if (destroyed) return;
      void runInThumbLane(`thumbs.cover:${notebookId}`, async () => {
        const nbDocId = notebookDocId(notebookId);
        const doc = await deps.docStore.open(nbDocId);
        let firstPage: PageEntry | undefined;
        try {
          const nb = notebookOf(doc, deps.model);
          firstPage = nb.pages.list()[0];
          if (!firstPage || destroyed) return;
          coverPageMap.set(notebookId, firstPage.id);
          coverMetaMap.set(notebookId, {
            paper: resolvePaperId(firstPage.paper),
            template: previewForTemplate(firstPage.template),
          });
          notifyCover(notebookId);
        } finally {
          deps.docStore.release(nbDocId);
        }
        if (!isDestroyed()) {
          await revalidatePage(firstPage);
        }
      });
    },

    getNotebookCover(notebookId: string): ThumbnailEntry | null {
      const pageId = coverPageMap.get(notebookId);
      return pageId ? (memoryCache.get(pageId) ?? null) : null;
    },

    getNotebookCoverMeta(notebookId: string): NotebookCoverMeta | null {
      return coverMetaMap.get(notebookId) ?? null;
    },

    subscribeNotebookCover(notebookId: string, cb: () => void): Unsubscribe {
      let set = coverListeners.get(notebookId);
      if (!set) {
        set = new Set();
        coverListeners.set(notebookId, set);
      }
      set.add(cb);
      return () => {
        set.delete(cb);
        if (set.size === 0) coverListeners.delete(notebookId);
      };
    },

    invalidatePage(page: PageEntry): void {
      if (destroyed) return;
      latestPages.set(page.id, page);
      const prevTimer = debounceTimers.get(page.id);
      if (prevTimer !== undefined) {
        clearTimeout(prevTimer);
      }
      const timer = setTimeout(() => {
        debounceTimers.delete(page.id);
        const current = latestPages.get(page.id) ?? page;
        void revalidatePage(current);
      }, debounceMs);
      debounceTimers.set(page.id, timer);
    },

    stats(): { readonly entries: number; readonly bytes: number } {
      return { entries: memoryCache.size, bytes: totalMemoryBytes };
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      for (const timer of debounceTimers.values()) {
        clearTimeout(timer);
      }
      debounceTimers.clear();
      for (const timer of retryTimers.values()) {
        clearTimeout(timer);
      }
      retryTimers.clear();
      workerRetryCounts.clear();
      pendingRerunPages.clear();
      restartWorker('ThumbnailService destroyed');
      for (const entry of memoryCache.values()) {
        revokeUrlSafe(entry.url);
      }
      memoryCache.clear();
      totalMemoryBytes = 0;
      pageListeners.clear();
      coverListeners.clear();
      coverPageMap.clear();
      coverMetaMap.clear();
      latestPages.clear();
    },
  };
}
