import * as Y from 'yjs';
import { parseDocId } from '@/model';
import type { DocRecord, LocalTx, StoredOpRecord, SyncRecord } from '@/storage';
import { emptySyncRecord, readDocOps } from '@/storage';
import { ID_POOL_BATCH, ID_POOL_LOW_WATER } from '../config';
import type { DriveClient } from '../drive/client';
import { AbortedError } from '../drive/errors';
import {
  type FoldersRecord,
  EMPTY_FOLDERS,
  metaGet,
  metaPut,
  readIdPool,
  readNumber,
} from './records';
import type { SyncActivityKind, SyncDiagnosticDetail, SyncEngineDeps } from './types';

/**
 * Shared state of one engine instance: injected deps, the Drive client, session caches (memory
 * only, rebuilt after a restart) and the crash hook used by the simulator. Every engine step takes
 * a `Ctx`; nothing here performs I/O on its own except the small transaction helpers.
 */

/** Points between durable steps where the simulator may inject a crash (B11 Deliverable 12). */
export const STEP_NAMES = [
  'folders:plan',
  'push:pending',
  'push:uploaded',
  'push:confirmed',
  'snap:pending',
  'snap:uploaded',
  'snap:confirmed',
  'pull:downloaded',
  'pull:applied',
  'pull:token',
  'compact:delete',
  'purge:local',
  'purge:trash',
  'void:untrash',
  'void:snapshot',
  // Renamed from 'void:clear' in place (B11-fix ruling 1), so seeded scripts pick the same steps.
  'void:record',
  'blob:uploading',
  'blob:uploaded',
  'blob:downloaded',
] as const;

export type StepName = (typeof STEP_NAMES)[number];

export interface EngineHooks {
  /** Called after each durable step; throwing simulates a crash at that point. */
  readonly step?: (name: StepName) => void;
}

export interface CoversEntry {
  readonly covers: readonly string[];
  readonly supersedes: readonly string[];
  readonly dev: string;
}

export interface MemorySession {
  readonly uri: string;
  readonly offset: number;
  readonly startedAt: number;
}

/**
 * Every live `log`, `snap` and `blobs` folder under one root. Two devices that set up the same root
 * at once can each create one (§3: duplicates are harmless); all of them hold the root's files.
 */
export interface ActiveDirs {
  readonly rootId: string;
  /** The root and every live `sync` and `v1` folder under it (where duplicates appear). */
  readonly tree: readonly string[];
  readonly log: readonly string[];
  readonly snap: readonly string[];
  readonly blobs: readonly string[];
}

export interface Ctx {
  readonly deps: SyncEngineDeps;
  readonly drive: DriveClient;
  readonly hooks: EngineHooks;
  /** Aborted when the running cycle must stop (hide, dispose, stop, pushOnHide). */
  readonly signal: AbortSignal;
  /** Verified snapshot headers by file id (§8.2: never trust unverified headers). */
  readonly covers: Map<string, CoversEntry>;
  /** Notebook id of a doc (`null` when unknown), cached for appProperties and purge checks. */
  readonly nbOf: Map<string, string | null>;
  /** Resumable sessions of log/snapshot uploads (deviation: memory only). */
  readonly sessions: Map<string, MemorySession>;
  folders: FoldersRecord;
  /** The active root's folders from the last listing of folders (B11-fix ruling 4). */
  activeDirs: ActiveDirs | null;
  prioritized: string | null;
  /** A `dir=vN` folder with N > 1 exists: pushes stop, pulls continue. */
  updateRequired: boolean;
  folderProblem: 'sync.folderTrashed' | 'sync.folderDeleted' | null;
  /** A root or folder changed on Drive: run root discovery before the next push. */
  needsDiscovery: boolean;
  /** Something was applied since the last purge sweep (§10: a sweep follows every pull). */
  purgeDue: boolean;
  /** Retry quarantined files regardless of their age (`resolve('repair')`). */
  forceRetry: boolean;
  /** Notebooks already reported as trashed elsewhere (once per session, §10). */
  readonly notifiedTrash: Set<string>;
  setActivity(kind: SyncActivityKind, done?: number, total?: number): void;
  diag(code: string, detail?: SyncDiagnosticDetail): void;
  step(name: StepName): void;
  /** Throws `AbortedError` when the cycle was aborted (checked before every durable write). */
  alive(): void;
}

