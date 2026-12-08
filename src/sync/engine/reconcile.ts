import { isPurgeValid } from '@/model';
import type { DriveFile } from '../drive/client';
import { Q } from '../drive/query';
import { fullAssetScan, localNotebookIds, maintainRemoteBlobs } from './blobs';
import type { Ctx } from './context';
import { refreshActiveDirs } from './folders';
import { runPurges, libraryEntries } from './purge';
import {
  applyAll,
  applyCandidate,
  type Candidate,
  forgetProblem,
  notebookOfCandidate,
  readLibraryView,
  toCandidate,
  withoutUnapplied,
} from './pull';
import { listDirtyDocs } from './push';
import {
  BLOB_GC_WAKE_KEY,
  hasProblem,
  metaDelete,
  metaGet,
  metaPut,
  readNumber,
  readProblem,
} from './records';
import { getOrNull } from './upload';

/**
 * Full reconciliation (ADR-0004 §7.7): on bootstrap, every 24 h, after Drive rejected the page
 * token and on *Repair*. The start page token is read first, so every change after the listing is
 * still delivered by the next pull; the token is stored only after everything listed was applied
 * (S4). Steps: apply every live log and snapshot, settle problems and unapplied files that left the
 * listing, purge sweep with orphan re-linking, full asset scan with blob self-heal and remote GC.
 * Besides the daily pass, one runs when the blob GC wake falls due (B11-fix ruling 6).
 */

/** Every live log and snapshot (not parent-filtered: a file the user moved is still applied). */
export async function listLiveSyncFiles(ctx: Ctx): Promise<{ files: DriveFile[]; date: number }> {
  const { value, date } = await ctx.drive.list(
    Q.and(Q.or(Q.appProp('k', 'snap'), Q.appProp('k', 'log')), Q.trashed(false)),
    { signal: ctx.signal },
  );
  return { files: value.filter((file) => file.trashed !== true), date };
}

function candidatesOf(files: readonly DriveFile[]): Candidate[] {
  const out: Candidate[] = [];
  for (const file of files) {
    const cand = toCandidate(file);
    if (cand !== null) {
      out.push(cand);
    }
  }
  return out;
}

/** Quarantined or unsupported files that are no longer live: forget them, or retry them now. */
async function settleProblems(ctx: Ctx, live: ReadonlySet<string>): Promise<void> {
  const syncs = await ctx.deps.store.tx(['sync'], 'readonly', async (t) =>
    t.objectStore('sync').getAll(),
  );
  const { purged } = await readLibraryView(ctx);
  for (const rec of syncs) {
    const problem = readProblem(rec.problem);
    const ids = [
      ...problem.quarantined.map((q) => q.fileId),
      ...problem.unsupported.map((u) => u.fileId),
    ];
    for (const fileId of ids) {
      if (live.has(fileId)) {
        continue;
      }
      const file = await getOrNull(ctx, fileId);
      const cand = file === null || file.trashed === true ? null : toCandidate(file);
      if (cand === null) {
        await forgetProblem(ctx, rec.docId, fileId);
      } else {
        await applyCandidate(ctx, cand, purged);
      }
    }
  }
}

/**
 * Files left in `unapplied` by an earlier pass that threw, and no longer live: nothing is left to
 * apply, so they stop holding local blob GC (B11-fix ruling 7).
 */
async function forgetUnlisted(ctx: Ctx, live: ReadonlySet<string>): Promise<void> {
  ctx.alive();
  await ctx.deps.store.tx(['sync'], 'readwrite', async (t) => {
    let cursor = await t.objectStore('sync').openCursor();
    while (cursor !== null) {
      const rec = cursor.value;
      const next = withoutUnapplied(
        rec,
        (rec.unapplied ?? []).filter((id) => !live.has(id)),
      );
      if (next !== rec) {
        await cursor.update(next);
      }
      cursor = await cursor.continue();
    }
  });
}

