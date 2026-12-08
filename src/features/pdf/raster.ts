/**
 * PDF page rasters behind the `'pdf'` background (B7 item 4, ADR-0002 §6). One service per editor install, shared by
 * every background instance (the engine's and B4's thumbnails and covers). pdf.js renders on the main thread, at
 * most `MAX_CONCURRENT_RENDERS` pages at once; each render's chunks run on the `visible` lane for visible pages,
 * `prefetch` for their neighbours and `thumbnails` for anything else (covers, the page grid). Finished rasters are
 * `ImageBitmap`s in an LRU pool: a whole page while its longest side fits `WHOLE_PAGE_MAX_PX`, else `BLOCK_PX` blocks
 * of the visible area at the tile's scale so text stays sharp at 400 %. PDF pixels are never inverted or tinted: ink
 * adapts through `tone`.
 */
import type { PDFPageProxy, RenderTask } from 'pdfjs-dist';
import type { Ctx2D, PageTone, Rect } from '@/engine';
import type { Lane, Scheduler } from '@/lib/scheduler';
import {
  BLOCK_BLEED_PX,
  BLOCK_PX,
  DARK_LUMINANCE,
  DETACHED_KEEP_MAX_SCALE,
  MAX_CONCURRENT_RENDERS,
  RASTER_POOL_BYTES,
  SCALE_STEP,
  STATUS_RETRY_MS,
  TONE_SAMPLE_PX,
  UPGRADE_QUIET_MS,
  WHOLE_PAGE_MAX_PX,
} from './constants';
import type { PdfDocs } from './docs';
import type { DocLease } from './pdfjs';

/** Where one PDF page draws on a notebook page. */
export interface RasterTarget {
  readonly pageId: string;
  readonly hash: string;
  readonly pageIndex: number;
  readonly rotation: number;
  /** The PDF page's displayed size in page pt, drawn from the page's top-left corner. */
  readonly widthPt: number;
  readonly heightPt: number;
}

/** The part of a tile a render needs (`TileView`'s fields). */
export interface RasterTile {
  readonly rect: Rect;
  /** Device px per page pt. */
  readonly scale: number;
}

/** A background instance waiting for rasters. */
export interface RasterOwner {
  invalidate(pageId: string): void;
  /** False once its background was destroyed (small renders still finish and notify it; see `detach`). */
  attached: boolean;
}

/** The editor's visible pages and their neighbours (page ids), set by the `b7.pdf` extension. */
export interface RasterWindow {
  readonly visible: ReadonlySet<string>;
  /** Visible ±1 (`CLEANUP_RADIUS`): pdf.js page resources stay. */
  readonly near: ReadonlySet<string>;
  /** Visible ±2 (`HOT_RADIUS`): renders outside are cancelled. */
  readonly hot: ReadonlySet<string>;
}

/** Canvas seam (Node tests have no canvas). */
export interface RasterCanvas {
  create(widthPx: number, heightPx: number): HTMLCanvasElement;
  toBitmap(canvas: HTMLCanvasElement): Promise<ImageBitmap>;
  /** Mean luma (Rec. 709 weights on sRGB values, 0..1) of a `TONE_SAMPLE_PX` downsample; `null` if unreadable. */
  luminance(canvas: HTMLCanvasElement): number | null;
  dispose(canvas: HTMLCanvasElement): void;
}

export const domRasterCanvas: RasterCanvas = {
  create(widthPx, heightPx) {
    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    return canvas;
  },
  toBitmap: (canvas) => createImageBitmap(canvas),
  luminance(canvas) {
    const sample = document.createElement('canvas');
    sample.width = TONE_SAMPLE_PX;
    sample.height = TONE_SAMPLE_PX;
    const ctx = sample.getContext('2d', { willReadFrequently: true });
    if (ctx === null) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, TONE_SAMPLE_PX, TONE_SAMPLE_PX);
    const value = meanLuma(ctx.getImageData(0, 0, TONE_SAMPLE_PX, TONE_SAMPLE_PX).data);
    sample.width = 0;
    sample.height = 0;
    return value;
  },
  dispose(canvas) {
    canvas.width = 0;
    canvas.height = 0;
  },
};

