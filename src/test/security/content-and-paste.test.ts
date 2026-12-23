// @vitest-environment jsdom
/**
 * S1 security review (PRD §10 Security gate; docs/task-specs/S1.md surfaces 2, 3, 4, 6 and 12). Adversarial tests
 * that drive the shipped text renderer, schema check, live-editor paste and link guards; the PDF loader, link
 * extraction, password store and export file names; the image header reader, metadata strip, import filters and
 * template import; the canvas clipboard marker; and the colour validators and the theme hint script, all with hostile
 * input. A `window.__nenXssCanary` trap (proved live by a positive control) and spies on every HTML parser entry
 * point show that nothing hostile runs or is parsed. Fuzz loops use a seeded PRNG, so every run checks the same
 * inputs.
 */
import fc from 'fast-check';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from 'vitest';
import * as Y from 'yjs';
/* eslint-disable nen/import-boundaries -- S1 security tests drive feature and app internals directly (test-only, never shipped; D1) */
import { DEVICE_KEY_SPECS } from '@/app/services/device/keys';
import { THEME_HINT_KEY, writeThemeHint, type StorageLike } from '@/app/theme/hydrateTheme';
import {
  CLIP_MARKER_PATTERN,
  clipMarker,
  currentClipId,
  findClipMarker,
  pasteWithData,
  resetClipboard,
  type PasteCtx,
} from '@/engine/selection/clipboard';
import { parsePresets } from '@/engine/tools/prefs';
import { normalizeHex8 } from '@/engine/tools/toolsState';
import { backupFileName } from '@/features/export/backup/writer';
import { exportFileName, sanitizeTitle } from '@/features/export/filename';
import { decodeAndNormalizeImage } from '@/features/images/ingest';
import { readImageHeader } from '@/features/images/header';
import { stripImageMetadata } from '@/features/images/strip';
import {
  GPS_MARKER,
  blobOf,
  createFakeCodec,
  indexOfBytes,
  makeHeic,
  makeJpeg,
  makePng,
  makeWebp,
} from '@/features/images/__fixtures__/images';
import {
  IMAGE_EXTENSIONS,
  IMAGE_MIME_TYPES,
  MAX_HEADER_SCAN_BYTES,
} from '@/features/images/constants';
import { parseImageHeader } from '@/features/images/header';
import { ImageImportError, acceptedImageMime, acceptsImageTypes } from '@/features/images/ingest';
import { stripJpeg, stripPng } from '@/features/images/strip';
import { extractPageLinks, type PdfLinkDoc } from '@/features/pdf/links';
import {
  hasSessionPassword,
  rememberPassword,
  resetPasswordsForTests,
  sessionPassword,
} from '@/features/pdf/passwords';
import { openPdf, setPdfjsForTests, type Pdfjs } from '@/features/pdf/pdfjs';
import { MAX_CUSTOM_TEMPLATE_BYTES, importImageTemplate } from '@/features/templates';
import { isSafeLinkHref, openSafeLink, parseTextStyle } from '@/features/text';
import { createLiveEditor, withoutBaseElements } from '@/features/text/editor/liveEditor';
import { renderStatic } from '@/features/text/static/render';
import { checkFragment } from '@/features/text/table';
import type { LiveEditor, LiveEditorCallbacks } from '@/features/text/types';
import { TOOL, isColorHex } from '@/ink';
import { resolveInkColor } from '@/ink/color';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
/* eslint-enable nen/import-boundaries */

const NOW = 1_800_000_000_000;
const CANARY = '__nenXssCanary';
const fs = getNodeFs();
const nodePath = getNodePath();
const ROOT = getRepoRoot();

function readSource(relative: string): string {
  return fs.readFileSync(nodePath.join(ROOT, relative), 'utf8');
}

/** Production `.ts`/`.tsx` files under `relativeDir` (tests, fixtures and declarations left out). */
function productionFiles(relativeDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(nodePath.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!['test', 'testing', '__fixtures__'].includes(entry.name)) walk(rel);
      } else if (
        /\.tsx?$/.test(entry.name) &&
        !/\.(?:test|bench|spec)\.tsx?$/.test(entry.name) &&
        !entry.name.endsWith('.d.ts')
      ) {
        out.push(rel);
      }
    }
  };
  walk(relativeDir);
  return out;
}

/**
 * jsdom runs a script element in its own window object, while the test's `window` is the Node global with jsdom's
 * properties copied on (Vitest exposes the JSDOM instance as the `jsdom` global). The trap reads and clears both.
 */
function scriptWindows(): object[] {
  const inner = (Reflect.get(globalThis, 'jsdom') as { window?: object } | undefined)?.window;
  return inner === undefined ? [window] : [window, inner];
}
const canary = (): unknown =>
  scriptWindows()
    .map((w): unknown => Reflect.get(w, CANARY))
    .find((value) => value !== undefined);
const clearCanary = (): void => {
  for (const w of scriptWindows()) Reflect.deleteProperty(w, CANARY);
};
const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
const ascii = (text: string): Uint8Array => Uint8Array.from(text, (ch) => ch.charCodeAt(0) & 0xff);
const hasAscii = (bytes: Uint8Array, text: string): boolean => indexOfBytes(bytes, text) >= 0;
const be16 = (n: number): number[] => [(n >>> 8) & 0xff, n & 0xff];
const be32 = (n: number): number[] => [
  (n >>> 24) & 0xff,
  (n >>> 16) & 0xff,
  (n >>> 8) & 0xff,
  n & 0xff,
];
/** `JSON.stringify` returns `undefined` for functions and symbols, whatever its type says. */
const jsonText = (value: unknown): string | undefined => JSON.stringify(value);
const label = (value: unknown): string => jsonText(value) ?? String(value);

