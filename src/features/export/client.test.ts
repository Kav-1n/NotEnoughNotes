/**
 * The export worker client against a scripted worker: the request envelope and transfer list, progress, foreign and
 * failed answers, worker errors, cancellation, the `needs` rounds (source page rasters with a page-by-page retry, text
 * run rasters split per box) and the canvas helpers behind a stubbed `document`. The happy path through the real
 * worker handler is in `pdfExport.test.ts`.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  EXPORT_TEXT_RASTER_DPI,
  MAX_NEEDS_ROUNDS,
  canvasMeasureRun,
  canvasRasterRunBox,
  isAbortError,
  runPdfExport,
  runSvgExport,
  type ExportWorkerPort,
  type MeasureRun,
  type RasterRunBox,
  type RasterSources,
} from './client';
import { cssFontOf } from './fontFiles';
import {
  EXPORT_BUILD_REQUEST,
  EXPORT_BUILD_SVG_REQUEST,
  EXPORT_PLAN_VERSION,
  planTransferables,
  runRasterKey,
  sourceRasterKey,
  type ExportPagePlan,
  type ExportPdfPlacement,
  type ExportPlan,
  type ExportRect,
  type ExportRunRef,
  type ExportSource,
  type ExportTextItem,
  type ExportTextRun,
  type ExportWorkerResult,
} from './protocol';
import { splitRunText } from './textSplit';

const FRAME = { x: 10, y: 20, w: 200, h: 40, rot: 0 };

function placement(hash: string, pageIndex: number, rotation: number): ExportPdfPlacement {
  return { hash, pageIndex, rotation, x: 0, y: 0, w: 612, h: 792 };
}

function page(
  pageId: string,
  pdf: ExportPdfPlacement | null,
  texts: readonly ExportTextItem[] = [],
): ExportPagePlan {
  return {
    pageId,
    width: 612,
    height: 792,
    tone: 'light',
    surface: '#ffffff',
    darkPaperHex: '#222129',
    template: null,
    divider: null,
    customImage: null,
    pdf,
    images: [],
    strokes: { bytes: new Uint8Array(0), offsets: Uint32Array.of(0) },
    texts,
    skippedItems: 0,
  };
}

function source(hash: string, password: string | null): ExportSource {
  return { hash, bytes: new Uint8Array([hash.length, 1, 2, 3]), password };
}

function plan(pages: readonly ExportPagePlan[], sources: readonly ExportSource[] = []): ExportPlan {
  return {
    v: EXPORT_PLAN_VERSION,
    meta: { title: 'Field notes', createdAtMs: 0 },
    options: { style: 'asShown', includeLines: true },
    pages,
    sources,
    images: [],
    fonts: [],
    rasters: [],
  };
}

const RUN: ExportTextRun = {
  text: 'Hello wide world',
  fontKey: '@fontsource/newsreader/files/newsreader-latin-700-italic.woff2',
  fallbackKey: '@fontsource/inter/files/inter-latin-700-italic.woff2',
  sizePt: 12,
  color: { rgb: '#191820', alpha: 0.5 },
  underline: false,
  strike: false,
  highlight: null,
  link: null,
  markerText: null,
  boxes: [
    { x: 0, y: 0, w: 60, h: 14 },
    { x: 0, y: 14, w: 60, h: 14 },
  ],
};

interface Posted {
  readonly id: string;
  readonly type: string;
  readonly payload: ExportPlan;
  readonly transfer: readonly Transferable[];
}

interface FakeWorker extends ExportWorkerPort {
  readonly posted: Posted[];
  readonly terminated: number;
  /** Delivers `data` as the worker's message. */
  send(data: unknown): void;
  /** Fires the worker's `error` event. */
  fail(message: string): void;
}

type Script = (worker: FakeWorker, posted: Posted) => void;

function fakeWorker(script: Script = () => undefined): FakeWorker {
  let terminated = 0;
  const worker: FakeWorker = {
    onmessage: null,
    onerror: null,
    posted: [],
    get terminated() {
      return terminated;
    },
    postMessage(message, transfer) {
      const posted = { ...(message as Omit<Posted, 'transfer'>), transfer };
      worker.posted.push(posted);
      script(worker, posted);
    },
    terminate() {
      terminated += 1;
    },
    send(data) {
      worker.onmessage?.({ data } as MessageEvent<unknown>);
    },
    fail(message) {
      worker.onerror?.({ message } as ErrorEvent);
    },
  };
  return worker;
}

