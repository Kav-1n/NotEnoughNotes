/**
 * The export plan's branches beyond the end-to-end test in `pdfExport.test.ts`: image sniffing, the `/Encrypt`
 * heuristic, the sheet's encrypted-source check, text run fonts and colours, stroke packing, titles, and
 * `buildExportPlan`'s late blobs, image conversion, custom templates, PDF page tones, font files, the encrypted flag
 * and cancellation. Session passwords are stubbed; nothing here renders with pdf.js.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportItem, ItemKind } from '@/engine';
import { fontFileKey } from '@/features/text';
import { resolveInkColor, splitInkHex } from '@/ink';
import {
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  type CreatePageInput,
  type PageEntry,
} from '@/model';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { t } from '@/ui/strings';
import type { FontFiles } from './fontFiles';
import {
  buildExportPlan,
  exportTextRun,
  hasEncryptedSource,
  looksEncrypted,
  notebookTitle,
  packStrokes,
  readNotebook,
  sniffImageMime,
  type ExportPlanDeps,
  type PdfTones,
  type RequestBlob,
} from './plan';
import {
  ExportCapError,
  MAX_SELECTION_EXPORT_BYTES,
  TEXT_HIGHLIGHT_ALPHA,
  type ExportColor,
  type ExportOptions,
  type ExportSelection,
} from './protocol';

const session = vi.hoisted(() => ({ passwords: new Map<string, string>() }));

vi.mock(import('@/features/pdf'), async (importOriginal) => ({
  ...(await importOriginal()),
  hasSessionPassword: (hash: string) => session.passwords.has(hash),
  sessionPassword: (hash: string) => session.passwords.get(hash) ?? null,
}));

const PDF = 'application/pdf';
/** A 1×1 transparent PNG. */
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);
const FRAME = { x: 40, y: 60, w: 200, h: 40, rot: 0 };
const AS_SHOWN: ExportOptions = { style: 'asShown', includeLines: true };
const MISSING = 'f'.repeat(64);

function ascii(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

/** `size` spaces with `text` written at `at`. */
function padded(size: number, text: string, at: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size).fill(0x20);
  bytes.set(ascii(text), at);
  return bytes;
}

let handle: TestServicesHandle;

beforeEach(async () => {
  handle = await createTestServices();
});

afterEach(async () => {
  session.passwords.clear();
  await handle.dispose();
});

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

function putBlob(bytes: Uint8Array<ArrayBuffer>, mime: string): Promise<string> {
  return handle.services.blobStore.put(new Blob([bytes], { type: mime }), mime);
}

type PageApi = ReturnType<typeof pageOf>;

interface Book {
  readonly id: string;
  addPage(input?: CreatePageInput): PageEntry;
  /** Writes into the page's doc and keeps it open, as the editor would. */
  fill(entry: PageEntry, fill: (page: PageApi) => void): Promise<void>;
}

async function book(title = 'Field notes'): Promise<Book> {
  const { services } = handle;
  const id = services.ids.newId();
  const nb = notebookOf(await services.docStore.open(notebookDocId(id)), services.model);
  nb.ensureMeta(
    {
      notebookId: id,
      defaults: { size: { w: 612, h: 792 }, template: { kind: 'blank' }, paper: 'white' },
    },
    'local',
  );
  services.library.accessor.create(
    { id, title, folder: null, cover: { kind: 'page1' }, pageCount: 0 },
    'local',
  );
  let order = 0;
  return {
    id,
    addPage: (input = {}) => nb.pages.create({ order: `a${String(order++)}`, ...input }, 'local'),
    async fill(entry, fill) {
      const page = pageOf(await services.docStore.open(pageDocId(entry.id)), services.model);
      page.ensureMeta({ pageId: entry.id, notebookId: id }, 'local');
      fill(page);
    },
  };
}

function pdfPage(hash: string, pageIndex = 0): CreatePageInput {
  return { size: { w: 612, h: 792 }, pdf: { blob: hash, pageIndex, rotation: 0 } };
}

interface FakeFonts extends FontFiles {
  readonly asked: string[];
}

