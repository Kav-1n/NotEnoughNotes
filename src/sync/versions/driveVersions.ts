import { sha256Hex } from '@/lib/sha256';
import { notebookDocId } from '@/model';
import { VERSION_MANIFEST_MAX_BYTES } from '../config';
import type { DriveFile } from '../drive/client';
import { AuthError, ConflictError, isAbort, NotFoundError, ParentGoneError } from '../drive/errors';
import { Q } from '../drive/query';
import { buildAppProperties, parseAppProperties } from '../format/appProperties';
import {
  chooseCodec,
  type ContainerHeader,
  encodeContainer,
  verifyAndDecode,
} from '../format/container';
import { verName } from '../format/names';
import { type Ctx, ensureIdPool, nextCounter, takeId } from '../engine/context';
import { byCreated } from '../engine/folders';
import { OCTET_STREAM, schemaOf } from '../engine/push';
import { creating, memorySessions, type UploadCallbacks, uploadConfirmed } from '../engine/upload';
import {
  DRIVE_VERSION_MAX_DEVICE_NAME,
  DRIVE_VERSION_MAX_TITLE,
  type DriveVersionManifest,
  type DriveVersionSnapshotRef,
  encodeDriveManifest,
  parseDriveManifest,
} from './driveManifest';
import { selectDriveVersionsToKeep } from './retention';

/**
 * Drive version manifests, the engine side (B11v V8; ADR-0004 §3, §11). A manifest is a kind 3 container
 * (`k=ver`, flat in `sync/v1/versions/`) naming one notebook's confirmed `.nensnap` heads and every blob they
 * reference. This module lists, reads (verified, cached per engine session), writes and prunes manifests, and reads
 * the pins that keep a retained manifest restorable: its snapshots are never retired (§8) and its blobs never
 * collected (§9). The daily step that decides when to write one is in `./driveStep`.
 */

// --- App host and explicit requests ---------------------------------------------------------------

/** Why no manifest was written (codes only; the e2e hook and diagnostics report them). */
export type DriveVersionNotReady =
  | 'noHost'
  | 'detached'
  | 'cancelled'
  | 'offline'
  | 'hidden'
  | 'noFolder'
  | 'updateRequired'
  | 'notInLibrary'
  | 'notLocal'
  | 'busy'
  | 'unsynced'
  | 'unapplied'
  | 'header'
  | 'notQuiet'
  | 'yield'
  | 'snapshot'
  | 'noHead'
  | 'tooLarge'
  | 'failed';

export type DriveVersionResult =
  | { readonly status: 'created'; readonly versionId: string; readonly fileId: string }
  | { readonly status: 'notReady'; readonly reason: DriveVersionNotReady };

export function notReady(reason: DriveVersionNotReady): DriveVersionResult {
  return { status: 'notReady', reason };
}

/** What the app gives the engine for daily manifests (`SyncEngineDeps` has no idle signal). */
export interface DriveVersionsHost {
  /** `services.idle.isIdle()`: daily manifests are written only while the app is idle. */
  readonly isIdle: () => boolean;
}

interface PendingRequest {
  readonly notebookId: string;
  readonly settle: (result: DriveVersionResult) => void;
}

export interface HostState {
  readonly host: DriveVersionsHost;
  readonly requests: Set<PendingRequest>;
}

/** Keyed by the engine's `LocalStore` (`deps.store`), which the app composes the engine with. */
const hosts = new WeakMap<object, HostState>();

function settleAll(state: HostState, result: DriveVersionResult): void {
  for (const request of [...state.requests]) {
    request.settle(result);
  }
}

/**
 * Attaches the app's host to the engine that uses `store`. Without a host the engine writes no daily manifests
 * (explicit requests resolve `noHost`). Returns the detach function; detaching settles waiting requests.
 */
export function attachDriveVersionsHost(store: object, host: DriveVersionsHost): () => void {
  const state: HostState = { host, requests: new Set() };
  const previous = hosts.get(store);
  hosts.set(store, state);
  if (previous !== undefined) {
    settleAll(previous, notReady('detached'));
  }
  return () => {
    if (hosts.get(store) === state) {
      hosts.delete(store);
    }
    settleAll(state, notReady('detached'));
  };
}

export interface DriveVersionRequest {
  /** Settles once the next version step handled the notebook (or on `cancel`/detach). */
  readonly promise: Promise<DriveVersionResult>;
  readonly cancel: () => void;
}

