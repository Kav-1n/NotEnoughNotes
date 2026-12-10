// @vitest-environment jsdom
/**
 * S1 hostile corpus for the selection SVG (C2 deliverable 7): notebook text that tries to close the `<text>`, open a
 * `<script>` or `<foreignObject>`, add an `on*` attribute or smuggle an unsafe link, XML-illegal characters and a
 * hostile notebook title. The document must parse as well-formed XML (`DOMParser` `image/svg+xml`, no
 * `<parsererror>`), hold only the allowlisted elements, no event attributes and no external references, keep the text
 * as text, and the file name must be safe.
 */
import { describe, expect, it } from 'vitest';
import { TOOL, encodeStroke, type StrokeData } from '@/ink';
import { exportFileName } from '../filename';
import { createFontFiles } from '../fontFiles';
import {
  EXPORT_PLAN_VERSION,
  cropBox,
  type ExportPagePlan,
  type ExportPlan,
  type ExportTextRun,
} from '../protocol';
import { buildSvg } from './build';

const INTER = '@fontsource/inter/files/inter-latin-400-normal.woff2';
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

/** The elements the writer may write (C2 deliverable 7). */
const ALLOWED = new Set([
  'svg',
  'defs',
  'style',
  'clipPath',
  'rect',
  'line',
  'circle',
  'path',
  'g',
  'image',
  'text',
  'a',
]);

const HOSTILE_TEXT = [
  '</text><script>alert(1)</script><foreignObject><body onload="alert(2)"/></foreignObject>',
  '" onload="alert(3)',
  "' onclick='alert(4)",
  ']]><!ENTITY x "y">&x;',
  // C0 controls XML forbids are dropped. (A bidi override such as U+202E has no Inter glyph, so its run goes to a
  // raster like any uncovered run; build.test.ts covers that path and the title test below covers the name.)
  'bell\u0007null\u0000 tab\u0008 end',
];
const HOSTILE_LINKS = [
  'javascript:alert(5)',
  ' javascript:alert(6)',
  'JAVASCRIPT:alert(7)',
  'data:text/html,<script>alert(8)</script>',
  'vbscript:msgbox(9)',
  '//evil.example/x',
  'https://ok.example/" onmouseover="alert(10)',
];

