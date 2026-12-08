import { describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine/types';
import {
  bindFind,
  compareHits,
  createFindController,
  findControllerOf,
  hwrHits,
  pdfHits,
  pdfSubBox,
  subscribeFindBinding,
  typedHits,
  type FindHit,
  type FindReaders,
} from './find';
import type { HwrLine, PdfTextPage, TypedItemText } from './sources';
import type { FindPage, FindResult } from './types';

const FRAME = { x: 10, y: 20, w: 200, h: 40, rot: 0 };

function typed(itemId: string, text: string, y = 20): TypedItemText {
  return { itemId, text, frame: { ...FRAME, y } };
}

function page(
  pageId: string,
  pageNo: number,
  terms: string[],
  sources: FindPage['sources'],
): FindPage {
  return { pageId, pageNo, terms, sources };
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await tick();
}

describe('hit builders', () => {
  it('builds one typed hit per matching word with stable ids', () => {
    const hits = typedHits(
      { pageId: 'p1', pageNo: 1 },
      [typed('a', 'Biology and more biology'), typed('b', 'chemistry')],
      ['biology'],
    );
    expect(hits.map((h) => [h.id, h.range.start, h.range.end, h.match])).toEqual([
      ['p1:typed:a:0', 0, 7, 0],
      ['p1:typed:a:1', 17, 24, 1],
    ]);
  });

  it('splits PDF boxes by character share, mirrored for rtl and vertical for ttb', () => {
    const item = { str: 'abcdefghij', box: { x: 100, y: 50, w: 100, h: 10 }, dir: 'ltr' };
    expect(pdfSubBox(item, { start: 2, end: 5 })).toEqual({ x: 120, y: 50, w: 30, h: 10 });
    expect(pdfSubBox({ ...item, dir: 'rtl' }, { start: 0, end: 2 })).toEqual({
      x: 180,
      y: 50,
      w: 20,
      h: 10,
    });
    expect(
      pdfSubBox({ ...item, dir: 'ttb', box: { x: 0, y: 0, w: 10, h: 100 } }, { start: 5, end: 10 }),
    ).toEqual({ x: 0, y: 50, w: 10, h: 50 });
    // Out-of-range offsets clamp to the item.
    expect(pdfSubBox({ ...item, str: '' }, { start: 3, end: 9 }).w).toBe(0);
  });

  it('builds PDF hits per item and match', () => {
    const text: PdfTextPage = {
      v: 1,
      pageIndex: 0,
      size: { w: 600, h: 800 },
      items: [
        { str: 'Cell biology', box: { x: 0, y: 100, w: 120, h: 12 }, dir: 'ltr', eol: true },
        { str: 'nothing here', box: { x: 0, y: 120, w: 120, h: 12 }, dir: 'ltr', eol: true },
      ],
    };
    const hits = pdfHits({ pageId: 'p1', pageNo: 1 }, text, ['biology']);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.id).toBe('p1:pdf:0:0');
    expect(hits[0]?.box.x).toBeCloseTo(50);
    expect(pdfHits({ pageId: 'p1', pageNo: 1 }, null, ['biology'])).toEqual([]);
  });

  it('builds one handwriting hit per matching line', () => {
    const line = (text: string, id: string, y: number): HwrLine => ({
      v: 1,
      model: 'm@1',
      text,
      bounds: { x: 5, y, w: 100, h: 20 },
      strokeIds: [id],
    });
    const hits = hwrHits(
      { pageId: 'p1', pageNo: 2 },
      [
        line('my biology homework', 's1', 10),
        line('groceries', 's2', 40),
        { ...line('biology', 's3', 70), strokeIds: [] },
      ],
      ['biology'],
    );
    expect(hits.map((h) => h.id)).toEqual(['p1:hwr:s1']);
    expect(hits[0]?.pageNo).toBe(2);
  });

  it('orders hits by page, row, column and match order', () => {
    const base = typedHits({ pageId: 'p2', pageNo: 2 }, [typed('a', 'x x', 20)], ['x']);
    const pdf = pdfHits(
      { pageId: 'p1', pageNo: 1 },
      {
        v: 1,
        pageIndex: 0,
        size: { w: 1, h: 1 },
        items: [{ str: 'x', box: { x: 300, y: 21, w: 5, h: 5 }, dir: 'ltr', eol: false }],
      },
      ['x'],
    );
    const early = typedHits({ pageId: 'p1', pageNo: 1 }, [typed('b', 'x', 21)], ['x']);
    const sorted = [...base, ...pdf, ...early].sort(compareHits).map((h) => h.id);
    expect(sorted).toEqual(['p1:typed:b:0', 'p1:pdf:0:0', 'p2:typed:a:0', 'p2:typed:a:1']);
  });
});

interface Harness {
  readonly controller: ReturnType<typeof createFindController>;
  readonly find: ReturnType<typeof vi.fn>;
  readonly show: ReturnType<typeof vi.fn>;
  readonly announce: ReturnType<typeof vi.fn>;
  fire(): void;
  hasTimer(): boolean;
  emitIndex(): void;
  setCurrent(id: string | null): void;
}

