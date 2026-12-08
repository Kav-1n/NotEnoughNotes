import { afterEach, describe, expect, it } from 'vitest';
import { pageDocId, pageOf } from '@/model';
import { buildTextContent } from '@/features/text';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import {
  extractPage,
  fragmentText,
  hwrPlainText,
  parseHwrLine,
  parseHwrLines,
  parsePdfTextPage,
  pdfPlainText,
  pdfTextKey,
  readHwrLines,
  readPageTyped,
  readPdfText,
  typedTextOf,
  type HwrLine,
  type SourceDeps,
  type TypedPageLike,
} from './sources';

const text = (...inserts: unknown[]) => ({ toDelta: () => inserts.map((insert) => ({ insert })) });
const block = (...children: unknown[]) => ({ toArray: () => children });

describe('fragmentText', () => {
  it('joins string inserts per block with a newline between blocks', () => {
    const fragment = block(block(text('Hello ', 'world')), block(text('Second')));
    expect(fragmentText(fragment)).toBe('Hello world\nSecond');
  });

  it('skips embeds and walks nested blocks (tables, lists)', () => {
    const table = block(block(block(block(text('cell a'))), block(block(text('cell b')))));
    const fragment = block(block(text('a', { image: 'x' }, 'b')), table, block(text('end')));
    expect(fragmentText(fragment)).toBe('ab\ncell a\ncell b\nend');
  });

  it('never throws and treats anything else as no text', () => {
    expect(fragmentText(null)).toBe('');
    expect(fragmentText({})).toBe('');
    expect(fragmentText({ toArray: () => 'nope' })).toBe('');
    expect(
      fragmentText({
        toArray: () => {
          throw new Error('broken');
        },
      }),
    ).toBe('');
    let deep: unknown = block(text('deep'));
    for (let i = 0; i < 40; i++) deep = block(deep);
    expect(() => fragmentText(deep)).not.toThrow();
  });
});

describe('typedTextOf', () => {
  it('reads live text items only, in item order', () => {
    const frame = { x: 1, y: 2, w: 3, h: 4, rot: 0 };
    const fragments: Record<string, unknown> = {
      a: block(block(text('first'))),
      b: block(block(text('deleted'))),
      c: block(block(text('   '))),
      d: block(block(text('second'))),
    };
    const page: TypedPageLike = {
      items: () => [
        { id: 'a', kind: 'text', frame },
        { id: 'b', kind: 'text', frame },
        { id: 'img', kind: 'image', frame },
        { id: 'c', kind: 'text', frame },
        { id: 'd', kind: 'text', frame },
      ],
      isDeleted: (id) => id === 'b',
      textFragment: (id) => fragments[id] ?? null,
    };
    expect(typedTextOf(page)).toEqual([
      { itemId: 'a', frame, text: 'first' },
      { itemId: 'd', frame, text: 'second' },
    ]);
  });
});

describe('parsePdfTextPage and pdfPlainText', () => {
  const box = { x: 10, y: 20, w: 30, h: 12 };
  const valid = {
    v: 1,
    pageIndex: 2,
    size: { w: 612, h: 792 },
    items: [
      { str: 'Quarterly', box, dir: 'ltr', eol: false },
      { str: 'report', box, dir: 'ltr', eol: true },
      { str: '', box, dir: 'ltr', eol: false },
      { str: 'Revenue', box, eol: false },
      { str: 'bad box', box: { x: 0, y: 0, w: Number.NaN, h: 1 }, dir: 'ltr', eol: false },
      'not an item',
    ],
  };

  it('accepts a v1 page, drops malformed items and defaults dir', () => {
    const page = parsePdfTextPage(valid);
    expect(page).not.toBeNull();
    if (page === null) return;
    expect(page.pageIndex).toBe(2);
    expect(page.size).toEqual({ w: 612, h: 792 });
    expect(page.items.map((item) => item.str)).toEqual(['Quarterly', 'report', '', 'Revenue']);
    expect(page.items[3]?.dir).toBe('ltr');
    expect(pdfPlainText(page)).toBe('Quarterly report\nRevenue');
  });

  it('rejects anything but a well-formed v1 page', () => {
    expect(parsePdfTextPage(undefined)).toBeNull();
    expect(parsePdfTextPage('text')).toBeNull();
    expect(parsePdfTextPage({ ...valid, v: 2 })).toBeNull();
    expect(parsePdfTextPage({ ...valid, pageIndex: Number.NaN })).toBeNull();
    expect(parsePdfTextPage({ ...valid, items: 'x' })).toBeNull();
    expect(parsePdfTextPage({ ...valid, size: { w: -1, h: 2 } })).toBeNull();
    expect(parsePdfTextPage({ ...valid, size: null })).toBeNull();
  });

  it('keys PDF text by blob and page index (B7 seam)', () => {
    expect(pdfTextKey({ blob: 'abc', pageIndex: 4, rotation: 0 })).toEqual(['pdfText', 'abc', '4']);
  });
});

