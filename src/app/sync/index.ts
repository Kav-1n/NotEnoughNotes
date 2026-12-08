/**
 * The public surface of `src/app/sync` for other tasks (B11w Deliverables 4, 5 and 7).
 * - B13 mounts `SyncSettingsSection` at `#/settings/sync`, hides its Sync entry while `useSyncAvailable()` is false
 *   (no client id) and calls `registerSyncSettingsLink`.
 * - B7 calls `registerPdfBackupExporter`; B11v calls `registerVersionHistoryEntry`.
 * - B6 and B7 pass `createLateRequestBlob(() => services.sync)` to their step-4 installs.
 *
 * Nothing here loads the engine or the sign-in provider: those stay in the lazy `./compose` chunk, which step 6
 * imports through `./lazy`.
 */
export {
  registerPdfBackupExporter,
  registerSyncSettingsLink,
  registerVersionHistoryEntry,
  type PdfBackupExporter,
  type SyncSettingsLink,
  type VersionHistoryEntry,
} from './extensions';
export { createLateRequestBlob, type BlobPriority, type RequestBlob } from './lateRequestBlob';
export { SyncSettingsSection, useSyncAvailable } from './settings/SyncSettingsSection';
export {
  useSyncControls,
  useSyncView,
  type SyncControls,
  type SyncResolveAction,
  type SyncView,
} from './store';
// B11v: Settings shows versions and backups inside `SyncSettingsSection`; B13 needs nothing more (B11v Deliverable 4).
export { registerBackupExportEntry, type BackupExportEntry } from './extensions';
export { VersionsAndBackupSettingsSection } from './versions/VersionsAndBackupSettingsSection';
// End B11v.
