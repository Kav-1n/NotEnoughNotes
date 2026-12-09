/**
 * Q1 benchmark fixtures (docs/task-specs/Q1.md §3). Pure and seeded: the same seed gives the same strokes, text and PDF
 * bytes on every run, and nothing is read from disk (0 binary files committed). The Vitest benches, `scripts/bench.test.ts`
 * and the `@perf` Playwright spec share them; pair them with B1p's `pencilShadingFixture()` (`../ink/fixtures`) and
 * B3s's `transformMeasureFixture(1000)` (`@/engine/selection/transform`).
 *
 * Every generator takes a size so the smoke test can run it at N = 5; the named wrappers give the spec's sizes.
 */
import { PDFDocument, PDFName, StandardFonts } from '@cantoo/pdf-lib';
// eslint-disable-next-line nen/import-boundaries -- a Q1 Vitest benchmark fixture (`vitest bench` only), never shipped
import type { PageTextInput } from '@/features/search/types';
import { encodeStroke } from '@/ink/codec';
import { INK_ALGORITHM_VERSION } from '@/ink/outline';
import { TOOL, type StrokeData, type ToolCode } from '@/ink/types';
import { BENCH_SEED, mulberry32 } from './rows';

export { BENCH_SEED, mulberry32 };

/** US Letter in pt, the app's default page size. */
export const BENCH_PAGE = Object.freeze({ w: 612, h: 792 });

/** One encoded stroke as a page document stores it (`strokes` map key → v1 record). */
export interface EncodedStroke {
  readonly id: string;
  readonly tool: ToolCode;
  readonly bytes: Uint8Array;
}

/** A tool mix: tools and their shares (summing to 1). */
export type ToolMix = readonly (readonly [ToolCode, number])[];

/** Share of each tool on the generated page, in this order (sums to 1). */
export const TOOL_MIX: ToolMix = [
  [TOOL.ballpoint, 0.4],
  [TOOL.fountain, 0.15],
  [TOOL.fineliner, 0.1],
  [TOOL.pencil, 0.2],
  [TOOL.highlighter, 0.1],
  [TOOL.tape, 0.05],
];

const CREATED_MS = 1_765_000_000_000;
/** 240 Hz Pencil sampling. */
const DT_MS = 1000 / 240;
const LINE_GAP = 24;
const MARGIN = 36;

function pickTool(r: number, mix: ToolMix): ToolCode {
  let acc = 0;
  for (const [tool, share] of mix) {
    acc += share;
    if (r < acc) return tool;
  }
  return TOOL.ballpoint;
}

const COLORS = ['#191820FF', '#2F4C9AFF', '#9373D1FF', '#B5333BFF', '#1E7A4AFF'] as const;
const HIGHLIGHTS = ['#F5D90A66', '#7FD6A866', '#BCA5F266'] as const;

function pick<T>(list: readonly T[], r: number): T {
  const item = list[Math.min(list.length - 1, Math.floor(r * list.length))];
  if (item === undefined) throw new Error('pick from an empty list');
  return item;
}

interface StrokeBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * A word-like loop (writing tools), a long shading or sketch line (pencil) or a straight band (highlighter, tape) inside
 * `box`, with 240 Hz timestamps, measured pressure and, for the pencil, tilt.
 */
