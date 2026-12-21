/**
 * S1 security journey (PRD §10 Security gate; `docs/task-specs/S1.md` §3): hostile content through every surface the
 * app renders, under the HTTP header policy (`HTTP_SECURITY_HEADERS` from `scripts/csp.ts`, the `_headers` file).
 *
 * - [SEC-2] Library, editor, ink, pasted HTML, search and the `.nenbackup` round trip (surfaces 2 and 3).
 * - [SEC-3] A hostile PDF (JavaScript actions, `javascript:`, `data:`, `file:` and Launch links, a CMYK fill) and
 *   image files (EXIF GPS, an SVG polyglot) (surfaces 2, 3 and 9's file side), with the PDF worker probed in place.
 * - [SEC-7] Hash routes with markup, `__proto__` and `constructor` ids (surface 7), then a window `eval` probe.
 * - [SEC-1] Sign-in and sign-out against the fake Google (`e2e/sync/routes.ts`): only the mocked Google origins,
 *   R1's scopes, no token in a URL or a storage surface, revocation by POST body (surface 1). Since S1 fix round 1,
 *   also an OAuth fragment at boot when local storage fails (SecurityError) or never opens (a blocked upgrade): the
 *   token leaves the address bar all the same.
 * - [SEC-9] The service worker's scope, its same-origin Cache Storage and the policy on an offline cold start.
 *
 * Every test serves the app with the header policy (a context route copies each same-origin response and adds the
 * headers; `vite preview` sends none), checks it on the document response, and fails on any CSP violation (the
 * `errorGuard` fixture), any request outside the allowed origins, injected markup, prototype pollution or a write
 * to `window.__nenXssCanary`: an init script makes it an accessor whose setter reports to the test, so every payload
 * below sets it with its own number and the test names the one that ran. The journey is split into seven tests to stay
 * inside the 240 s timeout on WebKit.
 *
 * Service workers are blocked in the first six tests, as B11w's specs do, so the routes see every request (WebKit's
 * Playwright neither routes nor reports requests a service worker answers); [SEC-9] runs with the worker. A worker's
 * own CSP violations never reach the window listener, so the PDF worker probe asserts its `EvalError` directly.
 * The hostile PDF is built here with pdf-lib from B7's `fonts.pdf`. The theme hint (surface 12) is unit-covered in
 * `src/test/security/content-and-paste.test.ts`; D4a changes its colours, so this spec does not pin them.
 */
import { PDFDocument, PDFName, PDFString, cmyk, type PDFDict } from '@cantoo/pdf-lib';
import { CSP_POLICY, HTTP_CSP_POLICY, HTTP_SECURITY_HEADERS } from '../scripts/csp.ts';
import { strokeCount } from './support/editor.ts';
import { fingerSequence } from './support/fingers.ts';
import {
  blobBytes,
  expectImageCount,
  imageItems,
  insertViaPicker,
  makeImage,
} from './support/images.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import {
  darkPixelBox,
  notebookSummaries,
  pageClientBox,
  pdfFixtureBytes,
  ptToClient,
  waitForImportedEditor,
  type PageClientBox,
} from './support/pdf.ts';
import { insertBoxAt, selectTextTool, viewportBox } from './support/text.ts';
import {
  expect,
  test,
  waitForAppReady,
  type BrowserContext,
  type ErrorGuard,
  type Page,
} from './support/test.ts';
import {
  appOrigin,
  EXPECTED_HTTP_ERRORS,
  EXPECTED_OFFLINE_ERRORS,
  expectOnDrive,
  expectSyncState,
  leakingSurfaces,
  liveRegion,
  notebookCard,
  notebookTitles,
  openSyncPanel,
  seedNotebook,
  signIn,
  syncView,
  tokenSurfaces,
  waitForEditor,
} from './sync/app.ts';
import { ACCOUNT_A, createSyncWorld, DRIVE_SCOPE, E2E_CLIENT_ID } from './sync/routes.ts';

// region payloads
/** Each payload writes its own number to the canary, so a failure names the payload that ran. */
const TITLE = '<img src=x onerror=window.__nenXssCanary=1>"><svg onload=window.__nenXssCanary=2>';
const TAG_NAME = '<script>window.__nenXssCanary=3</script>';
const TAG_COLOR = 'red; background:url(https://evil.example/c.png)';
const SEARCH_TITLES = [
  'Quokka <img src=x onerror=window.__nenXssCanary=11>',
  'Quokka "><svg onload=window.__nenXssCanary=12>',
] as const;
const SEARCH_QUERY = '"><svg onload=window.__nenXssCanary=13>';
const SIGNED_IN_TITLE = 'Synced <img src=x onerror=window.__nenXssCanary=50>';

/** The unit spec's hostile clipboard (`content-and-paste.test.ts`) plus what jsdom cannot paste: `<style>` blocks. */
const PASTE_HTML = [
  '<meta http-equiv="refresh" content="0;url=https://evil.example/r">',
  '<style>@import url(https://evil.example/i.css); p { background: url(https://evil.example/b.png) }</style>',
  '<script>window.__nenXssCanary=4</script>',
  '<img src=x onerror="window.__nenXssCanary=5">',
  '<iframe srcdoc="<script>parent.__nenXssCanary=6</script>" src="javascript:parent.__nenXssCanary=7"></iframe>',
  '<p onclick="window.__nenXssCanary=8" style="background:url(https://evil.example/p.png)">',
  'para <b onmouseover="window.__nenXssCanary=9">bold</b></p>',
  '<p><a href="javascript:window.__nenXssCanary=10">js link</a> <a href="  JaVaScRiPt:alert(1)">mixed link</a> ',
  '<a href="java&#x09;script:alert(1)">entity link</a> <a href="data:text/html,x">data link</a> ',
  '<a href="https://example.com/ok" onclick="x" style="background:url(https://evil.example/a.png)">ok link</a></p>',
  '<svg onload="window.__nenXssCanary=14"><script>window.__nenXssCanary=15</script></svg>',
  '<object data="javascript:x"></object><embed src="javascript:x">',
  '<form action="javascript:x"><input onfocus="window.__nenXssCanary=16" autofocus>',
  '<button formaction="javascript:x">press</button></form>',
  '<p><span style="color:red;background-image:url(https://evil.example/s.png)">styled</span> ',
  '<mark data-color="url(x)" style="background:url(https://evil.example/m.png)">marked</mark></p>',
  '<math><mtext><table><mglyph><style><img src=x onerror="window.__nenXssCanary=17">',
  '</style></mglyph></table></mtext></math>',
  '<details open ontoggle="window.__nenXssCanary=18">details</details>',
  '<base href="https://evil.example/"><link rel="stylesheet" href="https://evil.example/l.css">',
  '<p><a href="https://example.com/safe">Safe link</a></p>',
].join('');

