import {
  FOREIGN_DELETE_MIN_AGE_MS,
  LOG_DELETE_MIN_AGE_MS,
  SNAPSHOT_MIN_LOG_BYTES,
  SNAPSHOT_MIN_LOGS,
  SNAPSHOT_QUIET_MS,
} from '../config';
import type { DriveFile } from '../drive/client';
import { NotFoundError } from '../drive/errors';
import { verifyAndDecode } from '../format/container';
import { type CoversEntry, type Ctx, isDirty, readDocSnapshot, sortDocIds } from './context';
import { byCreated } from './folders';
import { toCandidate } from './pull';
import { writeSnapshot } from './push';
import { listLiveSyncFiles } from './reconcile';
import { readPendingSnap } from './records';
// B11v: Drive version manifests (V8).
import { createPinsLoader, runVersionStep } from '../versions/driveStep';
// End B11v.

/**
 * Snapshots and compaction (ADR-0004 §8). A doc gets a new snapshot only when all four hold:
 * ≥ 32 uncovered live logs or ≥ 1 MB of them; no log for 10 min; no pending local change; every
 * live snapshot applied (or skipped). A live log is deleted only when a live, verified snapshot
 * that is ≥ 24 h old by `createdTime` versus the response `Date` lists it in `covers` (S6); a
 * snapshot is retired only when such a snapshot transitively supersedes it. Normally the snapshot's
 * author deletes; any device may once it is 7 days old; a `404` means already done. Compaction
 * runs in the `sync` lane, online and idle, and stops as soon as a contact begins (E4).
 */

export interface DocFiles {
  readonly logs: readonly DriveFile[];
  readonly snaps: readonly DriveFile[];
}

export interface CompactionInput extends DocFiles {
  /** Verified headers of every live snapshot of the doc. */
  readonly headers: ReadonlyMap<string, CoversEntry>;
  /** `applied` of the doc's sync record. */
  readonly applied: ReadonlySet<string>;
  /** Unuploaded local changes, a pending log or a pending snapshot. */
  readonly busy: boolean;
  /** Server time of the listing response (`Date` header). */
  readonly date: number;
  readonly deviceId: string;
  // B11v: Drive version manifests (V8).
  /**
   * A Drive version needs a snapshot that holds every live file now: the size and count thresholds do not apply,
   * nor (for an explicit request) the quiet time. The other conditions still hold.
   */
  readonly version?: { readonly explicit: boolean };
  /** Snapshot ids a retained version manifest names: never retired (`all`: no snapshot is retired). */
  readonly pinned?: ReadonlySet<string> | 'all';
  // End B11v.
}

export interface CompactionPlan {
  readonly snapshot: { readonly covers: string[]; readonly supersedes: string[] } | null;
  readonly deleteLogs: string[];
  readonly retireSnaps: string[];
}

function createdMs(file: DriveFile): number | null {
  const ms = file.createdTime === undefined ? Number.NaN : Date.parse(file.createdTime);
  return Number.isFinite(ms) ? ms : null;
}

function sizeOf(file: DriveFile): number {
  const size = file.size === undefined ? Number.NaN : Number(file.size);
  return Number.isSafeInteger(size) && size >= 0 ? size : 0;
}

/** Old enough for this device to delete what it lists (author ≥ 24 h, anyone ≥ 7 days). */
function mayDeleteBy(snap: DriveFile, header: CoversEntry, input: CompactionInput): boolean {
  const created = createdMs(snap);
  if (created === null) {
    return false;
  }
  const age = input.date - created;
  if (age < LOG_DELETE_MIN_AGE_MS) {
    return false;
  }
  return header.dev === input.deviceId || age >= FOREIGN_DELETE_MIN_AGE_MS;
}

/** Snapshot ids `start` supersedes, directly or through the snapshots it supersedes. */
function supersededClosure(
  start: CoversEntry,
  headers: ReadonlyMap<string, CoversEntry>,
): Set<string> {
  const out = new Set<string>();
  const queue = [...start.supersedes];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (out.has(id)) {
      continue;
    }
    out.add(id);
    queue.push(...(headers.get(id)?.supersedes ?? []));
  }
  return out;
}