/** Mean luma of RGBA pixels (alpha ignored: pdf.js paints an opaque page). */
export function meanLuma(data: ArrayLike<number>): number | null {
  const count = Math.floor(data.length / 4);
  if (count === 0) return null;
  let sum = 0;
  for (let i = 0; i < count * 4; i += 4) {
    sum += 0.2126 * (data[i] ?? 0) + 0.7152 * (data[i + 1] ?? 0) + 0.0722 * (data[i + 2] ?? 0);
  }
  return sum / (count * 255);
}

export function toneFromLuminance(luminance: number): 'light' | 'dark' {
  return luminance < DARK_LUMINANCE ? 'dark' : 'light';
}

/** The smallest power of `SCALE_STEP` at or above `scale`. */
export function scaleBucket(scale: number): number {
  if (!(scale > 0) || !Number.isFinite(scale)) return 1;
  const k = Math.ceil(Math.log(scale) / Math.log(SCALE_STEP) - 1e-9);
  return SCALE_STEP ** k;
}

export interface RasterNeed {
  readonly key: string;
  readonly scale: number;
  /** Block indices, or `null` for the whole page. */
  readonly block: { readonly bx: number; readonly by: number } | null;
  /** Core area in page pt. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Core size in device px. */
  readonly pxW: number;
  readonly pxH: number;
}

export function docKeyOf(target: Pick<RasterTarget, 'hash' | 'pageIndex' | 'rotation'>): string {
  return `${target.hash}:${String(target.pageIndex)}:${String(target.rotation)}`;
}

function toneKeyOf(target: Pick<RasterTarget, 'hash' | 'pageIndex'>): string {
  return `${target.hash}:${String(target.pageIndex)}`;
}

/** The rasters that cover `tile` on `target`: one whole page, or the blocks under the tile at its scale. */
export function planRasters(target: RasterTarget, tile: RasterTile): RasterNeed[] {
  const { widthPt: w, heightPt: h } = target;
  if (!(w > 0 && h > 0)) return [];
  const docKey = docKeyOf(target);
  const longest = Math.max(w, h);
  const tileScale = tile.scale > 0 && Number.isFinite(tile.scale) ? tile.scale : 1;
  if (longest * tileScale <= WHOLE_PAGE_MAX_PX) {
    const scale = Math.min(scaleBucket(tileScale), WHOLE_PAGE_MAX_PX / longest);
    return [
      {
        key: `${docKey}@${scale.toFixed(5)}`,
        scale,
        block: null,
        x: 0,
        y: 0,
        w,
        h,
        pxW: Math.max(1, Math.ceil(w * scale)),
        pxH: Math.max(1, Math.ceil(h * scale)),
      },
    ];
  }
  const scale = scaleBucket(tileScale);
  const totalW = Math.ceil(w * scale);
  const totalH = Math.ceil(h * scale);
  const x0 = Math.max(0, tile.rect.x);
  const y0 = Math.max(0, tile.rect.y);
  const x1 = Math.min(w, tile.rect.x + tile.rect.w);
  const y1 = Math.min(h, tile.rect.y + tile.rect.h);
  if (!(x1 > x0 && y1 > y0)) return [];
  const bx0 = Math.floor((x0 * scale) / BLOCK_PX);
  const by0 = Math.floor((y0 * scale) / BLOCK_PX);
  const bx1 = Math.min(
    Math.ceil(totalW / BLOCK_PX) - 1,
    Math.floor((x1 * scale - 1e-6) / BLOCK_PX),
  );
  const by1 = Math.min(
    Math.ceil(totalH / BLOCK_PX) - 1,
    Math.floor((y1 * scale - 1e-6) / BLOCK_PX),
  );
  const needs: RasterNeed[] = [];
  for (let by = by0; by <= by1; by++) {
    for (let bx = bx0; bx <= bx1; bx++) {
      const pxX = bx * BLOCK_PX;
      const pxY = by * BLOCK_PX;
      const pxW = Math.min(BLOCK_PX, totalW - pxX);
      const pxH = Math.min(BLOCK_PX, totalH - pxY);
      if (pxW <= 0 || pxH <= 0) continue;
      needs.push({
        key: `${docKey}@${scale.toFixed(5)}/${String(bx)},${String(by)}`,
        scale,
        block: { bx, by },
        x: pxX / scale,
        y: pxY / scale,
        w: pxW / scale,
        h: pxH / scale,
        pxW,
        pxH,
      });
    }
  }
  return needs;
}

