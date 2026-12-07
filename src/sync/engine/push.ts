import * as Y from 'yjs';
import { sha256Hex } from '@/lib/sha256';
import { CURRENT_SCHEMA, isDocId, pageOf, parseDocId } from '@/model';
import type { PendingUpload, SyncRecord } from '@/storage';
import { emptySyncRecord } from '@/storage';
import { buildAppProperties } from '../format/appProperties';
import { chooseCodec, type ContainerHeader, encodeContainer } from '../format/container';
import { logName, snapName } from '../format/names';
import {
  type Ctx,
  type DocSnapshot,
  ensureIdPool,
  fullState,
  hasLocalState,
  isDirty,
  nextCounter,
  readDocSnapshot,
  sortDocIds,
  takeId,
  unionIds,
} from './context';
import {
  advanceSV,
  decodeSV,
  encodeSV,
  maxSV,
  metaGet,
  metaPut,
  type FoldersRecord,
  type PendingSnap,
  readFolders,
  readPendingSnap,
  readProblem,
} from './records';
import { memorySessions, type UploadCallbacks, uploadConfirmed } from './upload';

/**
 * Push (ADR-0004 §6): every dirty doc becomes one immutable log file holding exactly the local
 * changes Drive does not have yet. A `pending` record (bytes, id, `opIdMax`, `svAfter`) is written
 * before the upload; the confirm transaction runs only after Drive reported the matching checksum
 * (S3). Snapshots (`writeSnapshot`) follow the same protocol through `pendingSnap`.
 */

export const OCTET_STREAM = 'application/octet-stream';

export function schemaOf(docId: string): number {
  const parsed = parseDocId(docId);
  return parsed === null ? 1 : CURRENT_SCHEMA[parsed.kind];
}

function maxOpId(snapshot: Pick<DocSnapshot, 'ops'>): number {
  let max = 0;
  for (const op of snapshot.ops) {
    max = Math.max(max, op.id);
  }
  return max;
}

/** Notebook id of a doc for the `nb` appProperty and purge checks (cached; pages read their meta). */
export async function resolveNotebookId(ctx: Ctx, docId: string): Promise<string | null> {
  const parsed = parseDocId(docId);
  if (parsed === null) {
    return null;
  }
  if (parsed.kind === 'nb') {
    return parsed.id;
  }
  if (parsed.kind !== 'pg') {
    return null;
  }
  const cached = ctx.nbOf.get(docId);
  if (cached !== undefined && cached !== null) {
    return cached;
  }
  const state = await ctx.deps.docStore.exportState(docId);
  if (state.byteLength === 0) {
    return null;
  }
  const scratch = new Y.Doc({ guid: docId });
  try {
    Y.applyUpdateV2(scratch, state);
    const notebookId = pageOf(scratch, ctx.deps.model).meta()?.notebookId ?? null;
    if (notebookId !== null) {
      ctx.nbOf.set(docId, notebookId);
    }
    return notebookId;
  } catch {
    return null;
  } finally {
    scratch.destroy();
  }
}

interface BuiltLog {
  readonly payload: Uint8Array;
  readonly opIdMax: number;
  readonly svAfter: Uint8Array;
}

/** §6.2: the fast path merges the unuploaded local ops; the catch-up path diffs the full state. */
export function buildLogPayload(snapshot: DocSnapshot): BuiltLog | null {
  const { sync } = snapshot;
  if (sync.compactedLocalThrough > sync.uploadedOpId) {
    const full = fullState(snapshot);
    const payload = Y.diffUpdateV2(full, encodeSV(decodeSV(sync.syncedSV)));
    return {
      payload,
      opIdMax: Math.max(maxOpId(snapshot), sync.compactedLocalThrough),
      svAfter: Y.encodeStateVectorFromUpdateV2(full),
    };
  }
  const local = snapshot.ops.filter((op) => op.local && op.id > sync.uploadedOpId);
  const [first] = local;
  if (first === undefined) {
    return null;
  }
  const payload = local.length === 1 ? first.u : Y.mergeUpdatesV2(local.map((op) => op.u));
  return { payload, opIdMax: maxOpId({ ops: local }), svAfter: advanceSV(sync.syncedSV, payload) };
}

