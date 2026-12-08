import { BlobUnavailableError, type SyncHandle } from '@/sync';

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