function strokeIn(tool: ToolCode, box: StrokeBox, random: () => number, index: number): StrokeData {
  const writing = tool === TOOL.ballpoint || tool === TOOL.fountain || tool === TOOL.fineliner;
  const band = tool === TOOL.highlighter || tool === TOOL.tape;
  const n = band
    ? 12 + Math.floor(random() * 30)
    : writing
      ? 20 + Math.floor(random() * 70)
      : 30 + Math.floor(random() * 120);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const t = new Float64Array(n);
  const pressure = new Float64Array(n);
  const phase = random() * Math.PI * 2;
  const loops = 2 + random() * 5;
  const wobble = 0.5 + random();
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : i / (n - 1);
    const a = phase + u * loops * Math.PI * 2;
    if (writing) {
      x[i] = box.x + u * box.w + (box.h / 4) * Math.cos(a);
      y[i] = box.y + box.h / 2 + (box.h / 2) * Math.sin(a) * (0.6 + 0.4 * Math.sin(a * 0.37));
    } else if (band) {
      x[i] = box.x + u * box.w;
      y[i] = box.y + box.h / 2 + wobble * Math.sin(a * 0.25);
    } else {
      x[i] = box.x + u * box.w;
      y[i] = box.y + u * box.h + 2 * Math.sin(a * 0.5);
    }
    t[i] = i * DT_MS;
    pressure[i] = 0.3 + 0.45 * Math.abs(Math.sin(a * 0.5 + index));
  }
  const width =
    tool === TOOL.highlighter
      ? 12 + random() * 6
      : tool === TOOL.tape
        ? 14 + random() * 6
        : tool === TOOL.pencil
          ? 2 + random() * 6
          : 1.5 + random() * 2;
  const color = tool === TOOL.highlighter ? pick(HIGHLIGHTS, random()) : pick(COLORS, random());
  const pencil = tool === TOOL.pencil;
  const altitude = pencil ? new Float64Array(n).fill(Math.PI / 4 + random() * 0.6) : undefined;
  const azimuth = pencil ? new Float64Array(n).fill(random() * Math.PI * 2) : undefined;
  return {
    tool,
    style: { color, width, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    algorithmVersion: INK_ALGORITHM_VERSION,
    createdAt: { ms: CREATED_MS + index, counter: 0 },
    pressureMode: 'measured',
    samples:
      altitude === undefined || azimuth === undefined
        ? { x, y, t, pressure }
        : { x, y, t, pressure, altitude, azimuth },
  };
}

/** The box of stroke `i`: words along ruled lines, pencil strokes anywhere, bands over a line of writing. */
function boxFor(tool: ToolCode, random: () => number): StrokeBox {
  const lines = Math.floor((BENCH_PAGE.h - 2 * MARGIN) / LINE_GAP);
  const line = Math.floor(random() * lines);
  const baseY = MARGIN + line * LINE_GAP;
  const usable = BENCH_PAGE.w - 2 * MARGIN;
  if (tool === TOOL.highlighter || tool === TOOL.tape) {
    const w = 60 + random() * 240;
    return { x: MARGIN + random() * (usable - w), y: baseY, w, h: 4 };
  }
  if (tool === TOOL.pencil) {
    const w = 20 + random() * 180;
    const h = 4 + random() * 60;
    return {
      x: MARGIN + random() * (usable - w),
      y: MARGIN + random() * (BENCH_PAGE.h - 2 * MARGIN - h),
      w,
      h,
    };
  }
  const w = 8 + random() * 52;
  const h = 6 + random() * 14;
  return { x: MARGIN + random() * (usable - w), y: baseY + (LINE_GAP - h) / 2, w, h };
}

/** `count` decoded strokes of `mix` (the `TOOL_MIX` by default) on one Letter page (`generateStrokePage`'s data). */
export function generateStrokeData(
  count: number,
  seed = BENCH_SEED,
  mix: ToolMix = TOOL_MIX,
): StrokeData[] {
  const random = mulberry32(seed);
  const out: StrokeData[] = [];
  for (let i = 0; i < count; i++) {
    const tool = pickTool(random(), mix);
    out.push(strokeIn(tool, boxFor(tool, random), random, i));
  }
  return out;
}

/** `count` strokes of `mix` (the `TOOL_MIX` by default), encoded as v1 records with stable ids (`s0`, `s1`, …). */
export function generateStrokePage(
  count: number,
  seed = BENCH_SEED,
  mix: ToolMix = TOOL_MIX,
): EncodedStroke[] {
  return generateStrokeData(count, seed, mix).map((stroke, i) => ({
    id: `s${String(i)}`,
    tool: stroke.tool,
    bytes: encodeStroke(stroke),
  }));
}

