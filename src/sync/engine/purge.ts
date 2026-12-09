import * as Y from 'yjs';
import {
  type HlcTimestamp,
  isPurgeValid,
  libraryOf,
  type NotebookEntry,
  notebookOf,
  type PageEntry,
  type RecordingEntry,
  SYSTEM_ORIGIN,
  type TrashFields,
} from '@/model';
import { type ReconciledVoidMarker, reconcilePurges } from '@/storage/purge';
import { ORPHAN_RELINK_AFTER_MS } from '../config';
import type { DriveFile } from '../drive/client';
import { NotFoundError } from '../drive/errors';
import { type DriveQuery, Q } from '../drive/query';
import { type NenProps, parseAppProperties } from '../format/appProperties';
import { createCanCollect, localNotebookIds, recordPurgedBlobs } from './blobs';
import { type Ctx, hasLocalState, readDocSnapshot, sortDocIds } from './context';
import { activeFolders, inFolders } from './folders';
import { writeSnapshot } from './push';
import {
  hasProblem,
  metaDelete,
  metaGet,
  metaPut,
  ORPHAN_SEEN_KEY,
  readOrphanSeen,
  readProblem,
  readStringSet,
  VOID_HANDLED_KEY,
} from './records';
// B11v: a notebook purge also trashes its version manifests (V9).
import { listLiveVersionFiles } from '../versions/driveVersions';
// End B11v.

/**
 * Purge reconciliation (ADR-0004 §10, B11 Deliverable 9). After every pull that applied something
 * and on the first cycle after `start()`:
 * 1. the blobs of every notebook this device sees purged for the first time are recorded for the
 *    remote blob GC before anything is deleted (B11-fix ruling 6);
 * 2. the local sweep (`reconcilePurges`, B2) purges validly marked notebooks and pages, saving
 *    later or unuploaded local changes into a recovered copy first (D8);
 * 3. every void marker (a purge raced with a restore) is handled once per device and marker (B11-fix
 *    ruling 1): the device untrashes the target's trashed files in the active root and uploads
 *    `forceApply` snapshots of every target doc it holds, then records that in `meta`. No device
 *    ever clears the marker: it is the signal that makes every holder re-upload, so a device
 *    without the docs must not be able to erase it (a crash repeats steps, never skips them);
 * 4. the Drive files of every valid marker are trashed (never deleted), once per marker and again
 *    for late files seen in a full reconciliation listing, or for a target this pass purged locally
 *    again (a file the pull could not place reached its doc; B11-fix ruling 11). The pull trashes
 *    the late files it sees of a purged notebook or page without reading them;
 * 5. after a full reconciliation, `nb:` docs with no library entry are re-linked as
 *    "Recovered notebook" (no notebook data is ever unreachable).
 */

export interface PurgeRunOptions {
  /** Every live log and snapshot file from a full reconciliation listing (no extra list calls). */
  readonly listing?: readonly DriveFile[] | undefined;
  /** Re-link orphaned `nb:` docs (only after a full reconciliation applied everything). */
  readonly orphans: boolean;
}

const PROGRESS_KEY = 'sync.purgeTrashed';

function hlcKey(at: HlcTimestamp | undefined): string {
  return at === undefined ? '-' : `${String(at.ms)}.${String(at.counter)}`;
}

/** Decodes a stored doc into a scratch `Y.Doc` (never the managed one) and reads from it. */
async function withScratch<T>(ctx: Ctx, docId: string, read: (doc: Y.Doc) => T): Promise<T | null> {
  const state = await ctx.deps.docStore.exportState(docId);
  if (state.byteLength === 0) {
    return null;
  }
  const scratch = new Y.Doc({ guid: docId });
  try {
    Y.applyUpdateV2(scratch, state);
    return read(scratch);
  } catch {
    return null;
  } finally {
    scratch.destroy();
  }
}

export function libraryEntries(ctx: Ctx): Promise<NotebookEntry[] | null> {
  return withScratch(ctx, 'lib', (doc) =>
    libraryOf(doc, ctx.deps.model).notebooks.list({ includeTrashed: true, includePurged: true }),
  );
}

