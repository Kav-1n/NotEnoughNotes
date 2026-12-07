import type { Clock } from '@/lib/clock';
import { sha256Hex } from '@/lib/sha256';
import { isUnsupportedIdbBlobError } from './localStore';
import type { BlobRecord, LocalStore } from './types';

/**
 * Content-addressed immutable `BlobStore` (ADR-0003 §5 & §6, ARCHITECTURE §6.3, B2 §6).
 * - Hashes outside the IndexedDB transaction (`sha256Hex`).
 * - Writes immutable `{ hash, data, mime, bytes, createdAt }` once and refreshes `touchedAt`
 *   on repeated `put()` calls so GC cannot collect a deduplicated blob before its doc reference commits.
 * - Stores native `Blob` instances by default and falls back to `Uint8Array` only if the host
 *   IndexedDB rejects `Blob` structured cloning (e.g. Windows WinCairo WebKit in Playwright).
 */

export interface BlobStore {
  put(data: Blob, mime: string): Promise<string>;
  get(sha256: string): Promise<Blob | null>;
  has(sha256: string): Promise<boolean>;
}

export interface CreateBlobStoreOptions {
  readonly store: LocalStore;
  readonly clock: Clock;
}

export function createBlobStore(options: CreateBlobStoreOptions): BlobStore {
  const { store, clock } = options;
  let preferBytesFallback = false;

  return {
    async put(data: Blob, mime: string): Promise<string> {
      const hash = await sha256Hex(data);
      const normalizedBlob = data.type === mime ? data : new Blob([data], { type: mime });
      const now = clock.now();

      const writePayload = async (payload: Blob | Uint8Array): Promise<void> => {
        await store.tx(
          ['blobs'],
          'readwrite',
          async (tx) => {
            const blobsStore = tx.objectStore('blobs');
            const existing = await blobsStore.get(hash);
            if (existing !== undefined) {
              const refreshedTouchedAt = Math.max(existing.touchedAt, now);
              if (refreshedTouchedAt !== existing.touchedAt) {
                await blobsStore.put({
                  ...existing,
                  touchedAt: refreshedTouchedAt,
                });
              }
              return;
            }

            const record: BlobRecord = {
              hash,
              data: payload,
              mime,
              bytes: normalizedBlob.size,
              createdAt: now,
              touchedAt: now,
            };
            await blobsStore.put(record);
          },
          { durability: 'strict' },
        );
      };

      if (preferBytesFallback) {
        const bytes = new Uint8Array(await normalizedBlob.arrayBuffer());
        await writePayload(bytes);
        return hash;
      }

      try {
        await writePayload(normalizedBlob);
      } catch (err: unknown) {
        if (!isUnsupportedIdbBlobError(err)) {
          throw err;
        }
        preferBytesFallback = true;
        const bytes = new Uint8Array(await normalizedBlob.arrayBuffer());
        await writePayload(bytes);
      }

      return hash;
    },

    async get(sha256: string): Promise<Blob | null> {
      const record = await store.tx(['blobs'], 'readonly', async (tx) =>
        tx.objectStore('blobs').get(sha256),
      );
      if (record === undefined) {
        return null;
      }
      if (record.data instanceof Blob) {
        return record.data;
      }
      if (record.data instanceof Uint8Array) {
        return new Blob([new Uint8Array(record.data)], { type: record.mime });
      }
      return null;
    },

    async has(sha256: string): Promise<boolean> {
      const key = await store.tx(['blobs'], 'readonly', async (tx) =>
        tx.objectStore('blobs').getKey(sha256),
      );
      return key !== undefined;
    },
  };
}
