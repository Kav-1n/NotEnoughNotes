/**
 * Late-bound export runtime shared by the library entry (`boot.ts`) and the lazy export chunks: compose's late
 * dependencies and the shared types. No runtime imports, so the library entry grows at most +1.0 KB gz (P1); the open
 * request and the host registration (`host.ts`), the sheet, the plan builder and the worker client load by literal
 * `import()`.
 */
import type { ItemKindRegistry } from '@/engine';
import type { Clock } from '@/lib/clock';
import type { LibraryAccessor, ModelContext } from '@/model';
import type { PlatformBridge } from '@/platform';
import type { BlobStore, DocStore } from '@/storage';
import type { RequestBlob } from './plan';
import type { ExportSelection } from './protocol';
import type { ExportHostUi } from './ui/ExportHostUi';

/** What opens the export sheet (B7 item 10): the editor's actions or the Library's export row. */
export interface ExportRequest {
  readonly notebookIds: readonly string[];
  /** Pages to preselect as a custom range (`export.pages`); null selects all pages. */
  readonly pageIds: readonly string[] | null;
  /** The page the editor shows, for "Current page"; null from the Library. */
  readonly currentPageId: string | null;
  readonly source: 'editor' | 'library';
  /**
   * The editor's selection (`selection.shareImage`, C2): the sheet then exports it as one PNG, SVG or PDF file
   * cropped to its bounds plus the margin, from the single notebook in `notebookIds`.
   */
  readonly selection?: ExportSelection | null | undefined;
  /** `SelectionApi.renderSelection` for the selection's PNG. */
  readonly renderSelection?:
    ((ids: readonly string[], scale: number) => Promise<Blob>) | null | undefined;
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
  /**
   * Registers the export host UI (the sheet, the backups pill) as compose's `b7.exportHost` `'app.overlay'` fill, once
   * per binding, on the first request or backups run; compose's dispose drops the fill.
   */
  readonly registerHost?: ((Host: typeof ExportHostUi) => void) | undefined;
}

let deps: ExportRuntimeDeps | null = null;

/**
 * Installs compose's late dependencies (`installExportBoot`); the returned uninstall forgets only its own deps.
 */
export function setExportDeps(next: ExportRuntimeDeps): () => void {
  deps = next;
  return () => {
    if (deps === next) deps = null;
  };
}

export function exportDeps(): ExportRuntimeDeps | null {
  return deps;
}

/** Test helper: forgets the late deps. */
export function resetExportRuntimeForTests(): void {
  deps = null;
}
