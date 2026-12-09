/**
 * Pending reveal (B10 item 5): a Library result stores `{ notebookId, pageId, query }` before it opens the notebook;
 * the editor's find bar takes it once and opens on the first hit of that page. Memory only: the hash route change
 * keeps the page alive, and a reload simply opens the page without the bar.
 */
import type { PendingReveal } from './types';

let pending: PendingReveal | null = null;

export function setPendingReveal(reveal: PendingReveal | null): void {
  pending = reveal;
}

/** Returns and clears the reveal when it belongs to `notebookId`. */
export function takePendingReveal(notebookId: string): PendingReveal | null {
  if (pending?.notebookId !== notebookId) return null;
  const reveal = pending;
  pending = null;
  return reveal;
}
