/* v8 ignore file -- @preserve: a benchmark, never part of coverage. */
/**
 * PDF export speed and size (B7). PRD §7.1: 20 annotated pages export in at most 5.0 s on desktop (the iPad's 8.0 s is
 * Q1's); PRD PDF-2: the size budget. Not part of `ci`. Run locally:
 *
 *   npx vitest bench --run src/features/export/pdfExport.bench.ts --project "node*"
 *
 * Speed. A sample is one whole export as the sheet and the PDF backups run it (`exportNotebookPdf`): the plan on the
 * main thread (the notebook and page documents and blobs read from the real stores of `createTestServices()`, every
 * item's `exportPart`, the template recordings, the font files), then the `export` worker's handler, run in process,
 * writing the file with pdf-lib (stroke outlines, templates, source pages embedded, font subsets, images, links). Every
 * message to and from the worker is structured-cloned with its transfer list, as `postMessage` does. Two browser-only
 * steps are stubbed, as Node has no canvas: the source pages' tone probe (a small pdf.js render per source page) and
 * the text measure (7 pt per character).
 *
 * The notebook has 20 pages of 612 × 792 pt. Six are the pages of a 6-page source PDF (a heading and 25 lines of 11 pt
 * Helvetica each), annotated with 30 highlighter swipes and 120 handwritten words. Fourteen are template pages (10
 * lined, 2 grid, 2 dot), each with 20 lines of 20 handwritten words, a typed 3-line paragraph, a typed link and, on
 * every fourth page, a 480 × 360 PNG photo. Each line is written with one pen: ballpoint 55 %, fountain 20 %,
 * fineliner 15 %, pencil 5 %, and highlighter 5 % (four swipes instead of words). Every stroke has 48 samples with
 * measured pressure, about 6,300 strokes in all. The content is deterministic (a seeded PRNG), so runs compare.
 *
 * The clock is the process's CPU time (`process.cpuUsage`), which a loaded machine does not inflate; wall time is
 * printed too. It counts V8's helper threads (concurrent GC, compilers) as well: an upper bound. One warm-up export
 * runs first (cold font files and document loads, printed); the budget is asserted on the median of the next five.
 *
 * Size (asserted against `PDF_SIZE_BUDGET`, PDF-2 as B7f measured it). The last export is split into image streams,
 * font objects, pencil (the notebook exported again without its pencil strokes, which R9 puts outside the budget) and
 * the rest, which PDF-2 counts against 2 × the source PDF + a budget per variable-width stroke (ballpoint, fountain)
 * and per uniform-width stroke (fineliner, highlighter). Then each pen writes 1,000 strokes on four blank pages, as
 * words (48 samples) and as letters (16 samples, one loop; the highlighter: long and short swipes): its bytes per
 * stroke are that file's size minus the same four pages' without strokes, and its path segments per stroke are
 * counted in the decoded content streams. The fineliner is probed at the notebook's 1.5 pt and at its default 2 pt.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  StandardFonts,
  decodePDFRawStream,
  type PDFObject,
} from '@cantoo/pdf-lib';
import { zlibSync } from 'fflate';
// eslint-disable-next-line nen/import-boundaries -- a Vitest benchmark (`vitest bench` only), never shipped
import { describe, expect, test } from 'vitest';
import type { ExportItem, ItemKind } from '@/engine';
import { TOOL, encodeStroke, type ToolCode } from '@/ink';
import {
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  type NotebookAccessor,
  type PageAccessor,
} from '@/model';
// eslint-disable-next-line nen/import-boundaries -- a Vitest benchmark (`vitest bench` only), never shipped
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { runPdfExport, type ExportWorkerPort, type RasterRunBox } from './client';
import { createFontFiles, type FontFiles } from './fontFiles';
import { PDF_SIZE_BUDGET, pdfSizeBudget } from './pdf/budget';
import { buildExportPlan } from './plan';
import type { ExportOptions } from './protocol';
import { exportNotebookPdf, type NotebookPdf, type NotebookPdfDeps } from './session';
import { handleExportRequest } from './worker';

const BENCH_TIMEOUT_MS = 600_000;
/** PRD §7.1: 20 annotated pages in at most 5.0 s on desktop. */
const EXPORT_BUDGET_MS = 5000;
const WARMUP_ITERATIONS = 1;
const ITERATIONS = 5;
const RUN = {
  time: 0,
  iterations: ITERATIONS,
  warmupTime: 0,
  warmupIterations: WARMUP_ITERATIONS,
} as const;
const EXPORT_OPTIONS: ExportOptions = { style: 'asShown', includeLines: true };

/** The per-pen size probes: 1,000 strokes of one pen on 4 blank pages. */
const PROBE_STROKES = 1000;
const PROBE_PAGES = 4;
const PROBE_PER_PAGE = PROBE_STROKES / PROBE_PAGES;
const PROBE_SWIPE_PITCH = 11;

