import * as Y from 'yjs';
import { sha256Hex } from '@/lib/sha256';
import { type AssetEntry, notebookOf } from '@/model';
import type { BlobSyncRecord, BlobSyncState, LocalStore } from '@/storage';
import {
  BLOB_RANGE_THRESHOLD_BYTES,
  CORRUPT_RETRY_LIMIT,
  REMOTE_BLOB_GC_AGE_MS,
  REQUEST_MAX_ATTEMPTS,
} from '../config';
import { backoffDelayMs, sleep } from '../drive/backoff';
import type { DriveFile } from '../drive/client';
import {
  AuthError,
  DriveError,
  isAbort,
  NotFoundError,
  ParentGoneError,
  RetryableError,
  StorageFullError,
} from '../drive/errors';
import { Q } from '../drive/query';
import { buildAppProperties, parseAppProperties } from '../format/appProperties';
import { blobName } from '../format/names';
import { type Ctx, ensureIdPool, takeId } from './context';
import { activeFolders, byCreated, inFolders } from './folders';
import { type UploadCallbacks, uploadConfirmed } from './upload';

/**
 * Blobs (ADR-0004 §9): images, PDFs and audio live once per SHA-256 in `sync/v1/blobs/`. The
 * asset registry of every notebook doc decides which blobs a device needs; `blobSync` rows track
 * each one (`local` → `uploading` → `uploaded`, `remote` → `present`). Uploads dedupe by `sha`
 * first, persist a pool id before the request and confirm by checksum (S3); downloads verify the
 * bytes against the sha and Drive's `sha256Checksum` (S5). Remote GC only ever trashes, and only
 * when every registry entry is purged or unreferenced for more than 90 days.
 *
 * Everything that writes (the upload dedupe, untrash, self-heal and GC) stays inside the active
 * root's blobs folders (B11-fix ruling 4; usually one, more after two devices set up the root at
 * once): a copy in an old, trashed root is gone once Drive empties its trash, so it is never
 * adopted or untrashed. Downloads read such a copy only as a fallback, and then queue the bytes
 * for upload into the active root.
 */

const OCTET = 'application/octet-stream';

export interface AssetRef {
  readonly notebookId: string;
  readonly unrefAt: number | undefined;
  readonly lazy: boolean;
}

/** sha256 → every registry entry of the scanned notebook docs (shas without entries are absent). */
export type AssetRegistry = Map<string, AssetRef[]>;

function isLazyAsset(entry: AssetEntry): boolean {
  return entry.kind === 'audio' || entry.mime.startsWith('audio/');
}

async function readAssets(ctx: Ctx, notebookId: string): Promise<readonly AssetEntry[] | null> {
  const docId = `nb:${notebookId}`;
  const state = await ctx.deps.docStore.exportState(docId);
  if (state.byteLength === 0) {
    return null;
  }
  const scratch = new Y.Doc({ guid: docId });
  try {
    Y.applyUpdateV2(scratch, state);
    return notebookOf(scratch, ctx.deps.model).assets();
  } catch {
    return null;
  } finally {
    scratch.destroy();
  }
}

async function buildRegistry(
  ctx: Ctx,
  notebookIds: Iterable<string>,
): Promise<{ readonly registry: AssetRegistry; readonly scanned: ReadonlySet<string> }> {
  const registry: AssetRegistry = new Map();
  const scanned = new Set<string>();
  for (const notebookId of notebookIds) {
    if (scanned.has(notebookId)) {
      continue;
    }
    const assets = await readAssets(ctx, notebookId);
    if (assets === null) {
      continue;
    }
    scanned.add(notebookId);
    for (const entry of assets) {
      const list = registry.get(entry.sha256) ?? [];
      list.push({ notebookId, unrefAt: entry.unrefAt, lazy: isLazyAsset(entry) });
      registry.set(entry.sha256, list);
    }
  }
  return { registry, scanned };
}

/** Next row state after a scan: local presence moves `uploaded`/`present` ↔ `remote`. */
function scannedState(rec: BlobSyncRecord | undefined, has: boolean): BlobSyncState {
  if (rec === undefined) {
    return has ? 'local' : 'remote';
  }
  switch (rec.state) {
    case 'local':
    case 'uploading':
      return rec.state;
    case 'uploaded':
    case 'present':
      return has ? rec.state : 'remote';
    case 'remote':
    case 'downloading':
      return has ? 'present' : rec.state;
  }
}