/** May this device upload to `docId` at all? (S8: never to a newer-schema or read-only doc.) */
export function canUpload(ctx: Ctx, docId: string, sync: SyncRecord | undefined): boolean {
  if (!isDocId(docId) || ctx.deps.docStore.isReadOnly(docId)) {
    return false;
  }
  return sync === undefined || readProblem(sync.problem).newerSchema === null;
}

async function headerFor(ctx: Ctx, docId: string): Promise<ContainerHeader> {
  const nb = await resolveNotebookId(ctx, docId);
  return {
    doc: docId,
    ...(nb !== null ? { nb } : {}),
    dev: ctx.deps.deviceId,
    schema: schemaOf(docId),
    at: ctx.deps.hlc.now(),
    app: ctx.deps.device.appVersion,
  };
}

async function fileProps(
  ctx: Ctx,
  kind: 'log' | 'snap',
  docId: string,
  sha: string,
): Promise<Record<string, string>> {
  const nb = await resolveNotebookId(ctx, docId);
  return buildAppProperties({
    k: kind,
    doc: docId,
    nb: nb ?? undefined,
    dev: ctx.deps.deviceId,
    sha,
    sch: schemaOf(docId),
  });
}

/** Uploads one log for `docId` (resuming a pending one first). Returns true when a file was confirmed. */
export async function pushDoc(ctx: Ctx, docId: string): Promise<boolean> {
  const { deps } = ctx;
  const ids = ctx.folders.ids;
  if (ids === null) {
    return false;
  }
  const snapshot = await readDocSnapshot(ctx, docId);
  if (!canUpload(ctx, docId, snapshot.sync)) {
    return false;
  }
  let pending: PendingUpload | null = snapshot.sync.pending ?? null;
  const resumed = pending !== null;
  if (pending === null) {
    const built = buildLogPayload(snapshot);
    if (built === null) {
      return false;
    }
    const header = await headerFor(ctx, docId);
    const bytes = await encodeContainer(header, built.payload, {
      kind: 'log',
      codec: chooseCodec(built.payload),
    });
    await ensureIdPool(ctx, 1);
    ctx.alive();
    pending = await deps.store.tx(['sync', 'meta'], 'readwrite', async (t) => {
      const rec = (await t.objectStore('sync').get(docId)) ?? emptySyncRecord(docId);
      if (rec.pending !== undefined) {
        return rec.pending;
      }
      const fileId = await takeId(t);
      const n = await nextCounter(t);
      const next: PendingUpload = {
        fileId,
        name: logName(docId, deps.deviceId, n),
        bytes,
        opIdMax: built.opIdMax,
        svAfter: built.svAfter,
      };
      await t.objectStore('sync').put({ ...rec, pending: next });
      return next;
    });
    ctx.step('push:pending');
  }
  const current = pending;
  const sha = await sha256Hex(current.bytes);
  const callbacks: UploadCallbacks = {
    ...memorySessions(ctx),
    replaceId: async (oldId) => {
      await ensureIdPool(ctx, 1);
      ctx.alive();
      return deps.store.tx(['sync', 'meta'], 'readwrite', async (t) => {
        const rec = await t.objectStore('sync').get(docId);
        if (rec?.pending?.fileId !== oldId) {
          throw new Error('sync: pending upload changed');
        }
        const id = await takeId(t);
        await t.objectStore('sync').put({ ...rec, pending: { ...rec.pending, fileId: id } });
        return id;
      });
    },
  };
  const { fileId } = await uploadConfirmed(
    ctx,
    current.fileId,
    {
      name: current.name,
      parents: [ids.log],
      mimeType: OCTET_STREAM,
      appProperties: await fileProps(ctx, 'log', docId, sha),
      bytes: current.bytes,
      sha,
    },
    callbacks,
    resumed,
  );
  ctx.step('push:uploaded');
  ctx.alive();
  await deps.store.tx(['sync'], 'readwrite', async (t) => {
    const rec = (await t.objectStore('sync').get(docId)) ?? emptySyncRecord(docId);
    const { pending: _pending, ...rest } = rec;
    await t.objectStore('sync').put({
      ...rest,
      uploadedOpId: Math.max(rec.uploadedOpId, current.opIdMax),
      syncedSV: maxSV(rec.syncedSV, current.svAfter),
      applied: unionIds(rec.applied, [fileId]),
    });
  });
  ctx.step('push:confirmed');
  return true;
}

