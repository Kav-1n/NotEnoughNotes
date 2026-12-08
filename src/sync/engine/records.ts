import * as Y from 'yjs';
import { CURRENT_SCHEMA, parseDocId } from '@/model';
import type { LocalTx } from '@/storage';

/**
 * Bookkeeping helpers shared by the engine steps (ADR-0004 §6–§8): state-vector arithmetic with
 * the contiguity rule, the structured `SyncRecord.problem` / `pendingSnap` values (validated on
 * every read, since IndexedDB values are `unknown`), the `meta['sync.folders']` record and meta
 * access inside a transaction. Pure apart from the transaction arguments.
 */

// --- State vectors -------------------------------------------------------------------------------

export function decodeSV(sv: Uint8Array): Map<number, number> {
  if (sv.byteLength === 0) {
    return new Map();
  }
  try {
    return Y.decodeStateVector(sv);
  } catch {
    return new Map();
  }
}

export function encodeSV(map: Map<number, number>): Uint8Array {
  return Y.encodeStateVector(map);
}

export function maxSV(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = decodeSV(a);
  for (const [client, clock] of decodeSV(b)) {
    if (clock > (out.get(client) ?? 0)) {
      out.set(client, clock);
    }
  }
  return encodeSV(out);
}

/**
 * The contiguity rule (§6, §7.4): for every client, advance `sv[c]` across the update's structs
 * only while they start at or below the current clock, stopping at a `Skip` (a gap). The result
 * never claims a clock the update does not actually contain contiguously.
 */
export function advanceSV(sv: Uint8Array, update: Uint8Array): Uint8Array {
  const state = decodeSV(sv);
  const { structs } = Y.decodeUpdateV2(update);
  const byClient = new Map<number, (Y.Item | Y.GC | Y.Skip)[]>();
  for (const struct of structs) {
    const list = byClient.get(struct.id.client) ?? [];
    list.push(struct);
    byClient.set(struct.id.client, list);
  }
  for (const [client, list] of byClient) {
    list.sort((a, b) => a.id.clock - b.id.clock);
    let current = state.get(client) ?? 0;
    for (const struct of list) {
      if (struct instanceof Y.Skip || struct.id.clock > current) {
        break;
      }
      current = Math.max(current, struct.id.clock + struct.length);
    }
    if (current > 0) {
      state.set(client, current);
    }
  }
  return encodeSV(state);
}

// --- Structured problem on a SyncRecord ----------------------------------------------------------

export interface QuarantineEntry {
  readonly fileId: string;
  readonly reason: string;
  readonly at: number;
}

export interface UnsupportedEntry {
  readonly fileId: string;
  readonly reason: string;
  /** App version that last tried; retried after an app-version change. */
  readonly app: string;
}

export interface DocProblem {
  readonly quarantined: readonly QuarantineEntry[];
  readonly unsupported: readonly UnsupportedEntry[];
  /** Highest newer schema seen; the doc is read-only and never uploaded (§7.5). */
  readonly newerSchema: number | null;
}