function answer(worker: FakeWorker, posted: Posted, result: ExportWorkerResult): void {
  worker.send({ id: posted.id, ok: true, result });
}

const DONE_PDF = new Uint8Array([37, 80, 68, 70]);
const DONE: ExportWorkerResult = { type: 'done', pdf: DONE_PDF, skipped: { strokes: 1, items: 2 } };

/** Answers the first request with `needs`, every later one with `done`. */
function needsOnce(sources: readonly string[], runs: readonly ExportRunRef[]): Script {
  return (worker, posted) => {
    if (posted.id === 'export-0') {
      answer(worker, posted, { type: 'needs', sources, runs, plan: posted.payload });
      return;
    }
    answer(worker, posted, DONE);
  };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}

function rasterPage(
  pageIndex: number,
  rotation: number,
): Awaited<ReturnType<RasterSources>>[number] {
  return {
    pageIndex,
    rotation,
    png: new Uint8Array([pageIndex, rotation]),
    widthPx: 10,
    heightPx: 20,
  };
}

const measure: MeasureRun = (_run, text) => text.length * 6;

const noRuns: RasterRunBox = () => Promise.reject(new Error('no text runs in this test'));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isAbortError', () => {
  it('is true only for a DOMException named AbortError', () => {
    expect(isAbortError(new DOMException('stop', 'AbortError'))).toBe(true);
    expect(isAbortError(new DOMException('gone', 'NotFoundError'))).toBe(false);
    expect(isAbortError(new Error('AbortError'))).toBe(false);
    expect(isAbortError({ name: 'AbortError' })).toBe(false);
  });
});

