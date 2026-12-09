/**
 * B7 rasters (`raster.ts`): background renders on the scheduler, tone sampling, the ±2 cancel window, the pool cap
 * and the rule that PDF pixels are drawn as they are (never inverted or tinted). pdf.js, the canvas, the documents
 * and the scheduler are fakes, so every render finishes when the test says so.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Ctx2D } from '@/engine';
import type { Deadline, Task } from '@/lib/scheduler';
import {
  BLOCK_BLEED_PX,
  BLOCK_PX,
  MAX_CONCURRENT_RENDERS,
  SCALE_STEP,
  STATUS_RETRY_MS,
  UPGRADE_QUIET_MS,
  WHOLE_PAGE_MAX_PX,
} from './constants';
import type { PdfDocStatus, PdfDocs } from './docs';
import {
  createRasterService,
  docKeyOf,
  meanLuma,
  planRasters,
  scaleBucket,
  toneFromLuminance,
  type RasterCanvas,
  type RasterOwner,
  type RasterTarget,
  type RasterTile,
  type RasterWindow,
} from './raster';

interface FakeViewport {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly rotation: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

interface FakeCanvas {
  readonly width: number;
  readonly height: number;
}

interface FakeRender {
  readonly pageNumber: number;
  readonly viewport: FakeViewport;
  readonly canvas: FakeCanvas;
  readonly cancel: ReturnType<typeof vi.fn>;
  /** Runs the render's one chunk through `onContinue` (the scheduler), then resolves it. */
  finish(): void;
  fail(error: unknown): void;
}

function createFakePdf(sizes: readonly (readonly [number, number])[]) {
  const renders: FakeRender[] = [];
  const cleanups: number[] = [];
  const doc = {
    getPage: vi.fn((pageNumber: number) => {
      const size = sizes[pageNumber - 1];
      if (size === undefined) return Promise.reject(new Error('Invalid page request.'));
      const [w, h] = size;
      return Promise.resolve({
        getViewport(params: {
          scale: number;
          rotation?: number;
          offsetX?: number;
          offsetY?: number;
        }): FakeViewport {
          const rotation = params.rotation ?? 0;
          const quarter = rotation % 180 !== 0;
          return {
            width: (quarter ? h : w) * params.scale,
            height: (quarter ? w : h) * params.scale,
            scale: params.scale,
            rotation,
            offsetX: params.offsetX ?? 0,
            offsetY: params.offsetY ?? 0,
          };
        },
        render(params: { canvas: FakeCanvas; viewport: FakeViewport; intent: string }) {
          let resolve: () => void = () => undefined;
          let reject: (error: unknown) => void = () => undefined;
          const promise = new Promise<void>((res, rej) => {
            resolve = res;
            reject = rej;
          });
          const task: {
            promise: Promise<void>;
            onContinue: ((cont: () => void) => void) | null;
            cancel: ReturnType<typeof vi.fn>;
          } = {
            promise,
            onContinue: null,
            cancel: vi.fn(() => {
              reject(
                Object.assign(new Error('Rendering cancelled'), {
                  name: 'RenderingCancelledException',
                }),
              );
            }),
          };
          renders.push({
            pageNumber,
            viewport: params.viewport,
            canvas: { width: params.canvas.width, height: params.canvas.height },
            cancel: task.cancel,
            finish() {
              const onContinue = task.onContinue;
              if (onContinue === null) resolve();
              else onContinue(resolve);
            },
            fail: reject,
          });
          return task;
        },
        cleanup: vi.fn(() => {
          cleanups.push(pageNumber);
          return true;
        }),
      });
    }),
  };
  return { doc: doc as unknown as PDFDocumentProxy, renders, cleanups };
}

