/**
 * In-note find (B10 item 6, 07 §2.1): hits built from a page's sources and the per-engine find controller. DOM-free:
 * `highlights.ts` places the boxes and `extension.ts` moves the camera, so this file is unit-tested without an engine.
 */
import type { Engine } from '@/engine/types';
import type { ItemFrame } from '@/model';
import { FIND_DEBOUNCE_MS, FIND_MAX_HITS } from './constants';
import type { HwrLine, PageBox, PdfTextItem, PdfTextPage, TypedItemText } from './sources';
import { matchRanges } from './text';
import type { FindPage, SearchClient, TextRange } from './types';

interface FindHitBase {
  /** Stable across re-runs while the text is unchanged (the current hit survives an index refresh). */
  readonly id: string;
  readonly pageId: string;
  /** 1-based position among the notebook's live pages. */
  readonly pageNo: number;
  /** Reading-order position in page pt (top-left of the matched text, or of its item). */
  readonly x: number;
  readonly y: number;
  /** Order of the match inside its item or line. */
  readonly seq: number;
  /** The index terms that matched on the page (highlights re-match the live DOM text with them). */
  readonly terms: readonly string[];
}

export interface TypedFindHit extends FindHitBase {
  readonly source: 'typed';
  readonly itemId: string;
  /** Index of this range among `matchRanges(itemText, terms)`. */
  readonly match: number;
  readonly range: TextRange;
  readonly frame: ItemFrame;
}

export interface PdfFindHit extends FindHitBase {
  readonly source: 'pdf';
  /** The matched characters' share of the item box (page pt). */
  readonly box: PageBox;
}

export interface HwrFindHit extends FindHitBase {
  readonly source: 'hwr';
  readonly strokeIds: readonly string[];
  /** Stored line bounds (page pt): the fallback when the strokes are not loaded. */
  readonly bounds: PageBox;
}

export type FindHit = TypedFindHit | PdfFindHit | HwrFindHit;