const PDF = 'application/pdf';
const PNG = 'image/png';
const PAGE = { w: 612, h: 792 } as const;
const SOURCE_PAGES = 6;
const SOURCE_LINES = 25;
const SOURCE_LINE_PITCH = 24;
/** Top-down page y of the source text's first baseline. */
const SOURCE_FIRST_BASELINE = 110;
const TEMPLATE_PAGES = 14;
const LINES = 20;
const WORDS_PER_LINE = 20;
const LINE_PITCH = 28;
const FIRST_BASELINE = 150;
const WORD_PITCH = 24.4;
const LEFT = 72;
const SAMPLES = 48;
const SAMPLE_MS = 4;
const PHOTO = { w: 480, h: 360 } as const;

type Services = TestServicesHandle['services'];

interface CpuClock {
  cpuUsage?: () => { readonly user: number; readonly system: number };
}

const proc = (globalThis as { process?: CpuClock }).process;

/** The process's CPU time in ms (wall time where the runtime has no CPU clock). */
function cpuMs(): number {
  const usage = proc?.cpuUsage?.();
  return usage === undefined ? performance.now() : (usage.user + usage.system) / 1000;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SYLLABLES = [
  'ka',
  'lo',
  'mi',
  'ten',
  'ra',
  'ves',
  'do',
  'pli',
  'sar',
  'nu',
  'qui',
  'bet',
  'gro',
  'fa',
  'hel',
  'jor',
  'wen',
  'zu',
  'cle',
  'ist',
  'or',
  'an',
  'el',
  'tion',
  'ment',
  'ber',
  'stro',
  'ga',
  'phi',
  'ly',
];

/** Word-like text of about `chars` characters. */
function sentence(random: () => number, chars: number): string {
  const words: string[] = [];
  let length = 0;
  while (length < chars) {
    let word = '';
    const syllables = 1 + Math.floor(random() * 3);
    for (let i = 0; i < syllables; i++) {
      word += SYLLABLES[Math.floor(random() * SYLLABLES.length)] ?? '';
    }
    words.push(word);
    length += word.length + 1;
  }
  return words.join(' ');
}

/** The source PDF: a heading and 25 lines of 11 pt Helvetica on each page. */
async function sourcePdf(random: () => number): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let p = 0; p < SOURCE_PAGES; p++) {
    const page = doc.addPage([PAGE.w, PAGE.h]);
    page.drawText(`Chapter ${String(p + 1)}`, { x: LEFT, y: PAGE.h - 72, size: 18, font });
    for (let line = 0; line < SOURCE_LINES; line++) {
      const y = PAGE.h - SOURCE_FIRST_BASELINE - line * SOURCE_LINE_PITCH;
      page.drawText(sentence(random, 86), { x: LEFT, y, size: 11, font });
    }
  }
  return new Uint8Array(await doc.save());
}

function crc32(bytes: Uint8Array): number {
  let c = ~0;
  for (const byte of bytes) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

/** A photo stand-in: smooth gradients with sensor-like noise, so it deflates like a photo, not like a flat fill. */
function photoPng(random: () => number): Uint8Array<ArrayBuffer> {
  const { w, h } = PHOTO;
  const stride = w * 3 + 1;
  const raw = new Uint8Array(stride * h);
  const tint = random() * 120;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const noise = (random() - 0.5) * 24;
      const i = y * stride + 1 + x * 3;
      raw[i] = clampByte(tint + (x / w) * 120 + noise);
      raw[i + 1] = clampByte(60 + (y / h) * 150 + noise);
      raw[i + 2] = clampByte(200 - (x / w) * 80 - (y / h) * 60 + noise);
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, w);
  view.setUint32(4, h);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlibSync(raw, { level: 6 })),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

interface Pen {
  readonly tool: ToolCode;
  readonly color: string;
  readonly width: number;
}

const BALLPOINT: Pen = { tool: TOOL.ballpoint, color: '#191820ff', width: 2 };
const RED_BALLPOINT: Pen = { tool: TOOL.ballpoint, color: '#b3261eff', width: 1.5 };
const FOUNTAIN: Pen = { tool: TOOL.fountain, color: '#2b3a8cff', width: 2.5 };
const FINELINER: Pen = { tool: TOOL.fineliner, color: '#1f6f50ff', width: 1.5 };
const PENCIL: Pen = { tool: TOOL.pencil, color: '#4a4a4aff', width: 2 };
const HIGHLIGHTER: Pen = { tool: TOOL.highlighter, color: '#ffe066ff', width: 16 };
/** The fineliner at the pens' default width (the engine's `DEFAULT_PEN_STYLE`), a size probe only. */
const FINELINER_DEFAULT: Pen = { ...FINELINER, width: 2 };
/** The pen of a line of handwriting, with its share. */
const LINE_PENS: readonly (readonly [number, Pen])[] = [
  [0.55, BALLPOINT],
  [0.2, FOUNTAIN],
  [0.15, FINELINER],
  [0.05, PENCIL],
  [0.05, HIGHLIGHTER],
];
/** The notebook's pens, by name. */
const NAMED_PENS: readonly { readonly name: string; readonly pen: Pen }[] = [
  { name: 'ballpoint', pen: BALLPOINT },
  { name: 'fountain', pen: FOUNTAIN },
  { name: 'fineliner', pen: FINELINER },
  { name: 'highlighter', pen: HIGHLIGHTER },
  { name: 'pencil', pen: PENCIL },
];
/** The pens of the size probes: the notebook's, and the fineliner at its default width. */
const PROBE_PENS: readonly { readonly name: string; readonly pen: Pen }[] = [
  ...NAMED_PENS,
  { name: 'fineliner 2 pt', pen: FINELINER_DEFAULT },
];
const TOOL_NAMES: ReadonlyMap<ToolCode, string> = new Map(
  NAMED_PENS.map(({ name, pen }) => [pen.tool, name]),
);

