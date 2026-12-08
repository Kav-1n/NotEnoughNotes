import * as Y from 'yjs';
import type { DocId } from '@/model';
import { CURRENT_SCHEMA, isDocId, isPurgeValid, isTrashed, libraryOf, parseDocId } from '@/model';
import type { SyncRecord } from '@/storage';
import { emptySyncRecord } from '@/storage';
import {
  APPLY_LARGE_BYTES,
  APPLY_QUIET_LARGE_MS,
  APPLY_QUIET_MS,
  CORRUPT_RETRY_LIMIT,
  QUARANTINE_RETRY_MS,
  SYNC_FORMAT_VERSION,
  TRASHED_ELSEWHERE_WINDOW_MS,
} from '../config';
import { backoffDelayMs, sleep } from '../drive/backoff';
import type { ChangesPage, DriveChange, DriveFile } from '../drive/client';
import { InvalidPageTokenError, NotFoundError } from '../drive/errors';
import { formatVersionOf, type NenProps, parseAppProperties } from '../format/appProperties';
import { type ContainerHeader, verifyAndDecode } from '../format/container';
import { scanAssets } from './blobs';
import {
  type Ctx,
  hasLocalState,
  readDocSnapshot,
  settleForeignOps,
  sortDocIds,
  unionIds,
} from './context';
import { byCreated, touchesActiveTree } from './folders';
import { pageEntries } from './purge';
import {
  advanceSV,
  type DocProblem,
  encodeProblem,
  metaGet,
  metaPut,
  readProblem,
} from './records';

/**
 * Pull (ADR-0004 §7): the change feed from `sync.pageToken`, and the apply path shared with
 * reconciliation. Every file is verified (hash, container, scratch decode) before it reaches a
 * doc (S5); a file counts as applied only inside the doc store's ops+sync transaction, and the page
 * token is stored only after the whole page committed (S4).
 */

export interface Candidate {
  readonly file: DriveFile;
  readonly props: NenProps & { readonly k: 'log' | 'snap'; readonly doc: string };
}

export function toCandidate(file: DriveFile): Candidate | null {
  const props = parseAppProperties(file.appProperties);
  if (props?.doc === undefined) {
    return null;
  }
  const { k, doc } = props;
  if (k !== 'log' && k !== 'snap') {
    return null;
  }
  return { file, props: { ...props, k, doc } };
}

/** Per doc in push order: snapshots newest first, then logs oldest first (§7.2). */
export function orderCandidates(ctx: Ctx, list: readonly Candidate[]): Candidate[] {
  const byDoc = new Map<string, Candidate[]>();
  for (const cand of list) {
    if (cand.props.nb !== undefined && cand.props.doc.startsWith('pg:')) {
      ctx.nbOf.set(cand.props.doc, cand.props.nb);
    }
    const group = byDoc.get(cand.props.doc) ?? [];
    group.push(cand);
    byDoc.set(cand.props.doc, group);
  }
  const out: Candidate[] = [];
  for (const docId of sortDocIds(byDoc.keys(), ctx)) {
    const group = byDoc.get(docId) ?? [];
    out.push(
      ...group.filter((c) => c.props.k === 'snap').sort((a, b) => byCreated(b.file, a.file)),
    );
    out.push(...group.filter((c) => c.props.k === 'log').sort((a, b) => byCreated(a.file, b.file)));
  }
  return out;
}

type Fetched =
  | { readonly status: 'ok'; readonly header: ContainerHeader; readonly payload: Uint8Array }
  | { readonly status: 'unsupported'; readonly reason: string }
  | { readonly status: 'corrupt'; readonly reason: string }
  | { readonly status: 'gone' };

function sizeOf(file: DriveFile): number | undefined {
  const size = file.size === undefined ? Number.NaN : Number(file.size);
  return Number.isSafeInteger(size) && size >= 0 ? size : undefined;
}

function scratchDecodes(payload: Uint8Array): boolean {
  const scratch = new Y.Doc();
  try {
    Y.applyUpdateV2(scratch, payload);
    return true;
  } catch {
    return false;
  } finally {
    scratch.destroy();
  }
}