const PDF_TITLE = '<svg onload=window.__nenXssCanary=20>';
const PDF_STEM = 'Hostile <img src=x onerror=window.__nenXssCanary=27>';
const PHOTO_NAME = 'photo<img src=x onerror=window.__nenXssCanary=30>.jpg';
const POLYGLOT_NAME = 'poly<svg onload=window.__nenXssCanary=32>.png';
const POLYGLOT_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" onload="window.__nenXssCanary=31"><rect width="8" height="8"/></svg>';
// endregion payloads

/** The `_headers` lines as name/value pairs. */
const HEADER_PAIRS = HTTP_SECURITY_HEADERS.map((line) => {
  const colon = line.indexOf(':');
  return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()] as const;
});

/**
 * The policies every app document here is under: the header (`_headers`) and the `<meta>` copy in `index.html`.
 * Each enforced policy reports its own violation, so one refused `eval` fires one report per entry.
 */
const DOCUMENT_POLICIES = ['header', 'meta'] as const;

const GOOGLE_ORIGINS = [
  'https://accounts.google.com',
  'https://www.googleapis.com',
  'https://oauth2.googleapis.com',
] as const;

/** Model weights and the ONNX runtime (same-origin, on demand only) and the CDNs they must never come from. */
const MODEL_RE =
  /\/(?:models|ort)\/|huggingface\.co|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/u;

/** Paths the offline leg of [SEC-9] opens on purpose: the service worker must answer none of them from its cache. */
const OFFLINE_PROBES = [
  './models/s1-probe.bin',
  './ort/s1-probe.wasm',
  './harness.html',
  './__s1',
] as const;

/** B7's `fonts.pdf` page, in pt. */
const PAGE_PT = { w: 612, h: 792 } as const;
/** Link annotation rects in PDF user space (bottom-left origin) and their centres in top-left pt. */
const JS_LINK_RECT = [300, 540, 540, 570] as const;
const SAFE_LINK_RECT = [300, 440, 540, 470] as const;
const JS_LINK_TAP = { x: 420, y: PAGE_PT.h - 555 } as const;
const SAFE_LINK_TAP = { x: 420, y: PAGE_PT.h - 455 } as const;

interface SeenRequest {
  readonly url: string;
  readonly type: string;
  readonly sw: boolean;
}

interface Armed {
  readonly origin: string;
  readonly requests: SeenRequest[];
  /** `resourceType pathname` of every same-origin response served with the header policy. */
  readonly routed: string[];
  /** Web requests outside the app origin, refused (only when `blockOutside`). */
  readonly blocked: string[];
  /** Values written to `window.__nenXssCanary`. */
  readonly tripped: string[];
  /** URLs of any page other than the test's own (popups, new tabs). */
  readonly popups: string[];
}

interface ArmOptions {
  /** Refuse and record every web request outside the app origin (off when the fake Google answers instead). */
  readonly blockOutside: boolean;
}

interface PrototypeKeys {
  readonly objectKeys: readonly string[];
  readonly arrayKeys: readonly string[];
  readonly objectNames: readonly string[];
}

interface S1Services {
  readonly device: { set(key: string, value: unknown): Promise<void> };
  readonly docStore: { flush(): Promise<void> };
  readonly library: {
    readonly doc: { transact(fn: () => void, origin: string): void };
    readonly accessor: {
      readonly tags: { create(input: { name: string; color?: string }): { readonly id: string } };
      readonly notebooks: { addTag(notebookId: string, tagId: string): void };
    };
  };
  readonly search?: {
    query(text: string): Promise<{ readonly counts: { readonly notebooks: number } } | null>;
  };
  readonly recognition?: unknown;
}

interface S1BackupExport {
  readonly filename: string;
  readonly notebooks: number;
  readonly base64: string;
}

interface S1Window {
  readonly __nen?: {
    readonly services?: { readonly services: S1Services };
    readonly sync?: { exportBackup?(): Promise<S1BackupExport> };
  };
}

/** The IndexedDB surface the boot-storage probes patch (the e2e TS project has no DOM lib). */
interface S1IdbRequest {
  readonly result: unknown;
  addEventListener(type: string, listener: () => void): void;
}

interface S1IdbGlobal {
  readonly indexedDB: unknown;
  readonly IDBFactory: {
    readonly prototype: {
      open: (this: unknown, name: string, version?: number) => S1IdbRequest;
    };
  };
  __nenS1Hold?: { readonly name: string; readonly version: number };
}

function isWebUrl(url: URL): boolean {
  return url.protocol === 'http:' || url.protocol === 'https:';
}

/** Serves every same-origin response with the header policy and, when asked, refuses the rest of the web. */
async function installRoutes(
  context: BrowserContext,
  armed: Armed,
  options: ArmOptions,
): Promise<void> {
  if (options.blockOutside) {
    await context.route(
      (url) => isWebUrl(url) && url.origin !== armed.origin,
      async (route) => {
        armed.blocked.push(route.request().url());
        await route.abort();
      },
    );
  }
  await context.route(
    (url) => url.origin === armed.origin,
    async (route) => {
      const request = route.request();
      const fetched = await route.fetch().then(
        (response) => response,
        () => null,
      );
      if (fetched === null) {
        // The page went away (or the request was cancelled) while the copy was in flight.
        await route.continue().catch(() => undefined);
        return;
      }
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(fetched.headers())) {
        if (name === 'content-encoding' || name === 'content-length') continue;
        headers[name] = value;
      }
      for (const [name, value] of HEADER_PAIRS) headers[name] = value;
      armed.routed.push(`${request.resourceType()} ${new URL(request.url()).pathname}`);
      await route.fulfill({ response: fetched, headers }).catch(() => undefined);
    },
  );
}

/**
 * Records every request and popup of the context, installs the XSS canary and serves the app with the header
 * policy. Call before the first `goto` (after `world.connect` when the fake Google is on).
 */
async function arm(
  page: Page,
  context: BrowserContext,
  origin: string,
  options: ArmOptions,
): Promise<Armed> {
  const armed: Armed = { origin, requests: [], routed: [], blocked: [], tripped: [], popups: [] };
  context.on('request', (request) => {
    armed.requests.push({
      url: request.url(),
      type: request.resourceType(),
      sw: request.serviceWorker() !== null,
    });
  });
  context.on('page', (other) => {
    if (other !== page) armed.popups.push(other.url());
  });
  await context.exposeFunction('__nenS1Canary', (value: number | string) => {
    armed.tripped.push(String(value));
  });
  await context.addInitScript(() => {
    const g = globalThis as unknown as { __nenS1Canary?: (value: unknown) => Promise<void> };
    Object.defineProperty(globalThis, '__nenXssCanary', {
      configurable: true,
      get: () => undefined,
      set: (value: unknown) => {
        void g.__nenS1Canary?.(value);
      },
    });
  });
  await installRoutes(context, armed, options);
  return armed;
}

/** Loads `url` and checks the document came with the header policy, then waits for the app. */
async function gotoWithPolicy(page: Page, url: string): Promise<void> {
  const response = await page.goto(url);
  expect(response?.headers()['content-security-policy']).toBe(HTTP_CSP_POLICY);
  await waitForAppReady(page);
}

