import { isDocId } from '@/model';
import type { BlobSyncRecord, LocalTx, SyncRecord } from '@/storage';
import type { AuthAccount } from '../auth/types';
import { ROOT_FOLDER_NAME, SYNC_FORMAT_VERSION } from '../config';
import type { DriveFile } from '../drive/client';
import { ConflictError } from '../drive/errors';
import { Q } from '../drive/query';
import { buildAppProperties, formatVersionOf, parseAppProperties } from '../format/appProperties';
import { README_NAME, README_TEXT } from '../format/readme';
import { readBinding } from './binding';
import { type Ctx, ensureIdPool, sortDocIds, takeId } from './context';
import {
  EMPTY_FOLDERS,
  encodeProblem,
  type FolderIds,
  type FolderKey,
  type FolderPlan,
  type FoldersRecord,
  metaDelete,
  metaGet,
  metaPut,
  readFolders,
  readProblem,
  VOID_HANDLED_KEY,
} from './records';
import { getOrNull } from './upload';

/**
 * The app's Drive folder (ADR-0004 §3): discovery of the root (`k=root`, oldest live wins), the
 * folder tree under it, creation from a persisted plan of pre-generated ids (a crash or retry
 * re-uses them; a `409` means the folder already exists), *Restore* and *Use a new folder*, and
 * the reset that re-seeds a new root with `forceApply` snapshots.
 */

interface DirSpec {
  readonly name: string;
  readonly parent: FolderKey | 'root';
  readonly dir: string;
}

const DIRS: Readonly<Record<FolderKey, DirSpec>> = {
  sync: { name: 'sync', parent: 'root', dir: 'sync' },
  v1: {
    name: `v${String(SYNC_FORMAT_VERSION)}`,
    parent: 'sync',
    dir: `v${String(SYNC_FORMAT_VERSION)}`,
  },
  devices: { name: 'devices', parent: 'v1', dir: 'devices' },
  log: { name: 'log', parent: 'v1', dir: 'log' },
  snap: { name: 'snap', parent: 'v1', dir: 'snap' },
  blobs: { name: 'blobs', parent: 'v1', dir: 'blobs' },
  exports: { name: 'Exports', parent: 'root', dir: 'exports' },
};

const CREATE_ORDER: readonly FolderKey[] = [
  'sync',
  'v1',
  'devices',
  'log',
  'snap',
  'blobs',
  'exports',
];