describe('runPdfExport', () => {
  it('rejects before it creates a worker when the export is already cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    const createWorker = vi.fn(() => fakeWorker());
    const error = await rejection(
      runPdfExport({ createWorker, plan: plan([page('p1', null)]), signal: controller.signal }),
    );
    expect(isAbortError(error)).toBe(true);
    expect(createWorker).not.toHaveBeenCalled();
  });

  it('posts the plan with its buffers, reports progress, skips foreign messages and resolves with the PDF', async () => {
    const p = plan([page('p1', placement('h1', 0, 0))], [source('h1', null)]);
    const worker = fakeWorker((w, posted) => {
      w.send(null);
      w.send('done');
      w.send({ id: 7, ok: true });
      w.send({ id: 'export-9', ok: true, result: DONE });
      answer(w, posted, { type: 'progress', done: 1, total: 2 });
      answer(w, posted, DONE);
    });
    const onProgress = vi.fn();
    const result = await runPdfExport({ createWorker: () => worker, plan: p, onProgress });

    expect(result).toEqual({ pdf: DONE_PDF, skipped: { strokes: 1, items: 2 } });
    expect(onProgress.mock.calls).toEqual([[1, 2]]);
    expect(worker.posted).toHaveLength(1);
    expect(worker.posted[0]).toMatchObject({
      id: 'export-0',
      type: EXPORT_BUILD_REQUEST,
      payload: p,
    });
    expect(worker.posted[0]?.transfer).toEqual(planTransferables(p));
    expect(worker.posted[0]?.transfer).toContain(p.sources[0]?.bytes.buffer);
    expect(worker.terminated).toBe(1);
    expect(worker.onmessage).toBeNull();
    expect(worker.onerror).toBeNull();
  });

  it('rejects with the worker’s error message and terminates the worker', async () => {
    const worker = fakeWorker((w, posted) => {
      w.send({ id: posted.id, ok: false, error: 'pdf-lib failed' });
    });
    const error = await rejection(
      runPdfExport({ createWorker: () => worker, plan: plan([page('p1', null)]) }),
    );
    expect(error).toEqual(new Error('pdf-lib failed'));
    expect(worker.terminated).toBe(1);
  });

  it('rejects when the worker itself fails, with a fallback message', async () => {
    const named = fakeWorker((w) => {
      w.fail('out of memory');
    });
    expect(
      await rejection(runPdfExport({ createWorker: () => named, plan: plan([page('p1', null)]) })),
    ).toEqual(new Error('out of memory'));

    const silent = fakeWorker((w) => {
      w.fail('');
    });
    expect(
      await rejection(runPdfExport({ createWorker: () => silent, plan: plan([page('p1', null)]) })),
    ).toEqual(new Error('export worker failed'));
    expect(silent.terminated).toBe(1);
  });

  it('rejects with AbortError when cancelled during a build, and stops listening', async () => {
    const controller = new AbortController();
    const worker = fakeWorker();
    const pending = rejection(
      runPdfExport({
        createWorker: () => worker,
        plan: plan([page('p1', null)]),
        signal: controller.signal,
      }),
    );
    expect(worker.posted).toHaveLength(1);
    controller.abort();
    expect(isAbortError(await pending)).toBe(true);
    expect(worker.terminated).toBe(1);
    expect(worker.onmessage).toBeNull();
  });

  it('answers needs with source page and text run rasters, then sends the plan again', async () => {
    const p = plan(
      [
        page('p1', placement('h1', 0, 0)),
        page('p2', placement('h1', 1, 90), [{ frame: FRAME, runs: [RUN] }]),
        page('p3', placement('h2', 0, 0)),
      ],
      [source('h1', 'secret'), source('h2', null)],
    );
    const worker = fakeWorker(
      needsOnce(
        ['h1', 'h1'],
        [
          { page: 1, text: 0, run: 0 },
          { page: 5, text: 0, run: 0 },
        ],
      ),
    );
    const rasterSources = vi.fn<RasterSources>((_bytes, requests) =>
      Promise.resolve(requests.map((r) => rasterPage(r.pageIndex, r.rotation))),
    );
    const boxes: { box: ExportRect; part: string }[] = [];
    const rasterRunBox = vi.fn<RasterRunBox>((_run, box, part) => {
      boxes.push({ box, part });
      return Promise.resolve(
        boxes.length === 1 ? { png: new Uint8Array([9]), widthPx: 250, heightPx: 59 } : null,
      );
    });
    const onProgress = vi.fn();

    const result = await runPdfExport({
      createWorker: () => worker,
      plan: p,
      rasterSources,
      rasterRunBox,
      measureRun: measure,
      onProgress,
    });

    expect(result.pdf).toBe(DONE_PDF);
    expect(rasterSources).toHaveBeenCalledTimes(1);
    expect(rasterSources).toHaveBeenCalledWith(
      p.sources[0]?.bytes,
      [
        { pageIndex: 0, rotation: 0 },
        { pageIndex: 1, rotation: 90 },
      ],
      { password: 'secret' },
    );
    const parts = splitRunText(RUN.text, [60, 60], (s) => s.length * 6);
    expect(boxes).toEqual([
      { box: RUN.boxes[0], part: parts[0] },
      { box: RUN.boxes[1], part: parts[1] },
    ]);

    expect(worker.posted.map((m) => m.id)).toEqual(['export-0', 'export-1']);
    const again = worker.posted[1]?.payload;
    expect(again?.pages).toEqual(p.pages);
    const ref = { page: 1, text: 0, run: 0 };
    expect(again?.rasters.map((r) => [r.key, r.widthPx, r.heightPx])).toEqual([
      [sourceRasterKey('h1', 0, 0), 10, 20],
      [sourceRasterKey('h1', 1, 90), 10, 20],
      [runRasterKey(ref, 0), 250, 59],
      [runRasterKey(ref, 1), 1, 1],
    ]);
    // The box the canvas could not draw is a transparent 1 px PNG.
    expect([...(again?.rasters[3]?.png.slice(0, 4) ?? [])]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(worker.posted[1]?.transfer).toContain(again?.rasters[0]?.png.buffer);
    expect(worker.terminated).toBe(1);
  });

  it('retries a failed batch page by page and leaves out only the page that cannot be drawn', async () => {
    const p = plan(
      [page('p1', placement('h1', 0, 0)), page('p2', placement('h1', 1, 0))],
      [source('h1', null)],
    );
    const worker = fakeWorker(needsOnce(['h1'], []));
    const rasterSources = vi.fn<RasterSources>((_bytes, requests) => {
      const [only] = requests;
      if (requests.length !== 1 || only === undefined) {
        return Promise.reject(new Error('batch failed'));
      }
      return only.pageIndex === 1
        ? Promise.reject(new Error('page 2 is damaged'))
        : Promise.resolve([rasterPage(only.pageIndex, only.rotation)]);
    });
    const controller = new AbortController();

    await runPdfExport({
      createWorker: () => worker,
      plan: p,
      signal: controller.signal,
      rasterSources,
      rasterRunBox: noRuns,
      measureRun: measure,
    });

    expect(rasterSources).toHaveBeenCalledTimes(3);
    expect(rasterSources.mock.calls[0]?.[2]).toEqual({ password: null, signal: controller.signal });
    const again = worker.posted[1]?.payload;
    expect(again?.rasters.map((r) => r.key)).toEqual([sourceRasterKey('h1', 0, 0)]);
    expect(again?.pages[0]).toEqual(p.pages[0]);
    expect(again?.pages[1]).toEqual({ ...p.pages[1], pdf: null, skippedItems: 1 });
  });

  it('leaves out every page of a source the plan does not carry', async () => {
    const p = plan([page('p1', placement('gone', 0, 0)), page('p2', null)]);
    const worker = fakeWorker(needsOnce(['gone'], []));
    const rasterSources = vi.fn<RasterSources>(() => Promise.resolve([]));
    await runPdfExport({
      createWorker: () => worker,
      plan: p,
      rasterSources,
      rasterRunBox: noRuns,
      measureRun: measure,
    });
    expect(rasterSources).not.toHaveBeenCalled();
    const again = worker.posted[1]?.payload;
    expect(again?.pages[0]?.pdf).toBeNull();
    expect(again?.pages[0]?.skippedItems).toBe(1);
    expect(again?.pages[1]).toEqual(p.pages[1]);
  });

  it('passes a cancel through the source rasters, in the batch and in the retry', async () => {
    const p = plan([page('p1', placement('h1', 0, 0))], [source('h1', null)]);
    const abort = (): Promise<never> => Promise.reject(new DOMException('stop', 'AbortError'));

    const batch = fakeWorker(needsOnce(['h1'], []));
    const batchError = await rejection(
      runPdfExport({
        createWorker: () => batch,
        plan: p,
        rasterSources: abort,
        rasterRunBox: noRuns,
      }),
    );
    expect(isAbortError(batchError)).toBe(true);
    expect(batch.terminated).toBe(1);

    let calls = 0;
    const retry = fakeWorker(needsOnce(['h1'], []));
    const retryError = await rejection(
      runPdfExport({
        createWorker: () => retry,
        plan: p,
        rasterSources: () => {
          calls += 1;
          return calls === 1 ? Promise.reject(new Error('batch failed')) : abort();
        },
        rasterRunBox: noRuns,
      }),
    );
    expect(isAbortError(retryError)).toBe(true);
    expect(calls).toBe(2);
    expect(retry.posted).toHaveLength(1);
  });

  it('stops between the boxes of a text run when cancelled', async () => {
    const p = plan([page('p1', null, [{ frame: FRAME, runs: [RUN] }])]);
    const controller = new AbortController();
    const worker = fakeWorker(needsOnce([], [{ page: 0, text: 0, run: 0 }]));
    const rasterRunBox = vi.fn<RasterRunBox>(() => {
      controller.abort();
      return Promise.resolve({ png: new Uint8Array([1]), widthPx: 1, heightPx: 1 });
    });
    const error = await rejection(
      runPdfExport({
        createWorker: () => worker,
        plan: p,
        signal: controller.signal,
        rasterRunBox,
        measureRun: measure,
      }),
    );
    expect(isAbortError(error)).toBe(true);
    expect(rasterRunBox).toHaveBeenCalledTimes(1);
    expect(worker.posted).toHaveLength(1);
  });

  it(`gives up after ${String(MAX_NEEDS_ROUNDS)} rounds of needs`, async () => {
    const worker = fakeWorker((w, posted) => {
      answer(w, posted, { type: 'needs', sources: [], runs: [], plan: posted.payload });
    });
    const error = await rejection(
      runPdfExport({ createWorker: () => worker, plan: plan([page('p1', null)]) }),
    );
    expect(error).toEqual(new Error('The export worker kept asking for rasters'));
    expect(worker.posted).toHaveLength(MAX_NEEDS_ROUNDS + 1);
    expect(worker.terminated).toBe(1);
  });
});