function sameRow(a: BlobSyncRecord, b: BlobSyncRecord): boolean {
  return (
    a.state === b.state &&
    a.lazy === b.lazy &&
    a.owners.length === b.owners.length &&
    a.owners.every((owner, i) => b.owners[i] === owner)
  );
}

export async function listBlobRows(store: LocalStore): Promise<[string, BlobSyncRecord][]> {
  return store.tx(['blobSync'], 'readonly', async (t) => {
    const table = t.objectStore('blobSync');
    const [keys, rows] = await Promise.all([table.getAllKeys(), table.getAll()]);
    const out: [string, BlobSyncRecord][] = [];
    keys.forEach((key, i) => {
      const row = rows[i];
      if (row !== undefined) {
        out.push([key, row]);
      }
    });
    return out;
  });
}

/**
 * Writes the rows for a registry: owners are the scanned notebooks that reference the sha (plus,
 * for a partial scan, owners that were not scanned); `lazy` = every entry is audio (spec §8). An
 * `unrefAt` mark does not make a blob lazy: B2's GC may set it on a device that has not pulled the
 * referencing page yet, and the mark syncs everywhere until a device holding the page clears it.
 * A full scan drops rows nobody references unless their bytes still await upload.
 */
async function applyRegistry(
  ctx: Ctx,
  registry: AssetRegistry,
  scanned: ReadonlySet<string>,
  full: boolean,
): Promise<void> {
  const { store, blobStore } = ctx.deps;
  const has = new Map<string, boolean>();
  for (const sha of registry.keys()) {
    has.set(sha, await blobStore.has(sha));
  }
  ctx.alive();
  await store.tx(['blobSync'], 'readwrite', async (t) => {
    const table = t.objectStore('blobSync');
    const [keys, rows] = await Promise.all([table.getAllKeys(), table.getAll()]);
    const existing = new Map<string, BlobSyncRecord>();
    keys.forEach((key, i) => {
      const row = rows[i];
      if (row !== undefined) {
        existing.set(key, row);
      }
    });
    for (const [sha, rec] of existing) {
      if (registry.has(sha)) {
        continue;
      }
      const owners = full ? [] : rec.owners.filter((owner) => !scanned.has(owner));
      if (owners.length === 0 && full && rec.state !== 'local' && rec.state !== 'uploading') {
        await table.delete(sha);
      } else if (owners.length !== rec.owners.length) {
        await table.put({ ...rec, owners }, sha);
      }
    }
    for (const [sha, refs] of registry) {
      const rec = existing.get(sha);
      const others =
        full || rec === undefined ? [] : rec.owners.filter((owner) => !scanned.has(owner));
      const owners = [...new Set([...others, ...refs.map((r) => r.notebookId)])].sort();
      const refsLazy = refs.every((r) => r.lazy);
      const lazy = rec !== undefined && others.length > 0 ? rec.lazy && refsLazy : refsLazy;
      const state = scannedState(rec, has.get(sha) === true);
      const next: BlobSyncRecord =
        rec === undefined ? { state, owners, lazy, attempts: 0 } : { ...rec, state, owners, lazy };
      if (rec === undefined || !sameRow(rec, next)) {
        await table.put(next, sha);
      }
    }
  });
}

/** Asset scan of some notebook docs (after a pull applied them, or before a push). */
export async function scanAssets(ctx: Ctx, notebookIds: readonly string[]): Promise<void> {
  const { registry, scanned } = await buildRegistry(ctx, notebookIds);
  if (scanned.size === 0) {
    return;
  }
  await applyRegistry(ctx, registry, scanned, false);
}

/** Ids of every notebook doc with local state (stored state or ops). */
export async function localNotebookIds(ctx: Ctx): Promise<string[]> {
  const docIds = await ctx.deps.store.tx(['docs', 'ops'], 'readonly', async (t) => {
    const [keys, ops] = await Promise.all([
      t.objectStore('docs').getAllKeys(),
      t.objectStore('ops').getAll(),
    ]);
    return new Set<string>([...keys, ...ops.map((op) => op.docId)]);
  });
  return [...docIds]
    .filter((id) => id.startsWith('nb:'))
    .map((id) => id.slice(3))
    .sort();
}

