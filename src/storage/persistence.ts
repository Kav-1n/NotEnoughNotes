import type { Clock } from '@/lib/clock';
import type { LocalStore, PersistenceRecord } from './types';

/**
 * Storage persistence status helpers (ADR-0003 §5 as amended A4 F12; B2 §6).
 * `persist` is injected (from `PlatformBridge.persistStorage`); B2 never calls `navigator.storage.persist()` directly.
 */

export interface RequestPersistenceOptions {
  readonly store: LocalStore;
  readonly persist: () => Promise<boolean>;
  readonly clock: Clock;
}

function isPersistenceRecord(raw: unknown): raw is PersistenceRecord {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const rec = raw as { readonly granted?: unknown; readonly at?: unknown };
  return typeof rec.granted === 'boolean' && typeof rec.at === 'number' && Number.isFinite(rec.at);
}

export async function requestPersistence(
  options: RequestPersistenceOptions,
): Promise<PersistenceRecord> {
  const { store, persist, clock } = options;
  let granted: boolean;
  try {
    granted = await persist();
  } catch {
    granted = false;
  }

  const record: PersistenceRecord = {
    granted,
    at: clock.now(),
  };

  await store.tx(
    ['meta'],
    'readwrite',
    async (tx) => {
      await tx.objectStore('meta').put(record, 'persistence');
    },
    { durability: 'strict' },
  );

  return record;
}

export async function getPersistence(store: LocalStore): Promise<PersistenceRecord | null> {
  const raw = await store.tx(['meta'], 'readonly', async (tx) =>
    tx.objectStore('meta').get('persistence'),
  );
  return isPersistenceRecord(raw) ? raw : null;
}
