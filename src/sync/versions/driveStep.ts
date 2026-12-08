import { isPurgeValid, isTrashed, type NotebookEntry, notebookDocId, pageDocId } from '@/model';
import {
  collectNotebookBlobHashes,
  collectPageBlobHashes,
  decodeScratchDoc,
  listKeptPageIds,
  type ScratchDoc,
  ScratchDocError,
} from '@/storage/versions';
import type { DriveFile } from '../drive/client';
import { AuthError, isAbort } from '../drive/errors';
import { parseAppProperties } from '../format/appProperties';
import type { CompactionInput, CompactionPlan, DocFiles } from '../engine/compactor';
import {
  type CoversEntry,
  type Ctx,
  type DocSnapshot,
  hasLocalState,
  isDirty,
  readDocSnapshot,
} from '../engine/context';
import { byCreated } from '../engine/folders';
import { libraryEntries } from '../engine/purge';
import { writeSnapshot } from '../engine/push';
import { listLiveSyncFiles } from '../engine/reconcile';
import { readPendingSnap } from '../engine/records';
import { getOrNull } from '../engine/upload';
import { utcDayNumber } from './calendar';
import type { DriveVersionSnapshotRef } from './driveManifest';
import {
  createdMsOf,
  type DriveVersionNotReady,
  type DriveVersionResult,
  type HostState,
  hostOf,
  listLiveVersionFiles,
  listVersionFolders,
  notReady,
  pruneDriveVersions,
  readVersionPins,
  requestedNotebooks,
  sessionOf,
  settleRequests,
  uploadDriveVersion,
  type VersionFile,
  versionFilesOf,
} from './driveVersions';

/**
 * The Drive version step (B11v V8), run by the compactor at the end of each full compaction pass. Explicit requests
 * first (E2E hooks and tests), then once per UTC day each notebook with changes newer than its newest manifest gets
 * one, while the app is idle, online and visible: every doc of the notebook (`nb:` and each kept `pg:`) must have one
 * confirmed `.nensnap` that holds all of its live files, written now with B11's snapshot writer and all of its safety
 * conditions where it has none (only the size and count thresholds are bypassed, and the quiet time for explicit
 * requests), then the manifest is uploaded and retention prunes the notebook's manifests. Every notebook's manifests
 * are pruned once per UTC day.
 */

/** At most this many notebooks are tried per step, for explicit requests and for daily manifests each. */
export const DRIVE_VERSIONS_PER_STEP = 8;

/** The compactor's own helpers, passed in so this module never imports the compactor (no import cycle). */
export interface CompactorParts {
  readonly verifiedHeaders: (
    ctx: Ctx,
    snaps: readonly DriveFile[],
  ) => Promise<Map<string, CoversEntry> | null>;
  readonly gate: (ctx: Ctx) => Promise<boolean>;
  readonly groupByDoc: (files: readonly DriveFile[]) => Map<string, DocFiles>;
  readonly planCompaction: (input: CompactionInput) => CompactionPlan;
  readonly supersededClosure: (
    start: CoversEntry,
    headers: ReadonlyMap<string, CoversEntry>,
  ) => Set<string>;
}

/** Reasons that hold for the rest of the day: the notebook is not tried again by the daily rule until tomorrow. */
const LASTING: ReadonlySet<DriveVersionNotReady> = new Set([
  'notLocal',
  'unsynced',
  'unapplied',
  'header',
  'noHead',
  'tooLarge',
]);

const NO_FILES: DocFiles = { logs: [], snaps: [] };

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown';
}

function rethrowFatal(error: unknown): void {
  if (isAbort(error) || error instanceof AuthError) {
    throw error;
  }
}

async function purgedNotebookIds(ctx: Ctx): Promise<Set<string>> {
  const entries = (await libraryEntries(ctx)) ?? [];
  return new Set(entries.filter((entry) => isPurgeValid(entry)).map((entry) => entry.id));
}

/**
 * The snapshot pins for one compaction pass, read at most once and only when a plan would retire a snapshot. A read
 * that fails pins everything (nothing is retired that pass).
 */
export function createPinsLoader(ctx: Ctx): () => Promise<ReadonlySet<string> | 'all'> {
  let loaded: Promise<ReadonlySet<string> | 'all'> | null = null;
  return () => {
    loaded ??= (async (): Promise<ReadonlySet<string> | 'all'> => {
      try {
        const pins = await readVersionPins(ctx, await purgedNotebookIds(ctx));
        return pins === 'all' ? 'all' : pins.snapshots;
      } catch (error) {
        rethrowFatal(error);
        ctx.diag('sync.versionPinsFailed', { error: errorName(error) });
        return 'all';
      }
    })();
    return loaded;
  };
}

