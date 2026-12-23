/**
 * B10: search, handwriting recognition and Convert to text.
 *
 * - [SRCH-1] Library search over titles, tags, typed text and PDF text: grouped rows, filter counts, one announcement
 *   per result change, and a row that opens its page with the Find bar on the hit. The Find bar itself: ⌘F,
 *   highlights, a first match brought out from under the bar, ⌘G and ⇧⌘G, announcements, boxes that stay on their
 *   words at 50 %, 100 % and 400 % and after a scroll, and Escape. The `@layout` cases run at 1180, 1366, 1024, 507
 *   and 320 pt (two rows there): the Find bar, the result states (hits, indexing, partial, empty) with the opt-in
 *   banner, and the Convert offer, each in both themes.
 * - [SRCH-2] The handwriting model is opt-in. No model, ORT or recognition-worker byte loads before the user asks.
 *   The download shows progress, Cancel stores nothing, every file comes from our own origin, Remove deletes it all,
 *   and once cached, recognition sends no request, offline included.
 * - [SEL-3] Convert to text: the download offer without a model, then a real conversion that Undo reverts.
 *
 * The model cases need the TrOCR and ORT files under `public/` (spec R6). Without them they skip with the hint
 * "run npm run fetch:models" and never fail; after fetching, rebuild with `npm run build:e2e`.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expectNoAxeViolations } from './support/axe.ts';
import { editorViewport, openNotebook, strokeCount } from './support/editor.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { wordBytes } from './support/handwriting.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { shot } from './support/shot.ts';
import { insertBoxAt, selectTextTool } from './support/text.ts';
import {
  expect,
  test,
  waitForAppReady,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo,
} from './support/test.ts';
import { ctrlWheel } from './support/zoom.ts';

interface LockPart {
  readonly name: string;
  readonly bytes: number;
}

interface LockFile {
  readonly name: string;
  readonly bytes: number;
  readonly parts: readonly LockPart[];
}

interface ModelsLock {
  readonly ort: { readonly version: string; readonly files: readonly LockFile[] };
  readonly model: {
    readonly id: string;
    readonly revision: string;
    readonly files: readonly LockFile[];
  };
}

function byCodepoint(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = JSON.parse(
  readFileSync(path.join(ROOT, 'scripts', 'models.lock.json'), 'utf8'),
) as ModelsLock;
const ORT_DIR = `ort/${LOCK.ort.version}/`;
const MODEL_DIR = `models/${LOCK.model.id}/${LOCK.model.revision}/`;
/** Every cached part, relative to the app's base URL, in code-point order. */
const EXPECTED_CACHE_PATHS = [
  ...LOCK.ort.files.flatMap((file) => file.parts.map((part) => `${ORT_DIR}${part.name}`)),
  ...LOCK.model.files.flatMap((file) => file.parts.map((part) => `${MODEL_DIR}${part.name}`)),
].sort(byCodepoint);
const TOTAL_BYTES = [...LOCK.ort.files, ...LOCK.model.files].reduce(
  (sum, file) => sum + file.bytes,
  0,
);
const HAS_MODELS = EXPECTED_CACHE_PATHS.every((p) => existsSync(path.join(ROOT, 'public', p)));
const BUILT_MODELS = EXPECTED_CACHE_PATHS.every((p) => existsSync(path.join(ROOT, 'dist-e2e', p)));
const FETCH_HINT = 'Model files are missing: run npm run fetch:models';
const REBUILD_HINT =
  'dist-e2e has no model files: run npm run build:e2e after npm run fetch:models';
