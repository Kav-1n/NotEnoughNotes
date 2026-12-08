import { isTrashed } from '@/model';
import type { AppServices } from '../services';
import { showToast } from '../status/toasts';

export async function restoreTrashedNotebook(
  services: AppServices,
  notebookId: string,
): Promise<void> {
  const { accessor, doc } = services.library;
  const notebook = accessor.notebooks.get(notebookId);
  if (notebook === null || !isTrashed(notebook) || services.model.isReadOnly('lib')) return;
  const folder = accessor.folders.list().find((entry) => entry.id === notebook.folder);
  doc.transact(() => {
    accessor.restore({ kind: 'notebook', id: notebookId });
    if (folder === undefined && notebook.folder !== null) {
      accessor.notebooks.move(notebookId, null);
    }
  }, 'local');
  await services.docStore.flush();
  if (folder === undefined) showToast({ key: 'library.restoredToLibrary' });
  else showToast({ key: 'library.restoredToFolder', params: { folder: folder.name } });
}
