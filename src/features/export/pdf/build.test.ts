/**
 * The PDF writer (`buildPdf`, B7 item 9, ADR-0005 §3) on hand-made plans, read back with pdf-lib: the same plan gives
 * the same bytes; highlighters sit in one isolated transparency group blended per tone (`/Multiply` α 0.48 on light
 * paper, `/Screen` α 0.42 on dark, light in print); pencil is a solid soft stroke, its grain holes only on request (R9);
 * tape keeps its stored alpha;
 * undecodable strokes and unreadable items are skipped and counted (`D3`); a crop is a clip; what the writer cannot
 * write comes back as `needs`. Source pages: rotation and the visible box.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFStream,
  decodePDFRawStream,
} from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  TAPE_REVEALED_ALPHA,
  TOOL,
  encodeStroke,
  outlineStroke,
  type StrokeData,
  type ToolCode,
} from '@/ink';
import { pencilShadingFixture } from '@/test/ink/fixtures';
import {
  EXPORT_PLAN_VERSION,
  type ExportImageItem,
  type ExportPagePlan,
  type ExportPlan,
  type ExportStrokes,
} from '../protocol';
import { createFontFiles } from '../fontFiles';
import { applyMat, ContentWriter } from './content';
import { buildPdf, EXPORT_PRODUCER, type BuildResult } from './build';
import { quarterTurns, sourcePageMatrix, viewBoxOf } from './sources';
import { writePens } from './strokes';
// region C6
import {
  SHAPE_FILL_ALPHA,
  SHAPE_KIND,
  fillPolygon,
  shapeSamples,
  withFill,
  type ShapeFit,
} from '@/ink';
import { rgbComponents } from './content';
import { exportInk, writeFills } from './strokes';
// endregion C6

/** A 1×1 transparent PNG. */
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

const CREATED = Date.UTC(2026, 11, 8, 12, 0, 0);
const INTER = '@fontsource/inter/files/inter-latin-400-normal.woff2';

function strokeData(
  tool: ToolCode,
  color: string,
  points: readonly (readonly [number, number])[],
  ms: number,
  width = 4,
): StrokeData {
  return {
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
  };
}

const LINE: readonly (readonly [number, number])[] = [
  [40, 60],
  [120, 80],
  [200, 70],
  [280, 90],
];

function packStrokes(records: readonly Uint8Array[]): ExportStrokes {
  const total = records.reduce((n, r) => n + r.length, 0);
  const bytes = new Uint8Array(total);
  const offsets = new Uint32Array(records.length + 1);
  let at = 0;
  records.forEach((record, i) => {
    bytes.set(record, at);
    at += record.length;
    offsets[i + 1] = at;
  });
  return { bytes, offsets };
}

function page(over: Partial<ExportPagePlan> = {}): ExportPagePlan {
  return {
    pageId: 'p1',
    width: 400,
    height: 300,
    tone: 'light',
    surface: '#FFFFFF',
    darkPaperHex: '#222129',
    template: null,
    divider: null,
    customImage: null,
    pdf: null,
    images: [],
    strokes: packStrokes([]),
    texts: [],
    skippedItems: 0,
    ...over,
  };
}

function plan(pages: readonly ExportPagePlan[], over: Partial<ExportPlan> = {}): ExportPlan {
  return {
    v: EXPORT_PLAN_VERSION,
    meta: { title: 'Plan', createdAtMs: CREATED },
    options: { style: 'asShown', includeLines: true },
    pages,
    sources: [],
    images: [],
    fonts: [],
    rasters: [],
    ...over,
  };
}

function done(result: BuildResult): Extract<BuildResult, { type: 'done' }> {
  if (result.type !== 'done') throw new Error(`expected done, got ${result.type}`);
  return result;
}

function streamText(stream: unknown): string {
  if (!(stream instanceof PDFRawStream)) throw new Error('not a raw stream');
  return new TextDecoder('latin1').decode(decodePDFRawStream(stream).decode());
}

interface PageRead {
  readonly content: string;
  readonly resources: PDFDict;
  readonly doc: PDFDocument;
}

