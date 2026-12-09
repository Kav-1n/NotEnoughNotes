import * as Y from 'yjs';
import type { Scheduler } from '@/lib/scheduler';
import {
  compareHlc,
  deepCloneYValue,
  type DocId,
  type HlcTimestamp,
  isDocId,
  isHlc,
  isPurgeValid,
  isVoidMarker,
  libraryOf,
  LOAD_ORIGIN,
  LOCAL_ORIGIN,
  type ModelContext,
  type NotebookEntry,
  notebookDocId,
  notebookOf,
  pageDocId,
  SYSTEM_ORIGIN,
  type WriteOrigin,
} from '@/model';
import { runBlobGc } from './blobGc';
import { deleteOpsAndDocsInTx, raiseMetaHlcInTx } from './deleteHelpers';
import { type DocStore, parsePurgedDocs, PURGED_DOCS_META_KEY } from './docStore';
import {
  DocInUseError,
  type LocalStore,
  type LocalTx,
  type PurgedDocWatermark,
  PurgeInvalidError,
  type PurgeRecoveryMetaEntry,
  type PurgeRecoveryMetaMap,
} from './types';
import { deleteNotebookVersions } from './versions';

/**
 * Local purge, remote-purge reconciliation sweep, and deep copy with new IDs
 * (ADR-0003 §10, ADR-0004 §10 as amended A4 F4, F13 & F15; ARCHITECTURE §7.6; B2 §7;
 * Invariant D8; B2-fix Rulings 3, 4 & 6).
 */

export interface PurgeDeps {
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly model: ModelContext;
  readonly scheduler?: Scheduler;
  readonly canCollect?: (sha256: string) => boolean | Promise<boolean>;
}

export type PurgeTarget =
  | { readonly kind: 'notebook'; readonly notebookId: string }
  | { readonly kind: 'page'; readonly notebookId: string; readonly pageId: string }
  | { readonly kind: 'recording'; readonly notebookId: string; readonly recordingId: string };

export type ReconciledVoidMarker =
  | { readonly kind: 'notebook'; readonly notebookId: string }
  | { readonly kind: 'folder'; readonly folderId: string }
  | { readonly kind: 'page'; readonly notebookId: string; readonly pageId: string }
  | { readonly kind: 'recording'; readonly notebookId: string; readonly recordingId: string };

export interface ReconcilePurgesOptions {
  readonly recoveredTitle: (originalTitle: string) => string;
  /**
   * Repair only (Q3 ruling R2): also sweep purged notebooks whose `nb:` doc is not stored but whose orphan
   * `pg:` docs are. A normal sweep skips such a notebook at once, with no scan and no decode. Either way,
   * every sweep that makes a notebook recovery copy puts the source's true orphans in it as visible pages:
   * stored `pg:` docs that name the notebook and that no stored notebook lists, found through the orphan
   * index (Q3 fix round 1, Q3-F4 ruling).
   */
  readonly scanOrphanPages?: boolean;
}

export interface ReconcilePurgesResult {
  readonly purged: readonly string[];
  readonly recovered: readonly string[];
  readonly voidMarkers: readonly ReconciledVoidMarker[];
  readonly skippedInUse: readonly string[];
}

export interface CopyNotebookOptions {
  readonly pageIds?: readonly string[];
  readonly title: string;
  readonly recoveredFrom?: string;
  readonly origin?: WriteOrigin;
}

export interface CopyNotebookResult {
  readonly notebookId: string;
  readonly pageIds: readonly string[];
}

interface CachedNbSummary {
  readonly pages: ReturnType<ReturnType<typeof notebookOf>['pages']['list']>;
  readonly recordings: ReturnType<ReturnType<typeof notebookOf>['recordings']['list']>;
}

interface SweepIndex {
  readonly nbSummaries: Map<`nb:${string}`, CachedNbSummary>;
  orphanPagesByNb: Map<string, `pg:${string}`[]> | null;
}

function createSweepIndex(): SweepIndex {
  return {
    nbSummaries: new Map(),
    orphanPagesByNb: null,
  };
}

async function yieldPurgeSlice(scheduler: Scheduler | undefined): Promise<void> {
  if (scheduler !== undefined) {
    await scheduler.enqueue({
      lane: 'compaction',
      label: 'purge.sweep',
      run(): boolean {
        return false;
      },
    });
    return;
  }
  await new Promise<void>((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

async function withReadOnlyDoc<T>(
  store: LocalStore,
  docStore: DocStore,
  docId: DocId,
  fn: (doc: Y.Doc) => T,
): Promise<T> {
  if (docStore.isOpen(docId)) {
    const liveDoc = await docStore.open(docId);
    try {
      return fn(liveDoc);
    } finally {
      docStore.release(docId);
    }
  }

  const scratch = new Y.Doc({ guid: docId, gc: true });
  try {
    await store.tx(['docs', 'ops'], 'readonly', async (tx) => {
      const docRec = await tx.objectStore('docs').get(docId);
      const docState = docRec?.state;
      if (docState instanceof Uint8Array) {
        Y.applyUpdateV2(scratch, docState, LOAD_ORIGIN);
      }
      const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
      let cursor = await tx.objectStore('ops').index('byDoc').openCursor(range);
      while (cursor !== null) {
        if (cursor.value.u instanceof Uint8Array) {
          Y.applyUpdateV2(scratch, cursor.value.u, LOAD_ORIGIN);
        }
        cursor = await cursor.continue();
      }
    });
    return fn(scratch);
  } finally {
    scratch.destroy();
  }
}

async function docHasStoredData(store: LocalStore, docId: string): Promise<boolean> {
  return store.tx(['docs', 'ops'], 'readonly', async (tx) => {
    const docKey = await tx.objectStore('docs').getKey(docId);
    if (docKey !== undefined) {
      return true;
    }
    const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
    const opKey = await tx.objectStore('ops').index('byDoc').getKey(range);
    return opKey !== undefined;
  });
}

async function readNewestOpKeyInTx(tx: LocalTx, docId: string): Promise<number> {
  const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
  const cursor = await tx.objectStore('ops').index('byDoc').openKeyCursor(range, 'prev');
  return cursor !== null ? cursor.primaryKey : 0;
}

async function readDocWatermarkForCheckInTx(
  tx: LocalTx,
  docId: string,
  expectedMaxOp: number,
): Promise<number> {
  const newestOp = await readNewestOpKeyInTx(tx, docId);
  if (newestOp > 0) {
    return newestOp;
  }
  if (expectedMaxOp > 0) {
    // If `ops` became empty after `expectedMaxOp > 0`, a sibling tab compacted; check `throughOpId`.
    const docRec = await tx.objectStore('docs').get(docId);
    return docRec?.throughOpId ?? 0;
  }
  return 0;
}

async function snapshotNewestOpKeys(
  store: LocalStore,
  docIds: readonly string[],
): Promise<Map<string, number>> {
  return store.tx(['docs', 'ops'], 'readonly', async (tx) => {
    const map = new Map<string, number>();
    for (const docId of docIds) {
      const newestOp = await readNewestOpKeyInTx(tx, docId);
      if (newestOp > 0) {
        map.set(docId, newestOp);
      } else {
        const docRec = await tx.objectStore('docs').get(docId);
        map.set(docId, docRec?.throughOpId ?? 0);
      }
    }
    return map;
  });
}

function isPurgeRecoveryMetaEntry(raw: unknown): raw is PurgeRecoveryMetaEntry {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const rec = raw as { readonly copyNotebookId?: unknown; readonly maxOpByDoc?: unknown };
  if (
    typeof rec.copyNotebookId !== 'string' ||
    rec.copyNotebookId.length === 0 ||
    typeof rec.maxOpByDoc !== 'object' ||
    rec.maxOpByDoc === null
  ) {
    return false;
  }
  for (const val of Object.values(rec.maxOpByDoc as Record<string, unknown>)) {
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return false;
    }
  }
  return true;
}

async function readPurgeRecoveryMap(store: LocalStore): Promise<PurgeRecoveryMetaMap> {
  const raw = await store.tx(['meta'], 'readonly', async (tx) =>
    tx.objectStore('meta').get('purge.recoveries'),
  );
  if (typeof raw !== 'object' || raw === null) {
    return {};
  }
  const out: Record<string, PurgeRecoveryMetaEntry> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (isPurgeRecoveryMetaEntry(val)) {
      out[key] = val;
    }
  }
  return out;
}

/** Device-local `meta` key of pre-copy recovery intents (B11-fix ruling 2). */
const RECOVERY_INTENTS_KEY = 'purge.recoveryIntents';

/**
 * Written before a recovery copy writes any doc: the ids the copy uses and the op watermarks it
 * covers. A re-run after a crash reuses the ids, so it rewrites the same docs instead of making a
 * second copy, and when the copy's `lib` entry already exists it only records the recovery
 * (B11-fix ruling 2). Writing the recovery record drops the intent in the same transaction.
 */
interface PurgeRecoveryIntent extends PurgeRecoveryMetaEntry {
  /** Source page id → the copy's page id. */
  readonly pageIds: Readonly<Record<string, string>>;
  /**
   * `deletedAt` of the purge the sweep copies for. A later sweep of that same purge finishes the
   * copy even when the changes it covers were uploaded in between.
   */
  readonly forDeletedAt?: HlcTimestamp;
}

/** How a recovery copy picks up an interrupted attempt (B11-fix ruling 2). */
interface RecoveryCopyResume {
  /** The interrupted attempt's intent; its ids are reused. */
  readonly reuse?: PurgeRecoveryIntent | undefined;
  /** Stored in the new intent; see {@link PurgeRecoveryIntent.forDeletedAt}. */
  readonly forDeletedAt?: HlcTimestamp;
  /**
   * Validly purged pages of the source that a notebook-level copy keeps as visible pages (Q3 fix round 1,
   * ruling 3; D8): their own `pg:` doc holds unuploaded work or work later than their own purge marker, or an
   * interrupted attempt of this copy already chose them. Every other validly purged page stays out.
   */
  readonly keepPurgedPageIds?: ReadonlySet<string>;
}

function isPurgeRecoveryIntent(raw: unknown): raw is PurgeRecoveryIntent {
  if (!isPurgeRecoveryMetaEntry(raw)) {
    return false;
  }
  const { pageIds, forDeletedAt } = raw as {
    readonly pageIds?: unknown;
    readonly forDeletedAt?: unknown;
  };
  return (
    typeof pageIds === 'object' &&
    pageIds !== null &&
    Object.values(pageIds).every((val) => typeof val === 'string' && val.length > 0) &&
    (forDeletedAt === undefined || isHlc(forDeletedAt))
  );
}

/** True when `intent` is an unfinished copy for the purge whose `deletedAt` is given. */
function resumesPurge(intent: PurgeRecoveryIntent | undefined, deletedAt: HlcTimestamp): boolean {
  return intent?.forDeletedAt !== undefined && compareHlc(intent.forDeletedAt, deletedAt) === 0;
}

function validRecoveryIntents(raw: unknown): Record<string, PurgeRecoveryIntent> {
  const out: Record<string, PurgeRecoveryIntent> = {};
  if (typeof raw === 'object' && raw !== null) {
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      if (isPurgeRecoveryIntent(val)) {
        out[key] = val;
      }
    }
  }
  return out;
}

