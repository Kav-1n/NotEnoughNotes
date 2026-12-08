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
  readLibraryView,
  toCandidate,
} from './pull';
import { hasProblem, metaPut, readProblem } from './records';
import { getOrNull } from './upload';

/**
 * Full reconciliation (ADR-0004 §7.7): on bootstrap, every 24 h, after Drive rejected the page
 * token and on *Repair*. The start page token is read first, so every change after the listing is
 * still delivered by the next pull; the token is stored only after everything listed was applied
 * (S4). Steps: apply every live log and snapshot, settle problems of files that left the listing,
 * purge sweep with orphan re-linking, full asset scan with blob self-heal and remote GC.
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
 * Remote blob GC needs a complete picture (§9): no doc may have a problem, and every notebook the
 * library lists (and has not purged) must exist locally, so no registry entry can be missing.
 */
async function blobGcAllowed(ctx: Ctx): Promise<boolean> {
  const syncs = await ctx.deps.store.tx(['sync'], 'readonly', async (t) =>
    t.objectStore('sync').getAll(),
  );
  if (syncs.some((rec) => hasProblem(readProblem(rec.problem)))) {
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
  await applyAll(ctx, candidatesOf(files));
  await settleProblems(ctx, new Set(files.map((file) => file.id)));
  await runPurges(ctx, { listing: files, orphans: true });
  const registry = await fullAssetScan(ctx);
  if (!ctx.updateRequired) {
    // Self-heal uploads and remote GC are Drive writes, stopped by a newer `sync/vN` (§3).
    const { purged } = await readLibraryView(ctx);
    await maintainRemoteBlobs(ctx, { registry, purged, gcAllowed: await blobGcAllowed(ctx) });
  }
  ctx.alive();
  const now = deps.clock.now();
  await deps.store.tx(['meta'], 'readwrite', async (t) => {
    await metaPut(t, 'sync.pageToken', startToken);
    await metaPut(t, 'sync.lastReconcileAt', now);
    await metaPut(t, 'sync.lastPullAt', now);
  });
  ctx.step('pull:token');
  // `ctx.forceRetry` (Repair) is cleared by the engine once the whole cycle succeeded.
  ctx.setActivity('idle');
}