async function readPage(pdf: Uint8Array, index = 0): Promise<PageRead> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const node = doc.getPage(index).node;
  const contents = node.Contents();
  const streams: unknown[] = [];
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) streams.push(contents.lookup(i));
  } else if (contents !== undefined) {
    streams.push(contents);
  }
  const resources = node.Resources();
  if (resources === undefined) throw new Error('no resources');
  return { content: streams.map(streamText).join('\n'), resources, doc };
}

function resource(read: PageRead, kind: string, name: string): PDFDict | PDFStream {
  const dict = read.resources.lookup(PDFName.of(kind), PDFDict);
  const value = dict.lookup(PDFName.of(name.replace(/^\//, '')));
  if (value instanceof PDFStream || value instanceof PDFDict) return value;
  throw new Error(`no ${kind} ${name}`);
}

/** The numbers of a PDF array (each entry looked up as a `PDFNumber`, so anything else throws). */
function numbersOf(array: PDFArray): number[] {
  return array.asArray().map((_, i) => array.lookup(i, PDFNumber).asNumber());
}

function extGState(read: PageRead, name: string): { ca: number; blend: string | null } {
  const dict = resource(read, 'ExtGState', name);
  const state = dict instanceof PDFStream ? dict.dict : dict;
  const blend = state.lookup(PDFName.of('BM'));
  return {
    ca: state.lookup(PDFName.of('ca'), PDFNumber).asNumber(),
    blend: blend instanceof PDFName ? blend.asString() : null,
  };
}

/** The highlighter group painted on the page: its ExtGState and its own (decoded) content. */
function highlighterGroup(read: PageRead): { ca: number; blend: string | null; content: string } {
  const match = /(\/\S+) gs\n(\/Hl\S*) Do/.exec(read.content);
  if (match === null) throw new Error('no highlighter group');
  const state = extGState(read, match[1] ?? '');
  const group = resource(read, 'XObject', match[2] ?? '');
  if (!(group instanceof PDFStream)) throw new Error('group is not a stream');
  const g = group.dict.lookup(PDFName.of('Group'), PDFDict);
  expect(g.lookup(PDFName.of('S'))?.toString()).toBe('/Transparency');
  expect(g.lookup(PDFName.of('I'))?.toString()).toBe('true');
  return { ...state, content: streamText(group) };
}

function count(text: string, pattern: RegExp): number {
  return [...text.matchAll(pattern)].length;
}

describe('buildPdf', () => {
  it('gives the same bytes for the same plan, with the plan’s title and dates and no random id', async () => {
    const strokes = packStrokes([
      encodeStroke(strokeData(TOOL.ballpoint, '#1F1A2EFF', LINE, 10)),
      encodeStroke(strokeData(TOOL.highlighter, '#FFE066FF', LINE, 20, 12)),
    ]);
    const make = (): ExportPlan => plan([page({ strokes }), page({ pageId: 'p2', tone: 'dark' })]);
    const a = done(await buildPdf(make()));
    const b = done(await buildPdf(make()));
    expect(a.pdf).toEqual(b.pdf);
    expect(a.skipped).toEqual({ strokes: 0, items: 0 });

    const doc = await PDFDocument.load(a.pdf, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getTitle()).toBe('Plan');
    expect(doc.getProducer()).toBe(EXPORT_PRODUCER);
    expect(doc.getCreator()).toBe(EXPORT_PRODUCER);
    expect(doc.getCreationDate()?.getTime()).toBe(CREATED);
    expect(doc.getModificationDate()?.getTime()).toBe(CREATED);
    expect(doc.context.trailerInfo.ID).toBeUndefined();
  });

  it('reports progress per page written', async () => {
    const progress: [number, number][] = [];
    done(
      await buildPdf(plan([page(), page({ pageId: 'p2' }), page({ pageId: 'p3' })]), (d, t) => {
        progress.push([d, t]);
      }),
    );
    expect(progress).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it('refuses a plan of another version', async () => {
    const bad = { ...plan([page()]), v: 2 } as unknown as ExportPlan;
    await expect(buildPdf(bad)).rejects.toThrow('Unsupported export plan version 2');
  });

  it('paints highlighters in one isolated group: /Multiply α 0.48 on light paper', async () => {
    const strokes = packStrokes([
      encodeStroke(strokeData(TOOL.highlighter, '#FFE066FF', LINE, 10, 12)),
      encodeStroke(strokeData(TOOL.highlighter, '#A8E6CFFF', LINE.slice().reverse(), 20, 12)),
      encodeStroke(strokeData(TOOL.ballpoint, '#1F1A2EFF', LINE, 30)),
    ]);
    const read = await readPage(done(await buildPdf(plan([page({ strokes })]))).pdf);
    const group = highlighterGroup(read);
    expect(group.blend).toBe('/Multiply');
    expect(group.ca).toBeCloseTo(0.48, 3);
    // Both highlighters paint opaque inside the group, as stroked centrelines (LINE's gentle turns stay within the
    // bound, since the centreline follows the engine's smooth centre); the pen draws outside it.
    expect(count(group.content, /^S$/gm)).toBe(2);
    expect(count(group.content, /^f$/gm)).toBe(0);
    expect(group.content).not.toContain(' gs');
    // The page itself fills only the pen stroke (its surface is a `re f` on one line).
    expect(count(read.content, /^f$/gm)).toBe(1);
  });

  it('uses /Screen α 0.42 on dark paper as shown, and /Multiply with light inks in print', async () => {
    const strokes = packStrokes([
      encodeStroke(strokeData(TOOL.highlighter, '#FFE066FF', LINE, 10, 12)),
    ]);
    const dark = page({ tone: 'dark', surface: '#222129', strokes });
    const shown = highlighterGroup(await readPage(done(await buildPdf(plan([dark]))).pdf));
    expect(shown.blend).toBe('/Screen');
    expect(shown.ca).toBeCloseTo(0.42, 3);

    const print = highlighterGroup(
      await readPage(
        done(
          await buildPdf(
            plan([{ ...dark, surface: '#FFFFFF' }], {
              options: { style: 'print', includeLines: true },
            }),
          ),
        ).pdf,
      ),
    );
    expect(print.blend).toBe('/Multiply');
    expect(print.ca).toBeCloseTo(0.48, 3);
    // The stored light-paper ink (#FFE066 → 1 0.878 0.4, a stroke colour for the centreline) is used in print.
    expect(print.content).toMatch(/^1 0\.878 0\.4 (?:rg|RG)$/m);
    expect(shown.content).not.toMatch(/^1 0\.878 0\.4 (?:rg|RG)$/m);
  });

  it('leaves the group out when the page has no highlighter', async () => {
    const strokes = packStrokes([encodeStroke(strokeData(TOOL.fineliner, '#1F1A2EFF', LINE, 10))]);
    const read = await readPage(done(await buildPdf(plan([page({ strokes })]))).pdf);
    expect(read.content).not.toMatch(/\/Hl\S* Do/);
  });

  it('strokes the centrelines of the constant-width pens: round caps and joins, flat caps in the group (B7f)', async () => {
    const straight = Array.from({ length: 41 }, (_, i): [number, number] => [40 + 5 * i, 100]);
    const strokes = packStrokes([
      encodeStroke(strokeData(TOOL.highlighter, '#FFE066FF', straight, 10, 16)),
      encodeStroke(strokeData(TOOL.fineliner, '#1F1A2EFF', straight, 20, 2)),
      encodeStroke(strokeData(TOOL.ballpoint, '#1F1A2EFF', straight, 30, 2)),
    ]);
    const read = await readPage(done(await buildPdf(plan([page({ strokes })]))).pdf);
    // The highlighter: its centreline across the chisel at width 16 with round joins and the default flat caps (no
    // `J`), the engine's centre along its first and last segments to their middles kept whole; one `S` and no fill in
    // the group.
    const group = highlighterGroup(read);
    expect(group.content).toMatch(
      /^16 w\n1 j\n40 100 m\n42\.5 100 l\n237\.5 100 l\n240 100 l\nS$/m,
    );
    expect(count(group.content, /^S$/gm)).toBe(1);
    expect(group.content).not.toMatch(/ J$|^f$/m);
    // The fineliner: its centreline at width 2 with round caps and joins; the ballpoint keeps its filled outline.
    expect(read.content).toMatch(/^2 w\n1 J\n1 j\n40 100 m\n240 100 l\nS$/m);
    expect(count(read.content, /^S$/gm)).toBe(1);
    expect(count(read.content, /^f$/gm)).toBe(1);
  });

  it('writes the pencil as a solid soft stroke by default: its body contours, no grain holes, one nonzero fill (R9)', async () => {
    const pencil = pencilShadingFixture().slice(0, 3);
    const read = await readPage(
      done(await buildPdf(plan([page({ strokes: packStrokes(pencil.map(encodeStroke)) })]))).pdf,
    );
    let contours = 0;
    let body = 0;
    for (const stroke of pencil) {
      const outline = outlineStroke(stroke);
      contours += outline.contours.length;
      body += outline.bodyContours ?? outline.contours.length;
    }
    expect(contours).toBeGreaterThan(body);
    // One subpath per body contour (the holes left out), one nonzero `f` per stroke, never `f*`.
    expect(count(read.content, / m$/gm)).toBe(body);
    expect(count(read.content, /^f$/gm)).toBe(3);
    expect(read.content).not.toContain('f*');
  });

  it('keeps the pencil’s grain holes as an option, and other tools trace the same either way (R9)', () => {
    const pencil = pencilShadingFixture().slice(0, 3);
    const others = [
      strokeData(TOOL.fineliner, '#1F1A2EFF', LINE, 10),
      strokeData(TOOL.tape, '#9373D1FF', LINE, 11, 16),
    ];
    const content = (strokes: readonly StrokeData[], pencilGrain?: boolean): string => {
      const w = new ContentWriter();
      writePens(
        w,
        strokes,
        { tone: 'light', darkPaperHex: '#222129' },
        'asShown',
        { alpha: () => '/A1' },
        pencilGrain === undefined ? {} : { pencilGrain },
      );
      return new TextDecoder().decode(w.bytes());
    };
    let contours = 0;
    let body = 0;
    for (const stroke of pencil) {
      const outline = outlineStroke(stroke);
      contours += outline.contours.length;
      body += outline.bodyContours ?? outline.contours.length;
    }
    expect(count(content(pencil, true), / m$/gm)).toBe(contours);
    expect(count(content(pencil, false), / m$/gm)).toBe(body);
    expect(content(pencil)).toBe(content(pencil, false));
    expect(content(others, true)).toBe(content(others));
  });

  it('keeps a revealed tape strip’s stored alpha and draws covered tape opaque', async () => {
    const strokes = packStrokes([
      encodeStroke(strokeData(TOOL.tape, `#9373D1${TAPE_REVEALED_ALPHA}`, LINE, 10, 16)),
      encodeStroke(strokeData(TOOL.tape, '#9373D1FF', LINE, 20, 16)),
    ]);
    const read = await readPage(done(await buildPdf(plan([page({ strokes })]))).pdf);
    const names = [...read.content.matchAll(/^(\/\S+) gs$/gm)].map((m) => m[1] ?? '');
    const alphas = names.map((name) => extGState(read, name).ca);
    expect(alphas).toEqual([0.302, 1]);
    expect(names.map((name) => extGState(read, name).blend)).toEqual([null, null]);
  });

  it('skips and counts strokes that do not decode, and items whose bytes are missing or unreadable', async () => {
    const good = encodeStroke(strokeData(TOOL.ballpoint, '#1F1A2EFF', LINE, 10));
    const strokes = packStrokes([good, Uint8Array.of(0xff, 0x00, 0x13), good.subarray(0, 9)]);
    const missing: ExportImageItem = {
      sha256: 'f'.repeat(64),
      frame: { x: 10, y: 10, w: 50, h: 50, rot: 0 },
      crop: null,
    };
    const broken: ExportImageItem = { ...missing, sha256: 'b'.repeat(64) };
    const result = done(
      await buildPdf(
        plan([page({ strokes, images: [missing, broken], skippedItems: 2 })], {
          images: [{ sha256: broken.sha256, bytes: Uint8Array.of(1, 2, 3), mime: 'image/png' }],
        }),
      ),
    );
    expect(result.skipped).toEqual({ strokes: 2, items: 4 });
  });

  it('draws an image scaled so its crop fills the frame, clipped to the frame', async () => {
    const sha = 'a'.repeat(64);
    const image: ExportImageItem = {
      sha256: sha,
      frame: { x: 100, y: 50, w: 120, h: 60, rot: 0 },
      crop: { x: 0.25, y: 0.5, w: 0.5, h: 0.25 },
    };
    const read = await readPage(
      done(
        await buildPdf(
          plan([page({ images: [image] })], {
            images: [{ sha256: sha, bytes: PNG, mime: 'image/png' }],
          }),
        ),
      ).pdf,
    );
    // Clip to the frame, then the whole image at frame / crop (240 × 240) from (100 − 60, 50 − 120).
    expect(read.content).toContain('100 50 120 60 re W n');
    expect(read.content).toMatch(/q 240 0 0 -240 40 170 cm \/Im\S* Do Q/);
  });

  it('rotates an image about its frame centre and treats an invalid crop as the whole image', async () => {
    const sha = 'c'.repeat(64);
    const image: ExportImageItem = {
      sha256: sha,
      frame: { x: 100, y: 100, w: 100, h: 50, rot: Math.PI / 2 },
      crop: { x: 0, y: 0, w: 0, h: 1 },
    };
    const read = await readPage(
      done(
        await buildPdf(
          plan([page({ images: [image] })], {
            images: [{ sha256: sha, bytes: PNG, mime: 'image/png' }],
          }),
        ),
      ).pdf,
    );
    expect(read.content).toMatch(/0 1 -1 0 275 -25 cm\n100 100 100 50 re W n/);
    expect(read.content).toMatch(/q 100 0 0 -50 100 150 cm \/Im\S* Do Q/);
  });

  it('answers needs for a run no embedded font covers, and for a source pdf-lib cannot open', async () => {
    const texts = [
      {
        frame: { x: 10, y: 10, w: 200, h: 40, rot: 0 },
        runs: [
          {
            text: 'Hello',
            fontKey: 'inter-400-normal',
            fallbackKey: 'inter-400-normal',
            sizePt: 12,
            color: { rgb: '#1F1A2E', alpha: 1 },
            underline: false,
            strike: false,
            highlight: null,
            link: null,
            markerText: null,
            boxes: [{ x: 0, y: 0, w: 40, h: 14 }],
          },
        ],
      },
    ];
    expect(await buildPdf(plan([page({ texts })]))).toEqual({
      type: 'needs',
      sources: [],
      runs: [{ page: 0, text: 0, run: 0 }],
    });

    const pdf = { hash: 'h1', pageIndex: 0, rotation: 0, x: 0, y: 0, w: 400, h: 300 };
    expect(
      await buildPdf(
        plan([page({ pdf })], {
          sources: [{ hash: 'h1', bytes: Uint8Array.of(1, 2, 3), password: null }],
        }),
      ),
    ).toEqual({ type: 'needs', sources: ['h1'], runs: [] });
  });

  it('counts a source page whose bytes never arrived as a skipped item and prints the page white', async () => {
    const pdf = { hash: 'gone', pageIndex: 0, rotation: 0, x: 0, y: 0, w: 400, h: 300 };
    const result = done(await buildPdf(plan([page({ pdf, surface: '#222129', tone: 'dark' })])));
    expect(result.skipped).toEqual({ strokes: 0, items: 1 });
    const read = await readPage(result.pdf);
    expect(read.content).toContain('1 1 1 rg\n0 0 400 300 re f');
  });

  it('embeds a source page as a vector form XObject, rotated into its region', async () => {
    const source = await PDFDocument.create();
    const one = source.addPage([200, 100]);
    one.drawRectangle({ x: 10, y: 10, width: 50, height: 20 });
    const bytes = new Uint8Array(await source.save());
    const pdf = { hash: 'src', pageIndex: 0, rotation: 90, x: 0, y: 0, w: 100, h: 200 };
    const result = done(
      await buildPdf(
        plan([page({ pdf, width: 100, height: 200 })], {
          sources: [{ hash: 'src', bytes, password: null }],
        }),
      ),
    );
    expect(result.skipped).toEqual({ strokes: 0, items: 0 });
    const read = await readPage(result.pdf);
    const match = /(\/P\S*) Do/.exec(read.content);
    expect(match).not.toBeNull();
    const form = resource(read, 'XObject', match?.[1] ?? '');
    expect(form instanceof PDFStream && form.dict.lookup(PDFName.of('Subtype'))?.toString()).toBe(
      '/Form',
    );
    expect(read.content).not.toMatch(/\/Im\S* Do|\/R\S* Do/);
  });

  it('writes a whole page from its origin, unclipped (C2 leaves whole-notebook pages as they were)', async () => {
    const read = await readPage(done(await buildPdf(plan([page()]))).pdf);
    expect(read.doc.getPage(0).getMediaBox()).toEqual({ x: 0, y: 0, width: 400, height: 300 });
    expect(read.content).toMatch(/^q\n1 0 0 -1 0 300 cm\n1 1 1 rg\n0 0 400 300 re f\n/);
    expect(read.content).not.toContain(' re W n\n1 1 1 rg');
  });

  it('writes a selection page as its crop box: page size, shifted transform, clip, surface, group and links (C2)', async () => {
    const bytes = await createFontFiles().bytes(INTER);
    if (bytes === null) throw new Error('no Inter');
    const strokes = packStrokes([
      encodeStroke(strokeData(TOOL.highlighter, '#FFE066FF', LINE, 10, 12)),
      encodeStroke(strokeData(TOOL.ballpoint, '#1F1A2EFF', LINE, 20)),
    ]);
    const texts = [
      {
        frame: { x: 100, y: 60, w: 100, h: 20, rot: 0 },
        runs: [
          {
            text: 'Link',
            fontKey: INTER,
            fallbackKey: INTER,
            sizePt: 12,
            color: { rgb: '#1F1A2E', alpha: 1 },
            underline: false,
            strike: false,
            highlight: null,
            link: 'https://example.org/',
            markerText: null,
            boxes: [{ x: 0, y: 0, w: 40, h: 14 }],
          },
        ],
      },
    ];
    const crop = { x: 88, y: 48, w: 124, h: 64 };
    const result = done(
      await buildPdf(plan([page({ strokes, texts, crop })], { fonts: [{ key: INTER, bytes }] })),
    );
    expect(result.skipped).toEqual({ strokes: 0, items: 0 });
    const read = await readPage(result.pdf);
    const pdfPage = read.doc.getPage(0);
    expect(read.doc.getPageCount()).toBe(1);
    expect(pdfPage.getMediaBox()).toEqual({ x: 0, y: 0, width: 124, height: 64 });
    // The note's (88, 48) is the page's top-left corner; everything is clipped to the box, the surface fills it.
    expect(read.content).toMatch(
      /^q\n1 0 0 -1 -88 112 cm\n88 48 124 64 re W n\n1 1 1 rg\n88 48 124 64 re f\n/,
    );
    // The highlighter group's bounding box is the crop box in note space.
    const match = /\/\S+ gs\n(\/Hl\S*) Do/.exec(read.content);
    const group = resource(read, 'XObject', match?.[1] ?? '');
    if (!(group instanceof PDFStream)) throw new Error('group is not a stream');
    const bbox = group.dict.lookup(PDFName.of('BBox'), PDFArray);
    expect(numbersOf(bbox)).toEqual([88, 48, 212, 112]);
    // Text stays text (Tj in the embedded face), and the link's rectangle moves with the box:
    // note (100, 60)–(140, 74) → page x 12–52, y 112 − 74 = 38 to 112 − 60 = 52.
    expect(read.content).toMatch(/\bTj\b|\bTJ\b/);
    const annots = pdfPage.node.Annots();
    expect(annots?.size()).toBe(1);
    const link = annots?.lookup(0, PDFDict);
    const rectArray = link?.lookup(PDFName.of('Rect'), PDFArray);
    expect(rectArray === undefined ? null : numbersOf(rectArray)).toEqual([12, 38, 52, 52]);
  });
});

describe('source page placement', () => {
  it('normalises rotations to quarter turns', () => {
    expect([0, 90, 180, 270, 360, -90, 450, 89, 46, 44].map(quarterTurns)).toEqual([
      0, 90, 180, 270, 0, 270, 90, 90, 90, 0,
    ]);
  });

  it.each([
    // [rotation, region, where the form's bottom-left corner (0, 0) and top-right (w, h) land on the y-down page]
    [0, { x: 10, y: 20, w: 200, h: 100 }, [10, 120], [210, 20]],
    [90, { x: 10, y: 20, w: 100, h: 200 }, [10, 20], [110, 220]],
    [180, { x: 10, y: 20, w: 200, h: 100 }, [210, 20], [10, 120]],
    [270, { x: 10, y: 20, w: 100, h: 200 }, [110, 220], [10, 20]],
  ] as const)(
    'draws a 200 × 100 pt page rotated %i° clockwise into its region',
    (rotation, place, origin, far) => {
      const m = sourcePageMatrix(200, 100, rotation, place);
      const a = applyMat(m, 0, 0);
      const b = applyMat(m, 200, 100);
      expect(a[0]).toBeCloseTo(origin[0], 6);
      expect(a[1]).toBeCloseTo(origin[1], 6);
      expect(b[0]).toBeCloseTo(far[0], 6);
      expect(b[1]).toBeCloseTo(far[1], 6);
    },
  );

  it('reads the visible box as CropBox ∩ MediaBox, falling back to the MediaBox', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.setCropBox(50, 60, 400, 500);
    expect(viewBoxOf(page)).toEqual({ left: 50, bottom: 60, right: 450, top: 560 });
    page.setCropBox(700, 900, 10, 10);
    expect(viewBoxOf(page)).toEqual({ left: 0, bottom: 0, right: 600, top: 800 });
    page.setCropBox(-100, -100, 1000, 1000);
    expect(viewBoxOf(page)).toEqual({ left: 0, bottom: 0, right: 600, top: 800 });
  });
});

// region C6
describe('shape fills (C6 item 3, B7)', () => {
  const RECT: ShapeFit = { kind: SHAPE_KIND.rectangle, params: [150, 120, 120, 80, 0] };
  const TRI: ShapeFit = { kind: SHAPE_KIND.triangle, params: [170, 100, 300, 110, 220, 220] };

  /** A snapped shape stroke sampled from `fit` as the shape tools write it, with the fill bit when `filled`. */
  function shapeStroke(
    tool: ToolCode,
    color: string,
    fit: ShapeFit,
    filled: boolean,
    ms: number,
  ): StrokeData {
    const p = fit.params;
    const raw = strokeData(
      tool,
      color,
      [
        [p[0] ?? 0, p[1] ?? 0],
        [p[2] ?? 0, p[3] ?? 0],
      ],
      ms,
      3,
    );
    const s = shapeSamples(fit, raw);
    if (s === null) throw new Error('no shape samples');
    return filled ? { ...s, style: withFill(s.style, true) } : s;
  }

  /** `writeFills` into a fresh writer, recording each ExtGState it asks for. */
  function fills(
    strokes: readonly StrokeData[],
    over: Partial<ExportPagePlan>,
    style: 'asShown' | 'print',
  ) {
    const w = new ContentWriter();
    const asked: (readonly ['Multiply' | 'Screen', number])[] = [];
    writeFills(w, strokes, page(over), style, {
      blend: (mode, alpha) => {
        asked.push([mode, alpha]);
        return `/F${String(asked.length)}`;
      },
    });
    return { lines: new TextDecoder().decode(w.bytes()).split('\n'), asked };
  }

  it('writes each fill as its own path and f in z order, through a blend ExtGState at 0.18 × the ink alpha', () => {
    const red = shapeStroke(TOOL.ballpoint, '#E5484DFF', RECT, true, 1);
    const open = shapeStroke(TOOL.ballpoint, '#191820FF', RECT, false, 2);
    const blue = shapeStroke(TOOL.fineliner, '#3B82F680', TRI, true, 3);
    // The fill bit on freehand ink or a highlighter shape draws nothing.
    const freehand = { ...strokeData(TOOL.ballpoint, '#191820FF', LINE, 4) };
    const freehandFilled = { ...freehand, style: withFill(freehand.style, true) };
    const marker = shapeStroke(TOOL.highlighter, '#FFE066FF', RECT, true, 5);
    const { lines, asked } = fills([red, open, blue, freehandFilled, marker], {}, 'asShown');

    expect(lines[0]).toBe('q');
    expect(lines.at(-1)).toBe('Q');
    expect(lines.filter((l) => l === 'f')).toHaveLength(2);
    // Light paper: /Multiply, one ExtGState request per fill, so overlapping fills stack.
    expect(asked).toHaveLength(2);
    expect(asked[0]?.[0]).toBe('Multiply');
    expect(asked[0]?.[1]).toBeCloseTo(SHAPE_FILL_ALPHA, 9);
    expect(asked[1]?.[0]).toBe('Multiply');
    expect(asked[1]?.[1]).toBeCloseTo((SHAPE_FILL_ALPHA * 0x80) / 255, 9);
    // Red first (z order), each polygon as fillPolygon gives it: one m, then l per vertex, then h and f.
    const at = (from: number, text: string): number => lines.indexOf(text, from);
    const redStart = at(0, '/F1 gs');
    const blueStart = at(0, '/F2 gs');
    expect(redStart).toBeGreaterThan(0);
    expect(blueStart).toBeGreaterThan(redStart);
    expect(lines[redStart + 1]).toBe(
      `${rgbComponents(exportInk(red, 'light', '#222129', 'asShown').rgb)} rg`,
    );
    expect(lines[blueStart + 1]).toBe(
      `${rgbComponents(exportInk(blue, 'light', '#222129', 'asShown').rgb)} rg`,
    );
    for (const [start, stroke] of [
      [redStart, red],
      [blueStart, blue],
    ] as const) {
      const poly = fillPolygon(stroke);
      if (poly === null) throw new Error('expected a fill polygon');
      const path = lines.slice(start + 2, start + 2 + poly.length);
      expect(path.filter((l) => l.endsWith(' m'))).toHaveLength(1);
      expect(path.filter((l) => l.endsWith(' l'))).toHaveLength(poly.length - 1);
      expect(lines[start + 2 + poly.length]).toBe('h');
      expect(lines[start + 3 + poly.length]).toBe('f');
    }
  });

  it('writes nothing for a page without a fill', () => {
    const open = shapeStroke(TOOL.ballpoint, '#191820FF', RECT, false, 1);
    const w = new ContentWriter();
    writeFills(w, [open], page(), 'asShown', { blend: () => '/F1' });
    expect(w.length).toBe(0);
  });

  it('fills with /Screen on dark paper as shown and with /Multiply in light inks in print', () => {
    const ink = shapeStroke(TOOL.ballpoint, '#191820FF', RECT, true, 1);
    const shown = fills([ink], { tone: 'dark', surface: '#222129' }, 'asShown');
    const print = fills([ink], { tone: 'dark', surface: '#222129' }, 'print');
    expect(shown.asked.map(([mode]) => mode)).toEqual(['Screen']);
    expect(print.asked.map(([mode]) => mode)).toEqual(['Multiply']);
    const rg = (lines: readonly string[]): string | undefined =>
      lines.find((l) => l.endsWith(' rg'));
    expect(rg(shown.lines)).toBe(
      `${rgbComponents(exportInk(ink, 'dark', '#222129', 'asShown').rgb)} rg`,
    );
    expect(rg(print.lines)).toBe(
      `${rgbComponents(exportInk(ink, 'dark', '#222129', 'print').rgb)} rg`,
    );
    expect(rg(shown.lines)).not.toBe(rg(print.lines));
  });

  it('paints the fills after the page background and before the highlighter group and the pens', async () => {
    const red = shapeStroke(TOOL.ballpoint, '#E5484DFF', RECT, true, 1);
    const strokes = packStrokes([
      encodeStroke(red),
      encodeStroke(strokeData(TOOL.highlighter, '#FFE066FF', LINE, 2, 12)),
      encodeStroke(strokeData(TOOL.ballpoint, '#191820FF', LINE, 3)),
    ]);
    const read = await readPage(done(await buildPdf(plan([page({ strokes })]))).pdf);
    const fill = /(\/\S+) gs\n[\d. ]+ rg\n[\d.-]+ [\d.-]+ m\n/.exec(read.content);
    if (fill === null) throw new Error('no fill');
    const state = extGState(read, fill[1] ?? '');
    expect(state.blend).toBe('/Multiply');
    expect(state.ca).toBeCloseTo(SHAPE_FILL_ALPHA, 3);
    const group = /\/Hl\S* Do/.exec(read.content);
    expect(group).not.toBeNull();
    expect(fill.index).toBeLessThan(group?.index ?? -1);
    expect(fill.index).toBeGreaterThan(read.content.indexOf(' re f'));
    expect(count(read.content, /\nh\nf\n/g)).toBeGreaterThanOrEqual(1);
  });
});
// endregion C6