function fakeFonts(missing: ReadonlySet<string> = new Set()): FakeFonts {
  const asked: string[] = [];
  return {
    asked,
    bytes(key) {
      asked.push(key);
      return Promise.resolve(missing.has(key) ? null : new Uint8Array([1, 2, 3]));
    },
    faceBytes: () => Promise.reject(new Error('no faces in this test')),
  };
}

const lightTones: PdfTones = (_bytes, pages) => Promise.resolve(pages.map(() => 'light' as const));

function planDeps(extra: Partial<ExportPlanDeps> = {}): ExportPlanDeps {
  return { services: handle.services, fonts: fakeFonts(), pdfTones: lightTones, ...extra };
}

/** `exportColor` as the plan resolves it, for expectations. */
function colorOf(hex: string, defaultAlpha = 1): ExportColor {
  const { rgb, alpha } = splitInkHex(hex);
  return { rgb, alpha: alpha === '' ? defaultAlpha : parseInt(alpha, 16) / 255 };
}

describe('sniffImageMime', () => {
  it('knows PNG and JPEG by their signatures and nothing else', () => {
    expect(sniffImageMime(PNG)).toBe('image/png');
    expect(sniffImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageMime(ascii('GIF89a'))).toBeNull();
    expect(sniffImageMime(new Uint8Array([0x89, 0x50]))).toBeNull();
    expect(sniffImageMime(new Uint8Array(0))).toBeNull();
  });
});

describe('looksEncrypted', () => {
  it('finds /Encrypt anywhere in a small file', () => {
    expect(looksEncrypted(ascii('%PDF-1.7 trailer << /Encrypt 5 0 R >>'))).toBe(true);
    expect(looksEncrypted(ascii('%PDF-1.7 trailer << /Root 1 0 R >>'))).toBe(false);
    expect(looksEncrypted(ascii('/Encryp'))).toBe(false);
  });

  it('scans only the first and last 64 KiB of a large file', () => {
    expect(looksEncrypted(padded(200_000, '/Encrypt', 10))).toBe(true);
    expect(looksEncrypted(padded(200_000, '/Encrypt', 200_000 - 20))).toBe(true);
    expect(looksEncrypted(padded(200_000, '/Encrypt', 100_000))).toBe(false);
  });
});

describe('hasEncryptedSource', () => {
  it('reads each source once, looks near both ends and trusts a session password', async () => {
    const { services } = handle;
    const plain = await putBlob(ascii('%PDF-1.7 plain'), PDF);
    const tailLocked = await putBlob(padded(200_000, '/Encrypt', 200_000 - 100), PDF);
    const headLocked = await putBlob(ascii('%PDF-1.7 /Encrypt'), PDF);
    const nb = await book();
    const plainPage = nb.addPage(pdfPage(plain));
    const plainPage2 = nb.addPage(pdfPage(plain, 1));
    const missingPage = nb.addPage(pdfPage(MISSING));
    const blankPage = nb.addPage();
    const get = vi.spyOn(services.blobStore, 'get');

    expect(
      await hasEncryptedSource(services, [plainPage, plainPage2, missingPage, blankPage]),
    ).toBe(false);
    expect(get.mock.calls.map(([hash]) => hash)).toEqual([plain, MISSING]);
    expect(await hasEncryptedSource(services, [plainPage, nb.addPage(pdfPage(tailLocked))])).toBe(
      true,
    );
    expect(await hasEncryptedSource(services, [nb.addPage(pdfPage(headLocked))])).toBe(true);

    session.passwords.set(plain, 'secret');
    get.mockClear();
    expect(await hasEncryptedSource(services, [plainPage])).toBe(true);
    expect(get).not.toHaveBeenCalled();
  });
});