/** Download, verify and scratch-decode; corrupt files are re-downloaded 3 times (§7.3). */
async function fetchVerified(ctx: Ctx, cand: Candidate): Promise<Fetched> {
  const { file, props } = cand;
  for (let attempt = 0; ; attempt++) {
    ctx.alive();
    let bytes: Uint8Array;
    try {
      bytes = (
        await ctx.drive.getMedia(file.id, { signal: ctx.signal, expectedBytes: sizeOf(file) })
      ).value;
    } catch (error) {
      if (error instanceof NotFoundError) {
        return { status: 'gone' };
      }
      throw error;
    }
    const decoded = await verifyAndDecode(bytes, {
      sha: props.sha,
      sha256Checksum: file.sha256Checksum,
      doc: props.doc,
      dev: props.dev,
    });
    let reason: string;
    if (decoded.status === 'ok') {
      if (decoded.kind !== props.k) {
        reason = 'kind';
      } else if (!scratchDecodes(decoded.payload)) {
        reason = 'scratch';
      } else {
        return { status: 'ok', header: decoded.header, payload: decoded.payload };
      }
    } else if (decoded.status === 'unsupported') {
      return decoded;
    } else {
      reason = decoded.reason;
    }
    if (attempt >= CORRUPT_RETRY_LIMIT) {
      return { status: 'corrupt', reason };
    }
    ctx.diag('sync.corruptRetry', { fileId: file.id, attempt: attempt + 1 });
    await sleep(ctx.deps.timers, backoffDelayMs(attempt, ctx.deps.random), ctx.signal);
  }
}

function withProblem(rec: SyncRecord, problem: DocProblem): SyncRecord {
  const { problem: _old, ...rest } = rec;
  const encoded = encodeProblem(problem);
  return encoded === undefined ? rest : { ...rest, problem: encoded };
}

/**
 * `rec` without `ids` in its `unapplied` list; the field goes when nothing is left (B11-fix ruling
 * 7). Returns `rec` itself when it listed none of them.
 */
export function withoutUnapplied(rec: SyncRecord, ids: Iterable<string>): SyncRecord {
  if (rec.unapplied === undefined) {
    return rec;
  }
  const drop = new Set(ids);
  const left = rec.unapplied.filter((id) => !drop.has(id));
  if (left.length === rec.unapplied.length) {
    return rec;
  }
  const { unapplied: _old, ...rest } = rec;
  return left.length === 0 ? rest : { ...rest, unapplied: left };
}

/** The pure `mutate` of `applyRemote`: applied ids, contiguous `syncedSV`, cleared problems. */
export function markApplied(
  rec: SyncRecord,
  fileId: string,
  extraIds: readonly string[],
  payload: Uint8Array | null,
  newerSchema: number | null,
): SyncRecord {
  const problem = readProblem(rec.problem);
  const next = withProblem(withoutUnapplied(rec, [fileId, ...extraIds]), {
    quarantined: problem.quarantined.filter((q) => q.fileId !== fileId),
    unsupported: problem.unsupported.filter((u) => u.fileId !== fileId),
    newerSchema:
      newerSchema === null ? problem.newerSchema : Math.max(newerSchema, problem.newerSchema ?? 0),
  });
  return {
    ...next,
    applied: unionIds(rec.applied, [fileId, ...extraIds]),
    syncedSV: payload === null ? rec.syncedSV : advanceSV(rec.syncedSV, payload),
  };
}

async function updateProblem(
  ctx: Ctx,
  docId: string,
  change: (problem: DocProblem) => DocProblem,
): Promise<void> {
  ctx.alive();
  await ctx.deps.store.tx(['sync'], 'readwrite', async (t) => {
    const rec = (await t.objectStore('sync').get(docId)) ?? emptySyncRecord(docId);
    await t.objectStore('sync').put(withProblem(rec, change(readProblem(rec.problem))));
  });
}

async function quarantine(ctx: Ctx, docId: string, fileId: string, reason: string): Promise<void> {
  ctx.diag('sync.quarantined', { fileId });
  const at = ctx.deps.clock.now();
  await updateProblem(ctx, docId, (p) => ({
    ...p,
    quarantined: [...p.quarantined.filter((q) => q.fileId !== fileId), { fileId, reason, at }],
  }));
}

async function recordUnsupported(
  ctx: Ctx,
  docId: string,
  fileId: string,
  reason: string,
): Promise<void> {
  ctx.diag('sync.unsupported', { fileId });
  const app = ctx.deps.device.appVersion;
  await updateProblem(ctx, docId, (p) => ({
    ...p,
    unsupported: [...p.unsupported.filter((u) => u.fileId !== fileId), { fileId, reason, app }],
  }));
}

