/**
 * B7 `PDF-2` end to end in Node: a notebook (two source PDF pages, one turned 90°, a grid page and a dark page) is
 * planned as on the main thread, written by the `export` worker's handler in process, then reopened with pdf-lib and
 * read back operator by operator: page boxes, text through each font's ToUnicode map, font sizes through the text and
 * graphics matrices, image draws, paths, link URIs and blend modes. Covers the plan, the worker client, the writer and
 * the session (file name, progress, skip counts, cancel), plus D7 (export with failing storage). The browser test
 * `[PDF-2]` reopens real exports with pdf.js (this folder may not import it).
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
  degrees,
} from '@cantoo/pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExportItem, ItemKind } from '@/engine';
import { TOOL, encodeStroke, type ToolCode } from '@/ink';
import { notebookDocId, notebookOf, pageDocId, pageOf, type PageEntry } from '@/model';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { runPdfExport, type ExportWorkerPort, type RasterRunBox } from './client';
import { createFontFiles } from './fontFiles';
import { buildExportPlan } from './plan';
import type { ExportOptions } from './protocol';
import { exportNotebookPdf, type NotebookPdf, type NotebookPdfDeps } from './session';
import { handleExportRequest } from './worker';

const PDF = 'application/pdf';
/** A 1×1 transparent PNG. */
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

async function sourcePdf(): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const one = doc.addPage([612, 792]);
  one.drawText('Source one', { x: 72, y: 700, size: 24, font });
  const two = doc.addPage([612, 792]);
  two.setRotation(degrees(90));
  two.drawText('Source two', { x: 72, y: 700, size: 24, font });
  return new Uint8Array(await doc.save());
}

function strokeBytes(
  tool: ToolCode,
  color: string,
  points: readonly (readonly [number, number])[],
  ms: number,
  width = 4,
): Uint8Array {
  return encodeStroke({
    algorithmVersion: 1,
    tool,
    style: { color, width, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    samples: {
      x: Float64Array.from(points, (p) => p[0]),
      y: Float64Array.from(points, (p) => p[1]),
      t: Float64Array.from(points, (_, i) => i * 16),
    },
    createdAt: { ms, counter: 0 },
    pressureMode: 'none',
  });
}

const LINE: readonly (readonly [number, number])[] = [
  [100, 120],
  [160, 130],
  [220, 150],
  [280, 140],
];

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
  readonly pages: readonly PageEntry[];
  readonly imageHash: string;
}

const FRAME = { x: 90, y: 300, w: 300, h: 60, rot: 0 };
const LINK_FRAME = { x: 90, y: 400, w: 300, h: 60, rot: 0 };