/** The R7 `{size}` the UI shows (the download total in whole MB). */
const SIZE = `${String(Math.round(TOTAL_BYTES / 1e6))} MB`;
const MODEL_PROJECTS = ['chromium-landscape', 'webkit-landscape'];
/** The `@layout` widths: 1180 (Chromium), 1366, 1024, 507 (Split View) and 320 (Slide Over). */
const LAYOUT_PROJECTS = [
  'chromium-landscape',
  'webkit-pro13',
  'webkit-1024',
  'webkit-split',
  'webkit-slim',
];
/** The engine's Ctrl+wheel zoom per wheel pixel (`WHEEL_ZOOM_FACTOR`, src/engine/camera/constants.ts). */
const WHEEL_ZOOM_FACTOR = 0.01;
/** Below this width the app is compact (`BREAKPOINT_PX.medium`) and a popover shows as a bottom sheet. */
const COMPACT_BELOW_PX = 507;
const PDF_FIXTURE: unknown = JSON.parse(
  readFileSync(path.join(ROOT, 'e2e', 'fixtures', 'search', 'pdf-text-page.json'), 'utf8'),
);
/** Model and ORT files, plus the recognition worker and its ORT chunks. */
const MODEL_RE =
  /\/(?:models|ort)\/|\/assets\/(?:recognition|ort|ort\.wasm\.min)-[\w-]+\.js(?:[?#]|$)/;
/** Model and ORT files only (never precached; B14's globIgnores keep them out). */
const MODEL_FILE_RE = /\/(?:models|ort)\//;
/** The encoder's first part, fetched right after the ORT files (the review's captive-portal probe, issue 1). */
const ENCODER_PART0 = `${MODEL_DIR}encoder_model_quantized.onnx.part0`;
/** A small one-part model file, for a cache hit. */
const CONFIG_FILE = LOCK.model.files.find((file) => file.name === 'config.json');
/** ORT's wasm binary and its glue module, wherever they are asked for. */
const ORT_FILE_RE = /\/ort-wasm[^/?#]*\.(?:wasm|mjs)(?:[?#]|$)/;
const LIBRARY_ANNOUNCE = /matches? found|^No matches for/;
const FIND_ANNOUNCE = /^\d+ of \d+$|^0 matches$/;
/** The light papers' own lavender and amber (`--ink-lavender`, `--ink-ochre`), in either theme. */
const FRAME_ON_LIGHT_PAPER = 'rgb(113, 81, 184)';
const BORDER_ON_LIGHT_PAPER = 'rgb(141, 89, 0)';
/** The light papers' graphite (`--ink-graphite`, 7.81:1 on white), in either theme. */
const GRAPHITE_ON_LIGHT_PAPER = 'rgb(84, 79, 102)';

// A trace records every response body, so each 83 MB model download would be copied out of the browser and into
// the report. Playwright allows `trace` only at file level (it forces a new worker), so the whole file goes without.
test.use({ trace: 'off' });

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface QueryCounts {
  readonly all: number;
  readonly notebooks: number;
  readonly textPdf: number;
  readonly handwriting: number;
}

interface RecognitionStateLike {
  readonly kind: string;
  readonly done?: number;
  readonly total?: number;
}

/** A recognition state as sampled in the page (`-1` when the state has no such field). */
interface StateSample {
  readonly kind: string;
  readonly done: number;
  readonly total: number;
}

interface YMapLike {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

interface YDocLike {
  getMap(name: string): YMapLike;
  transact(fn: () => void, origin?: unknown): void;
}

interface ObjectStoreLike {
  put(value: unknown, key: unknown): Promise<unknown>;
  count(range?: unknown): Promise<number>;
}

interface TxLike {
  objectStore(name: string): ObjectStoreLike;
}

interface B10Services {
  readonly store: {
    tx<T>(
      stores: readonly string[],
      mode: 'readonly' | 'readwrite',
      fn: (t: TxLike) => Promise<T>,
    ): Promise<T>;
  };
  readonly docStore: {
    open(id: string): Promise<YDocLike>;
    release(id: string): void;
    flush(): Promise<void>;
  };
  readonly device: { get(key: string): unknown; set(key: string, value: unknown): Promise<void> };
  readonly keymap: { whenLoaded(): Promise<void>; readonly platform: string };
  readonly library: {
    readonly doc: { transact(fn: () => void, origin: string): void };
    readonly accessor: {
      readonly tags: {
        list(): readonly { readonly id: string; readonly name: string }[];
        create(input: { name: string }): { readonly id: string };
      };
      readonly notebooks: { addTag(notebookId: string, tagId: string): void };
    };
  };
  readonly search?: {
    query(text: string): Promise<{ readonly counts: QueryCounts } | null>;
    find(notebookId: string, text: string): Promise<{ readonly pages: readonly unknown[] } | null>;
  };
  readonly recognition?: {
    state(): RecognitionStateLike;
    subscribe(listener: () => void): () => void;
    download(): Promise<void>;
    remove(): Promise<void>;
    recognizeLine(
      line: { readonly strokes: readonly Uint8Array[] },
      priority?: 'idle' | 'foreground',
    ): Promise<string | null>;
  };
}

interface B10Hooks {
  readonly services?: {
    readonly services: B10Services;
    seedNotebook(input: {
      pages: number;
      strokesPerPage: number;
      title: string;
    }): Promise<{ readonly notebookId: string; readonly pageIds: readonly string[] }>;
  };
}

interface B10Window {
  readonly __nen: B10Hooks;
  __b10Announcements?: string[];
  __b10States?: StateSample[];
}

/** App ready, and both B10 clients installed (the wires set them after their lazy import). */
async function waitForB10(page: Page): Promise<void> {
  await waitForAppReady(page);
  await page.waitForFunction(() => {
    const services = (globalThis as unknown as B10Window).__nen.services?.services;
    return services?.search !== undefined && services.recognition !== undefined;
  });
}

/**
 * Turns B13's one-time tips off. The first hardware shortcut outside a field (⌘F here) queues its shortcuts tip, whose
 * toast sits outside any landmark (axe `region`, a known issue since train 9; gestures-keyboard [GEST-4] does the same).
 */
async function tipsOff(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const hooks = (globalThis as unknown as B10Window).__nen.services;
    if (!hooks) throw new Error('Missing services hooks');
    await hooks.services.device.set('tips.enabled', false);
  });
}

/** Loads the lazy keymap and returns the platform's command key. */
function keymapMod(page: Page): Promise<'Meta' | 'Control'> {
  return page.evaluate(async () => {
    const hooks = (globalThis as unknown as B10Window).__nen.services;
    if (!hooks) throw new Error('Missing services hooks');
    await hooks.services.keymap.whenLoaded();
    return hooks.services.keymap.platform === 'apple' ? 'Meta' : 'Control';
  });
}

async function waitForSwActive(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const nav = (
      globalThis as unknown as {
        navigator: { serviceWorker: { ready: Promise<{ active: { state: string } | null }> } };
      }
    ).navigator;
    const reg = await nav.serviceWorker.ready;
    const deadline = Date.now() + 30_000;
    while (reg.active?.state !== 'activated' && Date.now() < deadline) {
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

function onLine(page: Page): Promise<boolean> {
  return page.evaluate(
    () => (globalThis as unknown as { navigator: { onLine: boolean } }).navigator.onLine,
  );
}

/** Logs every message the app's live region speaks (its text changes even when a message repeats). */
function recordAnnouncements(page: Page): Promise<void> {
  return page.evaluate(() => {
    interface TextNode {
      readonly textContent: string | null;
    }
    interface Dom {
      document: { querySelector(selector: string): TextNode | null };
      MutationObserver: new (callback: () => void) => {
        observe(target: TextNode, options: object): void;
      };
    }
    const g = globalThis as unknown as Dom & B10Window;
    const region = g.document.querySelector('[data-testid="nen-live-region"]');
    if (!region) throw new Error('No live region');
    const log: string[] = [];
    g.__b10Announcements = log;
    let last = region.textContent ?? '';
    new g.MutationObserver(() => {
      const raw = region.textContent ?? '';
      if (raw === last) return;
      last = raw;
      const text = raw.replace(/\u200B/g, '').trim();
      if (text.length > 0) log.push(text);
    }).observe(region, { childList: true, characterData: true, subtree: true });
  });
}

async function announcements(page: Page, pattern: RegExp): Promise<string[]> {
  const log = await page.evaluate(() => [
    ...((globalThis as unknown as B10Window).__b10Announcements ?? []),
  ]);
  return log.filter((message) => pattern.test(message));
}

interface RequestEntry {
  readonly url: string;
  /** Issued by a service worker (Chromium reports these; WebKit does not). */
  readonly sw: boolean;
  /** `request.frame()` threw: a service worker request, or a navigation before its frame. */
  readonly frameless: boolean;
  readonly phase: string;
  status: number;
  fromSw: boolean;
  failed: boolean;
  finished: boolean;
}

/** Records every request the context sees, with how it ended. */
function recordRequests(context: BrowserContext, initialPhase: string) {
  const entries: RequestEntry[] = [];
  const byRequest = new Map<object, RequestEntry>();
  let phase = initialPhase;
  context.on('request', (request) => {
    let frameless = false;
    try {
      request.frame();
    } catch {
      frameless = true;
    }
    const entry: RequestEntry = {
      url: request.url(),
      sw: request.serviceWorker() !== null,
      frameless,
      phase,
      status: 0,
      fromSw: false,
      failed: false,
      finished: false,
    };
    entries.push(entry);
    byRequest.set(request, entry);
  });
  context.on('response', (response) => {
    const entry = byRequest.get(response.request());
    if (!entry) return;
    entry.status = response.status();
    entry.fromSw = response.fromServiceWorker();
  });
  context.on('requestfinished', (request) => {
    const entry = byRequest.get(request);
    if (entry) entry.finished = true;
  });
  context.on('requestfailed', (request) => {
    const entry = byRequest.get(request);
    if (entry) entry.failed = true;
  });
  return {
    entries: (): readonly RequestEntry[] => entries,
    setPhase: (next: string): void => {
      phase = next;
    },
  };
}

/** Holds every request matching `pattern` until `release()`, then lets each continue (if it still can). */
async function holdRequests(context: BrowserContext, pattern: RegExp) {
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let held = 0;
  let first: { readonly url: string; readonly sw: boolean } | null = null;
  await context.route(pattern, async (route) => {
    held += 1;
    const request = route.request();
    first ??= { url: request.url(), sw: request.serviceWorker() !== null };
    await gate;
    await route.continue().catch(() => undefined);
  });
  return {
    first: () => first,
    held: () => held,
    release: async (): Promise<void> => {
      open();
      await context.unroute(pattern);
    },
  };
}

/** Counts the requests matching `pattern` that reach Playwright's routing (the network side). */
async function countRoutes(context: BrowserContext, pattern: RegExp): Promise<() => string[]> {
  const urls: string[] = [];
  await context.route(pattern, async (route) => {
    urls.push(route.request().url());
    await route.continue().catch(() => undefined);
  });
  return () => [...urls];
}

interface SeededWriting {
  readonly notebookId: string;
  readonly pageId: string;
  readonly strokes: number;
}

/** A one-page notebook whose page holds `text` written by the handwriting helper. */
function seedWriting(page: Page, title: string, text: string): Promise<SeededWriting> {
  return page.evaluate(
    async ({ name, strokes }) => {
      const hooks = (globalThis as unknown as B10Window).__nen.services;
      if (!hooks) throw new Error('Missing services hooks');
      const seeded = await hooks.seedNotebook({ title: name, pages: 1, strokesPerPage: 0 });
      const pageId = seeded.pageIds[0];
      if (pageId === undefined) throw new Error('No page');
      const { docStore } = hooks.services;
      const docId = `pg:${pageId}`;
      const doc = await docStore.open(docId);
      doc.transact(() => {
        const map = doc.getMap('strokes');
        strokes.forEach((bytes, i) => {
          map.set(`w${String(i)}`, new Uint8Array(bytes));
        });
      }, 'local');
      await docStore.flush();
      docStore.release(docId);
      return { notebookId: seeded.notebookId, pageId, strokes: strokes.length };
    },
    { name: title, strokes: wordBytes(text) },
  );
}

interface LibrarySeed {
  readonly lab: string;
  readonly unit: string;
  readonly reading: string;
  readonly readingPage: string;
}

/**
 * A title hit ('Photosynthesis lab'), a tag hit ('Biology unit 3' tagged photosynthesis) and a PDF text hit (page 2 of
 * 'Plant reading': the B7 seam, a `derived` pdfText record plus the page's pdf reference; B7 is not merged).
 */
function seedLibrary(page: Page): Promise<LibrarySeed> {
  return page.evaluate(async (pdfText) => {
    const hooks = (globalThis as unknown as B10Window).__nen.services;
    if (!hooks) throw new Error('Missing services hooks');
    const { services } = hooks;
    const lab = await hooks.seedNotebook({
      title: 'Photosynthesis lab',
      pages: 1,
      strokesPerPage: 0,
    });
    const unit = await hooks.seedNotebook({ title: 'Biology unit 3', pages: 1, strokesPerPage: 0 });
    const reading = await hooks.seedNotebook({
      title: 'Plant reading',
      pages: 2,
      strokesPerPage: 0,
    });
    services.library.doc.transact(() => {
      const { tags } = services.library.accessor;
      const tag =
        tags.list().find((t) => t.name === 'photosynthesis') ??
        tags.create({ name: 'photosynthesis' });
      services.library.accessor.notebooks.addTag(unit.notebookId, tag.id);
    }, 'local');
    const readingPage = reading.pageIds[1];
    if (readingPage === undefined) throw new Error('No second page');
    const blob = 'b10-fixture-pdf';
    // The text first, so the indexer finds it when the page's pdf reference arrives.
    await services.store.tx(['derived'], 'readwrite', (t) =>
      t.objectStore('derived').put(pdfText, ['pdfText', blob, '0']),
    );
    const docId = `nb:${reading.notebookId}`;
    const nbDoc = await services.docStore.open(docId);
    const entry = nbDoc.getMap('pages').get(readingPage) as YMapLike | undefined;
    if (!entry) throw new Error('No page entry');
    nbDoc.transact(() => {
      entry.set('pdf', { blob, pageIndex: 0, rotation: 0 });
    }, 'local');
    await services.docStore.flush();
    services.docStore.release(docId);
    return {
      lab: lab.notebookId,
      unit: unit.notebookId,
      reading: reading.notebookId,
      readingPage,
    };
  }, PDF_FIXTURE);
}

async function openSeeded(page: Page, notebookId: string, strokes: number): Promise<void> {
  await page.goto(`./#/n/${encodeURIComponent(notebookId)}`);
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await expect.poll(() => strokeCount(page)).toBe(strokes);
}

async function selectAllInk(page: Page, strokes: number): Promise<void> {
  expect(await invokeAction(page, 'edit.selectAll')).toBe(true);
  await expect.poll(async () => (await selectionSnapshot(page)).strokeIds.length).toBe(strokes);
}

async function commitText(page: Page, text: string): Promise<void> {
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer', { hasText: text }).first()).toBeVisible();
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
}

function recognitionKind(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      (globalThis as unknown as B10Window).__nen.services?.services.recognition?.state().kind ??
      'none',
  );
}

/** Records every recognition state the client reports from now on. */
function startStateSampler(page: Page): Promise<void> {
  return page.evaluate(() => {
    const g = globalThis as unknown as B10Window;
    const recognition = g.__nen.services?.services.recognition;
    if (!recognition) throw new Error('No recognition client');
    const samples: StateSample[] = [];
    g.__b10States = samples;
    const sample = (): void => {
      const state = recognition.state();
      samples.push({ kind: state.kind, done: state.done ?? -1, total: state.total ?? -1 });
    };
    sample();
    recognition.subscribe(sample);
  });
}

function stateSamples(page: Page): Promise<StateSample[]> {
  return page.evaluate(() => [...((globalThis as unknown as B10Window).__b10States ?? [])]);
}

function downloadModel(page: Page): Promise<void> {
  return page.evaluate(async () => {
    const recognition = (globalThis as unknown as B10Window).__nen.services?.services.recognition;
    if (!recognition) throw new Error('No recognition client');
    await recognition.download();
  });
}

function removeModel(page: Page): Promise<void> {
  return page.evaluate(async () => {
    const recognition = (globalThis as unknown as B10Window).__nen.services?.services.recognition;
    if (!recognition) throw new Error('No recognition client');
    await recognition.remove();
  });
}

interface TimedLine {
  readonly text: string | null;
  readonly ms: number;
}

/** Recognises one line `runs` times in the foreground, timing each call. */
function recognizeTimed(page: Page, strokes: number[][], runs: number): Promise<TimedLine[]> {
  return page.evaluate(
    async ({ data, count }) => {
      const recognition = (globalThis as unknown as B10Window).__nen.services?.services.recognition;
      if (!recognition) throw new Error('No recognition client');
      const out: TimedLine[] = [];
      for (let i = 0; i < count; i += 1) {
        const started = performance.now();
        const text = await recognition.recognizeLine(
          { strokes: data.map((bytes) => new Uint8Array(bytes)) },
          'foreground',
        );
        out.push({ text, ms: Math.round(performance.now() - started) });
      }
      return out;
    },
    { data: strokes, count: runs },
  );
}

/** The `nen-models` entries relative to the app's base URL, sorted; `null` when the cache does not exist. */
async function modelCacheKeys(page: Page): Promise<string[] | null> {
  const keys = await page.evaluate(async () => {
    interface Dom {
      caches: {
        has(name: string): Promise<boolean>;
        open(name: string): Promise<{ keys(): Promise<readonly { readonly url: string }[]> }>;
      };
      location: { href: string };
    }
    const g = globalThis as unknown as Dom;
    if (!(await g.caches.has('nen-models'))) return null;
    const cache = await g.caches.open('nen-models');
    const base = new URL('./', g.location.href).href;
    return (await cache.keys()).map((request) =>
      request.url.startsWith(base) ? request.url.slice(base.length) : request.url,
    );
  });
  return keys === null ? null : [...keys].sort(byCodepoint);
}

/** The names of every cache (`nen-models`, the precache or any other) that holds `url`. */
function cachesHolding(page: Page, url: string): Promise<string[]> {
  return page.evaluate(async (target) => {
    interface Dom {
      caches: {
        keys(): Promise<string[]>;
        open(name: string): Promise<{ match(url: string): Promise<unknown> }>;
      };
    }
    const g = globalThis as unknown as Dom;
    const holding: string[] = [];
    for (const name of await g.caches.keys()) {
      if ((await (await g.caches.open(name)).match(target)) !== undefined) holding.push(name);
    }
    return holding;
  }, url);
}

function hwrDerivedCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    interface Dom {
      IDBKeyRange: { bound(lower: unknown, upper: unknown): unknown };
    }
    const g = globalThis as unknown as Dom & B10Window;
    const hooks = g.__nen.services;
    if (!hooks) throw new Error('Missing services hooks');
    const range = g.IDBKeyRange.bound(['hwr'], ['hwr', []]);
    return hooks.services.store.tx(['derived'], 'readonly', (t) =>
      t.objectStore('derived').count(range),
    );
  });
}