/** Requests outside `origins` (blob:, data: and about: URLs never leave the device). */
function outside(requests: readonly SeenRequest[], origins: readonly string[]): string[] {
  return requests
    .filter((request) => !/^(?:blob|data|about):/u.test(request.url))
    .filter((request) => !origins.includes(new URL(request.url).origin))
    .map((request) => `${request.type} ${request.url}`);
}

function modelRequests(requests: readonly SeenRequest[]): string[] {
  return requests.filter((request) => MODEL_RE.test(request.url)).map((request) => request.url);
}

function prototypeKeys(page: Page): Promise<PrototypeKeys> {
  return page.evaluate(() => ({
    objectKeys: Object.keys(Object.prototype),
    arrayKeys: Object.keys(Array.prototype),
    objectNames: Object.getOwnPropertyNames(Object.prototype).sort(),
  }));
}

/**
 * Markup no hostile string may create anywhere in the document: frames, objects, `<base>`, inline or cross-origin
 * scripts, refresh metas, event-handler and `srcdoc` attributes, `javascript:`/`vbscript:` values, `data:` links,
 * `evil.example` URLs or styles and anchors with any scheme but http(s), mailto and blob.
 */
function injectedMarkup(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    interface DomAttr {
      readonly name: string;
      readonly value: string;
    }
    interface DomElement {
      readonly tagName: string;
      readonly attributes: Iterable<DomAttr>;
      readonly textContent: string | null;
      getAttribute(name: string): string | null;
    }
    const g = globalThis as unknown as {
      document: {
        readonly baseURI: string;
        querySelectorAll(selector: string): Iterable<DomElement>;
      };
      location: { readonly origin: string };
    };
    const banned = new Set([
      'iframe',
      'frame',
      'frameset',
      'object',
      'embed',
      'base',
      'applet',
      'portal',
    ]);
    const urlAttributes = new Set([
      'href',
      'src',
      'srcset',
      'action',
      'formaction',
      'xlink:href',
      'data',
      'poster',
      'background',
      'ping',
      'style',
    ]);
    const safeSchemes = new Set(['http:', 'https:', 'mailto:', 'blob:']);
    const problems: string[] = [];
    for (const element of g.document.querySelectorAll('*')) {
      const tag = element.tagName.toLowerCase();
      if (banned.has(tag)) problems.push(`<${tag}>`);
      if (tag === 'script') {
        const src = element.getAttribute('src');
        if (src === null) problems.push('inline <script>');
        else if (new URL(src, g.document.baseURI).origin !== g.location.origin) {
          problems.push(`<script src="${src}">`);
        }
      }
      if (tag === 'meta') {
        const equiv = element.getAttribute('http-equiv');
        if (equiv !== null && equiv.toLowerCase() !== 'content-security-policy') {
          problems.push(`<meta http-equiv="${equiv}">`);
        }
      }
      if (tag === 'link' && (element.getAttribute('href') ?? '').includes('evil.example')) {
        problems.push('<link> to evil.example');
      }
      if (tag === 'style' && (element.textContent ?? '').includes('evil.example')) {
        problems.push('<style> with evil.example');
      }
      if (tag === 'img' && element.getAttribute('src') === 'x') problems.push('<img src=x>');
      for (const attribute of element.attributes) {
        const name = attribute.name.toLowerCase();
        const value = attribute.value.replace(/[\s\p{Cc}]+/gu, '').toLowerCase();
        if (name.startsWith('on')) problems.push(`${tag}[${name}]`);
        if (name === 'srcdoc') problems.push(`${tag}[srcdoc]`);
        if (value.startsWith('javascript:') || value.startsWith('vbscript:')) {
          problems.push(`${tag}[${name}="${value.slice(0, 48)}"]`);
        }
        const linkLike =
          ((tag === 'a' || tag === 'area') && name === 'href') ||
          name === 'action' ||
          name === 'formaction';
        if (linkLike && value.startsWith('data:')) problems.push(`${tag}[${name}] data: URL`);
        if (urlAttributes.has(name) && value.includes('evil.example')) {
          problems.push(`${tag}[${name}] to evil.example`);
        }
      }
      if (tag === 'a' || tag === 'area') {
        const href = element.getAttribute('href');
        if (href !== null) {
          let scheme = 'invalid:';
          try {
            scheme = new URL(href, g.document.baseURI).protocol;
          } catch {
            // An unparsable href stays `invalid:`.
          }
          if (!safeSchemes.has(scheme)) problems.push(`${tag}[href="${href.slice(0, 48)}"]`);
        }
      }
    }
    return problems;
  });
}

/**
 * Nothing ran, nothing was injected, nothing opened and the policy never fired (but for the reports of `evalProbes`
 * deliberate `eval` probes, one per document policy).
 */
async function expectInert(
  page: Page,
  armed: Armed,
  errorGuard: ErrorGuard,
  baseline: PrototypeKeys,
  evalProbes = 0,
): Promise<void> {
  expect(await injectedMarkup(page), 'injected markup').toEqual([]);
  expect(await prototypeKeys(page), 'prototype pollution').toEqual(baseline);
  expect(
    await page.evaluate(
      () => typeof (globalThis as unknown as { __nenXssCanary?: unknown }).__nenXssCanary,
    ),
  ).toBe('undefined');
  expect(armed.tripped, 'payloads that ran (canary values)').toEqual([]);
  expect(armed.popups, 'popups').toEqual([]);
  const violations = errorGuard.cspViolations();
  expect(
    violations.map((violation) => violation.blockedURI),
    `CSP violations: ${JSON.stringify(violations)}`,
  ).toEqual(Array.from({ length: evalProbes * DOCUMENT_POLICIES.length }, () => 'eval'));
}

/** The baseline the later documents are compared with; enumerable prototype keys are pollution already. */
async function cleanBaseline(page: Page): Promise<PrototypeKeys> {
  const baseline = await prototypeKeys(page);
  expect(baseline.objectKeys).toEqual([]);
  expect(baseline.arrayKeys).toEqual([]);
  return baseline;
}

/** B13's one-time tips off (their toast sits outside any landmark until train 10). */
async function tipsOff(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const services = (globalThis as unknown as S1Window).__nen?.services?.services;
    if (services === undefined) throw new Error('Missing services hooks');
    await services.device.set('tips.enabled', false);
  });
}

async function currentNotebookId(page: Page): Promise<string> {
  const hash = await page.evaluate(
    () => (globalThis as unknown as { location: { hash: string } }).location.hash,
  );
  const match = /#\/n\/([^/?]+)/u.exec(hash);
  if (match?.[1] === undefined) throw new Error(`Not an editor route: ${hash}`);
  return decodeURIComponent(match[1]);
}

/** Picks a tool from the toolbar (or the More menu where it overflows); never re-taps the active tool. */
async function selectTool(page: Page, name: string): Promise<void> {
  const button = page.getByRole('button', { name, exact: true }).first();
  if (await button.isVisible()) {
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
    return;
  }
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name }).click();
}