/** Seeds the notebook; `held` keeps every doc open (D7 reads them from memory). */
async function seed(handle: TestServicesHandle): Promise<Seeded> {
  const { services } = handle;
  const source = await sourcePdf();
  const hash = await services.blobStore.put(new Blob([source], { type: PDF }), PDF);
  const imageHash = await services.blobStore.put(
    new Blob([PNG], { type: 'image/png' }),
    'image/png',
  );
  const notebookId = services.ids.newId();
  const nbDoc = await services.docStore.open(notebookDocId(notebookId));
  const nb = notebookOf(nbDoc, services.model);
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
  nb.registerAsset({ sha256: hash, kind: 'pdf', mime: PDF, bytes: source.byteLength }, 'local');
  const pages = [
    nb.pages.create(
      { order: 'a0', size: { w: 612, h: 792 }, pdf: { blob: hash, pageIndex: 0, rotation: 0 } },
      'local',
    ),
    nb.pages.create(
      { order: 'a1', size: { w: 792, h: 612 }, pdf: { blob: hash, pageIndex: 1, rotation: 90 } },
      'local',
    ),
    nb.pages.create({ order: 'a2', template: { kind: 'grid' }, paper: 'white' }, 'local'),
    nb.pages.create({ order: 'a3', template: { kind: 'blank' }, paper: 'dark' }, 'local'),
  ];
  services.library.accessor.create(
    { id: notebookId, title: 'Field notes', folder: null, cover: { kind: 'page1' }, pageCount: 4 },
    'local',
  );

  const text = (value: string, link?: string): ExportItem => {
    // B5's measured runs carry more fields than the engine's base type (read structurally by the plan).
    const run = {
      text: value,
      font: 'inter',
      sizePt: 14,
      color: '#191820',
      boxes: [{ x: 0, y: 0, w: 200, h: 18 }],
      ...(link !== undefined ? { link } : {}),
    };
    return { kind: 'text', frame: link === undefined ? FRAME : LINK_FRAME, runs: [run] };
  };
  services.items.register(
    itemKind('t-text', (item) => {
      const value = item.unknownFields?.value;
      return Promise.resolve(text(typeof value === 'string' ? value : ''));
    }),
  );
  services.items.register(
    itemKind('t-link', () => Promise.resolve(text('Docs', 'https://example.com/docs'))),
  );
  services.items.register(
    itemKind('t-image', () =>
      Promise.resolve({
        kind: 'image',
        sha256: imageHash,
        mime: 'image/png',
        frame: FRAME,
        crop: null,
      }),
    ),
  );
  services.items.register(itemKind('t-broken', () => Promise.reject(new Error('cannot export'))));

  const write = async (entry: PageEntry, fill: (page: ReturnType<typeof pageOf>) => void) => {
    const doc = await services.docStore.open(pageDocId(entry.id));
    const page = pageOf(doc, services.model);
    page.ensureMeta({ pageId: entry.id, notebookId }, 'local');
    fill(page);
  };
  const [p1, p2, p3, p4] = pages as [PageEntry, PageEntry, PageEntry, PageEntry];
  await write(p1, (page) => {
    page.setStroke('s1', strokeBytes(TOOL.ballpoint, '#191820ff', LINE, 1000), 'local');
    page.setStroke('s2', strokeBytes(TOOL.highlighter, '#ffe066ff', LINE, 1001, 16), 'local');
    page.createItem(
      { id: 'i1', kind: 't-text', frame: FRAME, extra: { value: 'Hello export' } },
      'local',
    );
    page.createItem({ id: 'i2', kind: 't-link', frame: FRAME }, 'local');
  });
  await write(p2, (page) => {
    page.setStroke('s1', strokeBytes(TOOL.fineliner, '#3d4db7ff', LINE, 1000), 'local');
  });
  await write(p3, (page) => {
    page.setStroke('s1', strokeBytes(TOOL.pencil, '#191820ff', LINE, 1000, 6), 'local');
    page.setStroke('s2', strokeBytes(TOOL.tape, '#9373d1cc', LINE, 1001, 10), 'local');
    page.setStroke('s3', new Uint8Array([1, 2, 3]), 'local');
    page.createItem({ id: 'i1', kind: 't-image', frame: FRAME }, 'local');
    page.createItem({ id: 'i2', kind: 't-missing-kind', frame: FRAME }, 'local');
    page.createItem({ id: 'i3', kind: 't-broken', frame: FRAME }, 'local');
  });
  await write(p4, (page) => {
    page.setStroke('s1', strokeBytes(TOOL.highlighter, '#ffe066ff', LINE, 1000, 16), 'local');
    page.setStroke('s2', strokeBytes(TOOL.ballpoint, '#191820ff', LINE, 1001), 'local');
  });
  return { handle, notebookId, pages, imageHash };
}

interface WorkerLog {
  created: number;
  terminated: number;
  requests: number;
}

