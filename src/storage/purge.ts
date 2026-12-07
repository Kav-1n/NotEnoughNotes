import * as Y from 'yjs';
import type { Scheduler } from '@/lib/scheduler';
import {
  compareHlc,
  deepCloneYValue,
  type DocId,
  type HlcTimestamp,
  isHlc,
  isPurgeValid,
  isVoidMarker,
  libraryOf,
  LOAD_ORIGIN,
  type ModelContext,
  notebookDocId,
  notebookOf,
  pageDocId,
  SYSTEM_ORIGIN,
  type WriteOrigin,
} from '@/model';
import { runBlobGc } from './blobGc';
import { deleteOpsAndDocsInTx, raiseMetaHlcInTx } from './deleteHelpers';
import type { DocStore } from './docStore';
import { DocInUseError, type LocalStore, PurgeInvalidError, type StoredOpRecord } from './types';

/**
 * Local purge, remote-purge reconciliation sweep, and deep copy with new IDs
 * (ADR-0003 §10, ADR-0004 §10 as amended A4 F4, F13 & F15; ARCHITECTURE §7.6; B2 §7; Invariant D8).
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

async function decodeDocFromStore(docStore: DocStore, docId: DocId): Promise<Y.Doc> {
  const bytes = await docStore.exportState(docId);
  const scratch = new Y.Doc({ guid: docId, gc: true });
  Y.applyUpdateV2(scratch, bytes, LOAD_ORIGIN);
  return scratch;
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

async function collectNotebookOwnedDocIds(
  store: LocalStore,
  docStore: DocStore,
  model: ModelContext,
  notebookId: string,
): Promise<DocId[]> {
  const nbDocId = notebookDocId(notebookId);
  const result = new Set<DocId>([nbDocId]);

  if (docStore.isOpen(nbDocId) || (await docHasStoredData(store, nbDocId))) {
    const nbScratch = await decodeDocFromStore(docStore, nbDocId);
    try {
      const nbAcc = notebookOf(nbScratch, model);
      for (const p of nbAcc.pages.list({ includeTrashed: true, includePurged: true })) {
        result.add(pageDocId(p.id));
      }
    } finally {
      nbScratch.destroy();
    }
  }

  // Also discover any stored `pg:` docs whose `meta.notebookId === notebookId`.
  const allCandidatePageDocIds = await store.tx(['docs', 'ops'], 'readonly', async (tx) => {
    const ids = new Set<string>();
    for (const key of await tx.objectStore('docs').getAllKeys()) {
      if (key.startsWith('pg:')) {
        ids.add(key);
      }
    }
    const allOps = (await tx.objectStore('ops').getAll()) as StoredOpRecord[];
    for (const op of allOps) {
      if (op.docId.startsWith('pg:')) {
        ids.add(op.docId);
      }
    }
    return [...ids];
  });

  for (const rawPgDocId of allCandidatePageDocIds) {
    const pgDocId = rawPgDocId as `pg:${string}`;
    if (result.has(pgDocId)) {
      continue;
    }
    try {
      const pgScratch = await decodeDocFromStore(docStore, pgDocId);
      try {
        const metaNb = pgScratch.getMap('meta').get('notebookId');
        if (metaNb === notebookId) {
          result.add(pgDocId);
        }
      } finally {
        pgScratch.destroy();
      }
    } catch {
      // Corrupt unrelated page doc: leave untouched.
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

/**
 * Deletes local `docs`, `ops`, and `sync` records for a validly purged target in ONE `strict`
 * transaction, raises `meta.hlc`, keeps the tombstone entry, and schedules blob GC (B2 §7, D8).
 */