export const NO_PROBLEM: DocProblem = { quarantined: [], unsupported: [], newerSchema: null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function entries<T>(raw: unknown, parse: (item: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: T[] = [];
  for (const item of raw) {
    const parsed = isRecord(item) ? parse(item) : null;
    if (parsed !== null) {
      out.push(parsed);
    }
  }
  return out;
}

export function readProblem(raw: unknown): DocProblem {
  if (!isRecord(raw) || raw.v !== 1) {
    return NO_PROBLEM;
  }
  return {
    quarantined: entries(raw.quarantined, (item) =>
      typeof item.fileId === 'string' &&
      typeof item.reason === 'string' &&
      typeof item.at === 'number'
        ? { fileId: item.fileId, reason: item.reason, at: item.at }
        : null,
    ),
    unsupported: entries(raw.unsupported, (item) =>
      typeof item.fileId === 'string' &&
      typeof item.reason === 'string' &&
      typeof item.app === 'string'
        ? { fileId: item.fileId, reason: item.reason, app: item.app }
        : null,
    ),
    newerSchema:
      typeof raw.newerSchema === 'number' && Number.isInteger(raw.newerSchema)
        ? raw.newerSchema
        : null,
  };
}

/** `undefined` when there is nothing to record (the field is then omitted). */
export function encodeProblem(problem: DocProblem): unknown {
  if (
    problem.quarantined.length === 0 &&
    problem.unsupported.length === 0 &&
    problem.newerSchema === null
  ) {
    return undefined;
  }
  return {
    v: 1,
    quarantined: problem.quarantined.map((q) => ({ ...q })),
    unsupported: problem.unsupported.map((u) => ({ ...u })),
    ...(problem.newerSchema !== null ? { newerSchema: problem.newerSchema } : {}),
  };
}

export function hasProblem(problem: DocProblem): boolean {
  return (
    problem.quarantined.length > 0 || problem.unsupported.length > 0 || problem.newerSchema !== null
  );
}

/**
 * The recorded newer schema that still makes `docId` read-only for this build (§7.5), or `null`.
 * A value this build reads (after an app update) no longer blocks uploads, so a doc that waited
 * for an update is written again, its re-seed included (B11-fix ruling 13).
 */
export function blockingSchema(docId: string, problem: DocProblem): number | null {
  const parsed = parseDocId(docId);
  const limit = parsed === null ? Number.MAX_SAFE_INTEGER : CURRENT_SCHEMA[parsed.kind];
  return problem.newerSchema !== null && problem.newerSchema > limit ? problem.newerSchema : null;
}

// --- Pending snapshot -----------------------------------------------------------------------------

export interface PendingSnap {
  readonly fileId: string;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly sha: string;
  readonly covers: readonly string[];
  readonly supersedes: readonly string[];
  readonly forceApply: boolean;
  /** Local ops this snapshot backs up (`forceApply` only; 0 for compaction snapshots). */
  readonly opIdMax: number;
  readonly svAfter: Uint8Array;
}

function stringArray(raw: unknown): string[] | null {
  return Array.isArray(raw) && raw.every((x) => typeof x === 'string') ? [...raw] : null;
}

export function readPendingSnap(raw: unknown): PendingSnap | null {
  if (!isRecord(raw)) {
    return null;
  }
  const covers = stringArray(raw.covers);
  const supersedes = stringArray(raw.supersedes);
  if (
    typeof raw.fileId !== 'string' ||
    typeof raw.name !== 'string' ||
    !(raw.bytes instanceof Uint8Array) ||
    typeof raw.sha !== 'string' ||
    covers === null ||
    supersedes === null
  ) {
    return null;
  }
  return {
    fileId: raw.fileId,
    name: raw.name,
    bytes: raw.bytes,
    sha: raw.sha,
    covers,
    supersedes,
    forceApply: raw.forceApply === true,
    opIdMax: typeof raw.opIdMax === 'number' && Number.isFinite(raw.opIdMax) ? raw.opIdMax : 0,
    svAfter: raw.svAfter instanceof Uint8Array ? raw.svAfter : new Uint8Array(0),
  };
}

// --- Folders record (meta['sync.folders']) ----------------------------------------------------------

export const FOLDER_KEYS = ['sync', 'v1', 'devices', 'log', 'snap', 'blobs', 'exports'] as const;
export type FolderKey = (typeof FOLDER_KEYS)[number];
export type FolderIds = Readonly<Record<FolderKey, string>>;

export interface FolderPlan extends FolderIds {
  readonly root: string;
  readonly readme: string;
}

export interface DeviceFileState {
  readonly fileId: string;
  /** Wall ms of the last confirmed write; `0` while the id is reserved but not written yet. */
  readonly at: number;
  readonly app: string;
  /** Wall ms when this device file was first written (`createdAt` in its body). */
  readonly createdAt: number;
}

export interface FoldersRecord {
  readonly rootId: string | null;
  readonly ids: FolderIds | null;
  /** Ids reserved before creating a root, so a crash or retry re-uses them (§3). */
  readonly plan: FolderPlan | null;
  /** Device-file bookkeeping (deviation: kept here, not in a new meta key). */
  readonly device: DeviceFileState | null;
  /**
   * Docs that still need a `forceApply` snapshot after the root changed (*Use a new folder*,
   * `adoptAccount`, or another device's new root); `null` when none.
   */
  readonly reseed: readonly string[] | null;
}

export const EMPTY_FOLDERS: FoldersRecord = {
  rootId: null,
  ids: null,
  plan: null,
  device: null,
  reseed: null,
};

function folderIds(raw: unknown): FolderIds | null {
  if (!isRecord(raw)) {
    return null;
  }
  const out: Partial<Record<FolderKey, string>> = {};
  for (const key of FOLDER_KEYS) {
    const value = raw[key];
    if (typeof value !== 'string' || value.length === 0) {
      return null;
    }
    out[key] = value;
  }
  return out as FolderIds;
}

export function readFolders(raw: unknown): FoldersRecord {
  if (!isRecord(raw)) {
    return EMPTY_FOLDERS;
  }
  const ids = folderIds(raw.ids);
  const planIds = folderIds(raw.plan);
  const plan =
    planIds !== null &&
    isRecord(raw.plan) &&
    typeof raw.plan.root === 'string' &&
    typeof raw.plan.readme === 'string'
      ? { ...planIds, root: raw.plan.root, readme: raw.plan.readme }
      : null;
  const device =
    isRecord(raw.device) &&
    typeof raw.device.fileId === 'string' &&
    typeof raw.device.at === 'number' &&
    typeof raw.device.app === 'string'
      ? {
          fileId: raw.device.fileId,
          at: raw.device.at,
          app: raw.device.app,
          createdAt:
            typeof raw.device.createdAt === 'number' ? raw.device.createdAt : raw.device.at,
        }
      : null;
  return {
    rootId: typeof raw.rootId === 'string' ? raw.rootId : null,
    ids,
    plan,
    device,
    reseed: stringArray(raw.reseed),
  };
}

// --- Meta access inside a transaction -------------------------------------------------------------

/**
 * Void markers this device has handled (B11-fix ruling 1), a string set: `<target>@<purgedAt>/<purgeOf>`
 * once handled, `<that>|<step>` for each finished step before then. Device-local; a reset clears it.
 */
export const VOID_HANDLED_KEY = 'sync.voidHandled';

export async function metaGet(t: LocalTx, key: string): Promise<unknown> {
  return t.objectStore('meta').get(key);
}

export async function metaPut(t: LocalTx<'readwrite'>, key: string, value: unknown): Promise<void> {
  await t.objectStore('meta').put(value, key);
}

export async function metaDelete(t: LocalTx<'readwrite'>, key: string): Promise<void> {
  await t.objectStore('meta').delete(key);
}

export function readIdPool(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];
}

export function readNumber(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

export function readStringSet(raw: unknown): Record<string, true> {
  if (!isRecord(raw)) {
    return {};
  }
  const out: Record<string, true> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === true) {
      out[key] = true;
    }
  }
  return out;
}