/**
 * A tool's PDF-2 family: variable width (the ballpoint's pressure, the fountain's nib angle), uniform width (the
 * fineliner; the highlighter's chisel, which pressure never widens), or null for the pencil (R9: outside the budget).
 */
function strokeFamily(tool: ToolCode): 'variable' | 'uniform' | null {
  if (tool === TOOL.ballpoint || tool === TOOL.fountain) return 'variable';
  if (tool === TOOL.fineliner || tool === TOOL.highlighter) return 'uniform';
  return null;
}

/** PDF-2's bytes per stroke of a tool (`PDF_SIZE_BUDGET`), or null outside the budget. */
function strokeBudget(tool: ToolCode): number | null {
  const family = strokeFamily(tool);
  if (family === 'variable') return PDF_SIZE_BUDGET.variableStrokeBytes;
  if (family === 'uniform') return PDF_SIZE_BUDGET.uniformStrokeBytes;
  return null;
}

function linePen(random: () => number): Pen {
  let r = random();
  for (const [share, pen] of LINE_PENS) {
    if (r < share) return pen;
    r -= share;
  }
  return BALLPOINT;
}

/** A stroke's shape: its samples and letter loops, a word's width (pt) and a highlighter swipe's length (pt). */
interface Shape {
  readonly name: string;
  readonly samples: number;
  /** Letter loops: `minLoops` to `minLoops + loopSpread - 1`. */
  readonly minLoops: number;
  readonly loopSpread: number;
  /** Width: `minWidth` plus up to `widthSpread`. */
  readonly minWidth: number;
  readonly widthSpread: number;
  readonly swipe: number;
}

/** A handwritten word: 48 samples, 2 to 4 letter loops. */
const WORD: Shape = {
  name: 'words',
  samples: SAMPLES,
  minLoops: 2,
  loopSpread: 3,
  minWidth: 14,
  widthSpread: 8,
  swipe: 4.7 * WORD_PITCH,
};
/** A single letter: 16 samples, one loop. */
const LETTER: Shape = {
  name: 'letters',
  samples: 16,
  minLoops: 1,
  loopSpread: 1,
  minWidth: 5,
  widthSpread: 3,
  swipe: 40,
};

interface Samples {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly pressure: Float64Array;
}

interface StrokeDraft {
  readonly pen: Pen;
  readonly samples: Samples;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** One handwritten word: slanted letter loops along the baseline, the pressure swelling mid-word. */
function wordSamples(
  random: () => number,
  x0: number,
  baseline: number,
  width: number,
  height: number,
  shape: Shape = WORD,
): Samples {
  const n = shape.samples;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const pressure = new Float64Array(n);
  const loops = shape.minLoops + Math.floor(random() * shape.loopSpread);
  const phase = random() * Math.PI * 2;
  const slant = 0.2 + random() * 0.15;
  for (let i = 0; i < n; i++) {
    const s = i / (n - 1);
    const rise = 0.5 - 0.5 * Math.cos(2 * Math.PI * loops * s);
    const up = height * rise * (0.75 + 0.25 * Math.sin(phase + 5 * s));
    x[i] = x0 + width * s + slant * up + 1.2 * Math.sin(2 * Math.PI * loops * s + phase);
    y[i] = baseline - up;
    pressure[i] = clamp01(0.3 + 0.45 * Math.sin(Math.PI * s) + 0.1 * (random() - 0.5));
  }
  return { x, y, pressure };
}

/** A highlighter swipe from `x0` to `x1` along `y`, with a hand's slight wave. */
function swipeSamples(
  random: () => number,
  x0: number,
  x1: number,
  y0: number,
  n = SAMPLES,
): Samples {
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const pressure = new Float64Array(n);
  const phase = random() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const s = i / (n - 1);
    x[i] = x0 + (x1 - x0) * s;
    y[i] = y0 + 1.5 * Math.sin(2 * Math.PI * s + phase) + 0.3 * (random() - 0.5);
    pressure[i] = clamp01(0.5 + 0.1 * (random() - 0.5));
  }
  return { x, y, pressure };
}

/** A template page's 20 lines of handwriting (a highlighter line has four swipes instead of words). */
function handwriting(random: () => number): StrokeDraft[] {
  const out: StrokeDraft[] = [];
  for (let line = 0; line < LINES; line++) {
    const pen = linePen(random);
    const baseline = FIRST_BASELINE + line * LINE_PITCH;
    if (pen.tool === TOOL.highlighter) {
      for (let k = 0; k < 4; k++) {
        const x0 = LEFT + k * 5 * WORD_PITCH;
        out.push({ pen, samples: swipeSamples(random, x0, x0 + WORD.swipe, baseline - 5) });
      }
      continue;
    }
    for (let word = 0; word < WORDS_PER_LINE; word++) {
      const x0 = LEFT + word * WORD_PITCH;
      const samples = wordSamples(random, x0, baseline, 14 + random() * 8, 7 + random() * 5);
      out.push({ pen, samples });
    }
  }
  return out;
}

