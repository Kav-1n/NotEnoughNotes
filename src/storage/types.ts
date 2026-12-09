import type { DBSchema, IDBPTransaction } from 'idb';
import type { Unsubscribe } from '@/lib/emitter';
import type { DocId, HlcTimestamp } from '@/model';

/**
 * IndexedDB layout, record schemas, typed `meta` keys, and storage error types
 * (ADR-0003 §5, ADR-0004 §5, ARCHITECTURE §6.3, B2 §4).
 */

export const DB_NAME = 'notenoughnotes';
export const DB_VERSION = 1;

export const STORE_NAMES = [
  'docs',
  'ops',
  'sync',
  'blobs',
  'blobSync',
  'meta',
  'prefs',
  'recChunks',
  'derived',
  'search',
  'versions',
] as const;

export type StoreName = (typeof STORE_NAMES)[number];

export interface DocRecord {
  readonly docId: string;
  readonly kind: string;
  readonly state: Uint8Array;
  readonly sv: Uint8Array;
  readonly schema: number;
  readonly bytes: number;
  readonly compactedAt: number;
  readonly throughOpId: number;
}

export interface OpRecord {
  readonly id?: number;
  readonly docId: string;
  readonly u: Uint8Array;
  readonly local: boolean;
  readonly userEdit: boolean;
  readonly at: HlcTimestamp;
}

export interface StoredOpRecord extends OpRecord {
  readonly id: number;
}

export interface PendingUpload {
  readonly fileId: string;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly opIdMax: number;
  readonly svAfter: Uint8Array;
}

export interface SyncRecord {
  readonly docId: string;
  readonly uploadedOpId: number;
  readonly compactedLocalThrough: number;
  readonly syncedSV: Uint8Array;
  readonly applied: readonly string[];
  readonly pending?: PendingUpload | undefined;
  readonly pendingSnap?: unknown;
  readonly lastLocalAt: HlcTimestamp | null;
  readonly problem?: unknown;
  /**
   * Drive files of this doc that sync listed but has not applied yet (written by `src/sync` for
   * `nb:` and `pg:` docs; absent when there are none). Blob GC holds the notebook meanwhile
   * (B11-fix ruling 7).
   */
  readonly unapplied?: readonly string[] | undefined;
}

export function emptySyncRecord(docId: string): SyncRecord {
  return {
    docId,
    uploadedOpId: 0,
    compactedLocalThrough: 0,
    syncedSV: new Uint8Array(0),
    applied: [],
    lastLocalAt: null,
  };
}

export interface BlobRecord {
  readonly hash: string;
  readonly data: Blob | Uint8Array;
  readonly mime: string;
  readonly bytes: number;
  readonly createdAt: number;
  readonly touchedAt: number;
}

export type BlobSyncState =
  'local' | 'uploading' | 'uploaded' | 'remote' | 'downloading' | 'present';

export interface BlobUploadSession {
  readonly uri: string;
  readonly offset: number;
  readonly startedAt: number;
}

export interface BlobSyncRecord {
  readonly state: BlobSyncState;
  readonly fileId?: string | undefined;
  readonly session?: BlobUploadSession | undefined;
  readonly owners: readonly string[];
  readonly lazy: boolean;
  readonly attempts: number;
  readonly problem?: unknown;
}

export interface DeviceMetaRecord {
  readonly deviceId: string;
  readonly installedAt: number;
}

export interface PersistenceRecord {
  readonly granted: boolean;
  readonly at: number;
}

export interface AuthMetaRecord {
  readonly accessToken: string;
  readonly expiresAt: number;
  readonly scopes: readonly string[];
  readonly verified: boolean;
}

export interface SyncBindingRecord {
  readonly sub: string;
  readonly email: string;
  readonly rootId?: string | undefined;
}

export interface SeedMetaRecord {
  readonly id: string;
  readonly appliedAt: number;
}

export interface PurgeRecoveryMetaEntry {
  readonly copyNotebookId: string;
  readonly maxOpByDoc: Readonly<Record<string, number>>;
}

export type PurgeRecoveryMetaMap = Readonly<Record<string, PurgeRecoveryMetaEntry>>;

/**
 * One doc whose stored state a local purge deleted (ADR-0003 §11 invariant 11, B1b-fix ruling 16).
 * `at` is the purge marker's `purgedAt`: the notebook entry's for a notebook purge, the page entry's
 * (with `pageId`) for a page purge.
 */
export interface PurgedDocWatermark {
  readonly at: HlcTimestamp;
  readonly notebookId: string;
  readonly pageId?: string;
}

/**
 * `meta['purge.purgedDocs']`: a recovered unload-stash op of one of these docs stamped no later than
 * its `at` is dropped. Only `nb:` and `pg:` docs are ever purged, so the record is partial.
 */
export type PurgedDocsMetaMap = Readonly<Partial<Record<DocId, PurgedDocWatermark>>>;