function deviceModelInstalled(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const hooks = (globalThis as unknown as B10Window).__nen.services;
    if (!hooks) throw new Error('Missing services hooks');
    return (hooks.services.device.get('recognition.model') ?? null) !== null;
  });
}

/**
 * The search client's counts for `text`, or `null` when superseded. Never call this while the Library's own query is
 * live: any newer query supersedes an older one.
 */
function searchCounts(page: Page, text: string): Promise<QueryCounts | null> {
  return page.evaluate(async (q) => {
    const search = (globalThis as unknown as B10Window).__nen.services?.services.search;
    if (!search) return null;
    const result = await search.query(q);
    if (!result) return null;
    const { all, notebooks, textPdf, handwriting } = result.counts;
    return { all, notebooks, textPdf, handwriting };
  }, text);
}

/** Pages of `notebookId` with a match for `text` (`-1` when superseded); never while that notebook's bar is open. */
function findPageCount(page: Page, notebookId: string, text: string): Promise<number> {
  return page.evaluate(
    async ({ nb, q }) => {
      const search = (globalThis as unknown as B10Window).__nen.services?.services.search;
      if (!search) return -1;
      const result = await search.find(nb, q);
      return result?.pages.length ?? -1;
    },
    { nb: notebookId, q: text },
  );
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** One wheel event on the canvas at `at` (the engine's wheel path): with Ctrl it zooms around `at`, else it scrolls. */
async function wheelAt(
  page: Page,
  at: Point,
  init: { readonly ctrlKey: boolean; readonly deltaY: number },
): Promise<void> {
  await page.locator('.viewport').evaluate(
    (el, p) => {
      interface Dom {
        WheelEvent: new (type: string, init: object) => object;
      }
      const g = globalThis as unknown as Dom;
      const target = el as unknown as { dispatchEvent(event: object): boolean };
      target.dispatchEvent(
        new g.WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: p.ctrlKey,
          deltaY: p.deltaY,
          clientX: p.x,
          clientY: p.y,
        }),
      );
    },
    { x: at.x, y: at.y, ctrlKey: init.ctrlKey, deltaY: init.deltaY },
  );
}

/** Zooms to `target` around `at` in one Ctrl+wheel step (`zoom × exp(−deltaY × 0.01)`) and waits for the camera. */
async function zoomTo(page: Page, target: number, at: Point): Promise<void> {
  const from = (await editorViewport(page))?.zoom;
  if (from === undefined) throw new Error('No viewport');
  const deltaY = -Math.log(target / from) / WHEEL_ZOOM_FACTOR;
  await ctrlWheel(page, at, deltaY);
  await expect
    .poll(async () => Math.abs(((await editorViewport(page))?.zoom ?? 0) / target - 1))
    .toBeLessThan(0.02);
}

/** How far the current match's top sits below the Find bar's bottom edge (negative: under the bar or above it). */
async function clearanceBelowBar(page: Page): Promise<number> {
  const [hit, bar] = await Promise.all([
    currentHit(page).boundingBox(),
    findBar(page).boundingBox(),
  ]);
  return hit && bar ? hit.y - (bar.y + bar.height) : Number.NEGATIVE_INFINITY;
}

/**
 * How far the visible Find boxes sit from the text they mark, in CSS px: each box against the nearest occurrence of
 * `word` in the page's text (a DOM `Range` over the same text nodes), the largest edge gap, worst box first. Infinite
 * when no box shows.
 */
function findBoxOffset(page: Page, word: string): Promise<number> {
  return page.evaluate((needle) => {
    interface RectLike {
      readonly left: number;
      readonly top: number;
      readonly right: number;
      readonly bottom: number;
      readonly width: number;
      readonly height: number;
    }
    interface TextNodeLike {
      readonly data: string;
    }
    interface Dom {
      readonly document: {
        querySelectorAll(selector: string): Iterable<{ getBoundingClientRect(): RectLike }>;
        createTreeWalker(root: unknown, whatToShow: number): { nextNode(): TextNodeLike | null };
        createRange(): {
          setStart(node: TextNodeLike, offset: number): void;
          setEnd(node: TextNodeLike, offset: number): void;
          getBoundingClientRect(): RectLike;
        };
      };
    }
    const { document } = globalThis as unknown as Dom;
    const words: RectLike[] = [];
    for (const root of document.querySelectorAll('.viewport [data-text-root]')) {
      const walker = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        for (let at = node.data.indexOf(needle); at >= 0; at = node.data.indexOf(needle, at + 1)) {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + needle.length);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) words.push(rect);
        }
      }
    }
    let worst = 0;
    let boxes = 0;
    for (const el of document.querySelectorAll('[data-find-hit="true"]:not([hidden])')) {
      const box = el.getBoundingClientRect();
      boxes += 1;
      let nearest = Number.POSITIVE_INFINITY;
      for (const w of words) {
        nearest = Math.min(
          nearest,
          Math.max(
            Math.abs(box.left - w.left),
            Math.abs(box.top - w.top),
            Math.abs(box.right - w.right),
            Math.abs(box.bottom - w.bottom),
          ),
        );
      }
      worst = Math.max(worst, nearest);
    }
    return boxes === 0 ? Number.POSITIVE_INFINITY : worst;
  }, word);
}

/** Every visible control inside `scope` is at least 44 × 44 CSS px (the geometry gate's rule, for one surface). */
async function expectTargets(scope: Locator): Promise<void> {
  const controls = scope.locator('button, a[href], input, textarea, [role="radio"]');
  const sizes: string[] = [];
  for (const control of await controls.all()) {
    if (!(await control.isVisible())) continue;
    const box = await control.boundingBox();
    if (box && (box.width < 43.5 || box.height < 43.5)) {
      const name = (await control.getAttribute('aria-label')) ?? (await control.innerText());
      sizes.push(`${name.trim()} ${box.width.toFixed(1)}x${box.height.toFixed(1)}`);
    }
  }
  expect(sizes).toEqual([]);
}

/** The page does not scroll sideways. */
async function expectNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const g = globalThis as unknown as {
      innerWidth: number;
      document: { documentElement: { scrollWidth: number } };
    };
    return g.document.documentElement.scrollWidth - g.innerWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Every filter segment holds its whole label inside its padding, and no two segments overlap. */
