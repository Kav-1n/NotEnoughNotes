/**
 * C2 selection export end to end in Node (`exportSelection`): a notebook page with ink, a highlighter, typed text and
 * an image is planned as on the main thread for one selection, written by the `export` worker's handler in process
 * (both request types, as `src/workers/export.ts` routes them) and read back: the SVG's viewBox and embedded font, the
 * PDF's one page of the crop size, the PNG's print look, crop and scale on a stubbed canvas. Also the file names and
 * MIME types, a selected image whose bytes are not on this device (one skipped item in every format), the 30 s
 * deadline (a plain `Error`, the worker terminated), cancel (`AbortError`) and the caps (`ExportCapError`). The browser
 * test `e2e/c2-selection-export.spec.ts` reopens real files.
 */
import { PDFDocument } from '@cantoo/pdf-lib';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ExportItem, ItemKind } from '@/engine';
import { TOOL, encodeStroke, type ToolCode } from '@/ink';
import { notebookDocId, notebookOf, pageDocId, pageOf, type PageEntry } from '@/model';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import {
  runExport,
  runPdfExport,
  type ExportWorkerPort,
  type RasterRunBox,
  type RunPdfExportOptions,
} from './client';
import { createFontFiles } from './fontFiles';
import { buildExportPlan } from './plan';
import {
  EXPORT_BUILD_REQUEST,
  ExportCapError,
  type ExportOptions,
  type ExportSelection,
} from './protocol';
import {
  PDF_MIME_TYPE,
  PNG_MIME_TYPE,
  exportSelection,
  type RenderSelection,
  type SelectionExportDeps,
  type SelectionExportRequest,
} from './session';
import { SVG_MIME_TYPE } from './svg/mimeType';
import { handleExportRequest } from './worker';

/** A 1×1 transparent PNG. */
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

const LINE: readonly (readonly [number, number])[] = [
  [100, 120],
  [160, 130],
  [220, 150],
  [280, 140],
];
const TEXT_FRAME = { x: 90, y: 300, w: 300, h: 60, rot: 0 };
const IMAGE_FRAME = { x: 300, y: 200, w: 60, h: 60, rot: 0 };
/** The selection's page-pt bounds, as `SelectionSnapshot.bounds`; the crop adds 12 pt on every side. */
const BOUNDS = { x: 90, y: 110, w: 300, h: 250 };
const CROP = { x: 78, y: 98, w: 324, h: 274 };
const NO_LINES: ExportOptions = { style: 'asShown', includeLines: false };

