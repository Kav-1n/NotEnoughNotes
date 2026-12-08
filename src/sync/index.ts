/**
 * The public surface of the Drive sync core (B11 Deliverable 1; ADR-0004 §15 as amended 2026-12-07).
 * B11w imports only these names. `testing/` (FakeDrive, FakeAuth, the other fakes, the simulator) is
 * never exported from here.
 */
export type { AuthAccount, AuthProvider, AuthState } from './auth/types';
export { DRIVE_ORIGINS, DRIVE_SCOPE } from './drive/client';
export { bindAccount, checkBinding } from './engine/binding';
export { createCanCollect } from './engine/blobs';
export { createSyncEngine } from './engine/factory';
export type {
  LockProvider,
  NotebookProblem,
  OnlineSource,
  SyncEngine,
  SyncEngineDeps,
  SyncEvent,
  SyncHandle,
  SyncProblem,
  SyncProblemCode,
  SyncState,
  SyncStatus,
  VisibilitySource,
} from './engine/types';
// A class (a value), so B6/B7 can test `error instanceof BlobUnavailableError` and read `reason`.
export { BlobUnavailableError } from './engine/types';
// B11v: local versions, retention and restore (V4, V10).
export {
  createLocalVersions,
  LOCAL_VERSION_INTERVAL_MS,
  LOCAL_VERSION_STORAGE_LIMIT,
  type LocalVersionReason,
  type LocalVersionsDeps,
  type LocalVersionsLibrary,
  type LocalVersionsManager,
  type VersionsIdle,
  type VersionsSession,
} from './versions/localVersions';
export {
  DRIVE_VERSION_KEEP_DAYS,
  DRIVE_VERSION_KEEP_MONTHS,
  DRIVE_VERSION_KEEP_WEEKS,
  LOCAL_VERSION_KEEP_DAYS,
  LOCAL_VERSION_KEEP_NEWEST,
  selectDriveVersionsToKeep,
  selectLocalVersionsToKeep,
} from './versions/retention';
export {
  type DecodedVersion,
  decodeVersionDocs,
  type DriveVersionSource,
  type LocalVersionSource,
  type RestoredVersionInfo,
  restoreDecodedVersion,
  restoreDriveVersion,
  restoreLocalVersion,
  restoreVersionAsCopy,
  type VersionRestoreDeps,
  VersionRestoreError,
  type VersionRestoreErrorCode,
  type VersionRestoreResult,
  type VersionRestoreSource,
} from './versions/restore';
// B11v: Drive version manifests, the daily step's host and the Drive reader (V8).
export type { DriveVersionManifest, DriveVersionSnapshotRef } from './versions/driveManifest';
export {
  attachDriveVersionsHost,
  type DriveVersionNotReady,
  type DriveVersionRequest,
  type DriveVersionResult,
  type DriveVersionsHost,
  requestDriveVersion,
} from './versions/driveVersions';
export {
  createDriveVersionsReader,
  createDriveVersionsReaderFor,
  type DriveVersionEntry,
  type DriveVersionsReader,
} from './versions/driveReader';
// End B11v.