async function expectFiltersFit(page: Page): Promise<void> {
  const segments = await page
    .getByRole('radiogroup', { name: 'Show matches from' })
    .getByRole('radio')
    .evaluateAll((els) =>
      els.map((el) => {
        const box = el as unknown as {
          textContent: string | null;
          scrollWidth: number;
          clientWidth: number;
          getBoundingClientRect(): { left: number; right: number };
        };
        const rect = box.getBoundingClientRect();
        return {
          label: (box.textContent ?? '').trim(),
          spill: box.scrollWidth - box.clientWidth,
          left: rect.left,
          right: rect.right,
        };
      }),
    );
  expect(segments).toHaveLength(4);
  const problems: string[] = [];
  for (const [i, segment] of segments.entries()) {
    if (segment.spill > 1) problems.push(`"${segment.label}" spills ${String(segment.spill)}px`);
    const before = segments[i - 1];
    if (before && segment.left < before.right - 0.5) {
      problems.push(`"${segment.label}" overlaps "${before.label}"`);
    }
  }
  expect(problems).toEqual([]);
}

function onlyOn(testInfo: TestInfo, projects: readonly string[]): void {
  test.skip(!projects.includes(testInfo.project.name), `Runs on ${projects.join(' and ')} only`);
}

const searchBox = (page: Page): Locator =>
  page.getByRole('searchbox', { name: 'Search notebooks' });
const filter = (page: Page, name: string): Locator =>
  page
    .getByRole('radiogroup', { name: 'Show matches from' })
    .getByRole('radio', { name, exact: true });
const group = (page: Page, id: 'notebooks' | 'textPdf' | 'handwriting'): Locator =>
  page.locator(`section[aria-labelledby="b10-group-${id}"]`);
const banner = (page: Page): Locator =>
  page.getByRole('region', { name: 'Handwriting', exact: true });
const findBar = (page: Page): Locator => page.locator('[data-find-bar="true"]');
const findInput = (page: Page): Locator => findBar(page).locator('input');
const readout = (page: Page): Locator => page.locator('[data-find-readout="true"]');
const hits = (page: Page): Locator => page.locator('[data-find-hit="true"]:not([hidden])');
const currentHit = (page: Page): Locator =>
  page.locator('[data-find-hit="true"][data-current="true"]:not([hidden])');
const sheet = (page: Page): Locator => page.getByRole('dialog', { name: 'Convert to text' });
const selectionBar = (page: Page): Locator =>
  page.getByRole('toolbar', { name: 'Selection actions' });
const convertButton = (page: Page): Locator =>
  selectionBar(page).getByRole('button', { name: 'Convert to text' });

/** Axe in the light theme, then in the dark one with a screenshot, then back to light. */
async function axeBothThemes(page: Page, testInfo: TestInfo, darkShot: string): Promise<void> {
  await expectNoAxeViolations(page);
  await setColorScheme(page, 'dark');
  await expectNoAxeViolations(page);
  await shot(page, testInfo, darkShot);
  await setColorScheme(page, 'light');
  await settleTransitions(page);
}

/**
 * Turns the app's Reduce Transparency setting on or off through its device key, as Settings → General does. B13's
 * `persistTheme` carries the key into the theme store, and `bindThemeToDocument` sets the root attribute from the
 * store, again on every `prefers-color-scheme` change, so an attribute set by hand does not survive a theme change.
 */
async function setReduceTransparency(page: Page, on: boolean): Promise<void> {
  await page.evaluate(async (value) => {
    const hooks = (globalThis as unknown as B10Window).__nen.services;
    if (!hooks) throw new Error('Missing services hooks');
    await hooks.services.device.set('appearance.reduceTransparency', value);
  }, on);
}

/** The Convert sheet shows whole (nothing in it scrolls) and covers no part of the selection bar. */
async function expectSheetWhole(page: Page): Promise<void> {
  await expect
    .poll(() =>
      sheet(page).evaluate((el) => {
        const box = el as unknown as { scrollHeight: number; clientHeight: number };
        return box.scrollHeight - box.clientHeight;
      }),
    )
    .toBeLessThanOrEqual(1);
  const own = await sheet(page).boundingBox();
  const bar = await selectionBar(page).boundingBox();
  if (!own || !bar) throw new Error('No Convert sheet or selection bar');
  // Above or below the bar, never over it.
  expect(
    Math.max(bar.y - (own.y + own.height), own.y - (bar.y + bar.height)),
  ).toBeGreaterThanOrEqual(0);
}

const rowLink = (page: Page, notebookId: string, pageId?: string): Locator => {
  const href =
    pageId === undefined
      ? `#/n/${encodeURIComponent(notebookId)}`
      : `#/n/${encodeURIComponent(notebookId)}?page=${encodeURIComponent(pageId)}`;
  return page.locator(`a[href="${href}"]`);
};

test('[SRCH-1] Library search groups title, tag, typed and PDF hits, filters them and announces once', async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, ['chromium-landscape']);
  const geometry = await openNotebook(page);
  const typedPage = geometry.pageIds[0];
  if (typedPage === undefined) throw new Error('No page');
  await selectTextTool(page);
  await insertBoxAt(page, 160, 220);
  await commitText(page, 'Photosynthesis needs light');
  const seeded = await seedLibrary(page);

  await page.goto('./#/');
  await waitForB10(page);
  // Settle the index first: the Library's own query supersedes any test query once the box has text.
  await expect
    .poll(() => searchCounts(page, 'photosynthesis'), { timeout: 60_000 })
    .toEqual({ all: 4, notebooks: 2, textPdf: 2, handwriting: 0 });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await recordAnnouncements(page);
  await searchBox(page).fill('photosynthesis');

  await expect(filter(page, 'All (4)')).toHaveAttribute('aria-checked', 'true');
  await expect(filter(page, 'Notebooks (2)')).toBeVisible();
  await expect(filter(page, 'Typed & PDF (2)')).toBeVisible();
  await expect(filter(page, 'Handwriting (0)')).toBeVisible();
  await expectFiltersFit(page);
  await expect(group(page, 'notebooks').getByRole('listitem')).toHaveCount(2);
  await expect(group(page, 'textPdf').getByRole('listitem')).toHaveCount(2);
  await expect(group(page, 'handwriting')).toHaveCount(0);

  const lab = rowLink(page, seeded.lab);
  const unit = rowLink(page, seeded.unit);
  const typed = rowLink(page, geometry.notebookId, typedPage);
  const pdf = rowLink(page, seeded.reading, seeded.readingPage);
  for (const row of [lab, unit, typed, pdf]) await expect(row).toHaveCount(1);
  await expect(lab.locator('mark').first()).toHaveText(/photosynthesis/i);
  await expect(unit).toContainText('Biology unit 3');
  await expect(unit.locator('mark').first()).toHaveText(/photosynthesis/i);
  await expect(typed).toContainText('Geometry notes');
  await expect(typed).toContainText('Typed');
  await expect(typed).toContainText('Page 1');
  await expect(typed.locator('mark').first()).toHaveText(/photosynthesis/i);
  await expect(pdf).toContainText('Plant reading');
  await expect(pdf).toContainText('PDF');
  await expect(pdf).toContainText('Page 2');
  await expect(pdf.locator('mark').first()).toHaveText(/photosynthesis/i);
  await shot(page, testInfo, 'library-results');

  // R13: one result change, exactly one announcement.
  await expect
    .poll(() => announcements(page, LIBRARY_ANNOUNCE))
    .toEqual(['4 matches found across 4 notebooks']);
  await page.waitForTimeout(1000);
  expect(await announcements(page, LIBRARY_ANNOUNCE)).toEqual([
    '4 matches found across 4 notebooks',
  ]);

  await filter(page, 'Typed & PDF (2)').click();
  await expect(filter(page, 'Typed & PDF (2)')).toHaveAttribute('aria-checked', 'true');
  await expect(group(page, 'notebooks')).toHaveCount(0);
  await expect(group(page, 'textPdf').getByRole('listitem')).toHaveCount(2);
  await expect
    .poll(() => announcements(page, LIBRARY_ANNOUNCE))
    .toEqual(['4 matches found across 4 notebooks', '2 matches found across 2 notebooks']);
  await shot(page, testInfo, 'library-filter-typed-pdf');
  await filter(page, 'All (4)').click();
  await expect(filter(page, 'All (4)')).toHaveAttribute('aria-checked', 'true');
  await axeBothThemes(page, testInfo, 'library-results-dark');

  await typed.click();
  await expect(page).toHaveURL(
    new RegExp(`#/n/${escapeRegExp(encodeURIComponent(geometry.notebookId))}`),
  );
  await expect(findInput(page)).toHaveValue('photosynthesis');
  await expect(readout(page)).toHaveText('1 of 1');
  await expect(currentHit(page)).toHaveCount(1);
  await expect(currentHit(page)).toHaveAttribute('data-source', 'typed');
  await shot(page, testInfo, 'library-reveal');
});

