import type { Unsubscribe } from '@/lib/emitter';

export type BlobPinProvider = () => Iterable<string> | Promise<Iterable<string>>;

export interface BlobPins {
  register(provider: BlobPinProvider): Unsubscribe;
  collect(): Promise<Set<string>>;
}

/**
 * Registry of device-local blob pin providers (`src/app/services/blobPins.ts`; B2w §4, wave-3a N5).
 * Every `runBlobGc` run passes `pinned: () => blobPins.collect()`, which awaits every active
 * provider and returns the union of their SHA-256 hashes. Each `Unsubscribe` removes only its own.
 */
export function createBlobPins(): BlobPins {
  interface ProviderEntry {
    readonly provider: BlobPinProvider;
  }

  const entries = new Set<ProviderEntry>();

  return {
    register(provider: BlobPinProvider): Unsubscribe {
      const entry: ProviderEntry = { provider };
      entries.add(entry);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        entries.delete(entry);
      };
    },

    async collect(): Promise<Set<string>> {
      const snapshot = [...entries];
      const results = await Promise.all(snapshot.map(async (entry) => entry.provider()));
      const union = new Set<string>();
      for (const list of results) {
        for (const hash of list) {
          union.add(hash);
        }
      }
      return union;
    },
  };
}