describe('handwriting lines', () => {
  const line = (text: string, x: number, y: number): HwrLine => ({
    v: 1,
    model: 'm@1',
    text,
    bounds: { x, y, w: 50, h: 20 },
    strokeIds: ['s1'],
  });

  it('validates stored lines', () => {
    expect(parseHwrLine(line('hello', 0, 0))).toEqual(line('hello', 0, 0));
    expect(parseHwrLine({ ...line('a', 0, 0), v: 2 })).toBeNull();
    expect(parseHwrLine({ ...line('a', 0, 0), text: 3 })).toBeNull();
    expect(parseHwrLine({ ...line('a', 0, 0), bounds: { x: 0, y: 0, w: -1, h: 1 } })).toBeNull();
    expect(parseHwrLine({ ...line('a', 0, 0), strokeIds: 'x' })).toBeNull();
    expect(parseHwrLine({ ...line('a', 0, 0), strokeIds: ['s1', 2, 's3'] })?.strokeIds).toEqual([
      's1',
      's3',
    ]);
  });

  it('keeps non-empty lines, top to bottom then left to right', () => {
    const lines = parseHwrLines([
      line('third', 0, 90),
      line(' ', 0, 10),
      line('second', 120, 10),
      { junk: true },
      line('first', 5, 10),
    ]);
    expect(lines.map((l) => l.text)).toEqual(['first', 'second', 'third']);
    expect(hwrPlainText(lines)).toBe('first\nsecond\nthird');
  });
});

describe('page extraction over the real stores', () => {
  let handle: TestServicesHandle | null = null;

  afterEach(async () => {
    await handle?.dispose();
    handle = null;
  });

  async function setup(): Promise<{ deps: SourceDeps; opens: string[]; releases: string[] }> {
    handle = await createTestServices();
    const { services } = handle;
    const opens: string[] = [];
    const releases: string[] = [];
    const deps: SourceDeps = {
      store: services.store,
      model: services.model,
      docStore: {
        open: (id) => {
          opens.push(id);
          return services.docStore.open(id);
        },
        release: (id) => {
          releases.push(id);
          services.docStore.release(id);
        },
      },
    };
    const doc = await services.docStore.open(pageDocId('p1'));
    const page = pageOf(doc, services.model);
    page.createItem({
      kind: 'text',
      frame: { x: 40, y: 60, w: 200, h: 80, rot: 0 },
      content: buildTextContent('Hello\nWorld'),
    });
    const gone = page.createItem({
      kind: 'text',
      frame: { x: 40, y: 300, w: 200, h: 80, rot: 0 },
      content: buildTextContent('Removed text'),
    });
    page.deleteItem(gone.id);
    services.docStore.release(pageDocId('p1'));

    const box = { x: 0, y: 0, w: 10, h: 10 };
    const lines: [string, unknown][] = [
      ['b', { v: 1, model: 'm@1', text: 'buy milk', bounds: { ...box, y: 200 }, strokeIds: [] }],
      ['a', { v: 1, model: 'm@1', text: 'meeting notes', bounds: box, strokeIds: [] }],
      ['c', { v: 9, model: 'm@1', text: 'future format', bounds: box, strokeIds: [] }],
    ];
    await services.store.tx(['derived'], 'readwrite', async (t) => {
      const derived = t.objectStore('derived');
      await derived.put(
        {
          v: 1,
          pageIndex: 0,
          size: { w: 612, h: 792 },
          items: [{ str: 'Invoice total', box, dir: 'ltr', eol: true }],
        },
        ['pdfText', 'blob-1', '0'],
      );
      for (const [hash, value] of lines) await derived.put(value, ['hwr', 'p1', hash]);
      await derived.put({ v: 1, model: 'm@1', text: 'other page', bounds: box, strokeIds: [] }, [
        'hwr',
        'p2',
        'a',
      ]);
    });
    return { deps, opens, releases };
  }

  it('extracts the three sources and releases the page document', async () => {
    const { deps, opens, releases } = await setup();
    let slices = 0;
    const input = await extractPage(
      deps,
      { pageId: 'p1', pdf: { blob: 'blob-1', pageIndex: 0, rotation: 0 } },
      (fn) => {
        slices++;
        return Promise.resolve(fn());
      },
    );
    expect(input).toEqual({
      pageId: 'p1',
      typed: 'Hello\nWorld',
      pdf: 'Invoice total',
      hwr: 'meeting notes\nbuy milk',
    });
    expect(slices).toBe(1);
    expect(opens).toEqual([pageDocId('p1')]);
    expect(releases).toEqual([pageDocId('p1')]);
  });

  it('treats a page without PDF text or lines as empty sources', async () => {
    const { deps } = await setup();
    const input = await extractPage(deps, {
      pageId: 'p3',
      pdf: { blob: 'missing', pageIndex: 1, rotation: 0 },
    });
    expect(input).toEqual({ pageId: 'p3', typed: '', pdf: '', hwr: '' });
  });

  it('reads typed items with frames, PDF text and lines on their own', async () => {
    const { deps } = await setup();
    const typed = await readPageTyped(deps, 'p1');
    expect(typed.map((item) => item.text)).toEqual(['Hello\nWorld']);
    expect(typed[0]?.frame).toEqual({ x: 40, y: 60, w: 200, h: 80, rot: 0 });
    const pdf = await readPdfText(deps.store, { blob: 'blob-1', pageIndex: 0, rotation: 0 });
    expect(pdf?.items.map((item) => item.str)).toEqual(['Invoice total']);
    const lines = await readHwrLines(deps.store, 'p1');
    expect(lines.map((l) => l.text)).toEqual(['meeting notes', 'buy milk']);
  });

  it('treats a document that fails to open as no typed text', async () => {
    const { deps } = await setup();
    const failing: SourceDeps = {
      ...deps,
      docStore: {
        open: () => Promise.reject(new Error('quota')),
        release: () => {
          throw new Error('must not release a document that never opened');
        },
      },
    };
    expect(await readPageTyped(failing, 'p1')).toEqual([]);
    const input = await extractPage(failing, { pageId: 'p1' });
    expect(input.typed).toBe('');
    expect(input.hwr).toBe('meeting notes\nbuy milk');
  });
});
