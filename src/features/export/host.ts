/**
 * The export host's lazy state (B7 items 10 and 11): the open export request and the host's registration. The export
 * boot loads this chunk on the first request or PDF backups run; the first one loads `ui/ExportHostUi` and registers
 * it through the boot's `registerHost` (compose's `b7.exportHost` fill), once per binding.
 */
import {
  exportDeps,
  type ExportRequest,
  type ExportRequestState,
  type ExportRuntimeDeps,
} from './runtime';
import type { ExportHostUi } from './ui/ExportHostUi';

let request: ExportRequestState | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
let hostUi: Promise<typeof ExportHostUi> | null = null;
let registeredWith: ExportRuntimeDeps | null = null;

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/** Mounts the host UI once per binding; without a registrar (unit tests, or before the boot) nothing loads. */
export function showExportHost(): void {
  const deps = exportDeps();
  if (deps?.registerHost === undefined || registeredWith === deps) return;
  const loading = (hostUi ??= import('./ui/ExportHostUi').then((module) => module.ExportHostUi));
  void loading.then(
    (Host) => {
      const current = exportDeps();
      if (current?.registerHost === undefined || registeredWith === current) return;
      registeredWith = current;
      current.registerHost(Host);
    },
    (error: unknown) => {
      if (hostUi === loading) hostUi = null;
      console.warn('[b7.export] the export host UI did not load', error);
    },
  );
}

/** Opens the export sheet; a second call replaces the open request (the sheet remounts). */
export function openExportRequest(next: ExportRequest): void {
  if (next.notebookIds.length === 0) return;
  const selection = next.selection ?? null;
  request = {
    id: nextId++,
    notebookIds: [...next.notebookIds],
    pageIds: next.pageIds === null ? null : [...next.pageIds],
    currentPageId: next.currentPageId,
    source: next.source,
    // A copy: the editor's selection can change while the sheet is open.
    ...(selection === null
      ? {}
      : {
          selection: {
            pageId: selection.pageId,
            strokeIds: [...selection.strokeIds],
            itemIds: [...selection.itemIds],
            bounds: { ...selection.bounds },
          },
          renderSelection: next.renderSelection ?? null,
        }),
  };
  showExportHost();
  notify();
}

/** Closes the sheet; with `id`, only when that request is still the open one. */
export function closeExport(id?: number): void {
  if (request === null || (id !== undefined && request.id !== id)) return;
  request = null;
  notify();
}

export function exportRequest(): ExportRequestState | null {
  return request;
}

export function subscribeExportRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** B11w's PDF backups run (R8) with the host mounted for its pill; does nothing before the boot binds its deps. */
export async function runBackups(): Promise<void> {
  const deps = exportDeps();
  if (deps === null) return;
  showExportHost();
  const { runPdfBackups } = await import('./backupExporter');
  await runPdfBackups(deps);
}

/** Test helper: forgets the request, the ids, every listener and the host's registration. */
export function resetExportHostForTests(): void {
  request = null;
  nextId = 1;
  listeners.clear();
  hostUi = null;
  registeredWith = null;
}
