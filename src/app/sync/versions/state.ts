import { useSyncExternalStore } from 'react';
import type { AppServices } from '@/app/services';
import type { DriveVersionsReader, LocalVersionsManager } from '@/sync';

/**
 * B11v's UI state (Deliverables 2 to 4): the runtime step 6 installs, which overlay is open, and the one backup job.
 * Types only from `@/sync` and `@/app/services`, and no strings, so the Settings section that reads it stays tiny
 * wherever B13's Settings chunk puts it.
 */

/** What Drive adds once sync is composed: the version reader and the engine's on-demand blob download. */
export interface VersionsDrive {
  readonly reader: DriveVersionsReader;
  /** Downloads a blob into `BlobStore`; resolves whether it is stored now (never rejects). */
  readonly fetchBlob: (sha256: string, signal?: AbortSignal) => Promise<boolean>;
}

export interface VersionsRuntime {
  readonly services: AppServices;
  readonly appVersion: string;
  readonly local: LocalVersionsManager;
  /** `null` while sync is not composed (no client id, no Web Locks, or before step 6 attaches it). */
  readonly drive: VersionsDrive | null;
}

export type VersionsOverlay =
  | {
      readonly kind: 'history';
      /** The notebook to show first; `null` lets the sheet pick one. */
      readonly notebookId: string | null;
      /** Opened outside the editor: the sheet offers a notebook selector. */
      readonly selector: boolean;
    }
  | { readonly kind: 'backup' };

export interface BackupJobProgress {
  readonly phase: 'scan' | 'pack' | 'save' | 'verify' | 'write';
  readonly done: number;
  readonly total: number;
}

export interface BackupJob {
  readonly kind: 'export' | 'import';
  readonly progress: BackupJobProgress | null;
  readonly cancel: () => void;
}

export interface ValueStore<T> {
  readonly get: () => T;
  readonly set: (next: T) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

function createValueStore<T>(initial: T): ValueStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) {
        return;
      }
      value = next;
      for (const listener of [...listeners]) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const versionsRuntime = createValueStore<VersionsRuntime | null>(null);
export const versionsOverlay = createValueStore<VersionsOverlay | null>(null);
export const backupJob = createValueStore<BackupJob | null>(null);

function useValue<T>(store: ValueStore<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** `null` until step 6 installs B11v (and after it disposes). */
export function useVersionsRuntime(): VersionsRuntime | null {
  return useValue(versionsRuntime);
}

export function useVersionsOverlay(): VersionsOverlay | null {
  return useValue(versionsOverlay);
}

export function useBackupJob(): BackupJob | null {
  return useValue(backupJob);
}

/**
 * Opens version history: in the editor for its notebook; elsewhere for the last notebook opened in this tab, with a
 * notebook selector (B11v Deliverable 2).
 */
export function openVersionHistory(): void {
  const runtime = versionsRuntime.get();
  if (runtime === null) {
    return;
  }
  const { currentNotebookId, lastNotebookId } = runtime.services.session;
  versionsOverlay.set({
    kind: 'history',
    notebookId: currentNotebookId ?? lastNotebookId,
    selector: currentNotebookId === null,
  });
}

export function openBackupSheet(): void {
  versionsOverlay.set({ kind: 'backup' });
}

/**
 * The importer's file picker (V6): one `.nen` notebook or `.nenbackup` library backup. Call it synchronously inside
 * the tap, before any `await`: Safari opens a file picker only during a user gesture.
 */
export function pickBackupFile(services: Pick<AppServices, 'bridge'>): Promise<File[]> {
  return services.bridge.pickFiles({ accept: ['.nen', '.nenbackup'], multiple: false });
}

export function closeVersionsOverlay(): void {
  versionsOverlay.set(null);
}

/** Dispose and tests: cancels a running job and clears every store. */
export function resetVersionsState(): void {
  backupJob.get()?.cancel();
  backupJob.set(null);
  versionsOverlay.set(null);
  versionsRuntime.set(null);
}
