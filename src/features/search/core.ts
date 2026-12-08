/**
 * The search index core (ADR-0005 §5 as amended by R3, B10 item 2): one MiniSearch per notebook. Runs in the
 * `search` worker, or in-process after the worker crashed twice (`connection.ts`). Pure apart from MiniSearch.
 */
import MiniSearch, {
  type AsPlainObject,
  type Options,
  type SearchOptions,
  type SearchResult,
} from 'minisearch';
import { makeSnippet, processText } from './text';
import type {
  FindPage,
  FindResult,
  NotebookMetaInput,
  PageSource,
  PageTextInput,
  QueryOptions,
  QueryResult,
  SearchCounts,
  SearchHit,
  SearchSource,
} from './types';

/** Bump when the document shape or the tokenizer changes: older records rebuild. */
export { INDEX_VERSION } from './constants';
export const DEFAULT_QUERY_LIMIT = 200;
/** Fuzzy matching applies to terms of at least this many characters; shorter terms match exactly. */
export const FUZZY_MIN_LENGTH = 4;
export const FUZZY_DISTANCE = 0.2;

const FIELDS = ['title', 'tags', 'typed', 'pdf', 'hwr'] as const;
type Field = (typeof FIELDS)[number];
const PAGE_FIELDS: readonly PageSource[] = ['typed', 'pdf', 'hwr'];
const BOOST: Record<Field, number> = { title: 3, tags: 2, typed: 1, pdf: 1, hwr: 1 };

interface IndexDoc {
  readonly id: string;
  readonly title?: string;
  readonly tags?: string;
  readonly typed?: string;
  readonly pdf?: string;
  readonly hwr?: string;
}

interface NotebookState {
  ms: MiniSearch<IndexDoc>;
  title: string;
  /** Tag display names without a leading `#`. */
  tags: readonly string[];
  /** Normalised tag names (terms joined by a space). */
  tagKeys: readonly string[];
  trashed: boolean;
  /** pageId → 1-based page number; pages missing here never match. */
  pages: Map<string, number>;
  /** Page ids with a document in `ms`. */
  indexed: Set<string>;
}

export interface SearchCore {
  /** Loads a serialised notebook index; returns the page ids it holds, or `null` when the JSON is unusable. */
  load(notebookId: string, json: string): string[] | null;
  setNotebook(notebookId: string, meta: NotebookMetaInput): void;
  replacePages(notebookId: string, pages: readonly PageTextInput[]): void;
  removePages(notebookId: string, pageIds: readonly string[]): void;
  /** Removes the handwriting text of every page (the model was removed). */
  clearHandwriting(): void;
  drop(notebookId: string): void;
  serialize(notebookId: string): string | null;
  /** Extracted page ids of a notebook, with or without text (empty when unknown). */
  pageIds(notebookId: string): string[];
  query(text: string, options?: QueryOptions): QueryResult;
  find(notebookId: string, text: string): FindResult;
}

function indexOptions(): Options<IndexDoc> {
  return {
    fields: [...FIELDS],
    storeFields: [...FIELDS],
    idField: 'id',
    tokenize: (text: string) => processText(text),
    processTerm: (term: string) => term,
    // Small batches: in the in-process fallback vacuuming shares the main thread.
    autoVacuum: { batchSize: 250, batchWait: 16, minDirtCount: 20, minDirtFactor: 0.1 },
  };
}

function isPlainIndex(value: unknown): value is AsPlainObject {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.documentIds === 'object' &&
    record.documentIds !== null &&
    Array.isArray(record.index) &&
    typeof record.serializationVersion === 'number'
  );
}

function fuzzyFor(term: string): number | false {
  return term.length >= FUZZY_MIN_LENGTH ? FUZZY_DISTANCE : false;
}

function searchOptions(combineWith: 'AND' | 'OR'): SearchOptions {
  return { prefix: true, fuzzy: fuzzyFor, combineWith, boost: BOOST };
}