export function byCreated(a: DriveFile, b: DriveFile): number {
  const ta = a.createdTime ?? '';
  const tb = b.createdTime ?? '';
  if (ta !== tb) {
    return ta < tb ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export async function loadFolders(ctx: Ctx): Promise<FoldersRecord> {
  const folders = await ctx.deps.store.tx(['meta'], 'readonly', async (t) =>
    readFolders(await metaGet(t, 'sync.folders')),
  );
  ctx.folders = folders;
  return folders;
}

export async function updateFolders(
  ctx: Ctx,
  update: (current: FoldersRecord) => FoldersRecord,
): Promise<FoldersRecord> {
  ctx.alive();
  const next = await ctx.deps.store.tx(['meta'], 'readwrite', async (t) => {
    const value = update(readFolders(await metaGet(t, 'sync.folders')));
    await metaPut(t, 'sync.folders', value);
    return value;
  });
  ctx.folders = next;
  return next;
}

async function setBoundRoot(t: LocalTx<'readwrite'>, rootId: string): Promise<void> {
  const binding = readBinding(await metaGet(t, 'sync.binding'));
  if (binding !== null && binding.rootId !== rootId) {
    await metaPut(t, 'sync.binding', { ...binding, rootId });
  }
}

function resolveDirs(
  rootId: string,
  dirs: readonly DriveFile[],
): Partial<Record<FolderKey, string>> {
  const out: Partial<Record<FolderKey, string>> = {};
  const sorted = [...dirs].sort(byCreated);
  for (const key of CREATE_ORDER) {
    const spec = DIRS[key];
    const parentId = spec.parent === 'root' ? rootId : out[spec.parent];
    if (parentId === undefined) {
      continue;
    }
    const match = sorted.find(
      (f) =>
        parseAppProperties(f.appProperties)?.dir === spec.dir &&
        (f.parents ?? []).includes(parentId),
    );
    if (match !== undefined) {
      out[key] = match.id;
    }
  }
  return out;
}

function isComplete(ids: Partial<Record<FolderKey, string>>): ids is FolderIds {
  return CREATE_ORDER.every((key) => ids[key] !== undefined);
}

async function createFolderIfMissing(
  ctx: Ctx,
  id: string,
  name: string,
  parents: readonly string[],
  props: Readonly<Record<string, string>>,
): Promise<void> {
  ctx.alive();
  try {
    await ctx.drive.createFolder(
      { id, name, parents, appProperties: props },
      { signal: ctx.signal },
    );
  } catch (error) {
    if (!(error instanceof ConflictError)) {
      throw error;
    }
  }
}

/** Creates the missing folders under an existing root (ids from the pool; duplicates are harmless). */
async function ensureDirs(
  ctx: Ctx,
  rootId: string,
  found: Partial<Record<FolderKey, string>>,
): Promise<FolderIds> {
  const ids: Partial<Record<FolderKey, string>> = { ...found };
  const missing = CREATE_ORDER.filter((key) => ids[key] === undefined);
  await ensureIdPool(ctx, missing.length);
  for (const key of missing) {
    ctx.alive();
    const id = await ctx.deps.store.tx(['meta'], 'readwrite', (t) => takeId(t));
    const spec = DIRS[key];
    const parentId = spec.parent === 'root' ? rootId : ids[spec.parent];
    if (parentId === undefined) {
      throw new Error(`sync folders: parent of ${key} is missing`);
    }
    await createFolderIfMissing(
      ctx,
      id,
      spec.name,
      [parentId],
      buildAppProperties({ k: 'dir', dir: spec.dir }),
    );
    ids[key] = id;
  }
  if (!isComplete(ids)) {
    throw new Error('sync folders: incomplete folder tree');
  }
  return ids;
}

/** Creates (or finishes creating) the root from `folders.plan`, writing the plan first (§3). */
export async function createRootFromPlan(ctx: Ctx): Promise<void> {
  let plan = ctx.folders.plan;
  if (plan === null) {
    await ensureIdPool(ctx, CREATE_ORDER.length + 2);
    ctx.alive();
    const created = await ctx.deps.store.tx(['meta'], 'readwrite', async (t) => {
      const current = readFolders(await metaGet(t, 'sync.folders'));
      if (current.plan !== null) {
        return current;
      }
      const next: FolderPlan = {
        root: await takeId(t),
        sync: await takeId(t),
        v1: await takeId(t),
        devices: await takeId(t),
        log: await takeId(t),
        snap: await takeId(t),
        blobs: await takeId(t),
        exports: await takeId(t),
        readme: await takeId(t),
      };
      const value: FoldersRecord = { ...current, plan: next };
      await metaPut(t, 'sync.folders', value);
      return value;
    });
    ctx.folders = created;
    plan = created.plan;
    if (plan === null) {
      throw new Error('sync folders: plan was not written');
    }
    ctx.step('folders:plan');
  }
  const fixed = plan;
  await createFolderIfMissing(
    ctx,
    fixed.root,
    ROOT_FOLDER_NAME,
    [],
    buildAppProperties({ k: 'root' }),
  );
  for (const key of CREATE_ORDER) {
    const spec = DIRS[key];
    const parentId = spec.parent === 'root' ? fixed.root : fixed[spec.parent];
    await createFolderIfMissing(
      ctx,
      fixed[key],
      spec.name,
      [parentId],
      buildAppProperties({ k: 'dir', dir: spec.dir }),
    );
  }
  ctx.alive();
  try {
    await ctx.drive.createMultipart(
      { id: fixed.readme, name: README_NAME, parents: [fixed.root], mimeType: 'text/plain' },
      new TextEncoder().encode(README_TEXT),
      { signal: ctx.signal },
    );
  } catch (error) {
    if (!(error instanceof ConflictError)) {
      throw error;
    }
  }
  ctx.alive();
  const ids: FolderIds = {
    sync: fixed.sync,
    v1: fixed.v1,
    devices: fixed.devices,
    log: fixed.log,
    snap: fixed.snap,
    blobs: fixed.blobs,
    exports: fixed.exports,
  };
  ctx.folders = await ctx.deps.store.tx(['meta'], 'readwrite', async (t) => {
    const current = readFolders(await metaGet(t, 'sync.folders'));
    const value: FoldersRecord = { ...current, rootId: fixed.root, ids, plan: null };
    await metaPut(t, 'sync.folders', value);
    await setBoundRoot(t, fixed.root);
    return value;
  });
}

export interface ResetOptions {
  /** Root the reset re-seeds into (`null` when it is still to be discovered or created). */
  readonly rootId: string | null;
  /** `adoptAccount`: also rebinds and forgets the page token, id pool and folder tree. */
  readonly adopt?: AuthAccount | undefined;
  /** *Use a new folder*: start a fresh creation plan. */
  readonly newFolder?: boolean;
}

/**
 * Forgets everything known about the old root in one transaction (local data is never touched):
 * `applied`, `syncedSV`, pending uploads and quarantine/unsupported entries are cleared, blob rows
 * fall back to `local`/`remote`, void-marker records are dropped, and every doc with local state
 * is queued for a `forceApply` snapshot (`folders.reseed`) so the new root receives all of it (§10).
 */
export async function resetSyncState(ctx: Ctx, options: ResetOptions): Promise<void> {
  const { store, blobStore } = ctx.deps;
  const shas = await store.tx(['blobSync'], 'readonly', async (t) =>
    (await t.objectStore('blobSync').getAllKeys()).map(String),
  );
  const present = new Set<string>();
  for (const sha of shas) {
    if (await blobStore.has(sha)) {
      present.add(sha);
    }
  }
  ctx.alive();
  ctx.folders = await store.tx(
    ['docs', 'ops', 'sync', 'blobSync', 'meta'],
    'readwrite',
    async (t) => {
      const [docKeys, ops, syncs] = await Promise.all([
        t.objectStore('docs').getAllKeys(),
        t.objectStore('ops').getAll(),
        t.objectStore('sync').getAll(),
      ]);
      const withState = new Set<string>(docKeys.map(String));
      for (const op of ops) {
        withState.add(op.docId);
      }
      for (const rec of syncs) {
        const { pending: _pending, pendingSnap: _snap, problem, ...rest } = rec;
        const kept = readProblem(problem).newerSchema;
        const encoded = encodeProblem({ quarantined: [], unsupported: [], newerSchema: kept });
        const next: SyncRecord = {
          ...rest,
          syncedSV: new Uint8Array(0),
          applied: [],
          ...(encoded !== undefined ? { problem: encoded } : {}),
        };
        await t.objectStore('sync').put(next);
      }
      const blobSync = t.objectStore('blobSync');
      let cursor = await blobSync.openCursor();
      while (cursor !== null) {
        const row = cursor.value;
        const sha = cursor.key;
        if (row.state !== 'local' && row.state !== 'remote') {
          const { fileId: _fileId, session: _session, ...rest } = row;
          const next: BlobSyncRecord = {
            ...rest,
            state: present.has(sha) ? 'local' : 'remote',
            attempts: 0,
          };
          await cursor.update(next);
        }
        cursor = await cursor.continue();
      }
      const current = readFolders(await metaGet(t, 'sync.folders'));
      const reseed = sortDocIds(
        [...withState].filter((id) => isDocId(id)),
        ctx,
      );
      const value: FoldersRecord = options.adopt
        ? { ...EMPTY_FOLDERS, reseed }
        : {
            ...current,
            rootId: options.rootId,
            ids: null,
            plan: options.newFolder === true ? null : current.plan,
            // The device file lives in the old root's devices folder: write a new one.
            device: null,
            reseed,
          };
      await metaPut(t, 'sync.folders', value);
      await metaDelete(t, 'sync.lastReconcileAt');
      await metaDelete(t, 'sync.pageToken');
      // Void-marker records (ruling 1) name the old root's files; the reseed re-uploads every doc.
      await metaDelete(t, VOID_HANDLED_KEY);
      if (options.adopt !== undefined) {
        await metaDelete(t, 'sync.idPool');
        await metaPut(t, 'sync.binding', { sub: options.adopt.sub, email: options.adopt.email });
      } else if (options.rootId !== null) {
        await setBoundRoot(t, options.rootId);
      } else if (options.newFolder === true) {
        // Forget the old root so a crash before the new one exists still creates it (never re-prompts).
        const binding = readBinding(await metaGet(t, 'sync.binding'));
        if (binding !== null) {
          await metaPut(t, 'sync.binding', { sub: binding.sub, email: binding.email });
        }
      }
      return value;
    },
  );
  ctx.covers.clear();
}

/**
 * Root discovery (§3). Sets `ctx.folderProblem` when the bound root is trashed or deleted and no
 * other live root exists, `ctx.updateRequired` when a newer `sync/vN` exists, and switches (with a
 * reset) when the live root differs from the known one.
 */
export async function discoverRoot(ctx: Ctx): Promise<void> {
  const folders = await loadFolders(ctx);
  if (folders.plan !== null) {
    await createRootFromPlan(ctx);
  }
  const signal = ctx.signal;
  const [roots, dirs] = await Promise.all([
    ctx.drive.list(Q.and(Q.appProp('k', 'root'), Q.trashed(false)), { signal }),
    ctx.drive.list(Q.and(Q.appProp('k', 'dir'), Q.trashed(false)), { signal }),
  ]);
  ctx.updateRequired = dirs.value.some((d) => {
    const version = formatVersionOf(parseAppProperties(d.appProperties)?.dir);
    return version !== null && version > SYNC_FORMAT_VERSION;
  });
  const live = roots.value.filter(
    (f) => parseAppProperties(f.appProperties)?.k === 'root' && f.trashed !== true,
  );
  live.sort(byCreated);
  let rootId = live[0]?.id ?? null;
  if (rootId === null) {
    const binding = await ctx.deps.store.tx(['meta'], 'readonly', async (t) =>
      readBinding(await metaGet(t, 'sync.binding')),
    );
    const known = ctx.folders.rootId ?? binding?.rootId ?? null;
    if (known === null) {
      ctx.folderProblem = null;
      await createRootFromPlan(ctx);
      return;
    }
    const file = await getOrNull(ctx, known);
    if (file === null) {
      ctx.folderProblem = 'sync.folderDeleted';
      return;
    }
    if (file.trashed === true) {
      ctx.folderProblem = 'sync.folderTrashed';
      return;
    }
    rootId = known;
  }
  ctx.folderProblem = null;
  if (ctx.folders.rootId !== null && ctx.folders.rootId !== rootId) {
    ctx.diag('sync.rootSwitch');
    await resetSyncState(ctx, { rootId });
  }
  const found = resolveDirs(rootId, dirs.value);
  const ids = isComplete(found) ? found : await ensureDirs(ctx, rootId, found);
  const sameIds =
    ctx.folders.ids !== null && CREATE_ORDER.every((key) => ctx.folders.ids?.[key] === ids[key]);
  if (ctx.folders.rootId !== rootId || !sameIds) {
    const fixedRoot = rootId;
    ctx.alive();
    ctx.folders = await ctx.deps.store.tx(['meta'], 'readwrite', async (t) => {
      const current = readFolders(await metaGet(t, 'sync.folders'));
      const value: FoldersRecord = { ...current, rootId: fixedRoot, ids };
      await metaPut(t, 'sync.folders', value);
      await setBoundRoot(t, fixedRoot);
      return value;
    });
  }
}

/** *Restore* (§10): untrash the bound root. */
export async function restoreFolder(ctx: Ctx): Promise<void> {
  const folders = await loadFolders(ctx);
  const binding = await ctx.deps.store.tx(['meta'], 'readonly', async (t) =>
    readBinding(await metaGet(t, 'sync.binding')),
  );
  const rootId = folders.rootId ?? binding?.rootId ?? null;
  if (rootId === null) {
    return;
  }
  await ctx.drive.update(rootId, { trashed: false }, { signal: ctx.signal });
  ctx.folderProblem = null;
}

/** *Use a new folder* (§10): reset, then create a fresh root that receives every local doc. */
export async function useNewFolder(ctx: Ctx): Promise<void> {
  await loadFolders(ctx);
  await resetSyncState(ctx, { rootId: null, newFolder: true });
  ctx.folderProblem = null;
  await createRootFromPlan(ctx);
}