test('[SRCH-1] the Find bar highlights matches, steps with ⌘G and ⇧⌘G, follows zoom and scrolling and closes on Escape @layout', async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, LAYOUT_PROJECTS);
  const { notebookId } = await openNotebook(page);
  // This case is about the Find bar: no tip toast over it (see tipsOff).
  await tipsOff(page);
  await selectTextTool(page);
  // Low enough to read below the two-row compact bar where the page cannot scroll (320 and 507 pt wide).
  await insertBoxAt(page, 120, 320);
  await commitText(page, 'alpha beta alpha gamma alpha');
  await waitForB10(page);
  // Settle the index before the bar opens: the bar's own find supersedes a test find.
  await expect
    .poll(() => findPageCount(page, notebookId, 'alpha'), { timeout: 60_000 })
    .toBeGreaterThanOrEqual(1);
  // Where the page scrolls, move the line up under the toolbar and the bar's band: the first match must come out.
  await wheelAt(page, { x: 120, y: 320 }, { ctrlKey: false, deltaY: 220 });

  const mod = await keymapMod(page);
  await recordAnnouncements(page);
  await page.keyboard.press(`${mod}+f`);
  await expect(findInput(page)).toBeFocused();
  // The typed text is still being indexed here, so an index change can land during the query: it still announces.
  await findInput(page).fill('alpha');
  await expect(readout(page)).toHaveText('1 of 3');
  await expect(hits(page)).toHaveCount(3);
  await expect(currentHit(page)).toHaveCount(1);
  await expect(currentHit(page)).toHaveAttribute('data-source', 'typed');
  // The first match reads below the bar (the band above the bar's bottom edge counts as covered).
  await expect.poll(() => clearanceBelowBar(page)).toBeGreaterThanOrEqual(0);
  // The wash takes its page's paper and blends under the ink like the highlighters (tokens.md §2.4: multiply on the
  // light papers), so the matched text stays dark.
  await expect(currentHit(page)).toHaveAttribute('data-paper', /^(white|ivory|lavenderMist)$/);
  await expect(currentHit(page)).toHaveCSS('mix-blend-mode', 'multiply');
  await page.waitForTimeout(1000);
  expect(await announcements(page, FIND_ANNOUNCE)).toEqual(['1 of 3']);
  await shot(page, testInfo, 'find-bar');
  // 44 pt targets, no sideways scroll, nothing in the edge band or the window controls' corner, at every width.
  await expectGeometryPass(page);
  await expectTargets(findBar(page));
  // The current match's 2.2 px frame (an engine may snap it to device pixels) in the paper's own lavender.
  await expect(currentHit(page)).toHaveCSS('outline-style', 'solid');
  const frame = Number.parseFloat(
    await currentHit(page).evaluate(
      (el) =>
        (
          globalThis as unknown as { getComputedStyle(e: unknown): { outlineWidth: string } }
        ).getComputedStyle(el).outlineWidth,
    ),
  );
  expect(frame).toBeGreaterThanOrEqual(2);
  expect(frame).toBeLessThanOrEqual(2.5);
  await expect(currentHit(page)).toHaveCSS('outline-color', FRAME_ON_LIGHT_PAPER);
  await expect(currentHit(page)).toHaveCSS('border-top-color', BORDER_ON_LIGHT_PAPER);
  // The boxes never take a touch or a Pencil stroke.
  await expect(currentHit(page)).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('[data-find-highlights="true"]')).toHaveCSS('pointer-events', 'none');
  await expectNoAxeViolations(page);
  // The page keeps its paper in the dark theme, and so do the boxes: the frame stays the paper's lavender (5.88:1 on
  // white), not the dark theme's (2.14:1 on white).
  await setColorScheme(page, 'dark');
  await expect(currentHit(page)).toHaveAttribute('data-paper', /^(white|ivory|lavenderMist)$/);
  await expect(currentHit(page)).toHaveCSS('mix-blend-mode', 'multiply');
  await expect(currentHit(page)).toHaveCSS('outline-color', FRAME_ON_LIGHT_PAPER);
  await expect(currentHit(page)).toHaveCSS('border-top-color', BORDER_ON_LIGHT_PAPER);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'find-bar-dark');
  await setColorScheme(page, 'light');
  // Reduce Transparency: keeps `data-reduce-transparency="true"` and a solid bar without blur when the system theme
  // changes, which re-applies the root attributes from the theme store.
  await setReduceTransparency(page, true);
  await expect(page.locator('html')).toHaveAttribute('data-reduce-transparency', 'true');
  await expect(findBar(page)).toHaveCSS('backdrop-filter', 'none');
  for (const scheme of ['dark', 'light'] as const) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await expect(page.locator('html')).toHaveAttribute('data-reduce-transparency', 'true');
    await expect(findBar(page)).toHaveCSS('backdrop-filter', 'none');
  }
  await setReduceTransparency(page, false);
  await expect(page.locator('html')).not.toHaveAttribute('data-reduce-transparency', 'true');
  // D4a chrome panel material is opaque (#FCFCFC light) with backdrop-filter: none even when Reduce Transparency is off.
  await expect(findBar(page)).toHaveCSS('backdrop-filter', 'none');
  await expect(findBar(page)).toHaveCSS('background-color', 'rgb(252, 252, 252)');
  await settleTransitions(page);

  // `find.next` / `find.prev` run in editable fields, so they step while the input has focus.
  await page.keyboard.press(`${mod}+g`);
  await expect(readout(page)).toHaveText('2 of 3');
  await page.keyboard.press(`${mod}+Shift+g`);
  await expect(readout(page)).toHaveText('1 of 3');
  await expect
    .poll(() => announcements(page, FIND_ANNOUNCE))
    .toEqual(['1 of 3', '2 of 3', '1 of 3']);

  // The boxes stay on their words at 50 %, 100 % and 400 % and after a scroll (a slow WebKit frame can lag one
  // reading, hence the polls). Each zoom centres on the current match, so it stays on screen.
  for (const zoom of [0.5, 1, 4]) {
    const box = await currentHit(page).boundingBox();
    if (!box) throw new Error('No current hit');
    await zoomTo(page, zoom, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await expect.poll(() => findBoxOffset(page, 'alpha')).toBeLessThanOrEqual(1);
    if (zoom === 0.5) await shot(page, testInfo, 'find-zoomed-out');
  }
  const top = (await editorViewport(page))?.topPt ?? 0;
  // Then a plain scroll that brings the match to the middle of the area below the bar.
  const box4 = await currentHit(page).boundingBox();
  const bar4 = await findBar(page).boundingBox();
  if (!box4 || !bar4) throw new Error('No current hit or no bar');
  const middle = (bar4.y + bar4.height + (page.viewportSize()?.height ?? 0)) / 2;
  const toMiddle = box4.y + box4.height / 2 - middle;
  await wheelAt(
    page,
    { x: box4.x, y: box4.y },
    { ctrlKey: false, deltaY: Math.abs(toMiddle) < 20 ? 40 : toMiddle },
  );
  await expect
    .poll(async () => Math.abs(((await editorViewport(page))?.topPt ?? 0) - top))
    .toBeGreaterThan(0.5);
  await expect.poll(() => findBoxOffset(page, 'alpha')).toBeLessThanOrEqual(1);
  await expect.poll(() => clearanceBelowBar(page)).toBeGreaterThanOrEqual(0);
  await shot(page, testInfo, 'find-zoomed');

  await findInput(page).press('Escape');
  await expect(findBar(page)).toBeHidden();
  await expect(hits(page)).toHaveCount(0);
  await shot(page, testInfo, 'find-closed');
});

test('[SRCH-1] @layout results, the indexing note, partial and empty states and the opt-in banner fit every width and pass axe in both themes', async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, LAYOUT_PROJECTS);
  await page.goto('./#/');
  await waitForB10(page);
  await seedLibrary(page);
  // Settle the index first, so each state below is the resting one.
  await expect
    .poll(() => searchCounts(page, 'photosynthesis'), { timeout: 60_000 })
    .toEqual({ all: 3, notebooks: 2, textPdf: 1, handwriting: 0 });

  // Hits (a title, a tag and a PDF text hit) and, with no model yet, the opt-in banner. Every filter segment shows
  // its whole label: the filter row scrolls sideways inside itself where they don't fit, and the page never does.
  await page.goto('./#/?q=photosynthesis');
  await expect(filter(page, 'All (3)')).toHaveAttribute('aria-checked', 'true');
  await expect(group(page, 'notebooks').getByRole('listitem')).toHaveCount(2);
  await expect(group(page, 'textPdf').getByRole('listitem')).toHaveCount(1);
  await expect(banner(page).getByRole('button', { name: `Download (${SIZE})` })).toBeVisible();
  await expect(page.getByText('Updating search index…')).toBeHidden({ timeout: 30_000 });
  await expectGeometryPass(page);
  await expectFiltersFit(page);
  await shot(page, testInfo, 'layout-results');
  await axeBothThemes(page, testInfo, 'layout-results-dark');
  // The page number on a hit's paper thumbnail is in the paper's graphite in both themes, since the paper stays white
  // (the dark theme's secondary text is 1.92:1 on it). Axe can't judge text over a background image, so this does.
  const thumbNumber = group(page, 'textPdf').locator('a > span[aria-hidden="true"] > bdi');
  await expect(thumbNumber).toHaveText('2');
  await expect(thumbNumber).toHaveCSS('color', GRAPHITE_ON_LIGHT_PAPER);
  await setColorScheme(page, 'dark');
  await expect(thumbNumber).toHaveCSS('color', GRAPHITE_ON_LIGHT_PAPER);
  await setColorScheme(page, 'light');
  await settleTransitions(page);

  // A library change re-indexes, and the results say so while it runs.
  await page.evaluate(async () => {
    const hooks = (globalThis as unknown as B10Window).__nen.services;
    if (!hooks) throw new Error('Missing services hooks');
    await hooks.seedNotebook({ title: 'Photosynthesis field notes', pages: 1, strokesPerPage: 0 });
  });
  await expect(page.getByText('Updating search index…')).toBeVisible();
  await shot(page, testInfo, 'layout-indexing');
  await expectNoAxeViolations(page);
  await expect(filter(page, 'All (4)')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Updating search index…')).toBeHidden({ timeout: 30_000 });

  // Partial: no result has every word.
  await page.goto('./#/?q=photosynthesis%20qzxjv');
  await expect(
    page.getByText('No result has every word. Showing partial matches.', { exact: true }),
  ).toBeVisible();
  await expectGeometryPass(page);
  await expectFiltersFit(page);
  await shot(page, testInfo, 'layout-partial');
  await axeBothThemes(page, testInfo, 'layout-partial-dark');

  // Empty: nothing matches, and the hint says handwriting needs the model.
  await page.goto('./#/?q=qzxjv');
  await expect(page.getByRole('heading', { name: 'No matches for "qzxjv"' })).toBeVisible();
  await expect(
    page.getByText('Download the handwriting model to include handwritten notes in search.'),
  ).toBeVisible();
  await expectGeometryPass(page);
  await shot(page, testInfo, 'layout-empty');
  await axeBothThemes(page, testInfo, 'layout-empty-dark');
});