export interface SnapshotRequest {
  readonly forceApply: boolean;
  readonly covers?: readonly string[];
  readonly supersedes?: readonly string[];
}

async function uploadPendingSnap(
  ctx: Ctx,
  docId: string,
  snap: PendingSnap,
  resumed: boolean,
): Promise<string> {
  const { deps } = ctx;
  const ids = ctx.folders.ids;
  if (ids === null) {
    throw new Error('sync: no folder tree');
  }
  const callbacks: UploadCallbacks = {
    ...memorySessions(ctx),
    replaceId: async (oldId) => {
      await ensureIdPool(ctx, 1);
      ctx.alive();
      return deps.store.tx(['sync', 'meta'], 'readwrite', async (t) => {
        const rec = await t.objectStore('sync').get(docId);
        const existing = readPendingSnap(rec?.pendingSnap);
        if (rec === undefined || existing?.fileId !== oldId) {
          throw new Error('sync: pending snapshot changed');
        }
        const id = await takeId(t);
        await t.objectStore('sync').put({ ...rec, pendingSnap: { ...existing, fileId: id } });
        return id;
      });
    },
  };
  const { fileId } = await uploadConfirmed(
    ctx,
    snap.fileId,
    {
      name: snap.name,
      parents: [ids.snap],
      mimeType: OCTET_STREAM,
      appProperties: await fileProps(ctx, 'snap', docId, snap.sha),
      bytes: snap.bytes,
      sha: snap.sha,
    },
    callbacks,
    resumed,
  );
  ctx.step('snap:uploaded');
  ctx.alive();
  ctx.folders = await deps.store.tx(['sync', 'meta'], 'readwrite', async (t) => {
    const rec = (await t.objectStore('sync').get(docId)) ?? emptySyncRecord(docId);
    const { pendingSnap: _pendingSnap, ...rest } = rec;
    await t.objectStore('sync').put({
      ...rest,
      uploadedOpId: Math.max(rec.uploadedOpId, snap.opIdMax),
      syncedSV: maxSV(rec.syncedSV, snap.svAfter),
      applied: unionIds(rec.applied, [fileId]),
    });
    const folders = readFolders(await metaGet(t, 'sync.folders'));
    if (snap.forceApply && folders.reseed?.includes(docId) === true) {
      const reseed = folders.reseed.filter((id) => id !== docId);
      const value: FoldersRecord = { ...folders, reseed: reseed.length > 0 ? reseed : null };
      await metaPut(t, 'sync.folders', value);
      return value;
    }
    return folders;
  });
  ctx.covers.set(fileId, { covers: snap.covers, supersedes: snap.supersedes, dev: deps.deviceId });
  ctx.step('snap:confirmed');
  return fileId;
}

/**
 * Writes one snapshot of `docId` (§8.2, §10): resumes an existing `pendingSnap` first, then (unless
 * that one already satisfied the request) builds the full stored state. Compaction snapshots
 * abort when the doc is dirty; `forceApply` snapshots also back up local ops (`opIdMax`).
 * Returns the confirmed file id, or `null` when nothing was written.
 */
export async function writeSnapshot(
  ctx: Ctx,
  docId: string,
  request: SnapshotRequest,
): Promise<string | null> {
  const { deps } = ctx;
  const existing = await deps.store.tx(['sync'], 'readonly', async (t) =>
    readPendingSnap((await t.objectStore('sync').get(docId))?.pendingSnap),
  );
  if (existing !== null) {
    const fileId = await uploadPendingSnap(ctx, docId, existing, true);
    if (existing.forceApply || !request.forceApply) {
      return fileId;
    }
  }
  const snapshot = await readDocSnapshot(ctx, docId);
  if (!hasLocalState(snapshot) || !canUpload(ctx, docId, snapshot.sync)) {
    return null;
  }
  if (!request.forceApply && isDirty(snapshot)) {
    return null;
  }
  const full = fullState(snapshot);
  const covers = request.forceApply ? [] : [...(request.covers ?? [])];
  const supersedes = request.forceApply ? [] : [...(request.supersedes ?? [])];
  const header: ContainerHeader = {
    ...(await headerFor(ctx, docId)),
    covers,
    supersedes,
    ...(request.forceApply ? { forceApply: true } : {}),
  };
  const bytes = await encodeContainer(header, full, { kind: 'snap', codec: chooseCodec(full) });
  const sha = await sha256Hex(bytes);
  const opIdMax = request.forceApply
    ? Math.max(maxOpId(snapshot), snapshot.sync.compactedLocalThrough)
    : 0;
  const svAfter = Y.encodeStateVectorFromUpdateV2(full);
  await ensureIdPool(ctx, 1);
  ctx.alive();
  const pendingSnap = await deps.store.tx(['sync', 'meta'], 'readwrite', async (t) => {
    const rec = (await t.objectStore('sync').get(docId)) ?? emptySyncRecord(docId);
    const raced = readPendingSnap(rec.pendingSnap);
    if (raced !== null) {
      return raced;
    }
    const fileId = await takeId(t);
    const n = await nextCounter(t);
    const value: PendingSnap = {
      fileId,
      name: snapName(docId, deps.deviceId, n),
      bytes,
      sha,
      covers,
      supersedes,
      forceApply: request.forceApply,
      opIdMax,
      svAfter,
    };
    await t.objectStore('sync').put({ ...rec, pendingSnap: value });
    return value;
  });
  ctx.step('snap:pending');
  return uploadPendingSnap(ctx, docId, pendingSnap, false);
}