function isBusy(local: DocSnapshot): boolean {
  return (
    isDirty(local) ||
    local.sync.pending !== undefined ||
    readPendingSnap(local.sync.pendingSnap) !== null
  );
}

/** The applied set as one comparable value (it only grows while nothing else changes). */
function appliedKey(local: DocSnapshot): string {
  return [...local.sync.applied].sort().join(',');
}

async function decodeLocal(ctx: Ctx, docId: string): Promise<ScratchDoc | null> {
  const state = await ctx.deps.docStore.exportState(docId);
  if (state.byteLength === 0) {
    return null;
  }
  try {
    return decodeScratchDoc(docId, state);
  } catch (error) {
    if (error instanceof ScratchDocError) {
      return null;
    }
    throw error;
  }
}

/**
 * The snapshot that holds every live file of the doc: it supersedes, directly or through others, every other live
 * snapshot, and its covers with theirs list every live log. Newest first; `null` when there is none.
 */
function findHead(
  files: DocFiles,
  headers: ReadonlyMap<string, CoversEntry>,
  closure: CompactorParts['supersededClosure'],
): DriveFile | null {
  for (const snap of [...files.snaps].sort((a, b) => byCreated(b, a))) {
    const header = headers.get(snap.id);
    if (header === undefined) {
      continue;
    }
    const reach = closure(header, headers);
    if (!files.snaps.every((other) => other.id === snap.id || reach.has(other.id))) {
      continue;
    }
    const covered = new Set(header.covers);
    for (const id of reach) {
      for (const log of headers.get(id)?.covers ?? []) {
        covered.add(log);
      }
    }
    if (files.logs.every((log) => covered.has(log.id))) {
      return snap;
    }
  }
  return null;
}

/** The snapshot `writeSnapshot` just confirmed: the one new id in `applied` it learned the header of. */
async function confirmedSnapshot(
  ctx: Ctx,
  docId: string,
  before: ReadonlySet<string>,
): Promise<DriveFile | null> {
  ctx.alive();
  const rec = await ctx.deps.store.tx(['sync'], 'readonly', async (t) =>
    t.objectStore('sync').get(docId),
  );
  let newest: DriveFile | null = null;
  for (const id of rec?.applied ?? []) {
    if (before.has(id) || !ctx.covers.has(id)) {
      continue;
    }
    const file = await getOrNull(ctx, id);
    const props = parseAppProperties(file?.appProperties);
    if (
      file !== null &&
      file.trashed !== true &&
      props?.k === 'snap' &&
      props.doc === docId &&
      (newest === null || byCreated(newest, file) < 0)
    ) {
      newest = file;
    }
  }
  return newest;
}

type VersionOutcome =
  | {
      readonly status: 'created';
      readonly versionId: string;
      readonly fileId: string;
      readonly file: VersionFile;
    }
  | { readonly status: 'notReady'; readonly reason: DriveVersionNotReady };

function toResult(outcome: VersionOutcome): DriveVersionResult {
  return outcome.status === 'created'
    ? { status: 'created', versionId: outcome.versionId, fileId: outcome.fileId }
    : outcome;
}

