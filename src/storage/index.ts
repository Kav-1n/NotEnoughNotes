export {
  BLOB_TOUCHED_GRACE_MS,
  BLOB_UNREF_RETENTION_MS,
  type BlobGcReport,
  runBlobGc,
  type RunBlobGcOptions,
} from './blobGc';
export { type BlobStore, createBlobStore, type CreateBlobStoreOptions } from './blobStore';
export {
  applySeed,
  type ApplySeedOptions,
  type DeviceInfo,
  loadDevice,
  type LoadDeviceOptions,
} from './boot';
export {
  createDocBroadcast,
  type CreateDocBroadcastOptions,
  type DocBroadcast,
  type DocsMessage,
  isValidDocsMessage,
} from './broadcast';
export {
  deleteOpsAndDocsInTx,
  type OpsAndDocsDeletionAction,
  raiseMetaHlcInTx,
} from './deleteHelpers';
export {
  type CommittedEvent,
  COMPACTION_IDLE_MS,
  COMPACTION_OP_THRESHOLD,
  createDocStore,
  type CreateDocStoreOptions,
  type DocStore,
  ERROR_STATUS_DELAY_MS,
  type SaveStatus,
  TEXT_COALESCE_MAX_MS,
  TEXT_GUARD_MAX_WAIT_MS,
} from './docStore';
export {
  computeRetryBackoffMs,
  isUnsupportedIdbBlobError,
  openLocalStore,
  type OpenLocalStoreOptions,
  RETRY_INITIAL_BACKOFF_MS,
  RETRY_JITTER_RATIO,
  RETRY_MAX_BACKOFF_MS,
  VERSION_CHANGE_FLUSH_TIMEOUT_MS,
} from './localStore';
export {
  opDocIds,
  pendingOpStats,
  readDocOps,
  type PendingOpStat,
  type ReadDocOpsOptions,
} from './opsQuery';
export { getPersistence, requestPersistence, type RequestPersistenceOptions } from './persistence';
export {
  type CopyNotebookOptions,
  type CopyNotebookResult,
  copyNotebookWithNewIds,
  type PurgeDeps,
  purgeLocal,
  type PurgeTarget,
  type ReconciledVoidMarker,
  reconcilePurges,
  type ReconcilePurgesOptions,
  type ReconcilePurgesResult,
} from './purge';
export {
  type AuthMetaRecord,
  type BlobRecord,
  type BlobSyncRecord,
  type BlobSyncState,
  type BlobUploadSession,
  DB_NAME,
  DB_VERSION,
  type DeviceMetaRecord,
  DocInUseError,
  DocNotOpenError,
  type DocRecord,
  emptySyncRecord,
  type KnownMetaValueMap,
  type LocalStore,
  type LocalTx,
  type MetaKey,
  type MetaValueFor,
  type NenDbSchema,
  type OpRecord,
  type PendingUpload,
  type PersistenceRecord,
  PurgeInvalidError,
  type PurgeRecoveryMetaEntry,
  type PurgeRecoveryMetaMap,
  type SeedMetaKey,
  type SeedMetaRecord,
  STORE_NAMES,
  StorageUnavailableError,
  StoreClosedError,
  type StoreName,
  type StoredOpRecord,
  type StorageProblem,
  type StorageProblemCode,
  type SyncBindingRecord,
  type SyncRecord,
  type TxOptions,
  UnknownDocKindError,
} from './types';
// B11v: local version rows (V3), scratch decoding (S5, D3) and copy from decoded docs (V5). Types only: lazy code
// imports the values by path (`@/storage/versions`, `@/storage/purge`), so this barrel never pulls either module into
// the library entry (P1 storage barrel rule, 2026-12-08).
export type {
  LocalVersion,
  LocalVersionDoc,
  LocalVersionDocId,
  LocalVersionKey,
  LocalVersionSummary,
  ScratchDoc,
  ScratchDocErrorCode,
} from './versions';
export type {
  CopyNotebookFromScratchOptions,
  ScratchNotebookSource,
  ScratchPageSource,
} from './purge';
// End B11v.
