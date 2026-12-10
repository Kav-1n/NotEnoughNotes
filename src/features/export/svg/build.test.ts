/**
 * The SVG writer (`buildSvg`, C2 deliverable 4) on hand-made plans, one test per content rule: the viewBox and size
 * are the crop box (selection bounds plus 12 pt) in pt; the paper surface, then the background only as the plan carries
 * it (source page raster, custom image or template lines, culled to the box) and the divider; cropped and rotated
 * images clipped to their frames; highlighters in one isolated group blended per tone (multiply α 0.48 light, screen
 * α 0.42 dark, light in print); pens as the PDF's own paths (`strokePaint`: centrelines and outlines, pencil without
 * grain holes, R9) in INK-4 colours; tape with its stored alpha; typed text in its embedded WOFF faces with split boxes,
 * markers, decorations and safe links only; and `needs` for what only the main thread can draw.
 */
import { describe, expect, it } from 'vitest';
import {
  SHAPE_KIND,
  TAPE_REVEALED_ALPHA,
  TOOL,
  encodeStroke,
  shapeSamples,
  type StrokeData,
  type ToolCode,
} from '@/ink';
import { pencilShadingFixture } from '@/test/ink/fixtures';
import { createFontFiles } from '../fontFiles';
import { num } from '../pdf/content';
import { exportInk, strokePaint } from '../pdf/strokes';
import {
  EXPORT_PLAN_VERSION,
  TEMPLATE_OP,
  cropBox,
  runRasterKey,
  sourceRasterKey,
  type ExportFontBytes,
  type ExportImageItem,
  type ExportPagePlan,
  type ExportPlan,
  type ExportStrokes,
  type ExportTemplateOps,
  type ExportTextItem,
  type ExportTextRun,
} from '../protocol';
import { buildSvg, type SvgBuildResult } from './build';
import { base64, dataUri, escapeXml } from './escape';
import { svgPathData } from './paths';
// region C6
import {
  SHAPE_FILL_ALPHA,
  fillPolygon,
  withFill,
  withLineStyle,
  type LineStyle,
  type ShapeFit,
} from '@/ink';
// endregion C6

/** A 1×1 transparent PNG. */
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);
const PNG_URI = `data:image/png;base64,${base64(PNG)}`;

const INTER = '@fontsource/inter/files/inter-latin-400-normal.woff2';
const MONO = '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2';
const fontFiles = createFontFiles();

async function font(key: string): Promise<ExportFontBytes> {
  const bytes = await fontFiles.bytes(key);
  if (bytes === null) throw new Error(`no font ${key}`);
  return { key, bytes };
}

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
const STRAIGHT = Array.from({ length: 41 }, (_, i): [number, number] => [40 + 5 * i, 100]);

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

/** The selection box of most tests: bounds 100,60 100×40 grown by the 12 pt margin. */
const CROP = cropBox({ x: 100, y: 60, w: 100, h: 40 }, { w: 400, h: 300 });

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
    crop: CROP,
    ...over,
  };
}

function plan(pages: readonly ExportPagePlan[], over: Partial<ExportPlan> = {}): ExportPlan {
  return {
    v: EXPORT_PLAN_VERSION,
    meta: { title: 'Plan', createdAtMs: Date.UTC(2026, 11, 9, 12) },
    options: { style: 'asShown', includeLines: false },
    pages,
    sources: [],
    images: [],
    fonts: [],
    rasters: [],
    ...over,
  };
}

function done(result: SvgBuildResult): Extract<SvgBuildResult, { type: 'done' }> {
  if (result.type !== 'done') throw new Error(`expected done, got ${result.type}`);
  return result;
}

async function svgOf(p: ExportPlan): Promise<string> {
  return new TextDecoder().decode(done(await buildSvg(p)).svg);
}

/** The document's body: everything inside the crop group. */
function bodyOf(svg: string): string {
  const start = svg.indexOf('<g clip-path="url(#nen-crop)">');
  return svg.slice(start + '<g clip-path="url(#nen-crop)">'.length, svg.lastIndexOf('</g></svg>'));
}

function count(text: string, pattern: RegExp): number {
  return [...text.matchAll(pattern)].length;
}

function run(over: Partial<ExportTextRun> = {}): ExportTextRun {
  return {
    text: 'Hello world',
    fontKey: INTER,
    fallbackKey: INTER,
    sizePt: 12,
    color: { rgb: '#1F1A2E', alpha: 1 },
    underline: false,
    strike: false,
    highlight: null,
    link: null,
    markerText: null,
    boxes: [{ x: 0, y: 0, w: 200, h: 16 }],
    ...over,
  };
}

function textItem(runs: readonly ExportTextRun[]): ExportTextItem {
  return { frame: { x: 100, y: 60, w: 200, h: 40, rot: 0 }, runs };
}

/** The text content of every `<text>` element, unescaped. */
function texts(svg: string): string[] {
  return [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) =>
    (m[1] ?? '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&'),
  );
}