export function createCtxState(): Pick<
  Ctx,
  | 'covers'
  | 'nbOf'
  | 'sessions'
  | 'folders'
  | 'activeDirs'
  | 'prioritized'
  | 'updateRequired'
  | 'folderProblem'
  | 'needsDiscovery'
  | 'purgeDue'
  | 'forceRetry'
  | 'notifiedTrash'
> {
  return {
    covers: new Map(),
    nbOf: new Map(),
    sessions: new Map(),
    folders: EMPTY_FOLDERS,
    activeDirs: null,
    prioritized: null,
    updateRequired: false,
    folderProblem: null,
    needsDiscovery: false,
    purgeDue: true,
    forceRetry: false,
    notifiedTrash: new Set(),
  };
}

export function checkAlive(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new AbortedError();
  }
}

// --- Doc ordering (§6.6, §7.2) ------------------------------------------------------------------

/** lib, prefs, nb:*, the prioritized notebook's pages, other pages; unknown kinds last. */
export function docRank(docId: string, ctx: Pick<Ctx, 'prioritized' | 'nbOf'>): number {
  const parsed = parseDocId(docId);
  if (parsed === null) {
    return 5;
  }
  switch (parsed.kind) {
    case 'lib':
      return 0;
    case 'prefs':
      return 1;
    case 'nb':
      return 2;
    case 'pg':
      return ctx.prioritized !== null && ctx.nbOf.get(docId) === ctx.prioritized ? 3 : 4;
  }
}

export function sortDocIds(
  docIds: Iterable<string>,
  ctx: Pick<Ctx, 'prioritized' | 'nbOf'>,
): string[] {
  return [...docIds].sort(
    (a, b) => docRank(a, ctx) - docRank(b, ctx) || (a < b ? -1 : a > b ? 1 : 0),
  );
}

/** Notebook id that owns a doc id, from the doc id alone (`nb:`) or the cache (`pg:`). */
export function notebookIdOf(docId: string, ctx: Pick<Ctx, 'nbOf'>): string | null {
  const parsed = parseDocId(docId);
  if (parsed?.kind === 'nb') {
    return parsed.id;
  }
  return ctx.nbOf.get(docId) ?? null;
}

// --- Local reads ---------------------------------------------------------------------------------

export interface DocSnapshot {
  readonly doc: DocRecord | undefined;
  readonly ops: readonly StoredOpRecord[];
  readonly sync: SyncRecord;
}

/** One doc's stored state, ops (a bounded `byDoc` read, B11-fix ruling 9) and sync record. */
export async function readDocSnapshot(ctx: Ctx, docId: string): Promise<DocSnapshot> {
  return ctx.deps.store.tx(['docs', 'ops', 'sync'], 'readonly', async (t) => {
    const [doc, ops, sync] = await Promise.all([
      t.objectStore('docs').get(docId),
      readDocOps(t, docId),
      t.objectStore('sync').get(docId),
    ]);
    return { doc, ops, sync: sync ?? emptySyncRecord(docId) };
  });
}

/** The full stored state of a doc: compacted state plus every op (§8.2 snapshot content). */
export function fullState(snapshot: Pick<DocSnapshot, 'doc' | 'ops'>): Uint8Array {
  const updates: Uint8Array[] = [];
  if (snapshot.doc !== undefined && snapshot.doc.state.byteLength > 0) {
    updates.push(snapshot.doc.state);
  }
  for (const op of snapshot.ops) {
    updates.push(op.u);
  }
  const [first] = updates;
  if (first === undefined) {
    return Y.encodeStateAsUpdateV2(new Y.Doc());
  }
  return updates.length === 1 ? first : Y.mergeUpdatesV2(updates);
}

export function hasLocalState(snapshot: Pick<DocSnapshot, 'doc' | 'ops'>): boolean {
  return snapshot.doc !== undefined || snapshot.ops.length > 0;
}

/** §6.1: unuploaded local ops, or local ops compacted away before upload. Seed ops never count. */
export function isDirty(snapshot: DocSnapshot): boolean {
  const { sync } = snapshot;
  if (sync.compactedLocalThrough > sync.uploadedOpId) {
    return true;
  }
  return snapshot.ops.some((op) => op.local && op.id > sync.uploadedOpId);
}

// --- Upload mark (B11-fix ruling 9, option A) ------------------------------------------------------