/** Every page entry of a stored notebook doc (trashed and purged ones too); `null` without one. */
export function pageEntries(ctx: Ctx, notebookId: string): Promise<PageEntry[] | null> {
  return withScratch(ctx, `nb:${notebookId}`, (doc) =>
    notebookOf(doc, ctx.deps.model).pages.list({ includeTrashed: true, includePurged: true }),
  );
}

function recordingEntries(ctx: Ctx, notebookId: string): Promise<RecordingEntry[] | null> {
  return withScratch(ctx, `nb:${notebookId}`, (doc) =>
    notebookOf(doc, ctx.deps.model).recordings.list({ includeTrashed: true, includePurged: true }),
  );
}

function isSyncFile(props: NenProps | null): props is NenProps {
  return props !== null && (props.k === 'log' || props.k === 'snap');
}

// B11v: a notebook purge also trashes its version manifests (V9); page targets never match one.
function isTrashable(props: NenProps | null): props is NenProps {
  return props !== null && (props.k === 'ver' || isSyncFile(props));
}
// End B11v.

async function setTrashed(ctx: Ctx, fileId: string, trashed: boolean): Promise<void> {
  ctx.alive();
  try {
    await ctx.drive.update(fileId, { trashed }, { signal: ctx.signal });
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      throw error;
    }
  }
}

// --- Void markers (B11-fix ruling 1) ---------------------------------------------------------------

/**
 * One void marker as this device handles it. `key` names the target and the marker's `purgedAt`
 * and `purgeOf`, so a later trash and purge of the same target (which overwrites both) is a new
 * marker that is handled again.
 */
interface VoidTarget {
  readonly marker: VoidableMarker;
  readonly key: string;
  /** `sync.purgeTrashed` keys of this target start with this prefix (`null`: none exist). */
  readonly trashPrefix: string | null;
}

/**
 * Folder markers need nothing on Drive: folders live in `lib`, which no purge trashes or deletes
 * locally (and the notebooks of a purged folder carry markers of their own).
 */
type VoidableMarker = Exclude<ReconciledVoidMarker, { readonly kind: 'folder' }>;

function markerKey(prefix: string, fields: TrashFields): string {
  return `${prefix}@${hlcKey(fields.purgedAt)}/${hlcKey(fields.purgeOf)}`;
}

function stillVoid(fields: TrashFields | undefined): fields is TrashFields {
  return (
    fields !== undefined &&
    (fields.purgedAt !== undefined || fields.purgeOf !== undefined) &&
    !isPurgeValid(fields)
  );
}

/** Reads the marker's fields from the stored docs (`null`: gone or no longer void; next pass). */
async function voidTarget(
  ctx: Ctx,
  marker: ReconciledVoidMarker,
  library: readonly NotebookEntry[] | null,
): Promise<VoidTarget | null> {
  switch (marker.kind) {
    case 'folder':
      return null;
    case 'notebook': {
      const entry = library?.find((e) => e.id === marker.notebookId);
      return stillVoid(entry)
        ? {
            marker,
            key: markerKey(`notebook:${marker.notebookId}`, entry),
            trashPrefix: `notebook:${marker.notebookId}:`,
          }
        : null;
    }
    case 'page': {
      const pages = await pageEntries(ctx, marker.notebookId);
      const entry = pages?.find((p) => p.id === marker.pageId);
      return stillVoid(entry)
        ? {
            marker,
            key: markerKey(`page:${marker.pageId}`, entry),
            trashPrefix: `page:${marker.pageId}:`,
          }
        : null;
    }
    case 'recording': {
      const recordings = await recordingEntries(ctx, marker.notebookId);
      const entry = recordings?.find((r) => r.id === marker.recordingId);
      return stillVoid(entry)
        ? {
            marker,
            key: markerKey(`recording:${marker.notebookId}/${marker.recordingId}`, entry),
            trashPrefix: null,
          }
        : null;
    }
  }
}

/**
 * Log and snapshot files of the target in the active root's `log` and `snap` folders, trashed or
 * not (a file in an old, trashed root is never untrashed into the user's Drive).
 */
