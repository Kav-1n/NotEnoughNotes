import type { PageBackgroundRegistry } from '@/engine';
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
import { paperTokensFor, paperTone } from './paper';
import { parseTemplateSpec } from './procedural';
import type {
  ThumbWorkerDomItem,
  ThumbWorkerImageItem,
  ThumbWorkerRequest,
  ThumbWorkerResult,
} from './worker';

export const THUMB_RENDERER_VERSION = 1;
export const THUMB_DEFAULT_WIDTH_PX = 280;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_TEXT_HEX = '#191820';

function extractDomItemColorLocal(style: unknown): string {
  if (typeof style === 'object' && style !== null && 'color' in style) {
    const raw = (style as { readonly color?: unknown }).color;
    if (typeof raw === 'string' && HEX_COLOR_RE.test(raw)) {
      return raw;
    }
  }
  return DEFAULT_TEXT_HEX;
}

export const THUMBNAIL_DEBOUNCE_MS = 1_000;
export const MAX_THUMB_MEMORY_ENTRIES = 64;
export const MAX_THUMB_MEMORY_BYTES = 16 * 1024 * 1024; // 16 MB

export interface ThumbnailEntry {
  readonly pageId: string;
  readonly contentKey: string;
  readonly url: string;
  readonly bytes: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly stale: boolean;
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
}

export interface ThumbnailService {
  /** Returns the currently cached in-memory thumbnail (if any) immediately. */
  get(pageId: string): ThumbnailEntry | null;
  /** Subscribes to thumbnail updates for `pageId`. */
  subscribe(pageId: string, cb: () => void): Unsubscribe;
  /**
   * Requests a thumbnail for `page` using stale-while-revalidate:
   * immediately surfaces any cached IDB `derived` entry for `page.id`, then computes
   * `contentKey` in the `thumbnails` lane and re-renders only if the key differs.
   */
  requestPage(page: PageEntry, options?: { readonly immediate?: boolean }): void;
  /** Requests the cover (page 1) thumbnail for a notebook (used by B9 Library cards). */
  requestNotebookCover(notebookId: string): void;
  /** Gets the cached cover thumbnail for a notebook if known. */
  getNotebookCover(notebookId: string): ThumbnailEntry | null;
  /** Subscribes to cover thumbnail updates for a notebook. */
  subscribeNotebookCover(notebookId: string, cb: () => void): Unsubscribe;
  /** Marks a page dirty with `>= 1,000 ms` debounce before regenerating. */
  invalidatePage(page: PageEntry): void;
  /** Current in-memory LRU stats (for tests & diagnostics). */
  stats(): { readonly entries: number; readonly bytes: number };
  destroy(): void;
}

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

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Computes the deterministic `contentKey` for `page` and its `PageAccessor` (N9).
 * Includes `THUMB_RENDERER_VERSION`, page `size`/`template`/`paper`/`pdf`, every stroke id + raw bytes
 * (so same-id `setStroke` invalidates), and every live item record as canonical JSON (so frame-only `updateItem` invalidates).
 */
export async function computeThumbContentKey(
  page: Pick<PageEntry, 'size' | 'template' | 'paper' | 'pdf'>,
  accessor: PageAccessor | null,
): Promise<string> {
  const parts: string[] = [
    `v:${String(THUMB_RENDERER_VERSION)}`,
    `size:${canonicalJson(page.size)}`,
    `paper:${page.paper}`,
    `template:${canonicalJson(page.template)}`,
    `pdf:${canonicalJson(page.pdf ?? null)}`,
  ];

  if (accessor !== null) {
    const strokeIds = [...accessor.strokeIds()].sort();
    for (const id of strokeIds) {
      const bytes = accessor.stroke(id);
      if (bytes) {
        parts.push(`s:${id}:${bytesToHex(bytes)}`);
      }
    }
    const items = [...accessor.items()].sort((a, b) => a.id.localeCompare(b.id));
    for (const item of items) {
      parts.push(`i:${canonicalJson(item)}`);
    }
  }

  return sha256Hex(new TextEncoder().encode(parts.join('\n')));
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
}

