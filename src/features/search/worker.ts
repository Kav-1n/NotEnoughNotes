/**
 * The search worker's request handler (B10 item 2), shared by `src/workers/search.ts` and the in-process fallback
 * (`connection.ts`). Envelope types: `load`, `replace`, `remove`, `drop`, `serialize`, `query`, `find`.
 * Compiles under both the app (DOM) and the worker (WebWorker) projects: no globals.
 */
import { createSearchCore, type SearchCore } from './core';
import type {
  FindResult,
  NotebookMetaInput,
  PageTextInput,
  QueryOptions,
  QueryResult,
  SearchFilter,
} from './types';

export type SearchRequestType =
  'load' | 'replace' | 'remove' | 'drop' | 'serialize' | 'query' | 'find';

export interface SearchRequestMap {
  readonly load: { readonly notebookId: string; readonly json: string };
  readonly replace: {
    readonly notebookId: string;
    readonly meta?: NotebookMetaInput;
    readonly pages: readonly PageTextInput[];
  };
  /** Page removal, or `{ field: 'hwr' }` to clear every page's handwriting text. */
  readonly remove:
    | { readonly notebookId: string; readonly pageIds: readonly string[] }
    | { readonly field: 'hwr' };
  readonly drop: { readonly notebookId: string };
  readonly serialize: { readonly notebookId: string };
  readonly query: { readonly text: string; readonly options?: QueryOptions };
  readonly find: { readonly notebookId: string; readonly text: string };
}

export interface SearchResultMap {
  /** Indexed page ids, or `null` when the record is unusable. */
  readonly load: readonly string[] | null;
  readonly replace: null;
  readonly remove: null;
  readonly drop: null;
  readonly serialize: string | null;
  readonly query: QueryResult;
  readonly find: FindResult;
}

export interface SearchRequestHandler {
  handle(type: string, payload: unknown): unknown;
}

const FILTERS: readonly SearchFilter[] = ['all', 'notebooks', 'textPdf', 'handwriting'];

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error('search: bad payload');
  return value as Record<string, unknown>;
}

function str(value: unknown): string {
  if (typeof value !== 'string') throw new Error('search: bad payload');
  return value;
}

function strings(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) {
    throw new Error('search: bad payload');
  }
  return value;
}

function metaOf(value: unknown): NotebookMetaInput {
  const r = record(value);
  return {
    title: str(r.title),
    tags: strings(r.tags),
    trashed: r.trashed === true,
    pages: strings(r.pages),
  };
}

function pageOf(value: unknown): PageTextInput {
  const r = record(value);
  return { pageId: str(r.pageId), typed: str(r.typed), pdf: str(r.pdf), hwr: str(r.hwr) };
}

function optionsOf(value: unknown): QueryOptions {
  if (value === undefined) return {};
  const r = record(value);
  const filter = FILTERS.find((f) => f === r.filter);
  const limit = typeof r.limit === 'number' && r.limit > 0 ? Math.floor(r.limit) : undefined;
  return { ...(filter !== undefined ? { filter } : {}), ...(limit !== undefined ? { limit } : {}) };
}

/** Creates a handler around one `SearchCore` (a fresh core unless one is given, for tests). */
export function createSearchRequestHandler(
  core: SearchCore = createSearchCore(),
): SearchRequestHandler {
  return {
    handle(type, payload) {
      const p = record(payload);
      switch (type) {
        case 'load':
          return core.load(str(p.notebookId), str(p.json));
        case 'replace': {
          const notebookId = str(p.notebookId);
          if (p.meta !== undefined) core.setNotebook(notebookId, metaOf(p.meta));
          if (!Array.isArray(p.pages)) throw new Error('search: bad payload');
          core.replacePages(notebookId, p.pages.map(pageOf));
          return null;
        }
        case 'remove':
          if (p.field === 'hwr') core.clearHandwriting();
          else core.removePages(str(p.notebookId), strings(p.pageIds));
          return null;
        case 'drop':
          core.drop(str(p.notebookId));
          return null;
        case 'serialize':
          return core.serialize(str(p.notebookId));
        case 'query':
          return core.query(str(p.text), optionsOf(p.options));
        case 'find':
          return core.find(str(p.notebookId), str(p.text));
        default:
          throw new Error(`Unknown message type: ${type}`);
      }
    },
  };
}
