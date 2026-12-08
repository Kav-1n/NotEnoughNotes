/**
 * Library-side search entry (B10 item 1, B4-fix ruling 7): only `src/app/**` imports it, and it imports nothing at
 * runtime. `bootSearch` loads `./wire` (the client facade and the Library results binding) with a literal
 * `import()` right after step 7, so the Library entry carries only this file; the runtime, the worker connection,
 * `minisearch` and every UI module load later still (source scan in `boot.test.ts`). The editor installer wires
 * search synchronously when it mounts first (`ensureSearch`, e.g. on a deep link).
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { SearchClientDeps } from './client';
import type { RecognitionStatusLike, SearchClient, SearchResultsDeps } from './types';
import type { bindSearchResults } from './ui/bindResults';

export type {
  RecognitionStatusLike,
  SearchClient,
  SearchResultsDeps,
  SearchResultsProps,
  SearchStatus,
} from './types';

/** The app services the search wire reads, and `search`, which it sets (structural: no `src/app/**` import). */
export interface SearchBootServices {
  search?: SearchClient | undefined;
  /** Read live by the Library results (the recognition wire may land after the search wire). */
  readonly recognition?: RecognitionStatusLike | undefined;
  readonly docStore: SearchClientDeps['docStore'];
  readonly store: SearchClientDeps['store'];
  readonly model: SearchClientDeps['model'];
  readonly library: SearchClientDeps['library'];
  readonly session: SearchClientDeps['session'];
  readonly scheduler: SearchClientDeps['scheduler'];
  readonly clock: SearchClientDeps['clock'];
}

/** The Library results component the wire registers (`ComponentType<SearchResultsProps>`). */
export type SearchResultsComponent = ReturnType<typeof bindSearchResults>;

export interface SearchBootOptions {
  /** Starts the `search` worker (compose keeps the `new URL(…, import.meta.url)` that makes Vite emit it). */
  readonly createWorker: NonNullable<SearchClientDeps['createWorker']>;
  /** B9's Library provider seam (`registerLibrarySearchProvider`). */
  readonly registerResults: (component: SearchResultsComponent) => Unsubscribe;
  readonly coverColor?: SearchResultsDeps['coverColor'];
}

/** One boot: what `./wire` needs, and its undo once wired. */
export interface SearchBoot {
  readonly services: SearchBootServices;
  readonly options: SearchBootOptions;
  off: (() => void) | null;
  disposed: boolean;
}

let current: SearchBoot | null = null;

/** The live boot (`null` before compose booted search or after its cleanup); read by `./wire`. */
export function searchBoot(): SearchBoot | null {
  return current;
}

/**
 * Compose region B10: wires search when the `./wire` chunk arrives. Until then (or if the chunk fails) the Library
 * keeps B9's title filter. Returns the cleanup, which undoes the wiring.
 */
export function bootSearch(services: SearchBootServices, options: SearchBootOptions): () => void {
  const boot: SearchBoot = { services, options, off: null, disposed: false };
  current = boot;
  void import('./wire').then(
    ({ wireSearch }) => wireSearch(boot),
    () => undefined,
  );
  return () => {
    boot.disposed = true;
    if (current === boot) current = null;
    boot.off?.();
    boot.off = null;
  };
}