/** A source page's annotations: 30 highlighter swipes over its text and 120 handwritten words below it. */
function annotations(random: () => number): StrokeDraft[] {
  const out: StrokeDraft[] = [];
  for (let k = 0; k < 30; k++) {
    const line = Math.floor(random() * SOURCE_LINES);
    const y = SOURCE_FIRST_BASELINE + line * SOURCE_LINE_PITCH - 4;
    const x0 = LEFT + random() * 200;
    out.push({ pen: HIGHLIGHTER, samples: swipeSamples(random, x0, x0 + 80 + random() * 200, y) });
  }
  for (let k = 0; k < 120; k++) {
    const baseline = 704 + Math.floor(k / WORDS_PER_LINE) * 15;
    const x0 = LEFT + (k % WORDS_PER_LINE) * WORD_PITCH;
    const samples = wordSamples(random, x0, baseline, 12 + random() * 6, 5 + random() * 3);
    out.push({ pen: RED_BALLPOINT, samples });
  }
  return out;
}

/** One pen's probe strokes, page by page: words or letters in rows of 20, or swipes in rows of 4. */
function probeDrafts(random: () => number, pen: Pen, shape: Shape): StrokeDraft[][] {
  const pages: StrokeDraft[][] = [];
  for (let p = 0; p < PROBE_PAGES; p++) {
    const drafts: StrokeDraft[] = [];
    for (let k = 0; k < PROBE_PER_PAGE; k++) {
      if (pen.tool === TOOL.highlighter) {
        const x0 = LEFT + (k % 4) * 5 * WORD_PITCH;
        const y = 60 + Math.floor(k / 4) * PROBE_SWIPE_PITCH;
        drafts.push({ pen, samples: swipeSamples(random, x0, x0 + shape.swipe, y, shape.samples) });
        continue;
      }
      const x0 = LEFT + (k % WORDS_PER_LINE) * WORD_PITCH;
      const baseline = FIRST_BASELINE + Math.floor(k / WORDS_PER_LINE) * LINE_PITCH;
      const width = shape.minWidth + random() * shape.widthSpread;
      const samples = wordSamples(random, x0, baseline, width, 7 + random() * 5, shape);
      drafts.push({ pen, samples });
    }
    pages.push(drafts);
  }
  return pages;
}

const timeCache = new Map<number, Float64Array>();

/** Sample times 4 ms apart. */
function timesFor(n: number): Float64Array {
  let times = timeCache.get(n);
  if (times === undefined) {
    times = Float64Array.from({ length: n }, (_, i) => i * SAMPLE_MS);
    timeCache.set(n, times);
  }
  return times;
}

function strokeRecord(draft: StrokeDraft, ms: number): Uint8Array {
  const { x, y, pressure } = draft.samples;
  return encodeStroke({
    algorithmVersion: 1,
    tool: draft.pen.tool,
    style: {
      color: draft.pen.color,
      width: draft.pen.width,
      stabiliser: 0,
      dashed: false,
      nibAngle: 'auto',
    },
    samples: { x, y, t: timesFor(x.length), pressure },
    createdAt: { ms, counter: 0 },
    pressureMode: 'measured',
  });
}