async function targetFiles(ctx: Ctx, marker: VoidableMarker): Promise<readonly DriveFile[]> {
  let match: DriveQuery;
  if (marker.kind === 'notebook') {
    match = Q.appProp('nb', marker.notebookId);
  } else if (marker.kind === 'page') {
    match = Q.appProp('doc', `pg:${marker.pageId}`);
  } else {
    // A recording's audio is a blob, which purge never trashes; its entry lives in the `nb:` doc.
    return [];
  }
  const scope = inFolders([...activeFolders(ctx, 'log'), ...activeFolders(ctx, 'snap')]);
  const { value } = await ctx.drive.list(Q.and(match, scope), { signal: ctx.signal });
  return value.filter((file) => isSyncFile(parseAppProperties(file.appProperties)));
}

/**
 * Every doc of the target this device may hold: for a notebook its `nb:` doc and every page doc
 * it knows of (from the local `nb:` doc, the Drive files and the session cache) except pages that
 * are validly purged; for a page its `pg:` doc; for a recording its `nb:` doc.
 */
function targetDocIds(
  ctx: Ctx,
  marker: VoidableMarker,
  pages: readonly PageEntry[],
  files: readonly DriveFile[],
  purgedPages: ReadonlySet<string>,
): string[] {
  if (marker.kind === 'page') {
    return [`pg:${marker.pageId}`];
  }
  if (marker.kind === 'recording') {
    return [`nb:${marker.notebookId}`];
  }
  const notebookId = marker.notebookId;
  const out = new Set<string>([`nb:${notebookId}`]);
  const addPage = (docId: string): void => {
    if (docId.startsWith('pg:') && !purgedPages.has(docId.slice(3))) {
      out.add(docId);
    }
  };
  for (const page of pages) {
    addPage(`pg:${page.id}`);
  }
  for (const file of files) {
    addPage(parseAppProperties(file.appProperties)?.doc ?? '');
  }
  for (const [docId, nb] of ctx.nbOf) {
    if (nb === notebookId) {
      addPage(docId);
    }
  }
  return sortDocIds(out, ctx);
}

async function addVoidRecords(ctx: Ctx, keys: readonly string[]): Promise<void> {
  ctx.alive();
  await ctx.deps.store.tx(['meta'], 'readwrite', async (t) => {
    const current = readStringSet(await metaGet(t, VOID_HANDLED_KEY));
    const next = { ...current };
    for (const key of keys) {
      next[key] = true;
    }
    await metaPut(t, VOID_HANDLED_KEY, next);
  });
}

/** The marker is handled: one record replaces its progress, and its old Drive-trash record goes. */
async function finishVoidTarget(ctx: Ctx, target: VoidTarget): Promise<void> {
  ctx.alive();
  const progress = `${target.key}|`;
  await ctx.deps.store.tx(['meta'], 'readwrite', async (t) => {
    const handled = readStringSet(await metaGet(t, VOID_HANDLED_KEY));
    const next: Record<string, true> = { [target.key]: true };
    for (const key of Object.keys(handled)) {
      if (!key.startsWith(progress)) {
        next[key] = true;
      }
    }
    await metaPut(t, VOID_HANDLED_KEY, next);
    const { trashPrefix } = target;
    if (trashPrefix !== null) {
      const trashed = readStringSet(await metaGet(t, PROGRESS_KEY));
      const kept = Object.fromEntries(
        Object.keys(trashed)
          .filter((key) => !key.startsWith(trashPrefix))
          .map((key) => [key, true] as const),
      );
      if (Object.keys(kept).length !== Object.keys(trashed).length) {
        await metaPut(t, PROGRESS_KEY, kept);
      }
    }
  });
}

/**
 * Should the page files of a notebook target wait for its `nb:` doc? Only that doc says which
 * pages are validly purged, and their files must stay in Drive's trash. They wait while this
 * device lacks the doc but can still get it: one of the doc's files is in the active root (it was
 * just untrashed if it was trashed) and no problem keeps it from applying. Otherwise nothing can
 * tell the pages apart, and every page file comes back (a resurrected page beats a lost one).
 */
async function pagesWaitForNotebook(
  ctx: Ctx,
  notebookId: string,
  files: readonly DriveFile[],
): Promise<boolean> {
  const docId = `nb:${notebookId}`;
  if (!files.some((file) => parseAppProperties(file.appProperties)?.doc === docId)) {
    return false;
  }
  const rec = await ctx.deps.store.tx(['sync'], 'readonly', async (t) =>
    t.objectStore('sync').get(docId),
  );
  return !hasProblem(readProblem(rec?.problem));
}

