import type { PurgeDeps } from '@/storage';
import type { AppServices } from '../services';

/** B2's purge dependencies from the app services; `canCollect` is read at call time (B11w assigns it later). */
export function purgeDeps(services: AppServices): PurgeDeps {
  return {
    store: services.store,
    docStore: services.docStore,
    model: services.model,
    ...(services.canCollect !== undefined ? { canCollect: services.canCollect } : {}),
  };
}