test('[SEL-3] @layout the Convert offer fits every width and passes axe in both themes', async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, LAYOUT_PROJECTS);
  await page.goto('./');
  await waitForB10(page);
  const field = await seedWriting(page, 'Field notes', 'world');
  await openSeeded(page, field.notebookId, field.strokes);
  await selectAllInk(page, field.strokes);
  await convertButton(page).click();
  const dialog = sheet(page);
  await expect(dialog.locator('[data-view="needsModel"]')).toBeVisible();
  await settleTransitions(page);
  // A popover beside the selection from 507 pt up, a bottom sheet below (U1 Popover): whole either way.
  if ((page.viewportSize()?.width ?? 0) >= COMPACT_BELOW_PX) await expectSheetWhole(page);
  for (const part of [
    dialog.getByText(
      'Convert to text uses the on-device English handwriting model. Download it once to continue.',
    ),
    dialog.getByRole('button', { name: `Download (${SIZE})` }),
    dialog.getByRole('button', { name: 'Cancel', exact: true }),
  ]) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }
  await expectNoOverflow(page);
  await expectTargets(dialog);
  await shot(page, testInfo, 'layout-convert');
  await axeBothThemes(page, testInfo, 'layout-convert-dark');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await strokeCount(page)).toBe(field.strokes);
});

test('[SRCH-2] [SEL-3] no model, ORT or recognition-worker byte loads before opt-in', async ({
  page,
  context,
}, testInfo) => {
  onlyOn(testInfo, MODEL_PROJECTS);
  const requests = recordRequests(context, 'boot');
  await page.goto('./');
  await waitForB10(page);
  await waitForSwActive(page);
  const field = await seedWriting(page, 'Field notes', 'world');

  // Without the model, handwriting is not searchable: the empty state hints at the download and the banner offers it.
  await searchBox(page).fill('world');
  await expect(page.getByRole('heading', { name: 'No matches for "world"' })).toBeVisible();
  await expect(
    page.getByText('Download the handwriting model to include handwritten notes in search.'),
  ).toBeVisible();
  await expect(
    banner(page).getByText(
      `Download the on-device English model (${SIZE}) to search handwriting offline.`,
    ),
  ).toBeVisible();
  await expect(banner(page).getByRole('button', { name: `Download (${SIZE})` })).toBeVisible();
  // The seeded notebook's indexing settles first, so the screenshot shows the resting state.
  await expect(page.getByText('Updating search index…')).toBeHidden({ timeout: 30_000 });
  await shot(page, testInfo, 'library-opt-in');
  await axeBothThemes(page, testInfo, 'library-opt-in-dark');

  await openSeeded(page, field.notebookId, field.strokes);
  await selectAllInk(page, field.strokes);
  await convertButton(page).click();
  const dialog = sheet(page);
  await expect(dialog.locator('[data-view="needsModel"]')).toBeVisible();
  await expect(
    dialog.getByText(
      'Convert to text uses the on-device English handwriting model. Download it once to continue.',
    ),
  ).toBeVisible();
  await expect(dialog.getByRole('button', { name: `Download (${SIZE})` })).toBeVisible();
  await expectSheetWhole(page);
  await shot(page, testInfo, 'convert-needs-model');
  await axeBothThemes(page, testInfo, 'convert-needs-model-dark');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await strokeCount(page)).toBe(field.strokes);

  const seen = requests.entries();
  expect(seen.filter((e) => MODEL_FILE_RE.test(e.url)).map((e) => e.url)).toEqual([]);
  // B14's service worker precaches the worker's JavaScript (needed offline); the page itself must not fetch it.
  const precached = seen.filter((e) => MODEL_RE.test(e.url) && (e.sw || e.frameless));
  testInfo.annotations.push({
    type: 'precached-recognition-js',
    description: precached.map((e) => e.url).join(' ') || 'none reported',
  });
  expect(
    seen.filter((e) => MODEL_RE.test(e.url) && !e.sw && !e.frameless).map((e) => e.url),
  ).toEqual([]);
  expect((await modelCacheKeys(page)) ?? []).toEqual([]);
  expect(await deviceModelInstalled(page)).toBe(false);
  // The extern-wasm ORT build: Vite emits no .wasm of its own; ORT's binary is only ever the cached, versioned file.
  expect(
    readdirSync(path.join(ROOT, 'dist-e2e', 'assets')).filter((name) => name.endsWith('.wasm')),
  ).toEqual([]);
});

