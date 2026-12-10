import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from '@cantoo/pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { TOOL, encodeStroke, type ToolCode } from '@/ink';
import { BENCH_SEED, generateStrokePage, type ToolMix } from '@/test/bench/fixtures';
import { EXPORT_PLAN_VERSION, type ExportPlan, type ExportStrokes } from '../protocol';
import { PDF_SIZE_BUDGET, pdfSizeBudget } from './budget';
import { buildPdf } from './build';

describe('PDF_SIZE_BUDGET (PRD PDF-2, B7f)', () => {
  it('holds the proposed factors, frozen', () => {
    expect(PDF_SIZE_BUDGET).toEqual({
      sourceFactor: 2,
      variableStrokeBytes: 520,
      uniformStrokeBytes: 360,
    });
    expect(Object.isFrozen(PDF_SIZE_BUDGET)).toBe(true);
    // The centrelines make a uniform-width stroke cheaper than a variable-width one.
    expect(PDF_SIZE_BUDGET.uniformStrokeBytes).toBeLessThan(PDF_SIZE_BUDGET.variableStrokeBytes);
  });

  it('adds the source share and each family’s strokes', () => {
    expect(pdfSizeBudget(0, 0, 0)).toBe(0);
    expect(pdfSizeBudget(1000, 0, 0)).toBe(2000);
    expect(pdfSizeBudget(0, 1000, 0)).toBe(520_000);
    expect(pdfSizeBudget(0, 0, 1000)).toBe(360_000);
    // The [PDF-2] E2E row: six ballpoint strokes and one highlighter swipe on a source PDF.
    expect(pdfSizeBudget(5000, 6, 1)).toBe(2 * 5000 + 6 * 520 + 360);
  });
});

/*
 * Each pen's bytes per stroke through the real writer (B7f fix round 1, review Issue 1). The `[PDF-2]` E2E row's
 * budget has kilobytes of headroom over its seven strokes, so a pen whose strokes grow passes it; this measure is per
 * pen. Each pen writes `STROKES` seeded strokes, laid out as in the export bench (`pdfExport.bench.ts`), on a blank
 * page through `buildPdf` (what the export worker runs); the same page without strokes is subtracted. The page has no
 * source, images, fonts or text, so the whole file is PDF-2's counted part.
 */

/** Strokes per pen, as the review proposed: within 15 % of the bench's 1,000-stroke figures, in under a second. */
const STROKES = 100;
const PAGE = { w: 612, h: 792 } as const;
const CREATED = Date.UTC(2026, 11, 9, 12, 0, 0);
/** The export bench's layout: words in rows of 20, highlighter swipes in rows of 4. */
const WORDS_PER_LINE = 20;
const WORD_PITCH = 24.4;
const LINE_PITCH = 28;
const FIRST_BASELINE = 150;
const LEFT = 72;
const WORD_SAMPLES = 48;
const SWIPE = 4.7 * WORD_PITCH;
const SWIPE_PITCH = 11;
const SWIPE_SAMPLES = 48;
/** `SHAPE_CONFIG.sampleSpacing`: a straight-mode swipe's samples lie 2 pt apart on the snapped line. */
const SNAPPED_SPACING = 2;
const SAMPLE_MS = 4;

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

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

interface Samples {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly pressure: Float64Array;
}

