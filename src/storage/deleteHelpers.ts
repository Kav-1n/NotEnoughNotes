import { type HlcTimestamp, isHlc, maxHlc } from '@/model';
import type { DocRecord, LocalTx } from './types';

/**
 * Single guarded deletion gateway for `ops` and `docs` stores (ADR-0003 §11.2 & §11.8; B2 Acceptance #4).
 *
 * No other module in `src/storage/**` calls `.delete()` on `ops` or `docs`.
 * - `'compaction'` (D2, D10): writes a `docs` record covering `throughOpId === maxOpId` and deletes
 *   ONLY ops of that `docId` with `id <= maxOpId` in the same transaction.
 * - `'purge'` (D8): deletes `docs`, `ops`, and `sync` records for target `docIds` after `purgeLocal`
 *   verified a valid purge marker and closed target docs.
 */

export type OpsAndDocsDeletionAction =
  | {
      readonly reason: 'compaction';
      readonly docRecord: DocRecord;
      readonly maxOpId: number;
    }
  | {
      readonly reason: 'purge';
      readonly docIds: readonly string[];
      readonly validMarkerVerified: true;
    };

export async function deleteOpsAndDocsInTx(
  tx: LocalTx<'readwrite'>,
  action: OpsAndDocsDeletionAction,
): Promise<{ readonly deletedOps: number; readonly deletedDocs: number }> {
  const docsStore = tx.objectStore('docs');
  const opsStore = tx.objectStore('ops');
  const byDocIndex = opsStore.index('byDoc');

  if (action.reason === 'compaction') {
    const { docRecord, maxOpId } = action;
    if (docRecord.throughOpId !== maxOpId) {
      throw new Error(
        `Invariant D2 violation: docRecord.throughOpId (${String(docRecord.throughOpId)}) must equal maxOpId (${String(maxOpId)}).`,
      );
    }

    await docsStore.put(docRecord);

    const range = IDBKeyRange.bound([docRecord.docId, 0], [docRecord.docId, maxOpId]);
    const opKeys = await byDocIndex.getAllKeys(range);
    for (const opKey of opKeys) {
      await opsStore.delete(opKey);
    }
    return { deletedOps: opKeys.length, deletedDocs: 0 };
  }

  const syncStore = tx.objectStore('sync');
  let deletedOps = 0;
  let deletedDocs = 0;

  for (const docId of action.docIds) {
    const existingDocKey = await docsStore.getKey(docId);
    if (existingDocKey !== undefined) {
      await docsStore.delete(docId);
      deletedDocs += 1;
    }

    const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
    const opKeys = await byDocIndex.getAllKeys(range);
    for (const opKey of opKeys) {
      await opsStore.delete(opKey);
      deletedOps += 1;
    }

    await syncStore.delete(docId);
  }

  return { deletedOps, deletedDocs };
}

/**
 * Monotonically raises `meta['hlc']` to at least `candidate` inside an active `readwrite` transaction.
 * Called before compaction step 3 and inside `purgeLocal` so deleting ops can never regress the device HLC.
 */
export async function raiseMetaHlcInTx(
  tx: LocalTx<'readwrite'>,
  candidate: HlcTimestamp | null | undefined,
): Promise<HlcTimestamp | null> {
  if (!isHlc(candidate)) {
    return null;
  }
  const metaStore = tx.objectStore('meta');
  const rawExisting = await metaStore.get('hlc');
  const existing = isHlc(rawExisting) ? rawExisting : null;
  const raised = maxHlc(existing, candidate);
  if (raised.ms !== existing?.ms || raised.counter !== existing.counter) {
    await metaStore.put(raised, 'hlc');
  }
  return raised;
}