interface RasterEntry {
  readonly key: string;
  readonly docKey: string;
  readonly scale: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly pageW: number;
  readonly pageH: number;
  readonly bleedPx: number;
  readonly bitmap: ImageBitmap;
  readonly bytes: number;
}

type Waiters = Map<RasterOwner, Set<string>>;

interface Job {
  readonly need: RasterNeed;
  readonly target: RasterTarget;
  readonly docKey: string;
  readonly toneKey: string;
  readonly waiters: Waiters;
  readonly controller: AbortController;
  readonly seq: number;
  /** The page already shows a raster of this PDF page: wait for quiet during contact. */
  readonly upgrade: boolean;
  task: RenderTask | null;
  state: 'queued' | 'running' | 'done';
  priority: number;
  lane: Lane;
}

export interface RasterDeps {
  readonly scheduler: Pick<Scheduler, 'enqueue' | 'quiet' | 'inContact'>;
  readonly docs: PdfDocs;
  readonly canvas?: RasterCanvas;
  readonly poolBytes?: number;
  readonly now?: () => number;
}

export interface RasterStats {
  readonly entries: number;
  readonly bytes: number;
  readonly peakBytes: number;
  readonly running: number;
  readonly queued: number;
}

export interface RasterService {
  /** Draws what is cached for `tile` (fallbacks scaled while the exact rasters render). */
  draw(ctx: Ctx2D, target: RasterTarget, tile: RasterTile, owner: RasterOwner): 'done' | 'pending';
  tone(target: Pick<RasterTarget, 'hash' | 'pageIndex'>): PageTone;
  setWindow(window: RasterWindow | null): void;
  /** A page view closed (or the page lost its PDF): cancel its renders, drop its bitmaps and pdf.js resources. */
  release(owner: RasterOwner, pageId: string): void;
  /** The owner's background was destroyed: renders up to `DETACHED_KEEP_MAX_SCALE` finish and notify it. */
  detach(owner: RasterOwner): void;
  stats(): RasterStats;
  destroy(): void;
}

function addWaiter(waiters: Waiters, owner: RasterOwner, pageId: string): void {
  let ids = waiters.get(owner);
  if (ids === undefined) {
    ids = new Set();
    waiters.set(owner, ids);
  }
  ids.add(pageId);
}