/** One handwritten word (the bench's `wordSamples`): slanted letter loops, the pressure swelling mid-word. */
function wordSamples(
  random: () => number,
  x0: number,
  baseline: number,
  width: number,
  height: number,
): Samples {
  const n = WORD_SAMPLES;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const pressure = new Float64Array(n);
  const loops = 2 + Math.floor(random() * 3);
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

/** A highlighter swipe with a hand's slight wave (the bench's `swipeSamples`). */
function wavySwipe(random: () => number, x0: number, x1: number, y0: number): Samples {
  const n = SWIPE_SAMPLES;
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

/** A straight-mode highlighter swipe as `shapeSamples` stores it: the snapped line, samples 2 pt apart, one pressure. */
function straightSwipe(x0: number, x1: number, y0: number): Samples {
  const steps = Math.ceil((x1 - x0) / SNAPPED_SPACING);
  const x = Float64Array.from({ length: steps + 1 }, (_, k) =>
    k === steps ? x1 : x0 + (k / steps) * (x1 - x0),
  );
  return {
    x,
    y: new Float64Array(steps + 1).fill(y0),
    pressure: new Float64Array(steps + 1).fill(0.5),
  };
}

/** `STROKES` words in rows of 20: the same words for every pen. */
function words(): Samples[] {
  const random = mulberry32(0xb7f1);
  return Array.from({ length: STROKES }, (_, k) =>
    wordSamples(
      random,
      LEFT + (k % WORDS_PER_LINE) * WORD_PITCH,
      FIRST_BASELINE + Math.floor(k / WORDS_PER_LINE) * LINE_PITCH,
      14 + random() * 8,
      7 + random() * 5,
    ),
  );
}

/** `STROKES` highlighter swipes of 115 pt in rows of 4: with a hand's wave, or the same swipes in straight mode. */
function swipes(kind: 'straight' | 'wavy'): Samples[] {
  const random = mulberry32(0xb7f2);
  return Array.from({ length: STROKES }, (_, k) => {
    const x0 = LEFT + (k % 4) * 5 * WORD_PITCH;
    const wavy = wavySwipe(random, x0, x0 + SWIPE, 60 + Math.floor(k / 4) * SWIPE_PITCH);
    // Straight mode snaps a swipe to the horizontal through its first sample (`straightLine`).
    return kind === 'wavy' ? wavy : straightSwipe(x0, x0 + SWIPE, wavy.y[0] ?? 0);
  });
}

interface Pen {
  readonly tool: ToolCode;
  readonly color: string;
  readonly width: number;
}

function strokeRecord(pen: Pen, samples: Samples, ms: number): Uint8Array {
  return encodeStroke({
    algorithmVersion: 1,
    tool: pen.tool,
    style: { color: pen.color, width: pen.width, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    samples: {
      x: samples.x,
      y: samples.y,
      t: Float64Array.from(samples.x, (_, i) => i * SAMPLE_MS),
      pressure: samples.pressure,
    },
    createdAt: { ms, counter: 0 },
    pressureMode: 'measured',
  });
}

function packStrokes(records: readonly Uint8Array[]): ExportStrokes {
  const bytes = new Uint8Array(records.reduce((n, r) => n + r.length, 0));
  const offsets = new Uint32Array(records.length + 1);
  let at = 0;
  records.forEach((record, i) => {
    bytes.set(record, at);
    at += record.length;
    offsets[i + 1] = at;
  });
  return { bytes, offsets };
}

/** One blank light page holding the records. */
function blankPagePlan(records: readonly Uint8Array[]): ExportPlan {
  return {
    v: EXPORT_PLAN_VERSION,
    meta: { title: 'PDF-2 per pen', createdAtMs: CREATED },
    options: { style: 'asShown', includeLines: true },
    pages: [
      {
        pageId: 'p1',
        width: PAGE.w,
        height: PAGE.h,
        tone: 'light',
        surface: '#FFFFFF',
        darkPaperHex: '#222129',
        template: null,
        divider: null,
        customImage: null,
        pdf: null,
        images: [],
        strokes: packStrokes(records),
        texts: [],
        skippedItems: 0,
      },
    ],
    sources: [],
    images: [],
    fonts: [],
    rasters: [],
  };
}

/** What an export holds: the file's bytes, its content streams' decoded bytes, and their paints. */
interface PageExport {
  readonly file: number;
  readonly content: number;
  /** Fills (`f`) and strokes (`S`: the centrelines). */
  readonly fills: number;
  readonly lines: number;
}

/** True for page content streams and form XObjects (the highlighter group), as the bench counts them. */
function isContentStream(stream: PDFRawStream): boolean {
  const type = stream.dict.get(PDFName.of('Type'));
  if (type === undefined) {
    return (
      stream.dict.get(PDFName.of('Subtype')) === undefined &&
      stream.dict.get(PDFName.of('Length1')) === undefined
    );
  }
  return (
    type === PDFName.of('XObject') && stream.dict.get(PDFName.of('Subtype')) === PDFName.of('Form')
  );
}

async function exportPage(records: readonly Uint8Array[]): Promise<PageExport> {
  return exportPlan(blankPagePlan(records));
}

async function exportPlan(plan: ExportPlan): Promise<PageExport> {
  const result = await buildPdf(plan);
  if (result.type !== 'done') throw new Error(`expected done, got ${result.type}`);
  expect(result.skipped).toEqual({ strokes: 0, items: 0 });
  const doc = await PDFDocument.load(result.pdf, { updateMetadata: false });
  let content = 0;
  let fills = 0;
  let lines = 0;
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || !isContentStream(object)) continue;
    const decoded = decodePDFRawStream(object).decode();
    content += decoded.length;
    for (const token of new TextDecoder('latin1').decode(decoded).split(/\s+/)) {
      if (token === 'f') fills += 1;
      else if (token === 'S') lines += 1;
    }
  }
  return { file: result.pdf.byteLength, content, fills, lines };
}

interface PenCase {
  readonly name: string;
  readonly pen: Pen;
  readonly drafts: () => Samples[];
  /** PDF-2's family (`null`: the pencil, outside the budget, R9). */
  readonly family: 'variable' | 'uniform' | null;
  /**
   * What this corpus measured per stroke (bytes in the file, and decoded), re-measured on the merged tree: B7g's refit
   * with HF4a's outlines (2026-12-10). HF4a's round caps at sharp reversals and closer outline points grew the
   * ballpoint by 15 %, the fountain by 24 % and the pencil by 17 %, shrank the fineliner by 4 to 12 % and left the
   * highlighter as it was.
   */
  readonly measured: { readonly bytes: number; readonly content: number };
}

const BALLPOINT: Pen = { tool: TOOL.ballpoint, color: '#191820ff', width: 2 };
const FOUNTAIN: Pen = { tool: TOOL.fountain, color: '#2b3a8cff', width: 2.5 };
const FINELINER: Pen = { tool: TOOL.fineliner, color: '#1f6f50ff', width: 1.5 };
const HIGHLIGHTER: Pen = { tool: TOOL.highlighter, color: '#ffe066ff', width: 16 };
const PENCIL: Pen = { tool: TOOL.pencil, color: '#4a4a4aff', width: 2 };

/**
 * The bench's pens (the fineliner also at its default 2 pt) on this corpus. Of the 100 strokes, 95 fineliner words at
 * 1.5 pt, 68 at 2 pt, all 100 straight swipes and 94 wavy ones are stroked centrelines; the rest are filled outlines.
 */
const CASES: readonly PenCase[] = [
  {
    name: 'ballpoint 2 pt words',
    pen: BALLPOINT,
    drafts: words,
    family: 'variable',
    measured: { bytes: 326.5, content: 965.1 },
  },
  {
    name: 'fountain 2.5 pt words',
    pen: FOUNTAIN,
    drafts: words,
    family: 'variable',
    measured: { bytes: 300.3, content: 880.8 },
  },
  {
    name: 'fineliner 1.5 pt words',
    pen: FINELINER,
    drafts: words,
    family: 'uniform',
    measured: { bytes: 115.8, content: 321.4 },
  },
  {
    name: 'fineliner 2 pt words',
    pen: { ...FINELINER, width: 2 },
    drafts: words,
    family: 'uniform',
    measured: { bytes: 179.9, content: 510.1 },
  },
  {
    name: 'highlighter 16 pt straight swipes',
    pen: HIGHLIGHTER,
    drafts: () => swipes('straight'),
    family: 'uniform',
    measured: { bytes: 16.2, content: 61.2 },
  },
  {
    name: 'highlighter 16 pt wavy swipes',
    pen: HIGHLIGHTER,
    drafts: () => swipes('wavy'),
    family: 'uniform',
    measured: { bytes: 106.1, content: 273.0 },
  },
  {
    name: 'pencil 2 pt words',
    pen: PENCIL,
    drafts: words,
    family: null,
    measured: { bytes: 331.5, content: 980.3 },
  },
];

/**
 * A pen's regression guard: 110 % of what it measured, rounded up to 5 B (to 1 B under 100 B). The output is
 * deterministic, so the headroom is only for deliberate changes (to the engine's pens, the fit, the writer): one that
 * grows a pen's strokes by more than about a tenth fails here and takes a new measurement. PDF-2's factors alone
 * would let the ballpoint grow by 92 % and a straight swipe to 22 times its size.
 */
function guard(measured: number): number {
  const step = measured < 100 ? 1 : 5;
  return Math.ceil((1.1 * measured) / step) * step;
}

describe('PDF-2 bytes per stroke, per pen (B7f fix round 1, remeasured in B7g)', () => {
  let blank: PageExport;
  beforeAll(async () => {
    blank = await exportPage([]);
  });

  it.each(CASES)('$name', async ({ name, pen, drafts, family, measured }) => {
    const records = drafts().map((samples, i) => strokeRecord(pen, samples, 1_000_000 + i));
    const probe = await exportPage(records);
    // Every stroke is painted once: a filled outline or a stroked centreline.
    expect(probe.fills + probe.lines - blank.fills - blank.lines).toBe(STROKES);
    const bytes = (probe.file - blank.file) / STROKES;
    const content = (probe.content - blank.content) / STROKES;
    if (family !== null) {
      const variable = family === 'variable' ? STROKES : 0;
      const budget = pdfSizeBudget(0, variable, STROKES - variable);
      expect
        .soft(bytes, `${name}: bytes per stroke within PDF-2`)
        .toBeLessThanOrEqual(budget / STROKES);
      expect.soft(probe.file, `${name}: the file within pdfSizeBudget`).toBeLessThanOrEqual(budget);
    }
    expect.soft(bytes, `${name}: bytes per stroke`).toBeLessThanOrEqual(guard(measured.bytes));
    // Flate hides a path written twice (a back-reference of a few bytes); the decoded content does not.
    expect
      .soft(content, `${name}: decoded content bytes per stroke`)
      .toBeLessThanOrEqual(guard(measured.content));
  });
});

/*
 * Q1's size rows (`pdf.bench.ts`, P-PDF `size-variable` and `size-uniform`) through `buildPdf` (B7g): the same 4 blank
 * Letter pages with 250 strokes each from Q1's generator (`generateStrokePage`, one seed per page as
 * `generateNotebook` gives them), as the variable mix (ballpoint 70 %, fountain 30 %) and the uniform mix (fineliner
 * 70 %, highlighter 30 %). Each mix's increment over the blank pages, per stroke (bytes per stroke equal KB per 1,000
 * strokes), within PDF-2's 520 B and 360 B. The bench builds its plan from the stores, this one by hand: the strokes
 * and the increment are the same, the blank pages' bytes are not.
 */

const MIX_PAGES = 4;
const MIX_STROKES = 1000;

/** The 4 blank pages, each with its share of `mix`'s strokes (none without a mix). */
function mixPlan(mix: ToolMix | null): ExportPlan {
  const plan = blankPagePlan([]);
  const page = plan.pages[0];
  if (page === undefined) throw new Error('expected a page');
  return {
    ...plan,
    meta: { title: 'PDF-2 per mix', createdAtMs: CREATED },
    pages: Array.from({ length: MIX_PAGES }, (_, p) => ({
      ...page,
      pageId: `p${String(p + 1)}`,
      strokes: packStrokes(
        mix === null
          ? []
          : generateStrokePage(MIX_STROKES / MIX_PAGES, (BENCH_SEED + p * 7919) >>> 0, mix).map(
              (stroke) => stroke.bytes,
            ),
      ),
    })),
  };
}

interface MixCase {
  readonly name: string;
  readonly mix: ToolMix;
  readonly family: 'variable' | 'uniform';
  /**
   * What this corpus measured per stroke (bytes in the file, and decoded), re-measured on the merged tree: B7g's refit
   * with HF4a's outlines (2026-12-10). The variable mix grew by 8 %, to 19.5 B (about 4 %) under PDF-2's 520 B; the
   * uniform mix shrank by 3 %.
   */
  readonly measured: { readonly bytes: number; readonly content: number };
}

const MIXES: readonly MixCase[] = [
  {
    name: 'variable mix: ballpoint 70 %, fountain 30 %',
    mix: [
      [TOOL.ballpoint, 0.7],
      [TOOL.fountain, 0.3],
    ],
    family: 'variable',
    measured: { bytes: 500.5, content: 1385.2 },
  },
  {
    name: 'uniform mix: fineliner 70 %, highlighter 30 %',
    mix: [
      [TOOL.fineliner, 0.7],
      [TOOL.highlighter, 0.3],
    ],
    family: 'uniform',
    measured: { bytes: 319.2, content: 865.0 },
  },
];

describe('PDF-2 bytes per stroke on Q1’s mixes (B7g)', () => {
  let blank: PageExport;
  beforeAll(async () => {
    blank = await exportPlan(mixPlan(null));
  });

  it.each(MIXES)('$name', { timeout: 60_000 }, async ({ name, mix, family, measured }) => {
    const probe = await exportPlan(mixPlan(mix));
    expect(probe.fills + probe.lines - blank.fills - blank.lines).toBe(MIX_STROKES);
    const bytes = (probe.file - blank.file) / MIX_STROKES;
    const content = (probe.content - blank.content) / MIX_STROKES;
    const budget =
      family === 'variable'
        ? PDF_SIZE_BUDGET.variableStrokeBytes
        : PDF_SIZE_BUDGET.uniformStrokeBytes;
    expect.soft(bytes, `${name}: bytes per stroke within PDF-2`).toBeLessThanOrEqual(budget);
    expect.soft(bytes, `${name}: bytes per stroke`).toBeLessThanOrEqual(guard(measured.bytes));
    expect
      .soft(content, `${name}: decoded content bytes per stroke`)
      .toBeLessThanOrEqual(guard(measured.content));
  });
});
