import * as Y from 'yjs';
import { sha256Hex } from '@/lib/sha256';
import { CURRENT_SCHEMA, isDocId, pageOf, parseDocId } from '@/model';
import type { PendingUpload, SyncRecord } from '@/storage';
import { emptySyncRecord, pendingOpStats, readDocOps } from '@/storage';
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
  settleForeignOps,
  settleForeignOpsInTx,
  sortDocIds,
  takeId,
  unionIds,
} from './context';
import {
  advanceSV,
  blockingSchema,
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

/**
 * May this device upload to `docId` at all? (S8: never to a newer-schema or read-only doc. A newer
 * schema this build reads, after an app update, no longer counts: `blockingSchema`.)
 */
export function canUpload(ctx: Ctx, docId: string, sync: SyncRecord | undefined): boolean {
  if (!isDocId(docId) || ctx.deps.docStore.isReadOnly(docId)) {
    return false;
  }
  return sync === undefined || blockingSchema(docId, readProblem(sync.problem)) === null;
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

/**
 * What one log or snapshot write did. `readOnly`: the doc has local state this build may not write
 * (a read-only or newer-schema doc, S8); it is written once it can be (B11-fix ruling 13).
 */
export type WriteOutcome = 'confirmed' | 'skipped' | 'deferred' | 'readOnly';

/**
 * Runs after a payload was read from the store and before it is committed as pending; `false`
 * defers the write. The push uses it for "owned blobs first" (§6.6): every asset-registry entry
 * in a notebook payload gets its blob row and upload before the payload can reach Drive, even
 * when the asset was registered while the pass was already running.
 */
export type WriteGate = () => Promise<boolean>;

/**
 * Uploads one log for `docId` (resuming a pending one first, which skips `gate`: that payload
 * passed it when it was built).
 */
export async function pushDoc(ctx: Ctx, docId: string, gate?: WriteGate): Promise<WriteOutcome> {
  const { deps } = ctx;
  const ids = ctx.folders.ids;
  if (ids === null) {
    return 'skipped';
  }
  const snapshot = await readDocSnapshot(ctx, docId);
  if (!canUpload(ctx, docId, snapshot.sync)) {
    return 'skipped';
  }
  let pending: PendingUpload | null = snapshot.sync.pending ?? null;
  const resumed = pending !== null;
  if (pending === null) {
    const built = buildLogPayload(snapshot);
    if (built === null) {
      return 'skipped';
    }
    if (gate !== undefined && !(await gate())) {
      return 'deferred';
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
  await deps.store.tx(['ops', 'sync'], 'readwrite', async (t) => {
    const rec = (await t.objectStore('sync').get(docId)) ?? emptySyncRecord(docId);
    const { pending: _pending, ...rest } = rec;
    await t.objectStore('sync').put({
      ...rest,
      uploadedOpId: Math.max(rec.uploadedOpId, current.opIdMax),
      syncedSV: maxSV(rec.syncedSV, current.svAfter),
      applied: unionIds(rec.applied, [fileId]),
    });
    // Ruling 9: remote ops applied during the upload leave nothing pending after the confirm.
    await settleForeignOpsInTx(t, docId);
  });
  ctx.step('push:confirmed');
  if (resumed) {
    // The resumed payload predates every later edit, and edits made while no cycle could run (a
    // crash, missing permission, a closed gate) trigger nothing more: push them in this pass
    // instead of after the next poll. One level deep at most: `pending` was just cleared.
    const next = await pushDoc(ctx, docId, gate);
    return next === 'deferred' ? 'deferred' : 'confirmed';
  }
  return 'confirmed';
}

export interface SnapshotRequest {
  readonly forceApply: boolean;
  readonly covers?: readonly string[];
  readonly supersedes?: readonly string[];
  /** Checked after the state is read, before a new snapshot is committed as pending. */
  readonly gate?: WriteGate | undefined;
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
  ctx.folders = await deps.store.tx(['ops', 'sync', 'meta'], 'readwrite', async (t) => {
    const rec = (await t.objectStore('sync').get(docId)) ?? emptySyncRecord(docId);
    const { pendingSnap: _pendingSnap, ...rest } = rec;
    await t.objectStore('sync').put({
      ...rest,
      uploadedOpId: Math.max(rec.uploadedOpId, snap.opIdMax),
      syncedSV: maxSV(rec.syncedSV, snap.svAfter),
      applied: unionIds(rec.applied, [fileId]),
    });
    // A pending snapshot holds the mark (ruling 9): settle what arrived meanwhile now.
    await settleForeignOpsInTx(t, docId);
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
 * `confirmed` once a snapshot satisfying the request is on Drive, `skipped` when there was
 * nothing to write, `readOnly` when the doc has local state this build may not write, `deferred`
 * when the request's gate held it back.
 */
export async function writeSnapshot(
  ctx: Ctx,
  docId: string,
  request: SnapshotRequest,
): Promise<WriteOutcome> {
  const { deps } = ctx;
  const existing = await deps.store.tx(['sync'], 'readonly', async (t) =>
    readPendingSnap((await t.objectStore('sync').get(docId))?.pendingSnap),
  );
  if (existing !== null) {
    await uploadPendingSnap(ctx, docId, existing, true);
    if (existing.forceApply || !request.forceApply) {
      return 'confirmed';
    }
  }
  const snapshot = await readDocSnapshot(ctx, docId);
  if (!hasLocalState(snapshot)) {
    return 'skipped';
  }
  if (!canUpload(ctx, docId, snapshot.sync)) {
    return 'readOnly';
  }
  if (!request.forceApply && isDirty(snapshot)) {
    return 'skipped';
  }
  if (request.gate !== undefined && !(await request.gate())) {
    return 'deferred';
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
  await uploadPendingSnap(ctx, docId, pendingSnap, false);
  return 'confirmed';
}

/**
 * Docs with unuploaded local changes or a pending log upload (§6.1), in push order. Reads only
 * index keys and sync records for the whole store (B11-fix ruling 9): a doc with ops above its mark
 * and no pending upload or catch-up is settled first (`settleForeignOps`, which reads only that
 * doc's ops above the mark), so remote and seed ops stop counting and only local ops make it dirty.
 */
export async function listDirtyDocs(ctx: Ctx): Promise<string[]> {
  ctx.alive();
  const { syncs, stats } = await ctx.deps.store.tx(['ops', 'sync'], 'readonly', async (t) => {
    const all = await t.objectStore('sync').getAll();
    const marks = new Map(all.map((rec) => [rec.docId, rec.uploadedOpId]));
    return { syncs: all, stats: await pendingOpStats(t, marks) };
  });
  const dirty = new Set<string>();
  for (const rec of syncs) {
    if (rec.compactedLocalThrough > rec.uploadedOpId || rec.pending !== undefined) {
      dirty.add(rec.docId);
    }
  }
  for (const [docId, stat] of stats) {
    if (stat.above > 0 && !dirty.has(docId) && (await settleForeignOps(ctx, docId)) === 'dirty') {
      dirty.add(docId);
    }
  }
  return sortDocIds(dirty, ctx);
}

/**
 * The start pass (B11-fix ruling 9), once per leadership before anything else: moves the marks of
 * docs with a confirmed Drive file (`applied`) past remote ops still above them (stored by an older
 * version, or a stop between an apply and its settle). A doc without a confirmed file, or awaiting
 * a re-seed, keeps its mark here; the push pass decides about it.
 */
export async function settleMarksAtStart(ctx: Ctx): Promise<void> {
  ctx.alive();
  const docIds = await ctx.deps.store.tx(['ops', 'sync', 'meta'], 'readonly', async (t) => {
    const syncs = await t.objectStore('sync').getAll();
    const reseed = new Set(readFolders(await metaGet(t, 'sync.folders')).reseed ?? []);
    const marks = new Map(syncs.map((rec) => [rec.docId, rec.uploadedOpId]));
    const stats = await pendingOpStats(t, marks);
    return syncs
      .filter(
        (rec) =>
          rec.applied.length > 0 &&
          !reseed.has(rec.docId) &&
          (stats.get(rec.docId)?.above ?? 0) > 0,
      )
      .map((rec) => rec.docId);
  });
  for (const docId of docIds) {
    await settleForeignOps(ctx, docId, { confirmedOnly: true });
  }
}

/**
 * Bytes of `docId`'s local ops above its mark, for the §6.2 256 KB trigger (B11-fix ruling 9): reads
 * the doc's sync record and only its ops above the mark.
 */
export function pendingLocalBytes(ctx: Ctx, docId: string): Promise<number> {
  return ctx.deps.store.tx(['ops', 'sync'], 'readonly', async (t) => {
    const mark = (await t.objectStore('sync').get(docId))?.uploadedOpId ?? 0;
    let bytes = 0;
    for (const op of await readDocOps(t, docId, { afterId: mark })) {
      if (op.local) {
        bytes += op.u.byteLength;
      }
    }
    return bytes;
  });
}

export interface PushResult {
  readonly uploaded: number;
  /** Docs still dirty afterwards (skipped, deferred or failed). */
  readonly remaining: number;
}

export interface PushOptions {
  /**
   * The gate of every notebook doc's log or re-seed snapshot (§6.6 "owned blobs first", see
   * `WriteGate`); `false` defers the notebook and its pages to the next pass.
   */
  readonly beforeNotebook?: (notebookId: string) => Promise<boolean>;
}

/**
 * One push pass (§6.6): re-seed snapshots first, then every dirty doc in order (lib, prefs, nb:*,
 * pg:*), skipping read-only and newer-schema docs and docs of notebooks whose blobs failed
 * (`deferredNotebooks`, plus every notebook whose gate fails during the pass).
 * Uploads are sequential (deviation from "≤ 2 in parallel", recorded in the B11 note).
 */
export async function pushDocs(
  ctx: Ctx,
  deferredNotebooks: ReadonlySet<string>,
  options: PushOptions = {},
): Promise<PushResult> {
  let uploaded = 0;
  let remaining = 0;
  const deferred = new Set(deferredNotebooks);
  const gateOf = (docId: string): WriteGate | undefined => {
    const parsed = parseDocId(docId);
    const before = options.beforeNotebook;
    return parsed?.kind === 'nb' && before !== undefined ? () => before(parsed.id) : undefined;
  };
  const count = (outcome: WriteOutcome, nb: string | null): void => {
    if (outcome === 'confirmed') {
      uploaded++;
    } else if (outcome === 'deferred') {
      remaining++;
      if (nb !== null) {
        deferred.add(nb);
      }
    }
  };
  const reseed = ctx.folders.reseed ?? [];
  for (const docId of reseed) {
    ctx.alive();
    const reseedNb = await resolveNotebookId(ctx, docId);
    if (reseedNb !== null && deferred.has(reseedNb)) {
      // Its blobs are not on Drive yet (§6.6 "owned blobs first"): keep it in `reseed`.
      remaining++;
      continue;
    }
    const outcome = await writeSnapshot(ctx, docId, { forceApply: true, gate: gateOf(docId) });
    if (outcome === 'skipped') {
      // Nothing stored to re-seed. A read-only or newer-schema doc (`readOnly`) keeps its place
      // until this build may write it, after an update (B11-fix ruling 13).
      await dropReseed(ctx, docId);
    }
    count(outcome, reseedNb);
  }
  const dirty = await listDirtyDocs(ctx);
  for (const docId of dirty) {
    ctx.alive();
    const nb = await resolveNotebookId(ctx, docId);
    if (nb !== null && deferred.has(nb)) {
      remaining++;
      continue;
    }
    count(await pushDoc(ctx, docId, gateOf(docId)), nb);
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
