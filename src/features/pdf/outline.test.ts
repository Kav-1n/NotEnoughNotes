/**
 * B7 PDF outlines in B4's Outlines tab (item 6, `PDF-3`): `getOutline()` read with destinations resolved and titles
 * cleaned, capped at `OUTLINE_MAX_NODES` nodes and `OUTLINE_MAX_DEPTH` levels; flattened in reading order with
 * `level` onto the first notebook page that shows each PDF page (source id `'b7.pdf'`); resolved in the background on
 * the prefetch lane, cached, and republished when entries change.
 */
import * as pdfjsNode from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it, vi } from 'vitest';
import type { Scheduler, Task } from '@/lib/scheduler';
import type { PdfPageRef } from '@/model';
import type { OutlineEntry, OutlineSource } from '@/features/templates';
import { getNodeFs, getNodePath } from '@/test/nodeFs';
import { OUTLINE_MAX_DEPTH, OUTLINE_MAX_NODES } from './constants';
import type { PdfDocs, PdfDocStatus } from './docs';
import {
  createPdfOutlineHub,
  createPdfOutlineProvider,
  mapOutlineEntries,
  readPdfOutline,
  type PdfOutlineDoc,
  type PdfOutlineNode,
  type PdfOutlineProvider,
} from './outline';
import { configurePdfjs, openPdf, setPdfjsForTests, type DocLease } from './pdfjs';

/** pdf.js parses (and decrypts) for real in these waits: room for a loaded server and coverage. */
const PDFJS_WAIT = { timeout: 10_000 } as const;
const fs = getNodeFs() as unknown as { readFileSync(path: string): Uint8Array };
const path = getNodePath();

function scriptedDoc(outline: unknown): PdfOutlineDoc {
  return {
    numPages: 3,
    getOutline: () => Promise.resolve(outline),
    getDestination: (name: string) => Promise.resolve(name === 'two' ? [1] : null),
    getPageIndex: () => Promise.reject(new Error('no refs here')),
    getPage: () => Promise.reject(new Error('not used')),
  } as unknown as PdfOutlineDoc;
}

function node(title: unknown, dest: unknown, items: unknown[] = []): Record<string, unknown> {
  return { title, dest, items };
}

describe('readPdfOutline', () => {
  it('reads links.pdf’s outline with each destination resolved to a page index', async () => {
    setPdfjsForTests(pdfjsNode);
    configurePdfjs({ assetBase: `${path.resolve('node_modules/pdfjs-dist')}/` });
    const bytes = new Uint8Array(fs.readFileSync(path.resolve('e2e/fixtures/pdf/links.pdf')));
    const opened = await openPdf(bytes);
    try {
      expect(await readPdfOutline(opened.doc)).toEqual([
        { title: 'Chapter one', pageIndex: 0, items: [] },
        {
          title: 'Chapter three',
          pageIndex: 2,
          items: [{ title: 'Section 3.1', pageIndex: 2, items: [] }],
        },
      ]);
    } finally {
      await opened.task.destroy();
    }
  });

  it('cleans titles, keeps nodes without a destination and skips what is not a node', async () => {
    const nodes = await readPdfOutline(
      scriptedDoc([
        node('  Tabs\tand\u0000controls \u007f  here ', 'two'),
        node(42, null),
        null,
        'loose',
        node('Unknown name', 'nowhere'),
        { title: 'No items field', dest: [0] },
      ]),
    );
    expect(nodes).toEqual([
      { title: 'Tabs and controls here', pageIndex: 1, items: [] },
      { title: '', pageIndex: null, items: [] },
      { title: 'Unknown name', pageIndex: null, items: [] },
      { title: 'No items field', pageIndex: 0, items: [] },
    ]);
    expect(await readPdfOutline(scriptedDoc(null))).toEqual([]);
  });

  it(`stops at ${String(OUTLINE_MAX_DEPTH)} levels below the top and ${String(OUTLINE_MAX_NODES)} nodes`, async () => {
    let deep: Record<string, unknown> = node('leaf', null);
    for (let level = 0; level < OUTLINE_MAX_DEPTH + 5; level++)
      deep = node(`level ${String(level)}`, null, [deep]);
    let depth = 0;
    for (
      let at: readonly PdfOutlineNode[] = await readPdfOutline(scriptedDoc([deep]));
      at.length > 0;
    ) {
      depth += 1;
      at = at[0]?.items ?? [];
    }
    expect(depth).toBe(OUTLINE_MAX_DEPTH + 1);

    const wide = Array.from({ length: OUTLINE_MAX_NODES + 10 }, (_, i) =>
      node(`n${String(i)}`, null),
    );
    const read = await readPdfOutline(
      scriptedDoc([node('parent', null, wide), node('after', null)]),
    );
    expect(read).toHaveLength(1);
    expect(read[0]?.items).toHaveLength(OUTLINE_MAX_NODES - 1);
  });
});

