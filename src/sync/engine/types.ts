import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Scheduler } from '@/lib/scheduler';
import type { Hlc, LibraryAccessor, ModelContext } from '@/model';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import type { AuthProvider } from '../auth/types';

/**
 * Public contract of the headless sync engine (ADR-0004 §14, §15 as amended 2026-12-07;
 * B11 Deliverables 4 and 11). Everything here is exported through `src/sync/index.ts`.
 */

/** Exactly six global states (§14). Per-notebook problems never add a seventh. */
export type SyncState = 'off' | 'syncing' | 'synced' | 'offline' | 'reconnect' | 'error';

/** Global problems; each one puts the engine in `error` (§14). */
export type SyncProblemCode =
  | 'sync.folderTrashed'
  | 'sync.folderDeleted'
  | 'sync.driveFull'
  | 'sync.updateRequired'
  | 'sync.failing'
  | 'sync.missingPermission';

/** User actions a problem offers. All but `signIn` map to `SyncHandle.resolve`. */
export type SyncProblemAction = 'restoreFolder' | 'useNewFolder' | 'retryNow' | 'repair' | 'signIn';

export interface SyncProblem {
  readonly code: SyncProblemCode;
  readonly actions: readonly SyncProblemAction[];
  /** Wall-clock ms when the problem was first seen. */
  readonly since: number;
}

/**
 * A badge on one notebook (§14, ia.md S9). `notebookId` is the notebook id, or `'lib'` /
 * `'prefs'` for a problem with the library or preferences doc (not tied to one notebook).
 */
export interface NotebookProblem {
  readonly notebookId: string;
  readonly code: 'quarantined' | 'notebookUpdateRequired' | 'readOnly';
}

export type SyncActivityKind = 'idle' | 'uploading' | 'downloading' | 'reconciling' | 'compacting';

export interface SyncActivity {
  readonly kind: SyncActivityKind;
  readonly done: number;
  readonly total: number;
}

export interface SyncStatus {
  readonly state: SyncState;
  readonly account: { readonly email: string } | null;
  /** Wall-clock ms of the last successful pull (`meta['sync.lastPullAt']`), or `null`. */
  readonly lastSyncAt: number | null;
  /** True in the tab holding `nen-sync`. */
  readonly leader: boolean;
  /** Docs with changes not yet confirmed on Drive. */
  readonly pendingChanges: number;
  /** Blobs in state `local` or `uploading`. */
  readonly pendingFiles: number;
  readonly activity: SyncActivity;
  readonly problem: SyncProblem | null;
  readonly problems: readonly NotebookProblem[];
}

export interface SyncEvent {
  readonly type: 'trashedElsewhere';
  readonly notebookId: string;
}

export type SyncResolveAction =
  'restoreFolder' | 'useNewFolder' | 'repair' | 'retryNow' | 'adoptAccount';

export type BlobPriority = 'visible' | 'soon' | 'background';

export type BlobUnavailableReason = 'offline' | 'notUploadedYet' | 'signedOut';

/** Rejection of `requestBlob` (B6/B7 pick the `blob.*` placeholder from `reason`). */
export class BlobUnavailableError extends Error {
  readonly reason: BlobUnavailableReason;
  readonly device?: string | undefined;

  constructor(reason: BlobUnavailableReason, device?: string) {
    super(`Blob unavailable: ${reason}`);
    this.name = 'BlobUnavailableError';
    this.reason = reason;
    if (device !== undefined) {
      this.device = device;
    }
  }
}

export interface SyncEngine {
  start(): void;
  stop(): Promise<void>;
  status(): SyncStatus;
  subscribe(listener: () => void): () => void;
  syncNow(): Promise<void>;
  prioritize(notebookId: string): void;
  requestBlob(sha256: string, priority: BlobPriority): Promise<Blob>;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

export interface SyncHandle {
  readonly engine: SyncEngine;
  pushOnHide(): Promise<'pushed' | 'nothing' | 'timedOut' | 'notLeader'>;
  resolve(action: SyncResolveAction): Promise<void>;
  writeExport(notebookId: string, title: string, pdf: Blob): Promise<void>;
  dispose(): Promise<void>;
}

/** The granted lock object (`Lock` in the Web Locks API); only its presence matters. */
export interface SyncLock {
  readonly name: string;
}

/** `navigator.locks` shape (Web Locks API). */
export interface LockProvider {
  request<T>(
    name: string,
    options: {
      readonly mode?: 'exclusive';
      readonly ifAvailable?: boolean;
      readonly signal?: AbortSignal;
    },
    callback: (lock: SyncLock | null) => Promise<T>,
  ): Promise<T>;
}

export interface VisibilitySource {
  visible(): boolean;
  subscribe(listener: () => void): () => void;
}

export interface OnlineSource {
  online(): boolean;
  subscribe(listener: () => void): () => void;
}

/** `BroadcastChannel` shape for `nen-sync-status` (codes, counts and timestamps only). */
export interface SyncStatusChannel {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void;
  removeEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void;
}

/** Injected timers (`setTimeout` shape) so tests drive time deterministically. */
export interface SyncTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** `fetch` restricted to `Request` objects (the Drive client always builds one). */
export type SyncFetch = (request: Request) => Promise<Response>;

export interface SyncDeviceInfo {
  readonly name: string;
  readonly platform: string;
  readonly appVersion: string;
}

export interface SyncTitles {
  /** "Recovered {title}" (ia.md `library.recoveredNotebookTitle`). */
  recovered(title: string): string;
  /** "Recovered notebook" (ia.md `library.recoveredOrphanTitle`). */
  orphan(): string;
}

/** Diagnostic detail values are codes, counts and ids only: never a token, header, title or payload. */
export type SyncDiagnosticDetail = Readonly<Record<string, string | number | boolean>>;

export interface SyncEngineDeps {
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly library: () => LibraryAccessor;
  readonly model: ModelContext;
  readonly hlc: Hlc;
  readonly ids: IdFactory;
  readonly deviceId: string;
  readonly auth: AuthProvider;
  readonly fetch: SyncFetch;
  readonly online: OnlineSource;
  readonly clock: Clock;
  readonly timers: SyncTimers;
  readonly random: () => number;
  readonly scheduler: Scheduler;
  readonly locks: LockProvider;
  readonly visibility: VisibilitySource;
  readonly statusChannel: SyncStatusChannel;
  /** Wall-clock ms of the last editor input, or `null` when no editor is open. */
  readonly editorActivity: () => number | null;
  readonly device: SyncDeviceInfo;
  readonly titles: SyncTitles;
  readonly onEvent?: (event: SyncEvent) => void;
  readonly onDiagnostic?: (code: string, detail?: SyncDiagnosticDetail) => void;
}