async function readRecoveryIntent(
  store: LocalStore,
  recoveryKey: string,
): Promise<PurgeRecoveryIntent | undefined> {
  const raw = await store.tx(['meta'], 'readonly', async (tx) =>
    tx.objectStore('meta').get(RECOVERY_INTENTS_KEY),
  );
  const intents = validRecoveryIntents(raw);
  return Object.hasOwn(intents, recoveryKey) ? intents[recoveryKey] : undefined;
}

async function writeRecoveryIntent(
  store: LocalStore,
  recoveryKey: string,
  intent: PurgeRecoveryIntent,
): Promise<void> {
  await store.tx(
    ['meta'],
    'readwrite',
    async (tx) => {
      const metaStore = tx.objectStore('meta');
      const next = validRecoveryIntents(await metaStore.get(RECOVERY_INTENTS_KEY));
      next[recoveryKey] = intent;
      await metaStore.put(next, RECOVERY_INTENTS_KEY);
    },
    { durability: 'strict' },
  );
}

async function writePurgeRecoveryEntry(
  store: LocalStore,
  recoveryKey: string,
  entry: PurgeRecoveryMetaEntry,
): Promise<void> {
  await store.tx(
    ['meta'],
    'readwrite',
    async (tx) => {
      const metaStore = tx.objectStore('meta');
      const rawExisting = await metaStore.get('purge.recoveries');
      const next: Record<string, PurgeRecoveryMetaEntry> = {};
      if (typeof rawExisting === 'object' && rawExisting !== null) {
        for (const [k, v] of Object.entries(rawExisting as Record<string, unknown>)) {
          if (isPurgeRecoveryMetaEntry(v)) {
            next[k] = v;
          }
        }
      }
      next[recoveryKey] = { copyNotebookId: entry.copyNotebookId, maxOpByDoc: entry.maxOpByDoc };
      await metaStore.put(next, 'purge.recoveries');
      // The copy is recorded, so its intent (B11-fix ruling 2) has done its job.
      const intents = validRecoveryIntents(await metaStore.get(RECOVERY_INTENTS_KEY));
      if (Object.hasOwn(intents, recoveryKey)) {
        const rest = Object.fromEntries(
          Object.entries(intents).filter(([key]) => key !== recoveryKey),
        );
        await (Object.keys(rest).length === 0
          ? metaStore.delete(RECOVERY_INTENTS_KEY)
          : metaStore.put(rest, RECOVERY_INTENTS_KEY));
      }
    },
    { durability: 'strict' },
  );
}

/** A local purge watermark older than this (by the model clock) goes in the next sweep (ruling 16). */
export const PURGED_DOCS_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Records `docIds` in `meta['purge.purgedDocs']` inside the purge transaction (ADR-0003 §11
 * invariant 11, B1b-fix ruling 16), so the unload-stash recovery drops their pre-purge ops. A doc
 * that already has a watermark keeps the newer `at`.
 */
async function recordPurgedDocsInTx(
  tx: LocalTx<'readwrite'>,
  docIds: readonly DocId[],
  mark: PurgedDocWatermark,
): Promise<void> {
  const metaStore = tx.objectStore('meta');
  const next = parsePurgedDocs(await metaStore.get(PURGED_DOCS_META_KEY));
  for (const docId of docIds) {
    const prev = next[docId];
    if (prev === undefined || compareHlc(mark.at, prev.at) > 0) {
      next[docId] = mark;
    }
  }
  await metaStore.put(next, PURGED_DOCS_META_KEY);
}

async function getNbSummary(
  deps: PurgeDeps,
  index: SweepIndex,
  nbDocId: `nb:${string}`,
  yieldBeforeDecode: boolean,
): Promise<CachedNbSummary> {
  const cached = index.nbSummaries.get(nbDocId);
  if (cached !== undefined) {
    return cached;
  }
  if (yieldBeforeDecode) {
    await yieldPurgeSlice(deps.scheduler);
  }
  const summary = await withReadOnlyDoc(deps.store, deps.docStore, nbDocId, (doc) => {
    const nbAcc = notebookOf(doc, deps.model);
    return {
      pages: nbAcc.pages.list({ includeTrashed: true, includePurged: true }),
      recordings: nbAcc.recordings.list({ includeTrashed: true, includePurged: true }),
    };
  });
  index.nbSummaries.set(nbDocId, summary);
  return summary;
}