function strokeId(n: number): string {
  return `s${String(n).padStart(5, '0')}`;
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

const PARAGRAPH_FRAME = { x: LEFT, y: 52, w: 468, h: 60, rot: 0 };
const LINK_FRAME = { x: LEFT, y: 712, w: 320, h: 20, rot: 0 };
const IMAGE_FRAME = { x: 324, y: 330, w: 240, h: 180, rot: 0 };
const TEXT_SIZE_PT = 14;
const TEXT_LINE_PT = 20;

/** The bench's typed text, link and photo items (stand-ins for B5's and B6's kinds). */
function registerBenchItems(services: Services): void {
  services.items.register(
    itemKind('bench-text', (item): Promise<ExportItem> => {
      const value = item.unknownFields?.value;
      const lines = typeof value === 'string' ? value.split('\n') : [];
      return Promise.resolve({
        kind: 'text',
        frame: item.frame,
        runs: lines.map((text, i) => ({
          text,
          font: 'inter',
          sizePt: TEXT_SIZE_PT,
          color: '#191820',
          boxes: [{ x: 0, y: i * TEXT_LINE_PT, w: text.length * 7, h: TEXT_LINE_PT - 2 }],
        })),
      });
    }),
  );
  services.items.register(
    itemKind('bench-link', (item): Promise<ExportItem> => {
      const value = item.unknownFields?.value;
      const href = typeof value === 'string' ? value : '';
      // B5's measured runs carry more fields than the engine's base type (read structurally by the plan).
      const run = {
        text: href,
        font: 'inter',
        sizePt: TEXT_SIZE_PT,
        color: '#191820',
        boxes: [{ x: 0, y: 0, w: href.length * 7, h: TEXT_LINE_PT - 2 }],
        link: href,
      };
      return Promise.resolve({ kind: 'text', frame: item.frame, runs: [run] });
    }),
  );
  services.items.register(
    itemKind('bench-image', (item): Promise<ExportItem> => {
      const value = item.unknownFields?.value;
      return Promise.resolve({
        kind: 'image',
        sha256: typeof value === 'string' ? value : '',
        mime: PNG,
        frame: item.frame,
        crop: null,
      });
    }),
  );
}

async function createNotebook(
  services: Services,
  title: string,
  template: unknown,
  pageCount: number,
): Promise<{ readonly notebookId: string; readonly nb: NotebookAccessor }> {
  const notebookId = services.ids.newId();
  const nb = notebookOf(await services.docStore.open(notebookDocId(notebookId)), services.model);
  nb.ensureMeta({ notebookId, defaults: { size: PAGE, template, paper: 'white' } }, 'local');
  services.library.accessor.create(
    { id: notebookId, title, folder: null, cover: { kind: 'page1' }, pageCount },
    'local',
  );
  return { notebookId, nb };
}

async function openPage(
  services: Services,
  notebookId: string,
  pageId: string,
): Promise<PageAccessor> {
  const page = pageOf(await services.docStore.open(pageDocId(pageId)), services.model);
  page.ensureMeta({ pageId, notebookId }, 'local');
  return page;
}

interface Seeded {
  readonly notebookId: string;
  readonly strokes: number;
  readonly strokeBytes: number;
  readonly sourceBytes: number;
  readonly imageBytes: number;
  /** Strokes per tool. */
  readonly tools: ReadonlyMap<ToolCode, number>;
  /** The pencil strokes, to export the notebook again without them. */
  readonly pencil: readonly { readonly page: PageAccessor; readonly strokeId: string }[];
}

async function seed(services: Services): Promise<Seeded> {
  const random = mulberry32(0xb7);
  const source = await sourcePdf(random);
  const sourceHash = await services.blobStore.put(new Blob([source], { type: PDF }), PDF);
  const images: string[] = [];
  let imageBytes = 0;
  for (let i = 0; i < 4; i++) {
    const png = photoPng(random);
    imageBytes += png.byteLength;
    images.push(await services.blobStore.put(new Blob([png], { type: PNG }), PNG));
  }

  const { notebookId, nb } = await createNotebook(
    services,
    'Bench notes',
    { kind: 'lined', spacing: 'college', showMargin: true },
    SOURCE_PAGES + TEMPLATE_PAGES,
  );
  nb.registerAsset(
    { sha256: sourceHash, kind: 'pdf', mime: PDF, bytes: source.byteLength },
    'local',
  );
  registerBenchItems(services);

  let strokes = 0;
  let strokeBytes = 0;
  const tools = new Map<ToolCode, number>();
  const pencil: { readonly page: PageAccessor; readonly strokeId: string }[] = [];
  const writeStrokes = (page: PageAccessor, drafts: readonly StrokeDraft[]): void => {
    for (const draft of drafts) {
      const id = strokeId(strokes);
      const record = strokeRecord(draft, 1_000_000 + strokes);
      page.setStroke(id, record, 'local');
      strokes += 1;
      strokeBytes += record.byteLength;
      tools.set(draft.pen.tool, (tools.get(draft.pen.tool) ?? 0) + 1);
      if (draft.pen.tool === TOOL.pencil) pencil.push({ page, strokeId: id });
    }
  };

  for (let index = 0; index < SOURCE_PAGES; index++) {
    const entry = nb.pages.create(
      { size: PAGE, pdf: { blob: sourceHash, pageIndex: index, rotation: 0 } },
      'local',
    );
    writeStrokes(await openPage(services, notebookId, entry.id), annotations(random));
  }
  for (let index = 0; index < TEMPLATE_PAGES; index++) {
    const template =
      index % 7 === 3 ? { kind: 'grid' } : index % 7 === 5 ? { kind: 'dot' } : undefined;
    const entry = nb.pages.create(template === undefined ? {} : { template }, 'local');
    const page = await openPage(services, notebookId, entry.id);
    writeStrokes(page, handwriting(random));
    const paragraph = [sentence(random, 60), sentence(random, 60), sentence(random, 40)].join('\n');
    page.createItem(
      { id: 'paragraph', kind: 'bench-text', frame: PARAGRAPH_FRAME, extra: { value: paragraph } },
      'local',
    );
    const href = `https://example.com/notes/${String(index + 1)}`;
    page.createItem(
      { id: 'link', kind: 'bench-link', frame: LINK_FRAME, extra: { value: href } },
      'local',
    );
    const image = index % 4 === 0 ? images[index / 4] : undefined;
    if (image !== undefined) {
      page.createItem(
        { id: 'photo', kind: 'bench-image', frame: IMAGE_FRAME, extra: { value: image } },
        'local',
      );
    }
  }
  return {
    notebookId,
    strokes,
    strokeBytes,
    sourceBytes: source.byteLength,
    imageBytes,
    tools,
    pencil,
  };
}

/** A size probe's notebook: blank pages with the given strokes. */
async function probeNotebook(
  services: Services,
  title: string,
  pages: readonly (readonly StrokeDraft[])[],
): Promise<string> {
  const { notebookId, nb } = await createNotebook(services, title, { kind: 'blank' }, pages.length);
  let n = 0;
  for (const drafts of pages) {
    const page = await openPage(services, notebookId, nb.pages.create({}, 'local').id);
    for (const draft of drafts) {
      page.setStroke(strokeId(n), strokeRecord(draft, 1_000_000 + n), 'local');
      n += 1;
    }
  }
  return notebookId;
}

/**
 * The `export` worker run in process: same envelopes, same handler. Every message is structured-cloned with its
 * transfer list, as `postMessage` does (the transfers detach the plan's buffers, as in the browser).
 */
function inProcessWorker(): ExportWorkerPort {
  const port: ExportWorkerPort = {
    onmessage: null,
    onerror: null,
    postMessage(message, transfer) {
      const { id, payload } = structuredClone(message, { transfer }) as {
        readonly id: string;
        readonly payload: unknown;
      };
      const reply = (data: unknown): void => {
        port.onmessage?.({ data } as MessageEvent<unknown>);
      };
      handleExportRequest(payload, (result, resultTransfer) => {
        reply(structuredClone({ id, ok: true, result }, { transfer: resultTransfer }));
      }).catch((error: unknown) => {
        reply({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
      });
    },
    terminate() {
      // Nothing to stop: the handler has settled by the time the client terminates.
    },
  };
  return port;
}

/** A 1×1 PNG for any run box no embedded font covers (none here: every run is Latin text in Inter). */
const rasterRunBox: RasterRunBox = () =>
  Promise.resolve({
    png: Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      ),
      (c) => c.charCodeAt(0),
    ),
    widthPx: 1,
    heightPx: 1,
  });

interface Split {
  planCpu: number;
  planWall: number;
  workerCpu: number;
  workerWall: number;
}

function newSplit(): Split {
  return { planCpu: 0, planWall: 0, workerCpu: 0, workerWall: 0 };
}

function deps(services: Services, fonts: FontFiles, split: Split): NotebookPdfDeps {
  return {
    services,
    createWorker: inProcessWorker,
    fonts,
    build: async (planDeps, request) => {
      const wall = performance.now();
      const cpu = cpuMs();
      try {
        return await buildExportPlan(
          {
            ...planDeps,
            // A source page's tone needs a pdf.js render (no canvas in Node); the source is white paper.
            pdfTones: (_bytes, pages) => Promise.resolve(pages.map(() => 'light' as const)),
          },
          request,
        );
      } finally {
        split.planCpu += cpuMs() - cpu;
        split.planWall += performance.now() - wall;
      }
    },
    run: async (options) => {
      const wall = performance.now();
      const cpu = cpuMs();
      try {
        return await runPdfExport({
          ...options,
          rasterRunBox,
          measureRun: (_run, text) => text.length * 7,
          rasterSources: () => Promise.reject(new Error('no encrypted source in this bench')),
        });
      } finally {
        split.workerCpu += cpuMs() - cpu;
        split.workerWall += performance.now() - wall;
      }
    },
  };
}

function exportPdf(
  services: Services,
  fonts: FontFiles,
  notebookId: string,
  split: Split = newSplit(),
): Promise<NotebookPdf> {
  return exportNotebookPdf(deps(services, fonts, split), {
    notebookId,
    pageIds: null,
    options: EXPORT_OPTIONS,
  });
}

async function pdfBytes(pdf: NotebookPdf): Promise<Uint8Array<ArrayBuffer>> {
  expect(pdf.skipped).toBe(0);
  return new Uint8Array(await pdf.file.blob.arrayBuffer());
}

interface Composition {
  /** Encoded bytes of the image XObject streams. */
  readonly images: number;
  /**
   * Bytes of every indirect object a `/Type /Font` dictionary reaches (dictionaries, descriptors, font programs,
   * `/ToUnicode` maps, widths), as written uncompressed: an upper bound (e2e `inspectPdf`'s `fontObjectBytes`).
   */
  readonly fonts: number;
}

/** The parts of a PDF that PDF-2 leaves out of its budget: images and font subsets. */
async function composition(bytes: Uint8Array): Promise<Composition> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const seen = new Set<PDFRef>();
  let fonts = 0;
  const collect = (value: PDFObject | undefined): void => {
    if (value instanceof PDFRef) {
      if (seen.has(value)) return;
      seen.add(value);
      const object = doc.context.lookup(value);
      if (object === undefined) return;
      // `N G obj\n` … `\nendobj\n` around the object itself.
      fonts += object.sizeInBytes() + value.sizeInBytes() + 12;
      collect(object);
    } else if (value instanceof PDFStream) {
      collect(value.dict);
    } else if (value instanceof PDFArray) {
      for (const item of value.asArray()) collect(item);
    } else if (value instanceof PDFDict) {
      for (const [, item] of value.entries()) collect(item);
    }
  };
  let images = 0;
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Font')) {
      collect(ref);
    }
    if (
      object instanceof PDFRawStream &&
      object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')
    ) {
      images += object.contents.length;
    }
  }
  return { images, fonts };
}

