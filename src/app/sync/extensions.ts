import { useSyncExternalStore } from 'react';

/**
 * Entries other tasks add to the sync surfaces (B11w Deliverables 5 and 7): B7's PDF backup exporter, B11v's version
 * history and B13's Sync settings link. Each holds one value; `register` returns the unregister, which clears only the
 * value it registered, so a late unregister never removes a newer registration.
 */
export interface SyncExtension<T> {
  readonly get: () => T | null;
  readonly subscribe: (listener: () => void) => () => void;
  readonly register: (value: T) => () => void;
  /** Tests only: clears the value without notifying. */
  readonly reset: () => void;
}

function createSyncExtension<T>(): SyncExtension<T> {
  let value: T | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: T | null): void => {
    value = next;
    for (const listener of [...listeners]) {
      listener();
    }
  };
  return {
    get: () => value,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    register: (next) => {
      publish(next);
      return () => {
        if (value === next) {
          publish(null);
        }
      };
    },
    reset: () => {
      value = null;
    },
  };
}

/** B7: exports every notebook's PDF backup to Drive (B7 writes through `SyncHandle.writeExport`). */
export type PdfBackupExporter = () => void | Promise<void>;
/** B11v: opens version history. */
export type VersionHistoryEntry = () => void | Promise<void>;
/** B13: navigates to Settings → Sync (`#/settings/sync`). */
export type SyncSettingsLink = () => void | Promise<void>;

export const pdfBackupExporter = createSyncExtension<PdfBackupExporter>();
export const versionHistoryEntry = createSyncExtension<VersionHistoryEntry>();
export const syncSettingsLink = createSyncExtension<SyncSettingsLink>();

/** `sync.exportPdfBackups` shows in Settings → Sync only while an exporter is registered. */
export const registerPdfBackupExporter = pdfBackupExporter.register;
/** `sync.versionsTitle` shows in the popover and Settings → Sync only while an entry is registered. */
export const registerVersionHistoryEntry = versionHistoryEntry.register;
/** Once registered, the popover footer shows `sync.syncSettings` instead of `sync.signOut`. */
export const registerSyncSettingsLink = syncSettingsLink.register;

export function useSyncExtension<T>(extension: SyncExtension<T>): T | null {
  return useSyncExternalStore(extension.subscribe, extension.get, extension.get);
}

/** Tests only. */
export function resetSyncExtensions(): void {
  pdfBackupExporter.reset();
  versionHistoryEntry.reset();
  syncSettingsLink.reset();
  backupExportEntry.reset(); // B11v
}

// B11v: the popover footer's Export backup (coordinator ruling, B11v Deliverable 4). Mirrors `versionHistoryEntry`.
/** B11v: exports the whole library to a `.nenbackup` file. */
export type BackupExportEntry = () => void | Promise<void>;
export const backupExportEntry = createSyncExtension<BackupExportEntry>();
/** The popover footer shows Export backup only while an entry is registered. */
export const registerBackupExportEntry = backupExportEntry.register;
// End B11v.