/** Docs with unuploaded local changes or a pending log upload (§6.1), in push order. */
export async function listDirtyDocs(ctx: Ctx): Promise<string[]> {
  const { ops, syncs } = await ctx.deps.store.tx(['ops', 'sync'], 'readonly', async (t) => {
    const [allOps, allSyncs] = await Promise.all([
      t.objectStore('ops').getAll(),
      t.objectStore('sync').getAll(),
    ]);
    return { ops: allOps, syncs: allSyncs };
  });
  const byDoc = new Map(syncs.map((rec) => [rec.docId, rec]));
  const dirty = new Set<string>();
  for (const op of ops) {
    if (op.local && op.id !== undefined && op.id > (byDoc.get(op.docId)?.uploadedOpId ?? 0)) {
      dirty.add(op.docId);
    }
  }
  for (const rec of syncs) {
    if (rec.compactedLocalThrough > rec.uploadedOpId || rec.pending !== undefined) {
      dirty.add(rec.docId);
    }
  }
  return sortDocIds(dirty, ctx);
}

export interface PushResult {
  readonly uploaded: number;
  /** Docs still dirty afterwards (skipped, deferred or failed). */
  readonly remaining: number;
}

/**
 * One push pass (§6.6): re-seed snapshots first, then every dirty doc in order (lib, prefs, nb:*,
 * pg:*), skipping read-only and newer-schema docs and docs of notebooks whose blobs failed.
 * Uploads are sequential (deviation from "≤ 2 in parallel", recorded in the B11 note).
 */
export async function pushDocs(
  ctx: Ctx,
  deferredNotebooks: ReadonlySet<string>,
): Promise<PushResult> {
  let uploaded = 0;
  let remaining = 0;
  const reseed = ctx.folders.reseed ?? [];
  for (const docId of reseed) {
    ctx.alive();
    const reseedNb = await resolveNotebookId(ctx, docId);
    if (reseedNb !== null && deferredNotebooks.has(reseedNb)) {
      // Its blobs are not on Drive yet (§6.6 "owned blobs first"): keep it in `reseed`.
      remaining++;
      continue;
    }
    const written = await writeSnapshot(ctx, docId, { forceApply: true });
    if (written === null) {
      await dropReseed(ctx, docId);
    } else {
      uploaded++;
    }
  }
  const dirty = await listDirtyDocs(ctx);
  for (const docId of dirty) {
    ctx.alive();
    const nb = await resolveNotebookId(ctx, docId);
    if (nb !== null && deferredNotebooks.has(nb)) {
      remaining++;
      continue;
    }
    if (await pushDoc(ctx, docId)) {
      uploaded++;
    }
  }
  return { uploaded, remaining };
}

async function dropReseed(ctx: Ctx, docId: string): Promise<void> {
  ctx.alive();
  ctx.folders = await ctx.deps.store.tx(['meta'], 'readwrite', async (t) => {
    const folders = readFolders(await metaGet(t, 'sync.folders'));
    const reseed = (folders.reseed ?? []).filter((id) => id !== docId);
    const value = { ...folders, reseed: reseed.length > 0 ? reseed : null };
    await metaPut(t, 'sync.folders', value);
    return value;
  });
}