async function ensureOrphanPagesByNb(
  deps: PurgeDeps,
  index: SweepIndex,
  yieldBetweenDocs: boolean,
): Promise<Map<string, `pg:${string}`[]>> {
  if (index.orphanPagesByNb !== null) {
    return index.orphanPagesByNb;
  }

  // Key-only scan over `docs` and `ops.byDoc` (`nextunique` + key jump, zero `ops.getAll` or op values).
  const { storedNbDocIds, storedPgDocIds } = await deps.store.tx(
    ['docs', 'ops'],
    'readonly',
    async (tx) => {
      const nbSet = new Set<`nb:${string}`>();
      const pgSet = new Set<`pg:${string}`>();

      let docCursor = await tx.objectStore('docs').openKeyCursor();
      while (docCursor !== null) {
        const key = docCursor.key;
        if (key.startsWith('nb:')) {
          nbSet.add(key as `nb:${string}`);
        } else if (key.startsWith('pg:')) {
          pgSet.add(key as `pg:${string}`);
        }
        docCursor = await docCursor.continue();
      }

      const byDoc = tx.objectStore('ops').index('byDoc');
      let opCursor = await byDoc.openKeyCursor(null, 'nextunique');
      while (opCursor !== null) {
        const rawDocId = opCursor.key[0];
        if (rawDocId.startsWith('nb:')) {
          nbSet.add(rawDocId as `nb:${string}`);
        } else if (rawDocId.startsWith('pg:')) {
          pgSet.add(rawDocId as `pg:${string}`);
        }
        opCursor = await opCursor.continue([rawDocId, Number.MAX_VALUE]);
      }

      return {
        storedNbDocIds: [...nbSet],
        storedPgDocIds: [...pgSet],
      };
    },
  );

  const listedPgDocIds = new Set<`pg:${string}`>();
  for (const nbDocId of storedNbDocIds) {
    try {
      const summary = await getNbSummary(deps, index, nbDocId, yieldBetweenDocs);
      for (const p of summary.pages) {
        listedPgDocIds.add(pageDocId(p.id));
      }
    } catch {
      // Corrupt unrelated notebook doc: leave untouched.
    }
  }

  const orphanMap = new Map<string, `pg:${string}`[]>();
  for (const pgDocId of storedPgDocIds) {
    if (listedPgDocIds.has(pgDocId)) {
      continue;
    }
    if (yieldBetweenDocs) {
      await yieldPurgeSlice(deps.scheduler);
    }
    try {
      const ownerNbId = await withReadOnlyDoc(deps.store, deps.docStore, pgDocId, (pgDoc) => {
        const raw = pgDoc.getMap('meta').get('notebookId');
        return typeof raw === 'string' && raw.length > 0 ? raw : null;
      });
      if (ownerNbId !== null) {
        let arr = orphanMap.get(ownerNbId);
        if (arr === undefined) {
          arr = [];
          orphanMap.set(ownerNbId, arr);
        }
        arr.push(pgDocId);
      }
    } catch {
      // Corrupt unrelated page doc: leave untouched.
    }
  }

  index.orphanPagesByNb = orphanMap;
  return orphanMap;
}

async function collectNotebookOwnedDocIds(
  deps: PurgeDeps,
  notebookId: string,
  index: SweepIndex,
  yieldBetweenDocs: boolean,
): Promise<DocId[]> {
  const nbDocId = notebookDocId(notebookId);
  const result = new Set<DocId>([nbDocId]);

  if (
    deps.docStore.isOpen(nbDocId) ||
    index.nbSummaries.has(nbDocId) ||
    (await docHasStoredData(deps.store, nbDocId))
  ) {
    const summary = await getNbSummary(deps, index, nbDocId, yieldBetweenDocs);
    for (const p of summary.pages) {
      result.add(pageDocId(p.id));
    }
  }

  const orphanMap = await ensureOrphanPagesByNb(deps, index, yieldBetweenDocs);
  const orphans = orphanMap.get(notebookId);
  if (orphans !== undefined) {
    for (const pgDocId of orphans) {
      result.add(pgDocId);
    }
  }

  return [...result];
}

function scheduleBackgroundBlobGc(deps: PurgeDeps): void {
  if (deps.scheduler === undefined) {
    return;
  }
  void runBlobGc({
    store: deps.store,
    docs: deps.docStore,
    scheduler: deps.scheduler,
    clock: deps.model.clock,
    ...(deps.canCollect !== undefined ? { canCollect: deps.canCollect } : {}),
  }).catch(() => {
    /* background GC failure never aborts purge */
  });
}

async function purgeLocalInternal(
  deps: PurgeDeps,
  target: PurgeTarget,
  sweepIndex: SweepIndex,
  expectedMaxOpByDoc?: ReadonlyMap<string, number>,
  knownOwnedDocIds?: readonly DocId[],
): Promise<void> {
  const { store, docStore, model } = deps;

  if (target.kind === 'notebook') {
    const { entryDeletedAt, entryPurgedAt } = await withReadOnlyDoc(
      store,
      docStore,
      'lib',
      (libDoc) => {
        const libAcc = libraryOf(libDoc, model);
        const nbEntry = libAcc.notebooks.get(target.notebookId);
        if (nbEntry === null || !isPurgeValid(nbEntry) || !isHlc(nbEntry.purgedAt)) {
          throw new PurgeInvalidError(target.notebookId);
        }
        return {
          entryDeletedAt: nbEntry.deletedAt,
          entryPurgedAt: nbEntry.purgedAt,
        };
      },
    );

    const docIds =
      knownOwnedDocIds ??
      (await collectNotebookOwnedDocIds(deps, target.notebookId, sweepIndex, false));
    for (const id of docIds) {
      if (docStore.isOpen(id)) {
        throw new DocInUseError(id);
      }
    }

    const baselineMaxOp = expectedMaxOpByDoc ?? (await snapshotNewestOpKeys(store, docIds));

    await store.tx(
      ['docs', 'ops', 'sync', 'meta'],
      'readwrite',
      async (tx) => {
        for (const docId of docIds) {
          if (docStore.isOpen(docId)) {
            throw new DocInUseError(docId);
          }
          const expectedOp = baselineMaxOp.get(docId) ?? 0;
          const currentOp = await readDocWatermarkForCheckInTx(tx, docId, expectedOp);
          if (currentOp > expectedOp) {
            throw new DocInUseError(docId);
          }
        }

        const byDoc = tx.objectStore('ops').index('byDoc');
        await raiseMetaHlcInTx(tx, entryDeletedAt);
        await raiseMetaHlcInTx(tx, entryPurgedAt);
        for (const docId of docIds) {
          const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
          let cursor = await byDoc.openCursor(range);
          while (cursor !== null) {
            if (isHlc(cursor.value.at)) {
              await raiseMetaHlcInTx(tx, cursor.value.at);
            }
            cursor = await cursor.continue();
          }
        }
        // Ruling 16: the `nb:` doc and every owned doc, at the notebook marker's `purgedAt`.
        await recordPurgedDocsInTx(tx, docIds, {
          at: entryPurgedAt,
          notebookId: target.notebookId,
        });
        await deleteOpsAndDocsInTx(tx, {
          reason: 'purge',
          docIds,
          validMarkerVerified: true,
        });
      },
      { durability: 'strict' },
    );

    // B11v fix round 1: a purged notebook keeps no local versions (V4). After the commit, so the purge never fails
    // on it; a delete that fails is retried by the boot prune, and blob GC ignores a purged notebook's rows meanwhile.
    await deleteNotebookVersions(store, target.notebookId).catch(() => undefined);
    scheduleBackgroundBlobGc(deps);
    return;
  }

  if (target.kind === 'page') {
    const nbDocId = notebookDocId(target.notebookId);
    const { pageDeletedAt, pagePurgedAt } = await withReadOnlyDoc(
      store,
      docStore,
      nbDocId,
      (nbDoc) => {
        const nbAcc = notebookOf(nbDoc, model);
        const pageEntry = nbAcc.pages.get(target.pageId);
        if (pageEntry === null || !isPurgeValid(pageEntry) || !isHlc(pageEntry.purgedAt)) {
          throw new PurgeInvalidError(target.pageId);
        }
        return {
          pageDeletedAt: pageEntry.deletedAt,
          pagePurgedAt: pageEntry.purgedAt,
        };
      },
    );

    const pgId = pageDocId(target.pageId);
    if (docStore.isOpen(pgId)) {
      throw new DocInUseError(pgId);
    }

    const baselineMaxOp = expectedMaxOpByDoc ?? (await snapshotNewestOpKeys(store, [pgId]));

    await store.tx(
      ['docs', 'ops', 'sync', 'meta'],
      'readwrite',
      async (tx) => {
        if (docStore.isOpen(pgId)) {
          throw new DocInUseError(pgId);
        }
        const expectedOp = baselineMaxOp.get(pgId) ?? 0;
        const currentOp = await readDocWatermarkForCheckInTx(tx, pgId, expectedOp);
        if (currentOp > expectedOp) {
          throw new DocInUseError(pgId);
        }

        await raiseMetaHlcInTx(tx, pageDeletedAt);
        await raiseMetaHlcInTx(tx, pagePurgedAt);
        const range = IDBKeyRange.bound([pgId, 0], [pgId, Number.MAX_SAFE_INTEGER]);
        let cursor = await tx.objectStore('ops').index('byDoc').openCursor(range);
        while (cursor !== null) {
          if (isHlc(cursor.value.at)) {
            await raiseMetaHlcInTx(tx, cursor.value.at);
          }
          cursor = await cursor.continue();
        }
        // Ruling 16: the page doc, at the page marker's `purgedAt`.
        await recordPurgedDocsInTx(tx, [pgId], {
          at: pagePurgedAt,
          notebookId: target.notebookId,
          pageId: target.pageId,
        });
        await deleteOpsAndDocsInTx(tx, {
          reason: 'purge',
          docIds: [pgId],
          validMarkerVerified: true,
        });
      },
      { durability: 'strict' },
    );

    scheduleBackgroundBlobGc(deps);
    return;
  }

  // `recording`: owns no Yjs docs; validates marker and schedules GC so segment blobs release.
  const nbDocId = notebookDocId(target.notebookId);
  await withReadOnlyDoc(store, docStore, nbDocId, (nbDoc) => {
    const nbAcc = notebookOf(nbDoc, model);
    const recEntry = nbAcc.recordings.get(target.recordingId);
    if (recEntry === null || !isPurgeValid(recEntry)) {
      throw new PurgeInvalidError(target.recordingId);
    }
  });

  scheduleBackgroundBlobGc(deps);
}

