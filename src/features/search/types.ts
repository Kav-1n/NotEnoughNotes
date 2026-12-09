/**
 * Shared search types (B10 items 2, 5, 6). Type-only: `boot.ts`, `client.ts`, the worker and the UI all import it,
 * so it must never import runtime code.
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { LibraryAccessor, LibraryFoldersApi, LibraryNotebooksApi } from '@/model';

/** Where a hit's text comes from (R3: page documents carry `typed`, `pdf` and `hwr`). */
export type SearchSource = 'title' | 'tag' | 'typed' | 'pdf' | 'hwr';
/** The page-text sources. */
export type PageSource = 'typed' | 'pdf' | 'hwr';
/** Library filter pills (07 §1.1). */
export type SearchFilter = 'all' | 'notebooks' | 'textPdf' | 'handwriting';

/** A highlighted range (UTF-16 offsets, end exclusive). */
export interface TextRange {
  readonly start: number;
  readonly end: number;
}

export interface SearchHit {
  /** Unique per result list: `n:<notebookId>:<source>` or `p:<pageId>:<source>`. */
  readonly id: string;
  readonly kind: 'notebook' | 'page';
  readonly notebookId: string;
  readonly pageId?: string;
  /** 1-based position among the notebook's live pages. */
  readonly pageNo?: number;
  readonly source: SearchSource;
  readonly score: number;
  readonly snippet: string;
  readonly ranges: readonly TextRange[];
  /** True when the hit came from the OR fallback (not every query term matched). */
  readonly partial: boolean;
}

export interface SearchCounts {
  readonly all: number;
  readonly notebooks: number;
  readonly textPdf: number;
  readonly handwriting: number;
}

export interface QueryOptions {
  readonly filter?: SearchFilter;
  readonly limit?: number;
}

export interface QueryResult {
  readonly hits: readonly SearchHit[];
  /** Counts over every hit before the filter and the limit. */
  readonly counts: SearchCounts;
  readonly partial: boolean;
}

/** One page with matches for the in-note find bar; `terms` are the index terms that matched on it. */
export interface FindPage {
  readonly pageId: string;
  readonly pageNo: number;
  readonly terms: readonly string[];
  readonly sources: readonly PageSource[];
}

export interface FindResult {
  /** Pages in notebook order. */
  readonly pages: readonly FindPage[];
  readonly partial: boolean;
}

export interface SearchStatus {
  /** Pages or notebooks waiting for (re)indexing: the Library shows `search.indexing`. */
  readonly indexing: boolean;
  readonly pendingPages: number;
}

/** Notebook-level index input: title, tag names, trash state and the live page order. */
export interface NotebookMetaInput {
  readonly title: string;
  readonly tags: readonly string[];
  readonly trashed: boolean;
  /** Live page ids in notebook order (trashed pages excluded). */
  readonly pages: readonly string[];
}

/** One page's extracted text. */
export interface PageTextInput {
  readonly pageId: string;
  readonly typed: string;
  readonly pdf: string;
  readonly hwr: string;
}

/** Library-side search API (`services.search`). Every method is safe before the runtime has loaded. */
export interface SearchClient {
  /** The same object until a value changes (a `useSyncExternalStore` snapshot). */
  readonly status: () => SearchStatus;
  readonly subscribe: (listener: () => void) => Unsubscribe;
  /** Resolves `null` when a newer query superseded this one (stale reply dropped). */
  query(text: string, options?: QueryOptions): Promise<QueryResult | null>;
  /** Resolves `null` when a newer find for the same notebook superseded this one. */
  find(notebookId: string, text: string): Promise<FindResult | null>;
  /** Drops every page's handwriting text (the model was removed). */
  clearHandwriting(): Promise<void>;
  /** Fires after the index changed (pages re-indexed); find bars re-run their query. */
  readonly subscribeIndex: (listener: () => void) => Unsubscribe;
  /** True in the tab holding the Web Lock `'nen-index'` (R4): it persists the index and recognises handwriting. */
  readonly isHolder: () => boolean;
  readonly subscribeHolder: (listener: () => void) => Unsubscribe;
  dispose(): void;
}

/** The Library provider props (structural copy of `LibrarySearchProps`; features never import `src/app/**`). */
export interface SearchResultsProps {
  readonly query: string;
  readonly open: (notebookId: string, pageId?: string) => void;
}

/** What the results need from `services.recognition` (structural: search never imports the recognition feature). */
export interface RecognitionStatusLike {
  /** The same object until the state changes. */
  readonly state: () => { readonly kind: string; readonly done?: number; readonly total?: number };
  readonly subscribe: (listener: () => void) => Unsubscribe;
  download(): Promise<void>;
  /** The manifest's download total in bytes (R7 `{size}`). */
  readonly downloadBytes: number;
}

/** Dependencies bound into the lazy Library results by `bindSearchResults` (compose region B10). */
export interface SearchResultsDeps {
  readonly search: SearchClient;
  readonly recognition?: RecognitionStatusLike | undefined;
  readonly library: {
    readonly accessor: {
      readonly notebooks: Pick<LibraryNotebooksApi, 'get'>;
      readonly folders: Pick<LibraryFoldersApi, 'get'>;
      readonly observe: LibraryAccessor['observe'];
    };
  };
  /** Palette cover colour of a notebook (`readCover` + `COVERS` in the app), or `null` for a page-1 cover. */
  readonly coverColor?: ((cover: unknown) => string | null) | undefined;
}

/** Pending reveal handed from a Library result to the editor's find bar (`reveal.ts`). */
export interface PendingReveal {
  readonly notebookId: string;
  readonly pageId: string;
  readonly query: string;
}