export interface KnownMetaValueMap {
  readonly device: DeviceMetaRecord;
  readonly hlc: HlcTimestamp;
  readonly persistence: PersistenceRecord;
  readonly auth: AuthMetaRecord;
  readonly 'auth.redirect': unknown;
  readonly 'sync.binding': SyncBindingRecord;
  readonly 'sync.folders': unknown;
  readonly 'sync.pageToken': string;
  readonly 'sync.idPool': readonly string[];
  readonly 'sync.counter': number;
  readonly 'sync.lastReconcileAt': number;
  readonly 'sync.lastPullAt': number;
  readonly 'sync.purgeTrashed': unknown;
  readonly 'purge.recoveries': PurgeRecoveryMetaMap;
  readonly 'purge.purgedDocs': PurgedDocsMetaMap;
}

export type SeedMetaKey = `seed.${string}`;
export type MetaKey = keyof KnownMetaValueMap | SeedMetaKey | (string & {});

export type MetaValueFor<K extends string> = K extends keyof KnownMetaValueMap
  ? KnownMetaValueMap[K]
  : K extends SeedMetaKey
    ? SeedMetaRecord
    : unknown;

export interface NenDbSchema extends DBSchema {
  docs: {
    key: string;
    value: DocRecord;
  };
  ops: {
    key: number;
    value: OpRecord;
    indexes: {
      byDoc: [string, number];
    };
  };
  sync: {
    key: string;
    value: SyncRecord;
  };
  blobs: {
    key: string;
    value: BlobRecord;
    indexes: {
      byTouchedAt: [string, number];
    };
  };
  blobSync: {
    key: string;
    value: BlobSyncRecord;
  };
  meta: {
    key: string;
    value: unknown;
  };
  prefs: {
    key: string;
    value: unknown;
  };
  recChunks: {
    key: [string, number, number];
    value: unknown;
  };
  derived: {
    key: [string, string, string];
    value: unknown;
  };
  search: {
    key: string;
    value: unknown;
  };
  versions: {
    key: [string, string];
    value: unknown;
  };
}

export type LocalTx<Mode extends IDBTransactionMode = IDBTransactionMode> = IDBPTransaction<
  NenDbSchema,
  StoreName[],
  Mode
>;

export interface TxOptions {
  readonly durability?: 'strict' | 'relaxed';
}

export interface LocalStore {
  /**
   * Runs `fn` inside an IndexedDB transaction (`'strict'` durability by default unless only
   * `'derived'` / `'search'` are in scope).
   *
   * `fn` must have no outside side effects because transient errors (`UnknownError`,
   * `InvalidStateError`, connection `close`, and `AbortError` whose `tx.error` is `null`
   * or itself an `AbortError`) reopen the connection and re-run `fn`.
   * Code inside `fn` must never call `tx.abort()` — to cancel a transaction, throw a typed
   * error (e.g. `DocInUseError`), which is rethrown without retry.
   */
  tx<T, Mode extends 'readonly' | 'readwrite' = 'readonly' | 'readwrite'>(
    stores: readonly StoreName[],
    mode: Mode,
    fn: (t: LocalTx<Mode>) => Promise<T>,
    opts?: TxOptions,
  ): Promise<T>;
  onVersionChange(cb: () => void | Promise<void>): Unsubscribe;
  close(): void;
  readonly closed: boolean;
  readonly versionChanged: boolean;
}

export type StorageProblemCode =
  | 'storage.full'
  | 'storage.writeFailed'
  | 'storage.corruptDoc'
  | 'storage.readOnlyWrite'
  | 'storage.seedFailed'
  | 'storage.broadcastInvalid';

export type StorageProblem =
  | { readonly code: 'storage.full'; readonly error?: unknown }
  | {
      readonly code: 'storage.writeFailed';
      readonly docIds: readonly string[];
      readonly error?: unknown;
    }
  | { readonly code: 'storage.corruptDoc'; readonly docId: string; readonly reason: string }
  | { readonly code: 'storage.readOnlyWrite'; readonly docId: string }
  | { readonly code: 'storage.seedFailed'; readonly error?: unknown }
  | { readonly code: 'storage.broadcastInvalid'; readonly reason: string };

export class StoreClosedError extends Error {
  constructor(message = 'LocalStore connection is closed.') {
    super(message);
    this.name = 'StoreClosedError';
  }
}

export class StorageUnavailableError extends Error {
  constructor(message = 'IndexedDB is unavailable in this environment.') {
    super(message);
    this.name = 'StorageUnavailableError';
  }
}

export class DocNotOpenError extends Error {
  readonly docId: string;

  constructor(docId: string) {
    super(`Document "${docId}" is not currently open.`);
    this.name = 'DocNotOpenError';
    this.docId = docId;
  }
}

export class DocInUseError extends Error {
  readonly docId: string;

  constructor(docId: string) {
    super(`Document "${docId}" is currently open and cannot be purged.`);
    this.name = 'DocInUseError';
    this.docId = docId;
  }
}

export class PurgeInvalidError extends Error {
  readonly targetId: string;

  constructor(targetId: string, reason = 'Entry does not carry a valid purge marker.') {
    super(`Cannot purge "${targetId}": ${reason}`);
    this.name = 'PurgeInvalidError';
    this.targetId = targetId;
  }
}

export class UnknownDocKindError extends Error {
  readonly docId: string;

  constructor(docId: string) {
    super(`Refusing to open document with unknown kind "${docId}".`);
    this.name = 'UnknownDocKindError';
    this.docId = docId;
  }
}