export async function purgeLocal(deps: PurgeDeps, target: PurgeTarget): Promise<void> {
  const { store, docStore, model } = deps;

  if (target.kind === 'notebook') {
    const libScratch = await decodeDocFromStore(docStore, 'lib');
    let entryDeletedAt: HlcTimestamp | undefined;
    let entryPurgedAt: HlcTimestamp | undefined;
    try {
      const libAcc = libraryOf(libScratch, model);
      const nbEntry = libAcc.notebooks.get(target.notebookId);
      if (nbEntry === null || !isPurgeValid(nbEntry)) {
        throw new PurgeInvalidError(target.notebookId);
      }
      entryDeletedAt = nbEntry.deletedAt;
      entryPurgedAt = nbEntry.purgedAt;
    } finally {
      libScratch.destroy();
    }

    const docIds = await collectNotebookOwnedDocIds(store, docStore, model, target.notebookId);
    for (const id of docIds) {
      if (docStore.isOpen(id)) {
        throw new DocInUseError(id);
      }
    }

    await store.tx(
      ['docs', 'ops', 'sync', 'meta'],
      'readwrite',
      async (tx) => {
        const byDoc = tx.objectStore('ops').index('byDoc');
        await raiseMetaHlcInTx(tx, entryDeletedAt);
        await raiseMetaHlcInTx(tx, entryPurgedAt);
        for (const docId of docIds) {
          const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
          const ops = await byDoc.getAll(range);
          for (const op of ops) {
            if (isHlc(op.at)) {
              await raiseMetaHlcInTx(tx, op.at);
            }
          }
        }
        await deleteOpsAndDocsInTx(tx, {
          reason: 'purge',
          docIds,
          validMarkerVerified: true,
        });
      },
      { durability: 'strict' },
    );

    scheduleBackgroundBlobGc(deps);
    return;
  }

  if (target.kind === 'page') {
    const nbDocId = notebookDocId(target.notebookId);
    const nbScratch = await decodeDocFromStore(docStore, nbDocId);
    let pageDeletedAt: HlcTimestamp | undefined;
    let pagePurgedAt: HlcTimestamp | undefined;
    try {
      const nbAcc = notebookOf(nbScratch, model);
      const pageEntry = nbAcc.pages.get(target.pageId);
      if (pageEntry === null || !isPurgeValid(pageEntry)) {
        throw new PurgeInvalidError(target.pageId);
      }
      pageDeletedAt = pageEntry.deletedAt;
      pagePurgedAt = pageEntry.purgedAt;
    } finally {
      nbScratch.destroy();
    }

    const pgId = pageDocId(target.pageId);
    if (docStore.isOpen(pgId)) {
      throw new DocInUseError(pgId);
    }

    await store.tx(
      ['docs', 'ops', 'sync', 'meta'],
      'readwrite',
      async (tx) => {
        await raiseMetaHlcInTx(tx, pageDeletedAt);
        await raiseMetaHlcInTx(tx, pagePurgedAt);
        const range = IDBKeyRange.bound([pgId, 0], [pgId, Number.MAX_SAFE_INTEGER]);
        const ops = await tx.objectStore('ops').index('byDoc').getAll(range);
        for (const op of ops) {
          if (isHlc(op.at)) {
            await raiseMetaHlcInTx(tx, op.at);
          }
        }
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
  const nbScratch = await decodeDocFromStore(docStore, nbDocId);
  try {
    const nbAcc = notebookOf(nbScratch, model);
    const recEntry = nbAcc.recordings.get(target.recordingId);
    if (recEntry === null || !isPurgeValid(recEntry)) {
      throw new PurgeInvalidError(target.recordingId);
    }
  } finally {
    nbScratch.destroy();
  }

  scheduleBackgroundBlobGc(deps);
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
  const { store, docStore, model } = deps;
  const origin: WriteOrigin = options.origin ?? SYSTEM_ORIGIN;

  const libScratch = await decodeDocFromStore(docStore, 'lib');
  const sourceLibEntries: [string, unknown][] = [];
  let hasSourceLibEntries = false;
  let sourceFolderId: string | null = null;
  try {
    const rawLibEntry = libScratch.getMap<unknown>('notebooks').get(sourceId);
    if (rawLibEntry instanceof Y.Map) {
      const typedRawLib = rawLibEntry as Y.Map<unknown>;
      hasSourceLibEntries = true;
      typedRawLib.forEach((val, key) => {
        sourceLibEntries.push([key, deepCloneYValue(val)]);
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
          sourceFolderId = folderVal;
        }
      }
    }
  } finally {
    libScratch.destroy();
  }

  const sourceNbDocId = notebookDocId(sourceId);
  const sourceNbScratch = await decodeDocFromStore(docStore, sourceNbDocId);

  const newNotebookId = model.ids.newId();
  const pageIdPairs: { readonly oldPageId: string; readonly newPageId: string }[] = [];

  try {
    const sourceNbAcc = notebookOf(sourceNbScratch, model);
    const sourcePagesMap = sourceNbScratch.getMap<unknown>('pages');
    const explicitFilter = options.pageIds !== undefined ? new Set(options.pageIds) : null;

    const orderedPages = sourceNbAcc.pages.list({
      includeTrashed: true,
      includePurged: explicitFilter !== null,
    });

    for (const p of orderedPages) {
      if (explicitFilter !== null) {
        if (!explicitFilter.has(p.id)) {
          continue;
        }
      } else if (isPurgeValid(p)) {
        continue;
      }
      if (sourcePagesMap.get(p.id) instanceof Y.Map) {
        pageIdPairs.push({
          oldPageId: p.id,
          newPageId: model.ids.newId(),
        });
      }
    }

    // Step 1: write all copied `pg:<newPageId>` docs FIRST.
    for (const { oldPageId, newPageId } of pageIdPairs) {
      const oldPgDocId = pageDocId(oldPageId);
      const hasPageDoc = docStore.isOpen(oldPgDocId) || (await docHasStoredData(store, oldPgDocId));
      if (!hasPageDoc) {
        continue;
      }

      const oldPgScratch = await decodeDocFromStore(docStore, oldPgDocId);
      try {
        const newPgDocId = pageDocId(newPageId);
        const newPgDoc = await docStore.open(newPgDocId);
        try {
          newPgDoc.transact(() => {
            const srcMeta = oldPgScratch.getMap<unknown>('meta');
            const dstMeta = newPgDoc.getMap<unknown>('meta');
            srcMeta.forEach((val, key) => {
              dstMeta.set(key, deepCloneYValue(val));
            });
            dstMeta.set('pageId', newPageId);
            dstMeta.set('notebookId', newNotebookId);

            const srcStrokes = oldPgScratch.getMap<unknown>('strokes');
            const dstStrokes = newPgDoc.getMap<unknown>('strokes');
            srcStrokes.forEach((val, strokeId) => {
              dstStrokes.set(strokeId, deepCloneYValue(val));
            });

            const srcItems = oldPgScratch.getMap<unknown>('items');
            const dstItems = newPgDoc.getMap<unknown>('items');
            srcItems.forEach((val, itemId) => {
              dstItems.set(itemId, deepCloneYValue(val));
            });
          }, origin);
        } finally {
          docStore.release(newPgDocId);
        }
      } finally {
        oldPgScratch.destroy();
      }
    }

    // Step 2: write `nb:<newNotebookId>` SECOND (re-keying pages, keeping `recordingId`s and unknown fields).
    const newNbDocId = notebookDocId(newNotebookId);
    const newNbDoc = await docStore.open(newNbDocId);
    try {
      newNbDoc.transact(() => {
        const srcMeta = sourceNbScratch.getMap<unknown>('meta');
        const dstMeta = newNbDoc.getMap<unknown>('meta');
        srcMeta.forEach((val, key) => {
          dstMeta.set(key, deepCloneYValue(val));
        });
        dstMeta.set('notebookId', newNotebookId);
        if (!dstMeta.has('schema')) {
          dstMeta.set('schema', 1);
        }

        const srcPages = sourceNbScratch.getMap<unknown>('pages');
        const dstPages = newNbDoc.getMap<unknown>('pages');
        for (const { oldPageId, newPageId } of pageIdPairs) {
          const rawPage = srcPages.get(oldPageId);
          if (rawPage instanceof Y.Map) {
            const clonedPage = deepCloneYValue(rawPage) as Y.Map<unknown>;
            dstPages.set(newPageId, clonedPage);
            if (explicitFilter !== null) {
              // Recovering specific purged/trashed pages into a live notebook: clear trash/purge markers.
              clonedPage.delete('deletedAt');
              clonedPage.delete('purgedAt');
              clonedPage.delete('purgeOf');
            }
          }
        }

        // ADR-0003 §10 (A4 F15): keep `recordingId` keys intact so 12-byte stroke audio refs stay valid!
        const srcRecordings = sourceNbScratch.getMap<unknown>('recordings');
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

        const srcAssets = sourceNbScratch.getMap<unknown>('assets');
        const dstAssets = newNbDoc.getMap<unknown>('assets');
        srcAssets.forEach((val, sha) => {
          const clonedAsset = deepCloneYValue(val);
          dstAssets.set(sha, clonedAsset);
          if (clonedAsset instanceof Y.Map && clonedAsset.has('unrefAt')) {
            clonedAsset.delete('unrefAt');
          }
        });
      }, origin);
    } finally {
      docStore.release(newNbDocId);
    }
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

  return {
    notebookId: newNotebookId,
    pageIds: pageIdPairs.map((p) => p.newPageId),
  };
}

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
      const ops = await byDoc.getAll(range);
      if (ops.some((op) => op.local)) {
        return true;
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
 * Idempotent remote-purge reconciliation sweep (ARCHITECTURE §7.6, ADR-0004 §7.9 & §10, B2 §7).
 * - Reports void markers without clearing them (B11 re-uploads snapshots and calls `clearVoidMarker`).
 * - Skips entries whose target docs are currently open in `docStore`.
 * - Saves content with unuploaded local ops or `lastLocalAt > deletedAt` as a new copy with
 *   `recoveredFrom` (unless `findRecoveredFrom` already finds one), flushes, and runs `purgeLocal`.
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

  const libScratch = await decodeDocFromStore(docStore, 'lib');
  let allNotebooks: ReturnType<ReturnType<typeof libraryOf>['notebooks']['list']>;
  let allFolders: ReturnType<ReturnType<typeof libraryOf>['folders']['list']>;
  try {
    const libAcc = libraryOf(libScratch, model);
    allNotebooks = libAcc.notebooks.list({ includeTrashed: true, includePurged: true });
    allFolders = libAcc.folders.list({ includeTrashed: true, includePurged: true });
  } finally {
    libScratch.destroy();
  }

  for (const folder of allFolders) {
    if (isVoidMarker(folder)) {
      voidMarkers.push({ kind: 'folder', folderId: folder.id });
    }
  }

  const findExistingRecovery = async (oldKey: string): Promise<boolean> => {
    const currentLib = await decodeDocFromStore(docStore, 'lib');
    try {
      return libraryOf(currentLib, model).findRecoveredFrom(oldKey) !== null;
    } finally {
      currentLib.destroy();
    }
  };

  for (const nbEntry of allNotebooks) {
    if (isVoidMarker(nbEntry)) {
      voidMarkers.push({ kind: 'notebook', notebookId: nbEntry.id });
      continue;
    }

    if (isPurgeValid(nbEntry)) {
      const docIds = await collectNotebookOwnedDocIds(store, docStore, model, nbEntry.id);
      let anyStored = false;
      for (const docId of docIds) {
        if (await docHasStoredData(store, docId)) {
          anyStored = true;
          break;
        }
      }
      if (!anyStored) {
        continue;
      }

      if (docIds.some((d) => docStore.isOpen(d))) {
        skippedInUse.push(nbEntry.id);
        continue;
      }

      const deletedAt = nbEntry.deletedAt;
      if (deletedAt === undefined) {
        continue;
      }
      const changedHere = await hasUnuploadedOrLaterLocalChanges(
        store,
        docStore,
        docIds,
        deletedAt,
      );
      if (changedHere && !(await findExistingRecovery(nbEntry.id))) {
        const copied = await copyNotebookWithNewIds(deps, nbEntry.id, {
          title: options.recoveredTitle(nbEntry.title),
          recoveredFrom: nbEntry.id,
          origin: SYSTEM_ORIGIN,
        });
        await docStore.flush();
        recovered.push(copied.notebookId);
      }

      try {
        await purgeLocal(deps, { kind: 'notebook', notebookId: nbEntry.id });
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
    const nbDocId = notebookDocId(nbEntry.id);
    const hasNbData = docStore.isOpen(nbDocId) || (await docHasStoredData(store, nbDocId));
    if (!hasNbData) {
      continue;
    }

    const nbScratch = await decodeDocFromStore(docStore, nbDocId);
    let pages: ReturnType<ReturnType<typeof notebookOf>['pages']['list']>;
    let recordings: ReturnType<ReturnType<typeof notebookOf>['recordings']['list']>;
    try {
      const nbAcc = notebookOf(nbScratch, model);
      pages = nbAcc.pages.list({ includeTrashed: true, includePurged: true });
      recordings = nbAcc.recordings.list({ includeTrashed: true, includePurged: true });
    } finally {
      nbScratch.destroy();
    }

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
      if (!(await docHasStoredData(store, pgDocId))) {
        continue;
      }

      if (docStore.isOpen(pgDocId)) {
        skippedInUse.push(pgDocId);
        continue;
      }

      const pageDeletedAt = pageEntry.deletedAt;
      if (pageDeletedAt === undefined) {
        continue;
      }
      const pageRecoveryKey = `pg:${pageEntry.id}`;
      const changedHere = await hasUnuploadedOrLaterLocalChanges(
        store,
        docStore,
        [pgDocId],
        pageDeletedAt,
      );

      if (
        changedHere &&
        !(await findExistingRecovery(pageRecoveryKey)) &&
        !(await findExistingRecovery(pageEntry.id))
      ) {
        const copied = await copyNotebookWithNewIds(deps, nbEntry.id, {
          pageIds: [pageEntry.id],
          title: options.recoveredTitle(nbEntry.title),
          recoveredFrom: pageRecoveryKey,
          origin: SYSTEM_ORIGIN,
        });
        await docStore.flush();
        recovered.push(copied.notebookId);
      }

      try {
        await purgeLocal(deps, {
          kind: 'page',
          notebookId: nbEntry.id,
          pageId: pageEntry.id,
        });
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