/** The pure decision for one doc (exported for the four-condition and 24 h unit tests). */
export function planCompaction(input: CompactionInput): CompactionPlan {
  const liveLogIds = new Set(input.logs.map((f) => f.id));
  const covered = new Set<string>();
  for (const snap of input.snaps) {
    for (const id of input.headers.get(snap.id)?.covers ?? []) {
      covered.add(id);
    }
  }
  const uncovered = input.logs.filter((f) => !covered.has(f.id));
  const uncoveredBytes = uncovered.reduce((sum, f) => sum + sizeOf(f), 0);
  let newestLog = Number.NEGATIVE_INFINITY;
  for (const f of input.logs) {
    // A log without a readable `createdTime` counts as brand new (never quiet).
    newestLog = Math.max(newestLog, createdMs(f) ?? Number.POSITIVE_INFINITY);
  }
  // B11v: a version snapshot bypasses the thresholds, and an explicit one the quiet time (V8).
  const enoughLogs =
    input.version !== undefined ||
    uncovered.length >= SNAPSHOT_MIN_LOGS ||
    uncoveredBytes >= SNAPSHOT_MIN_LOG_BYTES;
  const quiet =
    input.version === undefined
      ? input.logs.length > 0 && newestLog <= input.date - SNAPSHOT_QUIET_MS
      : input.version.explicit || newestLog <= input.date - SNAPSHOT_QUIET_MS;
  // End B11v.
  const allSnapsApplied = input.snaps.every((f) => input.applied.has(f.id));
  const snapshot =
    enoughLogs && quiet && !input.busy && allSnapsApplied
      ? {
          covers: [...input.applied].filter((id) => liveLogIds.has(id)).sort(),
          supersedes: input.snaps.map((f) => f.id).sort(),
        }
      : null;

  const liveSnapIds = new Set(input.snaps.map((f) => f.id));
  const qualifying: [DriveFile, CoversEntry][] = [];
  for (const snap of input.snaps) {
    const header = input.headers.get(snap.id);
    if (header !== undefined && mayDeleteBy(snap, header, input)) {
      qualifying.push([snap, header]);
    }
  }
  // Newest first: the newest qualifying snapshot of every chain is always kept, so a retired
  // snapshot's content stays in a retained one (even with a malformed supersedes cycle). Only a
  // retained snapshot's covers delete logs (S6); a log only a retired one lists waits for the next.
  qualifying.sort(([a], [b]) => byCreated(b, a));
  const deleteLogs = new Set<string>();
  const retireSnaps = new Set<string>();
  for (const [snap, header] of qualifying) {
    if (retireSnaps.has(snap.id)) {
      continue;
    }
    for (const id of header.covers) {
      if (liveLogIds.has(id)) {
        deleteLogs.add(id);
      }
    }
    for (const id of supersededClosure(header, input.headers)) {
      if (id !== snap.id && liveSnapIds.has(id)) {
        retireSnaps.add(id);
      }
    }
  }
  // B11v: a snapshot a retained version manifest names stays (V8).
  const pinned = input.pinned;
  const retire = [...retireSnaps].filter((id) => pinned !== 'all' && pinned?.has(id) !== true);
  return { snapshot, deleteLogs: [...deleteLogs].sort(), retireSnaps: retire.sort() };
  // End B11v.
}

/** Learns (download + verify) the headers of live snapshots not seen this session; null on failure. */
async function verifiedHeaders(
  ctx: Ctx,
  snaps: readonly DriveFile[],
): Promise<Map<string, CoversEntry> | null> {
  const out = new Map<string, CoversEntry>();
  for (const snap of snaps) {
    const known = ctx.covers.get(snap.id);
    if (known !== undefined) {
      out.set(snap.id, known);
      continue;
    }
    const cand = toCandidate(snap);
    if (cand === null) {
      return null;
    }
    ctx.alive();
    let bytes: Uint8Array;
    try {
      bytes = (await ctx.drive.getMedia(snap.id, { signal: ctx.signal })).value;
    } catch (error) {
      if (error instanceof NotFoundError) {
        return null;
      }
      throw error;
    }
    const decoded = await verifyAndDecode(bytes, {
      sha: cand.props.sha,
      sha256Checksum: snap.sha256Checksum,
      doc: cand.props.doc,
      dev: cand.props.dev,
    });
    if (decoded.status !== 'ok' || decoded.kind !== 'snap') {
      return null;
    }
    const entry: CoversEntry = {
      covers: decoded.header.covers ?? [],
      supersedes: decoded.header.supersedes ?? [],
      dev: decoded.header.dev,
    };
    ctx.covers.set(snap.id, entry);
    out.set(snap.id, entry);
  }
  return out;
}