/**
 * Asks the engine for a manifest of `notebookId` at its next version step, regardless of the daily rule and the
 * quiet time (E2E builds and tests; B11v deliverable 4). The caller then triggers a cycle (`resolve('repair')`).
 */
export function requestDriveVersion(store: object, notebookId: string): DriveVersionRequest {
  const state = hosts.get(store);
  if (state === undefined) {
    return { promise: Promise.resolve(notReady('noHost')), cancel: () => undefined };
  }
  let resolve: (result: DriveVersionResult) => void = () => undefined;
  const promise = new Promise<DriveVersionResult>((r) => {
    resolve = r;
  });
  const request: PendingRequest = {
    notebookId,
    settle: (result) => {
      if (state.requests.delete(request)) {
        resolve(result);
      }
    },
  };
  state.requests.add(request);
  return {
    promise,
    cancel: () => {
      request.settle(notReady('cancelled'));
    },
  };
}

export function hostOf(ctx: Ctx): HostState | null {
  return hosts.get(ctx.deps.store) ?? null;
}

/** Notebook ids with a waiting explicit request, oldest request first. */
export function requestedNotebooks(state: HostState): string[] {
  return [...new Set([...state.requests].map((request) => request.notebookId))];
}

export function settleRequests(
  state: HostState,
  notebookId: string | null,
  result: DriveVersionResult,
): void {
  for (const request of [...state.requests]) {
    if (notebookId === null || request.notebookId === notebookId) {
      request.settle(result);
    }
  }
}

// --- Session cache ----------------------------------------------------------------------------------

export type ManifestRead =
  | { readonly status: 'ok'; readonly manifest: DriveVersionManifest }
  | { readonly status: 'corrupt' }
  | { readonly status: 'unsupported' };

interface SessionCache {
  /** Manifests are immutable: a read is valid for as long as the file keeps its id and `sha`. */
  readonly manifests: Map<string, { readonly sha: string; readonly read: ManifestRead }>;
  folder: { readonly rootId: string; readonly v1: string; readonly id: string } | null;
  /** UTC day of the last prune of every notebook's manifests. */
  lastPruneDay: number | null;
  /** Notebooks whose daily manifest failed for a reason that lasts (UTC day of the failure). */
  readonly skipped: Map<string, number>;
}

/** Keyed by `ctx.covers`, which lives exactly as long as one engine (a new engine starts empty). */
const sessions = new WeakMap<object, SessionCache>();

export function sessionOf(ctx: Ctx): SessionCache {
  let cache = sessions.get(ctx.covers);
  if (cache === undefined) {
    cache = { manifests: new Map(), folder: null, lastPruneDay: null, skipped: new Map() };
    sessions.set(ctx.covers, cache);
  }
  return cache;
}

// --- Listing and reading -------------------------------------------------------------------------------

/** A live `k=ver` file with the appProperties a manifest needs. */
export interface VersionFile {
  readonly file: DriveFile;
  readonly notebookId: string;
  readonly deviceId: string;
  readonly sha: string;
  readonly sch: number | undefined;
  /** Drive `createdTime` in ms; `null` when unreadable (such a file is never pruned). */
  readonly createdMs: number | null;
}

/**
 * Every live manifest file, wherever it is (like `listLiveSyncFiles`, not filtered by parent: a manifest's pins
 * hold for as long as it is live).
 */
export async function listLiveVersionFiles(
  ctx: Ctx,
): Promise<{ readonly files: DriveFile[]; readonly date: number }> {
  const { value, date } = await ctx.drive.list(Q.and(Q.appProp('k', 'ver'), Q.trashed(false)), {
    signal: ctx.signal,
  });
  return { files: value.filter((file) => file.trashed !== true), date };
}

export function createdMsOf(file: DriveFile): number | null {
  const ms = file.createdTime === undefined ? Number.NaN : Date.parse(file.createdTime);
  return Number.isFinite(ms) ? ms : null;
}

export function versionFilesOf(files: readonly DriveFile[]): VersionFile[] {
  const out: VersionFile[] = [];
  for (const file of files) {
    const props = parseAppProperties(file.appProperties);
    if (
      props?.k !== 'ver' ||
      props.nb === undefined ||
      props.dev === undefined ||
      props.sha === undefined
    ) {
      continue;
    }
    out.push({
      file,
      notebookId: props.nb,
      deviceId: props.dev,
      sha: props.sha,
      sch: props.sch,
      createdMs: createdMsOf(file),
    });
  }
  return out;
}

