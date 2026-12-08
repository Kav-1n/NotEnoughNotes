/**
 * Search feature API (B10 item 1; ADR-0002 §2): types, constants and, once the find bar lands, the editor
 * installer and `loadSearchUi()`. Library-side code imports `./boot` instead (B4-fix ruling 7).
 */
export {
  DERIVED_CHANNEL,
  INDEX_DEBOUNCE_MS,
  INDEX_LOCK_NAME,
  PERSIST_INTERVAL_MS,
  SNIPPET_WIDTH,
} from './constants';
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
