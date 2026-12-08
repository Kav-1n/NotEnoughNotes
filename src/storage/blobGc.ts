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
  type RegisterAssetInput,
  SYSTEM_ORIGIN,
  TRASH_RETENTION_MS,
} from '@/model';
import type { DocStore } from './docStore';
import type { BlobSyncRecord, LocalStore, SyncRecord } from './types';
import { isLocalVersionKey, readLocalVersionAt } from './versions';

/**
 * Local content-addressed blob garbage collection in the `compaction` lane
 * (ADR-0003 §6, ARCHITECTURE §6.3, B2 §6, Invariant D5, B2-fix Ruling 4).
 * - Walks `docs` with a cursor one record at a time and streams `ops` per doc via `byDoc`,
 *   yielding between docs in the `compaction` lane so it never holds all records at once.
 * - Reads blob metadata via key cursors on `blobs.byTouchedAt` without loading blob data bytes.
 * - Holds a notebook whose remote state sync has not fully applied: it stamps no `unrefAt` and
 *   loses no blob or registry entry meanwhile (B11-fix ruling 7, see `syncHoldsDoc`).
 * - Re-registers a blob a notebook references without a registry entry when the bytes are stored
 *   here (another device removed the entry while this one was offline; B11-fix ruling 7).
 * - Keeps every blob a local version row references (B11v V2): step 1 walks `versions` with a cursor
 *   through the V3 validator and records the scanned keys; a malformed row blocks deletion, and a key
 *   that was not scanned cancels step 5. Rows are immutable, so one deleted meanwhile is safe.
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
  /** Notebooks held by unapplied remote state (B11-fix ruling 7). */
  readonly heldNotebooks: readonly string[];
  /** Referenced blobs registered again from their local bytes (B11-fix ruling 7). */
  readonly reregistered: readonly string[];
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

async function yieldGcSlice(scheduler: Scheduler, label: string): Promise<void> {
  await scheduler.enqueue({
    lane: 'compaction',
    label,
    run(): boolean {
      return false;
    },
  });
}