describe('cropBox (C2 deliverable 3)', () => {
  it('grows the selection bounds by 12 pt on every side, rounded to 0.1 pt', () => {
    expect(CROP).toEqual({ x: 88, y: 48, w: 124, h: 64 });
    expect(cropBox({ x: 100.04, y: 60.06, w: 10.01, h: 0 }, { w: 400, h: 300 })).toEqual({
      x: 88,
      y: 48.1,
      w: 34,
      h: 24,
    });
    expect(cropBox({ x: 10, y: 10, w: 10, h: 10 }, { w: 400, h: 300 }, 0)).toEqual({
      x: 10,
      y: 10,
      w: 10,
      h: 10,
    });
  });

  it('clamps to the page, and keeps the grown box for a selection wholly off the page', () => {
    expect(cropBox({ x: 4, y: 290, w: 50, h: 8 }, { w: 400, h: 300 })).toEqual({
      x: 0,
      y: 278,
      w: 66,
      h: 22,
    });
    expect(cropBox({ x: 500, y: 400, w: 20, h: 20 }, { w: 400, h: 300 })).toEqual({
      x: 488,
      y: 388,
      w: 44,
      h: 44,
    });
    // Never thinner than 1 pt, so the file always has a size.
    expect(cropBox({ x: 0, y: 0, w: 0, h: 0 }, { w: 400, h: 300 }, 0)).toMatchObject({
      w: 1,
      h: 1,
    });
  });
});