const PAGES = [
  { id: 'p1', pdf: { blob: 'h', pageIndex: 0, rotation: 0 } },
  { id: 'p2' },
  { id: 'p3', pdf: { blob: 'h', pageIndex: 2, rotation: 0 } },
  { id: 'p4', pdf: { blob: 'h', pageIndex: 2, rotation: 90 } },
  { id: 'p5', pdf: { blob: 'g', pageIndex: 0, rotation: 0 } },
] as const;

const H_OUTLINE: readonly PdfOutlineNode[] = [
  { title: 'Chapter one', pageIndex: 0, items: [] },
  {
    title: 'Chapter three',
    pageIndex: 2,
    items: [{ title: 'Section 3.1', pageIndex: 2, items: [] }],
  },
  {
    title: 'Not in this notebook',
    pageIndex: 5,
    items: [{ title: 'Back to one', pageIndex: 0, items: [] }],
  },
  { title: '', pageIndex: 0, items: [] },
  { title: 'No destination', pageIndex: null, items: [] },
];

describe('mapOutlineEntries', () => {
  it('flattens each PDF’s outline in order of first use onto the first page that shows it', () => {
    const entries = mapOutlineEntries(
      PAGES,
      new Map([
        ['g', [{ title: 'G one', pageIndex: 0, items: [] }]],
        ['h', H_OUTLINE],
        ['unused', [{ title: 'Unused', pageIndex: 0, items: [] }]],
      ]),
    );
    expect(entries).toEqual([
      { id: 'b7.pdf:h:0', title: 'Chapter one', pageId: 'p1', pageNumber: 1, level: 0 },
      { id: 'b7.pdf:h:1', title: 'Chapter three', pageId: 'p3', pageNumber: 3, level: 0 },
      { id: 'b7.pdf:h:1.0', title: 'Section 3.1', pageId: 'p3', pageNumber: 3, level: 1 },
      // A node whose page is not in the notebook is left out; its children keep their own level.
      { id: 'b7.pdf:h:2.0', title: 'Back to one', pageId: 'p1', pageNumber: 1, level: 1 },
      { id: 'b7.pdf:g:0', title: 'G one', pageId: 'p5', pageNumber: 5, level: 0 },
    ]);
    expect(mapOutlineEntries(PAGES, new Map())).toEqual([]);
  });
});

// ---- the provider and the hub ----------------------------------------------------------------------------------

function fakeDocs(initial: Record<string, PdfDocStatus> = {}) {
  const statuses = new Map<string, PdfDocStatus>(Object.entries(initial));
  const listeners = new Set<(hash: string) => void>();
  const acquired: string[] = [];
  let retry = true;
  let fail = false;
  const docs: PdfDocs = {
    acquire: (hash) => {
      acquired.push(hash);
      if (fail) return Promise.reject(new Error('missing'));
      return Promise.resolve({
        doc: { hash } as unknown as DocLease['doc'],
        release: () => undefined,
      });
    },
    status: (hash) => statuses.get(hash) ?? { kind: 'idle' },
    canRetry: () => retry,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    unlock: () => Promise.resolve(false),
    destroy: () => undefined,
  };
  return {
    docs,
    acquired,
    listenerCount: () => listeners.size,
    setRetry(next: boolean) {
      retry = next;
    },
    setFail(next: boolean) {
      fail = next;
    },
    setStatus(hash: string, status: PdfDocStatus) {
      statuses.set(hash, status);
      for (const listener of [...listeners]) listener(hash);
    },
  };
}