async function loadSingleScratchDoc(
  store: LocalStore,
  docId: string,
  watermarks: Map<string, StoredDocWatermark>,
): Promise<{ readonly ok: true; readonly doc: Y.Doc } | { readonly ok: false }> {
  const scratch = new Y.Doc({ guid: docId, gc: true });
  try {
    const outcome = await store.tx(['docs', 'ops'], 'readonly', async (tx) => {
      const docRec = await tx.objectStore('docs').get(docId);
      let maxOpId = 0;
      if (docRec !== undefined) {
        if (!(docRec.state instanceof Uint8Array)) {
          return { ok: false as const };
        }
        try {
          Y.applyUpdateV2(scratch, docRec.state, LOAD_ORIGIN);
        } catch {
          return { ok: false as const };
        }
      }

      const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
      let cursor = await tx.objectStore('ops').index('byDoc').openCursor(range);
      while (cursor !== null) {
        const op = cursor.value;
        maxOpId = cursor.primaryKey;
        if (!(op.u instanceof Uint8Array)) {
          return { ok: false as const };
        }
        try {
          Y.applyUpdateV2(scratch, op.u, LOAD_ORIGIN);
        } catch {
          return { ok: false as const };
        }
        cursor = await cursor.continue();
      }

      if (!watermarks.has(docId)) {
        watermarks.set(docId, {
          docId,
          throughOpId: docRec?.throughOpId,
          maxOpId,
        });
      }
      return { ok: true as const };
    });

    if (!outcome.ok) {
      scratch.destroy();
      return { ok: false };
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

/** Item blobs with the asset kind a re-registration would use (the item's `kind`, else `image`). */
function collectPageBlobKinds(pageDoc: Y.Doc, out: Map<string, string>): void {
  const itemsMap = pageDoc.getMap<unknown>('items');
  itemsMap.forEach((raw) => {
    if (raw instanceof Y.Map) {
      const item = raw as Y.Map<unknown>;
      const blob = item.get('blob');
      if (typeof blob === 'string' && blob.length > 0) {
        const kind = item.get('kind');
        out.set(blob, typeof kind === 'string' && kind.length > 0 ? kind : 'image');
      }
    }
  });
}

/**
 * Whether sync state shows remote content of a doc that this device has not applied (B11-fix
 * ruling 7): a problem (quarantined, unsupported or newer-schema files), a pending log or snapshot
 * upload, or listed Drive files not applied yet. Storage reads only presence; `src/sync` owns the
 * values. A page without any sync record (a blank page has no doc anywhere) holds nothing.
 */
function syncHoldsDoc(rec: SyncRecord | undefined): boolean {
  if (rec === undefined) {
    return false;
  }
  return (
    (rec.problem !== undefined && rec.problem !== null) ||
    rec.pending !== undefined ||
    (rec.pendingSnap !== undefined && rec.pendingSnap !== null) ||
    (rec.unapplied !== undefined && rec.unapplied.length > 0)
  );
}

/** One read of the sync records of a notebook's `nb:` doc and its pages (key lookups only). */
async function syncHoldsNotebook(store: LocalStore, docIds: readonly string[]): Promise<boolean> {
  return store.tx(['sync'], 'readonly', async (tx) => {
    const syncStore = tx.objectStore('sync');
    for (const docId of docIds) {
      if (syncHoldsDoc(await syncStore.get(docId))) {
        return true;
      }
    }
    return false;
  });
}

/**
 * Registry inputs for blobs a notebook references without an entry, from the local blob records
 * (B11-fix ruling 7). Only blobs stored here qualify. This rare repair reads each record once (a
 * `Blob` handle, or the bytes under the WebKit `Uint8Array` fallback).
 */
async function readLocalAssets(
  store: LocalStore,
  refs: readonly (readonly [string, string])[],
): Promise<RegisterAssetInput[]> {
  return store.tx(['blobs'], 'readonly', async (tx) => {
    const out: RegisterAssetInput[] = [];
    for (const [sha256, kind] of refs) {
      const rec = await tx.objectStore('blobs').get(sha256);
      if (rec !== undefined) {
        out.push({ sha256, kind, mime: rec.mime, bytes: rec.bytes });
      }
    }
    return out;
  });
}

export async function runBlobGc(options: RunBlobGcOptions): Promise<BlobGcReport> {
  const { store, docs, scheduler, clock } = options;
  const nowMs = clock.now();

  // Step 1: walk `docs` one record at a time with a cursor and `ops.byDoc` with key cursors
  // to record lightweight watermarks without holding doc states or op values in memory (Ruling 4).
  const watermarks = new Map<string, StoredDocWatermark>();
  const versionsScan = await store.tx(['docs', 'ops', 'versions'], 'readonly', async (tx) => {
    // B11v (V2): the blobs of every valid version row join the referenced set, recorded per notebook so the rows of
    // a validly purged notebook drop out after the `lib` scan (fix round 1); a malformed row blocks deletion unless
    // its notebook is validly purged. Values are read one row at a time (a row's `docs` stays an out-of-line `Blob`).
    const versionHashesByNotebook = new Map<string, Set<string>>();
    const versionKeys = new Set<string>();
    const malformedNotebooks = new Set<string>();
    let malformedUnkeyed = false;
    let versionCursor = await tx.objectStore('versions').openCursor();
    while (versionCursor !== null) {
      const key: unknown = versionCursor.key;
      const row = readLocalVersionAt(key, versionCursor.value);
      if (row === null) {
        if (isLocalVersionKey(key)) {
          malformedNotebooks.add(key[0]);
        } else {
          malformedUnkeyed = true;
        }
      } else {
        let hashes = versionHashesByNotebook.get(row.notebookId);
        if (hashes === undefined) {
          hashes = new Set<string>();
          versionHashesByNotebook.set(row.notebookId, hashes);
        }
        for (const hash of row.blobs) {
          hashes.add(hash);
        }
      }
      versionKeys.add(JSON.stringify(key));
      versionCursor = await versionCursor.continue();
    }

    const throughOpByDoc = new Map<string, number | undefined>();
    let docCursor = await tx.objectStore('docs').openCursor();
    while (docCursor !== null) {
      const rec = docCursor.value;
      throughOpByDoc.set(rec.docId, rec.throughOpId);
      docCursor = await docCursor.continue();
    }

    const opDocIds: string[] = [];
    const byDoc = tx.objectStore('ops').index('byDoc');
    let uniqueCursor = await byDoc.openKeyCursor(null, 'nextunique');
    while (uniqueCursor !== null) {
      const rawDocId = uniqueCursor.key[0];
      opDocIds.push(rawDocId);
      uniqueCursor = await uniqueCursor.continue([rawDocId, Number.MAX_VALUE]);
    }

    const maxOpByDoc = new Map<string, number>();
    for (const docId of opDocIds) {
      const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
      const newest = await byDoc.openKeyCursor(range, 'prev');
      if (newest !== null) {
        maxOpByDoc.set(docId, newest.primaryKey);
      }
    }

    const allDocIds = new Set<string>([...throughOpByDoc.keys(), ...opDocIds]);
    for (const docId of allDocIds) {
      watermarks.set(docId, {
        docId,
        throughOpId: throughOpByDoc.get(docId),
        maxOpId: maxOpByDoc.get(docId) ?? 0,
      });
    }

    return { versionHashesByNotebook, versionKeys, malformedNotebooks, malformedUnkeyed };
  });

  const allStoredDocIds = new Set<string>(watermarks.keys());

  const readCtx: ModelContext = {
    origins: createOriginRegistry(),
    hlc: createHlc({ clock }),
    clock,
    ids: createIdFactory(),
    deviceId: 'gc-scanner',
    isReadOnly: (id) => docs.isReadOnly(id),
  };

  let deletionBlocked = versionsScan.malformedUnkeyed;
  const validlyPurgedNotebooks = new Set<string>();

  if (allStoredDocIds.has('lib')) {
    await yieldGcSlice(scheduler, 'blobGc.scanLib');
    if (docs.isReadOnly('lib')) {
      deletionBlocked = true;
    } else {
      const libScratch = await loadSingleScratchDoc(store, 'lib', watermarks);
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

  // B11v fix round 1: the rows of a validly purged notebook (left behind by a purge from before the fix, or by one
  // whose row delete failed) reference nothing and their malformed rows block nothing; the boot prune deletes them.
  // Without a readable `lib` no notebook counts as purged, so every row keeps its blobs.
  const versionHashes = new Set<string>();
  for (const [notebookId, hashes] of versionsScan.versionHashesByNotebook) {
    if (!validlyPurgedNotebooks.has(notebookId)) {
      for (const hash of hashes) {
        versionHashes.add(hash);
      }
    }
  }
  for (const notebookId of versionsScan.malformedNotebooks) {
    if (!validlyPurgedNotebooks.has(notebookId)) {
      deletionBlocked = true;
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
  const registryUnrefAges = new Map<string, (number | undefined)[]>();
  const skippedOpenNotebooks: string[] = [];
  const heldNotebooks: string[] = [];

  interface PendingRegistryMutation {
    readonly nbDocId: `nb:${string}`;
    readonly toMarkUnref: readonly string[];
    readonly toClearUnref: readonly string[];
    readonly toRegister: readonly RegisterAssetInput[];
  }
  const pendingMutations: PendingRegistryMutation[] = [];
  const visitedPgDocIds = new Set<`pg:${string}`>();

  // Step 2: scan stored `nb:` and `pg:` docs one record at a time, yielding between docs in `compaction`.
  for (const nbDocId of nbDocIds) {
    await yieldGcSlice(scheduler, 'blobGc.scanNotebooks');
    const nbId = nbDocId.slice(3);

    if (docs.isReadOnly(nbDocId)) {
      deletionBlocked = true;
      continue;
    }

    const nbScratch = await loadSingleScratchDoc(store, nbDocId, watermarks);
    if (!nbScratch.ok) {
      deletionBlocked = true;
      continue;
    }

    let allPages: ReturnType<ReturnType<typeof notebookOf>['pages']['list']>;
    let allRecordings: ReturnType<ReturnType<typeof notebookOf>['recordings']['list']>;
    let allAssets: ReturnType<ReturnType<typeof notebookOf>['assets']>;
    let newerNbSchema: boolean;

    try {
      newerNbSchema = isScratchNewerSchema(nbScratch.doc, 'nb');
      const nbAcc = notebookOf(nbScratch.doc, readCtx);
      allPages = nbAcc.pages.list({ includeTrashed: true, includePurged: true });
      allRecordings = nbAcc.recordings.list({ includeTrashed: true, includePurged: true });
      allAssets = nbAcc.assets();
    } finally {
      nbScratch.doc.destroy();
    }

    if (newerNbSchema) {
      deletionBlocked = true;
      continue;
    }

    if (validlyPurgedNotebooks.has(nbId)) {
      continue;
    }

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
      for (const asset of allAssets) {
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
          await yieldGcSlice(scheduler, 'blobGc.scanPage');
          const pgScratch = await loadSingleScratchDoc(store, pgId, watermarks);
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
      for (const rec of allRecordings) {
        if (!isPurgeValid(rec)) {
          for (const seg of rec.segments) {
            protectedByOpenNotebook.add(seg.blob);
          }
        }
      }
      continue;
    }

    const nbRefs = new Map<string, string>(); // sha -> asset kind for a re-registration
    // B11-fix ruling 7: remote state sync has not applied (on the `nb:` doc, which may list more
    // pages, or on any page) may reference blobs this device cannot see yet.
    let held = await syncHoldsNotebook(store, [
      nbDocId,
      ...allPages.filter((p) => !isPurgeValid(p)).map((p) => pageDocId(p.id)),
    ]);
    for (const p of allPages) {
      const pgId = pageDocId(p.id);
      visitedPgDocIds.add(pgId);
      if (isPurgeValid(p)) {
        continue;
      }
      if (p.pdf !== undefined && p.pdf.blob.length > 0) {
        nbRefs.set(p.pdf.blob, 'pdf');
        globalReferencedHashes.add(p.pdf.blob);
      }
      const templateBlob = extractTemplateBlobHash(p.template);
      if (templateBlob !== null) {
        nbRefs.set(templateBlob, 'template');
        globalReferencedHashes.add(templateBlob);
      }
      if (allStoredDocIds.has(pgId)) {
        await yieldGcSlice(scheduler, 'blobGc.scanPage');
        // A page whose references cannot be read holds the notebook too (B11-fix ruling 7).
        if (docs.isReadOnly(pgId)) {
          deletionBlocked = true;
          held = true;
          continue;
        }
        const pgScratch = await loadSingleScratchDoc(store, pgId, watermarks);
        if (!pgScratch.ok) {
          deletionBlocked = true;
          held = true;
          continue;
        }
        try {
          if (isScratchNewerSchema(pgScratch.doc, 'pg')) {
            deletionBlocked = true;
            held = true;
            continue;
          }
          const pageBlobs = new Map<string, string>();
          collectPageBlobKinds(pgScratch.doc, pageBlobs);
          for (const [sha, kind] of pageBlobs) {
            nbRefs.set(sha, kind);
            globalReferencedHashes.add(sha);
          }
        } finally {
          pgScratch.doc.destroy();
        }
      }
    }

    for (const rec of allRecordings) {
      if (isPurgeValid(rec)) {
        continue;
      }
      for (const seg of rec.segments) {
        if (seg.blob.length > 0) {
          nbRefs.set(seg.blob, 'audio');
          globalReferencedHashes.add(seg.blob);
        }
      }
    }

    const toMarkUnref: string[] = [];
    const toClearUnref: string[] = [];
    if (held) {
      heldNotebooks.push(nbId);
    }

    for (const asset of allAssets) {
      const referencedInNb = nbRefs.has(asset.sha256);
      let effectiveUnrefAt = asset.unrefAt;
      if (referencedInNb) {
        if (asset.unrefAt !== undefined) {
          toClearUnref.push(asset.sha256);
        }
        effectiveUnrefAt = undefined;
      } else if (held) {
        // Held: no new stamp, and no entry of this notebook expires meanwhile (ruling 7).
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

    // A reference without a registry entry (another device's GC removed it while this device was
    // offline) is registered again from the local bytes, so the blob stays live (ruling 7).
    const registered = new Set(allAssets.map((asset) => asset.sha256));
    const unregistered = [...nbRefs].filter(([sha]) => !registered.has(sha));
    const toRegister = unregistered.length > 0 ? await readLocalAssets(store, unregistered) : [];

    if (toMarkUnref.length > 0 || toClearUnref.length > 0 || toRegister.length > 0) {
      pendingMutations.push({
        nbDocId,
        toMarkUnref,
        toClearUnref,
        toRegister,
      });
    }
  }

  // Also scan any unlinked/orphan `pg:` docs one at a time, yielding between docs.
  const orphanPgIds = [...allPgDocIds].filter((id) => !visitedPgDocIds.has(id));
  for (const pgId of orphanPgIds) {
    await yieldGcSlice(scheduler, 'blobGc.scanOrphanPages');
    if (docs.isOpen(pgId) || docs.isReadOnly(pgId)) {
      deletionBlocked = true;
      continue;
    }
    const pgScratch = await loadSingleScratchDoc(store, pgId, watermarks);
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
  }

  // Ensure at least one `compaction`-lane slice ran even when the DB has 0 docs.
  if (!allStoredDocIds.has('lib') && nbDocIds.length === 0 && orphanPgIds.length === 0) {
    await yieldGcSlice(scheduler, 'blobGc.idle');
  }

  // Step 3: apply re-registrations and `markUnref` / `clearUnref` registry updates (`system`
  // origin) on closed notebooks.
  const markedUnref: string[] = [];
  const clearedUnref: string[] = [];
  const reregistered: string[] = [];

  for (const mut of pendingMutations) {
    if (docs.isOpen(mut.nbDocId) || docs.isReadOnly(mut.nbDocId)) {
      continue;
    }
    const nbDoc = await docs.open(mut.nbDocId);
    try {
      const nbAcc = notebookOf(nbDoc, readCtx);
      for (const input of mut.toRegister) {
        if (nbAcc.asset(input.sha256) === null) {
          nbAcc.registerAsset(input, SYSTEM_ORIGIN);
          reregistered.push(input.sha256);
        }
      }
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

    // Refresh watermark for `mut.nbDocId` via key cursor (no `getAll`) to account for our own `'system'` registry update.
    const updatedWm = await store.tx(['docs', 'ops'], 'readonly', async (tx) => {
      const docRec = await tx.objectStore('docs').get(mut.nbDocId);
      const range = IDBKeyRange.bound([mut.nbDocId, 0], [mut.nbDocId, Number.MAX_SAFE_INTEGER]);
      const newest = await tx.objectStore('ops').index('byDoc').openKeyCursor(range, 'prev');
      const maxOpId = newest !== null ? newest.primaryKey : 0;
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
      heldNotebooks,
      reregistered,
    };
  }

  // Step 4: read blob metadata (`[hash, touchedAt]`) via key cursor on `blobs.byTouchedAt` (zero blob data bytes loaded!).
  const blobMetaEntries = await store.tx(['blobs'], 'readonly', async (tx) => {
    const entries: { readonly hash: string; readonly touchedAt: number }[] = [];
    let cursor = await tx.objectStore('blobs').index('byTouchedAt').openKeyCursor();
    while (cursor !== null) {
      const [hash, touchedAt] = cursor.key;
      entries.push({ hash, touchedAt });
      cursor = await cursor.continue();
    }
    return entries;
  });

  const candidateHashes: string[] = [];

  for (const blobMeta of blobMetaEntries) {
    const { hash, touchedAt } = blobMeta;

    // 1. Referenced in any live/trashed item, PDF/custom-template background, recording, or pinned -> keep!
    if (
      globalReferencedHashes.has(hash) ||
      protectedByOpenNotebook.has(hash) ||
      pinnedHashes.has(hash) ||
      versionHashes.has(hash)
    ) {
      continue;
    }

    // 2. `touchedAt` must be > 24 h old (non-future).
    if (!(touchedAt <= nowMs && nowMs - touchedAt > BLOB_TOUCHED_GRACE_MS)) {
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
    let allowed: boolean;
    if (options.canCollect !== undefined) {
      allowed = await options.canCollect(hash);
    } else {
      const syncRec = await store.tx(['blobSync'], 'readonly', async (tx) =>
        tx.objectStore('blobSync').get(hash),
      );
      allowed = defaultCanCollectFromSyncRecord(syncRec);
    }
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
      heldNotebooks,
      reregistered,
    };
  }

  // Step 5: atomic delete re-checking that no unscanned `versions` row appeared (B11v V2) and that
  // scanned docs gained no ops (key cursors, no `getAll`).
  const step5State = { cancelledByConcurrentOps: false };
  const deletedHashes: string[] = [];

  await store.tx(
    ['blobs', 'docs', 'ops', 'versions'],
    'readwrite',
    async (tx) => {
      let versionKeyCursor = await tx.objectStore('versions').openKeyCursor();
      while (versionKeyCursor !== null) {
        const key: unknown = versionKeyCursor.key;
        if (!isLocalVersionKey(key) || !versionsScan.versionKeys.has(JSON.stringify(key))) {
          step5State.cancelledByConcurrentOps = true;
          return;
        }
        versionKeyCursor = await versionKeyCursor.continue();
      }

      let docKeyCursor = await tx.objectStore('docs').openKeyCursor();
      while (docKeyCursor !== null) {
        if (!watermarks.has(docKeyCursor.key)) {
          step5State.cancelledByConcurrentOps = true;
          return;
        }
        docKeyCursor = await docKeyCursor.continue();
      }

      const byDoc = tx.objectStore('ops').index('byDoc');
      let opUniqueCursor = await byDoc.openKeyCursor(null, 'nextunique');
      while (opUniqueCursor !== null) {
        const rawDocId = opUniqueCursor.key[0];
        if (!watermarks.has(rawDocId)) {
          step5State.cancelledByConcurrentOps = true;
          return;
        }
        opUniqueCursor = await opUniqueCursor.continue([rawDocId, Number.MAX_VALUE]);
      }

      for (const [docId, wm] of watermarks) {
        const range = IDBKeyRange.bound([docId, 0], [docId, Number.MAX_SAFE_INTEGER]);
        const newestCursor = await byDoc.openKeyCursor(range, 'prev');
        const currentMaxOp = newestCursor !== null ? newestCursor.primaryKey : 0;
        if (currentMaxOp > wm.maxOpId) {
          step5State.cancelledByConcurrentOps = true;
          return;
        }
        const currentDoc = await tx.objectStore('docs').get(docId);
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
      const byTouchedAt = blobsStore.index('byTouchedAt');
      for (const hash of candidateHashes) {
        const metaRange = IDBKeyRange.bound([hash, -Infinity], [hash, Number.MAX_VALUE]);
        const metaCursor = await byTouchedAt.openKeyCursor(metaRange);
        if (metaCursor !== null) {
          const currentTouchedAt = metaCursor.key[1];
          if (currentTouchedAt <= nowMs && nowMs - currentTouchedAt > BLOB_TOUCHED_GRACE_MS) {
            await blobsStore.delete(hash);
            deletedHashes.push(hash);
          }
        }
      }
    },
    { durability: 'strict' },
  );

  // Clean up expired asset registry entries on closed notebooks once their local blobs are deleted.
  // A held notebook keeps every entry (B11-fix ruling 7).
  if (deletedHashes.length > 0 && !step5State.cancelledByConcurrentOps) {
    const deletedSet = new Set(deletedHashes);
    const heldSet = new Set(heldNotebooks);
    for (const nbDocId of nbDocIds) {
      const nbId = nbDocId.slice(3);
      if (
        validlyPurgedNotebooks.has(nbId) ||
        heldSet.has(nbId) ||
        docs.isOpen(nbDocId) ||
        docs.isReadOnly(nbDocId)
      ) {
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
    heldNotebooks,
    reregistered,
  };
}