/**
 * Verifies and parses downloaded manifest bytes: SHA-256 equal to the `sha` appProperty and Drive's checksum, a kind
 * 3 container naming the file's notebook and device, a valid payload. A newer container is `unsupported`; so is a
 * payload this build cannot parse when the file declares a newer notebook schema. Anything else invalid is `corrupt`.
 */
export async function decodeManifestFile(
  bytes: Uint8Array,
  file: Pick<VersionFile, 'notebookId' | 'deviceId' | 'sha' | 'sch'> & {
    readonly sha256Checksum?: string | undefined;
  },
): Promise<ManifestRead> {
  const decoded = await verifyAndDecode(
    bytes,
    {
      sha: file.sha,
      sha256Checksum: file.sha256Checksum,
      doc: notebookDocId(file.notebookId),
      dev: file.deviceId,
    },
    { maxPayloadBytes: VERSION_MANIFEST_MAX_BYTES },
  );
  if (decoded.status === 'unsupported') {
    return { status: 'unsupported' };
  }
  if (decoded.status !== 'ok' || decoded.kind !== 'version') {
    return { status: 'corrupt' };
  }
  const manifest = parseDriveManifest(decoded.payload, {
    notebookId: file.notebookId,
    deviceId: file.deviceId,
  });
  if (manifest !== null) {
    return { status: 'ok', manifest };
  }
  const newer = file.sch !== undefined && file.sch > schemaOf(notebookDocId(file.notebookId));
  return newer ? { status: 'unsupported' } : { status: 'corrupt' };
}

/** The manifest in `file` (downloaded once per session); `null` when the file is gone. */
export async function readManifest(ctx: Ctx, file: VersionFile): Promise<ManifestRead | null> {
  const cache = sessionOf(ctx);
  const known = cache.manifests.get(file.file.id);
  if (known?.sha === file.sha) {
    return known.read;
  }
  ctx.alive();
  let bytes: Uint8Array;
  try {
    bytes = (await ctx.drive.getMedia(file.file.id, { signal: ctx.signal })).value;
  } catch (error) {
    if (error instanceof NotFoundError) {
      return null;
    }
    throw error;
  }
  const read = await decodeManifestFile(bytes, {
    ...file,
    sha256Checksum: file.file.sha256Checksum,
  });
  cache.manifests.set(file.file.id, { sha: file.sha, read });
  return read;
}

/** Snapshot file ids and blob hashes retained manifests name, or `all` when one cannot be read by this build. */
export type VersionPins =
  { readonly snapshots: ReadonlySet<string>; readonly blobs: ReadonlySet<string> } | 'all';

/**
 * Reads every live manifest (V8: before any §8 retirement or §9 collection). Manifests of a validly purged notebook
 * pin nothing (its files are trashed with it); a corrupt or vanished manifest pins nothing (it can never be
 * restored); an unsupported one (a newer build's) pins everything, so this build retires and collects nothing.
 */
export async function readVersionPins(
  ctx: Ctx,
  purged: ReadonlySet<string>,
  listed?: readonly VersionFile[],
): Promise<VersionPins> {
  const files = listed ?? versionFilesOf((await listLiveVersionFiles(ctx)).files);
  const snapshots = new Set<string>();
  const blobs = new Set<string>();
  for (const file of files) {
    if (purged.has(file.notebookId)) {
      continue;
    }
    const read = await readManifest(ctx, file);
    if (read === null || read.status === 'corrupt') {
      continue;
    }
    if (read.status === 'unsupported') {
      return 'all';
    }
    for (const ref of Object.values(read.manifest.snapshots)) {
      snapshots.add(ref.fileId);
    }
    for (const sha of read.manifest.blobs) {
      blobs.add(sha);
    }
  }
  return { snapshots, blobs };
}

/**
 * The blob pins of one remote GC pass (§9): every blob a retained manifest names, or `unknown` when a manifest this
 * build cannot read pins everything or the manifests could not be read (that pass then trashes nothing).
 */
export async function readBlobPins(
  ctx: Ctx,
  purged: ReadonlySet<string>,
): Promise<ReadonlySet<string> | 'unknown'> {
  try {
    const pins = await readVersionPins(ctx, purged);
    return pins === 'all' ? 'unknown' : pins.blobs;
  } catch (error) {
    if (isAbort(error) || error instanceof AuthError) {
      throw error;
    }
    ctx.diag('sync.versionPinsFailed', { error: error instanceof Error ? error.name : 'unknown' });
    return 'unknown';
  }
}