/** Dispatches a paste of `html` (with a plain-text twin) on the focused element. */
async function pasteHtml(page: Page, html: string, text: string): Promise<void> {
  await page.evaluate(
    (input) => {
      interface PasteTarget {
        dispatchEvent(event: unknown): boolean;
      }
      const g = globalThis as unknown as {
        DataTransfer: new () => { setData(type: string, data: string): void };
        ClipboardEvent: new (type: string, init: Record<string, unknown>) => unknown;
        document: { activeElement: PasteTarget | null; body: PasteTarget };
      };
      const data = new g.DataTransfer();
      data.setData('text/html', input.html);
      data.setData('text/plain', input.text);
      const target = g.document.activeElement ?? g.document.body;
      target.dispatchEvent(
        new g.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    },
    { html, text },
  );
}

/** Records `window.open` calls (and opens nothing) before the app loads (B7's stub). */
async function stubWindowOpen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const g = globalThis as unknown as { open: unknown; __opened?: unknown[][] };
    const opened: unknown[][] = [];
    g.__opened = opened;
    g.open = (...args: unknown[]) => {
      opened.push(args);
      return null;
    };
  });
}

/** Client px of a point in page pt (top-left origin) on `pageId`; fails unless it lies inside the viewport. */
async function pagePoint(
  page: Page,
  pageId: string,
  x: number,
  y: number,
): Promise<{ x: number; y: number }> {
  const holder: { box: PageClientBox | null } = { box: null };
  await expect
    .poll(
      async () => {
        holder.box = await pageClientBox(page, pageId);
        return (holder.box?.width ?? 0) > 0;
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  if (holder.box === null) throw new Error(`Page ${pageId} is not mounted`);
  const point = ptToClient(holder.box, PAGE_PT, x, y);
  const vp = await viewportBox(page);
  const inside =
    point.x >= vp.x && point.x <= vp.x + vp.w && point.y >= vp.y && point.y <= vp.y + vp.h;
  expect(inside, `(${String(x)}, ${String(y)}) pt lands outside the viewport`).toBe(true);
  return point;
}

/** A one-finger tap (B12's touch path) at a client point. */
async function fingerTapAt(page: Page, client: { x: number; y: number }): Promise<void> {
  const vp = await viewportBox(page);
  const x = client.x - vp.x;
  const y = client.y - vp.y;
  await fingerSequence(page.locator('.viewport'), [
    { type: 'down', finger: 0, x, y, t: 0 },
    { type: 'up', finger: 0, x, y, t: 90 },
  ]);
}

/** `fonts.pdf` with every hostile thing a PDF can carry; each JavaScript payload writes its own canary number. */
async function hostilePdf(): Promise<Buffer> {
  const doc = await PDFDocument.load(pdfFixtureBytes('fonts.pdf'));
  doc.setTitle(PDF_TITLE);
  doc.addJavaScript('s1-document', 'this.__nenXssCanary = 21;');
  const page = doc.getPage(0);
  page.drawRectangle({ x: 72, y: 300, width: 468, height: 40, color: cmyk(0, 0, 0, 1) });
  const javaScript = (code: string): PDFDict =>
    doc.context.obj({ Type: 'Action', S: 'JavaScript', JS: PDFString.of(code) });
  doc.catalog.set(
    PDFName.of('OpenAction'),
    doc.context.register(javaScript('this.__nenXssCanary = 22;')),
  );
  page.node.set(
    PDFName.of('AA'),
    doc.context.obj({ O: doc.context.register(javaScript('this.__nenXssCanary = 23;')) }),
  );
  const link = (rect: readonly number[], action: PDFDict): void => {
    const annotation = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [...rect],
      Border: [0, 0, 0],
      A: action,
    });
    page.node.addAnnot(doc.context.register(annotation));
  };
  const uri = (target: string): PDFDict => doc.context.obj({ S: 'URI', URI: PDFString.of(target) });
  link(JS_LINK_RECT, uri('javascript:window.__nenXssCanary=24'));
  link(SAFE_LINK_RECT, uri('https://example.com/s1-safe'));
  link([72, 100, 272, 130], uri('data:text/html,<script>window.__nenXssCanary=25</script>'));
  link([300, 100, 500, 130], uri('file:///etc/passwd'));
  link([72, 60, 272, 90], doc.context.obj({ S: 'Launch', F: PDFString.of('calc.exe') }));
  link([300, 60, 500, 90], javaScript('this.__nenXssCanary = 26;'));
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

/** Library → New → Import PDF with an in-memory file. */
async function importPdfBuffer(page: Page, name: string, buffer: Buffer): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Import PDF' }).click();
  await (await chooser).setFiles({ name, mimeType: 'application/pdf', buffer });
}

/** App ready and both B10 clients installed. */
async function waitForSearch(page: Page): Promise<void> {
  await waitForAppReady(page);
  await page.waitForFunction(() => {
    const services = (globalThis as unknown as S1Window).__nen?.services?.services;
    return services?.search !== undefined && services.recognition !== undefined;
  });
}

function notebookMatches(page: Page, text: string): Promise<number> {
  return page.evaluate(async (q) => {
    const search = (globalThis as unknown as S1Window).__nen?.services?.services.search;
    if (search === undefined) return -1;
    const result = await search.query(q);
    return result === null ? -1 : result.counts.notebooks;
  }, text);
}

async function waitForSwActive(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const nav = (
      globalThis as unknown as {
        navigator: { serviceWorker: { ready: Promise<{ active: { state: string } | null }> } };
      }
    ).navigator;
    const registration = await nav.serviceWorker.ready;
    const deadline = Date.now() + 30_000;
    while (registration.active?.state !== 'activated' && Date.now() < deadline) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 100);
      });
    }
  });
}

function isControlled(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      (globalThis as unknown as { navigator: { serviceWorker: { controller: unknown } } }).navigator
        .serviceWorker.controller !== null,
  );
}

interface EvalProbe {
  /** `EvalError` when the policy refused the call, `ran` when it did not. */
  result: string;
  /** The policy behind each violation report, sorted: `header`, `meta`, or the reported policy text. */
  reportedBy: string[];
}

/**
 * Runs indirect `eval` in the window; the policy must refuse it. The call waits one timer turn first: code that
 * DevTools evaluates may call `eval` despite the policy (CDP's `allowUnsafeEvalBlockedByCSP`), so the probe runs
 * later, as page code. It then waits (up to 5 s) for one violation report per document policy and names the policy
 * behind each report.
 */