test.describe('with the model files', () => {
  test.skip(!HAS_MODELS, FETCH_HINT);

  test.describe(() => {
    // A dedicated worker is matched to the service worker by its own URL, so once the service worker is active it
    // controls the recognition worker even when the page is not (both engines). Chromium routes the service worker's
    // own fetches: the hold below stalls them, and the case covers the copy a late answer could leave. WebKit's
    // Playwright neither routes nor holds a fetch the service worker controls, so WebKit runs this case without the
    // service worker and holds the recognition worker's own fetch.
    test.use({
      serviceWorkers: async ({ browserName }, use) => {
        await use(browserName === 'webkit' ? 'block' : 'allow');
      },
    });

    test('[SRCH-2] [SEL-3] the Convert offer shows download progress, and Cancel stores nothing', async ({
      page,
      context,
      errorGuard,
      browserName,
    }, testInfo) => {
      test.setTimeout(300_000);
      onlyOn(testInfo, MODEL_PROJECTS);
      expect(BUILT_MODELS, REBUILD_HINT).toBe(true);
      errorGuard.allowConsoleError(
        /Failed to load resource|ERR_FAILED|ERR_ABORTED|AbortError|cancel/i,
      );
      errorGuard.allowPageError(/AbortError|cancel/i);
      await page.goto('./');
      await waitForB10(page);
      if (browserName === 'chromium') {
        // Controlled from the start, so every part goes through the service worker's CacheFirst route.
        await waitForSwActive(page);
        await page.reload();
        await waitForB10(page);
      }
      testInfo.annotations.push({
        type: 'cancel-page-controlled',
        description: String(await isControlled(page)),
      });
      const tea = await seedWriting(page, 'Tea notes', 'tea');
      await openSeeded(page, tea.notebookId, tea.strokes);
      await selectAllInk(page, tea.strokes);
      await convertButton(page).click();
      const dialog = sheet(page);
      await expect(dialog.locator('[data-view="needsModel"]')).toBeVisible();

      const requests = recordRequests(context, 'download');
      const hold = await holdRequests(context, MODEL_FILE_RE);
      await dialog.getByRole('button', { name: `Download (${SIZE})` }).click();
      await expect(dialog.locator('[data-view="downloading"]')).toBeVisible();
      await expect(dialog.getByRole('progressbar')).toBeVisible();
      await expect.poll(() => hold.first(), { timeout: 30_000 }).not.toBeNull();
      const first = hold.first();
      testInfo.annotations.push({
        type: 'cancel-held-request',
        description: first ? `${first.url} (service worker: ${String(first.sw)})` : 'none',
      });
      await expectSheetWhole(page);
      await shot(page, testInfo, 'convert-downloading');
      await axeBothThemes(page, testInfo, 'convert-downloading-dark');

      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(dialog).toBeHidden();
      await hold.release();
      await expect.poll(() => recognitionKind(page), { timeout: 60_000 }).toBe('off');
      await expect
        .poll(
          () =>
            requests.entries().filter((e) => MODEL_RE.test(e.url) && !e.finished && !e.failed)
              .length,
          { timeout: 60_000 },
        )
        .toBe(0);
      await page.waitForTimeout(1000);
      expect((await modelCacheKeys(page)) ?? []).toEqual([]);
      expect(await deviceModelInstalled(page)).toBe(false);
      expect(await strokeCount(page)).toBe(tea.strokes);
    });
  });

  // The model cases below each download 83 MB and run inference: one at a time across workers.
  test.describe('one model download at a time', { lock: 'b10-model' }, () => {
    test('[SRCH-2] the banner downloads with progress, handwriting becomes searchable from our own origin, and Remove deletes it', async ({
      page,
      context,
      browserName,
    }, testInfo) => {
      test.setTimeout(900_000);
      onlyOn(testInfo, MODEL_PROJECTS);
      expect(BUILT_MODELS, REBUILD_HINT).toBe(true);
      const requests = recordRequests(context, 'download');
      await page.goto('./');
      await waitForB10(page);
      await waitForSwActive(page);
      await page.reload();
      await waitForB10(page);
      const field = await seedWriting(page, 'Field notes', 'world');
      await searchBox(page).fill('world');
      await startStateSampler(page);

      // Hold the first part so the progress state is on screen long enough to check, then let it run. The service
      // worker controls the recognition worker here: Chromium routes the service worker's fetches, WebKit's Playwright
      // does not (see the Cancel case), so on WebKit the download's own length (83 MB, hashed) keeps the state up.
      const hold = browserName === 'chromium' ? await holdRequests(context, MODEL_FILE_RE) : null;
      await banner(page)
        .getByRole('button', { name: `Download (${SIZE})` })
        .click();
      await expect(
        banner(page).getByText(/^Downloading English handwriting model · \d+ of 83 MB$/),
      ).toBeVisible();
      await expect(banner(page).getByRole('progressbar')).toBeVisible();
      await shot(page, testInfo, 'library-downloading');
      await hold?.release();
      await expect.poll(() => recognitionKind(page), { timeout: 300_000 }).toBe('ready');

      const downloading = (await stateSamples(page)).filter((s) => s.kind === 'downloading');
      expect(downloading.length).toBeGreaterThanOrEqual(2);
      const done = downloading.map((s) => s.done);
      expect(done).toEqual([...done].sort((a, b) => a - b));
      expect([...new Set(downloading.map((s) => s.total).filter((t) => t > 0))]).toEqual([
        TOTAL_BYTES,
      ]);
      await expect(banner(page)).toHaveCount(0);
      expect(await modelCacheKeys(page)).toEqual(EXPECTED_CACHE_PATHS);
      expect(await deviceModelInstalled(page)).toBe(true);

      // Background recognition indexes the page; the Library re-queries when the index changes.
      await expect(filter(page, 'Handwriting (1)')).toBeVisible({ timeout: 240_000 });
      const hwr = group(page, 'handwriting');
      await expect(hwr.getByRole('listitem')).toHaveCount(1);
      await expect(hwr.locator('mark').first()).toHaveText(/world/i);
      await expect(hwr.getByRole('listitem').first()).toContainText('Handwriting');
      await expect(hwr.getByRole('listitem').first()).toContainText('Field notes');
      await shot(page, testInfo, 'library-handwriting-hit');
      await hwr.getByRole('link').first().click();
      await expect(page).toHaveURL(
        new RegExp(`#/n/${escapeRegExp(encodeURIComponent(field.notebookId))}`),
      );
      await expect(findInput(page)).toHaveValue('world');
      await expect(readout(page)).toHaveText('1 of 1');
      await expect(currentHit(page)).toHaveAttribute('data-source', 'hwr');
      await shot(page, testInfo, 'editor-handwriting-reveal');

      await page.goto('./#/');
      await waitForB10(page);
      const lines = await recognizeTimed(page, wordBytes('world'), 3);
      for (const line of lines) expect(line.text ?? '').toMatch(/world/i);
      testInfo.annotations.push({
        type: `per-line-ms-${testInfo.project.name}`,
        description: lines.map((line) => String(line.ms)).join(', '),
      });

      // Own origin only: the worker's ORT files come from <base>ort/<version>/, and nothing leaves the origin.
      const origin = new URL(page.url()).origin;
      const ortPrefix = `${new URL('./', page.url()).href}${ORT_DIR}`;
      const worker = page.workers().find((w) => w.url().includes('/assets/recognition-'));
      expect(worker, 'the recognition worker runs').toBeDefined();
      if (worker) {
        const resources = await worker.evaluate(() => {
          const perf = performance as unknown as {
            getEntriesByType(type: string): readonly { readonly name: string }[];
          };
          return perf.getEntriesByType('resource').map((entry) => entry.name);
        });
        const ortFiles = resources.filter((name) => ORT_FILE_RE.test(name));
        testInfo.annotations.push({ type: 'worker-ort-files', description: ortFiles.join(' ') });
        expect(ortFiles.filter((name) => !name.startsWith(ortPrefix))).toEqual([]);
        // WebKit's worker resource timing can be empty; Chromium's is not.
        if (browserName === 'chromium') expect(ortFiles.length).toBeGreaterThanOrEqual(1);
      }
      // Every ORT file anyone asked for (page, worker or service worker) came from that folder. Other features' wasm
      // (the PDF reader's, precached) is not ORT's and is not checked here.
      const seen = requests.entries();
      expect(seen.filter((e) => ORT_FILE_RE.test(e.url)).map((e) => e.url)).not.toEqual([]);
      expect(
        seen
          .filter((e) => ORT_FILE_RE.test(e.url) && !e.url.startsWith(ortPrefix))
          .map((e) => e.url),
      ).toEqual([]);
      expect(
        seen
          .filter(
            (e) =>
              !e.url.startsWith('data:') &&
              !e.url.startsWith('blob:') &&
              new URL(e.url).origin !== origin,
          )
          .map((e) => e.url),
      ).toEqual([]);

      await removeModel(page);
      expect((await modelCacheKeys(page)) ?? []).toEqual([]);
      expect(await deviceModelInstalled(page)).toBe(false);
      expect(await hwrDerivedCount(page)).toBe(0);
      expect(await recognitionKind(page)).toBe('off');
      await searchBox(page).fill('world');
      await expect(filter(page, 'Handwriting (0)')).toBeVisible();
      await expect(group(page, 'handwriting')).toHaveCount(0);
      await expect(banner(page).getByRole('button', { name: `Download (${SIZE})` })).toBeVisible();
      expect(await hwrDerivedCount(page)).toBe(0);
    });

    test('[SRCH-2] once cached, recognition works offline and requests no model, ORT or worker file', async ({
      page,
      context,
      errorGuard,
      browserName,
    }, testInfo) => {
      test.setTimeout(900_000);
      onlyOn(testInfo, MODEL_PROJECTS);
      expect(BUILT_MODELS, REBUILD_HINT).toBe(true);
      const offlineNoise =
        /ERR_INTERNET_DISCONNECTED|Failed to load resource|Failed to fetch|Load failed|network connection|offline/i;
      errorGuard.allowConsoleError(offlineNoise);
      errorGuard.allowPageError(offlineNoise);
      await page.goto('./');
      await waitForB10(page);
      await waitForSwActive(page);
      await page.reload();
      await waitForB10(page);
      await downloadModel(page);
      await expect.poll(() => recognitionKind(page), { timeout: 300_000 }).toBe('ready');

      // Only what is asked for once the network is off counts.
      const requests = recordRequests(context, 'online');
      let routed: () => string[] = () => [];
      const goOffline = async (): Promise<void> => {
        routed = await countRoutes(context, MODEL_RE);
        requests.setPhase('offline');
        await context.setOffline(true);
      };
      try {
        if (browserName === 'chromium') {
          // A true offline reload: the service worker serves the app, the worker and its ORT glue.
          await goOffline();
          await page.reload();
          await waitForB10(page);
          expect(await onLine(page)).toBe(false);
        } else {
          // Playwright's WebKit aborts offline navigations before the service worker (pwa-shell precedent):
          // reload online, check control, then go offline. The true offline reload stays unverified here (H1).
          await page.reload();
          await waitForB10(page);
          expect(await isControlled(page)).toBe(true);
          await goOffline();
          testInfo.annotations.push({
            type: 'webkit-navigator-onLine-after-setOffline',
            description: String(await onLine(page)),
          });
        }
        const probe = await page.evaluate(
          async (url) => {
            try {
              const response = await fetch(url);
              return `status ${String(response.status)}`;
            } catch {
              return 'blocked';
            }
          },
          `__b10-offline-probe-${String(Date.now())}`,
        );
        expect(probe, 'the network is really off').toBe('blocked');

        const notes = await seedWriting(page, 'Offline notes', 'world');
        const [cold] = await recognizeTimed(page, wordBytes('world'), 1);
        expect(cold?.text ?? '').toMatch(/world/i);
        testInfo.annotations.push({
          type: `offline-cold-line-ms-${testInfo.project.name}`,
          description: String(cold?.ms ?? -1),
        });
        await expect
          .poll(async () => (await searchCounts(page, 'world'))?.handwriting ?? 0, {
            timeout: 240_000,
          })
          .toBeGreaterThanOrEqual(1);
        expect(notes.strokes).toBeGreaterThan(0);

        const offline = requests
          .entries()
          .filter((e) => e.phase === 'offline' && MODEL_RE.test(e.url));
        testInfo.annotations.push({
          type: `offline-model-requests-${testInfo.project.name}`,
          description:
            offline
              .map(
                (e) =>
                  `${e.url} sw=${String(e.sw)} fromSw=${String(e.fromSw)} status=${String(e.status)} failed=${String(e.failed)}`,
              )
              .join(' | ') || 'none',
        });
        // Nothing went past the service worker: every model, ORT or worker request made while offline was answered by
        // it (`fromSw`), none failed, and the service worker fetched none itself (`sw`, which Chromium reports and WebKit
        // does not; there a service-worker fetch that went to the network would fail, and so would the request it
        // answers). Chromium also routes only what goes past the service worker, so nothing may reach its routes;
        // WebKit routes the page's requests before the service worker answers them, so its route count proves nothing.
        expect(offline.filter((e) => e.failed || e.sw || !e.fromSw).map((e) => e.url)).toEqual([]);
        if (browserName === 'chromium') expect(routed()).toEqual([]);
      } finally {
        await context.setOffline(false);
      }
    });

    test('[SEL-3] Convert to text replaces the selected writing with a text box, and Undo brings the ink back', async ({
      page,
    }, testInfo) => {
      test.setTimeout(900_000);
      onlyOn(testInfo, MODEL_PROJECTS);
      expect(BUILT_MODELS, REBUILD_HINT).toBe(true);
      await page.goto('./');
      await waitForB10(page);
      await downloadModel(page);
      await expect.poll(() => recognitionKind(page), { timeout: 300_000 }).toBe('ready');

      const notes = await seedWriting(page, 'Convert notes', 'world');
      await openSeeded(page, notes.notebookId, notes.strokes);
      await selectAllInk(page, notes.strokes);
      const inkBounds = (await selectionSnapshot(page)).bounds;
      await convertButton(page).click();
      const dialog = sheet(page);
      const preview = dialog.getByRole('textbox', { name: 'Recognized text' });
      await expect(preview).toBeVisible({ timeout: 120_000 });
      await expect(preview).toHaveValue(/world/i);
      await expectSheetWhole(page);
      await shot(page, testInfo, 'convert-preview');
      await axeBothThemes(page, testInfo, 'convert-preview-dark');
      const recognized = (await preview.inputValue()).trim();

      await recordAnnouncements(page);
      await dialog.getByRole('button', { name: 'Convert', exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect.poll(() => strokeCount(page)).toBe(0);
      await expect(page.locator('.text-layer', { hasText: recognized }).first()).toBeVisible();
      const converted = await selectionSnapshot(page);
      expect(converted.itemIds).toHaveLength(1);
      expect(converted.strokeIds).toHaveLength(0);
      // The text box starts where the writing was (the union of its line bounds).
      if (inkBounds && converted.bounds) {
        expect(Math.abs(converted.bounds.x - inkBounds.x)).toBeLessThan(8);
        expect(Math.abs(converted.bounds.y - inkBounds.y)).toBeLessThan(8);
      }
      await expect
        .poll(() => announcements(page, /^Converted to text$/))
        .toEqual(['Converted to text']);
      await shot(page, testInfo, 'convert-applied');

      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect.poll(() => strokeCount(page)).toBe(notes.strokes);
      await expect(page.locator('.text-layer', { hasText: recognized })).toHaveCount(0);
    });

    test('[SRCH-2] the service worker stores no network answer: a 200 page for a part leaves no copy, and a retry installs the model', async ({
      page,
      context,
    }, testInfo) => {
      test.setTimeout(900_000);
      // Chromium routes the service worker's own fetches (see the Cancel case); WebKit's Playwright does not.
      onlyOn(testInfo, ['chromium-landscape']);
      expect(BUILT_MODELS, REBUILD_HINT).toBe(true);
      expect(EXPECTED_CACHE_PATHS).toContain(ENCODER_PART0);
      expect(CONFIG_FILE?.parts).toHaveLength(1);
      await page.goto('./');
      await waitForB10(page);
      await waitForSwActive(page);
      await page.reload();
      await waitForB10(page);
      expect(await isControlled(page)).toBe(true);
      const base = new URL('./', page.url()).href;
      const partUrl = `${base}${ENCODER_PART0}`;

      // A host that ignores the range and answers 200 with a page of its own (a captive portal, say) for one part.
      const ranges: (string | null)[] = [];
      await context.route(partUrl, async (route) => {
        ranges.push(await route.request().headerValue('range'));
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<html>bad</html>' });
      });
      await downloadModel(page);
      expect(await recognitionKind(page)).toBe('error');
      expect(await deviceModelInstalled(page)).toBe(false);
      // The miss went to the network as the downloader asked, range included.
      expect(ranges).toEqual(['bytes=0-']);
      // A service-worker write lands after its answer (`waitUntil`), so look again once it would have.
      await page.waitForTimeout(2000);
      expect(await cachesHolding(page, partUrl)).toEqual([]);
      expect((await modelCacheKeys(page)) ?? []).toEqual([]);

      // The page's own request takes the same route: the service worker passes the answer on and keeps nothing.
      const probe = await page.evaluate(async (url) => (await fetch(url)).status, partUrl);
      expect(probe).toBe(200);
      expect(ranges).toEqual(['bytes=0-', null]);
      await page.waitForTimeout(2000);
      expect(await cachesHolding(page, partUrl)).toEqual([]);

      // With the real file the retry downloads, verifies and installs everything.
      await context.unroute(partUrl);
      await downloadModel(page);
      await expect.poll(() => recognitionKind(page), { timeout: 300_000 }).toBe('ready');
      expect(await modelCacheKeys(page)).toEqual(EXPECTED_CACHE_PATHS);
      expect(await deviceModelInstalled(page)).toBe(true);

      // A hit is served from nen-models, without the network.
      const routed = await countRoutes(context, MODEL_FILE_RE);
      const hit = await page.evaluate(
        async (url) => (await (await fetch(url)).arrayBuffer()).byteLength,
        `${base}${MODEL_DIR}config.json`,
      );
      expect(hit).toBe(CONFIG_FILE?.bytes);
      expect(routed()).toEqual([]);
    });

    test('[SRCH-2] [SET-2] the Settings card downloads with progress, Cancel stores nothing, and Remove asks first', async ({
      page,
      context,
      errorGuard,
    }, testInfo) => {
      test.setTimeout(900_000);
      // Chromium routes the service worker's own fetches, so the hold keeps the progress on screen (see the Cancel case).
      onlyOn(testInfo, ['chromium-landscape']);
      expect(BUILT_MODELS, REBUILD_HINT).toBe(true);
      errorGuard.allowConsoleError(
        /Failed to load resource|ERR_FAILED|ERR_ABORTED|AbortError|cancel/i,
      );
      errorGuard.allowPageError(/AbortError|cancel/i);
      const requests = recordRequests(context, 'settings');
      await page.goto('./');
      await waitForB10(page);
      await waitForSwActive(page);
      await page.reload();
      await waitForB10(page);

      // Settings, then Handwriting search, from the Library's gear.
      const settingsHeading = page.getByRole('heading', { level: 1, name: 'Settings' });
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await expect(settingsHeading).toBeVisible();
      await page.getByRole('button', { name: 'Handwriting search', exact: true }).click();
      await expect(page).toHaveURL(/#\/settings\/recognition$/);
      const card = page.getByRole('region', { name: 'English handwriting model' });
      await expect(card).toHaveAttribute('data-state', 'off');
      await expect(
        card.getByText(
          `${SIZE} download · Runs on this iPad. Your handwriting never leaves your device.`,
        ),
      ).toBeVisible();
      const download = card.getByRole('button', { name: `Download (${SIZE})` });
      const cancel = card.getByRole('button', { name: 'Cancel', exact: true });
      // Only used while the dialog is closed: its confirm button has the same name.
      const remove = card.getByRole('button', { name: 'Remove handwriting model' });

      // No model byte is asked for before Download.
      expect(requests.entries().filter((e) => MODEL_FILE_RE.test(e.url))).toEqual([]);

      // Download shows its progress (the first part is held) and focuses Cancel. Cancel stores nothing.
      requests.setPhase('download');
      const hold = await holdRequests(context, MODEL_FILE_RE);
      await download.click();
      await expect(card).toHaveAttribute('data-state', 'downloading');
      await expect(
        card.getByText(
          new RegExp(`^Downloading English handwriting model · \\d+ of ${escapeRegExp(SIZE)}$`),
        ),
      ).toBeVisible();
      await expect(card.getByRole('progressbar')).toBeVisible();
      await expect(cancel).toBeFocused();
      await expect.poll(() => hold.first(), { timeout: 30_000 }).not.toBeNull();
      await shot(page, testInfo, 'settings-card-downloading');
      await axeBothThemes(page, testInfo, 'settings-card-downloading-dark');
      await cancel.click();
      await expect(card).toHaveAttribute('data-state', 'off');
      await expect(download).toBeFocused();
      await hold.release();
      await expect.poll(() => recognitionKind(page), { timeout: 60_000 }).toBe('off');
      await expect
        .poll(
          () =>
            requests.entries().filter((e) => MODEL_RE.test(e.url) && !e.finished && !e.failed)
              .length,
          { timeout: 60_000 },
        )
        .toBe(0);
      await page.waitForTimeout(1000);
      expect((await modelCacheKeys(page)) ?? []).toEqual([]);
      expect(await deviceModelInstalled(page)).toBe(false);

      // Download again: the card shows the installed model and says so, and focus stays on its action, now Remove.
      await recordAnnouncements(page);
      await download.click();
      await expect.poll(() => recognitionKind(page), { timeout: 300_000 }).toBe('ready');
      await expect(card).toHaveAttribute('data-state', 'ready');
      const installed = `Installed · ${SIZE} on this iPad`;
      await expect(card.getByText(installed)).toBeVisible();
      await expect(remove).toBeFocused();
      await expect.poll(() => announcements(page, /^Installed · /)).toContain(installed);
      expect(await modelCacheKeys(page)).toEqual(EXPECTED_CACHE_PATHS);
      expect(await deviceModelInstalled(page)).toBe(true);
      await shot(page, testInfo, 'settings-card-installed');

      // Remove asks first. Cancel and Escape keep the model, close only the dialog and return focus to Remove.
      const dialog = page.getByRole('alertdialog', { name: 'Remove handwriting model?' });
      const keep = dialog.getByRole('button', { name: 'Cancel', exact: true });
      await remove.click();
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(
        'Handwriting will no longer be searchable or convertible until you download the model again.',
      );
      await expect(keep).toBeFocused();
      await shot(page, testInfo, 'settings-card-remove-dialog');
      await axeBothThemes(page, testInfo, 'settings-card-remove-dialog-dark');
      await keep.click();
      await expect(dialog).toBeHidden();
      await expect(remove).toBeFocused();
      await remove.press('Enter');
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(settingsHeading).toBeVisible();
      await expect(page).toHaveURL(/#\/settings\/recognition$/);
      await expect(remove).toBeFocused();
      expect(await recognitionKind(page)).toBe('ready');
      expect(await modelCacheKeys(page)).toEqual(EXPECTED_CACHE_PATHS);
      expect(await deviceModelInstalled(page)).toBe(true);

      // Confirming removes every file and the key, and focus moves to Download.
      await remove.click();
      await dialog.getByRole('button', { name: 'Remove handwriting model' }).click();
      await expect(dialog).toBeHidden();
      await expect.poll(() => recognitionKind(page), { timeout: 60_000 }).toBe('off');
      await expect(card).toHaveAttribute('data-state', 'off');
      await expect(download).toBeFocused();
      expect((await modelCacheKeys(page)) ?? []).toEqual([]);
      expect(await deviceModelInstalled(page)).toBe(false);
    });
  });
});
