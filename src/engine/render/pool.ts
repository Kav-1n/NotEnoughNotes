/**
 * The engine's one LRU pixel pool (ADR-0002 §6, PRD §7.1): every tile canvas and cached raster is accounted as
 * `width × height × 4` bytes against a 250 MB cap; no canvas exceeds 4096 px a side. Released canvases are shrunk to
 * `width = height = 0` (WebKit frees their backing store only then) and bitmaps are `close()`d.
 */
import type { Unsubscribe } from '@/lib/pure/geometry';

export const POOL_CAP_BYTES = 250 * 1024 * 1024;
export const MAX_CANVAS_SIDE_PX = 4096;
/** Zero-sized canvases kept for reuse (they hold no pixels). */
const FREE_LIST_MAX = 64;

/** The canvas members the pool and the renderers use (an `HTMLCanvasElement` or a test double). */
export interface PoolCanvasElement {
  width: number;
  height: number;
  getContext(
    kind: '2d',
    options?: CanvasRenderingContext2DSettings,
  ): CanvasRenderingContext2D | null;
}

export interface PooledCanvas<C extends PoolCanvasElement = PoolCanvasElement> {
  readonly key: string;
  readonly canvas: C;
  readonly ctx: CanvasRenderingContext2D;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly bytes: number;
}

export interface CanvasPool<C extends PoolCanvasElement = PoolCanvasElement> {
  /**
   * A canvas of the given size for `key` (an existing entry of another size is released first). Evicts least recently
   * used entries to stay under the cap; `null` when the request alone exceeds it or a side exceeds 4096 px.
   */
  acquire(key: string, widthPx: number, heightPx: number): PooledCanvas<C> | null;
  get(key: string): PooledCanvas<C> | undefined;
  /** Marks `key` most recently used. */
  touch(key: string): void;
  /** Accounts an `ImageBitmap` (cached PDF raster); it is `close()`d on eviction or release. */
  adoptBitmap(key: string, bitmap: ImageBitmap): boolean;
  release(key: string): void;
  releaseAll(): void;
  /**
   * Engine teardown: releases every entry, drops the free list's canvases and every evict listener, so the pool
   * holds no canvas or bitmap afterwards (B1b-fix ruling 12).
   */
  destroy(): void;
  /** Called after an entry is evicted by the LRU (not on explicit `release`). */
  onEvict(cb: (key: string) => void): Unsubscribe;
  readonly bytes: number;
  readonly count: number;
  readonly capBytes: number;
}

interface Entry<C extends PoolCanvasElement> {
  readonly key: string;
  readonly bytes: number;
  readonly pooled: PooledCanvas<C> | null;
  readonly bitmap: ImageBitmap | null;
}

export interface CanvasPoolOptions<C extends PoolCanvasElement> {
  readonly createCanvas: () => C;
  readonly capBytes?: number;
  readonly maxSidePx?: number;
}

export function createCanvasPool<C extends PoolCanvasElement>(
  options: CanvasPoolOptions<C>,
): CanvasPool<C> {
  const capBytes = options.capBytes ?? POOL_CAP_BYTES;
  const maxSide = options.maxSidePx ?? MAX_CANVAS_SIDE_PX;
  const entries = new Map<string, Entry<C>>();
  const free: C[] = [];
  const evictListeners = new Set<(key: string) => void>();
  let bytes = 0;

  function dispose(entry: Entry<C>): void {
    bytes -= entry.bytes;
    if (entry.pooled !== null) {
      const c = entry.pooled.canvas;
      c.width = 0;
      c.height = 0;
      if (free.length < FREE_LIST_MAX) free.push(c);
    }
    entry.bitmap?.close();
  }

  function remove(key: string): Entry<C> | undefined {
    const entry = entries.get(key);
    if (entry !== undefined) {
      entries.delete(key);
      dispose(entry);
    }
    return entry;
  }

  function makeRoom(need: number): boolean {
    if (need > capBytes) return false;
    while (bytes + need > capBytes) {
      const oldest = entries.keys().next();
      if (oldest.done === true) return false;
      const key = oldest.value;
      remove(key);
      for (const cb of [...evictListeners]) cb(key);
    }
    return true;
  }

  return {
    acquire(key, widthPx, heightPx) {
      const w = Math.max(1, Math.ceil(widthPx));
      const h = Math.max(1, Math.ceil(heightPx));
      if (w > maxSide || h > maxSide) return null;
      const existing = entries.get(key);
      const same = existing?.pooled ?? null;
      if (existing !== undefined && same !== null && same.widthPx === w && same.heightPx === h) {
        entries.delete(key);
        entries.set(key, existing);
        return same;
      }
      remove(key);
      const need = w * h * 4;
      if (!makeRoom(need)) return null;
      const canvas = free.pop() ?? options.createCanvas();
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx === null) {
        canvas.width = 0;
        canvas.height = 0;
        return null;
      }
      const pooled: PooledCanvas<C> = Object.freeze({
        key,
        canvas,
        ctx,
        widthPx: w,
        heightPx: h,
        bytes: need,
      });
      entries.set(key, { key, bytes: need, pooled, bitmap: null });
      bytes += need;
      return pooled;
    },
    get(key) {
      return entries.get(key)?.pooled ?? undefined;
    },
    touch(key) {
      const entry = entries.get(key);
      if (entry !== undefined) {
        entries.delete(key);
        entries.set(key, entry);
      }
    },
    adoptBitmap(key, bitmap) {
      remove(key);
      const need = bitmap.width * bitmap.height * 4;
      if (!makeRoom(need)) {
        bitmap.close();
        return false;
      }
      entries.set(key, { key, bytes: need, pooled: null, bitmap });
      bytes += need;
      return true;
    },
    release(key) {
      remove(key);
    },
    releaseAll() {
      for (const key of [...entries.keys()]) remove(key);
      free.length = 0;
    },
    destroy() {
      for (const key of [...entries.keys()]) remove(key);
      free.length = 0;
      evictListeners.clear();
    },
    onEvict(cb) {
      evictListeners.add(cb);
      return () => {
        evictListeners.delete(cb);
      };
    },
    get bytes() {
      return bytes;
    },
    get count() {
      return entries.size;
    },
    capBytes,
  };
}