function fakePages(initial: readonly { readonly id: string; readonly pdf?: PdfPageRef }[]) {
  let list = initial;
  const listeners = new Set<() => void>();
  return {
    pages: {
      list: () => list,
      subscribe: (cb: () => void) => {
        listeners.add(cb);
        return () => {
          listeners.delete(cb);
        };
      },
    },
    listenerCount: () => listeners.size,
    set(next: typeof initial) {
      list = next;
      for (const cb of [...listeners]) cb();
    },
  };
}

function laneScheduler(lanes: string[] = []): Pick<Scheduler, 'enqueue'> {
  return {
    async enqueue(task: Task, signal?: AbortSignal) {
      lanes.push(task.lane);
      await Promise.resolve();
      if (signal?.aborted === true) throw new DOMException('Aborted', 'AbortError');
      task.run({ timeRemaining: () => 8 });
    },
  };
}

const OUTLINES: Readonly<Record<string, readonly PdfOutlineNode[]>> = {
  h: H_OUTLINE,
  g: [{ title: 'G one', pageIndex: 0, items: [] }],
};

function readFake(doc: PdfOutlineDoc): Promise<PdfOutlineNode[]> {
  const { hash } = doc as unknown as { hash: string };
  return Promise.resolve([...(OUTLINES[hash] ?? [])]);
}