export async function forgetProblem(ctx: Ctx, docId: string, fileId: string): Promise<void> {
  await updateProblem(ctx, docId, (p) => ({
    ...p,
    quarantined: p.quarantined.filter((q) => q.fileId !== fileId),
    unsupported: p.unsupported.filter((u) => u.fileId !== fileId),
  }));
}

function schemaLimit(docId: string): number {
  const parsed = parseDocId(docId);
  return parsed === null ? Number.MAX_SAFE_INTEGER : CURRENT_SCHEMA[parsed.kind];
}

/** The notebook a `nb:` or `pg:` file belongs to (`null` for `lib`, `prefs` and unknown pages). */
export function notebookOfCandidate(cand: Candidate): string | null {
  const parsed = parseDocId(cand.props.doc);
  if (parsed?.kind === 'nb') {
    return parsed.id;
  }
  return parsed?.kind === 'pg' ? (cand.props.nb ?? null) : null;
}

/**
 * Whether a page of a notebook is validly purged, read from the stored `nb:` doc once per notebook
 * (B11-fix ruling 11). One reader serves one batch: every `nb:` file of a batch comes before its
 * `pg:` files (`orderCandidates`), so a notebook is read after its last change in the batch.
 */
export type PurgedPages = (notebookId: string, pageId: string) => Promise<boolean>;

export function purgedPages(ctx: Ctx): PurgedPages {
  const byNotebook = new Map<string, ReadonlySet<string>>();
  return async (notebookId, pageId) => {
    let ids = byNotebook.get(notebookId);
    if (ids === undefined) {
      const pages = (await pageEntries(ctx, notebookId)) ?? [];
      ids = new Set(pages.filter((page) => isPurgeValid(page)).map((page) => page.id));
      byNotebook.set(notebookId, ids);
    }
    return ids.has(pageId);
  };
}

/**
 * A file of a validly purged notebook, or of a validly purged page of a live one (B11-fix ruling
 * 11): it goes back to Drive's trash and is never downloaded (§10). A file that names no notebook
 * is applied; the sweep that then purges its page again lists the page's files (`runPurges`).
 */
async function ofPurgedTarget(
  cand: Candidate,
  purged: ReadonlySet<string>,
  pages: PurgedPages,
): Promise<boolean> {
  const nb = notebookOfCandidate(cand);
  if (nb === null) {
    return false;
  }
  if (purged.has(nb)) {
    return true;
  }
  const parsed = parseDocId(cand.props.doc);
  return parsed?.kind === 'pg' && (await pages(nb, parsed.id));
}

export type ApplyOutcome =
  'applied' | 'skipped' | 'already' | 'quarantined' | 'unsupported' | 'gone' | 'purged';