/**
 * Deletes local `docs`, `ops`, and `sync` records for a validly purged target in ONE `strict`
 * transaction, verifies no target doc gained ops since validation (`DocInUseError`), raises
 * `meta.hlc`, keeps the tombstone entry, and schedules blob GC (B2 §7, D8, B2-fix Rulings 3 & 6).
 */
export async function purgeLocal(deps: PurgeDeps, target: PurgeTarget): Promise<void> {
  await purgeLocalInternal(deps, target, createSweepIndex());
}

interface PageIdPair {
  readonly oldPageId: string;
  readonly newPageId: string;
}

/**
 * The page half of the id rewrite shared by `copyNotebookWithNewIds` and `copyNotebookFromScratch` (B11v V5):
 * writes `pg:<newPageId>` with the source page's `meta` (re-keyed), `strokes` and `items` cloned.
 */
async function writeCopiedPageDoc(
  docStore: DocStore,
  srcPage: Y.Doc,
  newPageId: string,
  newNotebookId: string,
  origin: WriteOrigin,
): Promise<void> {
  const newPgDocId = pageDocId(newPageId);
  const newPgDoc = await docStore.open(newPgDocId);
  try {
    newPgDoc.transact(() => {
      const srcMeta = srcPage.getMap<unknown>('meta');
      const dstMeta = newPgDoc.getMap<unknown>('meta');
      srcMeta.forEach((val, key) => {
        dstMeta.set(key, deepCloneYValue(val));
      });
      dstMeta.set('pageId', newPageId);
      dstMeta.set('notebookId', newNotebookId);

      const srcStrokes = srcPage.getMap<unknown>('strokes');
      const dstStrokes = newPgDoc.getMap<unknown>('strokes');
      srcStrokes.forEach((val, strokeId) => {
        dstStrokes.set(strokeId, deepCloneYValue(val));
      });

      const srcItems = srcPage.getMap<unknown>('items');
      const dstItems = newPgDoc.getMap<unknown>('items');
      srcItems.forEach((val, itemId) => {
        dstItems.set(itemId, deepCloneYValue(val));
      });
    }, origin);
  } finally {
    docStore.release(newPgDocId);
  }
}

/**
 * The notebook half of the shared id rewrite (B11v V5): writes `nb:<newNotebookId>` with the source `meta`
 * (re-keyed), the listed pages under their new ids, every recording not validly purged under its own
 * `recordingId` (ADR-0003 §10, A4 F15) and the asset registry without `unrefAt`.
 */
async function writeCopiedNotebookDoc(
  docStore: DocStore,
  srcNb: Y.Doc,
  newNotebookId: string,
  pageIdPairs: readonly PageIdPair[],
  model: ModelContext,
  options: {
    readonly clearPageTrash: boolean;
    /** Old page ids whose trash and purge markers the copy clears even when `clearPageTrash` is off. */
    readonly clearTrashOf?: ReadonlySet<string>;
    readonly origin: WriteOrigin;
  },
): Promise<void> {
  const newNbDocId = notebookDocId(newNotebookId);
  const newNbDoc = await docStore.open(newNbDocId);
  try {
    const missingFromSrc: string[] = [];
    newNbDoc.transact(() => {
      const srcMeta = srcNb.getMap<unknown>('meta');
      const dstMeta = newNbDoc.getMap<unknown>('meta');
      srcMeta.forEach((val, key) => {
        dstMeta.set(key, deepCloneYValue(val));
      });
      dstMeta.set('notebookId', newNotebookId);
      if (!dstMeta.has('schema')) {
        dstMeta.set('schema', 1);
      }

      const srcPages = srcNb.getMap<unknown>('pages');
      const dstPages = newNbDoc.getMap<unknown>('pages');
      for (const { oldPageId, newPageId } of pageIdPairs) {
        const rawPage = srcPages.get(oldPageId);
        if (rawPage instanceof Y.Map) {
          const clonedPage = deepCloneYValue(rawPage) as Y.Map<unknown>;
          dstPages.set(newPageId, clonedPage);
          if (options.clearPageTrash || options.clearTrashOf?.has(oldPageId) === true) {
            // Recovering specific purged/trashed pages, or a purged page whose own work a notebook copy
            // keeps (ruling 3), into a live notebook: clear trash/purge markers.
            clonedPage.delete('deletedAt');
            clonedPage.delete('purgedAt');
            clonedPage.delete('purgeOf');
          }
        } else {
          missingFromSrc.push(newPageId);
        }
      }

      // ADR-0003 §10 (A4 F15): keep `recordingId` keys intact so 12-byte stroke audio refs stay valid!
      const srcRecordings = srcNb.getMap<unknown>('recordings');
      const dstRecordings = newNbDoc.getMap<unknown>('recordings');
      srcRecordings.forEach((val, recId) => {
        if (val instanceof Y.Map) {
          const recMap = val as Y.Map<unknown>;
          const deletedAt = recMap.get('deletedAt');
          const purgedAt = recMap.get('purgedAt');
          const purgeOf = recMap.get('purgeOf');
          const validPurge = isPurgeValid({
            deletedAt: isHlc(deletedAt) ? deletedAt : undefined,
            purgedAt: isHlc(purgedAt) ? purgedAt : undefined,
            purgeOf: isHlc(purgeOf) ? purgeOf : undefined,
          });
          if (!validPurge) {
            dstRecordings.set(recId, deepCloneYValue(val));
          }
        } else {
          dstRecordings.set(recId, deepCloneYValue(val));
        }
      });

      const srcAssets = srcNb.getMap<unknown>('assets');
      const dstAssets = newNbDoc.getMap<unknown>('assets');
      srcAssets.forEach((val, sha) => {
        const clonedAsset = deepCloneYValue(val);
        dstAssets.set(sha, clonedAsset);
        if (clonedAsset instanceof Y.Map && clonedAsset.has('unrefAt')) {
          clonedAsset.delete('unrefAt');
        }
      });
    }, options.origin);
    if (missingFromSrc.length > 0) {
      const dstNbAcc = notebookOf(newNbDoc, model);
      for (const newPageId of missingFromSrc) {
        dstNbAcc.pages.create({ id: newPageId }, options.origin);
      }
    }
  } finally {
    docStore.release(newNbDocId);
  }
}

