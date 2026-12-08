import { isDocId, parseDocId } from '@/model';
import { pendingOpStats } from '@/storage';
import { SYNCED_POLL_INTERVALS } from '../config';
import type { Ctx } from './context';
import { resolveNotebookId } from './push';
import { blockingSchema, metaGet, readFolders, readNumber, readProblem } from './records';
import type {
  NotebookProblem,
  SyncActivity,
  SyncActivityKind,
  SyncProblem,
  SyncProblemAction,
  SyncProblemCode,
  SyncState,
  SyncStatus,
} from './types';

/**
 * The status store's pure parts (ADR-0004 §14 as amended 2026-12-07; B11 Deliverable 11): the
 * problem → actions table, the six-state precedence, the `nen-sync-status` message codec (codes,
 * counts, ids and timestamps only: never an email, title, token or payload) and the local counts a
 * leader (or a follower without a fresh leader message) computes from `meta` and `sync`.
 */

export const PROBLEM_ACTIONS: Readonly<Record<SyncProblemCode, readonly SyncProblemAction[]>> = {
  'sync.folderTrashed': ['restoreFolder', 'useNewFolder'],
  'sync.folderDeleted': ['useNewFolder'],
  'sync.driveFull': ['retryNow'],
  'sync.updateRequired': [],
  'sync.failing': ['retryNow'],
  'sync.missingPermission': ['signIn'],
};

const PROBLEM_CODES = Object.keys(PROBLEM_ACTIONS) as SyncProblemCode[];
const STATES: readonly SyncState[] = ['off', 'syncing', 'synced', 'offline', 'reconnect', 'error'];
const ACTIVITY_KINDS: readonly SyncActivityKind[] = [
  'idle',
  'uploading',
  'downloading',
  'reconciling',
  'compacting',
];
const NOTEBOOK_CODES: readonly NotebookProblem['code'][] = [
  'quarantined',
  'notebookUpdateRequired',
  'readOnly',
];

export const IDLE_ACTIVITY: SyncActivity = { kind: 'idle', done: 0, total: 0 };

export function makeProblem(code: SyncProblemCode, since: number): SyncProblem {
  return { code, actions: PROBLEM_ACTIONS[code], since };
}

export interface StateInput {
  /** Started, signed in with a verified account (or one that needs reconnecting), not mismatched. */
  readonly signedIn: boolean;
  readonly problem: SyncProblem | null;
  /** The provider says `reconnect`, or a silent renewal failed. */
  readonly reconnect: boolean;
  readonly offline: boolean;
  /** Uploading, downloading, reconciling or compacting right now. */
  readonly busy: boolean;
  readonly pendingChanges: number;
  readonly pendingFiles: number;
  readonly lastPullAt: number | null;
  readonly now: number;
  /** The current poll interval (15 s or 60 s). */
  readonly pollMs: number;
}

/**
 * §14 precedence: `off` when signed out, else `error` > `reconnect` > `offline` > `syncing` >
 * `synced`. `synced` needs nothing pending and a pull within two poll intervals; anything else is
 * `syncing`. Exactly six states: per-notebook problems never change the state.
 */
export function computeState(input: StateInput): SyncState {
  if (!input.signedIn) {
    return 'off';
  }
  if (input.problem !== null) {
    return 'error';
  }
  if (input.reconnect) {
    return 'reconnect';
  }
  if (input.offline) {
    return 'offline';
  }
  if (input.busy || input.pendingChanges > 0 || input.pendingFiles > 0) {
    return 'syncing';
  }
  if (
    input.lastPullAt !== null &&
    input.now - input.lastPullAt <= SYNCED_POLL_INTERVALS * input.pollMs
  ) {
    return 'synced';
  }
  return 'syncing';
}

// --- nen-sync-status channel ------------------------------------------------------------------

export interface StatusMessage {
  readonly type: 'status';
  readonly v: 1;
  readonly state: SyncState;
  readonly lastSyncAt: number | null;
  readonly pendingChanges: number;
  readonly pendingFiles: number;
  readonly activity: SyncActivity;
  readonly problem: SyncProblem | null;
  readonly problems: readonly NotebookProblem[];
  /** Wall-clock ms when the leader posted it. */
  readonly at: number;
}

/**
 * What a follower tab asks the leader to do: a plain *Sync now* (`sync`) or one of the problem
 * actions the leader must run itself (`adoptAccount` and `signIn` run in the asking tab).
 */