/** Strips a leading `#` from a tag name for display and indexing. */
export function tagDisplayName(name: string): string {
  return name.replace(/^#+/u, '');
}

export interface ParsedQuery {
  /** Free-text terms (normalised). */
  readonly terms: readonly string[];
  /** `#tag` filters (normalised tag keys). */
  readonly tags: readonly string[];
}

/** Splits a raw query into free-text terms and `#tag` filters. Never throws. */
export function parseQuery(raw: string): ParsedQuery {
  const terms: string[] = [];
  const tags: string[] = [];
  for (const part of raw.split(/\s+/u)) {
    if (part.length === 0) continue;
    if (part.startsWith('#')) {
      const key = processText(part.slice(1)).join(' ');
      if (key.length > 0) tags.push(key);
      continue;
    }
    for (const term of processText(part)) terms.push(term);
  }
  return { terms, tags };
}

function tagKeyOf(name: string): string {
  return processText(tagDisplayName(name)).join(' ');
}

function matchesTags(state: NotebookState, filters: readonly string[]): boolean {
  return filters.every((filter) => state.tagKeys.some((key) => key.startsWith(filter)));
}

const NO_TERMS: ReadonlySet<string> = new Set();

/** The matched terms of a result, per field (one pass over `result.match`). */
function termsByField(result: SearchResult): Map<string, Set<string>> {
  const byField = new Map<string, Set<string>>();
  for (const [term, fields] of Object.entries(result.match)) {
    for (const field of fields) {
      let terms = byField.get(field);
      if (terms === undefined) {
        terms = new Set();
        byField.set(field, terms);
      }
      terms.add(term);
    }
  }
  return byField;
}

/**
 * A hit before its snippet. Snippets scan the stored text, so a query builds them only for the hits it returns
 * (after sorting, counting, filtering and the limit): a short prefix can match thousands of pages.
 */
interface PendingHit {
  readonly hit: Omit<SearchHit, 'snippet' | 'ranges'>;
  readonly text: string;
  readonly terms: ReadonlySet<string>;
}

function finishHit(pending: PendingHit): SearchHit {
  const { snippet, ranges } = makeSnippet(pending.text, pending.terms);
  return { ...pending.hit, snippet, ranges };
}

function storedText(result: SearchResult, field: Field): string {
  const value: unknown = result[field];
  return typeof value === 'string' ? value : '';
}

const EMPTY_COUNTS: SearchCounts = { all: 0, notebooks: 0, textPdf: 0, handwriting: 0 };

function countHits(hits: readonly PendingHit[]): SearchCounts {
  let notebooks = 0;
  let textPdf = 0;
  let handwriting = 0;
  for (const { hit } of hits) {
    if (hit.kind === 'notebook') notebooks++;
    else if (hit.source === 'hwr') handwriting++;
    else textPdf++;
  }
  return { all: hits.length, notebooks, textPdf, handwriting };
}

function passesFilter(hit: PendingHit['hit'], filter: QueryOptions['filter']): boolean {
  switch (filter) {
    case 'notebooks':
      return hit.kind === 'notebook';
    case 'textPdf':
      return hit.kind === 'page' && (hit.source === 'typed' || hit.source === 'pdf');
    case 'handwriting':
      return hit.kind === 'page' && hit.source === 'hwr';
    default:
      return true;
  }
}

function compareHits({ hit: a }: PendingHit, { hit: b }: PendingHit): number {
  if (b.score !== a.score) return b.score - a.score;
  if (a.notebookId !== b.notebookId) return a.notebookId < b.notebookId ? -1 : 1;
  return (a.pageNo ?? 0) - (b.pageNo ?? 0);
}

export function createSearchCore(): SearchCore {
  const notebooks = new Map<string, NotebookState>();

  function stateOf(notebookId: string): NotebookState {
    let state = notebooks.get(notebookId);
    if (state === undefined) {
      state = {
        ms: new MiniSearch<IndexDoc>(indexOptions()),
        title: '',
        tags: [],
        tagKeys: [],
        trashed: false,
        pages: new Map(),
        indexed: new Set(),
      };
      notebooks.set(notebookId, state);
    }
    return state;
  }

  function putDoc(state: NotebookState, doc: IndexDoc): void {
    if (state.ms.has(doc.id)) state.ms.replace(doc);
    else state.ms.add(doc);
    if (doc.id.startsWith('p:')) state.indexed.add(doc.id.slice(2));
  }

  function discardPage(state: NotebookState, pageId: string): void {
    const id = `p:${pageId}`;
    if (state.ms.has(id)) state.ms.discard(id);
    state.indexed.delete(pageId);
  }

  function hitsFor(
    notebookId: string,
    state: NotebookState,
    terms: readonly string[],
    combineWith: 'AND' | 'OR',
    partial: boolean,
    out: PendingHit[],
  ): void {
    const results = state.ms.search(terms.join(' '), searchOptions(combineWith));
    for (const result of results) {
      const id = String(result.id);
      const byField = termsByField(result);
      if (id.startsWith('n:')) {
        const inTitle = byField.get('title');
        const source: SearchSource = inTitle !== undefined ? 'title' : 'tag';
        out.push({
          hit: {
            id: `n:${notebookId}:${source}`,
            kind: 'notebook',
            notebookId,
            source,
            score: result.score,
            partial,
          },
          text: source === 'title' ? state.title : state.tags.map((t) => `#${t}`).join(' '),
          terms: inTitle ?? byField.get('tags') ?? NO_TERMS,
        });
        continue;
      }
      const pageId = id.slice(2);
      const pageNo = state.pages.get(pageId);
      if (pageNo === undefined) continue;
      for (const field of PAGE_FIELDS) {
        const fieldTerms = byField.get(field);
        if (fieldTerms === undefined) continue;
        out.push({
          hit: {
            id: `p:${pageId}:${field}`,
            kind: 'page',
            notebookId,
            pageId,
            pageNo,
            source: field,
            score: result.score,
            partial,
          },
          text: storedText(result, field),
          terms: fieldTerms,
        });
      }
    }
  }

  function tagOnlyHits(filters: readonly string[]): PendingHit[] {
    const hits: PendingHit[] = [];
    for (const [notebookId, state] of notebooks) {
      if (state.trashed || !matchesTags(state, filters)) continue;
      const matched = new Set<string>();
      for (const key of state.tagKeys) {
        if (filters.some((filter) => key.startsWith(filter))) {
          for (const term of key.split(' ')) matched.add(term);
        }
      }
      hits.push({
        hit: {
          id: `n:${notebookId}:tag`,
          kind: 'notebook',
          notebookId,
          source: 'tag',
          score: 1,
          partial: false,
        },
        text: state.tags.map((t) => `#${t}`).join(' '),
        terms: matched,
      });
    }
    return hits;
  }

  return {
    load(notebookId, json) {
      let ms: MiniSearch<IndexDoc>;
      let plain: unknown;
      try {
        plain = JSON.parse(json);
        if (!isPlainIndex(plain)) return null;
        ms = MiniSearch.loadJS<IndexDoc>(plain, indexOptions());
      } catch {
        return null;
      }
      const state = stateOf(notebookId);
      state.ms = ms;
      state.indexed = new Set();
      for (const docId of Object.values(plain.documentIds)) {
        const value = String(docId);
        if (value.startsWith('p:') && ms.has(value)) state.indexed.add(value.slice(2));
      }
      return [...state.indexed];
    },

    setNotebook(notebookId, meta) {
      const state = stateOf(notebookId);
      state.title = meta.title;
      state.tags = meta.tags.map(tagDisplayName);
      state.tagKeys = meta.tags.map(tagKeyOf);
      state.trashed = meta.trashed;
      const order = new Map<string, number>();
      meta.pages.forEach((pageId, index) => order.set(pageId, index + 1));
      // Pages no longer live (trashed, deleted, or loaded from a record but gone since).
      for (const pageId of [...state.indexed]) {
        if (!order.has(pageId)) discardPage(state, pageId);
      }
      state.pages = order;
      putDoc(state, { id: `n:${notebookId}`, title: meta.title, tags: state.tags.join(' ') });
    },

    replacePages(notebookId, pages) {
      const state = stateOf(notebookId);
      for (const page of pages) {
        const doc: IndexDoc = {
          id: `p:${page.pageId}`,
          ...(page.typed.length > 0 ? { typed: page.typed } : {}),
          ...(page.pdf.length > 0 ? { pdf: page.pdf } : {}),
          ...(page.hwr.length > 0 ? { hwr: page.hwr } : {}),
        };
        // A page without text keeps an empty document: it records that the page was extracted.
        putDoc(state, doc);
      }
    },

    removePages(notebookId, pageIds) {
      const state = notebooks.get(notebookId);
      if (state === undefined) return;
      for (const pageId of pageIds) discardPage(state, pageId);
    },

    clearHandwriting() {
      for (const state of notebooks.values()) {
        for (const pageId of [...state.indexed]) {
          const stored = state.ms.getStoredFields(`p:${pageId}`);
          if (stored === undefined || typeof stored.hwr !== 'string') continue;
          const doc: IndexDoc = {
            id: `p:${pageId}`,
            ...(typeof stored.typed === 'string' ? { typed: stored.typed } : {}),
            ...(typeof stored.pdf === 'string' ? { pdf: stored.pdf } : {}),
          };
          state.ms.replace(doc);
        }
      }
    },

    drop(notebookId) {
      notebooks.delete(notebookId);
    },

    serialize(notebookId) {
      const state = notebooks.get(notebookId);
      return state === undefined ? null : JSON.stringify(state.ms);
    },

    pageIds(notebookId) {
      const state = notebooks.get(notebookId);
      return state === undefined ? [] : [...state.indexed];
    },

    query(text, options = {}) {
      const limit = options.limit ?? DEFAULT_QUERY_LIMIT;
      let parsed: ParsedQuery;
      try {
        parsed = parseQuery(text);
      } catch {
        return { hits: [], counts: EMPTY_COUNTS, partial: false };
      }
      let hits: PendingHit[] = [];
      let partial = false;
      if (parsed.terms.length === 0) {
        if (parsed.tags.length === 0) return { hits: [], counts: EMPTY_COUNTS, partial: false };
        hits = tagOnlyHits(parsed.tags);
      } else {
        const scoped = [...notebooks].filter(
          ([, state]) => !state.trashed && matchesTags(state, parsed.tags),
        );
        for (const [notebookId, state] of scoped) {
          hitsFor(notebookId, state, parsed.terms, 'AND', false, hits);
        }
        if (hits.length === 0 && parsed.terms.length > 1) {
          partial = true;
          for (const [notebookId, state] of scoped) {
            hitsFor(notebookId, state, parsed.terms, 'OR', true, hits);
          }
        }
      }
      hits.sort(compareHits);
      const counts = countHits(hits);
      const shown: SearchHit[] = [];
      for (const pending of hits) {
        if (shown.length >= limit) break;
        if (passesFilter(pending.hit, options.filter)) shown.push(finishHit(pending));
      }
      return { hits: shown, counts, partial };
    },

    find(notebookId, text) {
      const state = notebooks.get(notebookId);
      const { terms } = parseQuery(text);
      if (state === undefined || terms.length === 0) return { pages: [], partial: false };
      const run = (combineWith: 'AND' | 'OR'): FindPage[] => {
        const pages: FindPage[] = [];
        for (const result of state.ms.search(terms.join(' '), searchOptions(combineWith))) {
          const id = String(result.id);
          if (!id.startsWith('p:')) continue;
          const pageId = id.slice(2);
          const pageNo = state.pages.get(pageId);
          if (pageNo === undefined) continue;
          const byField = termsByField(result);
          const sources = PAGE_FIELDS.filter((field) => byField.has(field));
          if (sources.length === 0) continue;
          const pageTerms = new Set<string>();
          for (const field of sources) {
            for (const term of byField.get(field) ?? NO_TERMS) pageTerms.add(term);
          }
          pages.push({ pageId, pageNo, terms: [...pageTerms], sources });
        }
        return pages.sort((a, b) => a.pageNo - b.pageNo);
      };
      const exact = run('AND');
      if (exact.length > 0 || terms.length < 2) return { pages: exact, partial: false };
      return { pages: run('OR'), partial: true };
    },
  };
}