async function copyNotebookWithNewIdsInternal(
  deps: PurgeDeps,
  sourceId: string,
  options: CopyNotebookOptions,
  targetWatermarkDocIds?: readonly DocId[],
  resume: RecoveryCopyResume = {},
): Promise<{
  readonly result: CopyNotebookResult;
  readonly coveredMaxOpByDoc: Map<string, number>;
}> {
  const { store, docStore, model } = deps;
  const origin: WriteOrigin = options.origin ?? SYSTEM_ORIGIN;

  const { sourceLibEntries, hasSourceLibEntries, sourceFolderId } = await withReadOnlyDoc(
    store,
    docStore,
    'lib',
    (libScratch) => {
      const entries: [string, unknown][] = [];
      let hasEntries = false;
      let folderId: string | null = null;
      const rawLibEntry = libScratch.getMap<unknown>('notebooks').get(sourceId);
      if (rawLibEntry instanceof Y.Map) {
        const typedRawLib = rawLibEntry as Y.Map<unknown>;
        hasEntries = true;
        typedRawLib.forEach((val, key) => {
          entries.push([key, deepCloneYValue(val)]);
        });
        const folderVal = typedRawLib.get('folder');
        if (typeof folderVal === 'string') {
          const libAcc = libraryOf(libScratch, model);
          const folderEntry = libAcc.folders.get(folderVal);
          if (
            folderEntry !== null &&
            !isPurgeValid(folderEntry) &&
            folderEntry.deletedAt === undefined
          ) {
            folderId = folderVal;
          }
        }
      }
      return {
        sourceLibEntries: entries,
        hasSourceLibEntries: hasEntries,
        sourceFolderId: folderId,
      };
    },
  );

  const sourceNbDocId = notebookDocId(sourceId);
  // An interrupted earlier attempt's ids are reused, so a re-run rewrites the same docs (ruling 2).
  const { reuse, forDeletedAt } = resume;
  const newNotebookId = reuse?.copyNotebookId ?? model.ids.newId();
  const reusedPageId = (oldPageId: string): string | undefined =>
    reuse !== undefined && Object.hasOwn(reuse.pageIds, oldPageId)
      ? reuse.pageIds[oldPageId]
      : undefined;
  const pageIdPairs: PageIdPair[] = [];

  // Record newest op keys BEFORE reading source content so any concurrent sibling-tab write
  // during or after the copy is detected by `purgeLocal` and triggers a fresh copy on retry (Ruling 6).
  let coveredMaxOpByDoc = new Map<string, number>();
  if (options.recoveredFrom !== undefined && targetWatermarkDocIds !== undefined) {
    coveredMaxOpByDoc = await snapshotNewestOpKeys(store, targetWatermarkDocIds);
  }

  // Decode source `nb:` once into a local scratch doc so we can copy its maps and iterate pages cleanly.
  const sourceNbScratch = new Y.Doc({ guid: sourceNbDocId, gc: true });
  await withReadOnlyDoc(store, docStore, sourceNbDocId, (srcDoc) => {
    Y.applyUpdateV2(sourceNbScratch, Y.encodeStateAsUpdateV2(srcDoc), LOAD_ORIGIN);
  });

  try {
    const sourceNbAcc = notebookOf(sourceNbScratch, model);
    const sourcePagesMap = sourceNbScratch.getMap<unknown>('pages');
    const explicitFilter = options.pageIds !== undefined ? new Set(options.pageIds) : null;
    const keepPurged = resume.keepPurgedPageIds ?? new Set<string>();
    // Validly purged pages this notebook-level copy restores as visible pages (ruling 3).
    const restoredPurged = new Set<string>();

    const orderedPages = sourceNbAcc.pages.list({
      includeTrashed: true,
      includePurged: explicitFilter !== null || keepPurged.size > 0,
    });

    for (const p of orderedPages) {
      if (explicitFilter !== null) {
        if (!explicitFilter.has(p.id)) {
          continue;
        }
      } else if (isPurgeValid(p)) {
        if (!keepPurged.has(p.id)) {
          continue;
        }
        restoredPurged.add(p.id);
      }
      if (sourcePagesMap.get(p.id) instanceof Y.Map) {
        pageIdPairs.push({
          oldPageId: p.id,
          newPageId: reusedPageId(p.id) ?? model.ids.newId(),
        });
      }
    }

    // Every notebook recovery copy, in a normal sweep or in Repair, also takes the source's true orphans: the
    // `pg:` ids in its watermark set that the source does not list at all, which came from the orphan index
    // (Q3 fix round 1, Q3-F4 ruling, amending ruling 2). They get fresh entries with no trash or purge marker.
    if (explicitFilter === null && targetWatermarkDocIds !== undefined) {
      const seenPageIds = new Set(pageIdPairs.map((p) => p.oldPageId));
      for (const docId of targetWatermarkDocIds) {
        if (!docId.startsWith('pg:')) {
          continue;
        }
        const oldPageId = docId.slice(3);
        // True orphans only: a page the source lists, live, trashed or purged, is the loop above's to keep or
        // leave out, so a validly purged page is never paired here.
        if (oldPageId.length > 0 && !seenPageIds.has(oldPageId) && !sourcePagesMap.has(oldPageId)) {
          seenPageIds.add(oldPageId);
          pageIdPairs.push({
            oldPageId,
            newPageId: reusedPageId(oldPageId) ?? model.ids.newId(),
          });
        }
      }
    }

    if (options.recoveredFrom !== undefined && targetWatermarkDocIds === undefined) {
      const inferredIds: DocId[] =
        explicitFilter !== null
          ? pageIdPairs.map((p) => pageDocId(p.oldPageId))
          : [sourceNbDocId, ...pageIdPairs.map((p) => pageDocId(p.oldPageId))];
      coveredMaxOpByDoc = await snapshotNewestOpKeys(store, inferredIds);
    }

    if (options.recoveredFrom !== undefined) {
      // Before any doc is written: a crash from here on re-runs into the same ids (ruling 2).
      await writeRecoveryIntent(store, options.recoveredFrom, {
        copyNotebookId: newNotebookId,
        pageIds: Object.fromEntries(pageIdPairs.map((p) => [p.oldPageId, p.newPageId])),
        maxOpByDoc: Object.fromEntries(coveredMaxOpByDoc),
        ...(forDeletedAt !== undefined ? { forDeletedAt } : {}),
      });
    }

    // Step 1: write all copied `pg:<newPageId>` docs FIRST.
    for (const { oldPageId, newPageId } of pageIdPairs) {
      const oldPgDocId = pageDocId(oldPageId);
      const hasPageDoc = docStore.isOpen(oldPgDocId) || (await docHasStoredData(store, oldPgDocId));
      if (!hasPageDoc) {
        continue;
      }

      const oldPgScratch = new Y.Doc({ guid: oldPgDocId, gc: true });
      await withReadOnlyDoc(store, docStore, oldPgDocId, (srcPg) => {
        Y.applyUpdateV2(oldPgScratch, Y.encodeStateAsUpdateV2(srcPg), LOAD_ORIGIN);
      });
      try {
        await writeCopiedPageDoc(docStore, oldPgScratch, newPageId, newNotebookId, origin);
      } finally {
        oldPgScratch.destroy();
      }
    }

    // Step 2: write `nb:<newNotebookId>` SECOND (re-keying pages, keeping `recordingId`s and unknown fields).
    await writeCopiedNotebookDoc(docStore, sourceNbScratch, newNotebookId, pageIdPairs, model, {
      clearPageTrash: explicitFilter !== null,
      clearTrashOf: restoredPurged,
      origin,
    });
  } finally {
    sourceNbScratch.destroy();
  }

  // Ensure all `pg:` and `nb:` ops are durably committed BEFORE writing the `lib` entry!
  await docStore.flush();

  // Step 3: write the `lib` entry LAST.
  const libDoc = await docStore.open('lib');
  try {
    const libAcc = libraryOf(libDoc, model);
    const activePageCount = pageIdPairs.length;

    libAcc.notebooks.create(
      {
        id: newNotebookId,
        title: options.title,
        folder: sourceFolderId,
        pageCount: activePageCount,
        ...(options.recoveredFrom !== undefined ? { recoveredFrom: options.recoveredFrom } : {}),
      },
      origin,
    );

    if (hasSourceLibEntries) {
      const KNOWN_SKIP = new Set<string>([
        'title',
        'folder',
        'order',
        'createdAt',
        'pageCount',
        'modified',
        'deletedAt',
        'purgedAt',
        'purgeOf',
        'recoveredFrom',
      ]);
      libDoc.transact(() => {
        const createdRaw = libDoc.getMap<unknown>('notebooks').get(newNotebookId);
        if (createdRaw instanceof Y.Map) {
          const dstMap = createdRaw as Y.Map<unknown>;
          for (const [key, val] of sourceLibEntries) {
            if (!KNOWN_SKIP.has(key)) {
              dstMap.set(key, val);
            }
          }
        }
      }, origin);
    }
  } finally {
    docStore.release('lib');
  }

  await docStore.flush();

  if (options.recoveredFrom !== undefined) {
    const maxOpRecord: Record<string, number> = {};
    for (const [docId, maxOp] of coveredMaxOpByDoc) {
      maxOpRecord[docId] = maxOp;
    }
    await writePurgeRecoveryEntry(store, options.recoveredFrom, {
      copyNotebookId: newNotebookId,
      maxOpByDoc: maxOpRecord,
    });
  }

  return {
    result: {
      notebookId: newNotebookId,
      pageIds: pageIdPairs.map((p) => p.newPageId),
    },
    coveredMaxOpByDoc,
  };
}

