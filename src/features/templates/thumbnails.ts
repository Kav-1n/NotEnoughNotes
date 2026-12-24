// Register editor strings/icons for lazy consumers that load thumbnails without the editor entry (P1 guard 5).
import '@/ui/strings/registerEditor';
import type { PaperId } from '@/design/tokens';
import type { PageBackground, PageBackgroundRegistry, TileView } from '@/engine';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { Deadline, Scheduler } from '@/lib/scheduler';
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
import { paperTokensFor, paperTone, resolvePaperId } from './paper';
import { createCanvasPathSink, parseTemplateSpec, renderProceduralTemplate } from './procedural';
import { getPageMarginGeometry, renderMarginExtension } from './sizes';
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
/** A replaced or evicted URL is revoked this much later: an `<img>` may still be loading it (COVER-BLOB). */
export const THUMB_REVOKE_GRACE_MS = 5_000;
/** At most this many URLs wait at once; above it the oldest is revoked at once. */
export const MAX_THUMB_PENDING_REVOKES = 64;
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
  /**
   * B7 (R5b): holds the editor installs, where the `'pdf'` background registers, for one PDF page render; resolves
   * with the release. Covers and thumbnails render in the Library too, where no editor holds them.
   */
  readonly holdEditorInstalls?: () => Promise<() => void>;
}