function concatBytes(...parts: readonly (Uint8Array | readonly number[])[]): Uint8Array {
  const arrays = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

/** mulberry32: a small seeded PRNG, so the fuzz corpus is the same on every run. */
function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Attributes that load or navigate to a URL: none may appear in rendered note content. */
const URL_ATTRS = new Set([
  'src',
  'srcdoc',
  'srcset',
  'action',
  'formaction',
  'background',
  'poster',
  'data',
  'xlink:href',
  'ping',
  'cite',
  'longdesc',
  'lowsrc',
]);

/**
 * Every tag or attribute in `root` that could run script, load a URL or carry a CSS beacon. CSS only runs from a
 * `style` attribute (`<style>` is a denied tag), and a value only acts as a URL at the start of a URL attribute, so
 * `url(` in, say, an `<ol start>` value is inert text and is not reported.
 */
function domProblems(root: Element, allowedTags: ReadonlySet<string> | null): string[] {
  const out: string[] = [];
  const denied =
    /^(?:script|iframe|frame|frameset|object|embed|svg|math|style|link|meta|base|form|button|textarea|select|video|audio|source|track|template|portal|noscript)$/i;
  for (const el of root.querySelectorAll('*')) {
    const tag = el.tagName.toLowerCase();
    if (allowedTags !== null && !allowedTags.has(tag)) out.push(`tag <${tag}>`);
    if (denied.test(tag)) out.push(`denied <${tag}>`);
    if (
      tag === 'img' &&
      !(el.classList.contains('ProseMirror-separator') && !el.hasAttribute('src'))
    )
      out.push('img');
    if (tag === 'input' && (el as HTMLInputElement).type !== 'checkbox')
      out.push('non-checkbox input');
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value.toLowerCase().replace(/[\s\p{Cc}]+/gu, '');
      if (name.startsWith('on')) out.push(`<${tag} ${name}>`);
      if (URL_ATTRS.has(name) || (name === 'href' && tag !== 'a')) out.push(`<${tag} ${name}>`);
      if (/^(?:javascript|vbscript|data|blob|file):/.test(value))
        out.push(`<${tag} ${name}=${value}>`);
      if (
        name === 'style' &&
        /url\(|expression\(|@import|image-set\(|-moz-binding|behavior:|javascript:/.test(value)
      )
        out.push(`<${tag} style=${value}>`);
    }
  }
  for (const a of root.querySelectorAll('a')) {
    const href = a.getAttribute('href');
    if (href !== null && href !== '' && !isSafeLinkHref(href))
      out.push(`unsafe href ${label(href)}`);
  }
  return out;
}

/** Spies on every HTML parser entry point; the returned function counts the calls made since. */
function spyOnHtmlParsers(): () => number {
  const spies = [
    vi.spyOn(Element.prototype, 'innerHTML', 'set'),
    vi.spyOn(Element.prototype, 'outerHTML', 'set'),
    vi.spyOn(Element.prototype, 'insertAdjacentHTML'),
    vi.spyOn(DOMParser.prototype, 'parseFromString'),
    vi.spyOn(Range.prototype, 'createContextualFragment'),
    vi.spyOn(Document.prototype, 'write'),
    vi.spyOn(DOMImplementation.prototype, 'createHTMLDocument'),
  ];
  return () => spies.reduce((n, spy) => n + spy.mock.calls.length, 0);
}

// --- Y.XmlFragment builders (raw, so hostile element and mark names survive) ---------------------------------

type YValue = string | number | boolean | null | Record<string, unknown>;
type YParent = Y.XmlFragment | Y.XmlElement;

function element(
  parent: YParent,
  name: string,
  attrs: Readonly<Record<string, YValue>> = {},
): Y.XmlElement {
  const node = new Y.XmlElement<Record<string, YValue>>(name);
  parent.insert(parent.length, [node as unknown as Y.XmlElement]);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node as unknown as Y.XmlElement;
}

function text(
  parent: YParent,
  value: string,
  format?: Readonly<Record<string, unknown>>,
): Y.XmlText {
  const node = new Y.XmlText();
  parent.insert(parent.length, [node]);
  node.insert(0, value, format === undefined ? undefined : { ...format });
  return node;
}

function fragmentOf(build: (root: Y.XmlFragment) => void): Y.XmlFragment {
  const doc = new Y.Doc();
  const root = doc.getXmlFragment('content');
  doc.transact(() => {
    build(root);
  });
  return root;
}

/**
 * Unsafe values in a Yjs fragment, read node by node: `toString` does not escape attribute values, so a quote inside
 * a harmless value (an `<ol type>` of `1" onclick="x`) would look like a new attribute there.
 */
function yProblems(fragment: Y.XmlFragment): string[] {
  const out: string[] = [];
  const unsafe = (value: unknown): boolean =>
    /^(?:javascript|vbscript|data|blob|file):|url\(|expression\(|@import/.test(
      (typeof value === 'string' ? value : (jsonText(value) ?? ''))
        .toLowerCase()
        .replace(/[\s\p{Cc}]+/gu, ''),
    );
  const walk = (parent: YParent): void => {
    for (const node of parent.toArray()) {
      if (node instanceof Y.XmlText) {
        for (const op of node.toDelta() as {
          insert: unknown;
          attributes?: Record<string, unknown>;
        }[]) {
          if (typeof op.insert !== 'string') out.push('embed');
          for (const [mark, attrs] of Object.entries(op.attributes ?? {})) {
            const entries =
              typeof attrs === 'object' && attrs !== null ? Object.entries(attrs) : [];
            for (const [name, value] of entries) {
              if (/^on/i.test(name) || name === 'style') out.push(`${mark}.${name}`);
              if (unsafe(value)) out.push(`${mark}.${name}=${label(value)}`);
            }
          }
        }
      } else if (node instanceof Y.XmlElement) {
        for (const [name, value] of Object.entries(
          node.getAttributes() as Record<string, unknown>,
        )) {
          if (/^on/i.test(name) || ['style', 'src', 'srcdoc', 'href'].includes(name))
            out.push(`<${node.nodeName} ${name}>`);
          if (unsafe(value)) out.push(`<${node.nodeName} ${name}=${label(value)}>`);
        }
        walk(node);
      } else {
        out.push('hook');
      }
    }
  };
  walk(fragment);
  return out;
}

beforeEach(() => {
  clearCanary();
  document.body.replaceChildren();
});

afterEach(() => {
  clearCanary();
  document.body.replaceChildren();
});

describe('the XSS canary trap', () => {
  it('is live: a script element built with the DOM runs in this environment and trips it', () => {
    const script = document.createElement('script');
    script.textContent = `window.${CANARY} = 'control';`;
    document.body.append(script);
    expect(canary()).toBe('control');
  });
});

// =============================================================================================================
// Surface 2: typed text, paste and links
// =============================================================================================================

const SAFE_HREFS = [
  'https://example.com',
  'http://example.com/a?b=c#d',
  'mailto:owner@example.com',
  '  https://example.com/padded  ',
  'HTTPS://EXAMPLE.COM/UPPER',
  'https://xn--r8jz45g.jp/',
];

const UNSAFE_HREFS: readonly unknown[] = [
  'javascript:window.__nenXssCanary=1',
  'JaVaScRiPt:alert(1)',
  ' javascript:alert(1)',
  '\u0000javascript:alert(1)',
  'java\u0000script:alert(1)',
  'java\tscript:alert(1)',
  'java\nscript:alert(1)',
  'java\rscript:alert(1)',
  'java&#x09;script:alert(1)',
  'javascript&colon;alert(1)',
  '&#106;avascript:alert(1)',
  '%6A%61%76%61script:alert(1)',
  'javascript%3Aalert(1)',
  '\u2028javascript:alert(1)',
  '\ufeffjavascript:alert(1)',
  '\u001fhttps://example.com',
  'https://exa\u0000mple.com',
  'https://example.com/\u001b[31m',
  'vbscript:msgbox(1)',
  'VBScript:msgbox(1)',
  'data:text/html,<script>alert(1)</script>',
  'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+',
  'file:///etc/passwd',
  'blob:https://example.com/0b6f8a1e-2c0a-4a52-9c7a-1f5d2b8e6f00',
  'about:blank',
  'chrome://settings',
  'ftp://example.com/file',
  'ws://example.com',
  'intent://scan#Intent;scheme=zxing;end',
  'tel:+15550100',
  'sms:+15550100',
  '//evil.example/path',
  '/relative/path',
  '#fragment',
  '',
  '   ',
  null,
  undefined,
  42,
  ['https://example.com'],
  { toString: () => 'https://example.com' },
];

describe('surface 2: link guards', () => {
  it('isSafeLinkHref allows only http, https and mailto', () => {
    expect(SAFE_HREFS.filter((href) => !isSafeLinkHref(href))).toEqual([]);
    expect(UNSAFE_HREFS.filter((href) => isSafeLinkHref(href)).map(label)).toEqual([]);
  });

  it('isSafeLinkHref refuses every disguised javascript: scheme a seeded fuzzer builds', () => {
    const random = prng(0x51a7);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const noise = [
      '\u0000',
      '\t',
      '\n',
      '\r',
      '\u000b',
      '\u000c',
      '\u001f',
      '\u007f',
      '\u00ad',
      '&#x09;',
      '%09',
      '%00',
    ];
    const prefixes = ['', ' ', '\u0000', '\u0001', '\t', '\u00a0', '\u2028', '\ufeff', '\u200b'];
    const failures: string[] = [];
    for (let i = 0; i < 2000; i += 1) {
      const scheme = Array.from(pick(['javascript', 'vbscript', 'data', 'file', 'blob']), (ch) =>
        random() < 0.5 ? ch.toUpperCase() : ch,
      );
      if (random() < 0.7) scheme.splice(Math.floor(random() * scheme.length), 0, pick(noise));
      const colon = pick([':', ':', '%3A', '&colon;', '&#58;', '\u0000:']);
      const href = `${pick(prefixes)}${scheme.join('')}${colon}window.${CANARY}=1`;
      if (isSafeLinkHref(href)) failures.push(label(href));
    }
    expect(failures).toEqual([]);
  });

  it('openSafeLink refuses unsafe links and opens safe ones only with noopener and noreferrer', () => {
    const open = vi.fn<typeof window.open>(() => null);
    for (const href of UNSAFE_HREFS) {
      if (typeof href === 'string') expect(openSafeLink(href, open)).toBe(false);
    }
    expect(open).not.toHaveBeenCalled();
    expect(openSafeLink('  https://example.com/a  ', open)).toBe(true);
    expect(open.mock.calls).toEqual([['https://example.com/a', '_blank', 'noopener,noreferrer']]);
  });

  it('openSafeLink defaults to window.open with noopener and noreferrer', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    expect(openSafeLink('javascript:alert(1)')).toBe(false);
    expect(openSafeLink('mailto:owner@example.com')).toBe(true);
    expect(open.mock.calls).toEqual([
      ['mailto:owner@example.com', '_blank', 'noopener,noreferrer'],
    ]);
  });

  it('every production _blank target carries noopener and noreferrer, and only link.ts calls window.open', () => {
    const problems: string[] = [];
    for (const file of productionFiles('src')) {
      const source = readSource(file);
      if (
        source.includes("'_blank'") &&
        !(source.includes('noopener') && source.includes('noreferrer'))
      )
        problems.push(`${file}: _blank without noopener and noreferrer`);
      if (/\bwindow\.open\s*\(/.test(source) && file !== 'src/features/text/link.ts')
        problems.push(`${file}: window.open`);
    }
    expect(problems).toEqual([]);
  });

  it('no production file reaches an HTML parser or string evaluation sink', () => {
    const sinks: readonly [string, RegExp][] = [
      ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/],
      ['innerHTML/outerHTML write', /\.(?:inner|outer)HTML\s*\+?=/],
      ['insertAdjacentHTML', /insertAdjacentHTML/],
      ['document.write', /document\.write(?:ln)?\s*\(/],
      ['DOMParser', /\bDOMParser\b/],
      ['createContextualFragment', /createContextualFragment/],
      ['setHTMLUnsafe/parseHTMLUnsafe', /(?:set|parse)HTMLUnsafe/],
      ['srcdoc', /\.srcdoc\s*=|\bsrcdoc\s*=\s*[{"'`]|\bsrcdoc\s*:|['"`]srcdoc['"`]/i],
      ['new Function', /\bnew\s+Function\s*\(/],
      ['eval', /(?<![\w.])eval\s*\(/],
      ['string timer', /\bset(?:Timeout|Interval)\s*\(\s*['"`]/],
    ];
    const problems: string[] = [];
    for (const file of productionFiles('src')) {
      const source = readSource(file);
      for (const [name, pattern] of sinks)
        if (pattern.test(source)) problems.push(`${file}: ${name}`);
    }
    expect(problems).toEqual([]);
  });
});

const STATIC_TAGS = new Set([
  'div',
  'span',
  'p',
  'h1',
  'h2',
  'h3',
  'pre',
  'code',
  'blockquote',
  'ul',
  'ol',
  'li',
  'label',
  'input',
  'br',
  'strong',
  'em',
  's',
  'u',
  'mark',
  'a',
]);

const XSS_TEXT = `<script>window.${CANARY}=1</script><img src=x onerror="window.${CANARY}=2">`;

function hostileFragment(): Y.XmlFragment {
  return fragmentOf((root) => {
    const p = element(root, 'paragraph', {
      textAlign: 'left;background:url(//evil.example/a)',
      onclick: `window.${CANARY}=3`,
      style: 'background:url(//evil.example/b)',
    });
    text(p, XSS_TEXT);
    text(p, 'js link', {
      link: { href: `javascript:window.${CANARY}=4`, target: '_self', rel: 'opener' },
    });
    text(p, 'nul link', { link: { href: `\u0000javascript:window.${CANARY}=5` } });
    text(p, 'safe link', {
      link: { href: '  https://example.com/a  ', target: '_self', rel: 'opener', onclick: 'x' },
    });
    text(p, 'colour', { textStyle: { color: 'red;background:url(//evil.example/c)' } });
    text(p, 'highlight', { highlight: { color: 'url(javascript:alert(1))' } });
    text(p, 'unknown mark', { script: { src: 'https://evil.example/x.js' } });
    text(p, 'proto', Object.fromEntries([['__proto__', { polluted: true }]]));
    text(p, 'embed').insertEmbed(5, { src: `javascript:window.${CANARY}=6`, onerror: 'x' });
    text(
      element(root, 'heading', {
        level: `1" onmouseover="window.${CANARY}=7`,
        textAlign: 'center',
      }),
      'h',
    );
    text(element(root, 'codeBlock', { language: `js" onmouseover="window.${CANARY}=8` }), 'code');
    const list = element(root, 'orderedList', {
      start: '2;background:url(//evil)',
      type: '1" onclick="x',
    });
    text(element(element(list, 'listItem'), 'paragraph'), 'item');
    const task = element(element(root, 'taskList'), 'taskItem', { checked: 'true" onclick="x' });
    text(element(task, 'paragraph'), 'task');
    text(element(root, 'script', { src: 'https://evil.example/x.js' }), `window.${CANARY}=9`);
    element(root, 'img', { src: 'x', onerror: `window.${CANARY}=10` });
    element(root, 'iframe', {
      srcdoc: `<script>parent.${CANARY}=11</script>`,
      src: 'javascript:x',
    });
    element(root, 'svg', { onload: `window.${CANARY}=12` });
    element(root, '__proto__', { polluted: 'yes' });
    element(root, 'constructor');
  });
}

describe('surface 2: renderStatic and checkFragment', () => {
  it('renderStatic builds hostile Yjs content with DOM calls only: no parser, no script, no unsafe URL', () => {
    const fragment = hostileFragment();
    const root = document.createElement('div');
    document.body.append(root);
    const parsed = spyOnHtmlParsers();
    renderStatic(fragment, root);
    expect(parsed()).toBe(0);
    expect(canary()).toBeUndefined();
    expect(domProblems(root, STATIC_TAGS)).toEqual([]);
    expect(root.textContent).toContain(XSS_TEXT);
    expect(
      [...root.querySelectorAll('a')].map((a) => [
        a.getAttribute('href'),
        a.target,
        a.rel,
        a.textContent,
      ]),
    ).toEqual([['https://example.com/a', '_blank', 'noopener noreferrer', 'safe link']]);
    expect(Reflect.get(Object.prototype, 'polluted')).toBeUndefined();
    expect(checkFragment(fragment)).toBe('locked');
  });

  it('renderStatic applies a colour only when it is #RRGGBB', () => {
    const fragment = fragmentOf((root) => {
      const p = element(root, 'paragraph');
      text(p, 'ok', { textStyle: { color: '#9373D1' } });
      for (const color of [
        'red',
        '#9373D1;background:url(//evil)',
        'url(//evil)',
        'var(--x)',
        '#9373D',
        '#9373D1FF ',
      ])
        text(p, color, { textStyle: { color } });
    });
    const root = document.createElement('div');
    renderStatic(fragment, root);
    const coloured = [...root.querySelectorAll<HTMLElement>('[style]')];
    expect(coloured.map((el) => el.textContent)).toEqual(['ok']);
    expect(domProblems(root, STATIC_TAGS)).toEqual([]);
  });

  it('checkFragment locks every unknown element, attribute and mark, and passes clean content', () => {
    const cases: readonly [string, (root: Y.XmlFragment) => void][] = [
      ['script element', (r) => text(element(r, 'script'), 'x')],
      ['img element', (r) => element(r, 'img', { src: 'x', onerror: 'y' })],
      ['iframe element', (r) => element(r, 'iframe', { srcdoc: '<script></script>' })],
      ['svg element', (r) => element(r, 'svg', { onload: 'x' })],
      ['style element', (r) => text(element(r, 'style'), 'p{background:url(//evil)}')],
      ['__proto__ element', (r) => element(r, '__proto__')],
      ['constructor element', (r) => element(r, 'constructor')],
      ['toString element', (r) => element(r, 'toString')],
      ['onclick attribute', (r) => text(element(r, 'paragraph', { onclick: 'x' }), 'x')],
      [
        'style attribute',
        (r) => text(element(r, 'paragraph', { style: 'background:url(//e)' }), 'x'),
      ],
      ['class attribute', (r) => text(element(r, 'heading', { level: 1, class: 'x' }), 'x')],
      ['href on a block', (r) => text(element(r, 'paragraph', { href: 'javascript:x' }), 'x')],
      ['unknown mark', (r) => text(element(r, 'paragraph'), 'x', { script: {} })],
      [
        'unknown suffixed mark',
        (r) => text(element(r, 'paragraph'), 'x', { 'iframe--1a2b3c4d': {} }),
      ],
      [
        'link onclick',
        (r) =>
          text(element(r, 'paragraph'), 'x', { link: { href: 'https://e.com', onclick: 'x' } }),
      ],
      [
        'link style',
        (r) => text(element(r, 'paragraph'), 'x', { link: { href: 'https://e.com', style: 'x' } }),
      ],
      [
        'textStyle background',
        (r) => text(element(r, 'paragraph'), 'x', { textStyle: { background: 'url(x)' } }),
      ],
      ['mark inside code', (r) => text(element(r, 'codeBlock'), 'x', { bold: {} })],
    ];
    const results = cases.map(([name, build]) => [name, checkFragment(fragmentOf(build))]);
    expect(results.filter(([, result]) => result !== 'locked')).toEqual([]);
    const clean = fragmentOf((r) => {
      const p = element(r, 'paragraph', { textAlign: 'center' });
      text(p, 'bold', { bold: {} });
      text(p, ' link', { link: { href: 'https://example.com' } });
    });
    expect(checkFragment(clean)).toBe('ok');
  });
});

describe('surface 2: live editor (TipTap over Yjs)', () => {
  const rect = {
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    width: 0,
    height: 0,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  };
  const doc = document as unknown as Record<string, unknown>;
  const rangeProto = Range.prototype as unknown as Record<string, unknown>;
  const saved = {
    had: { e: 'elementFromPoint' in document, es: 'elementsFromPoint' in document },
    e: doc.elementFromPoint,
    es: doc.elementsFromPoint,
    rect: rangeProto.getBoundingClientRect,
    rects: rangeProto.getClientRects,
  };
  const editors: LiveEditor[] = [];

  beforeAll(() => {
    // jsdom has no layout; stub what ProseMirror measures (restored in afterAll).
    Object.assign(document, { elementFromPoint: () => null, elementsFromPoint: () => [] });
    Range.prototype.getBoundingClientRect = () => rect;
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  });

  afterEach(() => {
    for (const editor of editors.splice(0)) editor.destroy();
  });

  afterAll(() => {
    if (saved.had.e) doc.elementFromPoint = saved.e;
    else Reflect.deleteProperty(doc, 'elementFromPoint');
    if (saved.had.es) doc.elementsFromPoint = saved.es;
    else Reflect.deleteProperty(doc, 'elementsFromPoint');
    rangeProto.getBoundingClientRect = saved.rect;
    rangeProto.getClientRects = saved.rects;
  });

  async function mount(fragment: Y.XmlFragment): Promise<{
    host: HTMLElement;
    editor: LiveEditor;
    invalid: ReturnType<typeof vi.fn>;
    state: ReturnType<typeof vi.fn<LiveEditorCallbacks['state']>>;
  }> {
    const host = document.createElement('div');
    document.body.append(host);
    const invalid = vi.fn();
    const state = vi.fn<LiveEditorCallbacks['state']>();
    const callbacks: LiveEditorCallbacks = {
      localEdit: vi.fn(),
      state,
      invalid,
      undo: vi.fn(),
      redo: vi.fn(),
      reveal: vi.fn(),
      escape: vi.fn(),
      tabOut: vi.fn(),
      composing: vi.fn(),
      blur: vi.fn(),
    };
    const editor = createLiveEditor({
      element: host,
      fragment,
      callbacks,
      editable: true,
      label: 'Text box',
    });
    editors.push(editor);
    await wait(30); // y-tiptap renders the fragment after a 0 ms timeout
    return { host, editor, invalid, state };
  }

  function paste(host: HTMLElement, data: Readonly<Record<string, string>>): void {
    const target = host.querySelector('[contenteditable="true"]');
    expect(target).not.toBeNull();
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        getData: (type: string) => data[type] ?? '',
        types: Object.keys(data),
        files: [],
        items: [],
      },
    });
    target?.dispatchEvent(event);
  }

  // `<style>` blocks are pasted in the E2E spec: jsdom's style sheets lack the `rules` list ProseMirror reads.
  const HOSTILE_HTML = [
    `<script>window.${CANARY}=1</script>`,
    `<img src=x onerror="window.${CANARY}=2">`,
    `<iframe srcdoc="<script>parent.${CANARY}=3</script>" src="javascript:parent.${CANARY}=4"></iframe>`,
    `<p onclick="window.${CANARY}=5" style="background:url(//evil.example/p);width:expression(alert(1))">`,
    `para <b onmouseover="window.${CANARY}=6">bold</b></p>`,
    `<p><a href="javascript:window.${CANARY}=7">js link</a> <a href="  JaVaScRiPt:alert(1)">mixed link</a> `,
    `<a href="java&#x09;script:alert(1)">entity link</a> <a href="data:text/html,x">data link</a> `,
    `<a href="https://example.com/ok" onclick="x" style="background:url(//evil.example/a)">ok link</a></p>`,
    `<svg onload="window.${CANARY}=8"><script>window.${CANARY}=9</script></svg>`,
    `<object data="javascript:x"></object><embed src="javascript:x">`,
    `<form action="javascript:x"><input onfocus="window.${CANARY}=10" autofocus>`,
    `<button formaction="javascript:x">press</button></form>`,
    `<p><span style="color:red;background-image:url(//evil.example/s)">styled</span> `,
    `<mark data-color="url(x)" style="background:url(//evil.example/m)">marked</mark> `,
    `<span data-color="#123456;background:url(//evil.example/d)">tinted</span></p>`,
    `<math><mtext><table><mglyph><style><img src=x onerror="window.${CANARY}=11">`,
    `</style></mglyph></table></mtext></math>`,
    `<details open ontoggle="window.${CANARY}=12">details</details>`,
    `<pre><code class="language-js&quot; onmouseover=&quot;x">code</code></pre>`,
    `<ol start="1;evil" type="1&quot; onclick=&quot;x"><li>item</li></ol>`,
  ].join('');

  it('pasted hostile HTML keeps only schema content: no script, handler, style URL or unsafe link', async () => {
    const fragment = fragmentOf((r) => {
      text(element(r, 'paragraph'), 'start ');
    });
    const { host, editor, invalid } = await mount(fragment);
    editor.focus();
    paste(host, { 'text/html': HOSTILE_HTML, 'text/plain': 'plain fallback' });
    await wait(30);

    expect(canary()).toBeUndefined();
    expect(host.textContent).toContain('ok link');
    expect(domProblems(host, null)).toEqual([]);
    const xml = fragment.toJSON();
    expect(xml).toContain('ok link');
    expect(xml).toContain('https://example.com/ok');
    expect(xml).not.toContain(`${CANARY}=`);
    expect(yProblems(fragment)).toEqual([]);
    expect(checkFragment(fragment)).toBe('ok');
    expect(invalid).not.toHaveBeenCalled();
  });

  it('hostile synced content outside the schema trips onInvalidContent, renders nothing unsafe and is kept', async () => {
    const fragment = hostileFragment();
    const before = fragment.toJSON();
    const { host, invalid } = await mount(fragment);
    expect(invalid).toHaveBeenCalled();
    expect(canary()).toBeUndefined();
    expect(domProblems(host, null)).toEqual([]);
    expect(fragment.toJSON()).toBe(before);
  });

  it('a synced non-hex mark colour never reaches the format bar (S1-F2), a hex one does', async () => {
    const coloursFor = async (color: string): Promise<(string | null)[]> => {
      const fragment = fragmentOf((r) => {
        text(element(r, 'paragraph'), 'tinted', { textStyle: { color } });
      });
      const { host, editor, state } = await mount(fragment);
      editor.focus();
      await wait(10);
      expect(domProblems(host, null)).toEqual([]);
      return state.mock.calls.map(([partial]) => partial.markColor);
    };
    expect(await coloursFor('#9373D1')).toContain('#9373D1');
    for (const hostile of [
      'red;background:url(//evil.example/beacon)',
      'url(//evil.example/x)',
      '#9373D1 ',
      'red',
    ]) {
      const seen = await coloursFor(hostile);
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.filter((c) => c !== null)).toEqual([]);
    }
  });

  /** Whether the HTML parser builds a `<base>` element from `html`. */
  const parsesToBase = (html: string): boolean =>
    new DOMParser().parseFromString(html, 'text/html').querySelector('base') !== null;

  it('withoutBaseElements turns every <base> start tag into an empty comment and builds no new one (S1-F5)', () => {
    // Each raw form is a live <base> to the HTML parser (the positive control below proves it).
    const live: readonly (readonly [string, string])[] = [
      ['<p>a</p><base href="https://evil.example/"><p>b</p>', '<p>a</p><!><p>b</p>'],
      ['<BASE HREF=x>', '<!>'],
      ['<base/href=x>', '<!>'],
      ['<base\thref=x\n>', '<!>'],
      ['<base>', '<!>'],
      ['<base title=">" href="https://evil.example/">', '<!>" href="https://evil.example/">'],
      ['<svg><base href=x></svg>', '<svg><!></svg>'],
    ];
    // Look-alikes the parser reads as no <base>: they must stay that way.
    const inert: readonly (readonly [string, string])[] = [
      ['<ba<base>se href=x>', '<ba<!>se href=x>'],
      ['<base<base x>href=x>', '<base<!>href=x>'],
      ['<!-- <base href=x> --><p>after</p>', '<!-- <!> --><p>after</p>'],
      ['<basefont size=3><based>', '<basefont size=3><based>'],
      ['&lt;base href=x&gt;', '&lt;base href=x&gt;'],
      ['<p>x</p><base href=x', '<p>x</p><base href=x'],
    ];
    expect(live.filter(([raw]) => !parsesToBase(raw)).map(([raw]) => raw)).toEqual([]);
    expect(inert.filter(([raw]) => parsesToBase(raw)).map(([raw]) => raw)).toEqual([]);
    const all = [...live, ...inert];
    expect(all.map(([raw]) => withoutBaseElements(raw))).toEqual(all.map(([, out]) => out));
    expect(all.filter(([, out]) => parsesToBase(out)).map(([, out]) => out)).toEqual([]);
    // Deleting or blanking the tag instead would build a live <base> from the first two look-alikes.
    expect(parsesToBase('<ba<base>se href=x>'.replace('<base>', ''))).toBe(true);
    expect(parsesToBase('<base<base x>href=x>'.replace('<base x>', ' '))).toBe(true);
    // The empty comment never closes a comment it sits in, so nothing after it turns into markup.
    const commented = withoutBaseElements('<!-- <base href=x> <img src=x> --><p>after</p>');
    expect(new DOMParser().parseFromString(commented, 'text/html').querySelector('img')).toBeNull();

    // Seeded fuzz over the pieces of a tag: the output never parses to a <base>.
    const pieces = [...'< > / ! - = " base BaSe ba se href=x <!-- -->'.split(' '), ' ', '\t', '\n'];
    let liveInputs = 0;
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...pieces), { maxLength: 24 }), (parts) => {
        const raw = parts.join('');
        if (parsesToBase(raw)) liveInputs += 1;
        return !parsesToBase(withoutBaseElements(raw));
      }),
      { seed: 0x5eed, numRuns: 1000 },
    );
    expect(liveInputs).toBeGreaterThan(0);
  });

  it('a pasted <base> never reaches the document ProseMirror parses clipboard HTML in (S1-F5)', async () => {
    const created = vi.spyOn(DOMImplementation.prototype, 'createHTMLDocument');
    const fragment = fragmentOf((r) => {
      text(element(r, 'paragraph'), 'start ');
    });
    const { host, editor, invalid } = await mount(fragment);
    editor.focus();
    paste(host, {
      'text/html': '<p>kept</p><base href="https://evil.example/"><BASE/href=//evil.example/2>',
      'text/plain': 'kept',
    });
    await wait(30);

    const docs = created.mock.results.flatMap((r) => (r.type === 'return' ? [r.value] : []));
    expect(docs.length).toBeGreaterThan(0);
    expect(docs.map((d) => d.querySelectorAll('base').length)).toEqual(docs.map(() => 0));
    expect(docs.map((d) => d.baseURI).filter((uri) => uri.includes('evil.example'))).toEqual([]);
    expect(host.textContent).toContain('kept');
    expect(fragment.toJSON()).toContain('kept');
    expect(domProblems(host, null)).toEqual([]);
    expect(invalid).not.toHaveBeenCalled();
  });
});

// =============================================================================================================
// Surface 3: PDF
// =============================================================================================================

interface FakeTask {
  readonly promise: Promise<unknown>;
  onPassword?: (update: (password: string | Error) => void, reason: number) => void;
  readonly destroy: () => Promise<void>;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: unknown) => void;
}

function installFakePdfjs(settle: (task: FakeTask) => void): {
  calls: Record<string, unknown>[];
  destroyed: ReturnType<typeof vi.fn>;
} {
  const calls: Record<string, unknown>[] = [];
  const destroyed = vi.fn(() => Promise.resolve());
  const lib = {
    PasswordResponses: { NEED_PASSWORD: 1, INCORRECT_PASSWORD: 2 },
    GlobalWorkerOptions: {},
    getDocument(params: Record<string, unknown>): FakeTask {
      calls.push(params);
      const handlers = {
        resolve: (_value: unknown): void => undefined,
        reject: (_error: unknown): void => undefined,
      };
      const promise = new Promise<unknown>((resolve, reject) => {
        handlers.resolve = resolve;
        handlers.reject = reject;
      });
      const task: FakeTask = {
        promise,
        destroy: destroyed,
        resolve: handlers.resolve,
        reject: handlers.reject,
      };
      queueMicrotask(() => {
        settle(task);
      });
      return task;
    },
  };
  setPdfjsForTests(lib as unknown as Pdfjs);
  return { calls, destroyed };
}

describe('surface 3: PDF loading, links, passwords and export names', () => {
  afterEach(() => {
    setPdfjsForTests(null);
    resetPasswordsForTests();
  });

  it('openPdf loads from a copy of the bytes with XFA off and only local same-origin asset URLs', async () => {
    const { calls } = installFakePdfjs((task) => {
      task.resolve({ numPages: 1 });
    });
    const bytes = ascii('%PDF-1.7\n%S1\n');
    const opened = await openPdf(bytes);
    expect(opened.password).toBeNull();
    expect(calls).toHaveLength(1);
    const params = calls[0] ?? {};
    expect(Object.keys(params).sort()).toEqual(
      [
        'cMapPacked',
        'cMapUrl',
        'data',
        'enableXfa',
        'iccUrl',
        'standardFontDataUrl',
        'wasmUrl',
      ].sort(),
    );
    expect(params.enableXfa).toBe(false);
    expect(params.data).not.toBe(bytes);
    expect(params.data).toEqual(bytes);
    expect([params.cMapUrl, params.standardFontDataUrl, params.wasmUrl, params.iccUrl]).toEqual([
      '/pdfjs/cmaps/',
      '/pdfjs/standard_fonts/',
      '/pdfjs/wasm/',
      '/pdfjs/iccs/',
    ]);
  });

  it('the loader never fetches a document URL, enables XFA or scripting, or reaches another getDocument', () => {
    const source = readSource('src/features/pdf/pdfjs.ts');
    expect(source).not.toMatch(
      /enableXfa:\s*true|enableScripting|isEvalSupported:\s*true|withCredentials|httpHeaders/,
    );
    const callers = productionFiles('src').filter((file) =>
      /\bgetDocument\s*\(/.test(readSource(file)),
    );
    expect(callers).toEqual(['src/features/pdf/pdfjs.ts']);
  });

  it('a password reaches pdf.js and the caller only, kept in memory, never in Web Storage or cookies', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { calls } = installFakePdfjs((task) => {
      task.resolve({ numPages: 1 });
    });
    const opened = await openPdf(ascii('%PDF-1.7\n'), { password: 'S1-hunter2' });
    expect(calls[0]?.password).toBe('S1-hunter2');
    expect(opened.password).toBe('S1-hunter2');
    rememberPassword('blob-s1', 'S1-hunter2');
    expect(sessionPassword('blob-s1')).toBe('S1-hunter2');
    expect(hasSessionPassword('blob-s1')).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
    const stored = [localStorage, sessionStorage].flatMap((s) =>
      Array.from(
        { length: s.length },
        (_, i) => `${s.key(i) ?? ''}=${s.getItem(s.key(i) ?? '') ?? ''}`,
      ),
    );
    expect(stored.filter((entry) => entry.includes('hunter2'))).toEqual([]);
    expect(document.cookie).not.toContain('hunter2');
    resetPasswordsForTests();
    expect(sessionPassword('blob-s1')).toBeNull();
    const persistence =
      /localStorage|sessionStorage|indexedDB|document\.cookie|caches\.|postMessage|navigator\.storage/;
    const problems = ['src/features/pdf/passwords.ts', 'src/features/pdf/hostStore.ts'].filter(
      (file) => persistence.test(readSource(file)),
    );
    expect(problems).toEqual([]);
  });

  it('a cancelled password prompt fails with password-cancelled and destroys the loading task', async () => {
    const { destroyed } = installFakePdfjs((task) => {
      task.onPassword?.((answer) => {
        if (answer instanceof Error) task.reject(answer);
      }, 1);
    });
    await expect(
      openPdf(ascii('%PDF-1.7\n'), { onPassword: () => Promise.resolve(null) }),
    ).rejects.toMatchObject({
      code: 'password-cancelled',
    });
    expect(destroyed).toHaveBeenCalled();
  });

  it('extractPageLinks keeps only safe URLs and page targets from hostile annotations', async () => {
    const rect = [10, 10, 60, 40];
    const annotations: unknown[] = [
      { subtype: 'Link', rect, url: `javascript:window.${CANARY}=1` },
      { subtype: 'Link', rect, url: ' JaVaScRiPt:alert(1)' },
      { subtype: 'Link', rect, url: '\u0000javascript:alert(1)' },
      { subtype: 'Link', rect, url: 'data:text/html,<script>alert(1)</script>' },
      { subtype: 'Link', rect, url: 'file:///etc/passwd' },
      { subtype: 'Link', rect, url: 'vbscript:msgbox(1)' },
      { subtype: 'Link', rect, url: { toString: () => 'https://example.com/object' } },
      { subtype: 'Link', rect, unsafeUrl: 'javascript:alert(1)' },
      { subtype: 'Link', rect, action: 'Launch', newWindow: true },
      { subtype: 'Link', rect, action: 'JavaScript', js: `window.${CANARY}=2` },
      {
        subtype: 'Widget',
        rect,
        url: 'https://example.com/widget',
        actions: { Action: ['alert(1)'] },
      },
      {
        subtype: 'FileAttachment',
        rect,
        file: { filename: 'evil.html', content: new Uint8Array(4) },
      },
      { subtype: 'Link', rect: ['10', 10, 60, 40], url: 'https://example.com/bad-rect' },
      { subtype: 'Link', rect: [Number.NaN, 10, 60, 40], url: 'https://example.com/nan-rect' },
      null,
      'Link',
      { subtype: 'Link', rect, url: '  https://example.com/ok  ' },
      { subtype: 'Link', rect, action: 'NextPage' },
    ];
    const page = {
      getViewport: ({ scale }: { scale: number }) => ({
        width: 100 * scale,
        height: 200 * scale,
        transform: [scale, 0, 0, -scale, 0, 200 * scale],
      }),
      getAnnotations: () => Promise.resolve(annotations),
      cleanup: vi.fn(),
    };
    const doc = {
      numPages: 3,
      getPage: () => Promise.resolve(page),
      getDestination: () => Promise.resolve(null),
      getPageIndex: () => Promise.resolve(0),
    } as unknown as PdfLinkDoc;
    const links = await extractPageLinks(doc, {
      pageIndex: 0,
      rotation: 0,
      widthPt: 100,
      heightPt: 200,
    });
    expect(links.map((link) => link.target)).toEqual([
      { kind: 'url', href: 'https://example.com/ok' },
      { kind: 'page', pageIndex: 1 },
    ]);
    expect(page.cleanup).toHaveBeenCalledTimes(1);
    expect(canary()).toBeUndefined();
  });

  it('export and backup file names drop separators, NUL, control and bidi characters', () => {
    const titles = [
      '../../etc/passwd',
      '..\\..\\Windows\\System32\\drivers',
      'a/b\\c:d*e?f"g<h>i|j',
      'nul\u0000byte',
      'ctrl\u0001\u001f\u007f\u0085\u009fchars',
      'rtl\u202egnp.exe',
      'isolate\u2066x\u2069',
      'line\u2028para\u2029sep',
      'mark\u200e\u200f',
      '...',
      '   ',
      '. .',
      `<script>window.${CANARY}=1</script>`,
      'x'.repeat(500),
      '😀'.repeat(150),
    ];
    const forbidden = /[/\\:*?"<>|\p{Cc}\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;
    const problems: string[] = [];
    for (const title of titles) {
      const clean = sanitizeTitle(title, 'Notebook');
      const name = exportFileName(title, NOW, 'Notebook', 'pdf');
      const nen = exportFileName(title, NOW, 'Notebook', 'nen');
      if (forbidden.test(name) || forbidden.test(nen))
        problems.push(`forbidden character: ${label(name)}`);
      if (!name.endsWith('.pdf') || !nen.endsWith('.nen'))
        problems.push(`extension: ${label(name)}`);
      if (/^[.\s]|[.\s]$/.test(clean) || clean === '') problems.push(`edge: ${label(clean)}`);
      const length = Array.from(clean).length;
      if (length > 100) problems.push(`length: ${String(length)}`);
    }
    expect(problems).toEqual([]);
    for (const ms of [0, NOW, Date.UTC(2026, 11, 9, 23, 59)])
      expect(backupFileName(ms)).toMatch(/^NotEnoughNotes-Backup-\d{4}-\d{2}-\d{2}\.nenbackup$/);
  });
});

// =============================================================================================================
// Surface 6: canvas clipboard paste
// =============================================================================================================

describe('surface 6: canvas clipboard paste reads only the data-nen-clip marker', () => {
  const HOSTILE = `<img src=x onerror=window.${CANARY}=1><div data-nen-clip="valid">`;
  type Env = Parameters<typeof pasteWithData>[0];
  type Ctrl = Parameters<typeof pasteWithData>[1];

  afterEach(() => {
    resetClipboard();
  });

  function ctx(
    sources: PasteCtx['sources'] = [],
  ): PasteCtx & { announce: Mock<(message: string) => void> } {
    return {
      pageId: 'p1',
      anchor: null,
      viewportAt: null,
      sourceAt: { x: 0, y: 0 },
      sources,
      strings: { nothingToPaste: 'Nothing to paste' } as unknown as PasteCtx['strings'],
      announce: vi.fn<(message: string) => void>(),
    };
  }

  it('hostile text/html is matched by the marker regex alone: no parser, no DOM, nothing pasted', async () => {
    resetClipboard();
    const parsed = spyOnHtmlParsers();
    const source = {
      id: 's1.images',
      accepts: vi.fn(
        (types: readonly string[]) => types.includes('Files') || acceptsImageTypes(types),
      ),
      paste: vi.fn(() => Promise.resolve()),
    };
    const p = ctx([source]);
    const result = await pasteWithData(
      {} as unknown as Env,
      {} as unknown as Ctrl,
      {
        html: HOSTILE,
        files: [],
        types: ['text/html'],
      },
      p,
    );
    expect(result).toBe('nothing');
    expect(p.announce).toHaveBeenCalledWith('Nothing to paste');
    expect(source.paste).not.toHaveBeenCalled();
    expect(parsed()).toBe(0);
    expect(canary()).toBeUndefined();
    expect(document.body.childElementCount).toBe(0);
  });

  it('an SVG file on the clipboard is filtered out before any paste source sees it', async () => {
    const source = {
      id: 's1.images',
      accepts: (types: readonly string[]) => types.includes('Files') || acceptsImageTypes(types),
      paste: vi.fn(() => Promise.resolve()),
    };
    const svg = blobOf(
      ascii(`<svg xmlns="http://www.w3.org/2000/svg" onload="window.${CANARY}=1"/>`),
      'image/svg+xml',
    );
    const p = ctx([source]);
    const result = await pasteWithData(
      {} as unknown as Env,
      {} as unknown as Ctrl,
      {
        html: null,
        files: [svg],
        types: ['Files', 'image/svg+xml'],
      },
      p,
    );
    expect(result).toBe('nothing');
    expect(source.paste).not.toHaveBeenCalled();
  });

  it('the marker regex accepts only an exact 8 to 64 character id in double quotes', () => {
    expect(currentClipId()).toBeNull();
    const id = 'A1b2C3d4_-xyz';
    expect(findClipMarker(clipMarker(id))).toBe(id);
    expect(findClipMarker(`<span data-nen-clip="${'a'.repeat(64)}"></span>`)).toBe('a'.repeat(64));
    for (const html of [
      HOSTILE,
      `<span data-nen-clip="${'a'.repeat(65)}"></span>`,
      `<span data-nen-clip='abcdefgh'></span>`,
      '<span data-nen-clip=abcdefgh></span>',
      '<span data-nen-clip="abcd<script>efgh"></span>',
      '<span data-nen-clip="abc def gh"></span>',
      '<span data-nen-clip="abcdefg"></span>',
      '<span data-nen-clip="__proto__"></span>'.replace('__proto__', '__proto'),
    ])
      expect([html, findClipMarker(html)]).toEqual([html, null]);
    expect(CLIP_MARKER_PATTERN.flags).not.toContain('g');
  });

  it('megabytes of adversarial marker text finish quickly (no catastrophic backtracking)', () => {
    const near = `data-nen-clip="${'a'.repeat(63)}`.repeat(30_000);
    const long = `data-nen-clip="${'a'.repeat(2_000_000)}"`;
    const started = performance.now();
    expect(findClipMarker(near)).toBeNull();
    expect(findClipMarker(long)).toBeNull();
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  it('the canvas selection code holds no HTML parser and reads only text/html from the clipboard', () => {
    const parsers =
      /DOMParser|innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|createHTMLDocument/;
    const problems: string[] = [];
    for (const file of productionFiles('src/engine/selection')) {
      const source = readSource(file);
      if (parsers.test(source)) problems.push(`${file}: HTML parser`);
      for (const match of source.matchAll(/\.getData\(([^)]*)\)/g))
        if (match[1] !== "'text/html'") problems.push(`${file}: getData(${match[1] ?? ''})`);
    }
    expect(problems).toEqual([]);
  });
});

// =============================================================================================================
// Surface 4: images and templates
// =============================================================================================================

type Bytes = Uint8Array | readonly number[];

const SVG_TEXT =
  `<svg xmlns="http://www.w3.org/2000/svg" onload="window.${CANARY}=1">` +
  `<script>window.${CANARY}=2</script></svg>`;

/** Text that only metadata segments, chunks and trailers carry: none may survive a strip. */
const METADATA_TEXT = [
  'Exif',
  'GPS',
  'xmpmeta',
  'MPF',
  'Photoshop',
  'IPTC',
  'JFXX',
  'COMMENT',
  'Comment',
  'APP15',
  'Evil',
  'ftyp',
  'MotionPhoto',
  'Author',
  'zTXt',
  'XML:com',
  'caBX',
  'exIf',
  'tIME',
  '<svg',
];

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const le32 = (n: number): number[] => [
  n & 0xff,
  (n >>> 8) & 0xff,
  (n >>> 16) & 0xff,
  (n >>> 24) & 0xff,
];

/** A JPEG marker segment: `FF marker`, the big-endian length (which counts itself), then the body. */
function seg(marker: number, ...body: Bytes[]): Uint8Array {
  const b = concatBytes(...body);
  return concatBytes([0xff, marker, ...be16(b.length + 2)], b);
}

/** An APP1 EXIF body: a big-endian TIFF header and an empty IFD (so the orientation stays 1), then `text`. */
function exif(text: string): Uint8Array {
  return concatBytes(ascii('Exif\0\0MM'), [0, 42, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0], ascii(text));
}

function crc32(data: Uint8Array): number {
  let c = ~0;
  for (const byte of data) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** A PNG chunk with a correct length and CRC. */
function pngChunk(type: string, ...body: Bytes[]): Uint8Array {
  const typed = concatBytes(ascii(type), ...body);
  return concatBytes(be32(typed.length - 4), typed, be32(crc32(typed)));
}

/** An input file and the exact bytes a lossless strip must leave of it. */
function matrix(
  build: (keep: (...parts: Bytes[]) => void, drop: (...parts: Bytes[]) => void) => void,
): { input: Uint8Array; expected: Uint8Array } {
  const input: Bytes[] = [];
  const expected: Bytes[] = [];
  build(
    (...parts) => {
      input.push(...parts);
      expected.push(...parts);
    },
    (...parts) => {
      input.push(...parts);
    },
  );
  return { input: concatBytes(...input), expected: concatBytes(...expected) };
}

/** A progressive 16 x 16 JPEG with every kind of metadata segment, metadata between its scans and a trailer. */
function jpegMatrix(): { input: Uint8Array; expected: Uint8Array } {
  return matrix((keep, drop) => {
    keep([0xff, 0xd8]);
    keep(seg(0xe0, ascii('JFIF\0'), [1, 2, 0, 0, 1, 0, 1, 0, 0]));
    drop(seg(0xe0, ascii('JFXX\0'), [0x10, 0xff, 0xd8, 0xff, 0xd9]));
    drop(seg(0xe1, exif(`${GPS_MARKER} GPSLongitude-0.12`)));
    drop(
      seg(
        0xe1,
        ascii(
          'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><exif:GPSLatitude>51</exif:GPSLatitude></x:xmpmeta>',
        ),
      ),
    );
    keep(seg(0xe2, ascii('ICC_PROFILE\0'), [1, 1, 0, 0, 2, 0x30]));
    drop(seg(0xe2, ascii('MPF\0MM'), [0, 42, 0, 0, 0, 8]));
    drop(seg(0xed, ascii('Photoshop 3.0'), [0], ascii('8BIM'), [4, 4], ascii('IPTC City=London')));
    keep(seg(0xee, ascii('Adobe'), [0, 100, 0, 0, 0, 0, 1]));
    drop(seg(0xee, ascii('Evil Adobe')));
    drop(seg(0xef, ascii('APP15 payload')));
    drop(seg(0xfe, ascii('COMMENT shot at 51.5N')));
    keep(seg(0xdb, [0], new Array<number>(64).fill(1)));
    keep(seg(0xc2, [8], be16(16), be16(16), [1, 1, 0x11, 0]));
    keep(seg(0xc4, [0x00], new Array<number>(16).fill(0)));
    keep(seg(0xdd, be16(4)));
    // Entropy-coded data with byte stuffing (FF 00), a restart marker (FF D0) and a fill byte before one (FF FF D1).
    keep(
      seg(0xda, [1, 1, 0, 0, 63, 0]),
      [0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78, 0xff, 0xff, 0xd1, 0x9a],
    );
    drop(seg(0xe1, exif('GPS between scans')));
    drop(seg(0xfe, ascii('Comment between scans')));
    keep(seg(0xc4, [0x10], new Array<number>(16).fill(0)));
    keep(seg(0xda, [1, 1, 0, 1, 63, 0x10]), [0xbc, 0xde, 0xff, 0x00]);
    keep([0xff, 0xd9]);
    // A motion-photo trailer: an MP4 box, then a second JPEG with its own EXIF and GPS.
    drop(
      [0, 0, 0, 0x18],
      ascii('ftypmp42'),
      [0, 0, 0, 0],
      ascii('MotionPhoto'),
      makeJpeg({ width: 8, height: 8, gps: true }),
    );
  });
}

/** A 16 x 16 RGBA PNG with display chunks (kept), every kind of metadata chunk and an SVG trailer after IEND. */
function pngMatrix(): { input: Uint8Array; expected: Uint8Array } {
  return matrix((keep, drop) => {
    keep(PNG_SIG);
    keep(pngChunk('IHDR', be32(16), be32(16), [8, 6, 0, 0, 0]));
    drop(pngChunk('tEXt', ascii('Author\0Kav1n at 51.5N')));
    keep(pngChunk('sRGB', [0]));
    keep(pngChunk('gAMA', be32(45455)));
    drop(pngChunk('zTXt', ascii('Comment'), [0, 0, 0x78, 0x9c, 0x03, 0x00]));
    drop(
      pngChunk(
        'iTXt',
        ascii('XML:com.adobe.xmp'),
        [0, 0, 0, 0, 0],
        ascii('<x:xmpmeta><exif:GPSLatitude>51</exif:GPSLatitude></x:xmpmeta>'),
      ),
    );
    keep(pngChunk('pHYs', be32(2835), be32(2835), [1]));
    keep(pngChunk('iCCP', ascii('icc'), [0, 0, 0x78, 0x9c, 0x03, 0x00]));
    drop(pngChunk('eXIf', exif(GPS_MARKER).subarray(6)));
    drop(pngChunk('tIME', [0x07, 0xea, 12, 9, 6, 0, 0]));
    drop(pngChunk('caBX', ascii('jumb c2pa manifest')));
    drop(pngChunk('exIf', ascii('GPS private chunk')));
    keep(pngChunk('IDAT', [0x78, 0x9c, 0x63, 0, 0, 0, 2, 0, 1]));
    keep(pngChunk('IEND'));
    drop(ascii(SVG_TEXT));
  });
}

const storedBytes = async (blob: Blob): Promise<Uint8Array> =>
  new Uint8Array(await blob.arrayBuffer());

/** A source that names SVG or a wildcard image type: what an accept list, a picker or a paste filter would hold. */
const NAMES_SVG = /svg\+xml|\.svg['"`]|image\/\*/;
/** C2's selection export: the one file and the one line in it that may name the SVG type. */
const SVG_OUTPUT_TYPE_FILE = 'src/features/export/svg/mimeType.ts';
const SVG_OUTPUT_TYPE_LINE = "export const SVG_MIME_TYPE = 'image/svg+xml';";

/** Whether `source` (the text of `file`) names SVG or a wildcard image type outside the allowed exemptions. */
function namesSvgOutsideExemptions(file: string, source: string): boolean {
  // The Drive file-name table (Q3) maps a MIME type to a human-readable suffix; it is never an accept list.
  if (file === 'src/sync/format/names.ts') return false;
  // C2's selection export names the type of the SVG file it writes; it is never an accept list, a picker or a
  // paste filter. Pinned to that one line: any other line of the file that names SVG still fails.
  if (file === SVG_OUTPUT_TYPE_FILE) {
    return source
      .split('\n')
      .some((line) => line.trim() !== SVG_OUTPUT_TYPE_LINE && NAMES_SVG.test(line));
  }
  return NAMES_SVG.test(source);
}

describe('surface 4: image import refuses SVG on every path', () => {
  it('acceptedImageMime refuses SVG, HTML and XML types, SVG names and inherited-key names (S1-F3)', () => {
    const refused: readonly (readonly [string, string | undefined])[] = [
      ['image/svg+xml', 'x.png'],
      ['IMAGE/SVG+XML', 'x.png'],
      ['image/svg', 'x.png'],
      ['image/svg+xml; charset=utf-8', 'x.png'],
      ['text/html', 'x.png'],
      ['text/xml', 'x.png'],
      ['application/xml', 'x.png'],
      ['image/png ', 'x.png'],
      ['', 'drawing.svg'],
      ['', 'DRAWING.SVG'],
      ['', 'x.svgz'],
      ['', 'x.png.svg'],
      ['', 'x.__proto__'],
      ['', 'x.constructor'],
      ['', 'x.toString'],
      ['', 'x.hasOwnProperty'],
      ['', 'x.valueOf'],
      ['', '__proto__'],
      ['', 'no-extension'],
      ['', ''],
      ['', undefined],
    ];
    const accepted = refused
      .map(([type, name]) => [
        type,
        name,
        acceptedImageMime(name === undefined ? { type } : { type, name }),
      ])
      .filter(([, , mime]) => mime !== null);
    expect(accepted).toEqual([]);
    expect(acceptedImageMime({ type: 'IMAGE/PNG', name: 'x.bin' })).toBe('image/png');
    expect(acceptedImageMime({ type: '', name: 'scan.JPG' })).toBe('image/jpeg');
  });

  it('no SVG type or extension is in the accepted lists, and the paste filter refuses SVG', () => {
    expect(IMAGE_MIME_TYPES.filter((type) => type.includes('svg'))).toEqual([]);
    expect(
      Object.entries(IMAGE_EXTENSIONS).filter(([ext, type]) => `${ext} ${type}`.includes('svg')),
    ).toEqual([]);
    expect(acceptsImageTypes(['image/svg+xml'])).toBe(false);
    expect(acceptsImageTypes(['text/html', 'IMAGE/SVG+XML', 'text/plain'])).toBe(false);
    expect(acceptsImageTypes(['text/plain', 'IMAGE/PNG'])).toBe(true);
  });

  it('the pickers, the drop filter and the template sheet offer raster types only; no file names SVG', () => {
    const problems: string[] = [];
    for (const file of productionFiles('src')) {
      if (namesSvgOutsideExemptions(file, readSource(file))) problems.push(file);
    }
    expect(problems).toEqual([]);
    const extension = readSource('src/features/images/extension.ts');
    expect(extension).toContain('pickFiles({ accept: [...IMAGE_MIME_TYPES], multiple: true })');
    expect(extension).toContain('.filter((f) => acceptedImageMime(f) !== null)');
    const sheet = readSource('src/features/templates/ui/PaperTemplateSheet.tsx');
    const block = /accept=\{([^}]*)\}/.exec(sheet)?.[1] ?? '';
    const types = [...block.matchAll(/'([^']*)'/g)].flatMap((match) => (match[1] ?? '').split(','));
    const raster = [
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
      'image/heic',
      'image/heif',
      'application/pdf',
    ];
    expect(types.length).toBeGreaterThan(6);
    expect(types.filter((type) => !raster.includes(type))).toEqual([]);
  });

  it('the selection export’s SVG type exemption (C2) is pinned to its one line', () => {
    // The real file holds exactly that line.
    expect(readSource(SVG_OUTPUT_TYPE_FILE).trim()).toBe(SVG_OUTPUT_TYPE_LINE);
    expect(namesSvgOutsideExemptions(SVG_OUTPUT_TYPE_FILE, `${SVG_OUTPUT_TYPE_LINE}\n`)).toBe(
      false,
    );
    expect(
      namesSvgOutsideExemptions(SVG_OUTPUT_TYPE_FILE, `\r\n  ${SVG_OUTPUT_TYPE_LINE}\r\n`),
    ).toBe(false);
    // A second matching line fails, whatever it hides: an accept list, a picker, a wildcard or a file name.
    for (const extra of [
      "export const ACCEPT = ['image/png', 'image/svg+xml'];",
      "export const PICK = { accept: ['image/*'] };",
      "export const NAME = 'drawing.svg';",
      `export const OTHER = \`${SVG_OUTPUT_TYPE_LINE}\`; // 'image/svg+xml'`,
    ]) {
      expect(
        namesSvgOutsideExemptions(SVG_OUTPUT_TYPE_FILE, `${SVG_OUTPUT_TYPE_LINE}\n${extra}\n`),
      ).toBe(true);
      expect(
        namesSvgOutsideExemptions(SVG_OUTPUT_TYPE_FILE, `${extra}\n${SVG_OUTPUT_TYPE_LINE}\n`),
      ).toBe(true);
    }
    // The allowed line itself, changed or extended on the same line, fails too.
    expect(
      namesSvgOutsideExemptions(
        SVG_OUTPUT_TYPE_FILE,
        `${SVG_OUTPUT_TYPE_LINE} const ALSO = 'image/*';\n`,
      ),
    ).toBe(true);
    expect(
      namesSvgOutsideExemptions(
        SVG_OUTPUT_TYPE_FILE,
        "export const SVG_MIME_TYPE = 'image/svg+xml' + '';\n",
      ),
    ).toBe(true);
    // The exemption is for that one path: the same line anywhere else still fails.
    expect(
      namesSvgOutsideExemptions('src/features/export/session.ts', `${SVG_OUTPUT_TYPE_LINE}\n`),
    ).toBe(true);
    expect(
      namesSvgOutsideExemptions('src/features/export/svg/build.ts', `${SVG_OUTPUT_TYPE_LINE}\n`),
    ).toBe(true);
  });

  it('decodeAndNormalizeImage refuses SVG, HTML and inherited-key names before any decode', async () => {
    const svg = ascii(SVG_TEXT);
    for (const file of [
      blobOf(svg, 'image/svg+xml', 'x.svg'),
      blobOf(svg, 'IMAGE/SVG+XML', 'x.png'),
      blobOf(svg, '', 'drawing.svg'),
      blobOf(svg, 'text/html', 'x.png'),
      blobOf(makePng({ width: 4, height: 4 }), '', 'x.__proto__'),
    ]) {
      const codec = createFakeCodec();
      await expect(decodeAndNormalizeImage(file, codec)).rejects.toBeInstanceOf(ImageImportError);
      expect([file.name, codec.decodes.length]).toEqual([file.name, 0]);
    }
  });

  it('an SVG polyglot declared as PNG is only ever re-encoded to raster bytes, or refused', async () => {
    const polyglot = blobOf(ascii(SVG_TEXT), 'image/png', 'x.png');
    const codec = createFakeCodec();
    const result = await decodeAndNormalizeImage(polyglot, codec);
    expect(await result.blob.text()).toBe('encoded:image/png:800x600');
    expect(codec.encodes).toHaveLength(1);
    const refusing = createFakeCodec({ failDecode: () => true });
    await expect(decodeAndNormalizeImage(polyglot, refusing)).rejects.toBeInstanceOf(
      ImageImportError,
    );
    expect(refusing.encodes).toHaveLength(0);
  });

  it('a raster image with an SVG trailer is stored without the trailer', async () => {
    const cases = [
      [makePng({ width: 16, height: 16 }), 'image/png'],
      [makeJpeg({ width: 16, height: 16 }), 'image/jpeg'],
    ] as const;
    for (const [plain, type] of cases) {
      const codec = createFakeCodec();
      const result = await decodeAndNormalizeImage(
        blobOf(concatBytes(plain, ascii(SVG_TEXT)), type, 'x'),
        codec,
      );
      expect(await storedBytes(result.blob)).toEqual(plain);
      expect(codec.encodes).toHaveLength(0);
    }
  });
});

describe('surface 4: metadata strip (S1-F1)', () => {
  it('a JPEG keeps its pixels and its JFIF, ICC and Adobe segments, and loses all metadata and trailers', async () => {
    const { input, expected } = jpegMatrix();
    expect(METADATA_TEXT.filter((text) => hasAscii(input, text)).length).toBeGreaterThanOrEqual(12);
    const stripped = stripJpeg(input) ?? new Uint8Array();
    expect(stripped).toEqual(expected);
    expect(stripImageMetadata(input, 'jpeg')).toEqual(expected);
    expect(METADATA_TEXT.filter((text) => hasAscii(stripped, text))).toEqual([]);
    expect(parseImageHeader(stripped)).toMatchObject({
      format: 'jpeg',
      width: 16,
      height: 16,
      orientation: 1,
    });
    const codec = createFakeCodec();
    const result = await decodeAndNormalizeImage(blobOf(input, 'image/jpeg', 'photo.jpg'), codec);
    expect(result.mime).toBe('image/jpeg');
    expect(await storedBytes(result.blob)).toEqual(expected);
    expect(codec.encodes).toHaveLength(0);
  });

  it('a PNG keeps its pixels and display chunks, and loses every metadata chunk and the trailer', async () => {
    const { input, expected } = pngMatrix();
    expect(METADATA_TEXT.filter((text) => hasAscii(input, text)).length).toBeGreaterThanOrEqual(10);
    const stripped = stripPng(input) ?? new Uint8Array();
    expect(stripped).toEqual(expected);
    expect(stripImageMetadata(input, 'png')).toEqual(expected);
    expect(METADATA_TEXT.filter((text) => hasAscii(stripped, text))).toEqual([]);
    const codec = createFakeCodec();
    const result = await decodeAndNormalizeImage(blobOf(input, 'image/png', 'photo.png'), codec);
    expect(result.mime).toBe('image/png');
    expect(await storedBytes(result.blob)).toEqual(expected);
    expect(codec.encodes).toHaveLength(0);
  });

  it('a file the strip cannot parse, or a rotated JPEG, is re-encoded, so its metadata goes too', async () => {
    const png = makePng({ width: 16, height: 16, text: true, exif: true });
    const criticalExif = concatBytes(
      png.subarray(0, 33),
      pngChunk('EXIF', ascii(GPS_MARKER)),
      png.subarray(33),
    );
    expect(stripPng(criticalExif)).toBeNull();
    const sof = seg(0xc0, [8], be16(16), be16(16), [1, 1, 0x11, 0]);
    const noScan = concatBytes(
      [0xff, 0xd8],
      seg(0xe1, exif(GPS_MARKER)),
      sof,
      [0xff, 0xd9],
      ascii(GPS_MARKER),
    );
    expect(stripJpeg(noScan)).toBeNull();
    const rotated = makeJpeg({
      width: 40,
      height: 20,
      orientation: 6,
      gps: true,
      icc: true,
      iptc: true,
      comment: true,
    });
    const cases = [
      [criticalExif, 'image/png'],
      [noScan, 'image/jpeg'],
      [rotated, 'image/jpeg'],
    ] as const;
    for (const [bytes, type] of cases) {
      expect(hasAscii(bytes, GPS_MARKER)).toBe(true);
      const codec = createFakeCodec();
      const result = await decodeAndNormalizeImage(blobOf(bytes, type, 'x'), codec);
      const stored = await storedBytes(result.blob);
      expect(codec.encodes).toHaveLength(1);
      expect(await result.blob.text()).toMatch(/^encoded:image\/(?:png|jpeg):/);
      expect(hasAscii(stored, GPS_MARKER)).toBe(false);
    }
  });
});

describe('surface 4: header reader and strip under fuzzing', () => {
  const SOF = seg(0xc0, [8], be16(16), be16(16), [1, 1, 0x11, 0]);
  const IHDR = pngChunk('IHDR', be32(16), be32(16), [8, 6, 0, 0, 0]);

  /**
   * What is wrong with the reader's or the strips' answer for `bytes`, or null. A typed-array read past the end
   * yields `undefined` (memory-safe), which the parsers map to 0, so a bad read shows as a throw or a wrong answer.
   */
  function fuzzProblem(bytes: Uint8Array): string | null {
    try {
      const info = parseImageHeader(bytes);
      if (info !== null) {
        const sizes = [info.width, info.height, info.uprightWidth, info.uprightHeight];
        if (!sizes.every((n) => Number.isSafeInteger(n) && n > 0)) return `size ${label(sizes)}`;
        if (!(Number.isInteger(info.orientation) && info.orientation >= 1 && info.orientation <= 8))
          return `orientation ${String(info.orientation)}`;
      }
      for (const strip of [stripJpeg, stripPng]) {
        const out = strip(bytes);
        if (out !== null && out.length > bytes.length) return `${strip.name} grew`;
      }
      return null;
    } catch (err) {
      return `threw ${String(err)}`;
    }
  }

  function seeds(): [string, Uint8Array][] {
    return [
      ['jpeg matrix', jpegMatrix().input],
      ['png matrix', pngMatrix().input],
      [
        'rich big-endian jpeg',
        makeJpeg({
          width: 40,
          height: 20,
          orientation: 6,
          exifLayout: { bigEndian: true, long: true },
          gps: true,
          icc: true,
          iptc: true,
          comment: true,
        }),
      ],
      ['png with text and exif', makePng({ width: 16, height: 16, text: true, exif: true })],
      ['webp', makeWebp(8, 8, true)],
      ['heic', makeHeic()],
    ];
  }

  it('every truncation of every seed parses or is refused, without a throw', () => {
    const problems: string[] = [];
    for (const [name, seed] of seeds()) {
      for (let n = 0; n <= seed.length; n += 1) {
        const problem = fuzzProblem(seed.subarray(0, n));
        if (problem !== null) problems.push(`${name}[0..${String(n)}]: ${problem}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('hostile lengths, offsets and counts are refused or bounded', () => {
    const hostile: [string, Uint8Array][] = [
      ...[0, 1, 2, 3, 0xffff].map((n): [string, Uint8Array] => [
        `APP1 length ${String(n)}`,
        concatBytes(
          [0xff, 0xd8, 0xff, 0xe1],
          be16(n),
          ascii('Exif\0\0MM'),
          [0, 42, 0, 0, 0, 8],
          SOF,
        ),
      ]),
      [
        'IFD offset 0xFFFFFFF0',
        concatBytes([0xff, 0xd8], seg(0xe1, ascii('Exif\0\0MM'), [0, 42], be32(0xfffffff0)), SOF),
      ],
      [
        'IFD count 0xFFFF',
        concatBytes(
          [0xff, 0xd8],
          seg(0xe1, ascii('Exif\0\0MM'), [0, 42, 0, 0, 0, 8, 0xff, 0xff]),
          SOF,
        ),
      ],
      [
        'IFD count 0xFFFF (II)',
        concatBytes(
          [0xff, 0xd8],
          seg(0xe1, ascii('Exif\0\0II'), [42, 0, 8, 0, 0, 0, 0xff, 0xff]),
          SOF,
        ),
      ],
      ...[0x7fffffff, 0x80000000, 0xffffffff].map((n): [string, Uint8Array] => [
        `PNG chunk length ${String(n)}`,
        concatBytes(PNG_SIG, IHDR, be32(n), ascii('tEXtAuthor')),
      ]),
      [
        'IHDR 0xFFFFFFFF square',
        concatBytes(
          PNG_SIG,
          pngChunk('IHDR', be32(0xffffffff), be32(0xffffffff), [8, 6, 0, 0, 0]),
          pngChunk('IEND'),
        ),
      ],
      [
        'RIFF and VP8X sizes 0xFFFFFFFF',
        concatBytes(
          ascii('RIFF'),
          le32(0xffffffff),
          ascii('WEBPVP8X'),
          le32(0xffffffff),
          [0x10, 0, 0, 0],
          [0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
        ),
      ],
      [
        'WebP chunk length 0xFFFFFFFF',
        concatBytes(
          ascii('RIFF'),
          le32(0xffffffff),
          ascii('WEBPJUNK'),
          le32(0xffffffff),
          ascii('VP8X'),
        ),
      ],
      ...[0, 1, 0xffffffff].map((n): [string, Uint8Array] => [
        `HEIC box size ${String(n)}`,
        concatBytes(be32(n), ascii('ftypheic'), [0, 0, 0, 0], ascii('mif1heic')),
      ]),
    ];
    expect(
      hostile
        .map(([name, bytes]) => [name, fuzzProblem(bytes)])
        .filter(([, problem]) => problem !== null),
    ).toEqual([]);
    for (const [name, bytes] of hostile) {
      if (name.startsWith('APP1 length') && name !== 'APP1 length 3')
        expect([name, stripJpeg(bytes)]).toEqual([name, null]);
      if (name.startsWith('PNG chunk length'))
        expect([name, stripPng(bytes)]).toEqual([name, null]);
      if (name.startsWith('HEIC')) expect([name, parseImageHeader(bytes)]).toEqual([name, null]);
    }
  });

  it('300 seeded mutations of every seed never throw, hang or grow the output', () => {
    const random = prng(0xf022);
    const special = [0x00, 0xff, 0xd8, 0xd9, 0xda, 0xe1, 0x7f, 0x80];
    const problems: string[] = [];
    const started = performance.now();
    for (const [name, seed] of seeds()) {
      for (let run = 0; run < 300; run += 1) {
        const bytes = Array.from(seed);
        const edits = 1 + Math.floor(random() * 6);
        for (let edit = 0; edit < edits; edit += 1) {
          const at = Math.floor(random() * bytes.length);
          const value =
            random() < 0.6
              ? (special[Math.floor(random() * special.length)] ?? 0)
              : Math.floor(random() * 256);
          const op = random();
          if (op < 0.5) bytes[at] = value;
          else if (op < 0.8) bytes.splice(at, 0, value);
          else bytes.splice(at, 1);
        }
        const problem = fuzzProblem(Uint8Array.from(bytes));
        if (problem !== null) problems.push(`${name} #${String(run)}: ${problem}`);
      }
    }
    expect(problems).toEqual([]);
    expect(performance.now() - started).toBeLessThan(15_000);
  });

  it('readImageHeader reads only the first MAX_HEADER_SCAN_BYTES, so a size past 1 MiB is not found', async () => {
    const filler = Array.from({ length: 17 }, () => seg(0xef, new Uint8Array(65_000)));
    const sof = seg(0xc0, [8], be16(77), be16(99), [1, 1, 0x11, 0]);
    const scan = concatBytes(seg(0xda, [1, 1, 0, 0, 63, 0]), [0x12, 0x34, 0xff, 0xd9]);
    const far = concatBytes([0xff, 0xd8], ...filler, sof, scan);
    expect(far.length).toBeGreaterThan(MAX_HEADER_SCAN_BYTES);
    const file = blobOf(far, 'image/jpeg', 'far.jpg');
    const slice = vi.spyOn(file, 'slice');
    expect(await readImageHeader(file)).toBeNull();
    expect(slice).toHaveBeenCalledTimes(1);
    expect(slice).toHaveBeenCalledWith(0, MAX_HEADER_SCAN_BYTES);
    expect(parseImageHeader(far)).toBeNull();
    const near = concatBytes([0xff, 0xd8], sof, ...filler, scan);
    expect(await readImageHeader(blobOf(near, 'image/jpeg', 'near.jpg'))).toMatchObject({
      width: 99,
      height: 77,
    });
  });
});

describe('surface 4: custom paper templates refuse SVG and re-encode every image', () => {
  type TemplateDeps = Parameters<typeof importImageTemplate>[2];

  function harness(
    reencode?: (
      file: Blob,
    ) => Promise<{ blob: Blob; mime: 'image/png'; naturalSize: { w: number; h: number } }>,
  ) {
    const put = vi.fn((_blob: Blob, _mime: string) => Promise.resolve('sha-template'));
    const set = vi.fn(() => Promise.resolve());
    const reencodeSpy = reencode === undefined ? undefined : vi.fn(reencode);
    const deps = {
      blobStore: { put },
      device: { get: () => [], set, subscribe: () => () => undefined },
      ids: { newId: () => 'tpl-1' },
      clock: { now: () => NOW },
      ...(reencodeSpy === undefined ? {} : { reencode: reencodeSpy }),
    } as unknown as TemplateDeps;
    return { put, set, reencode: reencodeSpy, deps };
  }

  it('an SVG, HTML or unsniffable file is refused before any decode', async () => {
    const svg = ascii(SVG_TEXT);
    for (const file of [
      blobOf(svg, 'image/svg+xml', 'x.svg'),
      blobOf(svg, 'IMAGE/SVG+XML', 'x.png'),
      blobOf(svg, ' image/svg+xml ', 'x.png'),
      blobOf(svg, '', 'x.png'),
      blobOf(svg, 'text/html', 'x.png'),
    ]) {
      const h = harness(() => Promise.reject(new Error('never called')));
      const result = await importImageTemplate(file, 'Hostile', h.deps);
      expect([file.type, result]).toEqual([
        file.type,
        { ok: false, errorKey: 'pages.customTemplateInvalidType' },
      ]);
      expect(h.reencode).not.toHaveBeenCalled();
      expect(h.put).not.toHaveBeenCalled();
    }
  });

  it('an SVG polyglot declared as PNG fails the raster decode and stores nothing', async () => {
    const h = harness(() => Promise.reject(new Error('The source image could not be decoded.')));
    const result = await importImageTemplate(
      blobOf(ascii(SVG_TEXT), 'image/png', 'x.png'),
      'Polyglot',
      h.deps,
    );
    expect(result).toEqual({ ok: false, errorKey: 'pages.customTemplateInvalidType' });
    expect(h.reencode).toHaveBeenCalledTimes(1);
    expect(h.put).not.toHaveBeenCalled();
    expect(h.set).not.toHaveBeenCalled();
  });

  it('a file over MAX_CUSTOM_TEMPLATE_BYTES is refused without being read', async () => {
    const slice = vi.fn();
    const arrayBuffer = vi.fn();
    const huge = {
      size: MAX_CUSTOM_TEMPLATE_BYTES + 1,
      type: 'image/png',
      slice,
      arrayBuffer,
    } as unknown as Blob;
    const h = harness(() => Promise.reject(new Error('never called')));
    expect(await importImageTemplate(huge, 'Huge', h.deps)).toEqual({
      ok: false,
      errorKey: 'pages.customTemplateTooLarge',
    });
    expect(slice).not.toHaveBeenCalled();
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(h.reencode).not.toHaveBeenCalled();
  });

  it('an accepted image is stored only as the re-encoded raster, never as the original bytes', async () => {
    const original = blobOf(
      makePng({ width: 16, height: 16, text: true, exif: true }),
      'image/png',
      'paper.png',
    );
    const raster = new Blob(['raster'], { type: 'image/png' });
    const h = harness(() =>
      Promise.resolve({ blob: raster, mime: 'image/png', naturalSize: { w: 16, h: 16 } }),
    );
    const result = await importImageTemplate(original, '  Grid  ', h.deps);
    expect(result).toMatchObject({
      ok: true,
      record: { name: 'Grid', blob: 'sha-template', mime: 'image/png' },
    });
    expect(h.put).toHaveBeenCalledTimes(1);
    expect(h.put.mock.calls[0]?.[0]).toBe(raster);
  });
});

// =============================================================================================================
// Surface 12: colours, titles, tags and the theme hint (titles and tags are driven in e2e/s1-security)
// =============================================================================================================

const HOSTILE_COLOUR_STRINGS = [
  'red',
  'red; background:url(//evil.example/a)',
  '#9373D1FF;background:url(//evil.example/b)',
  '#9373D1FF\n',
  '#9373D1FF\u0000',
  '#9373D1',
  '#9373D1F',
  '#9373D1FFF',
  '#GGGGGGGG',
  '#+9373D1F',
  '#\uff19\uff13\uff17\uff13\uff24\uff11\uff26\uff26',
  'url(//evil.example/c)',
  'var(--nen-accent)',
  'expression(alert(1))',
  'rgb(147 115 209)',
  'transparent',
  '#',
  '',
];
const NON_STRING_COLOURS: readonly unknown[] = [
  null,
  undefined,
  0x9373d1ff,
  ['#9373D1FF'],
  { toString: () => '#9373D1FF' },
];

/** `#` and exactly `digits` hex digits, checked character by character (independent of the code's regexes). */
function isStrictHex(value: unknown, digits: 6 | 8): value is string {
  if (typeof value !== 'string' || value.length !== digits + 1 || !value.startsWith('#'))
    return false;
  return Array.from(value.slice(1)).every((ch) => '0123456789abcdefABCDEF'.includes(ch));
}
const isUpperHex8 = (value: unknown): boolean =>
  isStrictHex(value, 8) && value === value.toUpperCase();

describe('surface 12: colour validators', () => {
  it('isColorHex accepts #RRGGBBAA only, also over 5,000 near-miss mutations', () => {
    expect(['#9373D1FF', '#bca5f2ff', '#00000000', '#FFFFFFFF'].every((c) => isColorHex(c))).toBe(
      true,
    );
    expect(HOSTILE_COLOUR_STRINGS.filter((c) => isColorHex(c))).toEqual([]);
    const random = prng(0xc010);
    const pool = [
      '#',
      '0',
      '9',
      'a',
      'F',
      'G',
      'g',
      ' ',
      '\n',
      '\u0000',
      ';',
      ')',
      '\uff26',
      'x',
      '-',
      '+',
      '\u00a0',
    ];
    const mismatches: string[] = [];
    for (let i = 0; i < 5000; i += 1) {
      const chars = Array.from('#9373D1FF');
      const at = Math.floor(random() * (chars.length + 1));
      const ch = pool[Math.floor(random() * pool.length)] ?? '#';
      const op = random();
      if (op < 0.5) chars[Math.min(at, chars.length - 1)] = ch;
      else if (op < 0.8) chars.splice(at, 0, ch);
      else chars.splice(at, 1);
      const value = chars.join('');
      if (isColorHex(value) !== isStrictHex(value, 8)) mismatches.push(label(value));
    }
    expect(mismatches).toEqual([]);
  });

  it('normalizeHex8 returns the fallback or an uppercase #RRGGBBAA, never anything else', () => {
    const FALLBACK = 'fallback';
    for (const raw of [...HOSTILE_COLOUR_STRINGS, ...NON_STRING_COLOURS]) {
      const out = normalizeHex8(raw, FALLBACK);
      expect([label(raw), out === FALLBACK || isUpperHex8(out)]).toEqual([label(raw), true]);
    }
    expect(normalizeHex8(' #9373d1 ', FALLBACK)).toBe('#9373D1FF');
    const hexish = fc.string({
      unit: fc.constantFrom(...Array.from('#0123456789abcdefABCDEF \n;()')),
      maxLength: 12,
    });
    fc.assert(
      fc.property(fc.oneof(fc.string(), hexish), (raw) => {
        const out = normalizeHex8(raw, FALLBACK);
        return out === FALLBACK || isUpperHex8(out);
      }),
      { seed: 0x5eed, numRuns: 2000 },
    );
  });

  it('parsePresets keeps only presets whose colour is a strict #RRGGBBAA', () => {
    const entries = [...HOSTILE_COLOUR_STRINGS, ...NON_STRING_COLOURS].map((color, i) => ({
      id: `p${String(i)}`,
      order: `a${String(i)}`,
      value: { tool: TOOL.ballpoint, color, width: 2 },
    }));
    const kept = parsePresets(entries);
    expect(
      kept.filter((preset) => !isUpperHex8(preset.color)).map((preset) => preset.color),
    ).toEqual([]);
    // `#9373D1FF\n` is trimmed and `#9373D1` widened with FF; both come out strict, every other entry is dropped.
    expect(kept.map((preset) => [preset.id, preset.color])).toEqual([
      ['p3', '#9373D1FF'],
      ['p5', '#9373D1FF'],
    ]);
    const injected = [
      {
        id: 'x',
        order: 'a',
        value: { tool: TOOL.ballpoint, color: 'red;background:url(//e)', width: 2 },
      },
    ];
    expect(parsePresets(injected)).toEqual([]);
  });

  it('parseTextStyle keeps a colour only when it is #RRGGBB, and a __proto__ key pollutes nothing', () => {
    const fallback = parseTextStyle(null).style.color;
    for (const color of [...HOSTILE_COLOUR_STRINGS, ...NON_STRING_COLOURS, '#bca5f2', '#9373D1']) {
      const expected = isStrictHex(color, 6) ? color.toUpperCase() : fallback;
      expect([
        label(color),
        parseTextStyle({ v: 1, face: 'inter', size: 17, color }).style.color,
      ]).toEqual([label(color), expected]);
    }
    const polluted = JSON.parse(
      '{"v":1,"__proto__":{"color":"#000000","polluted":true},"color":"red"}',
    ) as unknown;
    expect(parseTextStyle(polluted).style.color).toBe(fallback);
    expect(Reflect.get(Object.prototype, 'polluted')).toBeUndefined();
    expect(Reflect.get(Object.prototype, 'color')).toBeUndefined();
  });

  it('resolveInkColor either throws or returns hex, for every role and paper', () => {
    const problems: string[] = [];
    for (const color of [...HOSTILE_COLOUR_STRINGS, '#bca5f2', '#9373D1FF', '#00000000']) {
      for (const paper of ['light', 'dark'] as const) {
        for (const role of ['pen', 'highlighter'] as const) {
          let out: string | null;
          try {
            out = resolveInkColor(color, paper, role);
          } catch {
            out = null;
          }
          const valid = isStrictHex(color, 6) || isStrictHex(color, 8);
          if (out === null ? valid : !valid || !(isStrictHex(out, 6) || isStrictHex(out, 8)))
            problems.push(`${label(color)} ${paper} ${role} -> ${label(out)}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('renderStatic turns any mark colour into nothing, or into --nen-* properties that hold hex', () => {
    const hex6 = fc
      .string({
        unit: fc.constantFrom(...Array.from('0123456789abcdefABCDEF')),
        minLength: 6,
        maxLength: 6,
      })
      .map((digits) => `#${digits}`);
    const colour = fc.oneof(fc.string(), hex6, fc.constantFrom(...HOSTILE_COLOUR_STRINGS));
    fc.assert(
      fc.property(colour, colour, (textColour, highlightColour) => {
        const fragment = fragmentOf((root) => {
          const p = element(root, 'paragraph');
          text(p, 'a', { textStyle: { color: textColour } });
          text(p, 'b', { highlight: { color: highlightColour } });
        });
        const root = document.createElement('div');
        renderStatic(fragment, root);
        const styled = [...root.querySelectorAll<HTMLElement>('[style]')];
        for (const node of styled) {
          for (let i = 0; i < node.style.length; i += 1) {
            const name = node.style.item(i);
            const value = node.style.getPropertyValue(name).trim();
            if (!name.startsWith('--nen-') || !(isStrictHex(value, 6) || isStrictHex(value, 8)))
              return false;
          }
        }
        const expected = `${isStrictHex(textColour, 6) ? 'a' : ''}${isStrictHex(highlightColour, 6) ? 'b' : ''}`;
        return (
          styled.map((node) => node.textContent).join('') === expected &&
          domProblems(root, STATIC_TAGS).length === 0
        );
      }),
      { seed: 0x12c0, numRuns: 400 },
    );
  });
});

// =============================================================================================================
// Surface 12: the theme hint (public/theme-hint.js reads localStorage['nen.themeHint'] before the app boots)
// =============================================================================================================

const THEME_HINT_SOURCE = readSource('public/theme-hint.js');
/** The page's storage, taken once: a test below makes the window's `localStorage` getter throw. */
const HINT_STORAGE: Storage = localStorage;
/** Stand-ins for the two `theme-color` metas of `index.html`. */
const THEME_COLOR_METAS = [
  ['(prefers-color-scheme: light)', '#000001'],
  ['(prefers-color-scheme: dark)', '#000002'],
] as const;
const HOSTILE_THEME_HINTS: readonly (string | null)[] = [
  null,
  '',
  'system',
  'Dark',
  'LIGHT',
  ' dark',
  'dark ',
  'dark\n',
  'dark\u0000',
  '\u202edark',
  '\uff44\uff41\uff52\uff4b',
  'dark;',
  'light; background:url(//evil.example/h)',
  'dark" onload="window.__nenXssCanary=31',
  '<script>window.__nenXssCanary=32</script>',
  '"dark"',
  '["dark"]',
  '{"theme":"dark"}',
  '__proto__',
  'constructor',
  'toString',
  'null',
  'undefined',
  'javascript:window.__nenXssCanary=33',
];

interface ThemeHintRun {
  /** Every DOM change in order: `tag attribute=value` for an attribute write, otherwise the node change. */
  readonly changes: readonly string[];
  /** Uncaught errors (each is reported as an `error` event on the window that ran the script). */
  readonly errors: number;
}

/**
 * Runs `source` (the shipped `public/theme-hint.js` by default) as the page does, as a classic script in the head
 * next to the two `theme-color` metas, with `localStorage['nen.themeHint']` set to `stored` (`null`: absent). A
 * MutationObserver on the whole document records every change; the head, `data-theme` and the key are put back.
 */
function runThemeHint(stored: string | null, source: string = THEME_HINT_SOURCE): ThemeHintRun {
  const html = document.documentElement;
  const savedHead = [...document.head.childNodes];
  const savedTheme = html.getAttribute('data-theme');
  document.head.replaceChildren(
    ...THEME_COLOR_METAS.map(([media, content]) => {
      const meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      meta.setAttribute('media', media);
      meta.setAttribute('content', content);
      return meta;
    }),
  );
  html.removeAttribute('data-theme');
  if (stored === null) HINT_STORAGE.removeItem(THEME_HINT_KEY);
  else HINT_STORAGE.setItem(THEME_HINT_KEY, stored);
  let errors = 0;
  const onError = (event: Event): void => {
    errors += 1;
    event.preventDefault(); // handled, so jsdom does not print it as well
  };
  const targets = scriptWindows() as EventTarget[];
  for (const target of targets) target.addEventListener('error', onError);
  const observer = new MutationObserver(() => undefined);
  observer.observe(document, {
    attributes: true,
    childList: true,
    characterData: true,
    subtree: true,
  });
  const script = document.createElement('script');
  script.textContent = source;
  try {
    document.head.prepend(script); // jsdom runs an inline script on insertion, synchronously
    script.remove();
    const changes: string[] = [];
    for (const record of observer.takeRecords()) {
      const tag = record.target.nodeName.toLowerCase();
      if (record.type === 'attributes') {
        const name = record.attributeName ?? '';
        changes.push(`${tag} ${name}=${String((record.target as Element).getAttribute(name))}`);
      } else if (record.type === 'childList') {
        const nodes = [...record.addedNodes, ...record.removedNodes];
        if (nodes.some((node) => node !== script))
          changes.push(`children of ${tag}: ${nodes.map((node) => node.nodeName).join(' ')}`);
      } else {
        changes.push(`text of ${String(record.target.parentNode?.nodeName)}`);
      }
    }
    return { changes, errors };
  } finally {
    observer.disconnect();
    for (const target of targets) target.removeEventListener('error', onError);
    script.remove();
    HINT_STORAGE.removeItem(THEME_HINT_KEY);
    document.head.replaceChildren(...savedHead);
    if (savedTheme === null) html.removeAttribute('data-theme');
    else html.setAttribute('data-theme', savedTheme);
  }
}

describe('surface 12: theme hint (public/theme-hint.js, nen.themeHint and appearance.theme)', () => {
  it('the harness is live: it records attribute writes, new nodes and uncaught errors', () => {
    const control = runThemeHint(
      'dark',
      "document.documentElement.setAttribute('data-x', 'control'); document.head.append(document.createElement('meta')); throw new Error('control');",
    );
    document.documentElement.removeAttribute('data-x');
    expect(control).toEqual({
      changes: ['html data-x=control', 'children of head: META'],
      errors: 1,
    });
  });

  it('a stored hint changes nothing unless it is exactly "light" or "dark", also over 600 fuzzed values', () => {
    for (const stored of HOSTILE_THEME_HINTS) {
      expect([label(stored), runThemeHint(stored)]).toEqual([
        label(stored),
        { changes: [], errors: 0 },
      ]);
    }
    // One-character mutations of the two valid values: only an exact "light" or "dark" may apply.
    const random = prng(0x7e3d);
    const pool = Array.from('darklightDKL \n\u0000";\u200b\uff44');
    const mismatches: string[] = [];
    for (let i = 0; i < 300; i += 1) {
      const chars = Array.from(random() < 0.5 ? 'dark' : 'light');
      const at = Math.floor(random() * (chars.length + 1));
      const ch = pool[Math.floor(random() * pool.length)] ?? 'x';
      const op = random();
      if (op < 0.5) chars[Math.min(at, chars.length - 1)] = ch;
      else if (op < 0.8) chars.splice(at, 0, ch);
      else chars.splice(at, 1);
      const stored = chars.join('');
      const run = runThemeHint(stored);
      const valid = stored === 'light' || stored === 'dark';
      if (run.errors !== 0 || run.changes.length !== (valid ? 3 : 0))
        mismatches.push(label(stored));
    }
    expect(mismatches).toEqual([]);
    const hintish = fc.string({
      unit: fc.constantFrom(...Array.from('darklight DKL\n\u0000";')),
      maxLength: 6,
    });
    fc.assert(
      fc.property(fc.oneof(fc.string(), hintish), (stored) => {
        const run = runThemeHint(stored);
        const valid = stored === 'light' || stored === 'dark';
        return run.errors === 0 && run.changes.length === (valid ? 3 : 0);
      }),
      { seed: 0x7e3e, numRuns: 300 },
    );
    expect(canary()).toBeUndefined();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('"light" and "dark" set data-theme and both theme-color metas, each to one fixed #RRGGBB', () => {
    const colours: string[] = [];
    for (const hint of ['light', 'dark'] as const) {
      const run = runThemeHint(hint);
      expect(run.errors).toBe(0);
      expect(run.changes[0]).toBe(`html data-theme=${hint}`);
      const metaColours = run.changes
        .slice(1)
        .map((change) => /^meta content=(.*)$/s.exec(change)?.[1]);
      expect(metaColours).toHaveLength(2);
      const [first, second] = metaColours;
      expect([hint, isStrictHex(first, 6) && first === second]).toEqual([hint, true]);
      colours.push(String(first));
    }
    // The values themselves are design tokens (D4a changes them), so only their shape is pinned here.
    expect(new Set(colours).size).toBe(2);
  });

  it('blocked storage (a throwing getItem or localStorage getter) changes nothing and raises nothing', () => {
    const blocked = (): never => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
    const getItem = vi
      .spyOn(Object.getPrototypeOf(HINT_STORAGE) as Storage, 'getItem')
      .mockImplementation(blocked);
    try {
      expect(runThemeHint('dark')).toEqual({ changes: [], errors: 0 });
      expect(getItem).toHaveBeenCalled();
    } finally {
      getItem.mockRestore();
    }
    const scriptWindow = scriptWindows().at(-1) as Window;
    const getter = vi.spyOn(scriptWindow, 'localStorage', 'get').mockImplementation(blocked);
    try {
      expect(runThemeHint('light')).toEqual({ changes: [], errors: 0 });
      expect(getter).toHaveBeenCalled();
    } finally {
      getter.mockRestore();
    }
    expect(runThemeHint('dark').changes[0]).toBe('html data-theme=dark');
  });

  it('appearance.theme parses to system, light or dark only, and only those reach the hint', () => {
    const spec = DEVICE_KEY_SPECS['appearance.theme'];
    const hostile: readonly unknown[] = [
      ...HOSTILE_THEME_HINTS,
      undefined,
      0,
      1,
      true,
      {},
      ['dark'],
      { toString: () => 'dark' },
      Object('dark'),
    ];
    expect(hostile.filter((raw) => spec.parse(raw) !== 'system').map(label)).toEqual([]);
    expect(['system', 'light', 'dark'].map((raw) => spec.parse(raw))).toEqual([
      'system',
      'light',
      'dark',
    ]);
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        const out = spec.parse(raw);
        return out === (raw === 'light' || raw === 'dark' ? raw : 'system');
      }),
      { seed: 0x7e3f, numRuns: 500 },
    );
    const calls: string[] = [];
    const recording: StorageLike = {
      getItem: () => null,
      setItem: (key, value) => {
        calls.push(`set ${key}=${value}`);
      },
      removeItem: (key) => {
        calls.push(`remove ${key}`);
      },
    };
    for (const theme of ['light', 'dark', 'system'] as const) writeThemeHint(theme, recording);
    expect(calls).toEqual([
      'set nen.themeHint=light',
      'set nen.themeHint=dark',
      'remove nen.themeHint',
    ]);
    const full: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('Storage is full.', 'QuotaExceededError');
      },
      removeItem: () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    };
    expect(() => {
      writeThemeHint('dark', full);
      writeThemeHint('system', full);
    }).not.toThrow();
  });

  it('the script reads one storage key and writes only through setAttribute, with no other sink', () => {
    const code = THEME_HINT_SOURCE.replace(/\/\/.*$/gm, '');
    expect(code.match(/\blocalStorage\b[^;]*/g)).toEqual([
      `localStorage.getItem('${THEME_HINT_KEY}')`,
    ]);
    expect(code.match(/\.setAttribute\([^,]*/g)).toEqual([
      ".setAttribute('data-theme'",
      ".setAttribute('content'",
    ]);
    expect(
      code.match(
        /innerHTML|outerHTML|insertAdjacent|\.write(?:ln)?\(|\beval\b|\bFunction\b|setTimeout|setInterval|\.style\b|cssText|createElement|\blocation\b|\bimport\b|fetch|XMLHttpRequest|sendBeacon|\.src\b|href|cookie|postMessage|\bopen\(/g,
      ),
    ).toBeNull();
  });
});