// --- Orphaned notebook docs (B11-fix ruling 8) ---------------------------------------------------

/**
 * Notebook ids whose `nb:` doc a full reconciliation found without a library entry: id → when it
 * was first found (Drive clock estimate, ms). Device-local; a reset clears it.
 */
export const ORPHAN_SEEN_KEY = 'sync.orphanSeen';

export function readOrphanSeen(raw: unknown): Record<string, number> {
  if (!isRecord(raw)) {
    return {};
  }
  const out: Record<string, number> = {};
  for (const [id, value] of Object.entries(raw)) {
    const at = readNumber(value);
    if (at !== null) {
      out[id] = at;
    }
  }
  return out;
}

// --- Remote blob GC candidates (B11-fix ruling 6) --------------------------------------------------

/**
 * Blobs this device has seen leave every live registry: sha256 → {@link BlobGoneRecord}.
 * Device-local (each device decides from its own history); a reset clears it.
 */
export const BLOB_GONE_KEY = 'sync.blobGone';

/**
 * Notebook purge markers whose blobs this device has recorded, a string set of
 * `notebook:<id>@<purgedAt>/<purgeOf>` keys (exactly the valid markers of the last run).
 */
export const BLOB_PURGE_SEEN_KEY = 'sync.blobPurgeSeen';

/**
 * When the next purge record falls due (Drive clock estimate, ms): a full reconciliation runs then
 * instead of at the next daily one, so a purged notebook's blobs go 24 h after the purge.
 */
export const BLOB_GC_WAKE_KEY = 'sync.blobGcWakeAt';

/** Times are this device's estimate of Drive's clock (`serverNow()` or a listing's `Date`). */
export interface BlobGoneRecord {
  /** Since when the sha has been in no live registry this device can see. */
  readonly at: number;
  /** When this device saw a notebook holding the sha purged. */
  readonly purgedAt?: number | undefined;
}

export function readBlobGone(raw: unknown): Record<string, BlobGoneRecord> {
  if (!isRecord(raw)) {
    return {};
  }
  const out: Record<string, BlobGoneRecord> = {};
  for (const [sha, value] of Object.entries(raw)) {
    if (!isRecord(value)) {
      continue;
    }
    const at = readNumber(value.at);
    if (at === null) {
      continue;
    }
    const purgedAt = readNumber(value.purgedAt);
    out[sha] = purgedAt === null ? { at } : { at, purgedAt };
  }
  return out;
}