/** The P-PAN page: 3,000 encoded v1 strokes across ballpoint, fountain, fineliner, pencil, highlighter and tape. */
export function generate3000StrokePage(seed = BENCH_SEED): EncodedStroke[] {
  return generateStrokePage(3000, seed);
}

/** A generated notebook: the `nb:` document's title and its pages' (`pg:` documents') strokes, in page order. */
export interface BenchNotebook {
  readonly title: string;
  readonly pages: readonly { readonly index: number; readonly strokes: readonly EncodedStroke[] }[];
}

/** `pages` pages of `strokesPerPage` strokes each; every page has its own seed so pages differ. */
export function generateNotebook(
  pages: number,
  strokesPerPage: number,
  seed = BENCH_SEED,
  mix: ToolMix = TOOL_MIX,
): BenchNotebook {
  const list: BenchNotebook['pages'][number][] = [];
  for (let p = 0; p < pages; p++) {
    list.push({
      index: p,
      strokes: generateStrokePage(strokesPerPage, (seed + p * 7919) >>> 0, mix),
    });
  }
  return { title: `Bench notebook ${String(pages)} pages`, pages: list };
}

/** The P-OPEN notebook: 100 pages of 50 strokes. */
export function generate100PageNotebook(seed = BENCH_SEED): BenchNotebook {
  return generateNotebook(100, 50, seed);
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
] as const;

/** A search corpus in B10's shapes: notebooks of 100 pages, and keystroke queries typed key by key. */
export interface BenchSearchCorpus {
  readonly words: readonly string[];
  readonly notebooks: readonly {
    readonly id: string;
    readonly title: string;
    readonly tags: readonly string[];
    readonly pages: readonly PageTextInput[];
  }[];
  readonly pageCount: number;
  readonly chars: number;
  /** Every prefix of 30 words over the frequency ranks, then 10 two-word queries, as the Library field sends them. */
  readonly keystrokes: readonly string[];
}

/** Word ranks drawn with a Zipf (s = 1) distribution, the shape of natural-language word frequencies. */
function zipf(size: number, random: () => number): () => number {
  const cumulative: number[] = [];
  let total = 0;
  for (let rank = 1; rank <= size; rank++) {
    total += 1 / rank;
    cumulative.push(total);
  }
  return () => {
    const target = random() * total;
    let lo = 0;
    let hi = cumulative.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((cumulative[mid] ?? 0) < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
}

/**
 * `pages` pages in notebooks of 100: every page about 100 typed words (title and body), a third also 60 recognised
 * handwriting words, a tenth also 250 words of PDF text (B10's `core.bench.ts` shape, seeded with `seed`).
 */
export function generateSearchCorpus(pages: number, seed = BENCH_SEED): BenchSearchCorpus {
  const random = mulberry32(seed);
  const vocabulary = new Set<string>();
  const vocabularySize = Math.min(6000, Math.max(50, pages * 30));
  while (vocabulary.size < vocabularySize) {
    const n = 2 + Math.floor(random() * 3);
    let word = '';
    for (let i = 0; i < n; i++) word += pick(SYLLABLES, random());
    vocabulary.add(word);
  }
  const words = [...vocabulary];
  const rank = zipf(words.length, random);
  const text = (n: number): string => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) out.push(words[rank()] ?? '');
    return out.join(' ');
  };
  const notebooks: BenchSearchCorpus['notebooks'][number][] = [];
  let chars = 0;
  for (let nb = 0; nb * 100 < pages; nb++) {
    const list: PageTextInput[] = [];
    for (let p = 0; p < 100 && nb * 100 + p < pages; p++) {
      const page: PageTextInput = {
        pageId: `nb${String(nb)}-p${String(p)}`,
        typed: text(80 + Math.floor(random() * 40)),
        hwr: random() < 1 / 3 ? text(60) : '',
        pdf: random() < 0.1 ? text(250) : '',
      };
      chars += page.typed.length + page.hwr.length + page.pdf.length;
      list.push(page);
    }
    notebooks.push({
      id: `nb${String(nb)}`,
      title: text(2 + Math.floor(random() * 3)),
      tags: random() < 0.5 ? [`#${words[rank()] ?? ''}`] : [],
      pages: list,
    });
  }
  const queries = mulberry32((seed ^ 0x2a) >>> 0);
  const keystrokes: string[] = [];
  const word = (): string =>
    words[Math.floor(queries() ** 2 * Math.min(2000, words.length))] ?? 'kalo';
  for (let i = 0; i < 30; i++) {
    const w = word();
    for (let n = 1; n <= w.length; n++) keystrokes.push(w.slice(0, n));
  }
  for (let i = 0; i < 10; i++) {
    const phrase = `${word()} ${word()}`;
    for (let n = 1; n <= phrase.length; n++) {
      if (phrase[n - 1] !== ' ') keystrokes.push(phrase.slice(0, n));
    }
  }
  return { words, notebooks, pageCount: pages, chars, keystrokes };
}