describe('exportTextRun', () => {
  const base = {
    text: 'Hi',
    font: 'inter',
    sizePt: 14,
    color: '#191820',
    boxes: [{ x: 1, y: 2, w: 30, h: 18 }],
  };

  it('maps the face, weight and style to font files and keeps the run’s flags', () => {
    const run = exportTextRun(
      {
        ...base,
        face: 'newsreader',
        weight: 700,
        style: 'italic',
        underline: true,
        strike: true,
        markerText: '1.',
      },
      'light',
    );
    expect(run).toEqual({
      text: 'Hi',
      fontKey: fontFileKey('newsreader', 700, 'italic'),
      fallbackKey: fontFileKey('inter', 700, 'italic'),
      sizePt: 14,
      color: colorOf(resolveInkColor('#191820', 'light', 'pen')),
      underline: true,
      strike: true,
      highlight: null,
      link: null,
      markerText: '1.',
      boxes: [{ x: 1, y: 2, w: 30, h: 18 }],
    });
    expect(exportTextRun({ ...base, font: 'patrick-hand' }, 'light').fontKey).toBe(
      fontFileKey('patrick-hand', 400, 'normal'),
    );
    const plain = exportTextRun(
      { ...base, font: 'comic-sans', weight: 500, style: 'oblique', underline: 'yes' },
      'light',
    );
    expect(plain.fontKey).toBe(fontFileKey('inter', 400, 'normal'));
    expect(plain.underline).toBe(false);
    expect(plain.markerText).toBeNull();
  });

  it('resolves pen and highlight colours for the paper tone', () => {
    for (const tone of ['light', 'dark'] as const) {
      const run = exportTextRun({ ...base, highlight: '#FFE06680' }, tone);
      expect(run.color).toEqual(colorOf(resolveInkColor('#191820', tone, 'pen')));
      expect(run.highlight).toEqual(
        colorOf(resolveInkColor('#FFE06680', tone, 'highlighter'), TEXT_HIGHLIGHT_ALPHA),
      );
    }
    expect(exportTextRun({ ...base, highlight: '#FFE066' }, 'light').highlight?.alpha).toBe(
      TEXT_HIGHLIGHT_ALPHA,
    );
    expect(exportTextRun({ ...base, highlight: '' }, 'light').highlight).toBeNull();
    expect(exportTextRun({ ...base, highlight: 3 }, 'light').highlight).toBeNull();
  });

  it('draws an unreadable colour in black', () => {
    expect(exportTextRun({ ...base, color: 'not-a-colour' }, 'dark').color).toEqual({
      rgb: '#000000',
      alpha: 1,
    });
  });

  it('keeps safe links in the accent colour of the tone and drops the others', () => {
    const light = exportTextRun({ ...base, link: 'https://example.com/a' }, 'light');
    expect(light.link).toBe('https://example.com/a');
    expect(light.color).toEqual({ rgb: '#7151B8', alpha: 1 });
    const dark = exportTextRun({ ...base, link: 'mailto:kav1n@example.com' }, 'dark');
    expect(dark.color).toEqual({ rgb: '#BCA5F2', alpha: 1 });

    const unsafe = exportTextRun({ ...base, link: 'javascript:alert(1)' }, 'light');
    expect(unsafe.link).toBeNull();
    expect(unsafe.color).toEqual(colorOf(resolveInkColor('#191820', 'light', 'pen')));
    expect(exportTextRun({ ...base, link: 42 }, 'light').link).toBeNull();
  });
});

describe('packStrokes', () => {
  it('packs the records in id order and skips missing ones', () => {
    const records = new Map<string, Uint8Array | null>([
      ['b', Uint8Array.of(2, 2)],
      ['a', Uint8Array.of(1)],
      ['c', null],
    ]);
    const packed = packStrokes({
      strokeIds: () => ['b', 'c', 'a'],
      stroke: (id) => records.get(id) ?? null,
    });
    expect([...packed.bytes]).toEqual([1, 2, 2]);
    expect([...packed.offsets]).toEqual([0, 1, 3]);

    const empty = packStrokes({ strokeIds: () => [], stroke: () => null });
    expect(empty.bytes.byteLength).toBe(0);
    expect([...empty.offsets]).toEqual([0]);
  });
});