function createFakeDocs(doc: PDFDocumentProxy) {
  const statuses = new Map<string, PdfDocStatus>();
  const retry = new Map<string, boolean>();
  const listeners = new Set<(hash: string) => void>();
  const releases: ReturnType<typeof vi.fn>[] = [];
  let failure: { readonly error: unknown; readonly status: PdfDocStatus } | null = null;
  const setStatus = (hash: string, status: PdfDocStatus, canRetry = true): void => {
    statuses.set(hash, status);
    retry.set(hash, canRetry);
    for (const listener of [...listeners]) listener(hash);
  };
  const docs: PdfDocs = {
    acquire: vi.fn((hash: string) => {
      if (failure !== null) {
        const { error, status } = failure;
        failure = null;
        setStatus(hash, status, false);
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
      const release = vi.fn();
      releases.push(release);
      return Promise.resolve({ doc, release });
    }),
    status: (hash) => statuses.get(hash) ?? { kind: 'idle' },
    canRetry: (hash) => retry.get(hash) ?? true,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    unlock: vi.fn(() => Promise.resolve(true)),
    destroy: vi.fn(),
  };
  return {
    docs,
    releases,
    setStatus,
    setRetry(hash: string, canRetry: boolean) {
      retry.set(hash, canRetry);
    },
    failAcquire(error: unknown, status: PdfDocStatus) {
      failure = { error, status };
    },
    listenerCount: () => listeners.size,
  };
}

function createFakeScheduler() {
  const lanes: string[] = [];
  const deadline: Deadline = { timeRemaining: () => 10 };
  const scheduler = {
    inContact: false,
    quiet: vi.fn((_minMs?: number, _signal?: AbortSignal) => Promise.resolve()),
    enqueue: vi.fn(async (task: Task, signal?: AbortSignal) => {
      lanes.push(task.lane);
      await Promise.resolve();
      if (signal?.aborted === true) throw new DOMException('Aborted', 'AbortError');
      task.run(deadline);
    }),
  };
  return { scheduler, lanes };
}

interface FakeBitmap {
  readonly width: number;
  readonly height: number;
  readonly close: ReturnType<typeof vi.fn>;
}

function createFakeCanvas(luminance: number | null) {
  const bitmaps: FakeBitmap[] = [];
  const state = { luminance };
  const api: RasterCanvas = {
    create: (width, height) => ({ width, height }) as unknown as HTMLCanvasElement,
    toBitmap(canvas) {
      const bitmap: FakeBitmap = { width: canvas.width, height: canvas.height, close: vi.fn() };
      bitmaps.push(bitmap);
      return Promise.resolve(bitmap as unknown as ImageBitmap);
    },
    luminance: () => state.luminance,
    dispose: vi.fn(),
  };
  return { api, bitmaps, state };
}

/** A context that records every property write: drawing a PDF raster may only call `drawImage`. */
function recordingCtx() {
  const writes: string[] = [];
  const drawImage = vi.fn();
  const ctx = new Proxy(
    { drawImage },
    {
      set(target, key, value): boolean {
        writes.push(String(key));
        return Reflect.set(target, key, value);
      },
    },
  );
  return { ctx: ctx as unknown as Ctx2D, drawImage, writes };
}

/** Structurally a `RasterOwner`; `invalidate` is a property so assertions can read the mock. */
interface TestOwner {
  attached: boolean;
  readonly invalidate: Mock<(pageId: string) => void>;
}

function owner(): TestOwner {
  return { attached: true, invalidate: vi.fn<(pageId: string) => void>() };
}

const SIZES: readonly (readonly [number, number])[] = [
  [612, 792],
  [600, 800],
  [500, 700],
  [612, 792],
];

function target(pageId: string, pageIndex = 0, extra: Partial<RasterTarget> = {}): RasterTarget {
  const [widthPt, heightPt] = SIZES[pageIndex] ?? [612, 792];
  return { pageId, hash: 'h1', pageIndex, rotation: 0, widthPt, heightPt, ...extra };
}

function tile(scale: number, rect = { x: 0, y: 0, w: 1000, h: 1000 }): RasterTile {
  return { rect, scale };
}

function windowOf(
  visible: readonly string[],
  near: readonly string[] = visible,
  hot: readonly string[] = near,
): RasterWindow {
  return { visible: new Set(visible), near: new Set(near), hot: new Set(hot) };
}

/** Lets the render chains (async functions, microtask notifications) run to their next wait. */
async function flush(): Promise<void> {
  for (let i = 0; i < 50; i += 1) await Promise.resolve();
}

function setup(options: { luminance?: number | null; poolBytes?: number } = {}) {
  const pdf = createFakePdf(SIZES);
  const docs = createFakeDocs(pdf.doc);
  const sched = createFakeScheduler();
  const canvas = createFakeCanvas(options.luminance === undefined ? 0.95 : options.luminance);
  let clock = 1_000;
  const service = createRasterService({
    scheduler: sched.scheduler,
    docs: docs.docs,
    canvas: canvas.api,
    now: () => clock,
    ...(options.poolBytes === undefined ? {} : { poolBytes: options.poolBytes }),
  });
  return {
    pdf,
    docs,
    sched,
    canvas,
    service,
    advance(ms: number) {
      clock += ms;
    },
  };
}

function renderAt(t: ReturnType<typeof setup>, index: number): FakeRender {
  const render = t.pdf.renders[index];
  if (render === undefined) throw new Error(`no render ${String(index)}`);
  return render;
}

function bitmapOfWidth(t: ReturnType<typeof setup>, width: number): FakeBitmap {
  const bitmap = t.canvas.bitmaps.find((entry) => entry.width === width);
  if (bitmap === undefined) throw new Error(`no bitmap of width ${String(width)}`);
  return bitmap;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('raster helpers', () => {
  it('reads a tone from mean luma and leaves an unreadable sample unclassified', () => {
    expect(meanLuma([])).toBeNull();
    expect(meanLuma([255, 255, 255, 255])).toBeCloseTo(1);
    expect(meanLuma([0, 0, 0, 255, 255, 255, 255, 255])).toBeCloseTo(0.5);
    expect(meanLuma([255, 0, 0, 0])).toBeCloseTo(0.2126);
    expect(toneFromLuminance(0.39)).toBe('dark');
    expect(toneFromLuminance(0.4)).toBe('light');
  });

  it('rounds scales up to powers of the scale step', () => {
    expect(scaleBucket(1)).toBeCloseTo(1);
    expect(scaleBucket(1.01)).toBeCloseTo(SCALE_STEP);
    expect(scaleBucket(2)).toBeCloseTo(2);
    expect(scaleBucket(8)).toBeCloseTo(8);
    expect(scaleBucket(0.5)).toBeCloseTo(0.5);
    for (const bad of [0, -3, Number.NaN, Number.POSITIVE_INFINITY])
      expect(scaleBucket(bad)).toBe(1);
  });

  it('keys rasters by document page and rotation', () => {
    expect(docKeyOf({ hash: 'abc', pageIndex: 4, rotation: 90 })).toBe('abc:4:90');
  });

  it('plans one whole-page raster while the page fits, capped at the longest side', () => {
    expect(planRasters(target('p'), tile(2))).toEqual([
      expect.objectContaining({ block: null, x: 0, y: 0, w: 612, h: 792, pxW: 1224, pxH: 1584 }),
    ]);
    const capped = planRasters(target('p'), tile(5));
    expect(capped).toHaveLength(1);
    expect(capped[0]?.scale).toBeCloseTo(WHOLE_PAGE_MAX_PX / 792, 9);
    expect(planRasters(target('p', 0, { widthPt: 0 }), tile(1))).toEqual([]);
  });

  it('plans blocks of the visible rect at deep zoom and clips edge blocks to the page', () => {
    const needs = planRasters(target('p'), tile(8, { x: 100, y: 100, w: 200, h: 100 }));
    expect(needs.map((need) => need.block)).toEqual([
      { bx: 0, by: 0 },
      { bx: 1, by: 0 },
      { bx: 2, by: 0 },
      { bx: 0, by: 1 },
      { bx: 1, by: 1 },
      { bx: 2, by: 1 },
    ]);
    const first = needs[0];
    expect(first).toMatchObject({ x: 0, y: 0, pxW: BLOCK_PX, pxH: BLOCK_PX });
    expect(first?.scale).toBeCloseTo(8, 9);
    expect(first?.w).toBeCloseTo(BLOCK_PX / 8, 9);
    expect(first?.h).toBeCloseTo(BLOCK_PX / 8, 9);
    expect(planRasters(target('p'), tile(8, { x: 600, y: 780, w: 50, h: 50 }))).toEqual([
      expect.objectContaining({ block: { bx: 4, by: 6 }, pxW: 800, pxH: 192 }),
    ]);
    expect(planRasters(target('p'), tile(8, { x: 700, y: 0, w: 10, h: 10 }))).toEqual([]);
  });
});

describe('raster service', () => {
  it('renders in the background, notifies the owner, then draws the raster untinted', async () => {
    const t = setup({ luminance: 0.1 });
    const o = owner();
    const { ctx, drawImage, writes } = recordingCtx();
    t.service.setWindow(windowOf(['a']));

    expect(t.service.draw(ctx, target('a'), tile(1), o)).toBe('pending');
    expect(t.service.tone(target('a'))).toBe('unknown');
    await flush();
    const render = renderAt(t, 0);
    expect(render.canvas).toEqual({ width: 612, height: 792 });
    expect(render.viewport.scale).toBeCloseTo(1);
    expect(o.invalidate).not.toHaveBeenCalled();

    render.finish();
    await flush();
    expect(t.sched.lanes).toEqual(['visible']);
    expect(o.invalidate).toHaveBeenCalledWith('a');
    // A dark PDF page makes ink adapt; its pixels stay as they are.
    expect(t.service.tone(target('a'))).toBe('dark');
    expect(t.service.draw(ctx, target('a'), tile(1), o)).toBe('done');
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(drawImage.mock.calls[0]).toEqual([
      expect.objectContaining({ width: 612, height: 792 }),
      0,
      0,
      612,
      792,
      0,
      0,
      612,
      792,
    ]);
    expect(writes).toEqual([]);
    expect(t.service.stats()).toMatchObject({
      entries: 1,
      bytes: 612 * 792 * 4,
      running: 0,
      queued: 0,
    });
  });

  it('renders rotated pages at their displayed size', async () => {
    const t = setup();
    const o = owner();
    const { ctx } = recordingCtx();
    t.service.draw(ctx, target('a', 0, { rotation: 90, widthPt: 792, heightPt: 612 }), tile(1), o);
    await flush();
    expect(renderAt(t, 0).viewport).toMatchObject({ rotation: 90, width: 792, height: 612 });
    expect(renderAt(t, 0).canvas).toEqual({ width: 792, height: 612 });
  });

  it('runs at most two renders, visible pages first, neighbours on prefetch and the rest on thumbnails', async () => {
    const t = setup();
    const o = owner();
    const { ctx } = recordingCtx();
    t.service.setWindow(windowOf(['b'], ['b', 'c'], ['b', 'c', 'd']));
    t.service.draw(ctx, target('a', 0), tile(1), o);
    t.service.draw(ctx, target('d', 3), tile(1), o);
    t.service.draw(ctx, target('c', 2), tile(1), o);
    t.service.draw(ctx, target('b', 1), tile(1), o);
    await flush();
    expect(MAX_CONCURRENT_RENDERS).toBe(2);
    expect(t.pdf.renders.map((render) => render.pageNumber)).toEqual([1, 4]);
    expect(t.service.stats()).toMatchObject({ running: 2, queued: 2 });

    renderAt(t, 0).finish();
    await flush();
    expect(t.pdf.renders.map((render) => render.pageNumber)).toEqual([1, 4, 2]);
    renderAt(t, 1).finish();
    await flush();
    expect(t.pdf.renders.map((render) => render.pageNumber)).toEqual([1, 4, 2, 3]);
    renderAt(t, 2).finish();
    renderAt(t, 3).finish();
    await flush();
    expect(t.sched.lanes).toEqual(['thumbnails', 'prefetch', 'visible', 'prefetch']);
    expect(t.service.stats()).toMatchObject({ entries: 4, running: 0, queued: 0 });
  });

  it('cancels renders that leave the ±2 window and asks again when the page comes back', async () => {
    const t = setup();
    const o = owner();
    const { ctx } = recordingCtx();
    t.service.setWindow(windowOf(['a']));
    t.service.draw(ctx, target('a'), tile(1), o);
    await flush();
    const render = renderAt(t, 0);

    t.service.setWindow(windowOf(['z']));
    expect(render.cancel).toHaveBeenCalledTimes(1);
    await flush();
    expect(t.service.stats()).toMatchObject({ entries: 0, running: 0, queued: 0 });
    expect(t.docs.releases[0]).toHaveBeenCalledTimes(1);
    expect(o.invalidate).not.toHaveBeenCalled();

    t.service.setWindow(windowOf(['a']));
    await flush();
    expect(o.invalidate).toHaveBeenCalledWith('a');
    expect(t.service.draw(ctx, target('a'), tile(1), o)).toBe('pending');
    await flush();
    expect(t.pdf.renders).toHaveLength(2);
  });

  it('cancels a queued render outright when its page leaves the window', async () => {
    const t = setup();
    const o = owner();
    const { ctx } = recordingCtx();
    t.service.setWindow(windowOf(['a', 'b', 'c']));
    t.service.draw(ctx, target('a', 0), tile(1), o);
    t.service.draw(ctx, target('b', 1), tile(1), o);
    t.service.draw(ctx, target('c', 2), tile(1), o);
    await flush();
    expect(t.service.stats()).toMatchObject({ running: 2, queued: 1 });
    t.service.setWindow(windowOf(['a', 'b']));
    expect(t.service.stats()).toMatchObject({ running: 2, queued: 0 });
    renderAt(t, 0).finish();
    renderAt(t, 1).finish();
    await flush();
    expect(t.pdf.renders).toHaveLength(2);
  });

  it('evicts the least recently drawn raster past the pool size and closes its bitmap', async () => {
    const a = 612 * 792 * 4;
    const b = 600 * 800 * 4;
    const c = 500 * 700 * 4;
    const t = setup({ poolBytes: a + b });
    const o = owner();
    const { ctx } = recordingCtx();
    t.service.setWindow(windowOf(['a', 'b', 'c']));
    t.service.draw(ctx, target('a', 0), tile(1), o);
    t.service.draw(ctx, target('b', 1), tile(1), o);
    await flush();
    renderAt(t, 0).finish();
    renderAt(t, 1).finish();
    await flush();
    expect(t.service.stats()).toMatchObject({ entries: 2, bytes: a + b });

    // Drawing `a` again makes `b` the least recently used raster.
    expect(t.service.draw(ctx, target('a', 0), tile(1), o)).toBe('done');
    t.service.draw(ctx, target('c', 2), tile(1), o);
    await flush();
    renderAt(t, 2).finish();
    await flush();
    expect(t.service.stats()).toMatchObject({ entries: 2, bytes: a + c, peakBytes: a + b });
    expect(bitmapOfWidth(t, 600).close).toHaveBeenCalledTimes(1);
    expect(bitmapOfWidth(t, 612).close).not.toHaveBeenCalled();
    expect(t.service.draw(ctx, target('b', 1), tile(1), o)).toBe('pending');
  });

  it('holds the document while its pages are hot and cleans pdf.js pages that leave the ±1 window', async () => {
    const t = setup();
    const o = owner();
    const { ctx } = recordingCtx();
    t.service.setWindow(windowOf(['a', 'b']));
    t.service.draw(ctx, target('a', 0), tile(1), o);
    t.service.draw(ctx, target('b', 1), tile(1), o);
    await flush();
    renderAt(t, 0).finish();
    renderAt(t, 1).finish();
    await flush();
    // One lease is kept for the document; the second render's lease goes back.
    expect(t.docs.releases).toHaveLength(2);
    expect(t.docs.releases.filter((release) => release.mock.calls.length > 0)).toHaveLength(1);

    t.service.setWindow(windowOf(['b'], ['b'], ['a', 'b']));
    await flush();
    expect(t.pdf.cleanups).toEqual([1]);
    expect(t.docs.releases.filter((release) => release.mock.calls.length > 0)).toHaveLength(1);

    t.service.setWindow(null);
    expect(t.docs.releases.every((release) => release.mock.calls.length === 1)).toBe(true);
  });

  it('release cancels the page renders, drops its rasters and cleans its pdf.js page', async () => {
    const t = setup();
    const o = owner();
    const { ctx } = recordingCtx();
    t.service.setWindow(windowOf(['a']));
    t.service.draw(ctx, target('a', 0), tile(1), o);
    await flush();
    renderAt(t, 0).finish();
    await flush();
    t.service.release(o, 'a');
    await flush();
    expect(bitmapOfWidth(t, 612).close).toHaveBeenCalledTimes(1);
    expect(t.service.stats().entries).toBe(0);
    expect(t.pdf.cleanups).toEqual([1]);
    expect(t.docs.releases[0]).toHaveBeenCalledTimes(1);

    t.service.draw(ctx, target('a', 0), tile(2), o);
    await flush();
    const render = renderAt(t, 1);
    t.service.release(o, 'a');
    expect(render.cancel).toHaveBeenCalledTimes(1);
    await flush();
    expect(t.service.stats()).toMatchObject({ entries: 0, running: 0 });
  });

  it('keeps a detached owner’s small renders and cancels its large ones', async () => {
    const t = setup();
    const thumb = owner();
    const { ctx } = recordingCtx();
    t.service.draw(ctx, target('a', 0), tile(1), thumb);
    t.service.draw(ctx, target('b', 1), tile(2), thumb);
    await flush();
    t.service.detach(thumb);
    expect(thumb.attached).toBe(false);
    expect(renderAt(t, 1).cancel).toHaveBeenCalledTimes(1);
    expect(renderAt(t, 0).cancel).not.toHaveBeenCalled();
    renderAt(t, 0).finish();
    await flush();
    expect(thumb.invalidate).toHaveBeenCalledWith('a');
    expect(thumb.invalidate).not.toHaveBeenCalledWith('b');
  });

  it('shows paper for a while when a page of an open document fails to render', async () => {
    const t = setup();
    const o = owner();
    const { ctx, drawImage } = recordingCtx();
    t.service.setWindow(windowOf(['a']));
    t.docs.setStatus('h1', { kind: 'ready' });
    t.service.draw(ctx, target('a'), tile(1), o);
    await flush();
    renderAt(t, 0).fail(new Error('bad page'));
    await flush();
    expect(o.invalidate).toHaveBeenCalledWith('a');
    expect(t.service.draw(ctx, target('a'), tile(1), o)).toBe('done');
    expect(drawImage).not.toHaveBeenCalled();
    t.advance(STATUS_RETRY_MS);
    expect(t.service.draw(ctx, target('a'), tile(1), o)).toBe('pending');
    await flush();
    expect(t.pdf.renders).toHaveLength(2);
  });

  it('draws nothing for unreadable bytes and waits on a locked document until it opens', async () => {
    const t = setup();
    const o = owner();
    const { ctx } = recordingCtx();
    t.docs.setStatus('bad', { kind: 'invalid', at: 1 }, false);
    expect(t.service.draw(ctx, target('x', 0, { hash: 'bad' }), tile(1), o)).toBe('done');

    t.docs.setStatus('h1', { kind: 'locked' }, false);
    expect(t.service.draw(ctx, target('a'), tile(1), o)).toBe('pending');
    await flush();
    expect(t.pdf.renders).toHaveLength(0);
    t.docs.setStatus('h1', { kind: 'ready' });
    await flush();
    expect(o.invalidate).toHaveBeenCalledWith('a');
    expect(t.service.draw(ctx, target('a'), tile(1), o)).toBe('pending');
    await flush();
    expect(t.pdf.renders).toHaveLength(1);
  });

  it('waits on a document that cannot load yet and asks for a missing blob again after the retry delay', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const t = setup();
    const o = owner();
    const { ctx } = recordingCtx();
    t.service.setWindow(windowOf(['a']));
    t.docs.failAcquire(new Error('pdf:missing'), { kind: 'unavailable', at: 1_000 });
    t.service.draw(ctx, target('a'), tile(1), o);
    await flush();
    expect(o.invalidate).toHaveBeenCalledTimes(1);
    expect(t.service.draw(ctx, target('a'), tile(1), o)).toBe('pending');

    vi.advanceTimersByTime(STATUS_RETRY_MS);
    await flush();
    expect(o.invalidate).toHaveBeenCalledTimes(1);

    t.docs.setRetry('h1', true);
    vi.advanceTimersByTime(STATUS_RETRY_MS);
    await flush();
    expect(o.invalidate).toHaveBeenCalledTimes(2);
    expect(t.service.draw(ctx, target('a'), tile(1), o)).toBe('pending');
    await flush();
    expect(t.pdf.renders).toHaveLength(1);
  });

  it('waits for quiet before upgrading a page that already shows a raster during contact', async () => {
    const t = setup();
    const o = owner();
    const { ctx, drawImage } = recordingCtx();
    t.service.setWindow(windowOf(['a']));
    t.service.draw(ctx, target('a'), tile(1), o);
    await flush();
    renderAt(t, 0).finish();
    await flush();

    t.sched.scheduler.inContact = true;
    expect(t.service.draw(ctx, target('a'), tile(2), o)).toBe('pending');
    // The scale-1 raster stands in, scaled, while the scale-2 one renders.
    expect(drawImage).toHaveBeenCalledTimes(1);
    await flush();
    expect(t.sched.scheduler.quiet).toHaveBeenCalledWith(UPGRADE_QUIET_MS, expect.any(AbortSignal));
    renderAt(t, 1).finish();
    await flush();
    expect(t.sched.lanes).toEqual(['visible', 'visible']);
    expect(t.service.draw(ctx, target('a'), tile(2), o)).toBe('done');
  });

  it('renders deep zooms as bled blocks and draws them without the bleed', async () => {
    const t = setup();
    const o = owner();
    const { ctx, drawImage } = recordingCtx();
    t.service.setWindow(windowOf(['a']));
    const rect = { x: 0, y: 0, w: 100, h: 100 };
    t.service.draw(ctx, target('a'), tile(8, rect), o);
    await flush();
    expect(t.pdf.renders).toHaveLength(1);
    const side = BLOCK_PX + 2 * BLOCK_BLEED_PX;
    expect(renderAt(t, 0).canvas).toEqual({ width: side, height: side });
    const viewport = renderAt(t, 0).viewport;
    expect(viewport).toMatchObject({ offsetX: BLOCK_BLEED_PX, offsetY: BLOCK_BLEED_PX });
    expect(viewport.scale).toBeCloseTo(8, 9);
    renderAt(t, 0).finish();
    await flush();
    expect(t.service.draw(ctx, target('a'), tile(8, rect), o)).toBe('done');
    expect(drawImage.mock.calls[0]?.slice(1)).toEqual([
      BLOCK_BLEED_PX,
      BLOCK_BLEED_PX,
      expect.closeTo(800, 6),
      expect.closeTo(800, 6),
      0,
      0,
      100,
      100,
    ]);
  });

  it('swallows an owner that refuses invalidation', async () => {
    const t = setup();
    const o: RasterOwner = {
      attached: true,
      invalidate: () => {
        throw new Error('engine destroyed');
      },
    };
    const { ctx } = recordingCtx();
    t.service.draw(ctx, target('a'), tile(1), o);
    await flush();
    renderAt(t, 0).finish();
    await flush();
    expect(t.service.stats().entries).toBe(1);
  });

  it('destroy cancels renders, closes bitmaps, gives documents back and stops listening', async () => {
    const t = setup();
    const o = owner();
    const { ctx } = recordingCtx();
    t.service.setWindow(windowOf(['a', 'b']));
    t.service.draw(ctx, target('a', 0), tile(1), o);
    await flush();
    renderAt(t, 0).finish();
    await flush();
    t.service.draw(ctx, target('b', 1), tile(1), o);
    await flush();
    expect(t.docs.listenerCount()).toBe(1);

    t.service.destroy();
    expect(renderAt(t, 1).cancel).toHaveBeenCalledTimes(1);
    expect(bitmapOfWidth(t, 612).close).toHaveBeenCalledTimes(1);
    expect(t.docs.releases[0]).toHaveBeenCalledTimes(1);
    expect(t.docs.listenerCount()).toBe(0);
    expect(t.service.draw(ctx, target('a', 0), tile(1), o)).toBe('done');
    t.service.destroy();
    await flush();
    expect(t.service.stats()).toMatchObject({ entries: 0, queued: 0 });
  });
});