/**
 * Copies a notebook (or a subset of its pages) under fresh `notebookId` and `pageId`s through
 * `DocStore`, keeping `recordingId` keys, stroke bytes, and unknown fields, and writing the
 * `lib` entry **last** so a crash never leaves a `recoveredFrom` pointing at a partial copy (B2 §7).
 */
export async function copyNotebookWithNewIds(
  deps: PurgeDeps,
  sourceId: string,
  options: CopyNotebookOptions,
): Promise<CopyNotebookResult> {
  const { result } = await copyNotebookWithNewIdsInternal(deps, sourceId, options);
  return result;
}

// B11v: copy from decoded docs (V5).

/**
 * Where `copyNotebookFromScratch` reads each page doc (`undefined` = a blank page): a map of decoded docs, or a lazy
 * source that decodes one page at a time so a large notebook is never held in memory at once (backup import). The
 * copy has finished with a returned doc (its page doc is written) before it asks for the next one.
 */
export interface ScratchPageSource {
  get(pageId: string): Y.Doc | undefined | Promise<Y.Doc | undefined>;
}

/** Decoded source docs: the `nb:` doc and the page docs it lists, keyed by page id (a blank page has none). */
export interface ScratchNotebookSource {
  readonly nb: Y.Doc;
  readonly pages: ScratchPageSource;
}

export interface CopyNotebookFromScratchOptions {
  readonly title: string;
  /** The copy's folder exactly as given (`null` = the root); the caller checks that it is live. */
  readonly folder: string | null;
  /** Defaults to `LOCAL_ORIGIN`: restore and import are user actions. */
  readonly origin?: WriteOrigin;
  /** Puts the copy straight into Trash with `deletedAt` = now, in the same `lib` transaction (V13). */
  readonly trashed?: boolean;
  readonly tags?: readonly string[];
  readonly starred?: boolean;
  readonly cover?: unknown;
}

/**
 * Copies decoded docs under a fresh `notebookId` and fresh `pageId`s (B11v V5): every page the `nb:` doc lists
 * and does not validly purge (trashed pages included) gets a new id; page docs are written first, the `nb:` doc
 * second (recording ids kept, asset registry without `unrefAt`), and the `lib` entry last, after a flush, so an
 * interrupted copy never shows a half-written notebook. The source docs are only read.
 */
export async function copyNotebookFromScratch(
  deps: PurgeDeps,
  source: ScratchNotebookSource,
  options: CopyNotebookFromScratchOptions,
): Promise<CopyNotebookResult> {
  const { docStore, model, scheduler } = deps;
  const origin: WriteOrigin = options.origin ?? LOCAL_ORIGIN;
  const newNotebookId = model.ids.newId();
  const srcPagesMap = source.nb.getMap<unknown>('pages');
  const pageIdPairs: PageIdPair[] = [];
  for (const page of notebookOf(source.nb, model).pages.list({ includeTrashed: true })) {
    if (!isPurgeValid(page) && srcPagesMap.get(page.id) instanceof Y.Map) {
      pageIdPairs.push({ oldPageId: page.id, newPageId: model.ids.newId() });
    }
  }

  for (const { oldPageId, newPageId } of pageIdPairs) {
    const srcPage = await source.pages.get(oldPageId);
    if (srcPage === undefined) {
      continue;
    }
    if (scheduler !== undefined) {
      await scheduler.enqueue({
        lane: 'compaction',
        label: 'copy.fromScratch',
        run(): boolean {
          return false;
        },
      });
    }
    await writeCopiedPageDoc(docStore, srcPage, newPageId, newNotebookId, origin);
  }
  await writeCopiedNotebookDoc(docStore, source.nb, newNotebookId, pageIdPairs, model, {
    clearPageTrash: false,
    origin,
  });

  // Every `pg:` and `nb:` op is durably committed BEFORE the `lib` entry exists.
  await docStore.flush();

  const libDoc = await docStore.open('lib');
  try {
    const libAcc = libraryOf(libDoc, model);
    libDoc.transact(() => {
      libAcc.notebooks.create(
        {
          id: newNotebookId,
          title: options.title,
          folder: options.folder,
          pageCount: pageIdPairs.length,
          ...(options.tags !== undefined ? { tags: options.tags } : {}),
          ...(options.starred !== undefined ? { starred: options.starred } : {}),
          ...(options.cover !== undefined ? { cover: options.cover } : {}),
        },
        origin,
      );
      if (options.trashed === true) {
        libAcc.notebooks.trash(newNotebookId, origin);
      }
    }, origin);
  } finally {
    docStore.release('lib');
  }
  await docStore.flush();

  return { notebookId: newNotebookId, pageIds: pageIdPairs.map((p) => p.newPageId) };
}

// End B11v.

async function hasUnuploadedOrLaterLocalChanges(
  store: LocalStore,
  docStore: DocStore,
  docIds: readonly DocId[],
  deletedAt: HlcTimestamp,
): Promise<boolean> {
  const hasUnuploaded = await store.tx(['ops', 'sync'], 'readonly', async (tx) => {
    const syncStore = tx.objectStore('sync');
    const byDoc = tx.objectStore('ops').index('byDoc');

    for (const docId of docIds) {
      const syncRec = await syncStore.get(docId);
      const uploadedOpId = syncRec?.uploadedOpId ?? 0;
      const compactedLocalThrough = syncRec?.compactedLocalThrough ?? 0;
      if (compactedLocalThrough > uploadedOpId) {
        return true;
      }
      const range = IDBKeyRange.bound([docId, uploadedOpId + 1], [docId, Number.MAX_SAFE_INTEGER]);
      let cursor = await byDoc.openCursor(range);
      while (cursor !== null) {
        if (cursor.value.local) {
          return true;
        }
        cursor = await cursor.continue();
      }
    }
    return false;
  });

  if (hasUnuploaded) {
    return true;
  }

  for (const docId of docIds) {
    const lastAt = await docStore.lastLocalAt(docId);
    if (lastAt !== null && compareHlc(lastAt, deletedAt) > 0) {
      return true;
    }
  }

  return false;
}

/**
 * Q3 fix round 1, ruling 3 (D8; review issue 3, finding Q3-F3): the validly purged pages of a swept notebook
 * whose own `pg:` doc holds work this device must keep, judged against the page's own purge marker, as the
 * page path judges them: unuploaded ops, or a `lastLocalAt` later than the page's `deletedAt`. Reads only the
 * notebook summary the sweep already decoded and, per purged page with a stored doc, its sync record and ops.
 */