describe('notebookTitle and readNotebook', () => {
  it('trims the title and names a blank or unknown notebook Untitled', () => {
    const titles = new Map([
      ['nb-1', '  Field notes  '],
      ['nb-2', '   '],
    ]);
    const library = {
      accessor: {
        notebooks: {
          get: (id: string) => (titles.has(id) ? { title: titles.get(id) } : undefined),
        },
      },
    } as unknown as Parameters<typeof notebookTitle>[0];
    expect(notebookTitle(library, 'nb-1')).toBe('Field notes');
    expect(notebookTitle(library, 'nb-2')).toBe(t('library.untitled'));
    expect(notebookTitle(library, 'nb-3')).toBe(t('library.untitled'));
  });

  it('lists the live pages in order and releases the notebook doc', async () => {
    const nb = await book('Physics');
    const one = nb.addPage();
    const two = nb.addPage();
    const release = vi.spyOn(handle.services.docStore, 'release');
    const read = await readNotebook(handle.services, nb.id);
    expect(read.title).toBe('Physics');
    expect(read.pages.map((p) => p.id)).toEqual([one.id, two.id]);
    expect(release).toHaveBeenCalledWith(notebookDocId(nb.id));
  });
});

describe('buildExportPlan', () => {
  it('reads nothing when cancelled before it starts (C2 review minor 2)', async () => {
    const nb = await book();
    nb.addPage();
    const open = vi.spyOn(handle.services.docStore, 'open');
    const cancel = new AbortController();
    cancel.abort();
    await expect(
      buildExportPlan(planDeps(), {
        notebookId: nb.id,
        pageIds: null,
        options: AS_SHOWN,
        createdAtMs: 1_700_000_000_000,
        signal: cancel.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(open).not.toHaveBeenCalled();
  });

  it('reads late blobs once, converts other images to PNG and counts what it cannot carry', async () => {
    const { services } = handle;
    const remote = 'a'.repeat(64);
    const gif = await putBlob(ascii('GIF89a-not-really'), 'image/gif');
    const png = await putBlob(PNG, 'image/png');
    const requestBlob = vi.fn<RequestBlob>((sha256) =>
      sha256 === remote
        ? Promise.resolve(new Blob([ascii('%PDF-1.7 remote')], { type: PDF }))
        : Promise.reject(new Error('offline')),
    );
    const toPng = vi.fn((blob: Blob) => {
      expect(blob.type).toBe('image/gif');
      return Promise.resolve(PNG.slice());
    });
    const parts = new Map<string, () => Promise<ExportItem>>([
      ['gif', () => Promise.resolve(imagePart(gif))],
      ['png', () => Promise.resolve(imagePart(png))],
      ['lost', () => Promise.resolve(imagePart(MISSING))],
      ['gone', () => Promise.reject(new Error('deleted items are never exported'))],
    ]);
    const exportPart = vi.fn<ItemKind['exportPart']>((item) => {
      const part = parts.get(item.id);
      return part === undefined ? Promise.reject(new Error('unknown')) : part();
    });
    services.items.register(itemKind('t-part', exportPart));

    const nb = await book();
    const fromRemote = nb.addPage(pdfPage(remote));
    const fromLost = nb.addPage(pdfPage(MISSING));
    const items = nb.addPage();
    await nb.fill(items, (page) => {
      for (const id of ['gif', 'png', 'lost', 'gif2', 'gone']) {
        page.createItem({ id, kind: 't-part', frame: FRAME }, 'local');
      }
      page.deleteItem('gone', 'local');
    });
    parts.set('gif2', () => Promise.resolve(imagePart(gif)));

    const { plan, encrypted } = await buildExportPlan(planDeps({ requestBlob, toPng }), {
      notebookId: nb.id,
      pageIds: null,
      options: AS_SHOWN,
      createdAtMs: 1_700_000_000_000,
    });

    expect(encrypted).toBe(false);
    expect(plan.meta).toEqual({ title: 'Field notes', createdAtMs: 1_700_000_000_000 });
    expect(plan.pages.map((p) => p.pageId)).toEqual([fromRemote.id, fromLost.id, items.id]);
    expect(plan.pages[0]?.pdf).toEqual({
      hash: remote,
      pageIndex: 0,
      rotation: 0,
      x: 0,
      y: 0,
      w: 612,
      h: 792,
    });
    expect(plan.pages[0]?.template).toBeNull();
    expect(plan.pages.map((p) => p.skippedItems)).toEqual([0, 1, 1]);
    expect(plan.pages[1]?.pdf).toBeNull();
    expect(plan.sources.map((s) => [s.hash, s.password])).toEqual([[remote, null]]);
    expect(requestBlob.mock.calls).toEqual([
      [remote, 'background'],
      [MISSING, 'background'],
    ]);
    // The GIF is converted once for both of its items.
    expect(toPng).toHaveBeenCalledTimes(1);
    expect(plan.images.map((i) => [i.sha256, i.mime])).toEqual([
      [gif, 'image/png'],
      [png, 'image/png'],
    ]);
    expect(plan.pages[2]?.images.map((i) => i.sha256)).toEqual([gif, png, gif]);
    expect(exportPart.mock.calls.map(([item]) => item.id).sort()).toEqual([
      'gif',
      'gif2',
      'lost',
      'png',
    ]);
  });

  it('leaves out images it cannot convert and blobs it cannot fetch without a sync engine', async () => {
    const gif = await putBlob(ascii('GIF89a'), 'image/gif');
    handle.services.items.register(itemKind('t-gif', () => Promise.resolve(imagePart(gif))));
    const nb = await book();
    const page = nb.addPage();
    nb.addPage(pdfPage(MISSING));
    await nb.fill(page, (p) => {
      p.createItem({ id: 'i1', kind: 't-gif', frame: FRAME }, 'local');
    });
    const { plan } = await buildExportPlan(
      planDeps({ toPng: () => Promise.reject(new Error('no canvas')) }),
      { notebookId: nb.id, pageIds: null, options: AS_SHOWN, createdAtMs: 0 },
    );
    expect(plan.images).toEqual([]);
    expect(plan.sources).toEqual([]);
    expect(plan.pages.map((p) => p.skippedItems)).toEqual([1, 1]);
  });

  it('places a custom template image only with paper lines on, and drops lines and dividers without them', async () => {
    const png = await putBlob(PNG, 'image/png');
    const custom = (blob: string) => ({
      kind: 'custom',
      customId: 'c1',
      name: 'Dots',
      blob,
      mime: 'image/png',
      bytes: PNG.byteLength,
      sourceKind: 'image',
      naturalSize: { w: 612, h: 792 },
    });
    const nb = await book();
    nb.addPage({ template: custom(png) });
    nb.addPage({ template: custom(MISSING) });
    nb.addPage({ template: { kind: 'grid' } });
    const request = { notebookId: nb.id, pageIds: null, createdAtMs: 0 };

    const withLines = await buildExportPlan(planDeps(), { ...request, options: AS_SHOWN });
    expect(withLines.plan.pages[0]?.customImage).toEqual({
      sha256: png,
      x: 0,
      y: 0,
      w: 612,
      h: 792,
    });
    expect(withLines.plan.images.map((i) => i.sha256)).toEqual([png]);
    expect(withLines.plan.pages[1]?.customImage).toBeNull();
    expect(withLines.plan.pages.map((p) => p.skippedItems)).toEqual([0, 1, 0]);
    expect(withLines.plan.pages[2]?.template).not.toBeNull();

    const noLines = await buildExportPlan(planDeps(), {
      ...request,
      options: { style: 'asShown', includeLines: false },
    });
    expect(noLines.plan.images).toEqual([]);
    for (const p of noLines.plan.pages) {
      expect([p.customImage, p.template, p.divider, p.skippedItems]).toEqual([null, null, null, 0]);
    }
  });

  it('asks for the tone of source pages with ink only, and keeps light ink when that fails', async () => {
    const hash = await putBlob(ascii('%PDF-1.7 dark scan'), PDF);
    session.passwords.set(hash, 'secret');
    const nb = await book();
    const inked = nb.addPage(pdfPage(hash, 2));
    const bare = nb.addPage(pdfPage(hash, 3));
    await nb.fill(inked, (page) => {
      page.setStroke('s1', Uint8Array.of(1, 2, 3), 'local');
    });
    const request = { notebookId: nb.id, pageIds: null, options: AS_SHOWN, createdAtMs: 0 };

    const pdfTones = vi.fn<PdfTones>((_bytes, pages) =>
      Promise.resolve(pages.map(() => 'dark' as const)),
    );
    const dark = await buildExportPlan(planDeps({ pdfTones }), request);
    expect(pdfTones).toHaveBeenCalledTimes(1);
    expect(pdfTones.mock.calls[0]?.[1]).toEqual([{ pageIndex: 2, rotation: 0 }]);
    expect(pdfTones.mock.calls[0]?.[2]).toEqual({ password: 'secret' });
    expect(dark.plan.pages.map((p) => [p.pageId, p.tone])).toEqual([
      [inked.id, 'dark'],
      [bare.id, 'light'],
    ]);
    expect(dark.plan.sources[0]?.password).toBe('secret');
    expect(dark.encrypted).toBe(true);

    const failed = await buildExportPlan(
      planDeps({ pdfTones: () => Promise.reject(new Error('pdf.js failed')) }),
      request,
    );
    expect(failed.plan.pages[0]?.tone).toBe('light');

    const short = await buildExportPlan(planDeps({ pdfTones: () => Promise.resolve([]) }), request);
    expect(short.plan.pages[0]?.tone).toBe('light');

    const print = vi.fn<PdfTones>(lightTones);
    const printed = await buildExportPlan(planDeps({ pdfTones: print }), {
      ...request,
      options: { style: 'print', includeLines: true },
    });
    expect(print).not.toHaveBeenCalled();
    expect(printed.plan.pages.map((p) => [p.tone, p.surface])).toEqual([
      ['light', '#FFFFFF'],
      ['light', '#FFFFFF'],
    ]);
  });

  it('stops with an AbortError when the tone render is cancelled', async () => {
    const hash = await putBlob(ascii('%PDF-1.7'), PDF);
    const nb = await book();
    const inked = nb.addPage(pdfPage(hash));
    await nb.fill(inked, (page) => {
      page.setStroke('s1', Uint8Array.of(1), 'local');
    });
    const controller = new AbortController();
    const pdfTones = vi.fn<PdfTones>(() => Promise.reject(new DOMException('stop', 'AbortError')));
    await expect(
      buildExportPlan(planDeps({ pdfTones }), {
        notebookId: nb.id,
        pageIds: null,
        options: AS_SHOWN,
        createdAtMs: 0,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(pdfTones.mock.calls[0]?.[2]).toEqual({ password: null, signal: controller.signal });
  });

  it('flags a source that declares encryption without a session password', async () => {
    const hash = await putBlob(ascii('%PDF-1.7 trailer << /Encrypt 9 0 R >>'), PDF);
    const nb = await book();
    nb.addPage(pdfPage(hash));
    const { encrypted } = await buildExportPlan(planDeps(), {
      notebookId: nb.id,
      pageIds: null,
      options: AS_SHOWN,
      createdAtMs: 0,
    });
    expect(encrypted).toBe(true);
  });

  it('loads the font files of runs with boxes in key order and leaves out files it cannot load', async () => {
    const run = (face: string, weight: number, boxes: number) => ({
      text: 'Run',
      font: face,
      weight,
      sizePt: 12,
      color: '#191820',
      boxes: Array.from({ length: boxes }, (_, i) => ({ x: 0, y: i * 14, w: 50, h: 14 })),
    });
    const textPart: ExportItem = {
      kind: 'text',
      frame: FRAME,
      runs: [run('newsreader', 700, 1), run('jetbrains-mono', 400, 0), run('inter', 400, 2)],
    };
    handle.services.items.register(itemKind('t-text', () => Promise.resolve(textPart)));
    const nb = await book();
    const page = nb.addPage();
    await nb.fill(page, (p) => {
      p.createItem({ id: 't1', kind: 't-text', frame: FRAME }, 'local');
    });
    const missing = fontFileKey('inter', 700, 'normal');
    const fonts = fakeFonts(new Set([missing]));
    const { plan } = await buildExportPlan(planDeps({ fonts }), {
      notebookId: nb.id,
      pageIds: null,
      options: AS_SHOWN,
      createdAtMs: 0,
    });
    const keys = [
      fontFileKey('newsreader', 700, 'normal'),
      missing,
      fontFileKey('inter', 400, 'normal'),
    ].sort();
    expect(fonts.asked).toEqual(keys);
    expect(plan.fonts.map((f) => f.key)).toEqual(keys.filter((k) => k !== missing));
    expect(plan.pages[0]?.texts[0]?.runs.map((r) => r.boxes.length)).toEqual([1, 0, 2]);
  });

  it('plans only the chosen pages, reports progress and stops between pages when cancelled', async () => {
    const nb = await book();
    const pages = [nb.addPage(), nb.addPage(), nb.addPage()];
    const [first, , third] = pages as [PageEntry, PageEntry, PageEntry];
    const progress: [number, number][] = [];
    const { plan } = await buildExportPlan(planDeps(), {
      notebookId: nb.id,
      pageIds: [third.id, first.id, 'not-a-page'],
      options: AS_SHOWN,
      createdAtMs: 0,
      onProgress: (done, total) => progress.push([done, total]),
    });
    expect(plan.pages.map((p) => p.pageId)).toEqual([first.id, third.id]);
    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ]);

    const controller = new AbortController();
    const release = vi.spyOn(handle.services.docStore, 'release');
    await expect(
      buildExportPlan(planDeps(), {
        notebookId: nb.id,
        pageIds: null,
        options: AS_SHOWN,
        createdAtMs: 0,
        signal: controller.signal,
        onProgress: () => {
          controller.abort();
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    // The notebook doc and the one page doc it opened are released.
    expect(release.mock.calls.map(([id]) => id)).toEqual([
      notebookDocId(nb.id),
      pageDocId(first.id),
    ]);
  });
});

describe('buildExportPlan for a selection (C2)', () => {
  const NO_LINES: ExportOptions = { style: 'asShown', includeLines: false };
  const BOUNDS = { x: 40, y: 60, w: 200, h: 40 };
  const ids = (n: number, prefix: string): string[] =>
    Array.from({ length: n }, (_, i) => `${prefix}${String(i)}`);

  it('plans only the selection’s page, strokes and items, cropped to the bounds plus 12 pt', async () => {
    const png = await putBlob(PNG, 'image/png');
    const exportPart = vi.fn<ItemKind['exportPart']>(() => Promise.resolve(imagePart(png)));
    handle.services.items.register(itemKind('t-img', exportPart));
    const nb = await book();
    const other = nb.addPage();
    const page = nb.addPage();
    await nb.fill(page, (p) => {
      p.setStroke('s1', Uint8Array.of(1, 1), 'local');
      p.setStroke('s2', Uint8Array.of(2, 2, 2), 'local');
      p.setStroke('s3', Uint8Array.of(3), 'local');
      p.createItem({ id: 'i1', kind: 't-img', frame: FRAME }, 'local');
      p.createItem({ id: 'i2', kind: 't-img', frame: FRAME }, 'local');
    });
    const selection: ExportSelection = {
      pageId: page.id,
      strokeIds: ['s3', 's1', 'gone'],
      itemIds: ['i2'],
      bounds: BOUNDS,
    };
    const { plan } = await buildExportPlan(planDeps(), {
      notebookId: nb.id,
      // A selection plans its own page whatever the range says.
      pageIds: [other.id],
      options: NO_LINES,
      createdAtMs: 0,
      selection,
    });
    expect(plan.pages.map((p) => p.pageId)).toEqual([page.id]);
    const only = plan.pages[0];
    expect(only?.crop).toEqual({ x: 28, y: 48, w: 224, h: 64 });
    // The selected strokes in id order (s1, then s3); s2 and the unknown id are left out.
    expect(only?.strokes.offsets).toEqual(Uint32Array.of(0, 2, 3));
    expect([...(only?.strokes.bytes ?? [])]).toEqual([1, 1, 3]);
    expect(exportPart.mock.calls.map(([item]) => item.id)).toEqual(['i2']);
    expect(only?.images.map((i) => i.sha256)).toEqual([png]);
    expect([only?.template, only?.divider, only?.customImage]).toEqual([null, null, null]);

    // Whole-notebook plans carry no crop box: their pages stay as B7 wrote them.
    const whole = await buildExportPlan(planDeps(), {
      notebookId: nb.id,
      pageIds: null,
      options: AS_SHOWN,
      createdAtMs: 0,
    });
    expect(whole.plan.pages.map((p) => 'crop' in p)).toEqual([false, false]);
  });

  it('leaves a source PDF page out of a selection without paper lines, and keeps it with them', async () => {
    const hash = await putBlob(ascii('%PDF-1.7 page'), PDF);
    const nb = await book();
    const page = nb.addPage(pdfPage(hash));
    await nb.fill(page, (p) => {
      p.setStroke('s1', Uint8Array.of(1), 'local');
    });
    const selection: ExportSelection = {
      pageId: page.id,
      strokeIds: ['s1'],
      itemIds: [],
      bounds: BOUNDS,
    };
    const pdfTones = vi.fn<PdfTones>(lightTones);
    const request = { notebookId: nb.id, pageIds: null, createdAtMs: 0, selection };

    const bare = await buildExportPlan(planDeps({ pdfTones }), { ...request, options: NO_LINES });
    expect(bare.plan.sources).toEqual([]);
    expect(bare.plan.pages[0]?.pdf).toBeNull();
    expect(bare.plan.pages[0]?.skippedItems).toBe(0);
    expect(pdfTones).not.toHaveBeenCalled();

    const lined = await buildExportPlan(planDeps({ pdfTones }), { ...request, options: AS_SHOWN });
    expect(lined.plan.sources.map((s) => s.hash)).toEqual([hash]);
    expect(lined.plan.pages[0]?.pdf?.hash).toBe(hash);
    expect(lined.plan.pages[0]?.crop).toEqual({ x: 28, y: 48, w: 224, h: 64 });
  });

  it('stops over the stroke and item caps before it opens the notebook', async () => {
    const nb = await book();
    const page = nb.addPage();
    const open = vi.spyOn(handle.services.docStore, 'open');
    const plan = (strokeIds: readonly string[], itemIds: readonly string[]) =>
      buildExportPlan(planDeps(), {
        notebookId: nb.id,
        pageIds: null,
        options: NO_LINES,
        createdAtMs: 0,
        selection: { pageId: page.id, strokeIds, itemIds, bounds: BOUNDS },
      });

    await expect(plan(ids(5_001, 's'), [])).rejects.toMatchObject({
      name: 'ExportCapError',
      cap: 'strokes',
    });
    await expect(plan([], ids(101, 'i'))).rejects.toBeInstanceOf(ExportCapError);
    await expect(plan([], ids(101, 'i'))).rejects.toMatchObject({ cap: 'items' });
    expect(open).not.toHaveBeenCalled();
    // At the caps exactly, the plan goes ahead.
    const { plan: atCaps } = await plan(ids(5_000, 's'), ids(100, 'i'));
    expect(atCaps.pages.map((p) => p.pageId)).toEqual([page.id]);
  });

  it('stops over the byte cap before it reads the bytes past it; whole notebooks are not capped', async () => {
    const huge = 'e'.repeat(64);
    handle.services.items.register(itemKind('t-huge', () => Promise.resolve(imagePart(huge))));
    const arrayBuffer = vi.fn(() => Promise.resolve(new ArrayBuffer(0)));
    const big = { size: MAX_SELECTION_EXPORT_BYTES + 1, type: 'image/png', arrayBuffer };
    const requestBlob = vi.fn<RequestBlob>(() => Promise.resolve(big as unknown as Blob));
    const nb = await book();
    const page = nb.addPage();
    await nb.fill(page, (p) => {
      p.createItem({ id: 'big', kind: 't-huge', frame: FRAME }, 'local');
    });
    const deps = planDeps({ requestBlob, toPng: () => Promise.reject(new Error('no canvas')) });

    await expect(
      buildExportPlan(deps, {
        notebookId: nb.id,
        pageIds: null,
        options: NO_LINES,
        createdAtMs: 0,
        selection: { pageId: page.id, strokeIds: [], itemIds: ['big'], bounds: BOUNDS },
      }),
    ).rejects.toMatchObject({ name: 'ExportCapError', cap: 'bytes' });
    expect(arrayBuffer).not.toHaveBeenCalled();

    await buildExportPlan(deps, {
      notebookId: nb.id,
      pageIds: null,
      options: AS_SHOWN,
      createdAtMs: 0,
    });
    expect(arrayBuffer).toHaveBeenCalledTimes(1);
  });
});

function imagePart(sha256: string): ExportItem {
  return { kind: 'image', sha256, mime: 'image/png', frame: FRAME, crop: null };
}