export type SyncNowAction = 'sync' | 'repair' | 'retryNow' | 'restoreFolder' | 'useNewFolder';

const SYNC_NOW_ACTIONS: readonly SyncNowAction[] = [
  'sync',
  'repair',
  'retryNow',
  'restoreFolder',
  'useNewFolder',
];

/** A follower's request to the leader (no payload beyond the action). */
export interface SyncNowMessage {
  readonly type: 'syncNow';
  readonly v: 1;
  readonly action: SyncNowAction;
}

export function syncNowMessage(action: SyncNowAction): SyncNowMessage {
  return { type: 'syncNow', v: 1, action };
}

/** The channel form of a status: no `account` (never an email) and no `leader` flag. */
export function encodeStatusMessage(status: SyncStatus, at: number): StatusMessage {
  return {
    type: 'status',
    v: 1,
    state: status.state,
    lastSyncAt: status.lastSyncAt,
    pendingChanges: status.pendingChanges,
    pendingFiles: status.pendingFiles,
    activity: {
      kind: status.activity.kind,
      done: status.activity.done,
      total: status.activity.total,
    },
    problem:
      status.problem === null
        ? null
        : {
            code: status.problem.code,
            actions: [...status.problem.actions],
            since: status.problem.since,
          },
    problems: status.problems.map((p) => ({ notebookId: p.notebookId, code: p.code })),
    at,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function includes<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

function decodeActivity(raw: unknown): SyncActivity | null {
  if (!isRecord(raw) || !includes(ACTIVITY_KINDS, raw.kind) || !isCount(raw.done)) {
    return null;
  }
  return isCount(raw.total) ? { kind: raw.kind, done: raw.done, total: raw.total } : null;
}

function decodeProblem(raw: unknown): SyncProblem | null | undefined {
  if (raw === null) {
    return null;
  }
  if (!isRecord(raw) || !includes(PROBLEM_CODES, raw.code) || !isTime(raw.since)) {
    return undefined;
  }
  // The actions always come from the table, never from the message.
  return makeProblem(raw.code, raw.since);
}

const NOTEBOOK_ID_MAX = 200;

function decodeProblems(raw: unknown): NotebookProblem[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const out: NotebookProblem[] = [];
  for (const item of raw) {
    if (
      !isRecord(item) ||
      typeof item.notebookId !== 'string' ||
      item.notebookId.length === 0 ||
      item.notebookId.length > NOTEBOOK_ID_MAX ||
      !includes(NOTEBOOK_CODES, item.code)
    ) {
      return null;
    }
    out.push({ notebookId: item.notebookId, code: item.code });
  }
  return out;
}

/** Strict validation of a channel message; anything unexpected is ignored (`null`). */
export function decodeStatusMessage(data: unknown): StatusMessage | null {
  if (!isRecord(data) || data.type !== 'status' || data.v !== 1) {
    return null;
  }
  const activity = decodeActivity(data.activity);
  const problem = decodeProblem(data.problem);
  const problems = decodeProblems(data.problems);
  if (
    !includes(STATES, data.state) ||
    !(data.lastSyncAt === null || isTime(data.lastSyncAt)) ||
    !isCount(data.pendingChanges) ||
    !isCount(data.pendingFiles) ||
    !isTime(data.at) ||
    activity === null ||
    problem === undefined ||
    problems === null
  ) {
    return null;
  }
  return {
    type: 'status',
    v: 1,
    state: data.state,
    lastSyncAt: data.lastSyncAt,
    pendingChanges: data.pendingChanges,
    pendingFiles: data.pendingFiles,
    activity,
    problem,
    problems,
    at: data.at,
  };
}

/** Strict validation of a follower's request; anything unexpected is ignored (`null`). */
export function decodeSyncNowMessage(data: unknown): SyncNowMessage | null {
  if (
    !isRecord(data) ||
    data.type !== 'syncNow' ||
    data.v !== 1 ||
    !includes(SYNC_NOW_ACTIONS, data.action)
  ) {
    return null;
  }
  return syncNowMessage(data.action);
}

/** Comparison key of a status without its timestamp (the leader posts only on a change). */
export function statusKey(status: SyncStatus): string {
  return JSON.stringify({
    ...encodeStatusMessage(status, 0),
    account: status.account,
    leader: status.leader,
  });
}

// --- Local counts -----------------------------------------------------------------------------

export interface LocalCounts {
  /**
   * Docs with changes not yet confirmed on Drive: ops above the upload mark, a pending upload,
   * catch-up or a re-seed. Counted from `byDoc` keys (B11-fix ruling 9), so a remote or seed op
   * counts until the engine settles its doc (§6.1 mark rule).
   */
  readonly pendingChanges: number;
  /** The docs counted in `pendingChanges`. */
  readonly pendingDocs: ReadonlySet<string>;
  /** Blob rows in state `local` or `uploading`. */
  readonly pendingFiles: number;
  readonly lastPullAt: number | null;
  readonly problems: readonly NotebookProblem[];
}

export const EMPTY_COUNTS: LocalCounts = {
  pendingChanges: 0,
  pendingDocs: new Set<string>(),
  pendingFiles: 0,
  lastPullAt: null,
  problems: [],
};

async function notebookOf(ctx: Ctx, docId: string): Promise<string | null> {
  const parsed = parseDocId(docId);
  if (parsed === null) {
    return null;
  }
  if (parsed.kind === 'lib' || parsed.kind === 'prefs') {
    return parsed.kind;
  }
  return resolveNotebookId(ctx, docId);
}

/**
 * One read of `sync`, `blobSync`, `meta` and the `ops` index keys (plus page metadata for problem
 * badges). No op value is read (B11-fix ruling 9): the key cursors of `pendingOpStats` count the
 * ops above each doc's mark.
 */
export async function readLocalCounts(ctx: Ctx): Promise<LocalCounts> {
  const { store, docStore } = ctx.deps;
  const read = await store.tx(['ops', 'sync', 'blobSync', 'meta'], 'readonly', async (t) => {
    const [syncs, blobRows, lastPullAt, folders] = await Promise.all([
      t.objectStore('sync').getAll(),
      t.objectStore('blobSync').getAll(),
      metaGet(t, 'sync.lastPullAt'),
      metaGet(t, 'sync.folders'),
    ]);
    const marks = new Map(syncs.map((rec) => [rec.docId, rec.uploadedOpId]));
    const stats = await pendingOpStats(t, marks);
    return { stats, syncs, blobRows, lastPullAt, folders: readFolders(folders) };
  });
  const pending = new Set<string>(read.folders.reseed ?? []);
  const docIds = new Set<string>();
  for (const [docId, stat] of read.stats) {
    docIds.add(docId);
    if (stat.above > 0) {
      pending.add(docId);
    }
  }
  const flagged: { docId: string; code: NotebookProblem['code'] }[] = [];
  for (const rec of read.syncs) {
    docIds.add(rec.docId);
    if (rec.compactedLocalThrough > rec.uploadedOpId || rec.pending !== undefined) {
      pending.add(rec.docId);
    }
    const problem = readProblem(rec.problem);
    if (blockingSchema(rec.docId, problem) !== null) {
      flagged.push({ docId: rec.docId, code: 'readOnly' });
    }
    if (problem.unsupported.length > 0) {
      flagged.push({ docId: rec.docId, code: 'notebookUpdateRequired' });
    }
    if (problem.quarantined.length > 0) {
      flagged.push({ docId: rec.docId, code: 'quarantined' });
    }
  }
  for (const docId of docIds) {
    if (isDocId(docId) && docStore.isReadOnly(docId)) {
      flagged.push({ docId, code: 'readOnly' });
    }
  }
  const seen = new Set<string>();
  const problems: NotebookProblem[] = [];
  for (const { docId, code } of flagged) {
    const notebookId = await notebookOf(ctx, docId);
    const key = `${notebookId ?? ''}\u0000${code}`;
    if (notebookId === null || seen.has(key)) {
      continue;
    }
    seen.add(key);
    problems.push({ notebookId, code });
  }
  problems.sort((a, b) =>
    a.notebookId !== b.notebookId
      ? a.notebookId < b.notebookId
        ? -1
        : 1
      : NOTEBOOK_CODES.indexOf(a.code) - NOTEBOOK_CODES.indexOf(b.code),
  );
  return {
    pendingChanges: pending.size,
    pendingDocs: pending,
    pendingFiles: read.blobRows.filter((row) => row.state === 'local' || row.state === 'uploading')
      .length,
    lastPullAt: readNumber(read.lastPullAt),
    problems,
  };
}
