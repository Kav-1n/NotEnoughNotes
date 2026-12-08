import type { LocalTx, StoredOpRecord } from './types';

/**
 * Bounded reads of the `ops` store for sync (B11-fix ruling 9). No helper loads the whole store:
 * `readDocOps` reads the ops of one doc through a bounded `byDoc` range, while `opDocIds` and
 * `pendingOpStats` walk `byDoc` with a key cursor (one step per doc) and count keys, so they never
 * read an op value (its update payload), whatever the size of the store. Every helper runs inside
 * the caller's transaction, which must include `ops`.
 */

export interface ReadDocOpsOptions {
  /** Only ops with an id above this one (default 0: every stored op of the doc). */
  readonly afterId?: number;
}

/** What `pendingOpStats` knows about one doc, from index keys alone. */
export interface PendingOpStat {
  /** Id of the doc's newest stored op. */
  readonly newest: number;
  /** Stored ops of the doc with an id above its mark (0 when `newest` is not above it). */
  readonly above: number;
}

/** Keys `[docId, id]` of one doc's ops with an id above `afterId`. */
function docRange(docId: string, afterId: number): IDBKeyRange {
  return IDBKeyRange.bound([docId, afterId], [docId, Number.MAX_SAFE_INTEGER], true, false);
}

/** The stored ops of one doc in id order, read through a bounded `byDoc` range. */
export async function readDocOps(
  t: LocalTx,
  docId: string,
  options: ReadDocOpsOptions = {},
): Promise<StoredOpRecord[]> {
  const ops = await t
    .objectStore('ops')
    .index('byDoc')
    .getAll(docRange(docId, options.afterId ?? 0));
  return ops as StoredOpRecord[];
}

/**
 * Every doc with stored ops and the id of its newest op, in doc id order. A key cursor walks
 * `byDoc` down from its greatest key, one step per doc.
 */
async function newestPerDoc(t: LocalTx): Promise<(readonly [string, number])[]> {
  const found: (readonly [string, number])[] = [];
  let cursor = await t.objectStore('ops').index('byDoc').openKeyCursor(null, 'prev');
  while (cursor !== null) {
    const [docId, newest] = cursor.key;
    found.push([docId, newest]);
    // The greatest key below `[docId, -Infinity]` is the newest op of the previous doc.
    cursor = await cursor.continue([docId, Number.NEGATIVE_INFINITY]);
  }
  return found.reverse();
}

/** Ids of every doc with at least one stored op, in doc id order. */
export async function opDocIds(t: LocalTx): Promise<string[]> {
  return (await newestPerDoc(t)).map(([docId]) => docId);
}

/**
 * One entry for every doc with stored ops, in doc id order: the id of its newest op and the number
 * of its ops above its mark (`marks.get(docId)`, 0 when absent). A doc whose newest op is not above
 * its mark costs one cursor step and no count.
 */
export async function pendingOpStats(
  t: LocalTx,
  marks: ReadonlyMap<string, number>,
): Promise<Map<string, PendingOpStat>> {
  const byDoc = t.objectStore('ops').index('byDoc');
  const stats = new Map<string, PendingOpStat>();
  for (const [docId, newest] of await newestPerDoc(t)) {
    const mark = marks.get(docId) ?? 0;
    const above = newest > mark ? await byDoc.count(docRange(docId, mark)) : 0;
    stats.set(docId, { newest, above });
  }
  return stats;
}