async function deleteFile(ctx: Ctx, fileId: string): Promise<void> {
  ctx.alive();
  try {
    await ctx.drive.delete(fileId, { signal: ctx.signal });
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      throw error;
    }
  }
  ctx.covers.delete(fileId);
  ctx.step('compact:delete');
}

/** Waits for a `sync` lane slot; false when a contact is in progress (compaction then stops). */
async function gate(ctx: Ctx): Promise<boolean> {
  await ctx.deps.scheduler.enqueue(
    { lane: 'sync', label: 'sync.compact', run: () => false },
    ctx.signal,
  );
  ctx.alive();
  return !ctx.deps.scheduler.inContact;
}

function groupByDoc(files: readonly DriveFile[]): Map<string, DocFiles> {
  const out = new Map<string, { logs: DriveFile[]; snaps: DriveFile[] }>();
  for (const file of files) {
    const cand = toCandidate(file);
    if (cand === null) {
      continue;
    }
    const group = out.get(cand.props.doc) ?? { logs: [], snaps: [] };
    (cand.props.k === 'log' ? group.logs : group.snaps).push(file);
    out.set(cand.props.doc, group);
  }
  return out;
}

async function compactDoc(
  ctx: Ctx,
  docId: string,
  files: DocFiles,
  date: number,
  // B11v: the version pins, read only when a plan would retire a snapshot (V8).
  loadPins?: () => Promise<ReadonlySet<string> | 'all'>,
  // End B11v.
): Promise<boolean> {
  if (files.logs.length === 0 && files.snaps.length <= 1) {
    return true;
  }
  const headers = await verifiedHeaders(ctx, files.snaps);
  if (headers === null) {
    ctx.diag('sync.compactSkipped', { reason: 'header' });
    return true;
  }
  const local = await readDocSnapshot(ctx, docId);
  // B11v: the input is kept for a second plan with the version pins (V8).
  const input: CompactionInput = {
    ...files,
    headers,
    applied: new Set(local.sync.applied),
    busy:
      isDirty(local) ||
      local.sync.pending !== undefined ||
      readPendingSnap(local.sync.pendingSnap) !== null,
    date,
    deviceId: ctx.deps.deviceId,
  };
  let plan = planCompaction(input);
  if (plan.retireSnaps.length > 0 && loadPins !== undefined) {
    plan = planCompaction({ ...input, pinned: await loadPins() });
  }
  // End B11v.
  if (plan.snapshot !== null) {
    if (!(await gate(ctx))) {
      return false;
    }
    await writeSnapshot(ctx, docId, { forceApply: false, ...plan.snapshot });
  }
  for (const fileId of [...plan.deleteLogs, ...plan.retireSnaps]) {
    if (!(await gate(ctx))) {
      return false;
    }
    await deleteFile(ctx, fileId);
  }
  if (plan.deleteLogs.length + plan.retireSnaps.length > 0) {
    ctx.diag('sync.compacted', { logs: plan.deleteLogs.length, snaps: plan.retireSnaps.length });
  }
  return true;
}

/**
 * One compaction pass over every doc with live files. `true` only when the pass covered every doc
 * (the engine's hourly clock advances only then); `false` when it did not start or yielded to the
 * pen.
 */
export async function compact(ctx: Ctx): Promise<boolean> {
  const { deps } = ctx;
  if (
    ctx.folders.ids === null ||
    ctx.updateRequired ||
    deps.scheduler.inContact ||
    !deps.online.online()
  ) {
    return false;
  }
  if (!(await gate(ctx))) {
    return false;
  }
  ctx.setActivity('compacting');
  try {
    const { files, date } = await listLiveSyncFiles(ctx);
    const byDoc = groupByDoc(files);
    // B11v: version pins per pass, and the Drive version step after a full pass (V8).
    const loadPins = createPinsLoader(ctx);
    for (const docId of sortDocIds(byDoc.keys(), ctx)) {
      ctx.alive();
      const group = byDoc.get(docId);
      if (group !== undefined && !(await compactDoc(ctx, docId, group, date, loadPins))) {
        return false;
      }
    }
    const parts = { verifiedHeaders, gate, groupByDoc, planCompaction, supersededClosure };
    if (!(await runVersionStep(ctx, files, parts))) {
      return false;
    }
    // End B11v.
    return true;
  } finally {
    ctx.setActivity('idle');
  }
}