/**
 * Handles one void marker on this device (ruling 1). Every device untrashes the target's trashed
 * files once (skipping files of pages it knows to be validly purged), so a device that trashed
 * them under a stale view undoes its own trash as soon as it learns of the restore. A device that
 * holds local state for the target then uploads `forceApply` snapshots of every target doc it
 * holds. The record is written only when every step succeeded; a failed or skipped upload, or page
 * files still waiting for the `nb:` doc, leave it for a later pass, which repeats only the steps
 * not yet recorded. No doc is ever created.
 */
async function handleVoidTarget(
  ctx: Ctx,
  target: VoidTarget,
  handled: Readonly<Record<string, true>>,
): Promise<void> {
  const { marker, key } = target;
  const pages = marker.kind === 'notebook' ? await pageEntries(ctx, marker.notebookId) : null;
  const purgedPages = new Set(
    (pages ?? []).filter((page) => isPurgeValid(page)).map((page) => page.id),
  );
  const files = await targetFiles(ctx, marker);
  const untrashKey = `${key}|untrash`;
  let complete = true;
  let untrashed = 0;
  if (handled[untrashKey] !== true) {
    const waitForPages =
      marker.kind === 'notebook' &&
      pages === null &&
      (await pagesWaitForNotebook(ctx, marker.notebookId, files));
    for (const file of files) {
      const doc = parseAppProperties(file.appProperties)?.doc ?? '';
      const page = marker.kind === 'notebook' && doc.startsWith('pg:') ? doc.slice(3) : null;
      if (file.trashed !== true || (page !== null && (waitForPages || purgedPages.has(page)))) {
        continue;
      }
      await setTrashed(ctx, file.id, false);
      untrashed++;
    }
    if (waitForPages) {
      // The `nb:` doc arrives with a later pull, which makes the next purge pass due.
      complete = false;
    } else {
      await addVoidRecords(ctx, [untrashKey]);
    }
  }
  ctx.step('void:untrash');
  let uploaded = 0;
  for (const docId of targetDocIds(ctx, marker, pages ?? [], files, purgedPages)) {
    const docKey = `${key}|${docId}`;
    if (handled[docKey] === true || !hasLocalState(await readDocSnapshot(ctx, docId))) {
      continue;
    }
    if ((await writeSnapshot(ctx, docId, { forceApply: true })) === 'confirmed') {
      await addVoidRecords(ctx, [docKey]);
      uploaded++;
    } else {
      // Read-only here (a newer schema): retried on a later pass, the record stays unwritten.
      complete = false;
    }
  }
  ctx.step('void:snapshot');
  if (!complete) {
    ctx.diag('sync.voidMarkerPending', { kind: marker.kind, untrashed, uploaded });
    return;
  }
  await finishVoidTarget(ctx, target);
  ctx.diag('sync.voidMarkerHandled', { kind: marker.kind, untrashed, uploaded });
  ctx.step('void:record');
}

async function handleVoidMarkers(
  ctx: Ctx,
  markers: readonly ReconciledVoidMarker[],
): Promise<void> {
  if (markers.length === 0) {
    return;
  }
  const handled = await ctx.deps.store.tx(['meta'], 'readonly', async (t) =>
    readStringSet(await metaGet(t, VOID_HANDLED_KEY)),
  );
  const library = markers.some((m) => m.kind === 'notebook') ? await libraryEntries(ctx) : null;
  for (const marker of markers) {
    const target = await voidTarget(ctx, marker, library);
    if (target !== null && handled[target.key] !== true) {
      await handleVoidTarget(ctx, target, handled);
    }
  }
}

// --- Drive trash for valid markers ------------------------------------------------------------------

interface TrashTarget {
  readonly key: string;
  /** The id `reconcilePurges` reports when it purges the target here (notebook id or `pg:` id). */
  readonly purgedId: string;
  readonly query: DriveQuery;
  readonly matches: (props: NenProps) => boolean;
}