/** Full asset scan (§7.7 step 4): rebuilds every row and returns the registry for self-heal/GC. */
export async function fullAssetScan(ctx: Ctx): Promise<AssetRegistry> {
  const { registry, scanned } = await buildRegistry(ctx, await localNotebookIds(ctx));
  await applyRegistry(ctx, registry, scanned, true);
  return registry;
}

// --- Drive lookups ----------------------------------------------------------------------------------

function sizeOf(file: DriveFile): number | undefined {
  const size = file.size === undefined ? Number.NaN : Number(file.size);
  return Number.isSafeInteger(size) && size >= 0 ? size : undefined;
}

function isBlobFileFor(file: DriveFile, sha: string): boolean {
  const props = parseAppProperties(file.appProperties);
  return props?.k === 'blob' && props.sha === sha && file.sha256Checksum === sha;
}

/**
 * Files holding `sha` with a matching checksum: untrashed first, then oldest first. `folderIds`
 * scopes the lookup to those folders (the active root's blobs folders); `null` searches every
 * folder, which only the download fallback does.
 */
async function findBlobFiles(
  ctx: Ctx,
  sha: string,
  folderIds: readonly string[] | null,
): Promise<DriveFile[]> {
  const bySha = Q.and(Q.appProp('k', 'blob'), Q.appProp('sha', sha));
  const query = folderIds === null ? bySha : Q.and(inFolders(folderIds), bySha);
  const { value } = await ctx.drive.list(query, { signal: ctx.signal });
  return value
    .filter((file) => isBlobFileFor(file, sha))
    .sort((a, b) => Number(a.trashed === true) - Number(b.trashed === true) || byCreated(a, b));
}

/** Untrashes a file; `false` when it no longer exists. */
async function untrash(ctx: Ctx, fileId: string): Promise<boolean> {
  ctx.alive();
  try {
    await ctx.drive.update(fileId, { trashed: false }, { signal: ctx.signal });
    return true;
  } catch (error) {
    if (error instanceof NotFoundError) {
      return false;
    }
    throw error;
  }
}

async function putRow(
  ctx: Ctx,
  sha: string,
  change: (rec: BlobSyncRecord | undefined) => BlobSyncRecord | null,
): Promise<void> {
  ctx.alive();
  await ctx.deps.store.tx(['blobSync'], 'readwrite', async (t) => {
    const table = t.objectStore('blobSync');
    const next = change(await table.get(sha));
    if (next !== null) {
      await table.put(next, sha);
    }
  });
}

function withoutTransient(rec: BlobSyncRecord): Omit<BlobSyncRecord, 'session' | 'problem'> {
  const { session: _session, problem: _problem, ...rest } = rec;
  return rest;
}

async function markUploaded(
  ctx: Ctx,
  sha: string,
  fileId: string,
  fallback: BlobSyncRecord,
): Promise<void> {
  await putRow(ctx, sha, (rec) => ({
    ...withoutTransient(rec ?? fallback),
    state: 'uploaded',
    fileId,
    attempts: 0,
  }));
}

// --- Upload ---------------------------------------------------------------------------------------------

