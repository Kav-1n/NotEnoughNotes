import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FolderRecord, NotebookEntry } from '@/model';
import { getLiveRegionSnapshot, resetLiveRegion, subscribeLiveRegion } from '@/ui/a11y';
import { takePendingReveal } from '../reveal';
import type {
  QueryResult,
  RecognitionStatusLike,
  SearchClient,
  SearchHit,
  SearchResultsDeps,
} from '../types';
import {
  Highlighted,
  RESULTS_ANNOUNCE_MS,
  SearchResults,
  hitHref,
  sizeLabel,
} from './SearchResults';

afterEach(() => {
  cleanup();
  resetLiveRegion();
});

const IDLE = { indexing: false, pendingPages: 0 };
const BUSY = { indexing: true, pendingPages: 3 };
const CREATED = { ms: 0, counter: 0 };

function notebook(id: string, title: string, folder: string | null = null): NotebookEntry {
  return {
    id,
    title,
    folder,
    order: 'a',
    cover: { kind: 'palette', id: 'teal' },
    starred: false,
    tags: [],
    createdAt: CREATED,
    pageCount: 2,
    modified: {},
    lastModifiedMs: null,
  };
}

function folder(id: string, name: string, parent: string | null = null): FolderRecord {
  return { id, name, parent, order: 'a', createdAt: CREATED };
}

const HITS: readonly SearchHit[] = [
  {
    id: 'n:nb1:title',
    kind: 'notebook',
    notebookId: 'nb1',
    source: 'title',
    score: 9,
    snippet: 'Biology notes',
    ranges: [{ start: 0, end: 3 }],
    partial: false,
  },
  {
    id: 'p:pg1:typed',
    kind: 'page',
    notebookId: 'nb1',
    pageId: 'pg1',
    pageNo: 2,
    source: 'typed',
    score: 5,
    snippet: 'The biome of the forest',
    ranges: [{ start: 4, end: 7 }],
    partial: false,
  },
  {
    id: 'p:pg9:hwr',
    kind: 'page',
    notebookId: 'nb2',
    pageId: 'pg9',
    pageNo: 1,
    source: 'hwr',
    score: 2,
    snippet: 'bio lab',
    ranges: [{ start: 0, end: 3 }],
    partial: false,
  },
];

function result(hits: readonly SearchHit[], partial = false): QueryResult {
  return {
    hits,
    partial,
    counts: {
      all: hits.length,
      notebooks: hits.filter((h) => h.kind === 'notebook').length,
      textPdf: hits.filter((h) => h.source === 'typed' || h.source === 'pdf').length,
      handwriting: hits.filter((h) => h.source === 'hwr').length,
    },
  };
}

interface FakeSearch extends SearchClient {
  setStatus(next: typeof IDLE): void;
  fireIndex(): void;
  readonly queries: { text: string; filter: string | undefined }[];
}