describe('createPdfOutlineProvider', () => {
  it('resolves its notebook’s outlines on the prefetch lane and publishes frozen entries', async () => {
    const fake = fakeDocs();
    const pages = fakePages(PAGES);
    const lanes: string[] = [];
    const read = vi.fn(readFake);
    const provider = createPdfOutlineProvider({
      notebookId: 'nb',
      pages: pages.pages,
      docs: fake.docs,
      scheduler: laneScheduler(lanes),
      read,
    });
    const heard = vi.fn<() => void>();
    provider.subscribe(heard);
    expect(provider.notebookId).toBe('nb');
    expect(provider.entries()).toEqual([]);
    await vi.waitFor(() => {
      expect(provider.entries()).toHaveLength(5);
    }, PDFJS_WAIT);
    expect(Object.isFrozen(provider.entries())).toBe(true);
    expect(new Set(lanes)).toEqual(new Set(['prefetch']));
    expect(fake.acquired.sort()).toEqual(['g', 'h']);

    // A page change that leaves the entries as they were notifies nobody and reads nothing again.
    const calls = heard.mock.calls.length;
    pages.set([...PAGES, { id: 'p6' }]);
    expect(heard.mock.calls.length).toBe(calls);
    expect(read).toHaveBeenCalledTimes(2);
    // Moving page 3 first renumbers the entries.
    pages.set([PAGES[2], PAGES[0], PAGES[1], PAGES[3], PAGES[4]]);
    expect(heard.mock.calls.length).toBe(calls + 1);
    expect(provider.entries()[0]).toMatchObject({ title: 'Chapter one', pageNumber: 2 });
    provider.destroy();
    expect(pages.listenerCount()).toBe(0);
    expect(fake.listenerCount()).toBe(0);
  });

  it('waits for locked, unreadable or recently missing documents, then loads once they are ready', async () => {
    const fake = fakeDocs({ h: { kind: 'locked' }, g: { kind: 'invalid', at: 0 } });
    const read = vi.fn(readFake);
    const provider = createPdfOutlineProvider({
      notebookId: 'nb',
      pages: fakePages(PAGES).pages,
      docs: fake.docs,
      scheduler: laneScheduler(),
      read,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.acquired).toEqual([]);

    fake.setRetry(false);
    fake.setStatus('h', { kind: 'idle' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.acquired).toEqual([]);

    fake.setRetry(true);
    fake.setStatus('h', { kind: 'loading' });
    fake.setStatus('other', { kind: 'ready' });
    expect(fake.acquired).toEqual([]);
    fake.setStatus('h', { kind: 'ready' });
    await vi.waitFor(() => {
      expect(provider.entries()).toHaveLength(4);
    }, PDFJS_WAIT);
    expect(fake.acquired).toEqual(['h']);
    provider.destroy();
  });

  it('retries an outline that failed to load when its document changes status', async () => {
    const fake = fakeDocs();
    fake.setFail(true);
    const provider = createPdfOutlineProvider({
      notebookId: 'nb',
      pages: fakePages([PAGES[0]]).pages,
      docs: fake.docs,
      scheduler: laneScheduler(),
      read: readFake,
    });
    await vi.waitFor(() => {
      expect(fake.acquired).toEqual(['h']);
    }, PDFJS_WAIT);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(provider.entries()).toEqual([]);
    fake.setFail(false);
    fake.setStatus('h', { kind: 'ready' });
    await vi.waitFor(() => {
      expect(provider.entries()).toHaveLength(2);
    }, PDFJS_WAIT);
    provider.destroy();
  });

  it('drops an outline that arrives after destroy', async () => {
    const fake = fakeDocs();
    let finish: (nodes: PdfOutlineNode[]) => void = () => undefined;
    const provider = createPdfOutlineProvider({
      notebookId: 'nb',
      pages: fakePages(PAGES).pages,
      docs: fake.docs,
      scheduler: laneScheduler(),
      read: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    const heard = vi.fn<() => void>();
    provider.subscribe(heard);
    await vi.waitFor(() => {
      expect(fake.acquired.length).toBeGreaterThan(0);
    }, PDFJS_WAIT);
    provider.destroy();
    finish([...H_OUTLINE]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(provider.entries()).toEqual([]);
    expect(heard).not.toHaveBeenCalled();
  });
});

function fakeProvider(notebookId: string, initial: readonly OutlineEntry[] = []) {
  let entries = initial;
  const listeners = new Set<() => void>();
  const provider: PdfOutlineProvider = {
    notebookId,
    entries: () => entries,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy: () => undefined,
  };
  return {
    provider,
    listenerCount: () => listeners.size,
    set(next: readonly OutlineEntry[]) {
      entries = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

const ENTRY: OutlineEntry = {
  id: 'b7.pdf:h:0',
  title: 'Chapter one',
  pageId: 'p1',
  pageNumber: 1,
  level: 0,
};

describe('createPdfOutlineHub', () => {
  function registry() {
    const active: OutlineSource[] = [];
    const register = vi.fn((source: OutlineSource) => {
      active.push(source);
      return () => {
        const at = active.indexOf(source);
        if (at >= 0) active.splice(at, 1);
      };
    });
    return { register, active };
  }

  it('registers the b7.pdf source only while some editor has entries, a fresh object per change', () => {
    const { register, active } = registry();
    const hub = createPdfOutlineHub(register);
    const first = fakeProvider('nb');
    const detach = hub.attach(first.provider);
    expect(register).not.toHaveBeenCalled();

    first.set([ENTRY]);
    expect(register).toHaveBeenCalledTimes(1);
    const source = active[0];
    expect(source?.id).toBe('b7.pdf');
    expect(source?.getEntries('nb')).toEqual([ENTRY]);
    expect(source?.getEntries('other')).toEqual([]);

    const heard = vi.fn<() => void>();
    const other = vi.fn<() => void>();
    const stop = source?.subscribe?.('nb', heard);
    source?.subscribe?.('other', other);
    first.set([ENTRY, { ...ENTRY, id: 'b7.pdf:h:1', pageNumber: 3 }]);
    expect(register).toHaveBeenCalledTimes(2);
    expect(active).toHaveLength(1);
    expect(active[0]).not.toBe(source);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
    stop?.();

    detach();
    expect(active).toEqual([]);
    expect(first.listenerCount()).toBe(0);
    expect(other).toHaveBeenCalledTimes(0);
    hub.destroy();
  });

  it('serves the first editor of a notebook that has entries and stops at destroy', () => {
    const { register, active } = registry();
    const hub = createPdfOutlineHub(register);
    const empty = fakeProvider('nb');
    const full = fakeProvider('nb', [ENTRY]);
    hub.attach(empty.provider);
    hub.attach(full.provider);
    expect(active[0]?.getEntries('nb')).toEqual([ENTRY]);
    const everyone = vi.fn<() => void>();
    active[0]?.subscribe?.('nb', everyone);

    hub.destroy();
    expect(active).toEqual([]);
    full.set([]);
    expect(register).toHaveBeenCalledTimes(1);
    expect(everyone).not.toHaveBeenCalled();
  });
});