/** The `export` worker run in process: same envelopes, same handler. */
function inProcessWorker(log: WorkerLog): () => ExportWorkerPort {
  return () => {
    log.created += 1;
    const port: ExportWorkerPort = {
      onmessage: null,
      onerror: null,
      postMessage(message) {
        log.requests += 1;
        const { id, payload } = message as { readonly id: string; readonly payload: unknown };
        const reply = (data: unknown): void => {
          port.onmessage?.({ data } as MessageEvent<unknown>);
        };
        handleExportRequest(payload, (result) => {
          reply({ id, ok: true, result });
        }).catch((error: unknown) => {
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

function deps(
  seeded: Seeded,
  log: WorkerLog,
  extra: Partial<NotebookPdfDeps> = {},
): NotebookPdfDeps {
  return {
    services: seeded.handle.services,
    createWorker: inProcessWorker(log),
    fonts: createFontFiles(),
    // A source page's tone needs a pdf.js render; the sources here are white paper.
    build: (planDeps, request) =>
      buildExportPlan(
        {
          ...planDeps,
          pdfTones: (_bytes, pages) => Promise.resolve(pages.map(() => 'light' as const)),
        },
        request,
      ),
    run: (options) =>
      runPdfExport({
        ...options,
        rasterRunBox,
        measureRun: (_run, text) => text.length * 7,
        rasterSources: () => Promise.reject(new Error('no pdf.js in this test')),
      }),
    ...extra,
  };
}

interface PageSummary {
  readonly width: number;
  readonly height: number;
  readonly rotate: number;
  readonly text: string;
  /** Font size of each text item, in pt. */
  readonly sizes: readonly number[];
  readonly images: number;
  readonly paths: number;
}

interface Summary {
  readonly pages: readonly PageSummary[];
  readonly multiply: number;
  readonly screen: number;
  readonly links: readonly string[];
  readonly title: string | undefined;
}

type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `a` then `b`, in PDF's row-vector order. */
function times(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

function asMatrix(values: readonly number[]): Matrix {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = values;
  return [a, b, c, d, e, f];
}

type Operand =
  | { readonly kind: 'num'; readonly value: number }
  | { readonly kind: 'name'; readonly value: string }
  | { readonly kind: 'str'; readonly value: Uint8Array }
  | { readonly kind: 'arr'; readonly value: readonly Operand[] }
  | { readonly kind: 'dict' };

interface Op {
  readonly op: string;
  readonly args: readonly Operand[];
}

const SPACE = /[\0\t\n\f\r ]/u;
const DELIMITER = /[()<>[\]{}/%]/u;
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)$/u;

function latin1(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += String.fromCharCode(byte);
  return out;
}

/** Splits a decoded content stream into operators and operands: enough syntax for the files these tests write. */
function contentOps(bytes: Uint8Array): Op[] {
  const src = latin1(bytes);
  const ops: Op[] = [];
  const stack: Operand[][] = [[]];
  const push = (operand: Operand): void => {
    stack.at(-1)?.push(operand);
  };
  const wordEnd = (from: number): number => {
    let end = from;
    while (end < src.length && !SPACE.test(src.charAt(end)) && !DELIMITER.test(src.charAt(end)))
      end += 1;
    return end;
  };
  let i = 0;
  while (i < src.length) {
    const c = src.charAt(i);
    if (SPACE.test(c)) {
      i += 1;
    } else if (c === '%') {
      while (i < src.length && src.charAt(i) !== '\n' && src.charAt(i) !== '\r') i += 1;
    } else if (c === '[') {
      stack.push([]);
      i += 1;
    } else if (c === ']') {
      const items = stack.length > 1 ? (stack.pop() ?? []) : [];
      push({ kind: 'arr', value: items });
      i += 1;
    } else if (src.startsWith('<<', i)) {
      let depth = 0;
      do {
        if (src.startsWith('<<', i)) {
          depth += 1;
          i += 2;
        } else if (src.startsWith('>>', i)) {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      } while (depth > 0 && i < src.length);
      push({ kind: 'dict' });
    } else if (c === '<') {
      const end = src.indexOf('>', i);
      const hex = src.slice(i + 1, end).replace(/\s/gu, '');
      const value = Uint8Array.from({ length: Math.ceil(hex.length / 2) }, (_, k) =>
        parseInt(hex.slice(2 * k, 2 * k + 2).padEnd(2, '0'), 16),
      );
      push({ kind: 'str', value });
      i = end + 1;
    } else if (c === '(') {
      const chars: number[] = [];
      let depth = 1;
      i += 1;
      while (i < src.length && depth > 0) {
        let ch = src.charAt(i);
        if (ch === '\\') {
          i += 1;
          ch = src.charAt(i);
        } else if (ch === '(') {
          depth += 1;
        } else if (ch === ')') {
          depth -= 1;
        }
        if (depth > 0) chars.push(ch.charCodeAt(0));
        i += 1;
      }
      push({ kind: 'str', value: Uint8Array.from(chars) });
    } else if (c === '/') {
      const end = wordEnd(i + 1);
      push({ kind: 'name', value: src.slice(i + 1, end) });
      i = end;
    } else {
      const end = wordEnd(i);
      if (end === i) {
        i += 1;
        continue;
      }
      const word = src.slice(i, end);
      i = end;
      if (NUMBER.test(word)) {
        push({ kind: 'num', value: Number(word) });
      } else {
        ops.push({ op: word, args: stack[0] ?? [] });
        stack.length = 0;
        stack.push([]);
      }
    }
  }
  return ops;
}

interface FontReader {
  readonly size: number;
  readonly decode: (bytes: Uint8Array) => string;
}

/** Reads a font's codes through its ToUnicode map (two-byte CIDs), or as Latin-1 for a simple font. */
function fontReader(fonts: PDFDict | undefined, name: string, size: number): FontReader {
  const toUnicode = fonts?.lookupMaybe(PDFName.of(name), PDFDict)?.lookup(PDFName.of('ToUnicode'));
  if (!(toUnicode instanceof PDFRawStream)) return { size, decode: latin1 };
  const cmap = latin1(decodePDFRawStream(toUnicode).decode());
  const chars = cmap.slice(cmap.indexOf('beginbfchar'), cmap.indexOf('endbfchar'));
  const map = new Map<string, string>();
  for (const [, code = '', unicode = ''] of chars.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/giu)) {
    const units = (unicode.match(/.{4}/gu) ?? []).map((unit) => parseInt(unit, 16));
    map.set(code.toLowerCase(), String.fromCharCode(...units));
  }
  return {
    size,
    decode: (bytes) => {
      let out = '';
      for (let k = 0; k + 1 < bytes.length; k += 2) {
        const code = (((bytes[k] ?? 0) << 8) | (bytes[k + 1] ?? 0)).toString(16).padStart(4, '0');
        out += map.get(code) ?? '\uFFFD';
      }
      return out;
    },
  };
}

interface Reading {
  readonly text: string[];
  readonly sizes: number[];
  images: number;
  paths: number;
}

const PAINT_OPS = new Set(['f', 'F', 'f*', 'S', 's', 'B', 'B*', 'b', 'b*']);

/** Interprets one content stream (and the forms it draws) under `ctm`, collecting what a viewer would show. */
function readContent(
  content: Uint8Array,
  resources: PDFDict | undefined,
  ctm: Matrix,
  out: Reading,
): void {
  const fonts = resources?.lookupMaybe(PDFName.of('Font'), PDFDict);
  const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  const saved: Matrix[] = [];
  let m = ctm;
  let tm = IDENTITY;
  let font: FontReader | undefined;
  for (const { op, args } of contentOps(content)) {
    const nums = args.flatMap((arg) => (arg.kind === 'num' ? [arg.value] : []));
    const first = args[0];
    if (op === 'q') {
      saved.push(m);
    } else if (op === 'Q') {
      m = saved.pop() ?? ctm;
    } else if (op === 'cm') {
      m = times(asMatrix(nums), m);
    } else if (op === 'BT') {
      tm = IDENTITY;
    } else if (op === 'Tm') {
      tm = asMatrix(nums);
    } else if (op === 'Tf') {
      font = first?.kind === 'name' ? fontReader(fonts, first.value, nums[0] ?? 0) : undefined;
    } else if (op === 'Tj' || op === 'TJ') {
      const parts = first?.kind === 'arr' ? first.value : args;
      const text = parts
        .flatMap((part) => (part.kind === 'str' ? [font?.decode(part.value) ?? ''] : []))
        .join('');
      if (font !== undefined && text.trim() !== '') {
        const shown = times(tm, m);
        out.text.push(text);
        out.sizes.push(Math.round(font.size * Math.hypot(shown[0], shown[1])));
      }
    } else if (op === 'Do' && first?.kind === 'name') {
      const xobject = xobjects?.lookup(PDFName.of(first.value));
      if (!(xobject instanceof PDFRawStream)) continue;
      const subtype = xobject.dict.get(PDFName.of('Subtype'));
      if (subtype === PDFName.of('Image')) out.images += 1;
      if (subtype === PDFName.of('Form')) {
        const matrix = (
          xobject.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray)?.asArray() ?? []
        ).map((value) => (value instanceof PDFNumber ? value.asNumber() : 0));
        readContent(
          decodePDFRawStream(xobject).decode(),
          xobject.dict.lookupMaybe(PDFName.of('Resources'), PDFDict),
          times(asMatrix(matrix), m),
          out,
        );
      }
    } else if (PAINT_OPS.has(op)) {
      out.paths += 1;
    }
  }
}

async function inspect(bytes: Uint8Array): Promise<Summary> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages: PageSummary[] = [];
  const links: string[] = [];
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const streams =
      contents instanceof PDFArray
        ? contents.asArray().map((ref) => doc.context.lookup(ref))
        : [contents];
    const reading: Reading = { text: [], sizes: [], images: 0, paths: 0 };
    for (const stream of streams) {
      if (stream instanceof PDFRawStream) {
        readContent(decodePDFRawStream(stream).decode(), page.node.Resources(), IDENTITY, reading);
      }
    }
    for (const ref of page.node.Annots()?.asArray() ?? []) {
      const action = doc.context.lookupMaybe(ref, PDFDict)?.lookupMaybe(PDFName.of('A'), PDFDict);
      const uri = action?.lookup(PDFName.of('URI'));
      if (uri instanceof PDFString || uri instanceof PDFHexString) links.push(uri.decodeText());
    }
    const box = page.getCropBox();
    pages.push({
      width: box.width,
      height: box.height,
      rotate: page.getRotation().angle,
      text: reading.text.join(' '),
      sizes: reading.sizes,
      images: reading.images,
      paths: reading.paths,
    });
  }
  const seen = new Set<PDFDict>();
  let multiply = 0;
  let screen = 0;
  const visit = (value: unknown): void => {
    if (value instanceof PDFStream) {
      visit(value.dict);
      return;
    }
    if (value instanceof PDFArray) {
      for (const item of value.asArray()) visit(item);
      return;
    }
    if (!(value instanceof PDFDict) || seen.has(value)) return;
    seen.add(value);
    const blend = value.get(PDFName.of('BM'));
    if (blend === PDFName.of('Multiply')) multiply += 1;
    if (blend === PDFName.of('Screen')) screen += 1;
    for (const [, item] of value.entries()) visit(item);
  };
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream || object instanceof PDFDict) visit(object);
  }
  return { pages, multiply, screen, links, title: doc.getTitle() };
}

async function bytesOf(result: NotebookPdf): Promise<Uint8Array> {
  return new Uint8Array(await result.file.blob.arrayBuffer());
}

const AS_SHOWN: ExportOptions = { style: 'asShown', includeLines: true };

describe('[PDF-2] notebook export, end to end in Node', () => {
  let seeded: Seeded;
  beforeAll(async () => {
    seeded = await seed(await createTestServices());
  });
  afterAll(async () => {
    await seeded.handle.dispose();
  });

  it('writes every page at its displayed size with the source text, typed text, links and blends', async () => {
    const log: WorkerLog = { created: 0, terminated: 0, requests: 0 };
    const progress: [number, number][] = [];
    const result = await exportNotebookPdf(deps(seeded, log), {
      notebookId: seeded.notebookId,
      pageIds: null,
      options: AS_SHOWN,
      onProgress: (done, total) => progress.push([done, total]),
    });
    expect(result.title).toBe('Field notes');
    expect(result.file.name).toMatch(/^Field notes – \d{4}-\d{2}-\d{2}\.pdf$/u);
    expect(result.file.blob.type).toBe(PDF);
    expect(result.encrypted).toBe(false);
    // One corrupt stroke, one unknown item kind and one failing `exportPart` (D3 transparency).
    expect(result.skipped).toBe(3);
    expect(log).toMatchObject({ created: 1, terminated: 1 });

    const summary = await inspect(await bytesOf(result));
    expect(summary.title).toBe('Field notes');
    expect(summary.pages.map((p) => [p.width, p.height, p.rotate])).toEqual([
      [612, 792, 0],
      [792, 612, 0],
      [612, 792, 0],
      [612, 792, 0],
    ]);
    expect(summary.pages[0]?.text).toContain('Source one');
    expect(summary.pages[0]?.text).toContain('Hello export');
    // Source text at its own 24 pt, typed runs at their 14 pt (the text matrix must not scale twice).
    expect(summary.pages[0]?.sizes).toEqual([24, 14, 14]);
    expect(summary.pages[1]?.text).toContain('Source two');
    expect(summary.links).toEqual(['https://example.com/docs']);
    // Light highlighters multiply, the dark page's screen; ink is vector paths, never an image.
    expect(summary.multiply).toBeGreaterThanOrEqual(1);
    expect(summary.screen).toBeGreaterThanOrEqual(1);
    expect(summary.pages.map((p) => p.images)).toEqual([0, 0, 1, 0]);
    expect(summary.pages.every((p) => p.paths > 0)).toBe(true);

    const dones = progress.map(([done]) => done);
    expect(dones).toEqual([...dones].sort((a, b) => a - b));
    expect(progress.at(-1)).toEqual([4, 4]);
  });

  it('gives identical bytes for the same plan time, and print style drops the dark blend', async () => {
    const log: WorkerLog = { created: 0, terminated: 0, requests: 0 };
    const request = { notebookId: seeded.notebookId, pageIds: null, options: AS_SHOWN };
    const a = await bytesOf(await exportNotebookPdf(deps(seeded, log), request));
    const b = await bytesOf(await exportNotebookPdf(deps(seeded, log), request));
    expect(a).toEqual(b);

    const print = await exportNotebookPdf(deps(seeded, log), {
      ...request,
      options: { style: 'print', includeLines: false },
    });
    const summary = await inspect(await bytesOf(print));
    // Every highlighter group multiplies on white paper (one shared graphics state).
    expect(summary.screen).toBe(0);
    expect(summary.multiply).toBeGreaterThanOrEqual(1);
  });

  it('exports a chosen page subset only, and asks for rasters of runs no font covers', async () => {
    const log: WorkerLog = { created: 0, terminated: 0, requests: 0 };
    const [, , p3] = seeded.pages as [PageEntry, PageEntry, PageEntry];
    const one = await exportNotebookPdf(deps(seeded, log), {
      notebookId: seeded.notebookId,
      pageIds: [p3.id],
      options: AS_SHOWN,
    });
    expect((await inspect(await bytesOf(one))).pages).toHaveLength(1);
    expect(one.skipped).toBe(3);

    const { services } = seeded.handle;
    services.items.register(
      itemKind('t-cjk', () =>
        Promise.resolve({
          kind: 'text',
          frame: FRAME,
          runs: [
            {
              text: '漢字',
              font: 'inter',
              sizePt: 14,
              color: '#191820',
              boxes: [{ x: 0, y: 0, w: 40, h: 18 }],
            },
          ],
        }),
      ),
    );
    const doc = await services.docStore.open(pageDocId(p3.id));
    pageOf(doc, services.model).createItem({ id: 'cjk', kind: 't-cjk', frame: FRAME }, 'local');
    const raster = await exportNotebookPdf(deps(seeded, log), {
      notebookId: seeded.notebookId,
      pageIds: [p3.id],
      options: AS_SHOWN,
    });
    // One `needs` round: the run comes back as a raster image.
    expect(log.requests).toBe(3);
    expect((await inspect(await bytesOf(raster))).pages[0]?.images).toBe(2);
    pageOf(doc, services.model).deleteItem('cjk', 'local');
    services.docStore.release(pageDocId(p3.id));
  });

  it('rejects with AbortError when cancelled and terminates the worker', async () => {
    const log: WorkerLog = { created: 0, terminated: 0, requests: 0 };
    const controller = new AbortController();
    const pending = exportNotebookPdf(deps(seeded, log), {
      notebookId: seeded.notebookId,
      pageIds: null,
      options: AS_SHOWN,
      signal: controller.signal,
      onProgress: (done) => {
        if (done >= 1) controller.abort();
      },
    });
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(log.terminated).toBe(log.created);
  });
});

describe('D7: export works from memory while storage fails', () => {
  it('writes the PDF of open docs when every storage transaction fails', async () => {
    const handle = await createTestServices();
    const seeded = await seed(handle);
    handle.faultyIdb.failNextTx('QuotaExceededError', 1_000);
    const log: WorkerLog = { created: 0, terminated: 0, requests: 0 };
    const [, , , p4] = seeded.pages as [PageEntry, PageEntry, PageEntry, PageEntry];
    const result = await exportNotebookPdf(deps(seeded, log), {
      notebookId: seeded.notebookId,
      pageIds: [p4.id],
      options: AS_SHOWN,
    });
    const summary = await inspect(await bytesOf(result));
    expect(summary.pages).toHaveLength(1);
    expect(summary.pages[0]?.paths).toBeGreaterThan(0);
    expect(summary.screen).toBe(1);
    handle.faultyIdb.clearFaults();
    await handle.dispose();
  });
});