function fakeSearch(answer: (text: string, filter: string) => QueryResult): FakeSearch {
  let status = IDLE;
  const statusListeners = new Set<() => void>();
  const indexListeners = new Set<() => void>();
  const queries: { text: string; filter: string | undefined }[] = [];
  return {
    queries,
    status: () => status,
    subscribe: (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    subscribeIndex: (listener) => {
      indexListeners.add(listener);
      return () => indexListeners.delete(listener);
    },
    isHolder: () => true,
    subscribeHolder: () => () => undefined,
    query: (text, options) => {
      queries.push({ text, filter: options?.filter });
      const filter = options?.filter ?? 'all';
      const full = answer(text, filter);
      const hits = full.hits.filter((hit) =>
        filter === 'all'
          ? true
          : filter === 'notebooks'
            ? hit.kind === 'notebook'
            : filter === 'textPdf'
              ? hit.source === 'typed' || hit.source === 'pdf'
              : hit.source === 'hwr',
      );
      return Promise.resolve({ ...full, hits });
    },
    find: () => Promise.resolve(null),
    clearHandwriting: () => Promise.resolve(),
    dispose: () => undefined,
    setStatus(next) {
      status = next;
      for (const listener of [...statusListeners]) listener();
    },
    fireIndex() {
      for (const listener of [...indexListeners]) listener();
    },
  };
}

function fakeRecognition(
  initial: ReturnType<RecognitionStatusLike['state']>,
): RecognitionStatusLike & {
  set(next: ReturnType<RecognitionStatusLike['state']>): void;
  downloads: number;
} {
  let state = initial;
  const listeners = new Set<() => void>();
  const api = {
    downloads: 0,
    downloadBytes: 82_984_037,
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    download: () => {
      api.downloads += 1;
      return Promise.resolve();
    },
    set(next: ReturnType<RecognitionStatusLike['state']>) {
      state = next;
      for (const listener of [...listeners]) listener();
    },
  };
  return api;
}

function deps(search: SearchClient, recognition?: RecognitionStatusLike): SearchResultsDeps {
  const notebooks = new Map([
    ['nb1', notebook('nb1', 'Biology notes', 'f2')],
    ['nb2', notebook('nb2', 'Lab journal')],
  ]);
  const folders = new Map([
    ['f1', folder('f1', 'Semester 1')],
    ['f2', folder('f2', 'Science', 'f1')],
  ]);
  return {
    search,
    recognition,
    library: {
      accessor: {
        notebooks: { get: (id) => notebooks.get(id) ?? null },
        folders: { get: (id) => folders.get(id) ?? null },
        observe: () => () => undefined,
      },
    },
    coverColor: () => 'var(--ink-teal)',
  };
}

describe('[SRCH-1] Library search results', () => {
  it('groups hits by source with counts, breadcrumbs, page badges and source pills', async () => {
    const search = fakeSearch(() => result(HITS));
    render(<SearchResults query="bio" open={() => undefined} deps={deps(search)} />);
    const notebooks = await screen.findByRole('region', { name: /^Notebooks/ });
    expect(within(notebooks).getByRole('link', { name: /Biology notes/ })).toBeTruthy();
    const typed = screen.getByRole('region', { name: /^Typed text & PDFs/ });
    const row = within(typed).getByRole('link');
    expect(row.textContent).toContain('Semester 1');
    expect(row.textContent).toContain('Science');
    expect(row.textContent).toContain('Page 2');
    expect(row.textContent).toContain('Typed');
    expect(within(row).getByText('bio', { selector: 'mark' })).toBeTruthy();
    const ink = screen.getByRole('region', { name: /^Handwriting/ });
    expect(within(ink).getByRole('link').textContent).toContain('Lab journal');
    expect(screen.getByRole('radio', { name: 'All (3)' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByRole('radio', { name: 'Handwriting (1)' })).toBeTruthy();
  });

  it('filters by source and keeps the counts of every hit', async () => {
    const search = fakeSearch(() => result(HITS));
    render(<SearchResults query="bio" open={() => undefined} deps={deps(search)} />);
    await screen.findByRole('region', { name: /^Notebooks/ });
    fireEvent.click(screen.getByRole('radio', { name: 'Handwriting (1)' }));
    await screen.findByRole('radio', { name: 'Handwriting (1)', checked: true });
    expect(search.queries.at(-1)).toEqual({ text: 'bio', filter: 'handwriting' });
    expect(await screen.findByRole('region', { name: /^Handwriting/ })).toBeTruthy();
    expect(screen.queryByRole('region', { name: /^Notebooks/ })).toBeNull();
    expect(screen.getByRole('radio', { name: 'All (3)' })).toBeTruthy();
  });

  it('stores a pending reveal and opens the page on tap', async () => {
    const search = fakeSearch(() => result(HITS));
    const open = vi.fn<(notebookId: string, pageId?: string) => void>();
    render(<SearchResults query=" bio " open={open} deps={deps(search)} />);
    const typed = await screen.findByRole('region', { name: /^Typed text & PDFs/ });
    fireEvent.click(within(typed).getByRole('link'));
    expect(open).toHaveBeenCalledWith('nb1', 'pg1');
    expect(takePendingReveal('nb1')).toEqual({ notebookId: 'nb1', pageId: 'pg1', query: 'bio' });
    fireEvent.click(
      within(screen.getByRole('region', { name: /^Notebooks/ })).getByRole('link', {
        name: /Biology notes/,
      }),
    );
    expect(open).toHaveBeenLastCalledWith('nb1', undefined);
    expect(takePendingReveal('nb1')).toBeNull();
  });

  it('renders each hit as a link to its editor route and leaves modified clicks to the browser', async () => {
    const search = fakeSearch(() => result(HITS));
    const open = vi.fn<(notebookId: string, pageId?: string) => void>();
    render(<SearchResults query="bio" open={open} deps={deps(search)} />);
    const typed = await screen.findByRole('region', { name: /^Typed text & PDFs/ });
    const row = within(typed).getByRole('link');
    expect(row.getAttribute('href')).toBe('#/n/nb1?page=pg1');
    expect(
      within(screen.getByRole('region', { name: /^Notebooks/ }))
        .getByRole('link', { name: /Biology notes/ })
        .getAttribute('href'),
    ).toBe('#/n/nb1');
    for (const modifier of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) {
      // `fireEvent` returns false only when a handler prevented the default (the browser's own link behaviour).
      expect(fireEvent.click(row, { [modifier]: true })).toBe(true);
    }
    expect(open).not.toHaveBeenCalled();
    expect(takePendingReveal('nb1')).toBeNull();
    expect(fireEvent.click(row)).toBe(false);
    expect(open).toHaveBeenCalledWith('nb1', 'pg1');
    expect(takePendingReveal('nb1')).toEqual({ notebookId: 'nb1', pageId: 'pg1', query: 'bio' });
  });

  it('encodes ids in the hit route', () => {
    expect(hitHref({ notebookId: 'a b/c', pageId: 'p?1' })).toBe('#/n/a%20b%2Fc?page=p%3F1');
    expect(hitHref({ notebookId: 'nb1', pageId: '' })).toBe('#/n/nb1');
    expect(hitHref({ notebookId: 'nb1' })).toBe('#/n/nb1');
  });

  it('announces once after typing settles and again only when the message changes', async () => {
    let hits: readonly SearchHit[] = HITS;
    const search = fakeSearch(() => result(hits));
    const announced: string[] = [];
    const off = subscribeLiveRegion(() => {
      const { message } = getLiveRegionSnapshot();
      if (message !== '') announced.push(message);
    });
    const settle = (): Promise<void> =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, RESULTS_ANNOUNCE_MS + 150);
      });
    const { rerender } = render(
      <SearchResults query="bio" open={() => undefined} deps={deps(search)} />,
    );
    await screen.findByRole('region', { name: /^Notebooks/ });
    await settle();
    expect(announced).toEqual(['3 matches found across 2 notebooks']);
    // An index update with the same answer says nothing new.
    act(() => {
      search.fireIndex();
    });
    await settle();
    expect(announced).toHaveLength(1);
    // Keystrokes inside the delay announce only the settled query.
    hits = [];
    rerender(<SearchResults query="biox" open={() => undefined} deps={deps(search)} />);
    rerender(<SearchResults query="bioxy" open={() => undefined} deps={deps(search)} />);
    await screen.findByText('No matches for "bioxy"');
    await settle();
    expect(announced).toEqual(['3 matches found across 2 notebooks', 'No matches for "bioxy"']);
    off();
  });

  it('shows the indexing row, partial matches and the empty state with the handwriting hint', async () => {
    const search = fakeSearch(() => result([], false));
    const recognition = fakeRecognition({ kind: 'off' });
    render(<SearchResults query="zebra" open={() => undefined} deps={deps(search, recognition)} />);
    expect(await screen.findByText('No matches for "zebra"')).toBeTruthy();
    expect(screen.getByText(/Download the handwriting model to include/)).toBeTruthy();
    expect(screen.queryByText('Updating search index…')).toBeNull();
    act(() => {
      search.setStatus(BUSY);
    });
    expect(screen.getByText('Updating search index…')).toBeTruthy();
    cleanup();

    const partial = fakeSearch(() => result(HITS.slice(0, 1), true));
    render(<SearchResults query="bio zz" open={() => undefined} deps={deps(partial)} />);
    expect(await screen.findByText(/Showing partial matches/)).toBeTruthy();
  });

  it('offers the model download while recognition is off and shows its progress', async () => {
    const search = fakeSearch(() => result(HITS));
    const recognition = fakeRecognition({ kind: 'off' });
    render(<SearchResults query="bio" open={() => undefined} deps={deps(search, recognition)} />);
    const button = await screen.findByRole('button', { name: 'Download (83 MB)' });
    fireEvent.click(button);
    expect(recognition.downloads).toBe(1);
    act(() => {
      recognition.set({ kind: 'downloading', done: 41_000_000, total: 82_984_037 });
    });
    expect(screen.getByText(/41 of 83 MB/)).toBeTruthy();
    act(() => {
      recognition.set({ kind: 'ready' });
    });
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();
  });
});

describe('Highlighted and sizeLabel', () => {
  it('marks each range once and clamps ranges outside the text', () => {
    render(
      <p>
        <Highlighted
          text="alpha beta"
          ranges={[
            { start: 0, end: 2 },
            { start: 1, end: 3 },
            { start: 6, end: 99 },
          ]}
        />
      </p>,
    );
    const marks = screen.getAllByText(/./, { selector: 'mark' }).map((m) => m.textContent);
    expect(marks).toEqual(['al', 'p', 'beta']);
  });

  it('rounds the manifest bytes to whole megabytes', () => {
    expect(sizeLabel(82_984_037)).toBe('83 MB');
    expect(sizeLabel(10)).toBe('1 MB');
  });
});