function strokeBytes(tool: ToolCode, color: string, ms: number, width = 4, dx = 0): Uint8Array {
  return encodeStroke({
    algorithmVersion: 1,
    tool,
    style: { color, width, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    samples: {
      x: Float64Array.from(LINE, (p) => p[0] + dx),
      y: Float64Array.from(LINE, (p) => p[1]),
      t: Float64Array.from(LINE, (_, i) => i * 16),
    },
    createdAt: { ms, counter: 0 },
    pressureMode: 'none',
  });
}

function itemKind(kind: string, exportPart: ItemKind['exportPart']): ItemKind {
  return {
    kind,
    layer: 'dom',
    bounds: (item) => ({ x: item.frame.x, y: item.frame.y, w: item.frame.w, h: item.frame.h }),
    hitTest: () => false,
    transform: () => ({}),
    exportPart,
  };
}

interface Seeded {
  readonly handle: TestServicesHandle;
  readonly notebookId: string;
  readonly page: PageEntry;
  readonly selection: ExportSelection;
}

async function seed(handle: TestServicesHandle): Promise<Seeded> {
  const { services } = handle;
  const imageHash = await services.blobStore.put(
    new Blob([PNG], { type: 'image/png' }),
    'image/png',
  );
  const notebookId = services.ids.newId();
  const nb = notebookOf(await services.docStore.open(notebookDocId(notebookId)), services.model);
  nb.ensureMeta(
    {
      notebookId,
      defaults: {
        size: { w: 612, h: 792 },
        template: { kind: 'lined', spacing: 'college', showMargin: true },
        paper: 'white',
      },
    },
    'local',
  );
  const page = nb.pages.create({ order: 'a0' }, 'local');
  const other = nb.pages.create({ order: 'a1' }, 'local');
  services.library.accessor.create(
    { id: notebookId, title: 'Field notes', folder: null, cover: { kind: 'page1' }, pageCount: 2 },
    'local',
  );
  const text: ExportItem = {
    kind: 'text',
    frame: TEXT_FRAME,
    runs: [
      {
        text: 'Hello selection',
        font: 'inter',
        sizePt: 14,
        color: '#191820',
        boxes: [{ x: 0, y: 0, w: 200, h: 18 }],
      },
    ],
  };
  services.items.register(itemKind('t-text', () => Promise.resolve(text)));
  services.items.register(
    itemKind('t-image', () =>
      Promise.resolve({
        kind: 'image',
        sha256: imageHash,
        mime: 'image/png',
        frame: IMAGE_FRAME,
        crop: null,
      }),
    ),
  );
  // An image whose bytes were never stored here, as one still to sync to this device.
  services.items.register(
    itemKind('t-lost', () =>
      Promise.resolve({
        kind: 'image',
        sha256: 'f'.repeat(64),
        mime: 'image/png',
        frame: IMAGE_FRAME,
        crop: null,
      }),
    ),
  );
  const write = async (entry: PageEntry, fill: (p: ReturnType<typeof pageOf>) => void) => {
    const p = pageOf(await services.docStore.open(pageDocId(entry.id)), services.model);
    p.ensureMeta({ pageId: entry.id, notebookId }, 'local');
    fill(p);
  };
  await write(page, (p) => {
    p.setStroke('s1', strokeBytes(TOOL.ballpoint, '#191820ff', 1000), 'local');
    p.setStroke('s2', strokeBytes(TOOL.highlighter, '#ffe066ff', 1001, 16), 'local');
    p.setStroke('s3', strokeBytes(TOOL.ballpoint, '#3d4db7ff', 1002, 4, 200), 'local');
    p.createItem({ id: 'i1', kind: 't-text', frame: TEXT_FRAME }, 'local');
    p.createItem({ id: 'i2', kind: 't-image', frame: IMAGE_FRAME }, 'local');
    p.createItem({ id: 'i3', kind: 't-image', frame: IMAGE_FRAME }, 'local');
    p.createItem({ id: 'i4', kind: 't-lost', frame: IMAGE_FRAME }, 'local');
  });
  await write(other, (p) => {
    p.setStroke('s1', strokeBytes(TOOL.ballpoint, '#191820ff', 1000), 'local');
  });
  return {
    handle,
    notebookId,
    page,
    selection: { pageId: page.id, strokeIds: ['s1', 's2'], itemIds: ['i1', 'i2'], bounds: BOUNDS },
  };
}

interface WorkerLog {
  created: number;
  terminated: number;
  types: string[];
}

/** The `export` worker run in process: same envelopes, same handler, both request types. */
function inProcessWorker(log: WorkerLog, silent = false): () => ExportWorkerPort {
  return () => {
    log.created += 1;
    const port: ExportWorkerPort = {
      onmessage: null,
      onerror: null,
      postMessage(message) {
        const { id, type, payload } = message as {
          readonly id: string;
          readonly type: string;
          readonly payload: unknown;
        };
        log.types.push(type);
        if (silent) return;
        const reply = (data: unknown): void => {
          port.onmessage?.({ data } as MessageEvent<unknown>);
        };
        handleExportRequest(
          payload,
          (result) => {
            reply({ id, ok: true, result });
          },
          type,
        ).catch((error: unknown) => {
          reply({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
        });
      },
      terminate() {
        log.terminated += 1;
      },
    };
    return port;
  };
}

const rasterRunBox: RasterRunBox = () =>
  Promise.resolve({ png: PNG.slice(), widthPx: 1, heightPx: 1 });

function withRasters(options: RunPdfExportOptions): RunPdfExportOptions {
  return {
    ...options,
    rasterRunBox,
    measureRun: (_run, text) => text.length * 7,
    rasterSources: () => Promise.reject(new Error('no pdf.js in this test')),
  };
}

function deps(
  seeded: Seeded,
  log: WorkerLog,
  extra: Partial<SelectionExportDeps> = {},
): SelectionExportDeps {
  return {
    services: seeded.handle.services,
    createWorker: inProcessWorker(log),
    fonts: createFontFiles(),
    build: (planDeps, request) =>
      buildExportPlan(
        {
          ...planDeps,
          pdfTones: (_b, pages) => Promise.resolve(pages.map(() => 'light' as const)),
        },
        request,
      ),
    run: (options) => runPdfExport(withRasters(options)),
    runSvg: (options, type) => runExport(withRasters(options), type),
    ...extra,
  };
}

const neverRender: RenderSelection = () => Promise.reject(new Error('PNG only'));

function request(
  seeded: Seeded,
  over: Partial<SelectionExportRequest> = {},
): SelectionExportRequest {
  return {
    notebookId: seeded.notebookId,
    selection: seeded.selection,
    format: 'svg',
    options: NO_LINES,
    renderSelection: neverRender,
    ...over,
  };
}

function newLog(): WorkerLog {
  return { created: 0, terminated: 0, types: [] };
}

describe('[SEL-2] exportSelection, end to end in Node', () => {
  let seeded: Seeded;
  beforeAll(async () => {
    seeded = await seed(await createTestServices());
  });
  afterAll(async () => {
    await seeded.handle.dispose();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('writes the SVG of the selection only: its crop as the viewBox, the face embedded, the name and type', async () => {
    const log = newLog();
    const progress: [number, number][] = [];
    const result = await exportSelection(
      deps(seeded, log),
      request(seeded, { onProgress: (done, total) => progress.push([done, total]) }),
    );
    expect(result.title).toBe('Field notes');
    expect(result.file.name).toMatch(/^Field notes – \d{4}-\d{2}-\d{2}\.svg$/u);
    expect(result.file.blob.type).toBe(SVG_MIME_TYPE);
    expect(result.skipped).toBe(0);
    expect(progress).toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect(log).toMatchObject({ created: 1, terminated: 1, types: ['export.buildSvg'] });

    const svg = await result.file.blob.text();
    expect(svg).toMatch(
      /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /,
    );
    expect(svg).toContain(
      `viewBox="${String(CROP.x)} ${String(CROP.y)} ${String(CROP.w)} ${String(CROP.h)}"`,
    );
    expect(svg).toContain(`width="${String(CROP.w)}pt" height="${String(CROP.h)}pt"`);
    expect(svg).toMatch(/@font-face\{font-family:"nen-f0";src:url\("data:font\/woff;base64,/);
    expect(svg).toContain('>Hello selection</text>');
    expect(svg).toContain('mix-blend-mode:multiply');
    // One image (i2; i3 is not selected), no paper lines (includeLines off), nothing fetched from outside.
    expect([...svg.matchAll(/<image /g)]).toHaveLength(1);
    expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    // The unselected ballpoint s3 (200 pt to the right) is not in the file: one ballpoint body only.
    expect([...svg.matchAll(/fill="#191820"/g)].length).toBeGreaterThanOrEqual(1);
    expect(svg).not.toContain('#3D4DB7');
    expect(svg).not.toContain('#3d4db7');
  });

  it('writes the PDF of the selection as one page of the crop size, as vector paths and text', async () => {
    const log = newLog();
    const result = await exportSelection(deps(seeded, log), request(seeded, { format: 'pdf' }));
    expect(result.file.name).toMatch(/^Field notes – \d{4}-\d{2}-\d{2}\.pdf$/u);
    expect(result.file.blob.type).toBe(PDF_MIME_TYPE);
    expect(log.types).toEqual([EXPORT_BUILD_REQUEST]);
    const doc = await PDFDocument.load(new Uint8Array(await result.file.blob.arrayBuffer()), {
      updateMetadata: false,
    });
    expect(doc.getPageCount()).toBe(1);
    const page = doc.getPage(0);
    expect(page.getMediaBox()).toEqual({ x: 0, y: 0, width: CROP.w, height: CROP.h });
    expect(doc.getTitle()).toBe('Field notes');
  });

  it('renders the PNG from the engine at 2× in the print look, cropped over white paper', async () => {
    const log = newLog();
    const calls: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get(target: Record<string, unknown>, prop: string) {
          if (prop in target) return target[prop];
          return (...args: unknown[]) => {
            calls.push(
              `${prop}(${args.map((a) => (typeof a === 'number' ? String(a) : typeof a)).join(',')})`,
            );
          };
        },
        set(target: Record<string, unknown>, prop: string, value: unknown) {
          target[prop] = value;
          if (prop === 'fillStyle') calls.push(`fillStyle=${String(value)}`);
          return true;
        },
      },
    );
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob(callback: (blob: Blob | null) => void) {
        sizes.push([canvas.width, canvas.height]);
        callback(new Blob([PNG], { type: PNG_MIME_TYPE }));
      },
    };
    const sizes: [number, number][] = [];
    vi.stubGlobal('document', { createElement: () => canvas });
    const art = { width: 1224, height: 1584, close: vi.fn() };
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.resolve(art)),
    );
    const renderSelection = vi.fn<RenderSelection>(() =>
      Promise.resolve(new Blob([PNG], { type: PNG_MIME_TYPE })),
    );
    const build = vi.fn<NonNullable<SelectionExportDeps['build']>>((planDeps, planRequest) =>
      buildExportPlan(planDeps, planRequest),
    );

    const result = await exportSelection(
      deps(seeded, log, { build }),
      request(seeded, {
        format: 'png',
        // PNG ignores the appearance: it is always the print look.
        options: { style: 'asShown', includeLines: false },
        renderSelection,
      }),
    );
    expect(result.file.name).toMatch(/^Field notes – \d{4}-\d{2}-\d{2}\.png$/u);
    expect(result.file.blob.type).toBe(PNG_MIME_TYPE);
    expect(build.mock.calls[0]?.[1].options).toEqual({ style: 'print', includeLines: false });
    expect(renderSelection).toHaveBeenCalledWith(['s1', 's2', 'i1', 'i2'], 2);
    // No worker: the engine draws the ink exactly as on screen.
    expect(log.created).toBe(0);
    expect(sizes).toEqual([[CROP.w * 2, CROP.h * 2]]);
    expect(calls.slice(0, 3)).toEqual([
      'fillStyle=#FFFFFF',
      `fillRect(0,0,${String(CROP.w * 2)},${String(CROP.h * 2)})`,
      `setTransform(2,0,0,2,${String(-CROP.x * 2)},${String(-CROP.y * 2)})`,
    ]);
    // The page-sized render (612 × 792 pt at 2×) is cut to the crop box.
    expect(calls).toContain(
      `drawImage(object,${String(CROP.x * 2)},${String(CROP.y * 2)},${String(CROP.w * 2)},${String(CROP.h * 2)},0,0,${String(CROP.w * 2)},${String(CROP.h * 2)})`,
    );
    expect(art.close).toHaveBeenCalledTimes(1);
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it('stops before the decode and the encode when cancelled during the engine render (C2 review minor 2)', async () => {
    const log = newLog();
    const toBlob = vi.fn();
    const createElement = vi.fn(() => ({ width: 0, height: 0, getContext: () => null, toBlob }));
    vi.stubGlobal('document', { createElement });
    const decode = vi.fn(() => Promise.resolve({ width: 1224, height: 1584, close: vi.fn() }));
    vi.stubGlobal('createImageBitmap', decode);
    const cancel = new AbortController();
    const renderSelection = vi.fn<RenderSelection>(() => {
      // Cancel while the engine draws (it waits for the text fonts since C2b).
      cancel.abort();
      return Promise.resolve(new Blob([PNG], { type: PNG_MIME_TYPE }));
    });
    await expect(
      exportSelection(
        deps(seeded, log),
        request(seeded, { format: 'png', signal: cancel.signal, renderSelection }),
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(renderSelection).toHaveBeenCalledTimes(1);
    expect(decode).not.toHaveBeenCalled();
    expect(createElement).not.toHaveBeenCalled();
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('counts a selected image whose bytes are not on this device as one skipped item, in every format', async () => {
    const log = newLog();
    const selection = { ...seeded.selection, itemIds: ['i1', 'i2', 'i4'] };
    const svg = await exportSelection(deps(seeded, log), request(seeded, { selection }));
    const pdf = await exportSelection(
      deps(seeded, log),
      request(seeded, { format: 'pdf', selection }),
    );
    // The PNG on a stubbed canvas: the engine draws the ink, the plan counts the image it could not read.
    const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ctx,
        toBlob(callback: (blob: Blob | null) => void) {
          callback(new Blob([PNG], { type: PNG_MIME_TYPE }));
        },
      }),
    });
    vi.stubGlobal('createImageBitmap', () =>
      Promise.resolve({ width: 1224, height: 1584, close: () => undefined }),
    );
    const png = await exportSelection(
      deps(seeded, log),
      request(seeded, {
        format: 'png',
        selection,
        renderSelection: () => Promise.resolve(new Blob([PNG], { type: PNG_MIME_TYPE })),
      }),
    );
    // The ready card's skipped note reads this count; the same selection without `i4` skips nothing (above).
    expect([svg.skipped, pdf.skipped, png.skipped]).toEqual([1, 1, 1]);
    // Only i2 is drawn; the missing image leaves no element behind.
    expect([...(await svg.file.blob.text()).matchAll(/<image /g)]).toHaveLength(1);
    expect(log.terminated).toBe(log.created);
  });

  it('stops with a plain Error after the deadline and terminates the worker', async () => {
    const log = newLog();
    const pending = exportSelection(
      deps(seeded, log, { createWorker: inProcessWorker(log, true) }),
      request(seeded, { timeoutMs: 50 }),
    );
    const error = await pending.catch((e: unknown) => e);
    expect(error).toEqual(new Error('The selection export ran out of time'));
    expect((error as Error).name).toBe('Error');
    await vi.waitFor(() => {
      expect(log.terminated).toBe(log.created);
    });
    expect(log.created).toBe(1);
  });

  it('rejects with AbortError when cancelled, before or during the export', async () => {
    const log = newLog();
    const before = new AbortController();
    before.abort();
    await expect(
      exportSelection(deps(seeded, log), request(seeded, { signal: before.signal })),
    ).rejects.toMatchObject({ name: 'AbortError' });

    const during = new AbortController();
    await expect(
      exportSelection(
        deps(seeded, log),
        request(seeded, {
          signal: during.signal,
          onProgress: (done) => {
            if (done === 0) during.abort();
          },
        }),
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(log.terminated).toBe(log.created);
  });

  it('rejects with ExportCapError over a cap, before any worker starts', async () => {
    const log = newLog();
    const strokeIds = Array.from({ length: 5_001 }, (_, i) => `s${String(i)}`);
    const error = await exportSelection(
      deps(seeded, log),
      request(seeded, { selection: { ...seeded.selection, strokeIds } }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExportCapError);
    expect(error).toMatchObject({ cap: 'strokes' });
    expect(log.created).toBe(0);
  });
});
