/**
 * B7 custom PDF templates (`PAGE-4`, item 7). Page 1 becomes a PNG whose longest side is B4's 4096 px, stepping down
 * the ladder until it fits B4's byte cap, and is stored the way B4 stores an image template (blob, then the
 * device-local record with `sourceKind: 'pdf'` and its size in pt). Damaged, locked and cancelled files write nothing
 * and show B4's "invalid type" message.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import * as pdfjsNode from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi, type Mock } from 'vitest';
import {
  MAX_CUSTOM_TEMPLATE_BYTES,
  MAX_CUSTOM_TEMPLATE_DIM_PX,
  type CustomTemplateRecord,
} from '@/features/templates';
import { createIdFactory } from '@/lib/ids';
import { createFakeClock } from '@/test/data';
import { getNodeFs, getNodePath } from '@/test/nodeFs';
import { isPdfError } from './errors';
import { resetPasswordsForTests, setPasswordPrompter, type PasswordRequest } from './passwords';
import { closeAllDocsForTests, configurePdfjs, setPdfjsForTests } from './pdfjs';
import {
  createPdfTemplateImporter,
  renderTemplatePage,
  TEMPLATE_DIM_LADDER,
  type PdfTemplateImporterDeps,
  type RenderedTemplate,
  type TemplatePageRenderer,
} from './templateImporter';

const LOCKED_PASSWORD = 'nen-pass-1234';
const fs = getNodeFs() as unknown as { readFileSync(path: string): Uint8Array };
const path = getNodePath();

function fixture(name: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(fs.readFileSync(path.resolve('e2e/fixtures/pdf', name)));
}

function pdfFile(name: string, bytes: Uint8Array<ArrayBuffer> = fixture(name)): File {
  return new File([bytes], name, { type: 'application/pdf' });
}

/** A PNG stand-in of `size` bytes (only `size` and `type` are read before the blob store). */
function pngOfSize(size: number): Blob {
  return { size, type: 'image/png' } as unknown as Blob;
}

interface Harness {
  readonly deps: PdfTemplateImporterDeps;
  readonly put: Mock<(blob: Blob, mime: string) => Promise<string>>;
  readonly set: Mock<
    (key: 'pages.customTemplates', value: readonly CustomTemplateRecord[]) => Promise<void>
  >;
  readonly render: Mock<TemplatePageRenderer>;
  readonly records: () => readonly CustomTemplateRecord[];
}

/** Importer deps with a scripted renderer: `sizeAt(maxDimPx)` is the PNG size at each ladder step. */
function harness(
  sizeAt: (maxDimPx: number) => number = () => 1024,
  initial: readonly CustomTemplateRecord[] = [],
): Harness {
  let records = initial;
  const put = vi.fn((_blob: Blob, _mime: string) => Promise.resolve('blob-hash'));
  const set = vi.fn((_key: 'pages.customTemplates', value: readonly CustomTemplateRecord[]) => {
    records = value;
    return Promise.resolve();
  });
  const render = vi.fn<TemplatePageRenderer>(async (doc, maxDimPx) => {
    const page = await doc.getPage(1);
    const unit = page.getViewport({ scale: 1, rotation: page.rotate });
    const rendered: RenderedTemplate = {
      png: pngOfSize(sizeAt(maxDimPx)),
      naturalSize: { w: unit.width, h: unit.height },
    };
    return rendered;
  });
  let n = 0;
  const deps: PdfTemplateImporterDeps = {
    blobStore: { put },
    device: { get: () => records, set },
    ids: createIdFactory(() => {
      n += 1;
      return (n % 97) / 97;
    }),
    clock: createFakeClock(1_765_000_000_000),
    render,
  };
  return { deps, put, set, render, records: () => records };
}

beforeAll(() => {
  setPdfjsForTests(pdfjsNode);
  configurePdfjs({ assetBase: `${path.resolve('node_modules/pdfjs-dist')}/` });
});