/**
 * What `settleForeignOps` found for one doc: `dirty` when it has local changes to upload (§6.1:
 * a pending log, catch-up, or a local op above the mark), `moved` when the mark moved past the
 * remote and seed ops above it, `clean` otherwise (nothing to upload, the mark stays).
 */
export type MarkSettle = 'dirty' | 'moved' | 'clean';

export interface SettleOptions {
  /**
   * The start pass: move only the mark of a doc with a confirmed Drive file (an uploaded or
   * applied file in `applied`), never one that has not reached Drive yet.
   */
  readonly confirmedOnly?: boolean;
}

/**
 * Moves `uploadedOpId` past the remote and seed ops stored above it, so that outside catch-up and
 * pending uploads the ops above the mark are exactly the local ops not yet uploaded. Runs inside
 * the caller's readwrite transaction over `ops` and `sync` and checks every condition there itself
 * (nothing checked before the transaction counts): no pending log or snapshot upload, no catch-up
 * (`compactedLocalThrough > uploadedOpId`) and no local op above the mark. It reads only this
 * doc's ops above the mark. A local op committed later gets a higher id, so it stays above.
 */
export async function settleForeignOpsInTx(
  t: LocalTx<'readwrite'>,
  docId: string,
  options: SettleOptions = {},
): Promise<MarkSettle> {
  const store = t.objectStore('sync');
  const stored = await store.get(docId);
  const rec = stored ?? emptySyncRecord(docId);
  if (rec.pending !== undefined || rec.compactedLocalThrough > rec.uploadedOpId) {
    return 'dirty';
  }
  const ops = await readDocOps(t, docId, { afterId: rec.uploadedOpId });
  if (ops.some((op) => op.local)) {
    return 'dirty';
  }
  const last = ops.at(-1);
  if (
    last === undefined ||
    rec.pendingSnap !== undefined ||
    (options.confirmedOnly === true && (stored === undefined || stored.applied.length === 0))
  ) {
    return 'clean';
  }
  await store.put({ ...rec, uploadedOpId: last.id });
  return 'moved';
}

/** `settleForeignOpsInTx` in a transaction of its own (one doc). */
export function settleForeignOps(
  ctx: Ctx,
  docId: string,
  options: SettleOptions = {},
): Promise<MarkSettle> {
  ctx.alive();
  return ctx.deps.store.tx(['ops', 'sync'], 'readwrite', (t) =>
    settleForeignOpsInTx(t, docId, options),
  );
}

// --- Id pool and counter (§3, §6.3) -----------------------------------------------------------

/** Refills `sync.idPool` from `generateIds` when it falls below the low-water mark. */
export async function ensureIdPool(ctx: Ctx, need = 1): Promise<void> {
  const pool = await ctx.deps.store.tx(['meta'], 'readonly', async (t) =>
    readIdPool(await metaGet(t, 'sync.idPool')),
  );
  if (pool.length >= Math.max(need, ID_POOL_LOW_WATER)) {
    return;
  }
  const { value: fresh } = await ctx.drive.generateIds(Math.max(ID_POOL_BATCH, need), {
    signal: ctx.signal,
  });
  ctx.alive();
  await ctx.deps.store.tx(['meta'], 'readwrite', async (t) => {
    const current = readIdPool(await metaGet(t, 'sync.idPool'));
    const seen = new Set(current);
    await metaPut(t, 'sync.idPool', [...current, ...fresh.filter((id) => !seen.has(id))]);
  });
}

/** Takes one pre-generated id inside a write transaction (throws when the pool is empty). */
export async function takeId(t: LocalTx<'readwrite'>): Promise<string> {
  const pool = readIdPool(await metaGet(t, 'sync.idPool'));
  const id = pool.shift();
  if (id === undefined) {
    throw new Error('sync.idPool is empty');
  }
  await metaPut(t, 'sync.idPool', pool);
  return id;
}

export async function nextCounter(t: LocalTx<'readwrite'>): Promise<number> {
  const next = (readNumber(await metaGet(t, 'sync.counter')) ?? 0) + 1;
  await metaPut(t, 'sync.counter', next);
  return next;
}

export function unionIds(base: readonly string[], extra: readonly string[]): string[] {
  if (extra.length === 0) {
    return [...base];
  }
  const set = new Set(base);
  const out = [...base];
  for (const id of extra) {
    if (!set.has(id)) {
      set.add(id);
      out.push(id);
    }
  }
  return out;
}