// --- Writing ------------------------------------------------------------------------------------------

/**
 * Live `versions` folders of the active root, oldest first: the ones under this device's `v1` folder or under any
 * live `sync` or `v1` folder of the root (duplicates other devices created).
 */
export async function listVersionFolders(ctx: Ctx): Promise<DriveFile[]> {
  const { rootId, ids } = ctx.folders;
  if (rootId === null || ids === null) {
    return [];
  }
  const parents = new Set([ids.v1]);
  if (ctx.activeDirs !== null && ctx.activeDirs.rootId === rootId) {
    for (const id of ctx.activeDirs.tree) {
      parents.add(id);
    }
  }
  const { value } = await ctx.drive.list(
    Q.and(Q.appProp('k', 'dir'), Q.appProp('dir', 'versions'), Q.trashed(false)),
    { signal: ctx.signal },
  );
  return value
    .filter(
      (file) => file.trashed !== true && (file.parents ?? []).some((parent) => parents.has(parent)),
    )
    .sort(byCreated);
}

/**
 * The `versions` folder under this device's `v1` folder: the oldest live one under the active root, else a new one
 * (an id from the pool; a `409` means it exists already). Cached per root for the session.
 */
async function versionsFolder(ctx: Ctx): Promise<string> {
  const { rootId, ids } = ctx.folders;
  if (rootId === null || ids === null) {
    throw new Error('sync: no folder tree');
  }
  const cache = sessionOf(ctx);
  if (cache.folder !== null && cache.folder.rootId === rootId && cache.folder.v1 === ids.v1) {
    return cache.folder.id;
  }
  const [found] = await listVersionFolders(ctx);
  let id: string;
  if (found !== undefined) {
    id = found.id;
  } else {
    await ensureIdPool(ctx, 1);
    ctx.alive();
    id = await ctx.deps.store.tx(['meta'], 'readwrite', (t) => takeId(t));
    const folderId = id;
    try {
      await creating(ctx, () =>
        ctx.drive.createFolder(
          {
            id: folderId,
            name: 'versions',
            parents: [ids.v1],
            appProperties: buildAppProperties({ k: 'dir', dir: 'versions' }),
          },
          { signal: ctx.signal },
        ),
      );
    } catch (error) {
      if (!(error instanceof ConflictError)) {
        throw error;
      }
    }
  }
  cache.folder = { rootId, v1: ids.v1, id };
  return id;
}

export interface ManifestDraft {
  readonly notebookId: string;
  readonly title: string;
  readonly snapshots: Readonly<Record<string, DriveVersionSnapshotRef>>;
  readonly blobs: readonly string[];
}

export type UploadedVersion =
  | {
      readonly status: 'created';
      readonly versionId: string;
      readonly fileId: string;
      readonly file: VersionFile;
    }
  | { readonly status: 'tooLarge' };

/**
 * Uploads one manifest (S3: done only once Drive reports the matching checksum). Its `versionId` is the first pool id
 * it was given. Nothing is kept locally while it uploads: a manifest lost to a crash is simply written again at the
 * next step, and a duplicate is harmless (retention prunes it).
 */