async function collectTrashTargets(ctx: Ctx, skipped: ReadonlySet<string>): Promise<TrashTarget[]> {
  const entries = await libraryEntries(ctx);
  if (entries === null) {
    return [];
  }
  const targets: TrashTarget[] = [];
  const local = new Set(await localNotebookIds(ctx));
  for (const entry of entries) {
    if (isPurgeValid(entry)) {
      if (!skipped.has(entry.id)) {
        const id = entry.id;
        targets.push({
          key: `notebook:${id}:${hlcKey(entry.purgeOf)}`,
          purgedId: id,
          query: Q.and(Q.appProp('nb', id), Q.trashed(false)),
          matches: (props) => props.nb === id || props.doc === `nb:${id}`,
        });
      }
      continue;
    }
    if (!local.has(entry.id)) {
      continue;
    }
    for (const page of (await pageEntries(ctx, entry.id)) ?? []) {
      const docId = `pg:${page.id}`;
      if (isPurgeValid(page) && !skipped.has(docId)) {
        targets.push({
          key: `page:${page.id}:${hlcKey(page.purgeOf)}`,
          purgedId: docId,
          query: Q.and(Q.appProp('doc', docId), Q.trashed(false)),
          matches: (props) => props.doc === docId,
        });
      }
    }
  }
  return targets;
}

async function trashValidMarkers(
  ctx: Ctx,
  skipped: ReadonlySet<string>,
  listing: readonly DriveFile[] | undefined,
  purgedNow: ReadonlySet<string>,
): Promise<void> {
  const targets = await collectTrashTargets(ctx, skipped);
  if (targets.length === 0) {
    return;
  }
  const done = await ctx.deps.store.tx(['meta'], 'readonly', async (t) =>
    readStringSet(await metaGet(t, PROGRESS_KEY)),
  );
  // B11v: the full listing holds logs and snapshots only; a notebook target also lists its manifests (V9).
  const manifests =
    listing !== undefined && targets.some((target) => target.key.startsWith('notebook:'))
      ? (await listLiveVersionFiles(ctx)).files
      : [];
  // End B11v.
  for (const target of targets) {
    let files: readonly DriveFile[];
    if (listing !== undefined) {
      // A full listing also catches late files uploaded after the marker was first handled.
      files = [...listing, ...manifests]; // B11v: and the version manifests (V9).
    } else if (done[target.key] === true && !purgedNow.has(target.purgedId)) {
      // Handled, and nothing reached its docs since: a target purged here again had a file applied
      // after that (one naming no notebook, B11-fix ruling 11), so its files are listed again.
      continue;
    } else {
      files = (await ctx.drive.list(target.query, { signal: ctx.signal })).value;
    }
    let trashed = 0;
    for (const file of files) {
      const props = parseAppProperties(file.appProperties);
      if (file.trashed !== true && isTrashable(props) && target.matches(props)) {
        // B11v: isTrashable (V9).
        await setTrashed(ctx, file.id, true);
        trashed++;
        ctx.step('purge:trash');
      }
    }
    if (trashed > 0) {
      ctx.diag('sync.purgeTrashed', { files: trashed });
    }
    if (done[target.key] !== true) {
      ctx.alive();
      await ctx.deps.store.tx(['meta'], 'readwrite', async (t) => {
        const current = readStringSet(await metaGet(t, PROGRESS_KEY));
        await metaPut(t, PROGRESS_KEY, { ...current, [target.key]: true });
      });
    }
  }
}

// --- Orphans --------------------------------------------------------------------------------------

/**
 * §10: a stored `nb:` doc without any library entry is re-linked, so its notes stay reachable. B11-fix
 * ruling 8: only when two full reconciliations at least {@link ORPHAN_RELINK_AFTER_MS} apart found it
 * orphaned (first-seen time in `meta`, *Repair* included). An entry that another device created but
 * has not uploaded yet (or that a lagging listing missed) arrives meanwhile, and a placeholder never
 * races it: Yjs keeps one of two concurrent entries, with every field of the other lost.
 */
