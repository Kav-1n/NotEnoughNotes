/**
 * Library results binding (B10 item 1): compose registers the returned component with B9's provider seam. It loads
 * the results with its own literal `import()` (never `./ui`, which pulls the editor catalogue) inside its own
 * `Suspense`, so the Library entry only carries this wrapper.
 */
import { lazy, Suspense, type ComponentType, type JSX } from 'react';
import type { SearchResultsDeps, SearchResultsProps } from '../types';

export function bindSearchResults(deps: SearchResultsDeps): ComponentType<SearchResultsProps> {
  const Results = lazy(async () => {
    const { SearchResults } = await import('./SearchResults');
    function Bound(props: SearchResultsProps): JSX.Element {
      return <SearchResults {...props} deps={deps} />;
    }
    return { default: Bound };
  });
  function LibrarySearchResults(props: SearchResultsProps): JSX.Element {
    return (
      <Suspense fallback={null}>
        <Results {...props} />
      </Suspense>
    );
  }
  return LibrarySearchResults;
}
