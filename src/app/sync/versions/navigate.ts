import { formatRoute } from '@/app/router';

/**
 * Opens a notebook in the editor from a toast's action (Restore as copy, a one-notebook import). The router listens to
 * `hashchange`, so setting the hash is the whole navigation; the editor route is `#/n/<id>` (the spec's
 * `#/notebook/<id>` predates the router).
 */
export function openNotebook(notebookId: string): void {
  window.location.hash = formatRoute({ kind: 'editor', notebookId });
}