export interface ThumbnailService {
  /** Strictly read-only lookup of the currently cached in-memory thumbnail (no LRU mutation). */
  get(pageId: string): ThumbnailEntry | null;
  /** Subscribes to thumbnail updates (including eviction) for `pageId`. */
  subscribe(pageId: string, cb: () => void): Unsubscribe;
  /**
   * Requests a thumbnail for `page` using stale-while-revalidate.
   * Refreshes LRU recency if already cached; skips revalidation when already fresh (Nit R13).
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
  /** Raises the LRU entry floor when the navigator window grows (e.g. `wide` 5-col grid, Nit R17). */
  setMinEntries(minCount: number): void;
  /** Current in-memory LRU stats (for tests & diagnostics). */
  stats(): { readonly entries: number; readonly bytes: number; readonly maxEntries: number };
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

function pageMetaFingerprint(page: Pick<PageEntry, 'size' | 'template' | 'paper' | 'pdf'>): string {
  return `${String(page.size.w)}x${String(page.size.h)}|${page.paper}|${canonicalJson(page.template)}|${canonicalJson(page.pdf ?? null)}`;
}

/**
 * Synchronously builds one length-prefixed binary buffer from page metadata, sorted strokes
 * (raw bytes, no hex string allocation on the main thread), and sorted canonical item JSON.
 */
export function buildThumbContentBuffer(
  page: Pick<PageEntry, 'size' | 'template' | 'paper' | 'pdf'>,
  accessor: PageAccessor | null,
): Uint8Array<ArrayBuffer> {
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

  const buffer = new Uint8Array(new ArrayBuffer(totalBytes));
  const view = new DataView(buffer.buffer);
  let offset = 0;
  for (const chunk of chunks) {
    view.setUint32(offset, chunk.byteLength, false);
    offset += 4;
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer;
}

export async function hashThumbContentBuffer(buffer: Uint8Array<ArrayBuffer>): Promise<string> {
  const subtle = (globalThis as { readonly crypto?: { readonly subtle?: SubtleCrypto } }).crypto
    ?.subtle;
  if (typeof subtle?.digest === 'function') {
    const digest = await subtle.digest('SHA-256', buffer);
    return digestToHex(new Uint8Array(digest));
  }
  return sha256Hex(buffer);
}

/**
 * Computes the deterministic `contentKey` for `page` and its `PageAccessor` (N9).
 */
export async function computeThumbContentKey(
  page: Pick<PageEntry, 'size' | 'template' | 'paper' | 'pdf'>,
  accessor: PageAccessor | null,
): Promise<string> {
  const buffer = buildThumbContentBuffer(page, accessor);
  return hashThumbContentBuffer(buffer);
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
  const baseMaxEntries = deps.maxEntries ?? MAX_THUMB_MEMORY_ENTRIES;
  let effectiveMaxEntries = baseMaxEntries;
  const maxBytes = deps.maxBytes ?? MAX_THUMB_MEMORY_BYTES;
  const workerTimeoutMs = deps.workerTimeoutMs ?? THUMB_WORKER_TIMEOUT_MS;

  // LRU cache ordered from oldest (first) to most recently used (last).
  const memoryCache = new Map<string, ThumbnailEntry>();
  let totalMemoryBytes = 0;

  // Generation counter + metadata fingerprint per page so requestPage skips fresh entries (Nit R13).
  const pageGenerations = new Map<string, number>();
  const validatedGenerations = new Map<string, number>();
  const lastRequestedMeta = new Map<string, string>();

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

  /** B7 (R5b): one hold of the editor installs for a PDF page render; a failed load renders without them. */
  const holdPdfInstalls = async (): Promise<(() => void) | null> => {
    if (!deps.holdEditorInstalls) return null;
    try {
      return await deps.holdEditorInstalls();
    } catch {
      return null;
    }
  };

  const bumpGeneration = (pageId: string): number => {
    const next = (pageGenerations.get(pageId) ?? 0) + 1;
    pageGenerations.set(pageId, next);
    return next;
  };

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

  // URLs that have left the cache and are not yet revoked, oldest first.
  const pendingRevokes = new Map<string, ReturnType<typeof setTimeout>>();

  const revokePending = (url: string): void => {
    clearTimeout(pendingRevokes.get(url));
    pendingRevokes.delete(url);
    revokeUrlSafe(url);
  };

  const revokeLater = (url: string): void => {
    if (!url.startsWith('blob:')) return;
    const oldest = pendingRevokes.keys().next().value;
    if (oldest !== undefined && pendingRevokes.size >= MAX_THUMB_PENDING_REVOKES) {
      revokePending(oldest);
    }
    pendingRevokes.set(
      url,
      setTimeout(() => {
        revokePending(url);
      }, THUMB_REVOKE_GRACE_MS),
    );
  };

  const createObjectUrlSafe = (blob: Blob): string => {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return URL.createObjectURL(blob);
    }
    return `data:${blob.type || 'image/png'};base64,`;
  };

  // A cover that a mounted card shows is never evicted and does not count against the limits: a card asks for its
  // cover only when it mounts, and asking again on eviction would make cards evict each other for ever
  // (COVER-EVICT). So the cache also holds one picture per mounted card (the Library windows above 100 entries).
  const evictIfNeeded = (): void => {
    const shown = new Set<string>();
    let spareEntries = memoryCache.size;
    let spareBytes = totalMemoryBytes;
    for (const [notebookId, pageId] of coverPageMap) {
      const entry = memoryCache.get(pageId);
      if (entry && coverListeners.has(notebookId) && !shown.has(pageId)) {
        shown.add(pageId);
        spareEntries -= 1;
        spareBytes -= entry.bytes;
      }
    }
    const evictedIds: string[] = [];
    for (const [key, entry] of memoryCache) {
      if (spareEntries <= effectiveMaxEntries && spareBytes <= maxBytes) break;
      if (shown.has(key)) continue;
      memoryCache.delete(key);
      validatedGenerations.delete(key);
      spareEntries -= 1;
      spareBytes -= entry.bytes;
      totalMemoryBytes = Math.max(0, totalMemoryBytes - entry.bytes);
      revokeLater(entry.url);
      evictedIds.push(key);
    }
    for (const id of evictedIds) {
      notifyPage(id);
    }
  };

  const putMemory = (entry: ThumbnailEntry, gen?: number): void => {
    const prev = memoryCache.get(entry.pageId);
    if (prev) {
      memoryCache.delete(entry.pageId);
      totalMemoryBytes = Math.max(0, totalMemoryBytes - prev.bytes);
      if (prev.url !== entry.url) {
        revokeLater(prev.url);
      }
    }
    memoryCache.set(entry.pageId, entry);
    if (gen !== undefined && !entry.stale) {
      validatedGenerations.set(entry.pageId, gen);
    }
    totalMemoryBytes += entry.bytes;
    evictIfNeeded();
    notifyPage(entry.pageId);
  };

  /**
   * Schedules ONE synchronous step directly inside `run(deadline)` on the `thumbnails` lane (Ruling 3).
   * No `Promise.resolve().then(fn)` indirection: the scheduler measures the real wall-clock cost of `fn`
   * against the 8 ms frame budget and stops dequeuing once the budget is spent.
   */
  const runSyncInThumbLane = <T>(
    label: string,
    fn: (deadline: Deadline) => T,
  ): Promise<{ readonly value: T } | null> => {
    if (destroyed) return Promise.resolve(null);
    return new Promise<{ readonly value: T } | null>((resolve, reject) => {
      void deps.scheduler
        .enqueue({
          lane: 'thumbnails',
          label,
          run(deadline) {
            if (destroyed) {
              resolve(null);
              return false;
            }
            try {
              resolve({ value: fn(deadline) });
            } catch (err: unknown) {
              reject(err instanceof Error ? err : new Error(String(err)));
            }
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

  /**
   * Resumable fallback renderer (Ruling 3, Ruling 9, Nits R15 & R16):
   * - I/O (dynamic imports, custom template decode, image item decode) happens between lane tasks.
   * - Drawing happens synchronously inside a resumable `thumbnails` lane task that draws strokes
   *   while `deadline.timeRemaining()` lasts, keeps its canvas across calls, and aborts if the
   *   page's generation changes or contact pauses the lane.
   * - Non-PDF pages draw their procedural/custom template directly with templates' own code
   *   (`procedural.ts` + custom decode), never through the background registry (Ruling 9).
   */
  const renderFallbackResumable = async (
    page: PageEntry,
    accessor: PageAccessor | null,
    startGen: number,
  ): Promise<ThumbWorkerResult | null> => {
    const pageW = Math.max(1, page.size.w);
    const pageH = Math.max(1, page.size.h);
    const widthPx = THUMB_DEFAULT_WIDTH_PX;
    const heightPx = Math.max(1, Math.round(widthPx * (pageH / pageW)));
    const scale = widthPx / pageW;

    // 1. Async I/O between tasks: load ink module, decode custom template & image items.
    const inkMod = await import('@/ink');
    // region C6
    // A dashed or dotted stroke needs the dash kit (C6 split): without it the cover is not cached (`sawPending`).
    // A dashed or dotted arrow also needs the arrow kit for its solid heads (C6b T14m), on the same terms.
    await Promise.all([inkMod.loadDashKit(), inkMod.loadArrowKit()]);
    // endregion C6
    if (isDestroyed() || (pageGenerations.get(page.id) ?? 0) !== startGen) return null;

    const spec = parseTemplateSpec(page.template);
    let customBitmap: ImageBitmap | null = null;
    if (spec.kind === 'custom' && page.pdf === undefined) {
      const hasBlob = await deps.blobStore.has(spec.blob);
      if (isDestroyed() || (pageGenerations.get(page.id) ?? 0) !== startGen) return null;
      if (hasBlob) {
        customBitmap = await decodeBlobBitmap(spec.blob);
        if (!customBitmap) {
          // Custom blob exists but could not be decoded yet -> never cache a blank cover (Ruling 9 / Issue 17).
          return null;
        }
      }
    }

    const strokes: Uint8Array[] = [];
    const imageItems: ThumbWorkerImageItem[] = [];
    const domItems: ThumbWorkerDomItem[] = [];

    if (accessor !== null) {
      for (const id of accessor.strokeIds()) {
        const bytes = accessor.stroke(id);
        if (bytes) strokes.push(bytes);
      }
      for (const item of accessor.items()) {
        if (item.kind === 'image' && 'blob' in item) {
          const bitmap = await decodeBlobBitmap(item.blob);
          if (bitmap) {
            imageItems.push({ frame: item.frame, crop: item.crop, bitmap });
          }
        } else if (item.kind === 'text' && 'style' in item) {
          domItems.push({ frame: item.frame, color: extractDomItemColor(item.style) });
        }
      }
    }

    if (isDestroyed() || (pageGenerations.get(page.id) ?? 0) !== startGen) {
      customBitmap?.close();
      for (const img of imageItems) img.bitmap.close();
      return null;
    }

    // Prepare canvas & optional PDF background (Ruling 9: only PDF pages consult deps.backgrounds).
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
      customBitmap?.close();
      for (const img of imageItems) img.bitmap.close();
      return null;
    }
    if (!ctx) {
      customBitmap?.close();
      for (const img of imageItems) img.bitmap.close();
      return null;
    }

    let pdfBg: PageBackground | null = null;
    // B7 (R5b): hold the editor installs for this render; released in `finally`.
    const releaseInstalls = page.pdf !== undefined ? await holdPdfInstalls() : null;
    if (page.pdf !== undefined) {
      const pdfFactory = deps.backgrounds.current('pdf');
      if (pdfFactory) {
        pdfBg = pdfFactory.create({
          invalidate: () => {
            // Nit R15: when a pending PDF background finishes decoding, re-run this page.
            if (!isDestroyed()) {
              const latest = latestPages.get(page.id) ?? page;
              void revalidatePage(latest);
            }
          },
          paperVar: () => '',
        });
      }
    }

    // Also honour any test-registered custom template background that explicitly returns 'pending'
    // ONLY when page.pdf is undefined AND a non-default override is installed in tests?
    // Ruling 9: non-PDF fallback draws with procedural.ts & custom decode directly, never via registry.
    const tokens = paperTokensFor(page.paper);
    const mode = paperTone(page.paper);
    const darkPaperHex = tokens.surface;
    const minLineWidthPt = scale > 0 ? 1 / scale : 0;

    let bgDrawn = false;
    let strokeIdx = 0;
    const penStrokes: ReturnType<typeof inkMod.decodeStroke>[] = [];
    const hlStrokes: ReturnType<typeof inkMod.decodeStroke>[] = [];
    const renderState = { aborted: false, sawPending: false };

    try {
      // 2. Resumable drawing task inside the `thumbnails` lane (Ruling 3).
      await new Promise<void>((resolve) => {
        void deps.scheduler
          .enqueue({
            lane: 'thumbnails',
            label: `thumbs.render:${page.id}`,
            run(deadline) {
              if (isDestroyed() || (pageGenerations.get(page.id) ?? 0) !== startGen) {
                renderState.aborted = true;
                resolve();
                return false;
              }

              if (!bgDrawn) {
                ctx.save();
                ctx.scale(scale, scale);

                if (pdfBg) {
                  const view: TileView = {
                    pageId: page.id,
                    zoom: scale,
                    dpr: 1,
                    widthPx,
                    heightPx,
                    rect: { x: 0, y: 0, w: pageW, h: pageH },
                    scale,
                  };
                  const status = pdfBg.render(ctx, page, view);
                  if (status === 'pending') {
                    renderState.sawPending = true;
                    ctx.restore();
                    resolve();
                    return false;
                  }
                } else if (spec.kind === 'custom') {
                  ctx.fillStyle = tokens.surface;
                  ctx.fillRect(0, 0, pageW, pageH);
                  if (customBitmap) {
                    const geom = getPageMarginGeometry(page);
                    ctx.drawImage(customBitmap, 0, 0, geom.baseWidthPt, geom.heightPt);
                  }
                } else {
                  const sink = createCanvasPathSink(ctx, minLineWidthPt);
                  renderProceduralTemplate(sink, page, spec);
                }

                renderMarginExtension(ctx, page, {
                  rect: { x: 0, y: 0, w: pageW, h: pageH },
                  scale,
                });

                for (const img of imageItems) {
                  const { x, y, w, h, rot } = img.frame;
                  if (!(w > 0) || !(h > 0)) continue;
                  const bw = img.bitmap.width;
                  const bh = img.bitmap.height;
                  if (!(bw > 0) || !(bh > 0)) continue;
                  const sx = img.crop ? img.crop.x * bw : 0;
                  const sy = img.crop ? img.crop.y * bh : 0;
                  const sw = img.crop ? img.crop.w * bw : bw;
                  const sh = img.crop ? img.crop.h * bh : bh;
                  ctx.save();
                  ctx.translate(x + w / 2, y + h / 2);
                  if (rot !== 0) ctx.rotate(rot);
                  ctx.drawImage(img.bitmap, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
                  ctx.restore();
                }

                ctx.restore();
                bgDrawn = true;
                if (strokes.length > 0 && deadline.timeRemaining() <= 1) {
                  return true;
                }
              }

              // Draw strokes while frame budget lasts; return `true` to resume in next frame (Ruling 3).
              const drawOneStroke = (
                targetCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
                decoded: Extract<ReturnType<typeof inkMod.decodeStroke>, { ok: true }>,
                role: 'pen' | 'highlighter',
              ): void => {
                // region C6
                // C6 item 8: a filled shape paints its wash just under its own outline (a thumbnail keeps stroke
                // order rather than a separate fill layer), and a dashed or dotted stroke draws its dash outline.
                const fillPoly = role === 'pen' ? inkMod.fillPolygon(decoded.stroke) : null;
                if (fillPoly !== null) {
                  const fillColor = inkMod.resolveInkColor(
                    decoded.stroke.style.color,
                    mode,
                    role,
                    darkPaperHex,
                  );
                  const spec = inkMod.fillComposite(mode, fillColor);
                  targetCtx.save();
                  targetCtx.globalCompositeOperation = spec.blend;
                  targetCtx.globalAlpha = spec.alpha;
                  targetCtx.beginPath();
                  fillPoly.forEach((pt, i) => {
                    if (i === 0) targetCtx.moveTo(pt.x, pt.y);
                    else targetCtx.lineTo(pt.x, pt.y);
                  });
                  targetCtx.closePath();
                  targetCtx.fillStyle = inkMod.splitInkHex(fillColor).rgb;
                  targetCtx.fill(inkMod.OUTLINE_FILL_RULE);
                  targetCtx.restore();
                }
                const kit =
                  inkMod.lineStyleOf(decoded.stroke) === 'solid' ? undefined : inkMod.dashKit();
                if (kit === null) renderState.sawPending = true;
                // region C6b
                // Without the arrow kit a dashed or dotted arrow's heads draw dashed (C6b T14m).
                if (
                  kit !== undefined &&
                  inkMod.needsArrowKit(decoded.stroke) &&
                  inkMod.arrowKit() === null
                )
                  renderState.sawPending = true;
                // endregion C6b
                const outline = kit
                  ? kit.styledOutline(decoded.stroke)
                  : inkMod.outlineStroke(decoded.stroke);
                // endregion C6
                targetCtx.beginPath();
                inkMod.traceOutline(outline, {
                  moveTo(x, y) {
                    targetCtx.moveTo(x, y);
                  },
                  lineTo(x, y) {
                    targetCtx.lineTo(x, y);
                  },
                  quadraticCurveTo(cpx, cpy, x, y) {
                    targetCtx.quadraticCurveTo(cpx, cpy, x, y);
                  },
                  closePath() {
                    targetCtx.closePath();
                  },
                });
                targetCtx.fillStyle = inkMod.resolveInkColor(
                  decoded.stroke.style.color,
                  mode,
                  role,
                  darkPaperHex,
                );
                targetCtx.fill(inkMod.OUTLINE_FILL_RULE);
              };

              ctx.save();
              ctx.scale(scale, scale);
              while (strokeIdx < strokes.length) {
                const raw = strokes[strokeIdx];
                strokeIdx += 1;
                if (raw) {
                  const decoded = inkMod.decodeStroke(raw);
                  if (decoded.ok && inkMod.canRender(decoded.stroke)) {
                    if (decoded.stroke.tool === inkMod.TOOL.highlighter) {
                      hlStrokes.push(decoded);
                    } else {
                      penStrokes.push(decoded);
                      drawOneStroke(ctx, decoded, 'pen');
                    }
                  }
                }
                if (strokeIdx < strokes.length && deadline.timeRemaining() <= 1) {
                  ctx.restore();
                  return true;
                }
              }

              // Composite any highlighters, then draw schematic DOM items.
              if (hlStrokes.length > 0) {
                const comp = inkMod.highlighterComposite(mode);
                ctx.save();
                ctx.globalCompositeOperation = comp.blend;
                ctx.globalAlpha = comp.alpha;
                for (const hl of hlStrokes) {
                  if (hl.ok) drawOneStroke(ctx, hl, 'highlighter');
                }
                ctx.restore();
              }

              for (const domItem of domItems) {
                drawSchematicDomItem(ctx, domItem, mode, darkPaperHex);
              }
              ctx.restore();

              resolve();
              return false;
            },
          })
          .catch(() => {
            renderState.aborted = true;
            resolve();
          });
      });
    } finally {
      pdfBg?.destroy();
      releaseInstalls?.(); // B7 (R5b)
      customBitmap?.close();
      for (const img of imageItems) img.bitmap.close();
    }

    if (renderState.aborted || renderState.sawPending || isDestroyed()) {
      return null;
    }

    // 3. Encode canvas to Blob between lane tasks.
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
    // Post to worker inside a lane task so contact pauses dispatching too.
    const postedBox = await runSyncInThumbLane(`thumbs.render:${page.id}`, () => {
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
    });
    if (!postedBox) {
      customTemplateBitmap?.close();
      for (const img of imageItems) img.bitmap.close();
      throw new Error('ThumbnailService destroyed');
    }
    return postedBox.value;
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
    const startGen = pageGenerations.get(page.id) ?? 0;

    let scheduledWorkerRetry = false;
    try {
      // Step 1: Start IDB cache read inside a synchronous lane task, await I/O between tasks.
      const cacheBox = await runSyncInThumbLane(`thumbs.cache:${page.id}`, () =>
        readNewestDerived(page.id),
      );
      if (isDestroyed() || !cacheBox) return;
      const cachedDerived = await cacheBox.value;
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

      // Step 2: Start doc open inside a synchronous lane task, await I/O between tasks.
      const pDocId = pageDocId(page.id);
      const docBox = await runSyncInThumbLane(`thumbs.open:${page.id}`, () =>
        deps.docStore.open(pDocId).catch(() => null),
      );
      if (isDestroyed() || !docBox) return;
      const doc = await docBox.value;
      if (!doc) return;
      if (isDestroyed()) {
        deps.docStore.release(pDocId);
        return;
      }

      let contentKey: string | null = null;
      let rendered: ThumbWorkerResult | null = null;

      try {
        const accessor = pageOf(doc, deps.model);

        // Step 3: Build length-prefixed buffer synchronously inside a lane task, then hash between tasks.
        const hashBox = await runSyncInThumbLane(`thumbs.hash:${page.id}`, () =>
          buildThumbContentBuffer(page, accessor),
        );
        if (isDestroyed() || !hashBox) return;
        contentKey = await hashThumbContentBuffer(hashBox.value);
        if (isDestroyed()) return;

        if (cachedDerived?.contentKey === contentKey) {
          const mem = memoryCache.get(page.id);
          if (mem?.contentKey === contentKey && mem.stale) {
            putMemory({ ...mem, stale: false }, startGen);
          } else if (!mem) {
            putMemory(
              {
                pageId: page.id,
                contentKey,
                url: createObjectUrlSafe(cachedDerived.record.blob),
                bytes: cachedDerived.record.blob.size,
                widthPx: cachedDerived.record.widthPx,
                heightPx: cachedDerived.record.heightPx,
                stale: false,
              },
              startGen,
            );
          } else {
            validatedGenerations.set(page.id, startGen);
          }
          workerRetryCounts.delete(page.id);
          return;
        }

        // Step 4: Render via worker or resumable fallback lane task.
        const useWorker = deps.bridge.caps.offscreenCanvas && page.pdf === undefined;
        const activeWorker = useWorker ? getWorker() : null;
        if (activeWorker) {
          try {
            rendered = await renderViaWorker(activeWorker, page, accessor);
            workerRetryCounts.delete(page.id);
          } catch {
            const nextAttempt = (workerRetryCounts.get(page.id) ?? 0) + 1;
            if (nextAttempt <= MAX_WORKER_RETRIES) {
              workerRetryCounts.set(page.id, nextAttempt);
              scheduledWorkerRetry = true;
              scheduleRetry(page, nextAttempt);
              return;
            }
            workerRetryCounts.delete(page.id);
            rendered = await renderFallbackResumable(page, accessor, startGen);
          }
        } else {
          rendered = await renderFallbackResumable(page, accessor, startGen);
        }
      } finally {
        deps.docStore.release(pDocId);
      }

      if (isDestroyed() || !rendered) return;

      const finalKey = contentKey;
      const finalRendered = rendered;

      // Step 5: Start IDB write inside a synchronous lane task, then publish to memory cache.
      const storeBox = await runSyncInThumbLane(`thumbs.store:${page.id}`, () =>
        writeDerivedAndPrune(page.id, finalKey, {
          blob: finalRendered.blob,
          widthPx: finalRendered.widthPx,
          heightPx: finalRendered.heightPx,
          updatedAt: deps.clock.now(),
        }),
      );
      if (isDestroyed() || !storeBox) return;
      await storeBox.value;
      if (isDestroyed()) return;

      putMemory(
        {
          pageId: page.id,
          contentKey: finalKey,
          url: createObjectUrlSafe(finalRendered.blob),
          bytes: finalRendered.blob.size,
          widthPx: finalRendered.widthPx,
          heightPx: finalRendered.heightPx,
          stale: false,
        },
        startGen,
      );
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

    requestPage(page: PageEntry, options?: { readonly immediate?: boolean }): void {
      if (destroyed) return;
      latestPages.set(page.id, page);

      const metaFp = pageMetaFingerprint(page);
      const prevMetaFp = lastRequestedMeta.get(page.id);
      if (prevMetaFp !== undefined && prevMetaFp !== metaFp) {
        bumpGeneration(page.id);
      }
      lastRequestedMeta.set(page.id, metaFp);

      // Refresh LRU recency on request (not in get()).
      const existing = memoryCache.get(page.id);
      if (existing) {
        memoryCache.delete(page.id);
        memoryCache.set(page.id, existing);
      }

      // Nit R13: skip revalidation when memory entry is fresh and generation has not changed.
      const currentGen = pageGenerations.get(page.id) ?? 0;
      if (
        !options?.immediate &&
        existing &&
        !existing.stale &&
        validatedGenerations.get(page.id) === currentGen
      ) {
        return;
      }

      void revalidatePage(page);
    },

    requestNotebookCover(notebookId: string): void {
      if (destroyed) return;
      void (async () => {
        const nbDocId = notebookDocId(notebookId);
        const docBox = await runSyncInThumbLane(`thumbs.cover:${notebookId}`, () =>
          deps.docStore.open(nbDocId).catch(() => null),
        );
        if (isDestroyed() || !docBox) return;
        const doc = await docBox.value;
        if (!doc) return;
        let firstPage: PageEntry | undefined;
        try {
          if (isDestroyed()) return;
          const nb = notebookOf(doc, deps.model);
          firstPage = nb.pages.list()[0];
          if (!firstPage) return;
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
      })();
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
      lastRequestedMeta.set(page.id, pageMetaFingerprint(page));
      bumpGeneration(page.id);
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

    setMinEntries(minCount: number): void {
      const next = Math.max(baseMaxEntries, Math.ceil(minCount));
      if (next !== effectiveMaxEntries) {
        effectiveMaxEntries = next;
      }
    },

    stats(): { readonly entries: number; readonly bytes: number; readonly maxEntries: number } {
      return {
        entries: memoryCache.size,
        bytes: totalMemoryBytes,
        maxEntries: effectiveMaxEntries,
      };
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
      for (const url of [...pendingRevokes.keys()]) {
        revokePending(url);
      }
      for (const entry of memoryCache.values()) {
        revokeUrlSafe(entry.url);
      }
      memoryCache.clear();
      validatedGenerations.clear();
      pageGenerations.clear();
      lastRequestedMeta.clear();
      totalMemoryBytes = 0;
      pageListeners.clear();
      coverListeners.clear();
      coverPageMap.clear();
      coverMetaMap.clear();
      latestPages.clear();
    },
  };
}
