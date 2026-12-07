import * as Y from 'yjs';
import type { Clock } from '@/lib/clock';
import { createIdFactory } from '@/lib/ids';
import type { Scheduler } from '@/lib/scheduler';
import {
  createHlc,
  createOriginRegistry,
  CURRENT_SCHEMA,
  isPurgeValid,
  libraryOf,
  LOAD_ORIGIN,
  type ModelContext,
  notebookOf,
  pageDocId,
  parseDocId,
  SYSTEM_ORIGIN,
  TRASH_RETENTION_MS,
} from '@/model';
import type { DocStore } from './docStore';
import type { BlobSyncRecord, DocRecord, LocalStore, StoredOpRecord } from './types';

/**
 * Local content-addressed blob garbage collection in the `compaction` lane
 * (ADR-0003 §6, ARCHITECTURE §6.3, B2 §6, Invariant D5).
 */

export const BLOB_UNREF_RETENTION_MS = TRASH_RETENTION_MS; // 30 days
export const BLOB_TOUCHED_GRACE_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface RunBlobGcOptions {
  readonly store: LocalStore;
  readonly docs: DocStore;
  readonly scheduler: Scheduler;
  readonly clock: Clock;
  readonly canCollect?: (sha256: string) => boolean | Promise<boolean>;
  readonly pinned?: () => Iterable<string> | Promise<Iterable<string>>;
}

export interface BlobGcReport {
  readonly deletedHashes: readonly string[];
  readonly markedUnref: readonly string[];
  readonly clearedUnref: readonly string[];
  readonly skippedOpenNotebooks: readonly string[];
  readonly deletionBlocked: boolean;
  readonly cancelledByConcurrentOps: boolean;
}

interface StoredDocWatermark {
  readonly docId: string;
  readonly throughOpId: number | undefined;
  readonly maxOpId: number;
}

function defaultCanCollectFromSyncRecord(rec: BlobSyncRecord | undefined): boolean {
  if (rec === undefined) {
    return true;
  }
  return rec.state === 'uploaded' || rec.state === 'present';
}

function buildScratchDoc(
  docId: string,
  docRec: DocRecord | undefined,
  ops: readonly StoredOpRecord[],
): { readonly ok: true; readonly doc: Y.Doc } | { readonly ok: false } {
  const scratch = new Y.Doc({ guid: docId, gc: true });
  try {
    if (docRec !== undefined) {
      if (!(docRec.state instanceof Uint8Array)) {
        scratch.destroy();
        return { ok: false };
      }
      Y.applyUpdateV2(scratch, docRec.state, LOAD_ORIGIN);
    }
    for (const op of ops) {
      if (!(op.u instanceof Uint8Array)) {
        scratch.destroy();
        return { ok: false };
      }
      Y.applyUpdateV2(scratch, op.u, LOAD_ORIGIN);
    }
    return { ok: true, doc: scratch };
  } catch {
    scratch.destroy();
    return { ok: false };
  }
}

function isScratchNewerSchema(doc: Y.Doc, kind: 'lib' | 'prefs' | 'nb' | 'pg'): boolean {
  const meta = doc.getMap('meta');
  if (!meta.has('schema')) {
    return false;
  }
  const rawSchema = meta.get('schema');
  return (
    typeof rawSchema !== 'number' ||
    !Number.isInteger(rawSchema) ||
    rawSchema < 1 ||
    rawSchema > CURRENT_SCHEMA[kind]
  );
}

const SHA256_LOWER_HEX_RE = /^[0-9a-f]{64}$/;

function extractTemplateBlobHash(template: unknown): string | null {
  if (template instanceof Y.Map) {
    const raw = (template as Y.Map<unknown>).get('blob');
    return typeof raw === 'string' && SHA256_LOWER_HEX_RE.test(raw) ? raw : null;
  }
  if (typeof template === 'object' && template !== null && 'blob' in template) {
    const raw = (template as { readonly blob?: unknown }).blob;
    return typeof raw === 'string' && SHA256_LOWER_HEX_RE.test(raw) ? raw : null;
  }
  return null;
}