function windowEval(page: Page): Promise<EvalProbe> {
  return page.evaluate(
    async ({ header, meta, expected }) => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
      const g = globalThis as unknown as {
        eval: (code: string) => unknown;
        addEventListener: (type: string, listener: (event: unknown) => void) => void;
        removeEventListener: (type: string, listener: (event: unknown) => void) => void;
      };
      const normalise = (policy: string): string =>
        policy
          .replace(/\s+/gu, ' ')
          .replace(/[\s;]+$/u, '')
          .trim();
      const reportedBy: string[] = [];
      const listener = (event: unknown): void => {
        const raw = (event as { originalPolicy?: unknown }).originalPolicy;
        const policy = normalise(typeof raw === 'string' ? raw : '');
        if (policy === normalise(header)) reportedBy.push('header');
        else if (policy === normalise(meta)) reportedBy.push('meta');
        else reportedBy.push(policy);
      };
      g.addEventListener('securitypolicyviolation', listener);
      let result: string;
      const run = g.eval;
      try {
        run('1 + 1');
        result = 'ran';
      } catch (error) {
        result = error instanceof Error ? error.name : 'threw';
      }
      const deadline = Date.now() + 5000;
      while (reportedBy.length < expected && Date.now() < deadline) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 50);
        });
      }
      g.removeEventListener('securitypolicyviolation', listener);
      return { result, reportedBy: reportedBy.sort() };
    },
    { header: HTTP_CSP_POLICY, meta: CSP_POLICY, expected: DOCUMENT_POLICIES.length },
  );
}

/**
 * `windowEval`, expecting `EvalError` and one more `eval` violation report from each document policy: the header
 * refuses string evaluation on its own, and so does the `<meta>` copy.
 */
async function windowEvalBlocked(page: Page, errorGuard: ErrorGuard): Promise<string> {
  errorGuard.allowCspViolation('eval');
  const before = errorGuard.cspViolations().length;
  const { result, reportedBy } = await windowEval(page);
  expect(
    result,
    `indirect eval in the window (CSP violations: ${JSON.stringify(errorGuard.cspViolations())})`,
  ).toBe('EvalError');
  expect(reportedBy, 'the policies that reported the refused eval').toEqual([...DOCUMENT_POLICIES]);
  await expect
    .poll(() =>
      errorGuard
        .cspViolations()
        .slice(before)
        .map((violation) => violation.blockedURI),
    )
    .toEqual(DOCUMENT_POLICIES.map(() => 'eval'));
  return result;
}