/** A call, so TypeScript does not narrow the flag across awaits. */
function isAborted(job: Job): boolean {
  return job.controller.signal.aborted;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

export function createRasterService(deps: RasterDeps): RasterService {
  const canvasApi = deps.canvas ?? domRasterCanvas;
  const poolCap = deps.poolBytes ?? RASTER_POOL_BYTES;
  const now = deps.now ?? (() => Date.now());
  const pool = new Map<string, RasterEntry>();
  const byDoc = new Map<string, Set<RasterEntry>>();
  const tones = new Map<string, 'light' | 'dark'>();
  const jobs = new Map<string, Job>();
  const queue: Job[] = [];
  const stale = new Map<RasterOwner, Set<string>>();
  const docWaiters = new Map<string, Waiters>();
  const failed = new Map<string, number>();
  const targets = new Map<string, RasterTarget>();
  const held = new Map<string, DocLease>();
  const pendingNotify: Waiters = new Map();
  let notifyQueued = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let window: RasterWindow | null = null;
  let bytes = 0;
  let peakBytes = 0;
  let running = 0;
  let seq = 0;
  let destroyed = false;

  // ---- notifications ------------------------------------------------------------------------------------------

  function flushNotify(): void {
    notifyQueued = false;
    const batch = [...pendingNotify];
    pendingNotify.clear();
    for (const [owner, ids] of batch) {
      for (const id of ids) {
        try {
          owner.invalidate(id);
        } catch {
          // A destroyed engine may refuse; nothing else listens.
        }
      }
    }
  }

  function notify(owner: RasterOwner, pageId: string): void {
    addWaiter(pendingNotify, owner, pageId);
    if (!notifyQueued) {
      notifyQueued = true;
      queueMicrotask(flushNotify);
    }
  }

  function notifyAll(waiters: Waiters): void {
    for (const [owner, ids] of waiters) for (const id of ids) notify(owner, id);
  }

  // ---- pool ---------------------------------------------------------------------------------------------------

  function removeEntry(entry: RasterEntry): void {
    if (pool.get(entry.key) !== entry) return;
    pool.delete(entry.key);
    const set = byDoc.get(entry.docKey);
    set?.delete(entry);
    if (set?.size === 0) byDoc.delete(entry.docKey);
    bytes -= entry.bytes;
    entry.bitmap.close();
  }

  function insertEntry(entry: RasterEntry): void {
    const previous = pool.get(entry.key);
    if (previous !== undefined) removeEntry(previous);
    pool.set(entry.key, entry);
    let set = byDoc.get(entry.docKey);
    if (set === undefined) {
      set = new Set();
      byDoc.set(entry.docKey, set);
    }
    set.add(entry);
    bytes += entry.bytes;
    for (const oldest of pool.values()) {
      if (bytes <= poolCap) break;
      if (oldest !== entry) removeEntry(oldest);
    }
    peakBytes = Math.max(peakBytes, bytes);
  }

  function touch(entry: RasterEntry): void {
    pool.delete(entry.key);
    pool.set(entry.key, entry);
  }

  function drawEntry(ctx: Ctx2D, entry: RasterEntry, rect: Rect): void {
    const pad = entry.bleedPx > 0 ? 1 / entry.scale : 0;
    const x0 = Math.max(rect.x, entry.x - pad, 0);
    const y0 = Math.max(rect.y, entry.y - pad, 0);
    const x1 = Math.min(rect.x + rect.w, entry.x + entry.w + pad, entry.pageW);
    const y1 = Math.min(rect.y + rect.h, entry.y + entry.h + pad, entry.pageH);
    if (!(x1 > x0 && y1 > y0)) return;
    const sx = entry.bleedPx + (x0 - entry.x) * entry.scale;
    const sy = entry.bleedPx + (y0 - entry.y) * entry.scale;
    const sw = Math.min((x1 - x0) * entry.scale, entry.bitmap.width - sx);
    const sh = Math.min((y1 - y0) * entry.scale, entry.bitmap.height - sy);
    if (!(sw > 0 && sh > 0)) return;
    ctx.drawImage(entry.bitmap, sx, sy, sw, sh, x0, y0, x1 - x0, y1 - y0);
  }

  // ---- window -------------------------------------------------------------------------------------------------

  function rank(pageId: string): number {
    if (window === null) return 4;
    if (window.visible.has(pageId)) return 0;
    if (window.near.has(pageId)) return 2;
    if (window.hot.has(pageId)) return 3;
    return 4;
  }

  function prioritise(job: Job): void {
    let best = 4;
    let attached = false;
    for (const [owner, ids] of job.waiters) {
      if (!owner.attached) continue;
      attached = true;
      for (const id of ids) best = Math.min(best, rank(id));
    }
    if (!attached) best = 4;
    job.priority = best === 0 && job.upgrade ? 1 : best;
    job.lane = best <= 1 ? 'visible' : best <= 3 ? 'prefetch' : 'thumbnails';
  }

  function inHot(pageId: string): boolean {
    return window === null || window.hot.has(pageId);
  }

  /** Cancel when every waiter is an attached owner's page outside the hot window. */
  function outsideWindow(job: Job): boolean {
    if (window === null || job.waiters.size === 0) return false;
    for (const [owner, ids] of job.waiters) {
      if (!owner.attached) return false;
      for (const id of ids) if (inHot(id)) return false;
    }
    return true;
  }

  // ---- jobs ---------------------------------------------------------------------------------------------------

  function cancelJob(job: Job): void {
    if (job.state === 'done') return;
    job.controller.abort();
    job.task?.cancel();
    if (job.state === 'queued') {
      job.state = 'done';
      const at = queue.indexOf(job);
      if (at >= 0) queue.splice(at, 1);
      if (jobs.get(job.need.key) === job) jobs.delete(job.need.key);
    }
  }

  function markStale(job: Job): void {
    for (const [owner, ids] of job.waiters) {
      if (!owner.attached) continue;
      let set = stale.get(owner);
      if (set === undefined) {
        set = new Set();
        stale.set(owner, set);
      }
      for (const id of ids) set.add(id);
    }
  }

  function hasEntryFor(docKey: string): boolean {
    return (byDoc.get(docKey)?.size ?? 0) > 0;
  }

  function ensureJob(need: RasterNeed, target: RasterTarget, owner: RasterOwner): void {
    const existing = jobs.get(need.key);
    if (existing !== undefined) {
      addWaiter(existing.waiters, owner, target.pageId);
      prioritise(existing);
      return;
    }
    const docKey = docKeyOf(target);
    const job: Job = {
      need,
      target,
      docKey,
      toneKey: toneKeyOf(target),
      waiters: new Map(),
      controller: new AbortController(),
      seq: seq++,
      upgrade: hasEntryFor(docKey),
      task: null,
      state: 'queued',
      priority: 4,
      lane: 'thumbnails',
    };
    addWaiter(job.waiters, owner, target.pageId);
    prioritise(job);
    jobs.set(need.key, job);
    queue.push(job);
    pump();
  }

  function pump(): void {
    while (!destroyed && running < MAX_CONCURRENT_RENDERS && queue.length > 0) {
      let bestAt = 0;
      for (let i = 1; i < queue.length; i++) {
        const a = queue[i];
        const b = queue[bestAt];
        if (
          a !== undefined &&
          b !== undefined &&
          (a.priority < b.priority || (a.priority === b.priority && a.seq < b.seq))
        ) {
          bestAt = i;
        }
      }
      const [next] = queue.splice(bestAt, 1);
      if (next === undefined) break;
      void runJob(next);
    }
  }

  async function waitQuiet(job: Job): Promise<void> {
    if (job.upgrade && deps.scheduler.inContact) {
      await deps.scheduler.quiet(UPGRADE_QUIET_MS, job.controller.signal);
    }
  }

  function scheduleChunk(job: Job, cont: () => void): void {
    const { signal } = job.controller;
    void (async () => {
      try {
        await waitQuiet(job);
        await deps.scheduler.enqueue(
          {
            lane: job.lane,
            label: 'pdf.render',
            run() {
              if (!signal.aborted) cont();
              return false;
            },
          },
          signal,
        );
      } catch {
        // Cancelled: `cancelJob` also cancels the render task, which rejects its promise.
      }
    })();
  }

  function holdLease(hash: string, lease: DocLease): boolean {
    if (held.has(hash) || destroyed) return false;
    for (const target of targets.values()) {
      if (target.hash === hash && window?.hot.has(target.pageId) === true) {
        held.set(hash, lease);
        return true;
      }
    }
    return false;
  }

  async function renderJob(job: Job, lease: DocLease): Promise<RasterEntry | null> {
    const { need, target } = job;
    const page: PDFPageProxy = await lease.doc.getPage(target.pageIndex + 1);
    if (isAborted(job)) return null;
    const unit = page.getViewport({ scale: 1, rotation: target.rotation });
    if (!(unit.width > 0 && unit.height > 0)) throw new Error('pdf:invalid-viewport');
    const bleed = need.block === null ? 0 : BLOCK_BLEED_PX;
    const scale = need.scale * (target.widthPt / unit.width);
    const originX = need.block === null ? 0 : need.block.bx * BLOCK_PX;
    const originY = need.block === null ? 0 : need.block.by * BLOCK_PX;
    const viewport = page.getViewport({
      scale,
      rotation: target.rotation,
      offsetX: -(originX - bleed),
      offsetY: -(originY - bleed),
    });
    const canvas = canvasApi.create(need.pxW + 2 * bleed, need.pxH + 2 * bleed);
    try {
      const task = page.render({ canvas, viewport, intent: 'display' });
      job.task = task;
      task.onContinue = (cont: () => void) => {
        scheduleChunk(job, cont);
      };
      await task.promise;
      if (isAborted(job)) return null;
      if (!tones.has(job.toneKey)) {
        const luminance = canvasApi.luminance(canvas);
        if (luminance !== null) tones.set(job.toneKey, toneFromLuminance(luminance));
      }
      const bitmap = await canvasApi.toBitmap(canvas);
      if (isAborted(job) || destroyed) {
        bitmap.close();
        return null;
      }
      return {
        key: need.key,
        docKey: job.docKey,
        scale: need.scale,
        x: need.x,
        y: need.y,
        w: need.w,
        h: need.h,
        pageW: target.widthPt,
        pageH: target.heightPt,
        bleedPx: bleed,
        bitmap,
        bytes: bitmap.width * bitmap.height * 4,
      };
    } finally {
      job.task = null;
      canvasApi.dispose(canvas);
    }
  }

  async function runJob(job: Job): Promise<void> {
    job.state = 'running';
    running += 1;
    let lease: DocLease | null = null;
    try {
      await waitQuiet(job);
      if (isAborted(job)) return;
      lease = await deps.docs.acquire(job.target.hash);
      if (isAborted(job)) return;
      const entry = await renderJob(job, lease);
      if (entry === null) return;
      insertEntry(entry);
      failed.delete(job.docKey);
      notifyAll(job.waiters);
    } catch (error) {
      if (isAborted(job) || isAbortError(error)) return;
      const status = deps.docs.status(job.target.hash).kind;
      if (status === 'ready' || status === 'idle') {
        // The document opened but this page failed to render: show paper for a while instead of looping.
        failed.set(job.docKey, now());
        notifyAll(job.waiters);
      } else {
        for (const [owner, ids] of job.waiters)
          for (const id of ids) addDocWaiter(job.target.hash, owner, id);
        notifyAll(job.waiters);
      }
    } finally {
      if (lease !== null && !holdLease(job.target.hash, lease)) lease.release();
      job.state = 'done';
      if (jobs.get(job.need.key) === job) jobs.delete(job.need.key);
      running -= 1;
      pump();
    }
  }

  // ---- documents ----------------------------------------------------------------------------------------------

  function retryable(hash: string): boolean {
    const status = deps.docs.status(hash).kind;
    return status === 'unavailable' || status === 'notUploaded';
  }

  /** Re-renders the pages of documents that may load now (a missing blob after `STATUS_RETRY_MS`). */
  function retryDocWaiters(): void {
    for (const [hash, waiters] of [...docWaiters]) {
      if (deps.docs.status(hash).kind !== 'locked' && deps.docs.canRetry(hash)) {
        docWaiters.delete(hash);
        notifyAll(waiters);
      }
    }
  }

  function scheduleDocRetry(): void {
    if (retryTimer !== null || destroyed) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (destroyed) return;
      retryDocWaiters();
      for (const hash of docWaiters.keys()) {
        if (retryable(hash)) {
          scheduleDocRetry();
          break;
        }
      }
    }, STATUS_RETRY_MS);
  }

  function addDocWaiter(hash: string, owner: RasterOwner, pageId: string): void {
    let waiters = docWaiters.get(hash);
    if (waiters === undefined) {
      waiters = new Map();
      docWaiters.set(hash, waiters);
    }
    addWaiter(waiters, owner, pageId);
    if (retryable(hash)) scheduleDocRetry();
  }

  const stopDocs = deps.docs.subscribe((hash) => {
    const status = deps.docs.status(hash).kind;
    if (status !== 'idle' && status !== 'ready') return;
    const waiters = docWaiters.get(hash);
    if (waiters === undefined) return;
    docWaiters.delete(hash);
    notifyAll(waiters);
  });

  function blocked(hash: string): boolean {
    const status = deps.docs.status(hash).kind;
    if (status === 'locked' || status === 'invalid') return true;
    if (status === 'unavailable' || status === 'notUploaded') return !deps.docs.canRetry(hash);
    return false;
  }

  function cleanupPage(target: RasterTarget): void {
    const docKey = docKeyOf(target);
    for (const job of jobs.values()) if (job.docKey === docKey && job.state === 'running') return;
    const lease = held.get(target.hash);
    if (lease === undefined) return;
    lease.doc.getPage(target.pageIndex + 1).then(
      (page) => {
        page.cleanup();
      },
      () => undefined,
    );
  }

  function sharedInWindow(docKey: string, exceptPageId: string): boolean {
    if (window === null) return false;
    for (const target of targets.values()) {
      if (
        target.pageId !== exceptPageId &&
        window.hot.has(target.pageId) &&
        docKeyOf(target) === docKey
      ) {
        return true;
      }
    }
    return false;
  }

  function releaseHeldOutsideWindow(): void {
    for (const [hash, lease] of [...held]) {
      let used = false;
      for (const target of targets.values()) {
        if (target.hash === hash && window?.hot.has(target.pageId) === true) {
          used = true;
          break;
        }
      }
      if (!used) {
        held.delete(hash);
        lease.release();
      }
    }
  }

  // ---- service ------------------------------------------------------------------------------------------------

  return {
    draw(ctx, target, tile, owner) {
      if (destroyed) return 'done';
      targets.set(target.pageId, target);
      // Unreadable bytes stay unreadable: the page is paper (final, so thumbnails may cache it).
      if (deps.docs.status(target.hash).kind === 'invalid') return 'done';
      if (blocked(target.hash)) {
        addDocWaiter(target.hash, owner, target.pageId);
        return 'pending';
      }
      const docKey = docKeyOf(target);
      const failedAt = failed.get(docKey);
      if (failedAt !== undefined) {
        if (now() - failedAt < STATUS_RETRY_MS) return 'done';
        failed.delete(docKey);
      }
      const needs = planRasters(target, tile);
      const exact: RasterEntry[] = [];
      const exactKeys = new Set<string>();
      let complete = true;
      for (const need of needs) {
        const entry = pool.get(need.key);
        if (entry === undefined) {
          complete = false;
          ensureJob(need, target, owner);
        } else {
          touch(entry);
          exact.push(entry);
          exactKeys.add(entry.key);
        }
      }
      if (!complete) {
        const fallbacks = [...(byDoc.get(docKey) ?? [])]
          .filter((entry) => !exactKeys.has(entry.key))
          .sort((a, b) => a.scale - b.scale);
        for (const entry of fallbacks) drawEntry(ctx, entry, tile.rect);
      }
      for (const entry of exact) drawEntry(ctx, entry, tile.rect);
      return complete ? 'done' : 'pending';
    },

    tone: (target) => tones.get(toneKeyOf(target)) ?? 'unknown',

    setWindow(next) {
      const previous = window;
      window = next;
      for (const job of [...jobs.values()]) {
        if (outsideWindow(job)) {
          markStale(job);
          cancelJob(job);
        } else {
          prioritise(job);
        }
      }
      for (const [owner, ids] of stale) {
        for (const id of [...ids]) {
          if (next === null || next.hot.has(id)) {
            ids.delete(id);
            notify(owner, id);
          }
        }
        if (ids.size === 0) stale.delete(owner);
      }
      if (previous !== null) {
        for (const id of previous.near) {
          if (next?.near.has(id) === true) continue;
          const target = targets.get(id);
          if (target !== undefined) cleanupPage(target);
        }
      }
      retryDocWaiters();
      releaseHeldOutsideWindow();
      pump();
    },

    release(owner, pageId) {
      for (const job of [...jobs.values()]) {
        const ids = job.waiters.get(owner);
        if (ids === undefined) continue;
        ids.delete(pageId);
        if (ids.size === 0) job.waiters.delete(owner);
        if (job.waiters.size === 0) cancelJob(job);
      }
      stale.get(owner)?.delete(pageId);
      for (const waiters of docWaiters.values()) waiters.get(owner)?.delete(pageId);
      const target = targets.get(pageId);
      if (target === undefined) return;
      const docKey = docKeyOf(target);
      if (owner.attached && !sharedInWindow(docKey, pageId)) {
        for (const entry of [...(byDoc.get(docKey) ?? [])]) removeEntry(entry);
        cleanupPage(target);
      }
      targets.delete(pageId);
      releaseHeldOutsideWindow();
    },

    detach(owner) {
      owner.attached = false;
      stale.delete(owner);
      for (const job of [...jobs.values()]) {
        if (!job.waiters.has(owner)) continue;
        if (job.need.scale > DETACHED_KEEP_MAX_SCALE) {
          job.waiters.delete(owner);
          if (job.waiters.size === 0) cancelJob(job);
        } else {
          prioritise(job);
        }
      }
    },

    stats: () => ({ entries: pool.size, bytes, peakBytes, running, queued: queue.length }),

    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopDocs();
      if (retryTimer !== null) clearTimeout(retryTimer);
      retryTimer = null;
      for (const job of [...jobs.values()]) cancelJob(job);
      queue.length = 0;
      for (const entry of [...pool.values()]) removeEntry(entry);
      for (const lease of held.values()) lease.release();
      held.clear();
      docWaiters.clear();
      stale.clear();
      targets.clear();
      pendingNotify.clear();
    },
  };
}
