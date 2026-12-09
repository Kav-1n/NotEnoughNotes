/**
 * "A PDF became a notebook or was inserted into one" (B7 item 5): the Library import and the editor's insert notify,
 * and the library text job extracts those PDFs' text before the rest. The job subscribes only once it has loaded
 * (after the first idle moment), so notices that arrive before it wait here and make it start at once.
 */
export type PdfImportListener = (notebookId: string, blobHash: string) => void;

/** Notices kept while nobody listens; older ones go first (the text job reaches every PDF anyway). */
export const PENDING_IMPORTS_LIMIT = 100;

const listeners = new Set<PdfImportListener>();
const pending: (readonly [notebookId: string, blobHash: string])[] = [];

/** Subscribes, first replaying the notices nobody has heard yet. */
export function onPdfImported(listener: PdfImportListener): () => void {
  listeners.add(listener);
  for (const [notebookId, blobHash] of pending.splice(0)) listener(notebookId, blobHash);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyPdfImported(notebookId: string, blobHash: string): void {
  if (listeners.size === 0) {
    pending.push([notebookId, blobHash]);
    if (pending.length > PENDING_IMPORTS_LIMIT) pending.shift();
    return;
  }
  for (const listener of [...listeners]) listener(notebookId, blobHash);
}

/** Test helper: forgets every listener and waiting notice. */
export function resetPdfImportEventsForTests(): void {
  listeners.clear();
  pending.length = 0;
}