interface ContentStats {
  /** Bytes of the content streams (pages and form XObjects) as stored and decoded. */
  encoded: number;
  decoded: number;
  /** Fill operators (`f`, `f*`), subpaths (`m`) and path segments (`l`, `c`, `v`, `y`). */
  fills: number;
  subpaths: number;
  segments: number;
}

/** True for page content streams and form XObjects (not images, fonts, metadata, object or xref streams). */
function isContentStream(stream: PDFRawStream): boolean {
  const type = stream.dict.get(PDFName.of('Type'));
  const subtype = stream.dict.get(PDFName.of('Subtype'));
  if (type === undefined) {
    return subtype === undefined && stream.dict.get(PDFName.of('Length1')) === undefined;
  }
  return type === PDFName.of('XObject') && subtype === PDFName.of('Form');
}

const F = 0x66;

/** Counts the path operators of a decoded content stream (tokens split on PDF whitespace). */
function countOperators(content: Uint8Array, stats: ContentStats): void {
  let start = 0;
  for (let i = 0; i <= content.length; i++) {
    const c = content[i] ?? 0x20;
    if (c !== 0x20 && c !== 0x0a && c !== 0x0d && c !== 0x09 && c !== 0x0c && c !== 0x00) continue;
    const first = content[start];
    if (i - start === 1) {
      if (first === F) stats.fills += 1;
      else if (first === 0x6d)
        stats.subpaths += 1; // m
      else if (first === 0x6c || first === 0x63 || first === 0x76 || first === 0x79) {
        stats.segments += 1; // l, c, v, y
      }
    } else if (i - start === 2 && first === F && content[start + 1] === 0x2a) {
      stats.fills += 1; // f*
    }
    start = i + 1;
  }
}