function harness(
  respond: (text: string) => Promise<FindResult | null>,
  texts: Record<string, TypedItemText[]>,
  readers: Partial<FindReaders> = {},
): Harness {
  const order = ['p1', 'p2', 'p3'];
  let current: string | null = 'p1';
  let timer: (() => void) | null = null;
  let indexListener: (() => void) | null = null;
  const find = vi.fn((_notebookId: string, text: string) => respond(text));
  const show = vi.fn();
  const announce = vi.fn();
  const controller = createFindController({
    notebookId: 'nb',
    client: {
      find,
      subscribeIndex: (listener) => {
        indexListener = listener;
        return () => {
          indexListener = null;
        };
      },
    },
    readers: {
      typed: (id) => Promise.resolve(texts[id] ?? []),
      pdf: () => Promise.resolve(null),
      hwr: () => Promise.resolve([]),
      ...readers,
    },
    currentPageId: () => current,
    pageNo: (id) => order.indexOf(id) + 1,
    show,
    announce,
    setTimeout: (fn) => {
      timer = fn;
      return 1;
    },
    clearTimeout: () => {
      timer = null;
    },
  });
  return {
    controller,
    find,
    show,
    announce,
    fire: () => {
      const fn = timer;
      timer = null;
      fn?.();
    },
    hasTimer: () => timer !== null,
    emitIndex: () => indexListener?.(),
    setCurrent: (id) => {
      current = id;
    },
  };
}

const TEXTS = {
  p1: [typed('a', 'biology one')],
  p2: [typed('b', 'biology two'), typed('c', 'more biology', 80)],
};
const BIO_PAGES: FindResult = {
  pages: [page('p1', 1, ['biology'], ['typed']), page('p2', 2, ['biology'], ['typed'])],
  partial: false,
};