test.describe('S1 security journey, service workers blocked', () => {
  test.use({ serviceWorkers: 'block' });

  test('[SEC-2] hostile titles, tag names, ink and pasted HTML stay inert under the header policy', async ({
    page,
    context,
    baseURL,
    errorGuard,
  }) => {
    const origin = appOrigin(baseURL);
    const armed = await arm(page, context, origin, { blockOutside: true });
    await gotoWithPolicy(page, './');
    await tipsOff(page);
    const baseline = await cleanBaseline(page);

    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New notebook' }).click();
    await page.getByRole('textbox', { name: /title/i }).fill(TITLE);
    await page.getByRole('button', { name: 'Create notebook' }).click();
    await waitForEditor(page);
    const notebookId = await currentNotebookId(page);
    expect(await injectedMarkup(page)).toEqual([]);

    const tagId = await page.evaluate(
      async (input) => {
        const services = (globalThis as unknown as S1Window).__nen?.services?.services;
        if (services === undefined) throw new Error('Missing services hooks');
        const created = { id: '' };
        services.library.doc.transact(() => {
          created.id = services.library.accessor.tags.create({
            name: input.name,
            color: input.color,
          }).id;
          services.library.accessor.notebooks.addTag(input.notebookId, created.id);
        }, 'local');
        await services.docStore.flush();
        return created.id;
      },
      { notebookId, name: TAG_NAME, color: TAG_COLOR },
    );

    await selectTool(page, 'Pen');
    const stroke: PenStrokePoint[] = Array.from({ length: 17 }, (_, i) => ({
      x: 240 + i * 10,
      y: 460 + i * 4,
      pressure: 0.5,
      delayMs: 8,
    }));
    await drawPenStroke(page, page.locator('.viewport'), stroke, { mode: 'synthetic' });
    await expect.poll(() => strokeCount(page)).toBe(1);

    await selectTextTool(page);
    const editable = await insertBoxAt(page, 200, 200);
    await pasteHtml(page, PASTE_HTML, 'Safe link');
    await expect(editable).toContainText('Safe link');
    await expect(editable).toContainText('ok link');
    const hrefs: string[] = [];
    for (const anchor of await editable.locator('a[href]').all()) {
      hrefs.push((await anchor.getAttribute('href')) ?? '');
    }
    expect(hrefs.sort()).toEqual(['https://example.com/ok', 'https://example.com/safe']);
    expect(await injectedMarkup(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
    await expect(page.locator('.text-layer', { hasText: 'Safe link' }).first()).toBeVisible();
    expect(await injectedMarkup(page)).toEqual([]);

    await page.goto('./#/');
    await expect(notebookCard(page, TITLE)).toBeVisible();
    await page.goto(`./#/tag/${encodeURIComponent(tagId)}`);
    await expect(page.getByText(TAG_NAME, { exact: true }).first()).toBeVisible();
    await expect(notebookCard(page, TITLE)).toBeVisible();

    expect(outside(armed.requests, [origin])).toEqual([]);
    expect(armed.blocked).toEqual([]);
    expect(modelRequests(armed.requests)).toEqual([]);
    await expectInert(page, armed, errorGuard, baseline);
  });

  test('[SEC-3] a hostile PDF and hostile image files import inert; links ask first and scripts never run', async ({
    page,
    context,
    baseURL,
    browserName,
    errorGuard,
  }, testInfo) => {
    const origin = appOrigin(baseURL);
    const armed = await arm(page, context, origin, { blockOutside: true });
    await stubWindowOpen(page);
    await gotoWithPolicy(page, './#/');
    await tipsOff(page);
    const baseline = await cleanBaseline(page);

    await importPdfBuffer(page, `${PDF_STEM}.pdf`, await hostilePdf());
    const notebookId = await waitForImportedEditor(page);
    await expect(page.getByTestId('pdf-host-pills')).toHaveCount(0, { timeout: 60_000 });
    await expect.poll(() => darkPixelBox(page), { timeout: 30_000 }).not.toBeNull();
    const summary = (await notebookSummaries(page)).find((n) => n.notebookId === notebookId);
    const pageId = summary?.pageIds[0];
    if (summary === undefined || pageId === undefined) throw new Error('The PDF has no page');
    expect([PDF_TITLE, PDF_STEM]).toContain(summary.title);
    expect(await injectedMarkup(page)).toEqual([]);

    if (browserName === 'chromium') {
      // B7 taps PDF links on Chromium only (B12's touch path).
      const prompt = page.getByRole('dialog', { name: 'Open this link?' });
      const safe = await pagePoint(page, pageId, SAFE_LINK_TAP.x, SAFE_LINK_TAP.y);
      await expect(async () => {
        await fingerTapAt(page, safe);
        await expect(prompt).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 20_000 });
      await expect(prompt.getByTestId('pdf-link-label')).toHaveText('example.com');
      await prompt.getByRole('button', { name: 'Open link' }).click();
      await expect(prompt).toHaveCount(0);
      const hostile = await pagePoint(page, pageId, JS_LINK_TAP.x, JS_LINK_TAP.y);
      for (let tap = 0; tap < 3; tap += 1) await fingerTapAt(page, hostile);
      await page.waitForTimeout(1_500);
      await expect(prompt).toHaveCount(0);
      expect(
        await page.evaluate(() => (globalThis as unknown as { __opened?: unknown[][] }).__opened),
      ).toEqual([['https://example.com/s1-safe', '_blank', 'noopener,noreferrer']]);
    }

    // The policy reached the document and pdf.js's worker script.
    expect(armed.routed.some((entry) => entry.startsWith('document '))).toBe(true);
    expect(armed.routed.some((entry) => /\/assets\/pdf\.worker[^/]*\.m?js$/u.test(entry))).toBe(
      true,
    );
    testInfo.annotations.push({
      type: 's1-pdf-assets',
      description: armed.routed.filter((entry) => entry.includes('pdfjs/')).join(' | ') || 'none',
    });

    const photo = await makeImage(page, {
      name: PHOTO_NAME,
      mime: 'image/jpeg',
      exif: { gps: true, orientation: 6 },
    });
    await insertViaPicker(page, [photo]);
    await expectImageCount(page, 1);
    const stored = (await imageItems(page))[0];
    if (stored === undefined) throw new Error('The photo was not stored');
    const bytes = await blobBytes(page, stored.blob);
    expect(bytes).not.toBeNull();
    expect(bytes?.includes(Buffer.from('Exif\0\0', 'latin1'))).toBe(false);

    await insertViaPicker(page, [
      { name: POLYGLOT_NAME, mimeType: 'image/png', buffer: Buffer.from(POLYGLOT_SVG) },
    ]);
    await expect(page.getByTestId('nen-toast-pill')).toContainText(
      `Couldn't import "${POLYGLOT_NAME}" — the file appears damaged or unsupported.`,
    );
    await expectImageCount(page, 1);
    expect(await injectedMarkup(page)).toEqual([]);

    await page.goto('./#/');
    await expect(notebookCard(page, summary.title)).toBeVisible();
    expect(outside(armed.requests, [origin])).toEqual([]);
    expect(armed.blocked).toEqual([]);
    expect(modelRequests(armed.requests)).toEqual([]);
    await expectInert(page, armed, errorGuard, baseline);

    // pdf.js's worker runs under its own copy of the policy: WebAssembly compiles, eval does not.
    await page.goto(`./#/n/${encodeURIComponent(notebookId)}`);
    await waitForEditor(page);
    const pdfWorker = () => page.workers().find((worker) => worker.url().includes('pdf.worker'));
    await expect.poll(() => pdfWorker()?.url() ?? '', { timeout: 30_000 }).toMatch(/pdf\.worker/u);
    const worker = pdfWorker();
    if (worker === undefined) throw new Error('No pdf.js worker');
    errorGuard.allowCspViolation('eval');
    const probe = await worker.evaluate(async () => {
      const g = globalThis as unknown as {
        eval: (code: string) => unknown;
        WebAssembly: { compile(bytes: Uint8Array): Promise<unknown> };
      };
      let wasm = 'compiled';
      try {
        await g.WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
      } catch (error) {
        wasm = error instanceof Error ? error.name : 'threw';
      }
      let evaluated = 'ran';
      // After an await, as in `windowEval`: DevTools may let its own evaluation call eval.
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
      const run = g.eval;
      try {
        run('1 + 1');
      } catch (error) {
        evaluated = error instanceof Error ? error.name : 'threw';
      }
      return { wasm, evaluated };
    });
    expect(probe).toEqual({ wasm: 'compiled', evaluated: 'EvalError' });
  });

  test('[SEC-2] search results and a .nenbackup round trip keep hostile titles as text', async ({
    page,
    context,
    baseURL,
    errorGuard,
  }) => {
    const origin = appOrigin(baseURL);
    const armed = await arm(page, context, origin, { blockOutside: true });
    await gotoWithPolicy(page, './#/');
    await tipsOff(page);
    const baseline = await cleanBaseline(page);
    const seeded: { readonly notebookId: string; readonly title: string }[] = [];
    for (const title of SEARCH_TITLES) {
      seeded.push({ notebookId: (await seedNotebook(page, title)).notebookId, title });
    }

    await waitForSearch(page);
    // Settle the index first: the Library's own query supersedes any test query once the box has text.
    await expect
      .poll(() => notebookMatches(page, 'quokka'), { timeout: 60_000 })
      .toBeGreaterThanOrEqual(2);
    const searchBox = page.getByRole('searchbox', { name: 'Search notebooks' });
    await searchBox.fill('quokka');
    const group = page.locator('section[aria-labelledby="b10-group-notebooks"]');
    for (const { notebookId, title } of seeded) {
      const row = group.locator(`a[href="#/n/${encodeURIComponent(notebookId)}"]`);
      await expect(row).toContainText(title);
      await expect(row.locator('mark').first()).toHaveText(/quokka/i);
    }
    expect(await injectedMarkup(page)).toEqual([]);
    await searchBox.fill(SEARCH_QUERY);
    await expect(searchBox).toHaveValue(SEARCH_QUERY);
    expect(await injectedMarkup(page)).toEqual([]);
    await searchBox.fill('');

    await page.waitForFunction(
      () => typeof (globalThis as unknown as S1Window).__nen?.sync?.exportBackup === 'function',
    );
    const backup = await page.evaluate(async () => {
      const sync = (globalThis as unknown as S1Window).__nen?.sync;
      if (sync?.exportBackup === undefined) throw new Error('Missing exportBackup');
      return sync.exportBackup();
    });
    expect(backup.notebooks).toBe(2);
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('menuitem', { name: 'Import .nen notebook' }).click();
    await (
      await chooser
    ).setFiles({
      name: backup.filename,
      mimeType: 'application/zip',
      buffer: Buffer.from(backup.base64, 'base64'),
    });
    await expect(page.getByTestId('nen-toast-pill')).toContainText('Imported 2 notebooks.');
    expect(await notebookTitles(page)).toEqual(
      [...SEARCH_TITLES, ...SEARCH_TITLES].sort((a, b) => a.localeCompare(b)),
    );
    for (const title of SEARCH_TITLES) await expect(notebookCard(page, title)).toHaveCount(2);

    expect(outside(armed.requests, [origin])).toEqual([]);
    expect(armed.blocked).toEqual([]);
    expect(modelRequests(armed.requests)).toEqual([]);
    await expectInert(page, armed, errorGuard, baseline);
  });

  test('[SEC-7] hash routes with markup and prototype keys fall back safely; the window refuses eval', async ({
    page,
    context,
    baseURL,
    errorGuard,
  }) => {
    errorGuard.allowConsoleError('[editor] failed to open notebook');
    // T14q: each probe leaves the page with `page.goto('about:blank')`. As the page hides, the scheduler runs its
    // pending waits at once (`src/lib/scheduler/index.ts`), so the library can start its lazy `thumbs` chunk
    // (`src/features/templates/thumbnails.ts`) just before the navigation cancels it, and WebKit reports that
    // cancelled load as a pageerror (C3 gate, ticket 235; docs/KNOWN_ISSUES.md). The old document is
    // gone and every probe checks the next one, so only this exact load and reason is allowed. Playwright
    // WebKit turns the console error into a pageerror and splits its text at the first colon
    // (`splitErrorMessage`), so the guard sees "Cannot load http: /localhost:<port>/assets/..." (a space after
    // `http:` and one slash), not the URL as WebKit wrote it.
    errorGuard.allowPageError(
      /^Cannot load http: \/+localhost:\d+\/assets\/thumbs-[\w.-]+\.js due to access control checks\.?$/,
    );
    const origin = appOrigin(baseURL);
    const armed = await arm(page, context, origin, { blockOutside: true });
    await gotoWithPolicy(page, './#/');
    await tipsOff(page);
    const baseline = await cleanBaseline(page);
    const { notebookId } = await seedNotebook(page, 'Route target');
    const libraryHeading = page.getByRole('heading', { level: 1, name: 'All notebooks' });
    const query = '"><svg onload=window.__nenXssCanary=47>';
    const probes: readonly { readonly hash: string; readonly check: () => Promise<void> }[] = [
      {
        hash: `#/n/${encodeURIComponent('<script>window.__nenXssCanary=40</script>')}`,
        check: async () => {
          await expect(libraryHeading).toBeVisible();
          await expect(liveRegion(page)).toContainText('Notebook not found');
        },
      },
      {
        hash: '#/n/<script>window.__nenXssCanary=41</script>',
        check: () => expect(libraryHeading).toBeVisible(),
      },
      {
        hash: `#/n/${encodeURIComponent(notebookId)}?page=${encodeURIComponent('<img src=x onerror=window.__nenXssCanary=42>')}`,
        check: () => waitForEditor(page),
      },
      {
        hash: '#/n/__proto__',
        check: async () => {
          await expect(libraryHeading).toBeVisible();
          await expect(liveRegion(page)).toContainText('Notebook not found');
        },
      },
      {
        hash: '#/tag/__proto__',
        check: () =>
          expect(page.getByRole('heading', { name: 'No notebooks with this tag' })).toBeVisible(),
      },
      {
        hash: '#/view/constructor',
        check: () =>
          expect(
            page.getByRole('heading', { level: 1, name: 'Smart view not found' }),
          ).toBeVisible(),
      },
      {
        hash: `#/?q=${encodeURIComponent(query)}`,
        check: () =>
          expect(page.getByRole('searchbox', { name: 'Search notebooks' })).toHaveValue(query),
      },
      {
        hash: `#/settings/${encodeURIComponent('<img src=x onerror=window.__nenXssCanary=48>')}`,
        check: () => expect(page.getByTestId('settings-done')).toBeVisible(),
      },
    ];
    for (const probe of probes) {
      await test.step(probe.hash, async () => {
        await page.goto('about:blank');
        await gotoWithPolicy(page, `./${probe.hash}`);
        await probe.check();
        expect(await injectedMarkup(page)).toEqual([]);
        expect(await prototypeKeys(page)).toEqual(baseline);
      });
    }

    expect(outside(armed.requests, [origin])).toEqual([]);
    expect(armed.blocked).toEqual([]);
    await expectInert(page, armed, errorGuard, baseline);

    // Last, as it fires the policy on purpose: string evaluation is refused in the window.
    expect(await windowEvalBlocked(page, errorGuard)).toBe('EvalError');
    expect(errorGuard.cspViolations().map((violation) => violation.blockedURI)).toEqual(
      DOCUMENT_POLICIES.map(() => 'eval'),
    );
  });

  test('[SEC-1] signed in, only the mocked Google origins are reached and no token leaks', async ({
    page,
    context,
    baseURL,
    errorGuard,
  }) => {
    // The revoked token's last requests may answer 401.
    errorGuard.allowConsoleError(EXPECTED_HTTP_ERRORS);
    const origin = appOrigin(baseURL);
    const world = await createSyncWorld({ origin });
    await world.connect(context);
    const armed = await arm(page, context, origin, { blockOutside: false });
    await gotoWithPolicy(page, './');
    await tipsOff(page);
    const baseline = await cleanBaseline(page);
    const { notebookId } = await seedNotebook(page, SIGNED_IN_TITLE);
    expect((await syncView(page)).state).toBe('off');

    await signIn(page);
    expect(world.authorizeLog).toHaveLength(1);
    const params = world.authorizeLog.at(0)?.searchParams ?? new URLSearchParams();
    expect(params.get('client_id')).toBe(E2E_CLIENT_ID);
    expect(params.get('response_type')).toBe('token');
    expect(params.get('redirect_uri')).toBe(`${origin}/`);
    expect(params.get('prompt')).toBe('select_account');
    expect(params.get('include_granted_scopes')).toBe('true');
    // R1: Drive's per-file scope plus sign-in identity, nothing broader.
    expect(params.get('scope')?.split(' ').sort()).toEqual([DRIVE_SCOPE, 'email', 'openid'].sort());
    expect(params.get('state')?.length ?? 0).toBeGreaterThanOrEqual(16);

    await expectSyncState(page, 'synced');
    expect((await syncView(page)).auth).toEqual({ status: 'verified', email: ACCOUNT_A.email });
    await expectOnDrive(world, ACCOUNT_A, `nb:${notebookId}`);
    await expect(notebookCard(page, SIGNED_IN_TITLE)).toBeVisible();

    const secrets = world.tokens.map((issued) => issued.token);
    expect(secrets).toHaveLength(1);
    const surfaces = await tokenSurfaces(page);
    expect(surfaces.location).toBe(`${origin}/#/`);
    expect(leakingSurfaces(surfaces, secrets)).toEqual([]);
    // Only Google's redirect puts the token in a URL, in the fragment, which no request sends.
    const sentWithToken = armed.requests
      .map((request) => request.url.split('#')[0] ?? '')
      .filter((url) => url.includes('access_token') || secrets.some((s) => url.includes(s)));
    expect(sentWithToken).toEqual([]);
    expect(outside(armed.requests, [origin, ...GOOGLE_ORIGINS])).toEqual([]);
    expect(world.escaped).toEqual([]);

    // B13's install coach mark floats over the Sync card's buttons outside the installed app (a known issue).
    await page.evaluate(async () => {
      const services = (globalThis as unknown as S1Window).__nen?.services?.services;
      if (services === undefined) throw new Error('Missing services hooks');
      await services.device.set('pwa.installDismissed', true);
    });
    await openSyncPanel(page);
    await page.getByRole('button', { name: 'Sync settings' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Sign out of Google Drive?' });
    await confirm.getByRole('button', { name: 'Sign out' }).click();
    await expectSyncState(page, 'off');
    await expect.poll(() => world.revoked).toEqual([secrets[0]]);
    const revokes = armed.requests.filter((request) => request.url.includes('/revoke'));
    expect(revokes.length).toBeGreaterThan(0);
    for (const request of revokes) expect(new URL(request.url).search).toBe('');
    await page.getByTestId('settings-done').click();

    expect(leakingSurfaces(await tokenSurfaces(page), secrets)).toEqual([]);
    expect(outside(armed.requests, [origin, ...GOOGLE_ORIGINS])).toEqual([]);
    expect(world.escaped).toEqual([]);
    expect(modelRequests(armed.requests)).toEqual([]);
    await expectInert(page, armed, errorGuard, baseline);
  });

  test('[SEC-1] an OAuth fragment leaves the address bar even when local storage fails or never opens (S1 fix round 1)', async ({
    page,
    context,
    baseURL,
  }) => {
    const origin = appOrigin(baseURL);
    const token = 'ya29.s1-fix1-boot-token';
    const fragment = `#access_token=${token}&token_type=Bearer&expires_in=3599&state=s1fix1`;

    // A locked-down profile: opening the app's database throws a SecurityError, so boot ends on its failure screen.
    await page.addInitScript(() => {
      // The prototype, not an expando on the instance, which WebKit can drop (as in b2w-boot.spec.ts).
      const proto = (globalThis as unknown as S1IdbGlobal).IDBFactory.prototype;
      const open = proto.open;
      proto.open = function (this: unknown, name: string, version?: number): S1IdbRequest {
        if (name === 'notenoughnotes') {
          throw new DOMException('S1 fix round 1: storage refused', 'SecurityError');
        }
        return version === undefined ? open.call(this, name) : open.call(this, name, version);
      };
    });
    await page.goto(`./${fragment}`);
    await expect(page.getByTestId('nen-boot-failure')).toBeVisible();
    await expect(page).toHaveURL(`${origin}/#/`);
    expect(leakingSurfaces(await tokenSurfaces(page), [token])).toEqual([]);

    // An older connection that never closes blocks the upgrade forever: the store never opens and boot stays on the
    // splash.
    const held = await context.newPage();
    try {
      await held.addInitScript(() => {
        const g = globalThis as unknown as S1IdbGlobal;
        const proto = g.IDBFactory.prototype;
        const open = proto.open;
        const first = open.call(g.indexedDB, 'nen-s1-hold', 1);
        first.addEventListener('success', () => {
          g.__nenS1Hold = first.result as NonNullable<S1IdbGlobal['__nenS1Hold']>;
        });
        proto.open = function (this: unknown, name: string, version?: number): S1IdbRequest {
          if (name === 'notenoughnotes') return open.call(this, 'nen-s1-hold', 2);
          return version === undefined ? open.call(this, name) : open.call(this, name, version);
        };
      });
      await held.goto(`./${fragment}`);
      await expect(held.getByTestId('nen-splash')).toBeVisible();
      await expect(held).toHaveURL(`${origin}/#/`);
      expect(leakingSurfaces(await tokenSurfaces(held), [token])).toEqual([]);
      // The holding connection is still open at version 1: the app's upgrade never ran.
      expect(
        await held.evaluate(() => {
          const hold = (globalThis as unknown as S1IdbGlobal).__nenS1Hold;
          return hold === undefined ? null : { name: hold.name, version: hold.version };
        }),
      ).toEqual({ name: 'nen-s1-hold', version: 1 });
    } finally {
      await held.close();
    }
  });
});

test.describe('S1 security journey, service worker on', () => {
  test('[SEC-9] the service worker keeps to its scope, caches only same-origin files and keeps the policy offline', async ({
    page,
    context,
    baseURL,
    browserName,
    errorGuard,
  }) => {
    const origin = appOrigin(baseURL);
    const options: ArmOptions = { blockOutside: true };
    const armed = await arm(page, context, origin, options);
    await gotoWithPolicy(page, './');
    const baseline = await cleanBaseline(page);
    await waitForSwActive(page);
    const registration = await page.evaluate(async () => {
      const nav = (
        globalThis as unknown as {
          navigator: {
            serviceWorker: {
              getRegistration(): Promise<
                { scope: string; active: { scriptURL: string } | null } | undefined
              >;
            };
          };
        }
      ).navigator;
      const found = await nav.serviceWorker.getRegistration();
      return found === undefined ? null : { scope: found.scope, script: found.active?.scriptURL };
    });
    expect(registration).toEqual({ scope: `${origin}/`, script: `${origin}/sw.js` });

    if (browserName === 'chromium') {
      // Playwright WebKit aborts offline navigations before the worker answers (as [APP-1] notes).
      await page.reload(); // the first load is not controlled (clientsClaim: false)
      await waitForAppReady(page);
      expect(await isControlled(page)).toBe(true);
      errorGuard.allowConsoleError(EXPECTED_OFFLINE_ERRORS);
      // The routes' copies come from Playwright, which offline emulation does not stop: drop them while offline.
      await context.unrouteAll({ behavior: 'wait' });
      await context.setOffline(true);
      try {
        // The precached document keeps the headers it was installed with.
        await gotoWithPolicy(page, './');
        await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();
        expect(await windowEvalBlocked(page, errorGuard)).toBe('EvalError');
        await page.goto('./s1/deep/link');
        await waitForAppReady(page);
        for (const path of OFFLINE_PROBES) {
          const status = await page.goto(path).then(
            (response) => response?.status() ?? 0,
            () => -1,
          );
          expect(status, `${path} is never answered from the cache`).toBe(-1);
        }
      } finally {
        await context.setOffline(false);
      }
      await installRoutes(context, armed, options);
      await gotoWithPolicy(page, './');
    }

    const cached = await page.evaluate(async () => {
      const g = globalThis as unknown as {
        caches: {
          keys(): Promise<string[]>;
          open(name: string): Promise<{ keys(): Promise<readonly { url: string }[]> }>;
        };
      };
      const entries: string[] = [];
      for (const name of await g.caches.keys()) {
        for (const request of await (await g.caches.open(name)).keys()) entries.push(request.url);
      }
      return entries;
    });
    expect(cached.length).toBeGreaterThan(0);
    expect(cached.filter((url) => new URL(url).origin !== origin)).toEqual([]);
    expect(
      cached.filter((url) =>
        /\/(?:models|ort)\/|\.map$|\/_headers$|\/harness\.html$/u.test(new URL(url).pathname),
      ),
    ).toEqual([]);

    expect(outside(armed.requests, [origin])).toEqual([]);
    expect(armed.blocked).toEqual([]);
    // The offline leg opens two model paths on purpose; the app itself asks for no model file.
    const probeUrls: string[] = OFFLINE_PROBES.map((path) => new URL(path, `${origin}/`).href);
    expect(modelRequests(armed.requests).filter((url) => !probeUrls.includes(url))).toEqual([]);
    await expectInert(page, armed, errorGuard, baseline, browserName === 'chromium' ? 1 : 0);
  });
});