async function purgedPagesWithLocalWork(
  deps: PurgeDeps,
  sweepIndex: SweepIndex,
  nbDocId: `nb:${string}`,
  docIds: readonly DocId[],
): Promise<Set<string>> {
  const keep = new Set<string>();
  if (!sweepIndex.nbSummaries.has(nbDocId) && !(await docHasStoredData(deps.store, nbDocId))) {
    return keep;
  }
  const owned = new Set<string>(docIds);
  const { pages } = await getNbSummary(deps, sweepIndex, nbDocId, true);
  for (const page of pages) {
    if (!isPurgeValid(page) || page.deletedAt === undefined) {
      continue;
    }
    const pgDocId = pageDocId(page.id);
    if (!owned.has(pgDocId) || !(await docHasStoredData(deps.store, pgDocId))) {
      continue;
    }
    if (
      await hasUnuploadedOrLaterLocalChanges(deps.store, deps.docStore, [pgDocId], page.deletedAt)
    ) {
      keep.add(page.id);
    }
  }
  return keep;
}

function hasNewerOpsThanRecovery(
  currentMaxOpByDoc: ReadonlyMap<string, number>,
  recoveryMeta: PurgeRecoveryMetaEntry,
): boolean {
  for (const [docId, currentMax] of currentMaxOpByDoc) {
    const recordedMax = recoveryMeta.maxOpByDoc[docId] ?? 0;
    if (currentMax > recordedMax) {
      return true;
    }
  }
  return false;
}

function sameWatermark(a: PurgedDocWatermark, b: PurgedDocWatermark): boolean {
  return compareHlc(a.at, b.at) === 0 && a.notebookId === b.notebookId && a.pageId === b.pageId;
}

/**
 * Prunes `meta['purge.purgedDocs']` (ruling 16): an entry goes when its `at` is more than 30 days old
 * by the model clock, or when its notebook's (for a page purge, its page's) purge marker is no
 * longer valid. A valid marker only stops being valid by going void (a restore changes `deletedAt`);
 * a void marker may then be cleared, and either way the purge no longer holds. An entry whose
 * marker cannot be read stays until it is old enough. Runs before the sweep purges anything and
 * removes an entry only while it is unchanged; a failure keeps the record for the next sweep.
 */
async function prunePurgedDocWatermarks(
  deps: PurgeDeps,
  allNotebooks: readonly NotebookEntry[],
  sweepIndex: SweepIndex,
): Promise<void> {
  const { store, docStore, model } = deps;
  try {
    const record = parsePurgedDocs(
      await store.tx(['meta'], 'readonly', async (tx) =>
        tx.objectStore('meta').get(PURGED_DOCS_META_KEY),
      ),
    );
    const nowMs = model.clock.now();
    const notebooks = new Map(allNotebooks.map((nb) => [nb.id, nb]));
    const prune = new Map<string, PurgedDocWatermark>();
    for (const [docId, mark] of Object.entries(record)) {
      if (mark === undefined) {
        continue;
      }
      if (nowMs - mark.at.ms > PURGED_DOCS_RETENTION_MS) {
        prune.set(docId, mark);
        continue;
      }
      if (mark.pageId === undefined) {
        const nbEntry = notebooks.get(mark.notebookId);
        if (nbEntry !== undefined && !isPurgeValid(nbEntry)) {
          prune.set(docId, mark);
        }
        continue;
      }
      const nbDocId = notebookDocId(mark.notebookId);
      try {
        const hasNbData =
          docStore.isOpen(nbDocId) ||
          sweepIndex.nbSummaries.has(nbDocId) ||
          (await docHasStoredData(store, nbDocId));
        if (!hasNbData) {
          continue;
        }
        const { pages } = await getNbSummary(deps, sweepIndex, nbDocId, true);
        const pageEntry = pages.find((p) => p.id === mark.pageId);
        if (pageEntry !== undefined && !isPurgeValid(pageEntry)) {
          prune.set(docId, mark);
        }
      } catch {
        // An unreadable notebook doc: the entry stays until it is old enough.
      }
    }
    if (prune.size === 0) {
      return;
    }
    await store.tx(
      ['meta'],
      'readwrite',
      async (tx) => {
        const metaStore = tx.objectStore('meta');
        const current = parsePurgedDocs(await metaStore.get(PURGED_DOCS_META_KEY));
        const next: Partial<Record<DocId, PurgedDocWatermark>> = {};
        let removed = false;
        for (const [docId, mark] of Object.entries(current)) {
          if (mark === undefined || !isDocId(docId)) {
            continue;
          }
          const stale = prune.get(docId);
          if (stale !== undefined && sameWatermark(stale, mark)) {
            removed = true;
            continue;
          }
          next[docId] = mark;
        }
        if (!removed) {
          return;
        }
        if (Object.keys(next).length === 0) {
          await metaStore.delete(PURGED_DOCS_META_KEY);
        } else {
          await metaStore.put(next, PURGED_DOCS_META_KEY);
        }
      },
      { durability: 'strict' },
    );
  } catch {
    // Housekeeping only: an entry that stays is pruned by a later sweep.
  }
}

/**
 * Idempotent remote-purge reconciliation sweep (ARCHITECTURE §7.6, ADR-0004 §7.9 & §10, B2 §7,
 * B2-fix Rulings 3 & 6).
 * - Runs in the `compaction` lane when `deps.scheduler` is given, yielding between docs (or macrotasks without scheduler).
 * - Checks key-only `nb:<id>` stored data first so already-purged tombstones do 0 decodes and 0 op scans.
 * - Builds the orphan page index at most once per sweep, decoding each stored `nb:` doc at most once and only unlisted `pg:` docs.
 * - Guards against sibling-tab write races via `byDoc` op-key watermarks and `meta['purge.recoveries']`.
 * - The recovery dedupe is device-local (B11-fix ruling 2): only this device's `purge.recoveries`
 *   record can make its copy unnecessary, and a pre-copy intent (`purge.recoveryIntents`) makes a
 *   re-run after a crash finish the same copy instead of making a second one.
 */