interface FakeContext {
  font: string;
  fillStyle: string;
  textBaseline: string;
  /** The font ascent `measureText` reports; 0 reports no font metrics. */
  ascent: number;
  readonly scale: Mock;
  readonly fillText: Mock;
  measureText(text: string): {
    width: number;
    fontBoundingBoxAscent: number;
    fontBoundingBoxDescent: number;
  };
}

interface FakeCanvas {
  width: number;
  height: number;
  /** The size when the PNG was taken (the helper zeroes it afterwards). */
  encodedAt: readonly [number, number] | null;
  getContext(kind: string): FakeContext | null;
  toBlob(callback: (blob: Blob | null) => void, type: string): void;
}

interface CanvasStub {
  readonly canvases: FakeCanvas[];
  readonly context: FakeContext;
  readonly loadFont: Mock<() => Promise<unknown>>;
  hasContext: boolean;
  encodes: boolean;
}

/** A `document` with fake 2D canvases; every canvas shares one context. */
describe('runSvgExport (C2)', () => {
  const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
  const SVG_DONE: ExportWorkerResult = {
    type: 'done',
    svg: SVG,
    skipped: { strokes: 0, items: 1 },
  };

  it('posts the SVG build type, answers needs like the PDF and resolves with the document', async () => {
    const p = plan([page('p1', placement('h1', 0, 0))], [source('h1', null)]);
    const worker = fakeWorker((w, posted) => {
      if (posted.id === 'export-0') {
        answer(w, posted, { type: 'needs', sources: ['h1'], runs: [], plan: posted.payload });
        return;
      }
      answer(w, posted, { type: 'progress', done: 1, total: 1 });
      answer(w, posted, SVG_DONE);
    });
    const rasterSources = vi.fn<RasterSources>((_bytes, requests) =>
      Promise.resolve(requests.map((r) => rasterPage(r.pageIndex, r.rotation))),
    );
    const onProgress = vi.fn();
    const result = await runSvgExport({
      createWorker: () => worker,
      plan: p,
      rasterSources,
      rasterRunBox: noRuns,
      measureRun: measure,
      onProgress,
    });
    expect(result).toEqual({ svg: SVG, skipped: { strokes: 0, items: 1 } });
    expect(worker.posted.map((m) => [m.id, m.type])).toEqual([
      ['export-0', EXPORT_BUILD_SVG_REQUEST],
      ['export-1', EXPORT_BUILD_SVG_REQUEST],
    ]);
    expect(worker.posted[1]?.payload.rasters.map((r) => r.key)).toEqual([
      sourceRasterKey('h1', 0, 0),
    ]);
    expect(onProgress.mock.calls).toEqual([[1, 1]]);
    expect(worker.terminated).toBe(1);
  });

  it('rejects when the worker answers the other format, and terminates the worker', async () => {
    const pdfAnswer = fakeWorker((w, posted) => {
      answer(w, posted, DONE);
    });
    expect(
      await rejection(
        runSvgExport({ createWorker: () => pdfAnswer, plan: plan([page('p1', null)]) }),
      ),
    ).toEqual(new Error('The export worker did not answer with an SVG'));
    expect(pdfAnswer.terminated).toBe(1);

    const svgAnswer = fakeWorker((w, posted) => {
      answer(w, posted, SVG_DONE);
    });
    expect(
      await rejection(
        runPdfExport({ createWorker: () => svgAnswer, plan: plan([page('p1', null)]) }),
      ),
    ).toEqual(new Error('The export worker did not answer with a PDF'));
  });

  it('rejects with AbortError when cancelled during the build, and terminates the worker', async () => {
    const controller = new AbortController();
    const worker = fakeWorker();
    const pending = rejection(
      runSvgExport({
        createWorker: () => worker,
        plan: plan([page('p1', null)]),
        signal: controller.signal,
      }),
    );
    await Promise.resolve();
    controller.abort();
    expect(isAbortError(await pending)).toBe(true);
    expect(worker.posted[0]?.type).toBe(EXPORT_BUILD_SVG_REQUEST);
    expect(worker.terminated).toBe(1);
  });
});