async function readLocalBytes(
  ctx: Ctx,
  sha: string,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const blob = await ctx.deps.blobStore.get(sha);
  if (blob === null) {
    return null;
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if ((await sha256Hex(bytes)) !== sha) {
    return null;
  }
  return { bytes, mime: blob.type.length > 0 ? blob.type : OCTET };
}

function blobCallbacks(ctx: Ctx, sha: string): UploadCallbacks {
  const { store } = ctx.deps;
  return {
    replaceId: async (oldId) => {
      await ensureIdPool(ctx, 1);
      ctx.alive();
      return store.tx(['blobSync', 'meta'], 'readwrite', async (t) => {
        const table = t.objectStore('blobSync');
        const rec = await table.get(sha);
        if (rec?.fileId !== oldId) {
          throw new Error('sync: blob upload changed');
        }
        const id = await takeId(t);
        await table.put({ ...withoutTransient(rec), fileId: id }, sha);
        return id;
      });
    },
    loadSession: async (fileId) => {
      const rec = await store.tx(['blobSync'], 'readonly', async (t) =>
        t.objectStore('blobSync').get(sha),
      );
      return rec?.fileId === fileId && rec.session !== undefined ? rec.session : null;
    },
    saveSession: async (fileId, session) => {
      await putRow(ctx, sha, (rec) => {
        if (rec?.fileId !== fileId) {
          return null;
        }
        const { session: _old, ...rest } = rec;
        return session === null ? rest : { ...rest, session };
      });
    },
  };
}

/** Uploads one blob row (dedupe → persisted `uploading` → confirmed upload). */
async function uploadOne(
  ctx: Ctx,
  sha: string,
  row: BlobSyncRecord,
  blobsFolder: string,
): Promise<void> {
  const local = await readLocalBytes(ctx, sha);
  if (local === null) {
    // The bytes are gone or damaged locally: another device may still upload them.
    ctx.diag('sync.blobMissing');
    await putRow(ctx, sha, (rec) => ({
      ...withoutTransient(rec ?? row),
      state: 'remote',
      attempts: 0,
    }));
    return;
  }
  const existing = await findBlobFiles(ctx, sha, activeFolders(ctx, 'blobs'));
  const live = existing.find((file) => file.trashed !== true);
  if (live !== undefined) {
    await markUploaded(ctx, sha, live.id, row);
    ctx.step('blob:uploaded');
    return;
  }
  for (const file of existing) {
    if (await untrash(ctx, file.id)) {
      ctx.diag('sync.blobUntrashed', { fileId: file.id });
      await markUploaded(ctx, sha, file.id, row);
      ctx.step('blob:uploaded');
      return;
    }
  }
  let fileId = row.state === 'uploading' ? row.fileId : undefined;
  const resumed = fileId !== undefined;
  if (fileId === undefined) {
    await ensureIdPool(ctx, 1);
    ctx.alive();
    fileId = await ctx.deps.store.tx(['blobSync', 'meta'], 'readwrite', async (t) => {
      const table = t.objectStore('blobSync');
      const current = await table.get(sha);
      if (current?.state === 'uploading' && current.fileId !== undefined) {
        return current.fileId;
      }
      const id = await takeId(t);
      await table.put({ ...withoutTransient(current ?? row), state: 'uploading', fileId: id }, sha);
      return id;
    });
    ctx.step('blob:uploading');
  }
  const { fileId: confirmed } = await uploadConfirmed(
    ctx,
    fileId,
    {
      name: blobName(sha, local.mime),
      parents: [blobsFolder],
      mimeType: local.mime,
      appProperties: buildAppProperties({ k: 'blob', sha }),
      bytes: local.bytes,
      sha,
    },
    blobCallbacks(ctx, sha),
    resumed,
  );
  await markUploaded(ctx, sha, confirmed, row);
  ctx.step('blob:uploaded');
}

/** Failures that end the whole pass: retrying the next blob would only fail the same way. */
function isGlobalFailure(error: unknown): boolean {
  return (
    isAbort(error) ||
    error instanceof AuthError ||
    error instanceof StorageFullError ||
    error instanceof ParentGoneError
  );
}

export interface UploadBlobsOptions {
  /** Only the rows this notebook owns. */
  readonly owner?: string;
  /** Skips rows that already failed `CORRUPT_RETRY_LIMIT` times (they no longer hold docs back). */
  readonly skipExhausted?: boolean;
}

/**
 * Uploads every `local`/`uploading` blob (§6.6: before the docs that reference them). Returns the
 * notebooks whose docs must wait because one of their blobs failed; after
 * `CORRUPT_RETRY_LIMIT` failed attempts a blob no longer holds its docs back (their changes
 * matter more than a temporarily missing picture on other devices).
 */
export async function uploadBlobs(
  ctx: Ctx,
  options: UploadBlobsOptions = {},
): Promise<Set<string>> {
  const deferred = new Set<string>();
  const { owner, skipExhausted = false } = options;
  const rows = (await listBlobRows(ctx.deps.store)).filter(
    ([, row]) =>
      (row.state === 'local' || row.state === 'uploading') &&
      (owner === undefined || row.owners.includes(owner)) &&
      (!skipExhausted || row.attempts < CORRUPT_RETRY_LIMIT),
  );
  const blobsFolder = ctx.folders.ids?.blobs;
  if (blobsFolder === undefined) {
    for (const [, row] of rows) {
      row.owners.forEach((owner) => deferred.add(owner));
    }
    return deferred;
  }
  for (const [index, [sha, row]] of rows.entries()) {
    ctx.alive();
    ctx.setActivity('uploading', index, rows.length);
    try {
      await uploadOne(ctx, sha, row, blobsFolder);
    } catch (error) {
      if (isGlobalFailure(error)) {
        throw error;
      }
      ctx.diag('sync.blobUploadFailed', {
        code: error instanceof DriveError ? error.code : 'error',
      });
      const attempts = row.attempts + 1;
      await putRow(ctx, sha, (rec) => (rec === undefined ? null : { ...rec, attempts }));
      if (attempts < CORRUPT_RETRY_LIMIT) {
        row.owners.forEach((owner) => deferred.add(owner));
      }
    }
  }
  return deferred;
}

/**
 * The push gate of one notebook doc (§6.6 "owned blobs first", `WriteGate` in `push.ts`): scans
 * its asset registry again, after its payload was read, so every entry in that payload has a
 * row, then uploads the notebook's new blobs. `false` when one of them failed: the notebook's
 * docs wait for the next pass. Without it an asset registered while a pass runs would reach
 * Drive in the notebook's log with no row behind it, and its blob would stay on this device.
 */
export async function ensureNotebookBlobs(ctx: Ctx, notebookId: string): Promise<boolean> {
  await scanAssets(ctx, [notebookId]);
  const deferred = await uploadBlobs(ctx, { owner: notebookId, skipExhausted: true });
  return !deferred.has(notebookId);
}

// --- Download -----------------------------------------------------------------------------------------

async function downloadRanged(ctx: Ctx, fileId: string, size: number): Promise<Uint8Array> {
  const out = new Uint8Array(size);
  let offset = 0;
  let failures = 0;
  while (offset < size) {
    ctx.alive();
    const end = Math.min(size, offset + BLOB_RANGE_THRESHOLD_BYTES) - 1;
    try {
      const { value } = await ctx.drive.getMedia(fileId, {
        signal: ctx.signal,
        range: [offset, end],
      });
      if (value.byteLength === 0 || offset + value.byteLength > size) {
        throw new RetryableError(null, 'range');
      }
      out.set(value, offset);
      offset += value.byteLength;
      failures = 0;
    } catch (error) {
      failures++;
      if (!(error instanceof RetryableError) || failures >= REQUEST_MAX_ATTEMPTS) {
        throw error;
      }
      await sleep(ctx.deps.timers, backoffDelayMs(failures - 1, ctx.deps.random), ctx.signal);
    }
  }
  return out;
}

type RemoteBlob =
  | {
      readonly status: 'ok';
      readonly bytes: Uint8Array;
      readonly file: DriveFile;
      /** In one of the active root's blobs folders (false: a read fallback from elsewhere). */
      readonly active: boolean;
    }
  | { readonly status: 'missing' }
  | { readonly status: 'corrupt' };

/** Bytes of `file` when they hash to `sha` (S5); `null` when the file is gone, `'corrupt'` if not. */
async function readVerified(
  ctx: Ctx,
  sha: string,
  file: DriveFile,
): Promise<Uint8Array | null | 'corrupt'> {
  ctx.alive();
  const size = sizeOf(file);
  let bytes: Uint8Array;
  try {
    bytes =
      size !== undefined && size > BLOB_RANGE_THRESHOLD_BYTES
        ? await downloadRanged(ctx, file.id, size)
        : (await ctx.drive.getMedia(file.id, { signal: ctx.signal, expectedBytes: size })).value;
  } catch (error) {
    if (error instanceof NotFoundError) {
      return null;
    }
    throw error;
  }
  if ((await sha256Hex(bytes)) !== sha) {
    ctx.diag('sync.blobCorrupt', { fileId: file.id });
    return 'corrupt';
  }
  return bytes;
}

/**
 * Downloads and verifies `sha` from the first good Drive file (sha and `sha256Checksum`, S5).
 * Copies in the active root's blobs folders come first, and a trashed one there is brought back
 * (S9). Any other copy, such as one in an old root the user trashed, is only a read fallback
 * (B11-fix ruling 4): it is never untrashed, since that would not bring back its trashed folder.
 * One parent-unfiltered list serves both (`parents` tells them apart).
 */
async function fetchRemote(ctx: Ctx, sha: string): Promise<RemoteBlob> {
  const active = new Set(activeFolders(ctx, 'blobs'));
  const inActiveRoot = (file: DriveFile): boolean =>
    (file.parents ?? []).some((parent) => active.has(parent));
  const files = await findBlobFiles(ctx, sha, null);
  let corrupt = false;
  for (const file of [...files.filter(inActiveRoot), ...files.filter((f) => !inActiveRoot(f))]) {
    const bytes = await readVerified(ctx, sha, file);
    if (bytes === 'corrupt') {
      corrupt = true;
      continue;
    }
    if (bytes === null) {
      continue;
    }
    const active = inActiveRoot(file);
    if (!active) {
      ctx.diag('sync.blobOutsideRoot', { fileId: file.id });
    } else if (file.trashed === true && !ctx.needsDiscovery) {
      // A live reference needs it (S9): bring it back. Not while a folder change waits for
      // discovery: a copy inside a trashed root reads as trashed too, and stays as it is.
      await untrash(ctx, file.id);
    }
    return { status: 'ok', bytes, file, active };
  }
  return corrupt ? { status: 'corrupt' } : { status: 'missing' };
}

/**
 * Stores downloaded bytes. A copy from the active root makes the row `present`; a fallback copy
 * makes it `local`, so the next push uploads the bytes into the active root (its dedupe adopts a
 * copy there if one appeared meanwhile).
 */
async function storeDownloaded(
  ctx: Ctx,
  sha: string,
  remote: Extract<RemoteBlob, { status: 'ok' }>,
): Promise<void> {
  const { bytes, file, active } = remote;
  const mime = file.mimeType ?? OCTET;
  await ctx.deps.blobStore.put(new Blob([new Uint8Array(bytes)], { type: mime }), mime);
  await putRow(ctx, sha, (rec) => {
    const base = withoutTransient(
      rec ?? { state: 'present', owners: [], lazy: false, attempts: 0 },
    );
    if (active) {
      return { ...base, state: 'present', fileId: file.id, attempts: 0 };
    }
    const { fileId: _fileId, ...rest } = base;
    return { ...rest, state: 'local', attempts: 0 };
  });
  ctx.step('blob:downloaded');
}

/** One blob on demand (`requestBlob`): `null` when no device has uploaded it yet. */
export async function downloadBlob(ctx: Ctx, sha: string): Promise<Blob | null> {
  const remote = await fetchRemote(ctx, sha);
  if (remote.status !== 'ok') {
    return null;
  }
  await storeDownloaded(ctx, sha, remote);
  return ctx.deps.blobStore.get(sha);
}

/**
 * Eager downloads (§9): every non-lazy `remote` row (`downloading` counts as `remote` after a
 * restart). A missing file is simply not uploaded yet; a corrupt one counts an attempt and stops
 * eager retries after `CORRUPT_RETRY_LIMIT` until *Repair*. A network failure ends the pass.
 */
export async function downloadBlobs(ctx: Ctx): Promise<number> {
  const rows = (await listBlobRows(ctx.deps.store)).filter(
    ([, row]) =>
      (row.state === 'remote' || row.state === 'downloading') &&
      !row.lazy &&
      (row.attempts < CORRUPT_RETRY_LIMIT || ctx.forceRetry),
  );
  let downloaded = 0;
  for (const [index, [sha, row]] of rows.entries()) {
    ctx.alive();
    ctx.setActivity('downloading', index, rows.length);
    if (await ctx.deps.blobStore.has(sha)) {
      await putRow(ctx, sha, (rec) => (rec === undefined ? null : { ...rec, state: 'present' }));
      continue;
    }
    let remote: RemoteBlob;
    try {
      remote = await fetchRemote(ctx, sha);
    } catch (error) {
      if (isGlobalFailure(error)) {
        throw error;
      }
      ctx.diag('sync.blobDownloadFailed', {
        code: error instanceof DriveError ? error.code : 'error',
      });
      if (error instanceof RetryableError) {
        break;
      }
      continue;
    }
    if (remote.status === 'corrupt') {
      const attempts = row.attempts + 1;
      await putRow(ctx, sha, (rec) => (rec === undefined ? null : { ...rec, attempts }));
    } else if (remote.status === 'ok') {
      await storeDownloaded(ctx, sha, remote);
      downloaded++;
    }
  }
  return downloaded;
}

// --- Self-heal and remote GC (§9, reconciliation step 4) -------------------------------------------

export interface BlobMaintenance {
  readonly registry: AssetRegistry;
  /** Notebook ids with a valid purge marker in the library. */
  readonly purged: ReadonlySet<string>;
  /** False when any notebook doc has a problem or a library notebook has no local state yet. */
  readonly gcAllowed: boolean;
}

function isLiveRef(ref: AssetRef, purged: ReadonlySet<string>, now: number): boolean {
  return (
    !purged.has(ref.notebookId) &&
    (ref.unrefAt === undefined || now - ref.unrefAt <= REMOTE_BLOB_GC_AGE_MS)
  );
}

/**
 * Self-heal (S9): a blob with a live registry entry is untrashed, or re-queued for upload when
 * Drive lost it and this device has the bytes. Remote GC: a blob is trashed only when it has at
 * least one registry entry and all of them are purged or unreferenced for more than 90 days;
 * shas without entries are never touched. Only the active root's blobs folders count (ruling 4):
 * a copy in an old root neither satisfies a live reference nor is ever untrashed or trashed.
 */
export async function maintainRemoteBlobs(ctx: Ctx, input: BlobMaintenance): Promise<void> {
  const blobsFolders = activeFolders(ctx, 'blobs');
  if (input.registry.size === 0 || blobsFolders.length === 0) {
    return;
  }
  const { value: files } = await ctx.drive.list(
    Q.and(inFolders(blobsFolders), Q.appProp('k', 'blob')),
    { signal: ctx.signal },
  );
  const bySha = new Map<string, DriveFile[]>();
  for (const file of files) {
    const sha = parseAppProperties(file.appProperties)?.sha;
    if (sha !== undefined && isBlobFileFor(file, sha)) {
      const list = bySha.get(sha) ?? [];
      list.push(file);
      bySha.set(sha, list);
    }
  }
  const rows = new Map(await listBlobRows(ctx.deps.store));
  const now = ctx.deps.clock.now();
  for (const sha of [...input.registry.keys()].sort()) {
    ctx.alive();
    const refs = input.registry.get(sha) ?? [];
    const remote = bySha.get(sha) ?? [];
    if (refs.some((ref) => isLiveRef(ref, input.purged, now))) {
      if (remote.some((file) => file.trashed !== true)) {
        continue;
      }
      let restored = false;
      for (const file of remote) {
        if (await untrash(ctx, file.id)) {
          ctx.diag('sync.blobUntrashed', { fileId: file.id });
          restored = true;
          break;
        }
      }
      const row = rows.get(sha);
      if (!restored && row !== undefined && row.state !== 'local' && row.state !== 'uploading') {
        if (await ctx.deps.blobStore.has(sha)) {
          ctx.diag('sync.blobReupload');
          await putRow(ctx, sha, (rec) => {
            if (rec === undefined) {
              return null;
            }
            const { fileId: _fileId, ...rest } = withoutTransient(rec);
            return { ...rest, state: 'local', attempts: 0 };
          });
        }
      }
      continue;
    }
    if (!input.gcAllowed) {
      continue;
    }
    for (const file of remote) {
      if (file.trashed === true) {
        continue;
      }
      ctx.alive();
      try {
        await ctx.drive.update(file.id, { trashed: true }, { signal: ctx.signal });
        ctx.diag('sync.blobTrashed', { fileId: file.id });
      } catch (error) {
        if (!(error instanceof NotFoundError)) {
          throw error;
        }
      }
    }
  }
}

/**
 * The `canCollect` predicate for local blob GC (B11 Deliverable 4): a local blob may be collected
 * when no row tracks it or Drive is known to hold it; never while it is `local`, `uploading` or
 * `downloading`.
 */
export function createCanCollect(store: LocalStore): (sha256: string) => Promise<boolean> {
  return async (sha256) => {
    const rec = await store.tx(['blobSync'], 'readonly', async (t) =>
      t.objectStore('blobSync').get(sha256),
    );
    return (
      rec === undefined ||
      rec.state === 'uploaded' ||
      rec.state === 'present' ||
      rec.state === 'remote'
    );
  };
}
