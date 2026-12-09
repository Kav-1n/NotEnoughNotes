/**
 * The search wiring (B10 item 1): the client facade (`services.search`) and the Library results binding. `bootSearch`
 * loads this chunk with `import()` right after step 7, and the editor installer imports it statically
 * (`ensureSearch`), so a deep link to a notebook has find before the chunk would have arrived. Once per boot.
 */
import { searchBoot, type SearchBoot } from './boot';
import { createSearchClient } from './client';
import type { SearchClient } from './types';
import { bindSearchResults } from './ui/bindResults';

/** Sets `services.search` and registers the Library results, once per boot; `undefined` after the boot's cleanup. */
export function wireSearch(boot: SearchBoot): SearchClient | undefined {
  const { services, options } = boot;
  if (boot.disposed) return undefined;
  if (boot.off !== null) return services.search;
  const search = createSearchClient({
    docStore: services.docStore,
    store: services.store,
    model: services.model,
    library: services.library,
    session: services.session,
    scheduler: services.scheduler,
    clock: services.clock,
    createWorker: options.createWorker,
  });
  services.search = search;
  const unregister = options.registerResults(
    bindSearchResults({
      search,
      library: services.library,
      coverColor: options.coverColor,
      get recognition() {
        return services.recognition;
      },
    }),
  );
  boot.off = () => {
    unregister();
    search.dispose();
    if (services.search === search) delete services.search;
  };
  return search;
}

/** `services.search` for the editor installer: wires the live boot now if its chunk has not arrived yet. */
export function ensureSearch(): SearchClient | undefined {
  const boot = searchBoot();
  return boot === null ? undefined : wireSearch(boot);
}