/** Applies one remote log or snapshot (§7.3–§7.6). Safe to repeat (S10). */
export async function applyCandidate(
  ctx: Ctx,
  cand: Candidate,
  purged: ReadonlySet<string>,
  pages: PurgedPages = purgedPages(ctx),
): Promise<ApplyOutcome> {
  const { file, props } = cand;
  const docId = props.doc;
  const { deps } = ctx;
  const rec = await deps.store.tx(['sync'], 'readonly', async (t) =>
    t.objectStore('sync').get(docId),
  );
  if (rec?.applied.includes(file.id) === true) {
    return 'already';
  }
  const problem = readProblem(rec?.problem);
  if (problem.unsupported.some((u) => u.fileId === file.id && u.app === deps.device.appVersion)) {
    return 'unsupported';
  }
  const q = problem.quarantined.find((entry) => entry.fileId === file.id);
  if (q !== undefined && !ctx.forceRetry && deps.clock.now() - q.at < QUARANTINE_RETRY_MS) {
    return 'quarantined';
  }
  if (!isDocId(docId)) {
    await recordUnsupported(ctx, docId, file.id, 'docId');
    return 'unsupported';
  }
  if (await ofPurgedTarget(cand, purged, pages)) {
    if (file.trashed !== true) {
      try {
        ctx.alive();
        await ctx.drive.update(file.id, { trashed: true }, { signal: ctx.signal });
      } catch (error) {
        if (!(error instanceof NotFoundError)) {
          throw error;
        }
      }
    }
    return 'purged';
  }
  const fetched = await fetchVerified(ctx, cand);
  if (fetched.status === 'gone') {
    if (q !== undefined) {
      await forgetProblem(ctx, docId, file.id);
    }
    return 'gone';
  }
  if (fetched.status === 'unsupported') {
    await recordUnsupported(ctx, docId, file.id, fetched.reason);
    return 'unsupported';
  }
  if (fetched.status === 'corrupt') {
    await quarantine(ctx, docId, file.id, fetched.reason);
    return 'quarantined';
  }
  ctx.step('pull:downloaded');
  const { header, payload } = fetched;
  const covers = header.covers ?? [];
  const supersedes = header.supersedes ?? [];
  const listed = [...covers, ...supersedes];
  if (props.k === 'snap') {
    ctx.covers.set(file.id, { covers, supersedes, dev: header.dev });
    if (listed.length > 0 && header.forceApply !== true) {
      const local = await readDocSnapshot(ctx, docId);
      const applied = new Set(local.sync.applied);
      if (hasLocalState(local) && listed.every((id) => applied.has(id))) {
        // §7.6: everything it contains is already here; record it without touching the doc.
        ctx.alive();
        await deps.store.tx(['sync'], 'readwrite', async (t) => {
          const current = (await t.objectStore('sync').get(docId)) ?? emptySyncRecord(docId);
          await t.objectStore('sync').put(markApplied(current, file.id, [], null, null));
        });
        ctx.step('pull:applied');
        return 'skipped';
      }
    }
  }
  const newer = header.schema > schemaLimit(docId) ? header.schema : null;
  const large = payload.byteLength > APPLY_LARGE_BYTES && deps.docStore.isOpen(docId);
  await deps.scheduler.quiet(large ? APPLY_QUIET_LARGE_MS : APPLY_QUIET_MS, ctx.signal);
  ctx.alive();
  await deps.docStore.applyRemote(docId, payload, (current) =>
    markApplied(current, file.id, listed, payload, newer),
  );
  ctx.step('pull:applied');
  // Ruling 9: the applied op leaves nothing pending unless the doc has local changes of its own. A
  // stop before this settle leaves the op above the mark for the start pass or the push pass.
  await settleForeignOps(ctx, docId);
  return 'applied';
}

// --- Library reads for purge checks and the trashed-elsewhere event --------------------------------

interface LibraryView {
  readonly purged: Set<string>;
  readonly trashed: Set<string>;
}

export async function readLibraryView(ctx: Ctx): Promise<LibraryView> {
  const state = await ctx.deps.docStore.exportState('lib');
  const scratch = new Y.Doc({ guid: 'lib' });
  try {
    if (state.byteLength > 0) {
      Y.applyUpdateV2(scratch, state);
    }
    const entries = libraryOf(scratch, ctx.deps.model).notebooks.list({
      includeTrashed: true,
      includePurged: true,
    });
    return {
      purged: new Set(entries.filter((e) => isPurgeValid(e)).map((e) => e.id)),
      // In Trash, not purged: a purge tombstone keeps `deletedAt` but is no longer in Trash.
      trashed: new Set(entries.filter((e) => isTrashed(e)).map((e) => e.id)),
    };
  } finally {
    scratch.destroy();
  }
}

/**
 * When this device last changed a notebook: the newest `lastLocalAt` of its `nb:` doc and every
 * page doc it lists (the ADR-0004 §10 list; B11-fix ruling 5). `null` when it never did.
 */
async function lastNotebookEdit(ctx: Ctx, notebookId: string): Promise<number | null> {
  const pages = (await pageEntries(ctx, notebookId)) ?? [];
  let newest: number | null = null;
  const docIds: DocId[] = [`nb:${notebookId}`, ...pages.map((page): DocId => `pg:${page.id}`)];
  for (const docId of docIds) {
    const at = await ctx.deps.docStore.lastLocalAt(docId);
    if (at !== null && (newest === null || at.ms > newest)) {
      newest = at.ms;
    }
  }
  return newest;
}

async function notifyTrashedElsewhere(ctx: Ctx, before: LibraryView): Promise<void> {
  const { onEvent } = ctx.deps;
  if (onEvent === undefined) {
    return;
  }
  const after = await readLibraryView(ctx);
  const now = ctx.deps.clock.now();
  for (const notebookId of after.trashed) {
    if (before.trashed.has(notebookId) || ctx.notifiedTrash.has(notebookId)) {
      continue;
    }
    const last = await lastNotebookEdit(ctx, notebookId);
    if (last !== null && now - last <= TRASHED_ELSEWHERE_WINDOW_MS) {
      ctx.notifiedTrash.add(notebookId);
      onEvent({ type: 'trashedElsewhere', notebookId });
    }
  }
}