/** The P-SRCH corpus: 10,000 pages. */
export function generate10000PageSearchCorpus(seed = BENCH_SEED): BenchSearchCorpus {
  return generateSearchCorpus(10_000, seed);
}

/**
 * A valid `pageCount`-page Letter PDF of vector rules, a heading, a few text lines and a box per page (Helvetica, never
 * embedded), built in memory with B7's PDF writer, `@cantoo/pdf-lib` (R6). The rules are one Flate content stream that
 * every page shares; each page adds its own small stream of text and a box, written as PDF operators (pdf-lib's
 * `drawText` layout per page would cost about 1 ms a page). `updateMetadata: false` keeps the bytes free of dates, so a
 * seed always gives the same file. B7's 100-page import (P-PDF) and 500-page scroll (P-MEM) use 100 and 500.
 */
export async function generateSyntheticPdf(
  pageCount: number,
  seed = BENCH_SEED,
): Promise<Uint8Array> {
  const random = mulberry32(seed);
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontName = PDFName.of('F1');
  const rules = ['q', '0.74 0.65 0.95 RG', '0.5 w'];
  for (let y = BENCH_PAGE.h - 96; y > MARGIN; y -= LINE_GAP) {
    rules.push(
      `${String(MARGIN)} ${String(y)} m ${String(BENCH_PAGE.w - MARGIN)} ${String(y)} l S`,
    );
  }
  rules.push('Q');
  const rulesRef = doc.context.register(doc.context.flateStream(rules.join('\n')));
  const fixed = (v: number): string => v.toFixed(2);
  for (let p = 0; p < pageCount; p++) {
    const page = doc.addPage([BENCH_PAGE.w, BENCH_PAGE.h]);
    const ops = ['BT', '0.1 0.09 0.13 rg', '/F1 18 Tf'];
    ops.push(
      `1 0 0 1 ${String(MARGIN)} ${String(BENCH_PAGE.h - 64)} Tm (Section ${String(p + 1)}) Tj`,
      '/F1 11 Tf',
    );
    const lines = 3 + Math.floor(random() * 4);
    for (let l = 0; l < lines; l++) {
      const y = BENCH_PAGE.h - 96 - (l + 1) * LINE_GAP + 6;
      ops.push(
        `1 0 0 1 ${String(MARGIN)} ${String(y)} Tm ` +
          `(Line ${String(l + 1)} of page ${String(p + 1)}: ${random().toFixed(6)}) Tj`,
      );
    }
    ops.push('ET', 'q 0.1 0.09 0.13 RG 1 w');
    ops.push(
      `${fixed(MARGIN + random() * 300)} ${fixed(MARGIN + random() * 200)} ` +
        `${fixed(60 + random() * 120)} ${fixed(40 + random() * 80)} re S Q`,
    );
    page.node.addContentStream(rulesRef);
    page.node.addContentStream(doc.context.register(doc.context.stream(ops.join('\n'))));
    page.node.setFontDictionary(fontName, font.ref);
  }
  return doc.save({ useObjectStreams: true });
}