/** Reading order: page, then rows of 4 pt, then left to right, then the order inside an item. */
export function compareHits(a: FindHit, b: FindHit): number {
  return (
    a.pageNo - b.pageNo ||
    Math.round(a.y / 4) - Math.round(b.y / 4) ||
    a.x - b.x ||
    a.seq - b.seq ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

export function typedHits(
  page: Pick<FindPage, 'pageId' | 'pageNo'>,
  items: readonly TypedItemText[],
  terms: readonly string[],
): TypedFindHit[] {
  const set = new Set(terms);
  const hits: TypedFindHit[] = [];
  for (const item of items) {
    const ranges = matchRanges(item.text, set);
    ranges.forEach((range, match) => {
      hits.push({
        id: `${page.pageId}:typed:${item.itemId}:${String(match)}`,
        source: 'typed',
        pageId: page.pageId,
        pageNo: page.pageNo,
        x: item.frame.x,
        y: item.frame.y,
        seq: match,
        terms,
        itemId: item.itemId,
        match,
        range,
        frame: item.frame,
      });
    });
  }
  return hits;
}

/**
 * The part of a PDF text item's box that holds `range`, in proportion to its characters (pdf.js gives one box per
 * run, not per glyph). Right-to-left runs are mirrored and top-to-bottom runs split vertically.
 */
export function pdfSubBox(
  item: Pick<PdfTextItem, 'str' | 'box' | 'dir'>,
  range: TextRange,
): PageBox {
  const length = Math.max(1, item.str.length);
  const start = Math.min(Math.max(0, range.start), length) / length;
  const end = Math.min(Math.max(range.start, range.end), length) / length;
  const { box } = item;
  if (item.dir === 'ttb') {
    return { x: box.x, y: box.y + box.h * start, w: box.w, h: box.h * (end - start) };
  }
  if (item.dir === 'rtl') {
    return { x: box.x + box.w * (1 - end), y: box.y, w: box.w * (end - start), h: box.h };
  }
  return { x: box.x + box.w * start, y: box.y, w: box.w * (end - start), h: box.h };
}

export function pdfHits(
  page: Pick<FindPage, 'pageId' | 'pageNo'>,
  text: PdfTextPage | null,
  terms: readonly string[],
): PdfFindHit[] {
  if (text === null) return [];
  const set = new Set(terms);
  const hits: PdfFindHit[] = [];
  text.items.forEach((item, i) => {
    matchRanges(item.str, set).forEach((range, n) => {
      const box = pdfSubBox(item, range);
      hits.push({
        id: `${page.pageId}:pdf:${String(i)}:${String(n)}`,
        source: 'pdf',
        pageId: page.pageId,
        pageNo: page.pageNo,
        x: box.x,
        y: box.y,
        seq: n,
        terms,
        box,
      });
    });
  });
  return hits;
}

/** One hit per recognised line that matches (07 §2.1 highlights the whole line's ink). */
export function hwrHits(
  page: Pick<FindPage, 'pageId' | 'pageNo'>,
  lines: readonly HwrLine[],
  terms: readonly string[],
): HwrFindHit[] {
  const set = new Set(terms);
  const hits: HwrFindHit[] = [];
  for (const line of lines) {
    const first = line.strokeIds[0];
    if (first === undefined || matchRanges(line.text, set).length === 0) continue;
    hits.push({
      id: `${page.pageId}:hwr:${first}`,
      source: 'hwr',
      pageId: page.pageId,
      pageNo: page.pageNo,
      x: line.bounds.x,
      y: line.bounds.y,
      seq: 0,
      terms,
      strokeIds: line.strokeIds,
      bounds: line.bounds,
    });
  }
  return hits;
}

// ---------------------------------------------------------------------------------------------------------------
// Controller

export interface FindSnapshot {
  readonly open: boolean;
  readonly query: string;
  readonly total: number;
  /** The current hit (0-based), `-1` without hits. */
  readonly index: number;
  /** A query is waiting for its debounce or its reply. */
  readonly pending: boolean;
  /** The hits came from the OR fallback (not every term matched). */
  readonly partial: boolean;
  /** Bumped by every `open()`: the bar focuses and selects its field. */
  readonly focusSeq: number;
}

export interface FindReaders {
  typed(pageId: string): Promise<readonly TypedItemText[]>;
  pdf(pageId: string): Promise<PdfTextPage | null>;
  hwr(pageId: string): Promise<readonly HwrLine[]>;
}

export type ShowMode = 'centre' | 'nearest';

export interface FindControllerDeps {
  readonly notebookId: string;
  readonly client: Pick<SearchClient, 'find' | 'subscribeIndex'>;
  readonly readers: FindReaders;
  /** The page the camera shows (hits start at or after it). */
  readonly currentPageId: () => string | null;
  /** 1-based page number of a page, `0` when unknown. */
  readonly pageNo: (pageId: string) => number;
  /** Moves the camera to a hit. */
  readonly show: (hit: FindHit, mode: ShowMode) => void;
  /** Reads the readout (`index` 0-based, `-1` without hits). */
  readonly announce: (index: number, total: number) => void;
  readonly setTimeout?: (fn: () => void, ms: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
  /** Lets the main thread breathe between pages (default: a resolved promise). */
  readonly yieldNow?: () => Promise<void>;
}

export interface OpenOptions {
  readonly query?: string;
  /** Start on the first hit of this page (a Library result's pending reveal). */
  readonly pageId?: string;
}

export interface FindController {
  readonly getSnapshot: () => FindSnapshot;
  readonly subscribe: (listener: () => void) => () => void;
  open(options?: OpenOptions): void;
  setQuery(query: string): void;
  next(): void;
  prev(): void;
  close(): void;
  readonly hits: () => readonly FindHit[];
  readonly current: () => FindHit | null;
  destroy(): void;
}

const CLOSED: FindSnapshot = {
  open: false,
  query: '',
  total: 0,
  index: -1,
  pending: false,
  partial: false,
  focusSeq: 0,
};

interface RunOptions {
  /** Keep this hit current (an index refresh). */
  readonly keepId?: string | undefined;
  readonly revealPageId?: string | undefined;
  /** Camera move after the run: none for an index refresh. */
  readonly show?: ShowMode | undefined;
}

export function createFindController(deps: FindControllerDeps): FindController {
  const setTimer = deps.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer =
    deps.clearTimeout ??
    ((handle: unknown) => {
      clearTimeout(handle as ReturnType<typeof setTimeout>);
    });
  const yieldNow = deps.yieldNow ?? (() => Promise.resolve());
  const listeners = new Set<() => void>();
  let snapshot = CLOSED;
  let hits: readonly FindHit[] = [];
  let runSeq = 0;
  let timer: unknown = null;
  let destroyed = false;
  /**
   * The options of a run the user asked for (an open, a typed query, a Library reveal) whose hits are not shown yet.
   * An index refresh that supersedes it runs with them, so its camera move and announcement are not lost.
   */
  let owed: RunOptions | null = null;

  function set(patch: Partial<FindSnapshot>): void {
    const next = { ...snapshot, ...patch };
    const keys = Object.keys(next) as (keyof FindSnapshot)[];
    if (keys.every((key) => Object.is(next[key], snapshot[key]))) return;
    snapshot = next;
    for (const listener of [...listeners]) listener();
  }

  function cancelTimer(): void {
    if (timer !== null) clearTimer(timer);
    timer = null;
  }

  function startIndex(list: readonly FindHit[], options: RunOptions): number {
    if (list.length === 0) return -1;
    if (options.keepId !== undefined) {
      const kept = list.findIndex((hit) => hit.id === options.keepId);
      if (kept >= 0) return kept;
      return Math.min(Math.max(0, snapshot.index), list.length - 1);
    }
    if (options.revealPageId !== undefined) {
      const onPage = list.findIndex((hit) => hit.pageId === options.revealPageId);
      if (onPage >= 0) return onPage;
    }
    const currentId = deps.currentPageId();
    const from = currentId === null ? 0 : deps.pageNo(currentId);
    const after = list.findIndex((hit) => hit.pageNo >= from);
    return after >= 0 ? after : 0;
  }

  async function collect(pages: readonly FindPage[], seq: number): Promise<FindHit[] | null> {
    const list: FindHit[] = [];
    for (const page of pages) {
      if (seq !== runSeq) return null;
      // A reader failure (a page deleted meanwhile, storage closed) only drops that page's hits.
      try {
        if (page.sources.includes('typed')) {
          list.push(...typedHits(page, await deps.readers.typed(page.pageId), page.terms));
        }
        if (page.sources.includes('pdf')) {
          list.push(...pdfHits(page, await deps.readers.pdf(page.pageId), page.terms));
        }
        if (page.sources.includes('hwr')) {
          list.push(...hwrHits(page, await deps.readers.hwr(page.pageId), page.terms));
        }
      } catch {
        // Skip the page.
      }
      if (list.length >= FIND_MAX_HITS) break;
      await yieldNow();
    }
    return seq === runSeq ? list.sort(compareHits).slice(0, FIND_MAX_HITS) : null;
  }

  /** A newer run, `close()` or `destroy()` happened since run `seq` started (a function: no stale narrowing). */
  const stale = (seq: number): boolean => seq !== runSeq || destroyed;

  async function run(query: string, options: RunOptions): Promise<void> {
    const seq = ++runSeq;
    cancelTimer();
    if (query.trim() === '') {
      owed = null;
      hits = [];
      set({ total: 0, index: -1, pending: false, partial: false });
      return;
    }
    owed = options.show === undefined ? null : options;
    set({ pending: true });
    let result: Awaited<ReturnType<SearchClient['find']>>;
    try {
      result = await deps.client.find(deps.notebookId, query);
    } catch {
      result = { pages: [], partial: false };
    }
    if (result === null || stale(seq)) return;
    const list = await collect(result.pages, seq);
    if (list === null || stale(seq) || !snapshot.open) return;
    owed = null;
    hits = list;
    const index = startIndex(list, options);
    set({ total: list.length, index, pending: false, partial: result.partial });
    const hit = list[index];
    if (options.show !== undefined) {
      if (hit !== undefined) deps.show(hit, options.show);
      deps.announce(index, list.length);
    }
  }

  const offIndex = deps.client.subscribeIndex(() => {
    if (!snapshot.open || snapshot.query.trim() === '' || destroyed) return;
    // A typed query still in its debounce reads the new index when it runs.
    if (timer !== null) return;
    void run(snapshot.query, owed ?? { keepId: hits[snapshot.index]?.id });
  });

  function step(delta: 1 | -1): void {
    if (!snapshot.open || hits.length === 0) return;
    const index = (snapshot.index + delta + hits.length) % hits.length;
    set({ index });
    const hit = hits[index];
    if (hit !== undefined) deps.show(hit, 'centre');
    deps.announce(index, hits.length);
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    open(options = {}) {
      if (destroyed) return;
      const query = options.query ?? snapshot.query;
      set({ open: true, query, focusSeq: snapshot.focusSeq + 1 });
      void run(query, {
        revealPageId: options.pageId,
        show: options.pageId !== undefined ? 'centre' : 'nearest',
      });
    },
    setQuery(query) {
      if (destroyed || !snapshot.open) return;
      if (query === snapshot.query) return;
      runSeq++;
      cancelTimer();
      if (query.trim() === '') {
        void run(query, {});
        set({ query });
        return;
      }
      set({ query, pending: true });
      timer = setTimer(() => {
        timer = null;
        void run(query, { show: 'nearest' });
      }, FIND_DEBOUNCE_MS);
    },
    next: () => {
      step(1);
    },
    prev: () => {
      step(-1);
    },
    close() {
      runSeq++;
      cancelTimer();
      owed = null;
      hits = [];
      set({ open: false, total: 0, index: -1, pending: false, partial: false });
    },
    hits: () => hits,
    current: () => hits[snapshot.index] ?? null,
    destroy() {
      destroyed = true;
      runSeq++;
      cancelTimer();
      offIndex();
      listeners.clear();
      hits = [];
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Per-engine binding (B5's `textStateOf` pattern): the `'b10.find'` extension binds, the bar reads.

const controllers = new WeakMap<Engine, FindController>();
const bindListeners = new Set<() => void>();

function notifyBinding(): void {
  for (const listener of [...bindListeners]) listener();
}

export function bindFind(engine: Engine, controller: FindController): () => void {
  controllers.set(engine, controller);
  notifyBinding();
  return () => {
    if (controllers.get(engine) === controller) controllers.delete(engine);
    notifyBinding();
  };
}

/** `null` before the extension factory runs and after `destroy()`. */
export function findControllerOf(engine: Engine): FindController | null {
  return controllers.get(engine) ?? null;
}

/** Fires when a controller is bound or unbound (the bar may render before the extension runs). */
export function subscribeFindBinding(listener: () => void): () => void {
  bindListeners.add(listener);
  return () => bindListeners.delete(listener);
}