describe('createFindController', () => {
  it('opens with a query, starts at the current page and reads the readout', async () => {
    const h = harness(() => Promise.resolve(BIO_PAGES), TEXTS);
    h.setCurrent('p2');
    h.controller.open({ query: 'bio' });
    expect(h.controller.getSnapshot()).toMatchObject({ open: true, query: 'bio', focusSeq: 1 });
    await settle();
    expect(h.controller.getSnapshot()).toMatchObject({ total: 3, index: 1, pending: false });
    expect(h.controller.current()?.id).toBe('p2:typed:b:0');
    expect(h.show).toHaveBeenCalledWith(expect.objectContaining({ id: 'p2:typed:b:0' }), 'nearest');
    expect(h.announce).toHaveBeenLastCalledWith(1, 3);
  });

  it('debounces typing and runs only the last query', async () => {
    const h = harness(() => Promise.resolve(BIO_PAGES), TEXTS);
    h.controller.open();
    h.controller.setQuery('b');
    h.controller.setQuery('bi');
    h.controller.setQuery('bio');
    expect(h.controller.getSnapshot().pending).toBe(true);
    expect(h.find).not.toHaveBeenCalled();
    h.fire();
    await settle();
    expect(h.find).toHaveBeenCalledTimes(1);
    expect(h.find).toHaveBeenCalledWith('nb', 'bio');
    expect(h.controller.getSnapshot().total).toBe(3);
  });

  it('drops a stale reply that arrives after a newer query', async () => {
    let releaseFirst: (value: FindResult) => void = () => undefined;
    const h = harness(
      (text) =>
        text === 'old'
          ? new Promise<FindResult>((resolve) => {
              releaseFirst = resolve;
            })
          : Promise.resolve({ pages: [page('p1', 1, ['one'], ['typed'])], partial: true }),
      TEXTS,
    );
    h.controller.open({ query: 'old' });
    h.controller.setQuery('one');
    h.fire();
    await settle();
    releaseFirst(BIO_PAGES);
    await settle();
    expect(h.controller.getSnapshot()).toMatchObject({ query: 'one', total: 1, partial: true });
    expect(h.controller.hits().map((hit) => hit.id)).toEqual(['p1:typed:a:0']);
  });

  it('wraps next and previous and centres each hit', async () => {
    const h = harness(() => Promise.resolve(BIO_PAGES), TEXTS);
    h.controller.open({ query: 'bio' });
    await settle();
    h.controller.prev();
    expect(h.controller.getSnapshot().index).toBe(2);
    expect(h.show).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'p2:typed:c:0' }),
      'centre',
    );
    h.controller.next();
    expect(h.controller.getSnapshot().index).toBe(0);
    expect(h.announce).toHaveBeenLastCalledWith(0, 3);
  });

  it('starts on the first hit of a revealed page', async () => {
    const h = harness(() => Promise.resolve(BIO_PAGES), TEXTS);
    h.controller.open({ query: 'bio', pageId: 'p2' });
    await settle();
    expect(h.controller.current()?.pageId).toBe('p2');
    expect(h.show).toHaveBeenCalledWith(expect.objectContaining({ pageId: 'p2' }), 'centre');
  });

  it('re-runs on index changes and keeps the current hit without moving the camera', async () => {
    let pages = BIO_PAGES;
    const texts: Record<string, TypedItemText[]> = { ...TEXTS };
    const h = harness(() => Promise.resolve(pages), texts);
    h.controller.open({ query: 'bio' });
    await settle();
    h.controller.next();
    const currentId = h.controller.current()?.id;
    expect(h.controller.getSnapshot().index).toBe(1);
    h.show.mockClear();
    texts.p0 = [typed('z', 'biology zero')];
    pages = { pages: [page('p0', 0, ['biology'], ['typed']), ...BIO_PAGES.pages], partial: false };
    h.emitIndex();
    await settle();
    expect(h.find).toHaveBeenCalledTimes(2);
    expect(h.controller.current()?.id).toBe(currentId);
    expect(h.controller.getSnapshot()).toMatchObject({ index: 2, total: 4 });
    expect(h.show).not.toHaveBeenCalled();
  });

  it('keeps the camera move and the announcement of a typed query when an index change lands first', async () => {
    const replies: ((value: FindResult) => void)[] = [];
    const h = harness(
      () =>
        new Promise<FindResult>((resolve) => {
          replies.push(resolve);
        }),
      TEXTS,
    );
    h.controller.open();
    h.controller.setQuery('bio');
    // In the debounce, the index change waits: the typed query reads the new index when it runs.
    h.emitIndex();
    expect(h.find).not.toHaveBeenCalled();
    expect(h.hasTimer()).toBe(true);
    h.fire();
    await settle();
    expect(h.find).toHaveBeenCalledTimes(1);
    // While it runs, the index change re-runs it with the query's own camera move and announcement.
    h.emitIndex();
    await settle();
    expect(h.find).toHaveBeenCalledTimes(2);
    for (const reply of replies) reply(BIO_PAGES);
    await settle();
    expect(h.controller.getSnapshot()).toMatchObject({ total: 3, index: 0, pending: false });
    expect(h.show).toHaveBeenCalledTimes(1);
    expect(h.show).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1:typed:a:0' }), 'nearest');
    expect(h.announce).toHaveBeenCalledTimes(1);
    expect(h.announce).toHaveBeenLastCalledWith(0, 3);
    // Once shown, a later index change is a plain refresh again.
    h.emitIndex();
    replies.at(-1)?.(BIO_PAGES);
    await settle();
    expect(h.find).toHaveBeenCalledTimes(3);
    expect(h.show).toHaveBeenCalledTimes(1);
    expect(h.announce).toHaveBeenCalledTimes(1);
  });

  it('closes without losing the query, and reopening runs it again', async () => {
    const h = harness(() => Promise.resolve(BIO_PAGES), TEXTS);
    h.controller.open({ query: 'bio' });
    await settle();
    h.controller.close();
    expect(h.controller.getSnapshot()).toMatchObject({
      open: false,
      total: 0,
      index: -1,
      query: 'bio',
    });
    expect(h.controller.hits()).toEqual([]);
    h.emitIndex();
    await settle();
    expect(h.find).toHaveBeenCalledTimes(1);
    h.controller.open();
    await settle();
    expect(h.controller.getSnapshot()).toMatchObject({ open: true, total: 3, focusSeq: 2 });
  });

  it('clears hits for an empty query and reports no matches', async () => {
    const h = harness(
      (text) => Promise.resolve(text === 'zzz' ? { pages: [], partial: false } : BIO_PAGES),
      TEXTS,
    );
    h.controller.open({ query: 'bio' });
    await settle();
    h.controller.setQuery('');
    expect(h.controller.getSnapshot()).toMatchObject({ total: 0, index: -1, pending: false });
    expect(h.hasTimer()).toBe(false);
    h.controller.setQuery('zzz');
    h.fire();
    await settle();
    expect(h.announce).toHaveBeenLastCalledWith(-1, 0);
    h.controller.next();
    expect(h.show).toHaveBeenCalledTimes(1);
  });

  it('drops only the page whose reader fails', async () => {
    const h = harness(() => Promise.resolve(BIO_PAGES), TEXTS, {
      typed: (id) => (id === 'p1' ? Promise.reject(new Error('gone')) : Promise.resolve(TEXTS.p2)),
    });
    h.controller.open({ query: 'bio' });
    await settle();
    expect(h.controller.hits().every((hit: FindHit) => hit.pageId === 'p2')).toBe(true);
  });

  it('treats a failing find as no matches and stops after destroy', async () => {
    const h = harness(() => Promise.reject(new Error('worker down')), TEXTS);
    h.controller.open({ query: 'bio' });
    await settle();
    expect(h.controller.getSnapshot()).toMatchObject({ total: 0, pending: false });
    h.controller.destroy();
    h.controller.open({ query: 'x' });
    expect(h.controller.getSnapshot().query).toBe('bio');
  });

  it('binds one controller per engine and notifies the bar', () => {
    const h = harness(() => Promise.resolve(BIO_PAGES), TEXTS);
    const engine = {} as Engine;
    const listener = vi.fn();
    const off = subscribeFindBinding(listener);
    const unbind = bindFind(engine, h.controller);
    expect(findControllerOf(engine)).toBe(h.controller);
    unbind();
    expect(findControllerOf(engine)).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    off();
  });
});