/**
 * Remote blob GC needs this device's complete view (B11-fix ruling 6), or a registry entry it
 * cannot see yet could make a live blob look unreferenced:
 * - no doc has a problem (quarantined, unsupported or newer schema; `prefs` too, to be safe) and
 *   no doc has a pending log or snapshot upload;
 * - every live doc file of the listing is applied, except files of purged notebooks (the purge
 *   sweep trashes those);
 * - no `nb:` or `lib` doc has unuploaded changes;
 * - every notebook the library lists (and has not purged) exists locally.
 */
async function blobViewComplete(
  ctx: Ctx,
  files: readonly DriveFile[],
  purged: ReadonlySet<string>,
): Promise<boolean> {
  const syncs = await ctx.deps.store.tx(['sync'], 'readonly', async (t) =>
    t.objectStore('sync').getAll(),
  );
  if (
    syncs.some(
      (rec) =>
        hasProblem(readProblem(rec.problem)) ||
        rec.pending !== undefined ||
        rec.pendingSnap !== undefined,
    )
  ) {
    return false;
  }
  const applied = new Map(syncs.map((rec) => [rec.docId, new Set(rec.applied)]));
  for (const cand of candidatesOf(files)) {
    const notebookId = notebookOfCandidate(cand);
    if (notebookId !== null && purged.has(notebookId)) {
      continue;
    }
    if (applied.get(cand.props.doc)?.has(cand.file.id) !== true) {
      return false;
    }
  }
  const dirty = await listDirtyDocs(ctx);
  if (dirty.some((docId) => docId === 'lib' || docId.startsWith('nb:'))) {
    return false;
  }
  const entries = await libraryEntries(ctx);
  if (entries === null) {
    return false;
  }
  const local = new Set(await localNotebookIds(ctx));
  return entries.every((entry) => isPurgeValid(entry) || local.has(entry.id));
}

export async function reconcile(ctx: Ctx): Promise<void> {
  const { deps } = ctx;
  ctx.setActivity('reconciling');
  ctx.diag('sync.reconcile');
  // A blob GC wake that is due is answered by this pass (the remote GC sets the next one).
  const wake = await deps.store.tx(['meta'], 'readonly', async (t) =>
    readNumber(await metaGet(t, BLOB_GC_WAKE_KEY)),
  );
  const answered = wake !== null && wake <= ctx.drive.serverNow() ? wake : null;
  const { value: startToken } = await ctx.drive.getStartPageToken({ signal: ctx.signal });
  // Folders created before the token but after discovery listed them (two devices that set up the
  // root at once) are learnt here; later ones arrive through the change feed (B11-fix ruling 4).
  await refreshActiveDirs(ctx);
  if (ctx.needsDiscovery) {
    // The folder tree changed or is gone: discovery runs first (the engine reruns at once) and
    // this reconciliation runs again after it. Nothing is applied, untrashed, uploaded or trashed
    // in a tree that may no longer be the active one.
    ctx.setActivity('idle');
    return;
  }
  const { files } = await listLiveSyncFiles(ctx);
  const live = new Set(files.map((file) => file.id));
  await applyAll(ctx, candidatesOf(files));
  await forgetUnlisted(ctx, live);
  await settleProblems(ctx, live);
  await runPurges(ctx, { listing: files, orphans: true });
  const registry = await fullAssetScan(ctx);
  if (!ctx.updateRequired) {
    // Self-heal uploads and remote GC are Drive writes, stopped by a newer `sync/vN` (§3).
    const { purged } = await readLibraryView(ctx);
    const viewComplete = await blobViewComplete(ctx, files, purged);
    await maintainRemoteBlobs(ctx, { registry, purged, viewComplete });
  }
  ctx.alive();
  const now = deps.clock.now();
  await deps.store.tx(['meta'], 'readwrite', async (t) => {
    await metaPut(t, 'sync.pageToken', startToken);
    await metaPut(t, 'sync.lastReconcileAt', now);
    await metaPut(t, 'sync.lastPullAt', now);
    if (answered !== null && readNumber(await metaGet(t, BLOB_GC_WAKE_KEY)) === answered) {
      await metaDelete(t, BLOB_GC_WAKE_KEY);
    }
  });
  ctx.step('pull:token');
  // `ctx.forceRetry` (Repair) is cleared by the engine once the whole cycle succeeded.
  ctx.setActivity('idle');
}
