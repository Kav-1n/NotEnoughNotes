/**
 * Late-bound export runtime shared by the library entry (`boot.ts`, `ui/ExportHost.tsx`) and the lazy export chunks:
 * compose's late dependencies, the open export request and the host latch. Type imports only, so the library entry
 * grows at most +1.0 KB gz (P1); the sheet, the plan builder and the worker client load by literal `import()`.
 */
import type { ItemKindRegistry } from '@/engine';
import type { Clock } from '@/lib/clock';
import type { LibraryAccessor, ModelContext } from '@/model';
import type { PlatformBridge } from '@/platform';
import type { BlobStore, DocStore } from '@/storage';
import type { RequestBlob } from './plan';

/** What opens the export sheet (B7 item 10): the editor's actions or the Library's export row. */
export interface ExportRequest {
  readonly notebookIds: readonly string[];
  /** Pages to preselect as a custom range (`export.pages`); null selects all pages. */
  readonly pageIds: readonly string[] | null;
  /** The page the editor shows, for "Current page"; null from the Library. */
  readonly currentPageId: string | null;
  readonly source: 'editor' | 'library';
}

/** An open request; `id` changes with every `openExport`, so the sheet remounts with fresh state. */
export interface ExportRequestState extends ExportRequest {
  readonly id: number;
}

/** `services.idle`'s blocker (B14). */
export interface ExportIdleBlocker {
  readonly id: string;
  isBusy(): boolean;
  subscribe(listener: () => void): () => void;
}

/** The slice of `AppServices` the export chunks read (created at compose step 7, after `installExportBoot`). */
export interface ExportServices {
  readonly docStore: Pick<DocStore, 'open' | 'release'>;
  readonly blobStore: Pick<BlobStore, 'get'>;
  readonly model: ModelContext;
  readonly library: { readonly accessor: Pick<LibraryAccessor, 'notebooks'> };
  readonly items: Pick<ItemKindRegistry, 'get'>;
  readonly clock: Pick<Clock, 'now'>;
  readonly bridge: Pick<PlatformBridge, 'share' | 'saveFile'>;
  readonly idle: { registerBlocker(blocker: ExportIdleBlocker): () => void };
  /** B2w's `.nen` export of one notebook. */
  exportNotebook(id?: string): Promise<void>;
}

/** B11w's `SyncHandle.writeExport`: writes `Exports/<title>.pdf` to the user's Drive. */
export type WriteExport = (notebookId: string, title: string, pdf: Blob) => Promise<void>;

export interface ExportRuntimeDeps {
  /** The `export` module worker (`src/workers/export.ts`); one per export, terminated when it ends. */
  readonly createWorker: () => Worker;
  /** Late closure over compose's `services`; throws a `ReferenceError` until compose step 7. */
  readonly services: () => ExportServices;
  /** Loads the editor installs (item kinds' `exportPart`, the `'pdf'` background) and returns the release. */
  readonly loadEditorInstalls: () => Promise<() => void>;
  /** B11w's late blob download; absent without a sync engine. */
  readonly requestBlob?: RequestBlob | undefined;
  /** B11w's Drive writer while signed in, else null (PDF backups then save locally). */
  readonly writeExport?: (() => WriteExport | null) | undefined;
}

let deps: ExportRuntimeDeps | null = null;
let request: ExportRequestState | null = null;
let nextId = 1;
let hostActive = false;
const requestListeners = new Set<() => void>();
const hostListeners = new Set<() => void>();

function subscribe(set: Set<() => void>, listener: () => void): () => void {
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

function notify(set: Set<() => void>): void {
  for (const listener of [...set]) listener();
}

export function setExportDeps(next: ExportRuntimeDeps): () => void {
  deps = next;
  return () => {
    if (deps === next) deps = null;
  };
}

export function exportDeps(): ExportRuntimeDeps | null {
  return deps;
}

/**
 * The export host latch: false until the first request or backup run, then true for the rest of the session, so the
 * library entry never loads the sheet it does not need.
 */
export function activateExportHost(): void {
  if (hostActive) return;
  hostActive = true;
  notify(hostListeners);
}

export function isExportHostActive(): boolean {
  return hostActive;
}

export function subscribeExportHostActive(listener: () => void): () => void {
  return subscribe(hostListeners, listener);
}

/** Opens the export sheet; a second call replaces the open request (the sheet remounts). */
export function openExport(next: ExportRequest): void {
  if (next.notebookIds.length === 0) return;
  request = {
    id: nextId++,
    notebookIds: [...next.notebookIds],
    pageIds: next.pageIds === null ? null : [...next.pageIds],
    currentPageId: next.currentPageId,
    source: next.source,
  };
  activateExportHost();
  notify(requestListeners);
}

/** Closes the sheet; with `id`, only when that request is still the open one. */
export function closeExport(id?: number): void {
  if (request === null || (id !== undefined && request.id !== id)) return;
  request = null;
  notify(requestListeners);
}

export function exportRequest(): ExportRequestState | null {
  return request;
}

export function subscribeExportRequest(listener: () => void): () => void {
  return subscribe(requestListeners, listener);
}

/** Test helper: forgets every late binding, request and listener. */
export function resetExportRuntimeForTests(): void {
  deps = null;
  request = null;
  nextId = 1;
  hostActive = false;
  requestListeners.clear();
  hostListeners.clear();
}