afterEach(() => {
  closeAllDocsForTests();
  resetPasswordsForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

afterAll(() => {
  setPdfjsForTests(null);
});

describe('createPdfTemplateImporter', () => {
  it('steps down from B4’s 4096 px cap', () => {
    expect(TEMPLATE_DIM_LADDER).toEqual([MAX_CUSTOM_TEMPLATE_DIM_PX, 2896, 2048]);
    expect(MAX_CUSTOM_TEMPLATE_DIM_PX).toBe(4096);
  });

  it('stores page 1 as a PNG blob, then a device-local record with its displayed size in pt', async () => {
    const existing: CustomTemplateRecord = {
      id: 'kept',
      name: 'Dots',
      blob: 'b0',
      mime: 'image/png',
      bytes: 10,
      sourceKind: 'image',
      naturalSize: { w: 100, h: 100 },
      createdAt: 1,
    };
    const h = harness(() => 2048, [existing]);
    const result = await createPdfTemplateImporter(h.deps)(pdfFile('links.pdf'), '  Lab grid ');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(h.render.mock.calls.map(([, maxDim]) => maxDim)).toEqual([4096]);
    expect(h.put).toHaveBeenCalledTimes(1);
    expect(h.put.mock.calls[0]?.[1]).toBe('image/png');
    const { id, ...stored } = result.record;
    expect(id).toMatch(/^[\w-]{16}$/u);
    expect(stored).toEqual({
      name: 'Lab grid',
      blob: 'blob-hash',
      mime: 'image/png',
      bytes: 2048,
      sourceKind: 'pdf',
      naturalSize: { w: 612, h: 792 },
      createdAt: 1_765_000_000_000,
    });
    expect(h.records()).toEqual([existing, result.record]);
    expect(h.put.mock.invocationCallOrder[0]).toBeLessThan(
      h.set.mock.invocationCallOrder[0] ?? Number.NaN,
    );
  });

  it('rejects and takes the record out again when the picker list cannot be written', async () => {
    const h = harness();
    h.set.mockImplementationOnce((_key, value, options?: { readonly strict?: boolean }) => {
      // Like the app's settings store: the value stays in memory and only a `strict` caller hears of it.
      void h.set(_key, value);
      return options?.strict === true
        ? Promise.reject(new DOMException('bad record', 'DataError'))
        : Promise.resolve();
    });
    await expect(createPdfTemplateImporter(h.deps)(pdfFile('links.pdf'), 'x')).rejects.toThrow(
      'bad record',
    );
    expect(h.records()).toEqual([]);
  });

  it('takes the next ladder step when a photographic page is over the byte cap', async () => {
    const h = harness((maxDim) => (maxDim > 3000 ? MAX_CUSTOM_TEMPLATE_BYTES + 1 : 4096));
    const result = await createPdfTemplateImporter(h.deps)(pdfFile('fonts.pdf'), '');
    expect(h.render.mock.calls.map(([, maxDim]) => maxDim)).toEqual([4096, 2896]);
    expect(result).toMatchObject({ ok: true, record: { bytes: 4096, name: 'fonts' } });
  });

  it('reports “too large” and writes nothing when no ladder step fits', async () => {
    const h = harness(() => MAX_CUSTOM_TEMPLATE_BYTES + 1);
    const result = await createPdfTemplateImporter(h.deps)(pdfFile('links.pdf'), 'Huge');
    expect(result).toEqual({ ok: false, errorKey: 'pages.customTemplateTooLarge' });
    expect(h.render.mock.calls.map(([, maxDim]) => maxDim)).toEqual([...TEMPLATE_DIM_LADDER]);
    expect(h.put).not.toHaveBeenCalled();
    expect(h.set).not.toHaveBeenCalled();
  });

  it.each([
    ['a file that is not a PDF', () => pdfFile('notes.pdf', new TextEncoder().encode('hello'))],
    ['a corrupt PDF', () => pdfFile('corrupt.pdf')],
    ['a truncated PDF', () => pdfFile('links.pdf', fixture('links.pdf').slice(0, 900))],
    [
      'a file that cannot be read',
      () =>
        ({
          name: 'gone.pdf',
          size: 10,
          type: 'application/pdf',
          arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotReadableError')),
        }) as unknown as File,
    ],
  ])('rejects %s as an invalid type with no writes', async (_label, file) => {
    const h = harness();
    const result = await createPdfTemplateImporter(h.deps)(file(), 'Name');
    expect(result).toEqual({ ok: false, errorKey: 'pages.customTemplateInvalidType' });
    expect(h.render).not.toHaveBeenCalled();
    expect(h.put).not.toHaveBeenCalled();
    expect(h.set).not.toHaveBeenCalled();
  });

  it('asks for the password of a locked file and writes nothing when the dialog is cancelled', async () => {
    const asked: PasswordRequest[] = [];
    setPasswordPrompter((request) => {
      asked.push(request);
      return Promise.resolve(null);
    });
    const h = harness();
    const result = await createPdfTemplateImporter(h.deps)(pdfFile('locked.pdf'), '');
    expect(result).toEqual({ ok: false, errorKey: 'pages.customTemplateInvalidType' });
    expect(asked).toEqual([{ filename: 'locked.pdf', wrong: false }]);
    expect(h.put).not.toHaveBeenCalled();
    expect(h.set).not.toHaveBeenCalled();
  });

  it('asks again after a wrong password and imports with the right one', async () => {
    const asked: boolean[] = [];
    setPasswordPrompter(({ wrong }) => {
      asked.push(wrong);
      return Promise.resolve(wrong ? LOCKED_PASSWORD : 'not-it');
    });
    const h = harness();
    const result = await createPdfTemplateImporter(h.deps)(pdfFile('locked.pdf'), '');
    expect(asked).toEqual([false, true]);
    expect(result).toMatchObject({ ok: true, record: { name: 'locked', sourceKind: 'pdf' } });
    expect(JSON.stringify(h.records())).not.toContain(LOCKED_PASSWORD);
  });

  it('names an unnamed blob after the given name, and a bare “.pdf” after itself', async () => {
    const h = harness();
    const blob = new Blob([fixture('links.pdf')], { type: 'application/pdf' });
    const fromBlob = await createPdfTemplateImporter(h.deps)(blob, 'Fallback.pdf');
    expect(fromBlob).toMatchObject({ ok: true, record: { name: 'Fallback.pdf' } });
    const bare = await createPdfTemplateImporter(h.deps)(
      pdfFile('.pdf', fixture('links.pdf')),
      ' ',
    );
    expect(bare).toMatchObject({ ok: true, record: { name: '.pdf' } });
  });
});

describe('renderTemplatePage', () => {
  interface FakeCanvas {
    width: number;
    height: number;
    toBlob: (done: (blob: Blob | null) => void, type: string) => void;
  }

  function fakeDoc(rotate: number, size: { readonly w: number; readonly h: number }) {
    const render = vi.fn((_params: { canvas: FakeCanvas; viewport: unknown; intent: string }) => ({
      promise: Promise.resolve(),
    }));
    const cleanup = vi.fn();
    const page = {
      rotate,
      getViewport: ({ scale, rotation }: { scale: number; rotation: number }) => {
        const quarter = rotation % 180 !== 0;
        return {
          width: (quarter ? size.h : size.w) * scale,
          height: (quarter ? size.w : size.h) * scale,
        };
      },
      render,
      cleanup,
    };
    const doc = { getPage: () => Promise.resolve(page) } as unknown as PDFDocumentProxy;
    return { doc, render, cleanup };
  }

  function stubCanvas(png: Blob | null): FakeCanvas[] {
    const made: FakeCanvas[] = [];
    vi.stubGlobal('document', {
      createElement: (tag: string) => {
        expect(tag).toBe('canvas');
        const canvas: FakeCanvas = {
          width: 0,
          height: 0,
          toBlob: (done, type) => {
            expect(type).toBe('image/png');
            done(png);
          },
        };
        made.push(canvas);
        return canvas;
      },
    });
    return made;
  }

  it('renders a rotated page with its longest side at the cap and reports its displayed size', async () => {
    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const canvases = stubCanvas(png);
    const { doc, render, cleanup } = fakeDoc(90, { w: 612, h: 792 });
    const sizes: number[][] = [];
    render.mockImplementation(({ canvas }) => {
      sizes.push([canvas.width, canvas.height]);
      return { promise: Promise.resolve() };
    });
    const rendered = await renderTemplatePage(doc, 4096);
    expect(rendered.png).toBe(png);
    expect(rendered.naturalSize).toEqual({ w: 792, h: 612 });
    expect(sizes).toEqual([[4096, 3165]]);
    expect(render.mock.calls[0]?.[0].intent).toBe('display');
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(canvases[0]).toMatchObject({ width: 0, height: 0 });
  });

  it('fails as invalid when the canvas gives no PNG or the page has no area, and still cleans up', async () => {
    stubCanvas(null);
    const noPng = fakeDoc(0, { w: 612, h: 792 });
    const error = await renderTemplatePage(noPng.doc, 2048).catch((e: unknown) => e);
    expect(isPdfError(error, 'invalid')).toBe(true);
    expect(noPng.cleanup).toHaveBeenCalledTimes(1);

    const empty = fakeDoc(0, { w: 0, h: 792 });
    const flat = await renderTemplatePage(empty.doc, 2048).catch((e: unknown) => e);
    expect(isPdfError(flat, 'invalid')).toBe(true);
    expect(empty.render).not.toHaveBeenCalled();
    expect(empty.cleanup).toHaveBeenCalledTimes(1);
  });
});
