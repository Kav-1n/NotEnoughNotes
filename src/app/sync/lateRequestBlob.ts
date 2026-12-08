import type { SyncHandle } from '@/sync';
// By path, not from the `@/sync` barrel: a value import of the barrel would link the sync core, purge and blob GC
// chunks (about 39 KB gz) into the editor route, which installs this at step 4 (sync-train review, minor 3).
import { BlobUnavailableError } from '@/sync/engine/types';

/**
 * `requestBlob` for step-4 feature installs (B6, B7; B11w Deliverable 4). Step 4 runs before step 6 creates the
 * engine, so features get this late-bound function: it asks the engine once one exists and otherwise rejects with
 * `BlobUnavailableError('signedOut')` (no client id, or the sync chunk failed to load). Kept free of the engine so the
 * initial chunk stays small.
 */

export type BlobPriority = Parameters<SyncHandle['engine']['requestBlob']>[1];

export type RequestBlob = (sha256: string, priority: BlobPriority) => Promise<Blob>;

export function createLateRequestBlob(
  getSync: () => Pick<SyncHandle, 'engine'> | null | undefined,
): RequestBlob {
  return (sha256, priority) => {
    const sync = getSync();
    if (sync === null || sync === undefined) {
      return Promise.reject(new BlobUnavailableError('signedOut'));
    }
    return sync.engine.requestBlob(sha256, priority);
  };
}