function stubCanvasDocument(
  loadFont: () => Promise<unknown> = () => Promise.resolve([]),
): CanvasStub {
  const context: FakeContext = {
    font: '',
    fillStyle: '',
    textBaseline: '',
    ascent: 0,
    scale: vi.fn(),
    fillText: vi.fn(),
    measureText(text) {
      return {
        width: text.length * 5,
        fontBoundingBoxAscent: this.ascent,
        fontBoundingBoxDescent: this.ascent === 0 ? 0 : 3,
      };
    },
  };
  const stub: CanvasStub = {
    canvases: [],
    context,
    loadFont: vi.fn(loadFont),
    hasContext: true,
    encodes: true,
  };
  vi.stubGlobal('document', {
    fonts: { load: stub.loadFont },
    createElement(tag: string): FakeCanvas {
      expect(tag).toBe('canvas');
      const canvas: FakeCanvas = {
        width: 300,
        height: 150,
        encodedAt: null,
        getContext: (kind) => {
          expect(kind).toBe('2d');
          return stub.hasContext ? context : null;
        },
        toBlob: (callback, type) => {
          expect(type).toBe('image/png');
          canvas.encodedAt = [canvas.width, canvas.height];
          callback(stub.encodes ? new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]) : null);
        },
      };
      stub.canvases.push(canvas);
      return canvas;
    },
  });
  return stub;
}

