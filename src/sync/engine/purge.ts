import * as Y from 'yjs';
import {
  type HlcTimestamp,
  isPurgeValid,
  libraryOf,
  type NotebookEntry,
  notebookOf,
  type PageEntry,
  SYSTEM_ORIGIN,
} from '@/model';
import { type ReconciledVoidMarker, reconcilePurges } from '@/storage/purge';
import type { DriveFile } from '../drive/client';
import { NotFoundError } from '../drive/errors';
import { type DriveQuery, Q } from '../drive/query';
import { type NenProps, parseAppProperties } from '../format/appProperties';
import { createCanCollect, localNotebookIds } from './blobs';
import { type Ctx, hasLocalState, readDocSnapshot } from './context';
import { writeSnapshot } from './push';
import { hasProblem, metaGet, metaPut, readProblem, readStringSet } from './records';

/**
 * Purge reconciliation (ADR-0004 §10, B11 Deliverable 9). After every pull that applied something
 * and on the first cycle after `start()`:
 * 1. the local sweep (`reconcilePurges`, B2) purges validly marked notebooks and pages, saving
 *    later or unuploaded local changes into a recovered copy first (D8);
 * 2. every void marker (a purge raced with a restore) is undone on Drive: its files are untrashed,
 *    `forceApply` snapshots of its docs are uploaded, and only then is the marker cleared (a crash
 *    in between repeats the earlier steps, never skips them);
 * 3. the Drive files of every valid marker are trashed (never deleted), once per marker and again
 *    for late files seen in a full reconciliation listing;
 * 4. after a full reconciliation, `nb:` docs with no library entry are re-linked as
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

function pageEntries(ctx: Ctx, notebookId: string): Promise<PageEntry[] | null> {
  return withScratch(ctx, `nb:${notebookId}`, (doc) =>
    notebookOf(doc, ctx.deps.model).pages.list({ includeTrashed: true, includePurged: true }),
  );
}

function isSyncFile(props: NenProps | null): props is NenProps {
  return props !== null && (props.k === 'log' || props.k === 'snap');
}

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

// --- Void markers ---------------------------------------------------------------------------------

function voidQuery(marker: ReconciledVoidMarker): DriveQuery | null {
  switch (marker.kind) {
    case 'notebook':
      return Q.and(Q.appProp('nb', marker.notebookId), Q.trashed(true));
    case 'page':
      return Q.and(Q.appProp('doc', `pg:${marker.pageId}`), Q.trashed(true));
    case 'folder':
    case 'recording':
      // Folders live in `lib`; recordings are blobs, which purge never trashes.
      return null;
  }
}

async function voidDocIds(ctx: Ctx, marker: ReconciledVoidMarker): Promise<string[]> {
  switch (marker.kind) {
    case 'notebook': {
      const pages = (await pageEntries(ctx, marker.notebookId)) ?? [];
      return [`nb:${marker.notebookId}`, ...pages.map((p) => `pg:${p.id}`)];
    }
    case 'page':
      return [`pg:${marker.pageId}`];
    case 'folder':
      return ['lib'];
    case 'recording':
      return [`nb:${marker.notebookId}`];
  }
}

/** Clears the marker through the managed doc (a local write that the next push uploads). */
async function clearMarker(ctx: Ctx, marker: ReconciledVoidMarker): Promise<boolean> {
  const { deps } = ctx;
  if (marker.kind === 'notebook' || marker.kind === 'folder') {
    if (deps.docStore.isReadOnly('lib')) {
      return false;
    }
    const id = marker.kind === 'notebook' ? marker.notebookId : marker.folderId;
    ctx.alive();
    deps.library().clearVoidMarker({ kind: marker.kind, id }, SYSTEM_ORIGIN);
    return true;
  }
  const nbDocId = `nb:${marker.notebookId}` as const;
  if (deps.docStore.isReadOnly(nbDocId)) {
    return false;
  }
  ctx.alive();
  const doc = await deps.docStore.open(nbDocId);
  try {
    const nb = notebookOf(doc, deps.model);
    if (marker.kind === 'page') {
      nb.pages.clearVoidMarker(marker.pageId, SYSTEM_ORIGIN);
    } else {
      nb.recordings.clearVoidMarker(marker.recordingId, SYSTEM_ORIGIN);
    }
  } finally {
    deps.docStore.release(nbDocId);
  }
  return true;
}

