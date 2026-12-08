import type { LocalStore, SyncBindingRecord } from '@/storage';
import type { AuthAccount } from '../auth/types';
import { metaGet, metaPut } from './records';

/**
 * Account binding (ADR-0004 §10, B11 Deliverable 4): local data is bound to one Google account
 * (`meta['sync.binding']`). A different account never merges silently; only
 * `SyncHandle.resolve('adoptAccount')` rebinds.
 */

export type BindingCheck = 'unbound' | 'match' | 'mismatch';

export function readBinding(raw: unknown): SyncBindingRecord | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (
    typeof record.sub !== 'string' ||
    record.sub.length === 0 ||
    typeof record.email !== 'string'
  ) {
    return null;
  }
  return {
    sub: record.sub,
    email: record.email,
    ...(typeof record.rootId === 'string' ? { rootId: record.rootId } : {}),
  };
}

export async function loadBinding(store: LocalStore): Promise<SyncBindingRecord | null> {
  return store.tx(['meta'], 'readonly', async (t) => readBinding(await metaGet(t, 'sync.binding')));
}

export async function checkBinding(store: LocalStore, account: AuthAccount): Promise<BindingCheck> {
  const binding = await loadBinding(store);
  if (binding === null) {
    return 'unbound';
  }
  return binding.sub === account.sub ? 'match' : 'mismatch';
}

/**
 * Writes `sync.binding`. For the same account an omitted `rootId` keeps the bound root; for a
 * different account the old root is dropped.
 */
export async function bindAccount(
  store: LocalStore,
  account: AuthAccount,
  rootId?: string,
): Promise<void> {
  await store.tx(['meta'], 'readwrite', async (t) => {
    const existing = readBinding(await metaGet(t, 'sync.binding'));
    const keptRoot = existing?.sub === account.sub ? existing.rootId : undefined;
    const nextRoot = rootId ?? keptRoot;
    const record: SyncBindingRecord = {
      sub: account.sub,
      email: account.email,
      ...(nextRoot !== undefined ? { rootId: nextRoot } : {}),
    };
    await metaPut(t, 'sync.binding', record);
  });
}