async function relinkOrphans(ctx: Ctx): Promise<void> {
  const { deps } = ctx;
  const lib = await readDocSnapshot(ctx, 'lib');
  if (
    !hasLocalState(lib) ||
    hasProblem(readProblem(lib.sync.problem)) ||
    (lib.sync.unapplied?.length ?? 0) > 0 ||
    deps.docStore.isReadOnly('lib')
  ) {
    return;
  }
  const entries = await libraryEntries(ctx);
  if (entries === null) {
    return;
  }
  const known = new Set(entries.map((e) => e.id));
  const orphans = (await localNotebookIds(ctx)).filter((id) => !known.has(id));
  const now = ctx.drive.serverNow();
  ctx.alive();
  const { due, fresh } = await deps.store.tx(['meta'], 'readwrite', async (t) => {
    const seen = readOrphanSeen(await metaGet(t, ORPHAN_SEEN_KEY));
    const next: Record<string, number> = {};
    const dueIds: string[] = [];
    let firstSeen = 0;
    for (const id of orphans) {
      const at = seen[id];
      // A first sighting, or a time ahead of the clock (it moved back): the wait starts now.
      if (at === undefined || at > now) {
        next[id] = now;
        firstSeen++;
        continue;
      }
      // Kept until the notebook is listed, so a crash before the re-link repeats it next time.
      next[id] = at;
      if (now - at >= ORPHAN_RELINK_AFTER_MS) {
        dueIds.push(id);
      }
    }
    // Ids that are listed again (or whose doc is gone) are dropped: their wait ends.
    if (Object.keys(next).length === 0) {
      await metaDelete(t, ORPHAN_SEEN_KEY);
    } else {
      await metaPut(t, ORPHAN_SEEN_KEY, next);
    }
    return { due: dueIds, fresh: firstSeen };
  });
  if (fresh > 0) {
    ctx.diag('sync.orphansSeen', { count: fresh });
  }
  if (due.length === 0) {
    return;
  }
  ctx.alive();
  const library = deps.library();
  for (const id of due) {
    if (library.notebooks.get(id) === null) {
      library.notebooks.create({ id, title: deps.titles.orphan() }, SYSTEM_ORIGIN);
    }
  }
  await deps.docStore.flush();
  ctx.diag('sync.orphansRelinked', { count: due.length });
}

/**
 * Remote blob GC candidates (B11-fix ruling 6): before the sweep deletes anything, the blobs of
 * every notebook whose valid purge marker this device sees for the first time are recorded as gone,
 * so the remote GC can trash them a day later. Local only: it runs under a newer `sync/vN` too.
 */
async function capturePurgedBlobs(ctx: Ctx): Promise<void> {
  const entries = await libraryEntries(ctx);
  if (entries === null) {
    return;
  }
  const markers = new Map<string, string>();
  for (const entry of entries) {
    if (isPurgeValid(entry)) {
      markers.set(markerKey(`notebook:${entry.id}`, entry), entry.id);
    }
  }
  await recordPurgedBlobs(ctx, markers);
}

/** One purge pass (idempotent; a crash at any point repeats work, never skips it). */
export async function runPurges(ctx: Ctx, options: PurgeRunOptions): Promise<void> {
  const { deps } = ctx;
  ctx.alive();
  await capturePurgedBlobs(ctx);
  const result = await reconcilePurges(
    {
      store: deps.store,
      docStore: deps.docStore,
      model: deps.model,
      scheduler: deps.scheduler,
      canCollect: createCanCollect(deps.store),
    },
    {
      recoveredTitle: (title) => deps.titles.recovered(title),
      ...(ctx.forceRetry && options.orphans ? { scanOrphanPages: true } : {}),
    },
  );
  if (result.purged.length > 0 || result.recovered.length > 0) {
    ctx.diag('sync.purgedLocal', {
      purged: result.purged.length,
      recovered: result.recovered.length,
    });
    ctx.step('purge:local');
  }
  // A newer `sync/vN` on Drive stops every Drive write (§3); the local half above still runs.
  if (ctx.folders.ids !== null && !ctx.updateRequired) {
    await handleVoidMarkers(ctx, result.voidMarkers);
    await trashValidMarkers(
      ctx,
      new Set(result.skippedInUse),
      options.listing,
      new Set(result.purged),
    );
  }
  if (options.orphans) {
    await relinkOrphans(ctx);
  }
  ctx.purgeDue = false;
}