/** One notebook's manifest: heads for every doc (written where missing), a final check, then the upload. */
async function versionNotebook(
  ctx: Ctx,
  entry: NotebookEntry,
  byDoc: ReadonlyMap<string, DocFiles>,
  date: number,
  explicit: boolean,
  parts: CompactorParts,
): Promise<VersionOutcome> {
  const nbDoc = notebookDocId(entry.id);
  const nb = await decodeLocal(ctx, nbDoc);
  if (nb === null) {
    return { status: 'notReady', reason: 'notLocal' };
  }
  let pageIds: string[];
  try {
    if (nb.empty) {
      return { status: 'notReady', reason: 'notLocal' };
    }
    pageIds = listKeptPageIds(nb.doc, ctx.deps.model);
  } finally {
    nb.doc.destroy();
  }
  const docIds = [nbDoc, ...pageIds.map((id) => pageDocId(id))];
  const snapshots: Record<string, DriveVersionSnapshotRef> = {};
  const seen = new Map<string, string>();
  for (const docId of docIds) {
    ctx.alive();
    const files = byDoc.get(docId) ?? NO_FILES;
    const local = await readDocSnapshot(ctx, docId);
    if (isBusy(local)) {
      return { status: 'notReady', reason: 'busy' };
    }
    if (files.logs.length + files.snaps.length === 0) {
      if (docId === nbDoc || hasLocalState(local)) {
        return { status: 'notReady', reason: 'unsynced' };
      }
      // A page that was never written: the copy shows it blank.
      continue;
    }
    const applied = new Set(local.sync.applied);
    if (![...files.logs, ...files.snaps].every((file) => applied.has(file.id))) {
      return { status: 'notReady', reason: 'unapplied' };
    }
    const headers = await parts.verifiedHeaders(ctx, files.snaps);
    if (headers === null) {
      return { status: 'notReady', reason: 'header' };
    }
    let head = findHead(files, headers, parts.supersededClosure);
    if (head === null) {
      const plan = parts.planCompaction({
        ...files,
        headers,
        applied,
        busy: false,
        date,
        deviceId: ctx.deps.deviceId,
        version: { explicit },
      });
      if (plan.snapshot === null) {
        return { status: 'notReady', reason: 'notQuiet' };
      }
      if (!(await parts.gate(ctx))) {
        return { status: 'notReady', reason: 'yield' };
      }
      const outcome = await writeSnapshot(ctx, docId, { forceApply: false, ...plan.snapshot });
      if (outcome !== 'confirmed') {
        return { status: 'notReady', reason: 'snapshot' };
      }
      head = await confirmedSnapshot(ctx, docId, applied);
      if (head === null) {
        return { status: 'notReady', reason: 'noHead' };
      }
    }
    const sha = parseAppProperties(head.appProperties)?.sha;
    if (sha === undefined) {
      return { status: 'notReady', reason: 'noHead' };
    }
    snapshots[docId] = { fileId: head.id, sha256: sha };
    seen.set(docId, appliedKey(await readDocSnapshot(ctx, docId)));
  }
  // Nothing may have changed since the heads were chosen: the blobs come from that same state.
  const blobs = new Set<string>();
  for (const [docId, key] of seen) {
    ctx.alive();
    const local = await readDocSnapshot(ctx, docId);
    if (isBusy(local) || appliedKey(local) !== key) {
      return { status: 'notReady', reason: 'busy' };
    }
    const scratch = await decodeLocal(ctx, docId);
    if (scratch === null) {
      return { status: 'notReady', reason: 'notLocal' };
    }
    try {
      const hashes =
        docId === nbDoc
          ? collectNotebookBlobHashes(scratch.doc, [], ctx.deps.model)
          : collectPageBlobHashes(scratch.doc);
      for (const sha of hashes) {
        blobs.add(sha);
      }
    } finally {
      scratch.doc.destroy();
    }
  }
  const uploaded = await uploadDriveVersion(ctx, {
    notebookId: entry.id,
    title: entry.title,
    snapshots,
    blobs: [...blobs].sort(),
  });
  return uploaded.status === 'tooLarge' ? { status: 'notReady', reason: 'tooLarge' } : uploaded;
}

/** The notebook a log or snapshot belongs to (`nb`, or the `nb:` doc it is). */
function notebookOfFile(file: DriveFile): string | null {
  const props = parseAppProperties(file.appProperties);
  if (props?.nb !== undefined) {
    return props.nb;
  }
  return props?.doc?.startsWith('nb:') === true ? props.doc.slice(3) : null;
}

function newestPerNotebook(
  items: Iterable<readonly [string | null, number | null]>,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const [notebookId, ms] of items) {
    if (notebookId !== null && ms !== null) {
      out.set(notebookId, Math.max(out.get(notebookId) ?? Number.NEGATIVE_INFINITY, ms));
    }
  }
  return out;
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