export function createThumbnailService(deps: ThumbnailServiceDeps): ThumbnailService {
  const debounceMs = Math.max(THUMBNAIL_DEBOUNCE_MS, deps.debounceMs ?? THUMBNAIL_DEBOUNCE_MS);
  const maxEntries = deps.maxEntries ?? MAX_THUMB_MEMORY_ENTRIES;
  const maxBytes = deps.maxBytes ?? MAX_THUMB_MEMORY_BYTES;

  // LRU cache ordered from oldest (first) to most recently used (last).
  const memoryCache = new Map<string, ThumbnailEntry>();
  let totalMemoryBytes = 0;

  const pageListeners = new Map<string, Set<() => void>>();
  const coverPageMap = new Map<string, string>(); // notebookId -> page1Id
  const coverListeners = new Map<string, Set<() => void>>();
  const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const inFlightPages = new Set<string>();
  const latestPages = new Map<string, PageEntry>();

  let worker: Worker | null = null;
  const workerJobs = new Map<string, PendingWorkerJob>();
  let destroyed = false;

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
    while (memoryCache.size > maxEntries || totalMemoryBytes > maxBytes) {
      const oldestKey = memoryCache.keys().next().value;
      if (oldestKey === undefined) break;
      const entry = memoryCache.get(oldestKey);
      memoryCache.delete(oldestKey);
      if (entry) {
        totalMemoryBytes = Math.max(0, totalMemoryBytes - entry.bytes);
        revokeUrlSafe(entry.url);
      }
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
        workerJobs.delete(msg.id);
        if (msg.ok && msg.result) {
          job.resolve(msg.result);
        } else {
          job.reject(new Error(msg.error ?? 'Worker render failed'));
        }
      };
      w.onerror = () => {
        for (const job of workerJobs.values()) {
          job.reject(new Error('Thumbnail worker error'));
        }
        workerJobs.clear();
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

    const bgFactory = deps.backgrounds.current(page.pdf !== undefined ? 'pdf' : 'template');
    const bg = bgFactory
      ? bgFactory.create({
          invalidate: () => undefined,
          paperVar: () => '',
        })
      : null;

    try {
      renderPageToCanvas(ctx, page, zoom, {
        accessor,
        background: bg,
        dpr: 1,
      });

      // Draw schematic DOM items on fallback path too (N9).
      if (accessor !== null) {
        const { drawSchematicDomItem } = await import('./worker');
        const tokens = paperTokensFor(page.paper);
        const mode = paperTone(page.paper);
        ctx.save();
        ctx.scale(zoom, zoom);
        for (const item of accessor.items()) {
          if (item.kind === 'text' && 'style' in item) {
            drawSchematicDomItem(
              ctx,
              { frame: item.frame, color: extractDomItemColorLocal(item.style) },
              mode,
              tokens.surface,
            );
          }
        }
        ctx.restore();
      }
    } finally {
      bg?.destroy();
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
    if (spec.kind === 'custom' && typeof createImageBitmap === 'function') {
      const b = await deps.blobStore.get(spec.blob);
      if (b) {
        customTemplateBitmap = await createImageBitmap(b);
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
        if (item.kind === 'image' && 'blob' in item && typeof createImageBitmap === 'function') {
          const b = await deps.blobStore.get(item.blob);
          if (b) {
            const bitmap = await createImageBitmap(b);
            transferables.push(bitmap);
            imageItems.push({ frame: item.frame, crop: item.crop, bitmap });
          }
        } else if (item.kind === 'text' && 'style' in item) {
          domItems.push({ frame: item.frame, color: extractDomItemColorLocal(item.style) });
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
      workerJobs.set(jobId, { resolve, reject });
      w.postMessage({ id: jobId, type: 'thumb.render', payload }, transferables);
    });
  };

  const revalidatePage = async (page: PageEntry): Promise<void> => {
    if (destroyed || inFlightPages.has(page.id)) return;
    inFlightPages.add(page.id);

    try {
      // 1. Stale-while-revalidate: surface newest cached derived entry immediately if not in memory.
      const existingMem = memoryCache.get(page.id);
      const cachedDerived = await readNewestDerived(page.id);
      const isDestroyed = (): boolean => destroyed;
      if (!isDestroyed() && !existingMem && cachedDerived) {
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

      if (isDestroyed()) return;

      // 2. Open page doc, compute contentKey, and re-render only if key differs.
      const pDocId = pageDocId(page.id);
      const doc = await deps.docStore.open(pDocId);
      let contentKey: string;
      let rendered: ThumbWorkerResult | null = null;

      try {
        const accessor = pageOf(doc, deps.model);
        contentKey = await computeThumbContentKey(page, accessor);
        if (isDestroyed()) return;

        if (cachedDerived?.contentKey === contentKey) {
          // Cache is fresh; mark non-stale in memory if needed.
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
          return;
        }

        const useWorker = deps.bridge.caps.offscreenCanvas && page.pdf === undefined;
        const activeWorker = useWorker ? getWorker() : null;
        if (activeWorker) {
          try {
            rendered = await renderViaWorker(activeWorker, page, accessor);
          } catch {
            rendered = await renderFallback(page, accessor);
          }
        } else {
          rendered = await renderFallback(page, accessor);
        }
      } finally {
        deps.docStore.release(pDocId);
      }

      if (isDestroyed() || !rendered) return;

      await writeDerivedAndPrune(page.id, contentKey, {
        blob: rendered.blob,
        widthPx: rendered.widthPx,
        heightPx: rendered.heightPx,
        updatedAt: deps.clock.now(),
      });

      if (isDestroyed()) return;

      putMemory({
        pageId: page.id,
        contentKey,
        url: createObjectUrlSafe(rendered.blob),
        bytes: rendered.blob.size,
        widthPx: rendered.widthPx,
        heightPx: rendered.heightPx,
        stale: false,
      });
    } finally {
      inFlightPages.delete(page.id);
    }
  };

  const enqueueRevalidate = (page: PageEntry): void => {
    if (destroyed) return;
    latestPages.set(page.id, page);
    void deps.scheduler.enqueue({
      lane: 'thumbnails',
      label: `thumbs.render:${page.id}`,
      run() {
        const latest = latestPages.get(page.id) ?? page;
        void revalidatePage(latest);
        return false;
      },
    });
  };

  return {
    get(pageId: string): ThumbnailEntry | null {
      const entry = memoryCache.get(pageId);
      if (!entry) return null;
      // Refresh LRU recency
      memoryCache.delete(pageId);
      memoryCache.set(pageId, entry);
      return entry;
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
      if (options?.immediate) {
        enqueueRevalidate(page);
        return;
      }
      // Show stale entry immediately if present in IDB, then schedule revalidation on thumbnails lane.
      if (!memoryCache.has(page.id)) {
        void readNewestDerived(page.id).then((cached) => {
          if (destroyed || !cached || memoryCache.has(page.id)) return;
          putMemory({
            pageId: page.id,
            contentKey: cached.contentKey,
            url: createObjectUrlSafe(cached.record.blob),
            bytes: cached.record.blob.size,
            widthPx: cached.record.widthPx,
            heightPx: cached.record.heightPx,
            stale: true,
          });
        });
      }
      enqueueRevalidate(page);
    },

    requestNotebookCover(notebookId: string): void {
      if (destroyed) return;
      void deps.scheduler.enqueue({
        lane: 'thumbnails',
        label: `thumbs.cover:${notebookId}`,
        run() {
          void (async () => {
            const nbDocId = notebookDocId(notebookId);
            const doc = await deps.docStore.open(nbDocId);
            try {
              const nb = notebookOf(doc, deps.model);
              const firstPage = nb.pages.list()[0];
              if (!firstPage || destroyed) return;
              coverPageMap.set(notebookId, firstPage.id);
              const cached = memoryCache.get(firstPage.id);
              if (cached) {
                const cSet = coverListeners.get(notebookId);
                if (cSet) for (const cb of [...cSet]) cb();
              }
              await revalidatePage(firstPage);
            } finally {
              deps.docStore.release(nbDocId);
            }
          })();
          return false;
        },
      });
    },

    getNotebookCover(notebookId: string): ThumbnailEntry | null {
      const pageId = coverPageMap.get(notebookId);
      return pageId ? (memoryCache.get(pageId) ?? null) : null;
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
        enqueueRevalidate(current);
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
      for (const job of workerJobs.values()) {
        job.reject(new Error('ThumbnailService destroyed'));
      }
      workerJobs.clear();
      worker?.terminate();
      worker = null;
      for (const entry of memoryCache.values()) {
        revokeUrlSafe(entry.url);
      }
      memoryCache.clear();
      totalMemoryBytes = 0;
      pageListeners.clear();
      coverListeners.clear();
      coverPageMap.clear();
      latestPages.clear();
    },
  };
}
