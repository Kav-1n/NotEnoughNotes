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