export interface ApplySummary {
  readonly applied: number;
  readonly touchedNotebooks: ReadonlySet<string>;
}

/** The listed files of each `nb:` and `pg:` doc in a batch (the docs local blob GC reads). */
function notebookFilesByDoc(list: readonly Candidate[]): Map<string, Set<string>> {
  const byDoc = new Map<string, Set<string>>();
  for (const cand of list) {
    const parsed = parseDocId(cand.props.doc);
    if (parsed?.kind === 'nb' || parsed?.kind === 'pg') {
      const ids = byDoc.get(parsed.docId) ?? new Set<string>();
      ids.add(cand.file.id);
      byDoc.set(parsed.docId, ids);
    }
  }
  return byDoc;
}

/**
 * Records the listed files of `nb:` and `pg:` docs that are not applied yet in `unapplied`, so
 * local blob GC holds their notebook until they are (B11-fix ruling 7): a page whose remote edits
 * have not arrived may reference blobs this device would otherwise call unreferenced. Applying a
 * file removes its id (`markApplied`); a pass that ends removes the rest of its batch, whose
 * outcome then lives in `problem` or needs nothing; a pass that throws leaves them for the next one.
 */
async function noteUnapplied(
  ctx: Ctx,
  byDoc: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<void> {
  if (byDoc.size === 0) {
    return;
  }
  ctx.alive();
  await ctx.deps.store.tx(['sync'], 'readwrite', async (t) => {
    const store = t.objectStore('sync');
    for (const [docId, ids] of byDoc) {
      const rec = (await store.get(docId)) ?? emptySyncRecord(docId);
      const known = new Set([...rec.applied, ...(rec.unapplied ?? [])]);
      const add = [...ids].filter((id) => !known.has(id));
      if (add.length > 0) {
        await store.put({ ...rec, unapplied: [...(rec.unapplied ?? []), ...add] });
      }
    }
  });
}

/** Removes a finished batch from `unapplied` (see `noteUnapplied`). */
async function settleUnapplied(
  ctx: Ctx,
  byDoc: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<void> {
  if (byDoc.size === 0) {
    return;
  }
  ctx.alive();
  await ctx.deps.store.tx(['sync'], 'readwrite', async (t) => {
    const store = t.objectStore('sync');
    for (const [docId, ids] of byDoc) {
      const rec = await store.get(docId);
      if (rec !== undefined) {
        const next = withoutUnapplied(rec, ids);
        if (next !== rec) {
          await store.put(next);
        }
      }
    }
  });
}

/** Applies candidates in order, then scans the assets of every touched notebook doc (§9). */
export async function applyAll(ctx: Ctx, list: readonly Candidate[]): Promise<ApplySummary> {
  const ordered = orderCandidates(ctx, list);
  if (ordered.length === 0) {
    return { applied: 0, touchedNotebooks: new Set() };
  }
  const notebookFiles = notebookFilesByDoc(ordered);
  await noteUnapplied(ctx, notebookFiles);
  const before = await readLibraryView(ctx);
  // `lib` files come first (§6.6); a library change in this batch (a restore that voids a purge
  // marker, §10) is seen before any notebook file is judged "late for a purged notebook". `nb:`
  // files come before `pg:` files, so the same holds for pages (B11-fix ruling 11).
  let purged = before.purged;
  const pages = purgedPages(ctx);
  let applied = 0;
  let libTouched = false;
  const touched = new Set<string>();
  ctx.setActivity('downloading', 0, ordered.length);
  for (const [index, cand] of ordered.entries()) {
    const outcome = await applyCandidate(ctx, cand, purged, pages);
    if (outcome === 'applied') {
      applied++;
      const parsed = parseDocId(cand.props.doc);
      if (parsed?.kind === 'lib') {
        libTouched = true;
        purged = (await readLibraryView(ctx)).purged;
      } else if (parsed?.kind === 'nb') {
        touched.add(parsed.id);
      }
    }
    ctx.setActivity('downloading', index + 1, ordered.length);
  }
  await settleUnapplied(ctx, notebookFiles);
  if (touched.size > 0) {
    await scanAssets(ctx, [...touched]);
  }
  if (libTouched) {
    await notifyTrashedElsewhere(ctx, before);
  }
  if (applied > 0) {
    ctx.purgeDue = true;
  }
  return { applied, touchedNotebooks: touched };
}

/** Removed files leave `applied` and `unapplied` (one batch transaction per page). */
async function forgetRemoved(ctx: Ctx, removed: ReadonlySet<string>): Promise<void> {
  for (const id of removed) {
    ctx.covers.delete(id);
  }
  ctx.alive();
  await ctx.deps.store.tx(['sync'], 'readwrite', async (t) => {
    const store = t.objectStore('sync');
    const all = await store.getAll();
    for (const rec of all) {
      const next = withoutUnapplied(
        rec.applied.some((id) => removed.has(id))
          ? { ...rec, applied: rec.applied.filter((id) => !removed.has(id)) }
          : rec,
        removed,
      );
      if (next !== rec) {
        await store.put(next);
      }
    }
  });
}

function isOwnFolder(ctx: Ctx, fileId: string): boolean {
  const { rootId, ids } = ctx.folders;
  return fileId === rootId || (ids !== null && Object.values(ids).includes(fileId));
}

async function processChanges(ctx: Ctx, changes: readonly DriveChange[]): Promise<void> {
  const removed = new Set<string>();
  const candidates: Candidate[] = [];
  for (const change of changes) {
    const file = change.file;
    if (change.removed || file === undefined) {
      removed.add(change.fileId);
      if (isOwnFolder(ctx, change.fileId)) {
        ctx.needsDiscovery = true;
      }
      continue;
    }
    const props = parseAppProperties(file.appProperties);
    if (props === null) {
      continue;
    }
    if (props.k === 'root') {
      ctx.needsDiscovery = true;
    } else if (props.k === 'dir') {
      const version = formatVersionOf(props.dir);
      if (version !== null && version > SYNC_FORMAT_VERSION && file.trashed !== true) {
        ctx.updateRequired = true;
      }
      // Own folders, and duplicates another device created under the active root, whose files
      // count as the root's (B11-fix ruling 4). Folders of other roots change nothing here.
      if (touchesActiveTree(ctx, file)) {
        ctx.needsDiscovery = true;
      }
    } else if (props.k === 'log' || props.k === 'snap') {
      // Own files too: they are normally in `applied` already (no download), but a local purge
      // deletes the sync record, and an undone purge (void marker) must be able to re-apply them.
      const cand = toCandidate(file);
      if (cand !== null) {
        candidates.push(cand);
      }
    }
  }
  if (removed.size > 0) {
    await forgetRemoved(ctx, removed);
  }
  await applyAll(ctx, candidates);
}

function readToken(raw: unknown): string | null {
  return typeof raw === 'string' && raw.length > 0 ? raw : null;
}

/**
 * One pass over the change feed. Returns `'needsReconcile'` when there is no page token yet or
 * Drive rejected it (the caller then runs a full reconciliation, which stores a fresh token).
 */
export async function pullChanges(ctx: Ctx): Promise<'ok' | 'needsReconcile'> {
  const { store, clock } = ctx.deps;
  const stored = await store.tx(['meta'], 'readonly', async (t) =>
    readToken(await metaGet(t, 'sync.pageToken')),
  );
  if (stored === null) {
    return 'needsReconcile';
  }
  let token: string = stored;
  for (;;) {
    ctx.alive();
    let page: ChangesPage;
    try {
      page = (await ctx.drive.listChanges(token, { signal: ctx.signal })).value;
    } catch (error) {
      if (error instanceof InvalidPageTokenError) {
        ctx.diag('sync.invalidPageToken');
        return 'needsReconcile';
      }
      throw error;
    }
    await processChanges(ctx, page.changes);
    const last = page.nextPageToken === undefined;
    const next: string = page.nextPageToken ?? page.newStartPageToken ?? token;
    ctx.alive();
    await store.tx(['meta'], 'readwrite', async (t) => {
      await metaPut(t, 'sync.pageToken', next);
      if (last) {
        await metaPut(t, 'sync.lastPullAt', clock.now());
      }
    });
    ctx.step('pull:token');
    if (last) {
      return 'ok';
    }
    token = next;
  }
}