async function contentStats(bytes: Uint8Array): Promise<ContentStats> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const stats: ContentStats = { encoded: 0, decoded: 0, fills: 0, subpaths: 0, segments: 0 };
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || !isContentStream(object)) continue;
    const content = decodePDFRawStream(object).decode();
    stats.encoded += object.contents.length;
    stats.decoded += content.length;
    countOperators(content, stats);
  }
  return stats;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return NaN;
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? NaN)
    : ((sorted[mid - 1] ?? NaN) + (sorted[mid] ?? NaN)) / 2;
}

function ms(value: number): string {
  return `${value.toFixed(0)} ms`;
}

function kib(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function count(value: number): string {
  return value.toLocaleString('en-US');
}

/** A size probe's bytes per stroke, with its budget (null: outside it). */
interface ProbeSize {
  readonly label: string;
  readonly bytes: number;
  readonly budget: number | null;
}

/** What `printSize` measured: the export's counted part and its budget, and the per-pen probes. */
interface SizeReport {
  readonly counted: number;
  readonly budget: number;
  readonly probes: readonly ProbeSize[];
}

/** Prints the export's PDF-2 split and the per-pen probes (the notebook loses its pencil strokes). */
async function printSize(
  services: Services,
  fonts: FontFiles,
  seeded: Seeded,
  bytes: Uint8Array,
): Promise<SizeReport> {
  const parts = await composition(bytes);
  for (const { page, strokeId: id } of seeded.pencil) page.deleteStroke(id, 'local');
  const withoutPencil = await pdfBytes(await exportPdf(services, fonts, seeded.notebookId));
  const pencil = bytes.byteLength - withoutPencil.byteLength;
  const counted = bytes.byteLength - parts.images - parts.fonts - pencil;
  let variable = 0;
  let uniform = 0;
  for (const [tool, strokes] of seeded.tools) {
    const family = strokeFamily(tool);
    if (family === 'variable') variable += strokes;
    else if (family === 'uniform') uniform += strokes;
  }
  const budget = pdfSizeBudget(seeded.sourceBytes, variable, uniform);
  console.info(
    `[bench] PDF-2 size: file ${kib(bytes.byteLength)} = images ${kib(parts.images)} + font objects ` +
      `${kib(parts.fonts)} + pencil ${kib(pencil)} (${count(seeded.pencil.length)} strokes, outside the budget) + ` +
      `counted ${kib(counted)}; budget ${kib(budget)} = ${String(PDF_SIZE_BUDGET.sourceFactor)} × source ` +
      `${kib(seeded.sourceBytes)} + ${String(PDF_SIZE_BUDGET.variableStrokeBytes)} B × ${count(variable)} ` +
      `variable-width + ${String(PDF_SIZE_BUDGET.uniformStrokeBytes)} B × ${count(uniform)} uniform-width strokes; ` +
      `counted = ${(counted / budget).toFixed(2)} × budget`,
  );

  const random = mulberry32(0x5eed);
  const blankPages = Array.from({ length: PROBE_PAGES }, (): StrokeDraft[] => []);
  const blank = await pdfBytes(
    await exportPdf(services, fonts, await probeNotebook(services, 'Blank', blankPages)),
  );
  const base = await contentStats(blank);
  console.info(
    `[bench] PDF-2 per pen: ${count(PROBE_STROKES)} strokes on ${String(PROBE_PAGES)} blank pages minus the same ` +
      'pages without strokes, per stroke: bytes in the file (raw: in the content streams before Flate), path ' +
      'segments and subpaths',
  );
  const probes: ProbeSize[] = [];
  for (const { name, pen } of PROBE_PENS) {
    const perStroke = strokeBudget(pen.tool);
    const cells: string[] = [];
    for (const shape of [WORD, LETTER]) {
      const notebookId = await probeNotebook(
        services,
        `${name} ${shape.name}`,
        probeDrafts(random, pen, shape),
      );
      const probe = await pdfBytes(await exportPdf(services, fonts, notebookId));
      const stats = await contentStats(probe);
      const per = (value: number): number => value / PROBE_STROKES;
      const stroke = per(probe.byteLength - blank.byteLength);
      const label =
        pen.tool === TOOL.highlighter ? `${shape.swipe.toFixed(0)} pt swipes` : shape.name;
      probes.push({ label: `${name} ${label}`, bytes: stroke, budget: perStroke });
      cells.push(
        `${label} (${String(shape.samples)} samples) ${stroke.toFixed(0)} B` +
          (perStroke === null ? '' : ` = ${(stroke / perStroke).toFixed(2)} × budget`) +
          ` (raw ${per(stats.decoded - base.decoded).toFixed(0)} B, ` +
          `${per(stats.segments - base.segments).toFixed(1)} segments, ` +
          `${per(stats.subpaths - base.subpaths).toFixed(2)} subpaths)`,
      );
    }
    const budgetLabel =
      perStroke === null ? 'outside the budget, R9' : `budget ${String(perStroke)} B`;
    console.info(`[bench]   ${name} (${budgetLabel}): ${cells.join('; ')}`);
  }
  return { counted, budget, probes };
}

interface Sample {
  readonly cpu: number;
  readonly wall: number;
  readonly split: Split;
  readonly result: NotebookPdf;
}

describe('PDF export (PRD §7.1, PDF-2)', () => {
  test(
    '20 annotated pages',
    async ({ bench }) => {
      const handle = await createTestServices();
      try {
        const { services } = handle;
        const seeded = await seed(services);
        const byTool = [...seeded.tools]
          .map(([tool, strokes]) => `${TOOL_NAMES.get(tool) ?? String(tool)} ${count(strokes)}`)
          .join(', ');
        console.info(
          `[bench] notebook: ${String(SOURCE_PAGES + TEMPLATE_PAGES)} pages, ` +
            `${count(seeded.strokes)} strokes of ${String(SAMPLES)} samples (${byTool}; ` +
            `${kib(seeded.strokeBytes)} of stroke records), source PDF ${kib(seeded.sourceBytes)}, ` +
            `4 photos ${kib(seeded.imageBytes)}; clock: ` +
            (proc?.cpuUsage === undefined ? 'wall time' : 'process CPU time'),
        );
        const fonts = createFontFiles();
        const samples: Sample[] = [];
        const result = await bench('export 20 annotated pages', async () => {
          const split = newSplit();
          const wall = performance.now();
          const cpu = cpuMs();
          const pdf = await exportPdf(services, fonts, seeded.notebookId, split);
          samples.push({ cpu: cpuMs() - cpu, wall: performance.now() - wall, split, result: pdf });
        }).run(RUN);

        const [warmup] = samples;
        const measured = samples.slice(WARMUP_ITERATIONS);
        if (warmup !== undefined) {
          console.info(
            `[bench] warm-up export: CPU ${ms(warmup.cpu)} (plan ${ms(warmup.split.planCpu)}, ` +
              `worker ${ms(warmup.split.workerCpu)}), wall ${ms(warmup.wall)}`,
          );
        }
        for (const [i, s] of measured.entries()) {
          console.info(
            `[bench] export ${String(i + 1)}: CPU ${ms(s.cpu)} (plan ${ms(s.split.planCpu)}, ` +
              `worker ${ms(s.split.workerCpu)}), wall ${ms(s.wall)} ` +
              `(plan ${ms(s.split.planWall)}, worker ${ms(s.split.workerWall)})`,
          );
        }
        const cpuMedian = median(measured.map((s) => s.cpu));
        const last = measured.at(-1)?.result;
        const bytes = last === undefined ? new Uint8Array(0) : await pdfBytes(last);
        console.info(
          `[bench] median of ${String(measured.length)}: CPU ${ms(cpuMedian)} ` +
            `(plan ${ms(median(measured.map((s) => s.split.planCpu)))}, ` +
            `worker ${ms(median(measured.map((s) => s.split.workerCpu)))}), ` +
            `wall ${ms(median(measured.map((s) => s.wall)))}; budget ${ms(EXPORT_BUDGET_MS)}; ` +
            `PDF ${kib(bytes.byteLength)}, skipped ${String(last?.skipped ?? -1)}`,
        );
        const reopened = await PDFDocument.load(bytes);
        const pageCount = reopened.getPageCount();
        const size = await printSize(services, fonts, seeded, bytes);

        expect(result.latency.mean).toBeGreaterThan(0);
        expect(measured).toHaveLength(ITERATIONS);
        expect(last?.skipped).toBe(0);
        expect(pageCount).toBe(SOURCE_PAGES + TEMPLATE_PAGES);
        expect(cpuMedian).toBeLessThanOrEqual(EXPORT_BUDGET_MS);
        expect(size.counted).toBeLessThanOrEqual(size.budget);
        const overBudget = size.probes.filter((p) => p.budget !== null && p.bytes > p.budget);
        expect(overBudget).toEqual([]);
      } finally {
        await handle.dispose();
      }
    },
    BENCH_TIMEOUT_MS,
  );
});