describe('canvasMeasureRun', () => {
  it('measures with the run’s face on a canvas, or estimates without one', () => {
    const stub = stubCanvasDocument();
    expect(canvasMeasureRun(RUN, 'Hello')).toBe(25);
    expect(stub.context.font).toBe(cssFontOf(RUN.fontKey, 12));
    stub.hasContext = false;
    expect(canvasMeasureRun(RUN, 'Hello')).toBe(5 * 12 * 0.5);
    // One measuring canvas for the session.
    expect(stub.canvases.length).toBeLessThanOrEqual(1);
  });
});

describe('canvasRasterRunBox', () => {
  const scale = EXPORT_TEXT_RASTER_DPI / 72;
  const box = { x: 0, y: 0, w: 60, h: 14 };

  it('draws the part at 300 dpi in the run’s colour on the font’s baseline, then frees the canvas', async () => {
    const stub = stubCanvasDocument();
    const raster = await canvasRasterRunBox(RUN, box, 'Hello');
    const widthPx = Math.ceil(60 * scale);
    const heightPx = Math.ceil(14 * scale);
    expect(raster).toEqual({ png: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), widthPx, heightPx });
    const [canvas] = stub.canvases;
    expect(canvas?.encodedAt).toEqual([widthPx, heightPx]);
    expect([canvas?.width, canvas?.height]).toEqual([0, 0]);
    expect(stub.loadFont).toHaveBeenCalledWith(cssFontOf(RUN.fontKey, 12), 'Hello');
    expect(stub.context.scale).toHaveBeenCalledWith(widthPx / 60, heightPx / 14);
    expect(stub.context.font).toBe(cssFontOf(RUN.fontKey, 12));
    expect(stub.context.fillStyle).toBe('rgba(25, 24, 32, 0.5)');
    expect(stub.context.textBaseline).toBe('alphabetic');
    // Without font metrics: ascent 0.8 em and descent 0.2 em, centred in the box.
    const [text, x, y] = stub.context.fillText.mock.calls[0] as [string, number, number];
    expect([text, x]).toEqual(['Hello', 0]);
    expect(y).toBeCloseTo((14 - 12) / 2 + 9.6, 6);
  });

  it('uses the font’s own metrics, draws even when the face fails to load and caps the canvas size', async () => {
    const stub = stubCanvasDocument(() => Promise.reject(new Error('offline')));
    stub.context.ascent = 10;
    const raster = await canvasRasterRunBox(RUN, { x: 0, y: 0, w: 5000, h: 14 }, 'Wide');
    expect(raster?.widthPx).toBe(8192);
    const [, , y] = stub.context.fillText.mock.calls[0] as [string, number, number];
    expect(y).toBeCloseTo((14 - 13) / 2 + 10, 6);
  });

  it('makes a 1 px raster of a blank part without loading a font', async () => {
    const stub = stubCanvasDocument();
    const raster = await canvasRasterRunBox(RUN, box, '   ');
    expect(raster?.widthPx).toBe(1);
    expect(raster?.heightPx).toBe(1);
    expect(stub.loadFont).not.toHaveBeenCalled();
    expect(stub.context.fillText).not.toHaveBeenCalled();
  });

  it('returns null without a 2D context and rejects when the PNG cannot be encoded', async () => {
    const stub = stubCanvasDocument();
    stub.hasContext = false;
    expect(await canvasRasterRunBox(RUN, box, 'Hello')).toBeNull();
    expect([stub.canvases[0]?.width, stub.canvases[0]?.height]).toEqual([0, 0]);

    stub.hasContext = true;
    stub.encodes = false;
    expect(await rejection(canvasRasterRunBox(RUN, box, 'Hello'))).toEqual(
      new Error('PNG encode failed'),
    );
    expect([stub.canvases[1]?.width, stub.canvases[1]?.height]).toEqual([0, 0]);
  });
});
