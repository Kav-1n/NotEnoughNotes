/**
 * Search feature API (B10 item 1; ADR-0002 §2): types, constants, the editor installer (`'b10.find'` extension) and
 * `loadSearchUi()`. Library-side code imports `./boot` instead (B4-fix ruling 7). The installer wires search through
 * `ensureSearch` when the editor mounts before the boot's `./wire` chunk arrived (a deep link).
 */
import type { EngineExtensionFactory } from '@/engine/types';
import type { ModelContext } from '@/model';
import type { DocStore, LocalStore } from '@/storage';
import { createLazyFindExtension } from './lazyExtension';
import type { SearchClient } from './types';
import type * as UiModule from './ui';
import { ensureSearch } from './wire';

export {
  DERIVED_CHANNEL,
  INDEX_DEBOUNCE_MS,
  INDEX_LOCK_NAME,
  PERSIST_INTERVAL_MS,
  SNIPPET_WIDTH,
} from './constants';
export {
  findControllerOf,
  subscribeFindBinding,
  type FindController,
  type FindHit,
  type FindSnapshot,
} from './findBinding';
export { loadFindExtension as warmFind } from './findLoader';
export type {
  FindPage,
  FindResult,
  PageSource,
  PendingReveal,
  QueryOptions,
  QueryResult,
  RecognitionStatusLike,
  SearchClient,
  SearchCounts,
  SearchFilter,
  SearchHit,
  SearchResultsDeps,
  SearchResultsProps,
  SearchSource,
  SearchStatus,
  TextRange,
} from './types';
/** The Library results binding (the search wire registers it; app tests bind it directly). */
export { bindSearchResults } from './ui/bindResults';

/** What `installSearchEditor` needs from the app services (structural: features never import `src/app/**`). */
export interface SearchEditorServices {
  readonly extensions: { register(id: string, factory: EngineExtensionFactory): () => void };
  readonly search?: Pick<SearchClient, 'find' | 'subscribeIndex'> | undefined;
  readonly docStore: Pick<DocStore, 'open' | 'release'>;
  readonly store: LocalStore;
  readonly model: ModelContext;
}

/**
 * Registers the `'b10.find'` extension. Without `services.search` it wires the booted search first; with no boot
 * (fixtures) it is a no-op.
 */
export function installSearchEditor(services: SearchEditorServices): () => void {
  const search = services.search ?? ensureSearch();
  if (search === undefined) return () => undefined;
  return services.extensions.register(
    'b10.find',
    createLazyFindExtension({
      search,
      docStore: services.docStore,
      store: services.store,
      model: services.model,
    }),
  );
}

/** The editor-only search UI chunk (the find bar). */
export const loadSearchUi = (): Promise<typeof UiModule> => import('./ui');