function collectPageBlobReferences(pageDoc: Y.Doc, out: Set<string>): void {
  const itemsMap = pageDoc.getMap<unknown>('items');
  // ADR-0003 §6 & B2 §6: include ALL image items, causally deleted tombstones included!
  itemsMap.forEach((raw) => {
    if (raw instanceof Y.Map) {
      const blob = (raw as Y.Map<unknown>).get('blob');
      if (typeof blob === 'string' && blob.length > 0) {
        out.add(blob);
      }
    }
  });
}

export async function runBlobGc(options: RunBlobGcOptions): Promise<BlobGcReport> {
  const { store, docs, scheduler, clock } = options;
  const nowMs = clock.now();

  // Step 1: read stored docs, ops, and versions count in one readonly snapshot.
  const snapshot = await store.tx(['docs', 'ops', 'versions'], 'readonly', async (tx) => {
    const allDocs = await tx.objectStore('docs').getAll();
    const allOps = (await tx.objectStore('ops').getAll()) as StoredOpRecord[];
    const versionsCount = await tx.objectStore('versions').count();
    return { allDocs, allOps, versionsCount };
  });

  const docRecordById = new Map<string, DocRecord>();
  for (const d of snapshot.allDocs) {
    docRecordById.set(d.docId, d);
  }

  const opsByDocId = new Map<string, StoredOpRecord[]>();
  for (const op of snapshot.allOps) {
    let list = opsByDocId.get(op.docId);
    if (list === undefined) {
      list = [];
      opsByDocId.set(op.docId, list);
    }
    list.push(op);
  }
  for (const list of opsByDocId.values()) {
    list.sort((a, b) => a.id - b.id);
  }

  const allStoredDocIds = new Set<string>([...docRecordById.keys(), ...opsByDocId.keys()]);

  const watermarks = new Map<string, StoredDocWatermark>();
  for (const docId of allStoredDocIds) {
    const docRec = docRecordById.get(docId);
    const ops = opsByDocId.get(docId) ?? [];
    const lastOp = ops[ops.length - 1];
    const maxOpId = lastOp !== undefined ? lastOp.id : 0;
    watermarks.set(docId, {
      docId,
      throughOpId: docRec?.throughOpId,
      maxOpId,
    });
  }

  const readCtx: ModelContext = {
    origins: createOriginRegistry(),
    hlc: createHlc({ clock }),
    clock,
    ids: createIdFactory(),
    deviceId: 'gc-scanner',
    isReadOnly: (id) => docs.isReadOnly(id),
  };

  let deletionBlocked = snapshot.versionsCount > 0;
  const validlyPurgedNotebooks = new Set<string>();

  if (allStoredDocIds.has('lib')) {
    if (docs.isReadOnly('lib')) {
      deletionBlocked = true;
    } else {
      const libScratch = buildScratchDoc(
        'lib',
        docRecordById.get('lib'),
        opsByDocId.get('lib') ?? [],
      );
      if (!libScratch.ok) {
        deletionBlocked = true;
      } else {
        try {
          if (isScratchNewerSchema(libScratch.doc, 'lib')) {
            deletionBlocked = true;
          }
          const libAcc = libraryOf(libScratch.doc, readCtx);
          for (const nb of libAcc.notebooks.list({ includeTrashed: true, includePurged: true })) {
            if (isPurgeValid(nb)) {
              validlyPurgedNotebooks.add(nb.id);
            }
          }
        } finally {
          libScratch.doc.destroy();
        }
      }
    }
  }

  const nbDocIds: `nb:${string}`[] = [];
  const allPgDocIds = new Set<`pg:${string}`>();

  for (const docId of allStoredDocIds) {
    const parsed = parseDocId(docId);
    if (parsed === null) {
      continue;
    }
    if (parsed.kind === 'nb') {
      nbDocIds.push(parsed.docId);
    } else if (parsed.kind === 'pg') {
      allPgDocIds.add(parsed.docId);
    }
  }

  const globalReferencedHashes = new Set<string>();
  const protectedByOpenNotebook = new Set<string>();
  // For each hash in non-purged notebooks, track every registry entry's `unrefAt` (undefined if still referenced/unset).
  const registryUnrefAges = new Map<string, (number | undefined)[]>();
  const skippedOpenNotebooks: string[] = [];

  interface PendingRegistryMutation {
    readonly nbDocId: `nb:${string}`;
    readonly toMarkUnref: readonly string[];
    readonly toClearUnref: readonly string[];
  }
  const pendingMutations: PendingRegistryMutation[] = [];
  const visitedPgDocIds = new Set<`pg:${string}`>();

  // Step 2: scan stored `nb:` and `pg:` docs in `compaction`-lane slices.
  let nbIdx = 0;
  await scheduler.enqueue({
    lane: 'compaction',
    label: 'blobGc.scanNotebooks',
    run(deadline): boolean {
      while (nbIdx < nbDocIds.length) {
        const nbDocId = nbDocIds[nbIdx];
        if (nbDocId === undefined) break;
        nbIdx += 1;
        const nbId = nbDocId.slice(3);

        if (docs.isReadOnly(nbDocId)) {
          deletionBlocked = true;
          continue;
        }

        const nbScratch = buildScratchDoc(
          nbDocId,
          docRecordById.get(nbDocId),
          opsByDocId.get(nbDocId) ?? [],
        );
        if (!nbScratch.ok) {
          deletionBlocked = true;
          continue;
        }

        try {
          if (isScratchNewerSchema(nbScratch.doc, 'nb')) {
            deletionBlocked = true;
            continue;
          }

          if (validlyPurgedNotebooks.has(nbId)) {
            continue;
          }

          const nbAcc = notebookOf(nbScratch.doc, readCtx);
          const allPages = nbAcc.pages.list({ includeTrashed: true, includePurged: true });

          // Check if this notebook or any of its page docs is open in this tab.
          let isOpenHere = docs.isOpen(nbDocId);
          if (!isOpenHere) {
            for (const p of allPages) {
              if (docs.isOpen(pageDocId(p.id))) {
                isOpenHere = true;
                break;
              }
            }
          }

          if (isOpenHere) {
            skippedOpenNotebooks.push(nbId);
            for (const asset of nbAcc.assets()) {
              protectedByOpenNotebook.add(asset.sha256);
            }
            for (const p of allPages) {
              if (!isPurgeValid(p)) {
                if (p.pdf !== undefined) {
                  protectedByOpenNotebook.add(p.pdf.blob);
                }
                const templateBlob = extractTemplateBlobHash(p.template);
                if (templateBlob !== null) {
                  protectedByOpenNotebook.add(templateBlob);
                }
              }
              const pgId = pageDocId(p.id);
              visitedPgDocIds.add(pgId);
              if (allStoredDocIds.has(pgId)) {
                const pgScratch = buildScratchDoc(
                  pgId,
                  docRecordById.get(pgId),
                  opsByDocId.get(pgId) ?? [],
                );
                if (!pgScratch.ok) {
                  deletionBlocked = true;
                } else {
                  try {
                    if (isScratchNewerSchema(pgScratch.doc, 'pg') || docs.isReadOnly(pgId)) {
                      deletionBlocked = true;
                    }
                    collectPageBlobReferences(pgScratch.doc, protectedByOpenNotebook);
                  } finally {
                    pgScratch.doc.destroy();
                  }
                }
              }
            }
            for (const rec of nbAcc.recordings.list({
              includeTrashed: true,
              includePurged: true,
            })) {
              if (!isPurgeValid(rec)) {
                for (const seg of rec.segments) {
                  protectedByOpenNotebook.add(seg.blob);
                }
              }
            }
            continue;
          }

          const nbRefs = new Set<string>();
          for (const p of allPages) {
            const pgId = pageDocId(p.id);
            visitedPgDocIds.add(pgId);
            if (isPurgeValid(p)) {
              continue;
            }
            if (p.pdf !== undefined && p.pdf.blob.length > 0) {
              nbRefs.add(p.pdf.blob);
              globalReferencedHashes.add(p.pdf.blob);
            }
            const templateBlob = extractTemplateBlobHash(p.template);
            if (templateBlob !== null) {
              nbRefs.add(templateBlob);
              globalReferencedHashes.add(templateBlob);
            }
            if (allStoredDocIds.has(pgId)) {
              if (docs.isReadOnly(pgId)) {
                deletionBlocked = true;
                continue;
              }
              const pgScratch = buildScratchDoc(
                pgId,
                docRecordById.get(pgId),
                opsByDocId.get(pgId) ?? [],
              );
              if (!pgScratch.ok) {
                deletionBlocked = true;
                continue;
              }
              try {
                if (isScratchNewerSchema(pgScratch.doc, 'pg')) {
                  deletionBlocked = true;
                  continue;
                }
                const pageBlobs = new Set<string>();
                collectPageBlobReferences(pgScratch.doc, pageBlobs);
                for (const sha of pageBlobs) {
                  nbRefs.add(sha);
                  globalReferencedHashes.add(sha);
                }
              } finally {
                pgScratch.doc.destroy();
              }
            }
          }

          for (const rec of nbAcc.recordings.list({ includeTrashed: true, includePurged: true })) {
            if (isPurgeValid(rec)) {
              continue;
            }
            for (const seg of rec.segments) {
              if (seg.blob.length > 0) {
                nbRefs.add(seg.blob);
                globalReferencedHashes.add(seg.blob);
              }
            }
          }

          const toMarkUnref: string[] = [];
          const toClearUnref: string[] = [];

          for (const asset of nbAcc.assets()) {
            const referencedInNb = nbRefs.has(asset.sha256);
            let effectiveUnrefAt = asset.unrefAt;
            if (referencedInNb) {
              if (asset.unrefAt !== undefined) {
                toClearUnref.push(asset.sha256);
              }
              effectiveUnrefAt = undefined;
            } else if (asset.unrefAt === undefined) {
              toMarkUnref.push(asset.sha256);
              effectiveUnrefAt = nowMs;
            }

            let ages = registryUnrefAges.get(asset.sha256);
            if (ages === undefined) {
              ages = [];
              registryUnrefAges.set(asset.sha256, ages);
            }
            ages.push(effectiveUnrefAt);
          }

          if (toMarkUnref.length > 0 || toClearUnref.length > 0) {
            pendingMutations.push({
              nbDocId,
              toMarkUnref,
              toClearUnref,
            });
          }
        } finally {
          nbScratch.doc.destroy();
        }

        if (nbIdx < nbDocIds.length && deadline.timeRemaining() <= 0) {
          return true;
        }
      }
      return false;
    },
  });

  // Also scan any unlinked/orphan `pg:` docs so no orphan page's blobs can ever be prematurely collected.
  const orphanPgIds = [...allPgDocIds].filter((id) => !visitedPgDocIds.has(id));
  if (orphanPgIds.length > 0) {
    let orphanIdx = 0;
    await scheduler.enqueue({
      lane: 'compaction',
      label: 'blobGc.scanOrphanPages',
      run(deadline): boolean {
        while (orphanIdx < orphanPgIds.length) {
          const pgId = orphanPgIds[orphanIdx];
          if (pgId === undefined) break;
          orphanIdx += 1;
          if (docs.isOpen(pgId)) {
            deletionBlocked = true;
            continue;
          }
          if (docs.isReadOnly(pgId)) {
            deletionBlocked = true;
            continue;
          }
          const pgScratch = buildScratchDoc(
            pgId,
            docRecordById.get(pgId),
            opsByDocId.get(pgId) ?? [],
          );
          if (!pgScratch.ok) {
            deletionBlocked = true;
            continue;
          }
          try {
            if (isScratchNewerSchema(pgScratch.doc, 'pg')) {
              deletionBlocked = true;
            }
            collectPageBlobReferences(pgScratch.doc, globalReferencedHashes);
          } finally {
            pgScratch.doc.destroy();
          }
          if (orphanIdx < orphanPgIds.length && deadline.timeRemaining() <= 0) {
            return true;
          }
        }
        return false;
      },
    });
  }

  // Step 3: apply `markUnref` / `clearUnref` registry updates (`system` origin) on closed notebooks.
  const markedUnref: string[] = [];
  const clearedUnref: string[] = [];

  for (const mut of pendingMutations) {
    if (docs.isOpen(mut.nbDocId) || docs.isReadOnly(mut.nbDocId)) {
      continue;
    }
    const nbDoc = await docs.open(mut.nbDocId);
    try {
      const nbAcc = notebookOf(nbDoc, readCtx);
      for (const sha of mut.toClearUnref) {
        nbAcc.clearUnref(sha, SYSTEM_ORIGIN);
        clearedUnref.push(sha);
      }
      for (const sha of mut.toMarkUnref) {
        nbAcc.markUnref(sha, nowMs, SYSTEM_ORIGIN);
        markedUnref.push(sha);
      }
    } finally {
      docs.release(mut.nbDocId);
    }
    await docs.flush();

    // Refresh watermark for `mut.nbDocId` to account for our own `'system'` registry update.
    const updatedWm = await store.tx(['docs', 'ops'], 'readonly', async (tx) => {
      const docRec = await tx.objectStore('docs').get(mut.nbDocId);
      const range = IDBKeyRange.bound([mut.nbDocId, 0], [mut.nbDocId, Number.MAX_SAFE_INTEGER]);
      const ops = (await tx.objectStore('ops').index('byDoc').getAll(range)) as StoredOpRecord[];
      const lastOp = ops[ops.length - 1];
      const maxOpId = lastOp !== undefined ? lastOp.id : 0;
      return { docId: mut.nbDocId, throughOpId: docRec?.throughOpId, maxOpId };
    });
    watermarks.set(mut.nbDocId, updatedWm);
  }

  const pinnedHashes = new Set<string>();
  if (options.pinned !== undefined) {
    try {
      const iterable = await options.pinned();
      for (const hash of iterable) {
        if (typeof hash === 'string' && hash.length > 0) {
          pinnedHashes.add(hash);
        }
      }
    } catch {
      deletionBlocked = true;
    }
  }

  if (deletionBlocked) {
    return {
      deletedHashes: [],
      markedUnref,
      clearedUnref,
      skippedOpenNotebooks,
      deletionBlocked: true,
      cancelledByConcurrentOps: false,
    };
  }

  // Step 4: evaluate candidate blobs against all D5 / ADR-0003 §6 conditions.
  const blobState = await store.tx(['blobs', 'blobSync'], 'readonly', async (tx) => {
    const allBlobs = await tx.objectStore('blobs').getAll();
    const syncByHash = new Map<string, BlobSyncRecord>();
    const syncStore = tx.objectStore('blobSync');
    const syncKeys = await syncStore.getAllKeys();
    for (const key of syncKeys) {
      const val = await syncStore.get(key);
      if (val !== undefined) {
        syncByHash.set(key, val);
      }
    }
    return { allBlobs, syncByHash };
  });

  const candidateHashes: string[] = [];

  for (const blobRec of blobState.allBlobs) {
    const hash = blobRec.hash;

    // 1. Referenced in any live/trashed item, PDF/custom-template background, recording, or pinned -> keep!
    if (
      globalReferencedHashes.has(hash) ||
      protectedByOpenNotebook.has(hash) ||
      pinnedHashes.has(hash)
    ) {
      continue;
    }

    // 2. `touchedAt` must be > 24 h old (non-future).
    if (!(blobRec.touchedAt <= nowMs && nowMs - blobRec.touchedAt > BLOB_TOUCHED_GRACE_MS)) {
      continue;
    }

    // 3. Every non-purged registry entry must have `unrefAt` > 30 days old (non-future).
    const ages = registryUnrefAges.get(hash);
    if (ages !== undefined && ages.length > 0) {
      const allExpired = ages.every(
        (unrefAt) =>
          unrefAt !== undefined && unrefAt <= nowMs && nowMs - unrefAt > BLOB_UNREF_RETENTION_MS,
      );
      if (!allExpired) {
        continue;
      }
    }

    // 4. `canCollect(hash)` predicate (ADR-0004 §9 / B11 seam).
    const allowed =
      options.canCollect !== undefined
        ? await options.canCollect(hash)
        : defaultCanCollectFromSyncRecord(blobState.syncByHash.get(hash));
    if (!allowed) {
      continue;
    }

    candidateHashes.push(hash);
  }

  if (candidateHashes.length === 0) {
    return {
      deletedHashes: [],
      markedUnref,
      clearedUnref,
      skippedOpenNotebooks,
      deletionBlocked: false,
      cancelledByConcurrentOps: false,
    };
  }

  // Step 5: atomic delete re-checking `versions` empty and that scanned docs gained no ops!
  const step5State = { cancelledByConcurrentOps: false };
  const deletedHashes: string[] = [];

  await store.tx(
    ['blobs', 'docs', 'ops', 'versions'],
    'readwrite',
    async (tx) => {
      const currentVersions = await tx.objectStore('versions').count();
      if (currentVersions > 0) {
        step5State.cancelledByConcurrentOps = true;
        return;
      }

      const currentDocKeys = await tx.objectStore('docs').getAllKeys();
      for (const dk of currentDocKeys) {
        if (!watermarks.has(dk)) {
          step5State.cancelledByConcurrentOps = true;
          return;
        }
      }

      const allCurrentOps = (await tx.objectStore('ops').getAll()) as StoredOpRecord[];
      const currentMaxOpByDoc = new Map<string, number>();
      for (const op of allCurrentOps) {
        if (!watermarks.has(op.docId)) {
          step5State.cancelledByConcurrentOps = true;
          return;
        }
        const prev = currentMaxOpByDoc.get(op.docId) ?? 0;
        if (op.id > prev) {
          currentMaxOpByDoc.set(op.docId, op.id);
        }
      }

      for (const [docId, wm] of watermarks) {
        const currentDoc = await tx.objectStore('docs').get(docId);
        const currentMaxOp = currentMaxOpByDoc.get(docId) ?? 0;
        if (currentMaxOp > wm.maxOpId) {
          step5State.cancelledByConcurrentOps = true;
          return;
        }
        if (
          currentDoc !== undefined &&
          wm.throughOpId !== currentDoc.throughOpId &&
          currentDoc.throughOpId > wm.maxOpId
        ) {
          step5State.cancelledByConcurrentOps = true;
          return;
        }
      }

      const blobsStore = tx.objectStore('blobs');
      for (const hash of candidateHashes) {
        const currentBlob = await blobsStore.get(hash);
        if (
          currentBlob !== undefined &&
          currentBlob.touchedAt <= nowMs &&
          nowMs - currentBlob.touchedAt > BLOB_TOUCHED_GRACE_MS
        ) {
          await blobsStore.delete(hash);
          deletedHashes.push(hash);
        }
      }
    },
    { durability: 'strict' },
  );

  // Clean up expired asset registry entries on closed notebooks once their local blobs are deleted.
  if (deletedHashes.length > 0 && !step5State.cancelledByConcurrentOps) {
    const deletedSet = new Set(deletedHashes);
    for (const nbDocId of nbDocIds) {
      const nbId = nbDocId.slice(3);
      if (validlyPurgedNotebooks.has(nbId) || docs.isOpen(nbDocId) || docs.isReadOnly(nbDocId)) {
        continue;
      }
      const nbDoc = await docs.open(nbDocId);
      try {
        const nbAcc = notebookOf(nbDoc, readCtx);
        for (const asset of nbAcc.assets()) {
          if (
            deletedSet.has(asset.sha256) &&
            asset.unrefAt !== undefined &&
            asset.unrefAt <= nowMs &&
            nowMs - asset.unrefAt > BLOB_UNREF_RETENTION_MS
          ) {
            nbAcc.deleteAsset(asset.sha256, SYSTEM_ORIGIN);
          }
        }
      } finally {
        docs.release(nbDocId);
      }
      await docs.flush();
    }
  }

  return {
    deletedHashes,
    markedUnref,
    clearedUnref,
    skippedOpenNotebooks,
    deletionBlocked: false,
    cancelledByConcurrentOps: step5State.cancelledByConcurrentOps,
  };
}