function stroke(): StrokeData {
  return {
    algorithmVersion: 1,
    tool: TOOL.ballpoint,
    style: { color: '#1F1A2EFF', width: 4, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    samples: {
      x: Float64Array.from([110, 150, 190]),
      y: Float64Array.from([70, 90, 80]),
      t: Float64Array.from([0, 16, 32]),
    },
    createdAt: { ms: 1, counter: 0 },
    pressureMode: 'none',
  };
}

function run(text: string, link: string | null, y: number): ExportTextRun {
  return {
    text,
    fontKey: INTER,
    fallbackKey: INTER,
    sizePt: 10,
    color: { rgb: '#1F1A2E', alpha: 1 },
    underline: false,
    strike: false,
    highlight: null,
    link,
    markerText: null,
    boxes: [{ x: 0, y, w: 2000, h: 14 }],
  };
}

async function hostilePlan(): Promise<ExportPlan> {
  const bytes = await createFontFiles().bytes(INTER);
  if (bytes === null) throw new Error('no Inter');
  const record = new Uint8Array(encodeStroke(stroke()));
  const runs = [
    ...HOSTILE_TEXT.map((text, i) => run(text, null, i * 14)),
    ...HOSTILE_LINKS.map((link, i) =>
      run(`link ${String(i)}`, link, (HOSTILE_TEXT.length + i) * 14),
    ),
  ];
  const page: ExportPagePlan = {
    pageId: '"><script>alert(11)</script>',
    width: 400,
    height: 300,
    tone: 'light',
    // Colours that are not `#RRGGBB` must never reach the markup.
    surface: '#FFF" onload="alert(12)',
    darkPaperHex: '#222129',
    template: null,
    divider: null,
    customImage: null,
    pdf: null,
    images: [
      {
        sha256: 'a'.repeat(64),
        frame: { x: 100, y: 60, w: 20, h: 20, rot: 0 },
        crop: null,
      },
    ],
    strokes: { bytes: record, offsets: Uint32Array.of(0, record.length) },
    texts: [{ frame: { x: 100, y: 60, w: 200, h: 40, rot: 0 }, runs }],
    skippedItems: 0,
    crop: cropBox({ x: 100, y: 60, w: 100, h: 40 }, { w: 400, h: 300 }),
  };
  return {
    v: EXPORT_PLAN_VERSION,
    meta: { title: '../../<script>:\u0000\u202e', createdAtMs: Date.UTC(2026, 11, 9, 12) },
    options: { style: 'asShown', includeLines: false },
    pages: [page],
    sources: [],
    images: [{ sha256: 'a'.repeat(64), bytes: PNG, mime: 'image/png' }],
    fonts: [{ key: INTER, bytes }],
    rasters: [],
  };
}

describe('the selection SVG against the S1 hostile corpus', () => {
  it('is well-formed XML with only allowlisted elements, no script, event attributes or external references', async () => {
    const result = await buildSvg(await hostilePlan());
    if (result.type !== 'done') throw new Error(`expected done, got ${result.type}`);
    const source = new TextDecoder().decode(result.svg);
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(doc.documentElement.localName).toBe('svg');

    const elements = [...doc.getElementsByTagName('*')];
    expect(elements.length).toBeGreaterThan(10);
    const names = new Set(elements.map((el) => el.localName));
    expect([...names].filter((name) => !ALLOWED.has(name))).toEqual([]);
    expect(doc.querySelectorAll('script, foreignObject')).toHaveLength(0);
    for (const el of elements) {
      for (const attr of [...el.attributes]) {
        expect(attr.name.toLowerCase().startsWith('on'), `${el.localName}[${attr.name}]`).toBe(
          false,
        );
        expect(attr.name).not.toBe('xlink:href');
      }
      for (const name of ['fill', 'stroke']) {
        const value = el.getAttribute(name);
        if (value !== null && value !== 'none') expect(value).toMatch(/^#[0-9A-F]{6}$/i);
      }
    }
    // Images only from embedded PNG or JPEG bytes; links only to the safe one, its quote escaped.
    for (const image of doc.getElementsByTagName('image')) {
      expect(image.getAttribute('href')).toMatch(
        /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/,
      );
    }
    const links = [...doc.getElementsByTagName('a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['https://ok.example/" onmouseover="alert(10)']);
    // Styles: the note faces as data URIs only, nothing imported.
    const css = [...doc.getElementsByTagName('style')].map((s) => s.textContent).join('');
    expect(css).not.toMatch(/@import/i);
    for (const match of css.matchAll(/url\(([^)]*)\)/g)) {
      expect(match[1]).toMatch(/^"data:font\/woff;base64,[A-Za-z0-9+/=]+"$/);
    }
    // Every url() reference elsewhere points inside the document.
    for (const el of elements) {
      for (const attr of [...el.attributes]) {
        for (const match of attr.value.matchAll(/url\(([^)]*)\)/g)) {
          expect(match[1]).toMatch(/^#nen-[a-z0-9-]+$/);
        }
      }
    }
    expect(source).not.toMatch(/<!ENTITY|<!DOCTYPE/);
  });

  it('keeps hostile text as text, without the characters XML forbids', async () => {
    const result = await buildSvg(await hostilePlan());
    if (result.type !== 'done') throw new Error(`expected done, got ${result.type}`);
    const doc = new DOMParser().parseFromString(
      new TextDecoder().decode(result.svg),
      'image/svg+xml',
    );
    const shown = [...doc.getElementsByTagName('text')].map((el) => el.textContent);
    expect(shown.slice(0, HOSTILE_TEXT.length)).toEqual([
      ...HOSTILE_TEXT.slice(0, 4),
      'bellnull tab end',
    ]);
    expect(shown.slice(HOSTILE_TEXT.length)).toEqual(
      HOSTILE_LINKS.map((_, i) => `link ${String(i)}`),
    );
  });

  it('names the file safely from a hostile title', async () => {
    const plan = await hostilePlan();
    const name = exportFileName(plan.meta.title, plan.meta.createdAtMs, 'Untitled', 'svg');
    expect(name).toMatch(/^script – \d{4}-\d{2}-\d{2}\.svg$/u);
    expect(exportFileName('\u0000\u202e', 0, 'Untitled', 'png')).toMatch(/^Untitled – .*\.png$/u);
  });
});