async function versionStep(
  ctx: Ctx,
  state: HostState,
  requested: readonly string[],
  syncFiles: readonly DriveFile[],
  parts: CompactorParts,
): Promise<boolean> {
  const cache = sessionOf(ctx);
  const entries = new Map(((await libraryEntries(ctx)) ?? []).map((entry) => [entry.id, entry]));
  const listed = await listLiveVersionFiles(ctx);
  const today = utcDayNumber(listed.date);
  const all = versionFilesOf(listed.files);
  const newest = newestPerNotebook(all.map((file) => [file.notebookId, file.createdMs]));
  const lastChange = newestPerNotebook(
    syncFiles.map((file) => [notebookOfFile(file), createdMsOf(file)]),
  );
  const explicit = requested.slice(0, DRIVE_VERSIONS_PER_STEP);
  const daily = [...entries.values()]
    .filter((entry) => {
      if (explicit.includes(entry.id) || isPurgeValid(entry) || isTrashed(entry)) {
        return false;
      }
      const change = lastChange.get(entry.id);
      const last = newest.get(entry.id);
      if (change === undefined || cache.skipped.get(entry.id) === today) {
        return false;
      }
      return last === undefined || (change > last && utcDayNumber(last) < today);
    })
    .sort(
      (a, b) => (lastChange.get(b.id) ?? 0) - (lastChange.get(a.id) ?? 0) || compareIds(a.id, b.id),
    );
  const pruneDue = cache.lastPruneDay !== today;
  if (explicit.length === 0 && daily.length === 0 && !pruneDue) {
    return true;
  }
  let active: Promise<VersionFile[]> | null = null;
  const activeFiles = (): Promise<VersionFile[]> => {
    active ??= listVersionFolders(ctx).then((folders) => {
      const ids = new Set(folders.map((folder) => folder.id));
      return all.filter((file) => (file.file.parents ?? []).some((parent) => ids.has(parent)));
    });
    return active;
  };
  const created: VersionFile[] = [];
  const gate = (): Promise<boolean> => parts.gate(ctx);
  const pruneOne = async (file: VersionFile): Promise<boolean> => {
    created.push(file);
    const files = [...(await activeFiles()), ...created];
    return pruneDriveVersions(ctx, files, listed.date, gate, file.notebookId);
  };

  let fresh: { readonly byDoc: Map<string, DocFiles>; readonly date: number } | null = null;
  const current = async (): Promise<{
    readonly byDoc: Map<string, DocFiles>;
    readonly date: number;
  }> => {
    // Listed again: the compaction pass that ran first may have deleted files of the first listing.
    if (fresh === null) {
      const { files, date } = await listLiveSyncFiles(ctx);
      fresh = { byDoc: parts.groupByDoc(files), date };
    }
    return fresh;
  };

  for (const notebookId of explicit) {
    const entry = entries.get(notebookId);
    if (entry === undefined || isPurgeValid(entry)) {
      settleRequests(state, notebookId, notReady('notInLibrary'));
      continue;
    }
    const { byDoc, date } = await current();
    const outcome = await versionNotebook(ctx, entry, byDoc, date, true, parts);
    if (outcome.status === 'notReady' && outcome.reason === 'yield') {
      return false;
    }
    settleRequests(state, notebookId, toResult(outcome));
    if (outcome.status === 'created' && !(await pruneOne(outcome.file))) {
      return false;
    }
  }

  let tried = 0;
  for (const entry of daily) {
    if (tried >= DRIVE_VERSIONS_PER_STEP || !state.host.isIdle()) {
      return true;
    }
    tried++;
    const { byDoc, date } = await current();
    const outcome = await versionNotebook(ctx, entry, byDoc, date, false, parts);
    if (outcome.status === 'notReady') {
      if (outcome.reason === 'yield') {
        return false;
      }
      if (LASTING.has(outcome.reason)) {
        cache.skipped.set(entry.id, today);
      }
      ctx.diag('sync.versionSkipped', { reason: outcome.reason });
      continue;
    }
    if (!(await pruneOne(outcome.file))) {
      return false;
    }
  }

  if (pruneDue && state.host.isIdle()) {
    if (
      !(await pruneDriveVersions(ctx, [...(await activeFiles()), ...created], listed.date, gate))
    ) {
      return false;
    }
    cache.lastPruneDay = today;
  }
  return true;
}

/**
 * Runs the version step after a full compaction pass (`files`: that pass's listing of live logs and snapshots).
 * `false` when it yielded to a contact (the pass then counts as unfinished). Without the app's host it does nothing;
 * daily manifests also wait for the host's idle signal. Errors other than an abort or an auth failure only end the
 * step (a diagnostic, waiting requests settle `failed`): versions never stop sync.
 */
export async function runVersionStep(
  ctx: Ctx,
  files: readonly DriveFile[],
  parts: CompactorParts,
): Promise<boolean> {
  const state = hostOf(ctx);
  if (state === null) {
    return true;
  }
  const requested = requestedNotebooks(state);
  if (requested.length === 0 && !state.host.isIdle()) {
    return true;
  }
  const { deps } = ctx;
  const blocked: DriveVersionNotReady | null = !deps.online.online()
    ? 'offline'
    : !deps.visibility.visible()
      ? 'hidden'
      : ctx.updateRequired
        ? 'updateRequired'
        : ctx.folders.ids === null
          ? 'noFolder'
          : null;
  if (blocked !== null) {
    settleRequests(state, null, notReady(blocked));
    return true;
  }
  try {
    return await versionStep(ctx, state, requested, files, parts);
  } catch (error) {
    rethrowFatal(error);
    ctx.diag('sync.versionFailed', { error: errorName(error) });
    settleRequests(state, null, notReady('failed'));
    return true;
  }
}