describe('buildSvg', () => {
  it('sizes the document to the crop box in pt and clips everything to it (rule 9)', async () => {
    const svg = await svgOf(plan([page()]));
    expect(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg ')).toBe(true);
    expect(svg).toContain(
      '<svg xmlns="http://www.w3.org/2000/svg" width="124pt" height="64pt" viewBox="88 48 124 64" fill="none">',
    );
    expect(svg).toContain(
      '<clipPath id="nen-crop"><rect x="88" y="48" width="124" height="64"/></clipPath>',
    );
    expect(svg).toContain('<g clip-path="url(#nen-crop)">');
    // A page without a crop is the whole page.
    const whole = await svgOf(plan([page({ crop: null })]));
    expect(whole).toContain('width="400pt" height="300pt" viewBox="0 0 400 300"');
  });

  it('gives the same bytes for the same plan and reports one step of progress', async () => {
    const strokes = packStrokes([encodeStroke(strokeData(TOOL.ballpoint, '#1F1A2EFF', LINE, 10))]);
    const progress: [number, number][] = [];
    const a = done(
      await buildSvg(plan([page({ strokes })]), (d, t) => {
        progress.push([d, t]);
      }),
    );
    const b = done(await buildSvg(plan([page({ strokes })])));
    expect(a.svg).toEqual(b.svg);
    expect(progress).toEqual([[1, 1]]);
  });

  it('refuses a plan of another version and any plan that is not one page', async () => {
    const bad = { ...plan([page()]), v: 2 } as unknown as ExportPlan;
    await expect(buildSvg(bad)).rejects.toThrow('Unsupported export plan version 2');
    await expect(buildSvg(plan([]))).rejects.toThrow('An SVG export holds one page');
    await expect(buildSvg(plan([page(), page({ pageId: 'p2' })]))).rejects.toThrow(
      'An SVG export holds one page',
    );
  });

  it('paints the paper surface over the box first, in the plan’s colour (rule 1)', async () => {
    const light = bodyOf(await svgOf(plan([page()])));
    expect(light.startsWith('<rect x="88" y="48" width="124" height="64" fill="#FFFFFF"/>')).toBe(
      true,
    );
    const dark = bodyOf(await svgOf(plan([page({ tone: 'dark', surface: '#222129' })])));
    expect(dark.startsWith('<rect x="88" y="48" width="124" height="64" fill="#222129"/>')).toBe(
      true,
    );
    // Nothing but the surface when the plan has no background (paper lines off).
    expect(light).toBe('<rect x="88" y="48" width="124" height="64" fill="#FFFFFF"/>');
  });

  it('writes the template records that reach the box, then the divider (rule 1)', async () => {
    const template: ExportTemplateOps = {
      colors: ['#D9D4E8'],
      ops: Float64Array.from([
        ...[TEMPLATE_OP.line, 0, 1, 0, 60, 400, 60, 0.5],
        ...[TEMPLATE_OP.line, 0, 1, 0, 200, 400, 200, 0.5],
        ...[TEMPLATE_OP.rect, 0, 0.5, 100, 50, 20, 10],
        ...[TEMPLATE_OP.circle, 0, 1, 150, 80, 1.5],
        ...[TEMPLATE_OP.circle, 0, 1, 300, 250, 1.5],
        ...[TEMPLATE_OP.dashLine, 0, 1, 90, 100, 200, 100, 1, 4, 2],
        ...[TEMPLATE_OP.strokeRect, 0, 1, 95, 55, 50, 30, 0.75],
      ]),
    };
    const divider: ExportTemplateOps = {
      colors: ['#9373D1'],
      ops: Float64Array.from([TEMPLATE_OP.line, 0, 1, 200, 0, 200, 300, 1]),
    };
    const body = bodyOf(await svgOf(plan([page({ template, divider })])));
    expect(body).toBe(
      '<rect x="88" y="48" width="124" height="64" fill="#FFFFFF"/>' +
        '<line x1="0" y1="60" x2="400" y2="60" stroke="#D9D4E8" stroke-width="0.5"/>' +
        '<rect x="100" y="50" width="20" height="10" fill="#D9D4E8" fill-opacity="0.5"/>' +
        '<circle cx="150" cy="80" r="1.5" fill="#D9D4E8"/>' +
        '<line x1="90" y1="100" x2="200" y2="100" stroke="#D9D4E8" stroke-width="1" stroke-dasharray="4 2"/>' +
        '<rect x="95" y="55" width="50" height="30" stroke="#D9D4E8" stroke-width="0.75"/>' +
        '<line x1="200" y1="0" x2="200" y2="300" stroke="#9373D1" stroke-width="1"/>',
    );
  });

  it('puts a source PDF page under the selection as its white page and raster, or asks for the raster (rule 1)', async () => {
    const pdf = { hash: 'h1', pageIndex: 0, rotation: 0, x: 0, y: 0, w: 400, h: 300 };
    const sources = [{ hash: 'h1', bytes: Uint8Array.of(1, 2, 3), password: null }];
    expect(await buildSvg(plan([page({ pdf })], { sources }))).toEqual({
      type: 'needs',
      sources: ['h1'],
      runs: [],
    });
    const raster = { key: sourceRasterKey('h1', 0, 0), png: PNG, widthPx: 1, heightPx: 1 };
    const body = bodyOf(
      await svgOf(
        plan([page({ pdf, tone: 'dark', surface: '#222129' })], { sources, rasters: [raster] }),
      ),
    );
    expect(body).toBe(
      '<rect x="88" y="48" width="124" height="64" fill="#222129"/>' +
        '<rect x="0" y="0" width="400" height="300" fill="#FFFFFF"/>' +
        `<image href="${PNG_URI}" x="0" y="0" width="400" height="300" preserveAspectRatio="none"/>`,
    );
  });

  it('stretches a custom template image over its region, and counts one whose bytes are missing (rule 1)', async () => {
    const customImage = { sha256: 'c'.repeat(64), x: 0, y: 0, w: 400, h: 300 };
    const images = [{ sha256: customImage.sha256, bytes: PNG, mime: 'image/png' as const }];
    const result = done(await buildSvg(plan([page({ customImage })], { images })));
    expect(new TextDecoder().decode(result.svg)).toContain(
      `<image href="${PNG_URI}" x="0" y="0" width="400" height="300" preserveAspectRatio="none"/>`,
    );
    expect(result.skipped).toEqual({ strokes: 0, items: 0 });
    expect(done(await buildSvg(plan([page({ customImage })]))).skipped).toEqual({
      strokes: 0,
      items: 1,
    });
  });

  it('draws images as data URIs clipped to their frames, cropped and rotated about the centre (rule 2)', async () => {
    const cropped: ExportImageItem = {
      sha256: 'a'.repeat(64),
      frame: { x: 100, y: 50, w: 120, h: 60, rot: 0 },
      crop: { x: 0.25, y: 0.5, w: 0.5, h: 0.25 },
    };
    const turned: ExportImageItem = {
      sha256: 'b'.repeat(64),
      frame: { x: 100, y: 100, w: 100, h: 50, rot: Math.PI / 2 },
      crop: { x: 0, y: 0, w: 0, h: 1 },
    };
    const missing: ExportImageItem = { ...cropped, sha256: 'f'.repeat(64) };
    const result = done(
      await buildSvg(
        plan([page({ images: [cropped, turned, missing], skippedItems: 1 })], {
          images: [
            { sha256: cropped.sha256, bytes: PNG, mime: 'image/png' },
            { sha256: turned.sha256, bytes: Uint8Array.of(0xff, 0xd8, 0xff), mime: 'image/jpeg' },
          ],
        }),
      ),
    );
    const body = bodyOf(new TextDecoder().decode(result.svg));
    // The whole image at frame / crop (240 × 240) from (100 − 60, 50 − 120), inside the frame's clip.
    expect(body).toContain(
      '<clipPath id="nen-i0"><rect x="100" y="50" width="120" height="60"/></clipPath>' +
        `<g clip-path="url(#nen-i0)"><image href="${PNG_URI}" x="40" y="-70" width="240" height="240" preserveAspectRatio="none"/></g>`,
    );
    // An invalid crop is the whole image; a quarter turn about the frame centre (150, 125), as the PDF's matrix.
    expect(body).toContain(
      '<clipPath id="nen-i1"><rect x="100" y="100" width="100" height="50"/></clipPath>' +
        '<g transform="matrix(0 1 -1 0 275 -25)" clip-path="url(#nen-i1)"><image href="data:image/jpeg;base64,/9j/" x="100" y="100" width="100" height="50" preserveAspectRatio="none"/></g>',
    );
    expect(body).not.toContain('nen-i2');
    // The plan's own skipped item plus the image whose bytes never arrived.
    expect(result.skipped).toEqual({ strokes: 0, items: 2 });
  });

  it('paints highlighters first, in one isolated group: multiply α 0.48 on light paper (rule 3)', async () => {
    const strokes = packStrokes([
      encodeStroke(strokeData(TOOL.ballpoint, '#1F1A2EFF', LINE, 10)),
      encodeStroke(strokeData(TOOL.highlighter, '#FFE066FF', STRAIGHT, 20, 16)),
      encodeStroke(strokeData(TOOL.highlighter, '#A8E6CFFF', LINE, 30, 12)),
    ]);
    const body = bodyOf(await svgOf(plan([page({ strokes })])));
    const group =
      /<g opacity="0\.48" style="isolation:isolate;mix-blend-mode:multiply">(.*?)<\/g>/.exec(body);
    expect(group).not.toBeNull();
    const inside = group?.[1] ?? '';
    // Both highlighters opaque inside the group as their centrelines; the chisel's flat caps (B7f).
    expect(count(inside, /<path /g)).toBe(2);
    expect(inside).toContain(
      '<path d="M40 100L42.5 100L237.5 100L240 100" stroke="#FFE066" stroke-width="16" stroke-linecap="butt" stroke-linejoin="round"/>',
    );
    expect(inside).not.toMatch(/opacity=/);
    // The pen, older than both, still draws after the group (ADR-0002 §6).
    expect(body.indexOf('<g opacity=')).toBeLessThan(body.lastIndexOf('<path '));
    expect(count(body, /<path /g)).toBe(3);
  });

  it('uses screen α 0.42 on dark paper as shown, and multiply with the stored colours in print (rule 3)', async () => {
    const stroke = strokeData(TOOL.highlighter, '#FFE066FF', STRAIGHT, 10, 16);
    const dark = page({
      tone: 'dark',
      surface: '#222129',
      strokes: packStrokes([encodeStroke(stroke)]),
    });
    const shown = await svgOf(plan([dark]));
    expect(shown).toContain('<g opacity="0.42" style="isolation:isolate;mix-blend-mode:screen">');
    const adapted = exportInk(stroke, 'dark', '#222129', 'asShown').rgb;
    expect(adapted).not.toBe('#FFE066');
    expect(shown).toContain(`stroke="${adapted}"`);

    const print = await svgOf(
      plan([{ ...dark, surface: '#FFFFFF' }], { options: { style: 'print', includeLines: false } }),
    );
    expect(print).toContain('<g opacity="0.48" style="isolation:isolate;mix-blend-mode:multiply">');
    expect(print).toContain('stroke="#FFE066"');
    // No group at all without a highlighter.
    expect(await svgOf(plan([page()]))).not.toContain('mix-blend-mode');
  });

  it('writes pens as the PDF’s own paths: centrelines stroked, outlines filled (rule 4)', async () => {
    const fineliner = strokeData(TOOL.fineliner, '#1F1A2EFF', STRAIGHT, 10, 2);
    const ballpoint = strokeData(TOOL.ballpoint, '#1F1A2EFF', LINE, 20);
    const fountain = strokeData(TOOL.fountain, '#3B2F80FF', LINE, 30, 6);
    const body = bodyOf(
      await svgOf(
        plan([page({ strokes: packStrokes([fineliner, ballpoint, fountain].map(encodeStroke)) })]),
      ),
    );
    expect(body).toContain(
      '<path d="M40 100L240 100" stroke="#1F1A2E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    );
    for (const [stroke, rgb] of [
      [ballpoint, '#1F1A2E'],
      [fountain, '#3B2F80'],
    ] as const) {
      const paint = strokePaint(stroke, true);
      expect(paint?.kind).toBe('outline');
      if (paint?.kind !== 'outline') continue;
      expect(body).toContain(`<path d="${svgPathData(paint.parts)}" fill="${rgb}"/>`);
    }
  });

  it('writes recognised shapes (SHP-2) as the PDF paints their strokes (rule 4)', async () => {
    const rectangle = shapeSamples(
      { kind: SHAPE_KIND.rectangle, params: [150, 80, 60, 20, 0] },
      strokeData(TOOL.fineliner, '#2E86C1FF', LINE, 40, 2),
    );
    const ellipse = shapeSamples(
      { kind: SHAPE_KIND.ellipse, params: [150, 80, 40, 15, 0] },
      strokeData(TOOL.ballpoint, '#C0392BFF', LINE, 50, 3),
    );
    if (rectangle === null || ellipse === null) throw new Error('no shape samples');
    const body = bodyOf(
      await svgOf(plan([page({ strokes: packStrokes([rectangle, ellipse].map(encodeStroke)) })])),
    );
    for (const [stroke, rgb] of [
      [rectangle, '#2E86C1'],
      [ellipse, '#C0392B'],
    ] as const) {
      const paint = strokePaint(stroke, true);
      if (paint === null) throw new Error('no paint');
      const d = svgPathData(paint.kind === 'line' ? paint.line.parts : paint.parts);
      expect(body).toContain(
        `<path d="${d}" ${paint.kind === 'line' ? 'stroke' : 'fill'}="${rgb}"`,
      );
    }
    expect(count(body, /<path /g)).toBe(2);
  });

  it('writes the pencil as its body contours without grain holes, one filled path per stroke (R9)', async () => {
    const pencil = pencilShadingFixture().slice(0, 3);
    const body = bodyOf(
      await svgOf(plan([page({ crop: null, strokes: packStrokes(pencil.map(encodeStroke)) })])),
    );
    let bodyContours = 0;
    for (const stroke of pencil) {
      const paint = strokePaint(stroke, true);
      if (paint?.kind === 'outline') bodyContours += count(paint.parts.join(' '), / m(?: |$)/g);
    }
    const paths = [...body.matchAll(/<path d="([^"]*)" fill="#[0-9A-F]{6}"[^>]*\/>/gi)];
    expect(paths).toHaveLength(3);
    expect(paths.reduce((n, m) => n + count(m[1] ?? '', /M/g), 0)).toBe(bodyContours);
    expect(body).not.toContain('fill-rule="evenodd"');
  });

  it('keeps a revealed tape strip’s stored alpha and draws covered tape opaque (rule 5)', async () => {
    const strokes = packStrokes([
      encodeStroke(strokeData(TOOL.tape, `#9373D1${TAPE_REVEALED_ALPHA}`, LINE, 10, 16)),
      encodeStroke(strokeData(TOOL.tape, '#9373D1FF', STRAIGHT, 20, 16)),
    ]);
    const revealed = num(parseInt(TAPE_REVEALED_ALPHA, 16) / 255, 3);
    for (const style of ['asShown', 'print'] as const) {
      const body = bodyOf(
        await svgOf(plan([page({ strokes })], { options: { style, includeLines: false } })),
      );
      const tape = [...body.matchAll(/<path [^>]*\/>/g)].map((m) => m[0]);
      expect(tape).toHaveLength(2);
      expect(tape[0]).toMatch(new RegExp(`(?:fill|stroke)-opacity="${revealed}"`));
      expect(tape[1]).not.toMatch(/opacity=/);
    }
  });

  it('adapts pen colours to dark paper as shown and keeps the stored colours in print (rule 8, INK-4)', async () => {
    const stroke = strokeData(TOOL.ballpoint, '#1F1A2EFF', LINE, 10);
    const dark = page({
      tone: 'dark',
      surface: '#222129',
      strokes: packStrokes([encodeStroke(stroke)]),
    });
    const adapted = exportInk(stroke, 'dark', '#222129', 'asShown').rgb;
    expect(adapted).not.toBe('#1F1A2E');
    expect(await svgOf(plan([dark]))).toContain(`fill="${adapted}"/>`);
    const oled = { ...dark, surface: '#000000', darkPaperHex: '#000000' };
    expect(await svgOf(plan([oled]))).toContain(
      `fill="${exportInk(stroke, 'dark', '#000000', 'asShown').rgb}"/>`,
    );
    const print = await svgOf(
      plan([{ ...dark, surface: '#FFFFFF' }], { options: { style: 'print', includeLines: false } }),
    );
    expect(print).toContain('fill="#1F1A2E"/>');
  });

  it('skips and counts strokes that do not decode', async () => {
    const good = encodeStroke(strokeData(TOOL.ballpoint, '#1F1A2EFF', LINE, 10));
    const strokes = packStrokes([good, Uint8Array.of(0xff, 0x00, 0x13), good.subarray(0, 9)]);
    const result = done(await buildSvg(plan([page({ strokes })])));
    expect(result.skipped).toEqual({ strokes: 2, items: 0 });
    expect(count(new TextDecoder().decode(result.svg), /<path /g)).toBe(1);
  });

  it('writes typed text in its embedded WOFF face, one @font-face per face used (rule 6)', async () => {
    const fonts = [await font(INTER), await font(MONO)];
    const svg = await svgOf(
      plan(
        [
          page({
            texts: [
              textItem([run(), run({ text: 'again', boxes: [{ x: 0, y: 16, w: 200, h: 16 }] })]),
            ],
          }),
        ],
        { fonts },
      ),
    );
    // Inter only: the monospace face is in the plan but no run uses it.
    expect(count(svg, /@font-face/g)).toBe(1);
    const inter = fonts[0]?.bytes ?? new Uint8Array();
    expect(String.fromCharCode(...inter.subarray(0, 4))).toBe('wOFF');
    expect(svg).toContain(
      `@font-face{font-family:"nen-f0";src:url("${dataUri('font/woff', inter)}") format("woff")}`,
    );
    expect(svg).toMatch(
      /<g transform="matrix\(1 0 0 1 100 60\)"><text x="0" y="[\d.]+" font-family="nen-f0" font-size="12" fill="#1F1A2E" xml:space="preserve">Hello world<\/text>/,
    );
    expect(texts(svg)).toEqual(['Hello world', 'again']);

    const two = await svgOf(
      plan([page({ texts: [textItem([run(), run({ text: 'code()', fontKey: MONO })])] })], {
        fonts,
      }),
    );
    expect(count(two, /@font-face/g)).toBe(2);
    expect(two).toContain('font-family="nen-f1"');
  });

  it('splits a run over its line boxes and writes its list marker before the first (rule 6)', async () => {
    const fonts = [await font(INTER)];
    const svg = await svgOf(
      plan(
        [
          page({
            texts: [
              textItem([
                run({
                  text: 'Hello wonderful world',
                  markerText: '1.',
                  boxes: [
                    { x: 20, y: 0, w: 40, h: 16 },
                    { x: 20, y: 16, w: 200, h: 16 },
                  ],
                }),
              ]),
            ],
          }),
        ],
        { fonts },
      ),
    );
    const [first, second, marker] = texts(svg);
    expect(texts(svg)).toHaveLength(3);
    expect(`${first ?? ''}${second ?? ''}`.replace(/\s+/g, ' ').trim()).toBe(
      'Hello wonderful world',
    );
    expect(first?.trim()).not.toBe('');
    expect(second?.trim()).not.toBe('');
    expect(marker).toBe('1.');
    // The marker sits left of the first box.
    const markerX = Number(/<text x="([-\d.]+)"[^>]*>1\.<\/text>/.exec(svg)?.[1]);
    expect(markerX).toBeLessThan(20);
  });

  it('draws highlights behind the text and underline and strike lines (rule 6)', async () => {
    const fonts = [await font(INTER)];
    const svg = await svgOf(
      plan(
        [
          page({
            texts: [
              textItem([
                run({
                  underline: true,
                  strike: true,
                  highlight: { rgb: '#FFE066', alpha: 0.4 },
                }),
              ]),
            ],
          }),
        ],
        { fonts },
      ),
    );
    const highlight = svg.indexOf(
      '<rect x="0" y="0" width="200" height="16" fill="#FFE066" fill-opacity="0.4"/>',
    );
    expect(highlight).toBeGreaterThan(-1);
    expect(highlight).toBeLessThan(svg.indexOf('<text '));
    expect(
      count(
        svg,
        /<line x1="0" y1="[\d.]+" x2="200" y2="[\d.]+" stroke="#1F1A2E" stroke-width="0.72"\/>/g,
      ),
    ).toBe(2);
  });

  it('links a run only to a safe address, escaped, and underlines it (rule 6)', async () => {
    const fonts = [await font(INTER)];
    const svg = await svgOf(
      plan(
        [
          page({
            texts: [
              textItem([
                run({ link: 'https://example.com/a?b=1&c=2' }),
                run({ text: 'mail', link: 'mailto:kav1n@example.com' }),
                run({ text: 'nope', link: 'javascript:alert(1)' }),
                run({ text: 'data', link: 'data:text/html,<script>alert(1)</script>' }),
              ]),
            ],
          }),
        ],
        { fonts },
      ),
    );
    expect(svg).toContain('<a href="https://example.com/a?b=1&amp;c=2"><text ');
    expect(svg).toContain('<a href="mailto:kav1n@example.com"><text ');
    expect(count(svg, /<a /g)).toBe(2);
    expect(svg).not.toContain('javascript:');
    expect(svg).not.toContain('data:text/html');
    // Every linked run is underlined, as in the PDF; the dropped links still show their text.
    expect(count(svg, /<line /g)).toBe(4);
    expect(texts(svg)).toEqual(['Hello world', 'mail', 'nope', 'data']);
  });

  it('asks for rasters of runs no embedded face covers, then draws them in their boxes', async () => {
    const lost = run({ fontKey: 'missing', fallbackKey: 'missing' });
    expect(await buildSvg(plan([page({ texts: [textItem([lost])] })]))).toEqual({
      type: 'needs',
      sources: [],
      runs: [{ page: 0, text: 0, run: 0 }],
    });
    const raster = {
      key: runRasterKey({ page: 0, text: 0, run: 0 }, 0),
      png: PNG,
      widthPx: 1,
      heightPx: 1,
    };
    const svg = await svgOf(plan([page({ texts: [textItem([lost])] })], { rasters: [raster] }));
    expect(svg).toContain(
      `<image href="${PNG_URI}" x="0" y="0" width="200" height="16" preserveAspectRatio="none"/>`,
    );
    expect(svg).not.toContain('<text ');
    expect(svg).not.toContain('@font-face');
  });
});

describe('SVG text and URI safety (S1 §4)', () => {
  it('strips XML-illegal characters and escapes markup characters', () => {
    expect(escapeXml('a<b>&"c\'')).toBe('a&lt;b&gt;&amp;&quot;c&#39;');
    expect(escapeXml('x\u0000\u0008\u000B\u000C\u001F\uFFFE\uFFFFy')).toBe('xy');
    // Tab, line feed and carriage return are legal XML; bidi controls are text.
    expect(escapeXml('\t\n\r\u202e')).toBe('\t\n\r\u202e');
  });

  it('embeds only image and font types as base64 data URIs', () => {
    expect(dataUri('image/png', Uint8Array.of(1, 2, 3))).toBe('data:image/png;base64,AQID');
    expect(dataUri('font/woff', Uint8Array.of(0))).toBe('data:font/woff;base64,AA==');
    for (const type of ['text/html', 'image/svg+xml', 'application/javascript', 'IMAGE/PNG']) {
      expect(() => dataUri(type, Uint8Array.of(1))).toThrow(
        `The SVG export does not embed ${type}`,
      );
    }
    // Large files go through in chunks without overflowing the argument list.
    const big = new Uint8Array(200_000).fill(65);
    expect(atob(base64(big))).toBe('A'.repeat(200_000));
  });

  it('maps PDF path operators to SVG commands and drops any other operator with its operands', () => {
    expect(svgPathData(['10 20 m', '30 40 l', '1 2 3 4 5 6 c', 'h'])).toBe(
      'M10 20L30 40C1 2 3 4 5 6Z',
    );
    expect(svgPathData(['-1.5 .5 m 2 2 l', '9 9 re', '3 3 l'])).toBe('M-1.5 .5L2 2L3 3');
    expect(svgPathData([])).toBe('');
  });
});

// region C6
describe('buildSvg shape fills and line styles (C6 items 3 and 8)', () => {
  const RECT = { kind: SHAPE_KIND.rectangle, params: [150, 80, 60, 20, 0] } as const;
  const ELLIPSE = { kind: SHAPE_KIND.ellipse, params: [160, 85, 40, 15, 0] } as const;
  /** A fill group as `buildSvg` writes it: opacity, blend, then one closed polygon path in the ink. */
  const FILL_GROUP =
    /<g opacity="([^"]+)" style="mix-blend-mode:([a-z]+)"><path d="([^"]+)" fill="(#[0-9A-F]{6})"\/><\/g>/g;

  function shape(
    fit: ShapeFit,
    tool: ToolCode,
    color: string,
    ms: number,
    filled = true,
  ): StrokeData {
    const shaped = shapeSamples(fit, strokeData(tool, color, LINE, ms, 2));
    if (shaped === null) throw new Error('no shape samples');
    return { ...shaped, style: withFill(shaped.style, filled) };
  }

  function bodyWith(
    strokes: readonly StrokeData[],
    over: Partial<ExportPagePlan> = {},
  ): Promise<string> {
    return svgOf(plan([page({ strokes: packStrokes(strokes.map(encodeStroke)), ...over })])).then(
      bodyOf,
    );
  }

  /** The polygon of a fill path `M x y L x y … Z`, compared with `fillPolygon` to the 0.01 pt it is written at. */
  function expectPolygon(d: string, stroke: StrokeData): void {
    const want = fillPolygon(stroke);
    if (want === null) throw new Error('no fill polygon');
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    const got = d
      .slice(1, -1)
      .split('L')
      .map((pair) => pair.trim().split(' ').map(Number));
    expect(got).toHaveLength(want.length);
    got.forEach((xy, i) => {
      expect(xy).toHaveLength(2);
      expect(Math.abs((xy[0] ?? NaN) - (want[i]?.x ?? NaN))).toBeLessThanOrEqual(0.0051);
      expect(Math.abs((xy[1] ?? NaN) - (want[i]?.y ?? NaN))).toBeLessThanOrEqual(0.0051);
    });
  }

  it('writes each fill as its own group in z order, multiply at 0.18 on light paper, before the highlighter group', async () => {
    const highlighter = strokeData(TOOL.highlighter, '#FFE066FF', STRAIGHT, 10, 16);
    const rectangle = shape(RECT, TOOL.fineliner, '#2E86C1FF', 20);
    const ellipse = shape(ELLIPSE, TOOL.ballpoint, '#C0392BFF', 30);
    const body = await bodyWith([highlighter, rectangle, ellipse]);

    // The two overlapping fills stay separate groups, so they stack as on screen.
    const fills = [...body.matchAll(FILL_GROUP)];
    expect(fills).toHaveLength(2);
    for (const [match, stroke, rgb] of [
      [fills[0], rectangle, '#2E86C1'],
      [fills[1], ellipse, '#C0392B'],
    ] as const) {
      expect(match?.[1]).toBe('0.18');
      expect(match?.[2]).toBe('multiply');
      expect(match?.[4]).toBe(rgb);
      expectPolygon(match?.[3] ?? '', stroke);
    }
    expect(Number(fills[0]?.[1])).toBeCloseTo(SHAPE_FILL_ALPHA, 6);

    // Fills come after the paper and before the highlighter group, which comes before the shapes' own outlines.
    const groupAt = body.indexOf(
      '<g opacity="0.48" style="isolation:isolate;mix-blend-mode:multiply">',
    );
    const lastFillEnd = (fills[1]?.index ?? Infinity) + (fills[1]?.[0].length ?? 0);
    expect(body.indexOf('<rect')).toBeLessThan(fills[0]?.index ?? -1);
    expect(groupAt).toBeGreaterThanOrEqual(lastFillEnd);
    for (const [stroke, rgb] of [
      [rectangle, '#2E86C1'],
      [ellipse, '#C0392B'],
    ] as const) {
      const paint = strokePaint(stroke, true);
      if (paint === null) throw new Error('no paint');
      const d = svgPathData(paint.kind === 'line' ? paint.line.parts : paint.parts);
      const at = body.indexOf(
        `<path d="${d}" ${paint.kind === 'line' ? 'stroke' : 'fill'}="${rgb}"`,
      );
      expect(at).toBeGreaterThan(groupAt);
    }
  });

  it('blends fills with screen in the adapted ink on dark paper as shown, and multiply in the stored ink in print', async () => {
    const rectangle = shape(RECT, TOOL.fineliner, '#191820FF', 20);
    const dark: Partial<ExportPagePlan> = { tone: 'dark', surface: '#222129' };
    const shown = [...(await bodyWith([rectangle], dark)).matchAll(FILL_GROUP)];
    expect(shown).toHaveLength(1);
    const adapted = exportInk(rectangle, 'dark', '#222129', 'asShown').rgb;
    expect(adapted).not.toBe('#191820');
    expect(shown[0]?.[2]).toBe('screen');
    expect(shown[0]?.[4]).toBe(adapted);
    expect(shown[0]?.[1]).toBe('0.18');

    const printSvg = await svgOf(
      plan(
        [page({ ...dark, surface: '#FFFFFF', strokes: packStrokes([encodeStroke(rectangle)]) })],
        {
          options: { style: 'print', includeLines: false },
        },
      ),
    );
    const print = [...bodyOf(printSvg).matchAll(FILL_GROUP)];
    expect(print).toHaveLength(1);
    expect(print[0]?.[2]).toBe('multiply');
    expect(print[0]?.[4]).toBe('#191820');
    expect(print[0]?.[3]).toBe(shown[0]?.[3]);
  });

  it('scales the fill opacity by the ink’s own alpha', async () => {
    const rectangle = shape(RECT, TOOL.ballpoint, '#2E86C180', 20);
    const fills = [...(await bodyWith([rectangle])).matchAll(FILL_GROUP)];
    expect(fills).toHaveLength(1);
    expect(fills[0]?.[1]).toBe(num(SHAPE_FILL_ALPHA * (0x80 / 255), 3));
    expect(fills[0]?.[1]).toBe('0.09');
  });

  it('draws no fill group for an unfilled shape, freehand ink with the fill bit or a highlighter shape', async () => {
    const unfilled = shape(RECT, TOOL.fineliner, '#2E86C1FF', 20, false);
    const freehand = strokeData(TOOL.ballpoint, '#C0392BFF', LINE, 30, 2);
    const freehandFilled: StrokeData = { ...freehand, style: withFill(freehand.style, true) };
    const marker = shape(ELLIPSE, TOOL.highlighter, '#FFE066FF', 40);
    expect(marker.style.filled).toBe(true);
    const body = await bodyWith([unfilled, freehandFilled, marker]);
    expect(count(body, FILL_GROUP)).toBe(0);
    expect(body).not.toMatch(/style="mix-blend-mode:/);
    // The three strokes themselves are still drawn: two pen paths and the highlighter group.
    expect(count(body, /<path /g)).toBe(3);
  });

  it('writes dashed and dotted Ballpoint and Fineliner strokes as filled paths of their dashes, never a dasharray', async () => {
    for (const tool of [TOOL.ballpoint, TOOL.fineliner] as const) {
      const solid = strokeData(tool, '#2E86C1FF', STRAIGHT, 10, 2);
      const solidBody = await bodyWith([solid]);
      for (const look of ['dashed', 'dotted'] as const satisfies readonly LineStyle[]) {
        const stroke: StrokeData = { ...solid, style: withLineStyle(solid.style, look) };
        const body = await bodyWith([stroke]);
        const paint = strokePaint(stroke, true);
        expect(paint?.kind).toBe('outline');
        if (paint?.kind !== 'outline') continue;
        const d = svgPathData(paint.parts);
        expect(body).toContain(`<path d="${d}" fill="#2E86C1"/>`);
        expect(count(body, /<path /g)).toBe(1);
        // One sub-path per dash or dot, and nothing the SVG viewer would dash itself.
        expect(count(d, /M/g)).toBeGreaterThan(1);
        expect(body).not.toContain('stroke-dasharray');
        expect(body).not.toContain(' stroke=');
        expect(body).not.toBe(solidBody);
      }
    }
  });
});
// endregion C6