export async function uploadDriveVersion(ctx: Ctx, draft: ManifestDraft): Promise<UploadedVersion> {
  const { deps } = ctx;
  const folderId = await versionsFolder(ctx);
  await ensureIdPool(ctx, 1);
  ctx.alive();
  const { initialId, n } = await deps.store.tx(['meta'], 'readwrite', async (t) => ({
    initialId: await takeId(t),
    n: await nextCounter(t),
  }));
  const manifest: DriveVersionManifest = {
    versionId: initialId,
    notebookId: draft.notebookId,
    title: draft.title.slice(0, DRIVE_VERSION_MAX_TITLE),
    createdAt: deps.clock.now(),
    deviceId: deps.deviceId,
    deviceName: deps.device.name.slice(0, DRIVE_VERSION_MAX_DEVICE_NAME),
    snapshots: draft.snapshots,
    blobs: draft.blobs,
  };
  const payload = encodeDriveManifest(manifest);
  if (payload.byteLength > VERSION_MANIFEST_MAX_BYTES) {
    ctx.diag('sync.versionTooLarge', { bytes: payload.byteLength });
    return { status: 'tooLarge' };
  }
  const nbDoc = notebookDocId(draft.notebookId);
  const header: ContainerHeader = {
    doc: nbDoc,
    nb: draft.notebookId,
    dev: deps.deviceId,
    schema: schemaOf(nbDoc),
    at: deps.hlc.now(),
    app: deps.device.appVersion,
  };
  const bytes = await encodeContainer(header, payload, {
    kind: 'version',
    codec: chooseCodec(payload),
  });
  const sha = await sha256Hex(bytes);
  const callbacks: UploadCallbacks = {
    ...memorySessions(ctx),
    replaceId: async () => {
      await ensureIdPool(ctx, 1);
      ctx.alive();
      return deps.store.tx(['meta'], 'readwrite', (t) => takeId(t));
    },
  };
  const sch = schemaOf(nbDoc);
  let uploaded: { readonly fileId: string; readonly file: DriveFile };
  try {
    uploaded = await uploadConfirmed(
      ctx,
      initialId,
      {
        name: verName(draft.notebookId, deps.deviceId, n),
        parents: [folderId],
        mimeType: OCTET_STREAM,
        appProperties: buildAppProperties({
          k: 'ver',
          nb: draft.notebookId,
          dev: deps.deviceId,
          sha,
          sch,
        }),
        bytes,
        sha,
      },
      callbacks,
      false,
    );
  } catch (error) {
    if (error instanceof ParentGoneError) {
      // The versions folder (or the tree above it) was deleted: find or create it again next time.
      sessionOf(ctx).folder = null;
    }
    throw error;
  }
  sessionOf(ctx).manifests.set(uploaded.fileId, { sha, read: { status: 'ok', manifest } });
  ctx.diag('sync.versionCreated', {
    snapshots: Object.keys(draft.snapshots).length,
    blobs: manifest.blobs.length,
  });
  const file: VersionFile = {
    file: uploaded.file,
    notebookId: draft.notebookId,
    deviceId: deps.deviceId,
    sha,
    sch,
    createdMs: createdMsOf(uploaded.file),
  };
  return { status: 'created', versionId: initialId, fileId: uploaded.fileId, file };
}

// --- Retention ------------------------------------------------------------------------------------------

async function deleteVersionFile(ctx: Ctx, fileId: string): Promise<void> {
  ctx.alive();
  try {
    await ctx.drive.delete(fileId, { signal: ctx.signal });
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      throw error;
    }
  }
  sessionOf(ctx).manifests.delete(fileId);
}

/**
 * Deletes the manifests retention no longer keeps (V8: the latest, plus the oldest of each UTC day, ISO week and
 * month in range, by Drive `createdTime` against the listing's `Date`). Only manifests this build reads count and are
 * deleted: a corrupt, unreadable or newer-schema manifest is never deleted here and never takes a slot. `gate` runs
 * before every delete; `false` when it yielded (the rest waits for the next step).
 */
export async function pruneDriveVersions(
  ctx: Ctx,
  files: readonly VersionFile[],
  date: number,
  gate: () => Promise<boolean>,
  onlyNotebook?: string,
): Promise<boolean> {
  const byNotebook = new Map<string, VersionFile[]>();
  for (const file of files) {
    if (onlyNotebook !== undefined && file.notebookId !== onlyNotebook) {
      continue;
    }
    const list = byNotebook.get(file.notebookId) ?? [];
    list.push(file);
    byNotebook.set(file.notebookId, list);
  }
  let deleted = 0;
  for (const [notebookId, list] of byNotebook) {
    const current = schemaOf(notebookDocId(notebookId));
    const candidates: { readonly versionId: string; readonly createdAt: number }[] = [];
    const deletable = new Set<string>();
    for (const file of list) {
      if (file.createdMs === null) {
        continue;
      }
      const read = await readManifest(ctx, file);
      if (read?.status !== 'ok') {
        continue;
      }
      candidates.push({ versionId: file.file.id, createdAt: file.createdMs });
      if (file.sch !== undefined && file.sch <= current) {
        deletable.add(file.file.id);
      }
    }
    const keep = selectDriveVersionsToKeep(candidates, date);
    for (const { versionId: fileId } of candidates) {
      if (keep.has(fileId) || !deletable.has(fileId)) {
        continue;
      }
      if (!(await gate())) {
        return false;
      }
      await deleteVersionFile(ctx, fileId);
      deleted++;
    }
  }
  if (deleted > 0) {
    ctx.diag('sync.versionsPruned', { files: deleted });
  }
  return true;
}
