/**
 * Library-side search entry (B10 item 1, B4-fix ruling 7): only `src/app/**` imports it. Its static imports stay
 * tiny (the client facade, the results binding and the pending reveal); the runtime, the worker connection,
 * `minisearch` and every UI module load with literal `import()` (`scripts/` source scan in `boot.test.ts`).
 */
export { createSearchClient, type SearchClientDeps } from './client';
export { bindSearchResults } from './ui/bindResults';
export type {
  RecognitionStatusLike,
  SearchClient,
  SearchResultsDeps,
  SearchResultsProps,
  SearchStatus,
} from './types';