async function undoVoidMarker(ctx: Ctx, marker: ReconciledVoidMarker): Promise<void> {
  const query = voidQuery(marker);
  if (query !== null) {
    const { value: files } = await ctx.drive.list(query, { signal: ctx.signal });
    for (const file of files) {
      if (file.trashed === true && isSyncFile(parseAppProperties(file.appProperties))) {
        await setTrashed(ctx, file.id, false);
      }
    }
  }
  ctx.step('void:untrash');
  for (const docId of await voidDocIds(ctx, marker)) {
    await writeSnapshot(ctx, docId, { forceApply: true });
  }
  ctx.step('void:snapshot');
  if (await clearMarker(ctx, marker)) {
    await ctx.deps.docStore.flush();
    ctx.diag('sync.voidMarkerCleared', { kind: marker.kind });
  }
  ctx.step('void:clear');
}

// --- Drive trash for valid markers ------------------------------------------------------------------

interface TrashTarget {
  readonly key: string;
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
): Promise<void> {
  const targets = await collectTrashTargets(ctx, skipped);
  if (targets.length === 0) {
    return;
  }
  const done = await ctx.deps.store.tx(['meta'], 'readonly', async (t) =>
    readStringSet(await metaGet(t, PROGRESS_KEY)),
  );
  for (const target of targets) {
    let files: readonly DriveFile[];
    if (listing !== undefined) {
      // A full listing also catches late files uploaded after the marker was first handled.
      files = listing;
    } else if (done[target.key] === true) {
      continue;
    } else {
      files = (await ctx.drive.list(target.query, { signal: ctx.signal })).value;
    }
    let trashed = 0;
    for (const file of files) {
      const props = parseAppProperties(file.appProperties);
      if (file.trashed !== true && isSyncFile(props) && target.matches(props)) {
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

/** §10: a stored `nb:` doc without any library entry is re-linked, so its notes stay reachable. */
async function relinkOrphans(ctx: Ctx): Promise<void> {
  const { deps } = ctx;
  const lib = await readDocSnapshot(ctx, 'lib');
  if (
    !hasLocalState(lib) ||
    hasProblem(readProblem(lib.sync.problem)) ||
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
  if (orphans.length === 0) {
    return;
  }
  ctx.alive();
  const library = deps.library();
  for (const id of orphans) {
    if (library.notebooks.get(id) === null) {
      library.notebooks.create({ id, title: deps.titles.orphan() }, SYSTEM_ORIGIN);
    }
  }
  await deps.docStore.flush();
  ctx.diag('sync.orphansRelinked', { count: orphans.length });
}

/** One purge pass (idempotent; a crash at any point repeats work, never skips it). */
export async function runPurges(ctx: Ctx, options: PurgeRunOptions): Promise<void> {
  const { deps } = ctx;
  ctx.alive();
  const result = await reconcilePurges(
    {
      store: deps.store,
      docStore: deps.docStore,
      model: deps.model,
      scheduler: deps.scheduler,
      canCollect: createCanCollect(deps.store),
    },
    { recoveredTitle: (title) => deps.titles.recovered(title) },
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
    for (const marker of result.voidMarkers) {
      await undoVoidMarker(ctx, marker);
    }
    await trashValidMarkers(ctx, new Set(result.skippedInUse), options.listing);
  }
  if (options.orphans) {
    await relinkOrphans(ctx);
  }
  ctx.purgeDue = false;
}