export async function reconcilePurges(
  deps: PurgeDeps,
  options: ReconcilePurgesOptions,
): Promise<ReconcilePurgesResult> {
  const { store, docStore, model } = deps;
  const purged: string[] = [];
  const recovered: string[] = [];
  const voidMarkers: ReconciledVoidMarker[] = [];
  const skippedInUse: string[] = [];

  const hasLib = docStore.isOpen('lib') || (await docHasStoredData(store, 'lib'));
  if (!hasLib) {
    return { purged, recovered, voidMarkers, skippedInUse };
  }

  await yieldPurgeSlice(deps.scheduler);

  const { allNotebooks, allFolders } = await withReadOnlyDoc(store, docStore, 'lib', (libDoc) => {
    const libAcc = libraryOf(libDoc, model);
    return {
      allNotebooks: libAcc.notebooks.list({ includeTrashed: true, includePurged: true }),
      allFolders: libAcc.folders.list({ includeTrashed: true, includePurged: true }),
    };
  });

  for (const folder of allFolders) {
    if (isVoidMarker(folder)) {
      voidMarkers.push({ kind: 'folder', folderId: folder.id });
    }
  }

  const sweepIndex = createSweepIndex();
  // Ruling 16: before this sweep's own purges, which write fresh watermarks.
  await prunePurgedDocWatermarks(deps, allNotebooks, sweepIndex);
  let cachedRecoveryMap: PurgeRecoveryMetaMap | null = null;
  const getRecoveryMeta = async (key: string): Promise<PurgeRecoveryMetaEntry | undefined> => {
    cachedRecoveryMap ??= await readPurgeRecoveryMap(store);
    return Object.hasOwn(cachedRecoveryMap, key) ? cachedRecoveryMap[key] : undefined;
  };

  /**
   * Finishes a copy a crash interrupted (B11-fix ruling 2): when the intent's `lib` entry exists the
   * copy is complete, so only its recovery record is written; otherwise the intent is returned and
   * the next copy reuses its ids.
   */
  const settleRecoveryIntent = async (key: string): Promise<PurgeRecoveryIntent | undefined> => {
    const intent = await readRecoveryIntent(store, key);
    if (intent === undefined) {
      return undefined;
    }
    const copied = await withReadOnlyDoc(
      store,
      docStore,
      'lib',
      (libDoc) => libDoc.getMap<unknown>('notebooks').get(intent.copyNotebookId) instanceof Y.Map,
    );
    if (!copied) {
      return intent;
    }
    await writePurgeRecoveryEntry(store, key, intent);
    cachedRecoveryMap = null;
    recovered.push(intent.copyNotebookId);
    return undefined;
  };

  for (const nbEntry of allNotebooks) {
    if (isVoidMarker(nbEntry)) {
      voidMarkers.push({ kind: 'notebook', notebookId: nbEntry.id });
      continue;
    }

    const nbDocId = notebookDocId(nbEntry.id);

    if (isPurgeValid(nbEntry)) {
      // Ruling 3: key-only check on `nb:<id>` first; if gone and not open, skip immediately with 0 decodes!
      if (docStore.isOpen(nbDocId)) {
        skippedInUse.push(nbEntry.id);
        continue;
      }
      if (!(await docHasStoredData(store, nbDocId))) {
        if (!options.scanOrphanPages) {
          continue;
        }
        const orphanMap = await ensureOrphanPagesByNb(deps, sweepIndex, true);
        const orphans = orphanMap.get(nbEntry.id);
        if (orphans === undefined || orphans.length === 0) {
          continue;
        }
      }

      const docIds = await collectNotebookOwnedDocIds(deps, nbEntry.id, sweepIndex, true);
      if (docIds.some((d) => docStore.isOpen(d))) {
        skippedInUse.push(nbEntry.id);
        continue;
      }

      const deletedAt = nbEntry.deletedAt;
      if (deletedAt === undefined) {
        continue;
      }

      const preWatermarks = await snapshotNewestOpKeys(store, docIds);
      // Ruling 3 (D8): a validly purged page's own work is judged against its own marker, and makes a copy
      // even when it is older than the notebook's marker.
      const keepPurgedPageIds = await purgedPagesWithLocalWork(deps, sweepIndex, nbDocId, docIds);
      const changedHere =
        keepPurgedPageIds.size > 0 ||
        (await hasUnuploadedOrLaterLocalChanges(store, docStore, docIds, deletedAt));
      const pendingIntent = await settleRecoveryIntent(nbEntry.id);
      if (pendingIntent !== undefined && resumesPurge(pendingIntent, deletedAt)) {
        // A resumed copy keeps the purged pages its interrupted attempt chose, even if uploaded since.
        for (const oldPageId of Object.keys(pendingIntent.pageIds)) {
          keepPurgedPageIds.add(oldPageId);
        }
      }
      // Ruling 2: only this device's own recovery record can make its copy unnecessary. A copy
      // another device made (its `recoveredFrom` in the synced `lib`) never holds this device's
      // later changes, so it never suppresses this device's copy; two copies beat a loss.
      const prevRecoveryMeta = changedHere ? await getRecoveryMeta(nbEntry.id) : undefined;

      const needsCopy =
        resumesPurge(pendingIntent, deletedAt) ||
        (changedHere &&
          (prevRecoveryMeta === undefined ||
            hasNewerOpsThanRecovery(preWatermarks, prevRecoveryMeta)));

      let expectedWatermarks: ReadonlyMap<string, number> = preWatermarks;
      if (needsCopy) {
        const copied = await copyNotebookWithNewIdsInternal(
          deps,
          nbEntry.id,
          {
            title: options.recoveredTitle(nbEntry.title),
            recoveredFrom: nbEntry.id,
            origin: SYSTEM_ORIGIN,
          },
          docIds,
          {
            reuse: pendingIntent,
            forDeletedAt: deletedAt,
            keepPurgedPageIds,
          },
        );
        cachedRecoveryMap = null;
        recovered.push(copied.result.notebookId);
        expectedWatermarks = copied.coveredMaxOpByDoc;
      } else if (prevRecoveryMeta !== undefined) {
        expectedWatermarks = new Map(Object.entries(prevRecoveryMeta.maxOpByDoc));
      }

      try {
        await purgeLocalInternal(
          deps,
          { kind: 'notebook', notebookId: nbEntry.id },
          sweepIndex,
          expectedWatermarks,
          docIds,
        );
        purged.push(nbEntry.id);
      } catch (err: unknown) {
        if (err instanceof DocInUseError) {
          skippedInUse.push(nbEntry.id);
        } else {
          throw err;
        }
      }
      continue;
    }

    // Non-purged notebook: sweep its `nb:<id>` pages and recordings for void markers and valid page purges.
    const hasNbData =
      docStore.isOpen(nbDocId) ||
      sweepIndex.nbSummaries.has(nbDocId) ||
      (await docHasStoredData(store, nbDocId));
    if (!hasNbData) {
      continue;
    }

    const { pages, recordings } = await getNbSummary(deps, sweepIndex, nbDocId, true);

    for (const rec of recordings) {
      if (isVoidMarker(rec)) {
        voidMarkers.push({
          kind: 'recording',
          notebookId: nbEntry.id,
          recordingId: rec.id,
        });
      }
    }

    for (const pageEntry of pages) {
      if (isVoidMarker(pageEntry)) {
        voidMarkers.push({
          kind: 'page',
          notebookId: nbEntry.id,
          pageId: pageEntry.id,
        });
        continue;
      }

      if (!isPurgeValid(pageEntry)) {
        continue;
      }

      const pgDocId = pageDocId(pageEntry.id);
      if (docStore.isOpen(pgDocId)) {
        skippedInUse.push(pgDocId);
        continue;
      }
      if (!(await docHasStoredData(store, pgDocId))) {
        continue;
      }

      const pageDeletedAt = pageEntry.deletedAt;
      if (pageDeletedAt === undefined) {
        continue;
      }
      const pageRecoveryKey = `pg:${pageEntry.id}`;
      const prePageWatermarks = await snapshotNewestOpKeys(store, [pgDocId]);
      const changedHere = await hasUnuploadedOrLaterLocalChanges(
        store,
        docStore,
        [pgDocId],
        pageDeletedAt,
      );

      const pendingPageIntent = await settleRecoveryIntent(pageRecoveryKey);
      // Ruling 2, as for notebooks: this device's own record only (older records used the bare id).
      const prevPageMeta = changedHere
        ? ((await getRecoveryMeta(pageRecoveryKey)) ?? (await getRecoveryMeta(pageEntry.id)))
        : undefined;

      const needsPageCopy =
        resumesPurge(pendingPageIntent, pageDeletedAt) ||
        (changedHere &&
          (prevPageMeta === undefined || hasNewerOpsThanRecovery(prePageWatermarks, prevPageMeta)));

      let expectedPageWatermarks: ReadonlyMap<string, number> = prePageWatermarks;
      if (needsPageCopy) {
        const copied = await copyNotebookWithNewIdsInternal(
          deps,
          nbEntry.id,
          {
            pageIds: [pageEntry.id],
            title: options.recoveredTitle(nbEntry.title),
            recoveredFrom: pageRecoveryKey,
            origin: SYSTEM_ORIGIN,
          },
          [pgDocId],
          { reuse: pendingPageIntent, forDeletedAt: pageDeletedAt },
        );
        cachedRecoveryMap = null;
        recovered.push(copied.result.notebookId);
        expectedPageWatermarks = copied.coveredMaxOpByDoc;
      } else if (prevPageMeta !== undefined) {
        expectedPageWatermarks = new Map(Object.entries(prevPageMeta.maxOpByDoc));
      }

      try {
        await purgeLocalInternal(
          deps,
          {
            kind: 'page',
            notebookId: nbEntry.id,
            pageId: pageEntry.id,
          },
          sweepIndex,
          expectedPageWatermarks,
        );
        purged.push(pgDocId);
      } catch (err: unknown) {
        if (err instanceof DocInUseError) {
          skippedInUse.push(pgDocId);
        } else {
          throw err;
        }
      }
    }
  }

  return {
    purged,
    recovered,
    voidMarkers,
    skippedInUse,
  };
}
