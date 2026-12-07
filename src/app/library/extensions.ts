import type { ComponentType } from 'react';
import type { AppServices } from '../services';
import type { Router } from '../router';
import { createLibrarySeam } from './seam';

interface LibraryActionContext {
  readonly services: AppServices;
  readonly router: Router;
  readonly folderId: string | null;
}

type LibraryAction = (context: LibraryActionContext) => void | Promise<void>;

export const libraryImportAction =
  createLibrarySeam<Partial<Record<'pdf' | 'images' | 'notebook', LibraryAction>>>();
export const registerLibraryImportAction = libraryImportAction.register;
export const libraryExportAction =
  createLibrarySeam<
    (context: LibraryActionContext, notebookIds: readonly string[]) => void | Promise<void>
  >();
export const registerLibraryExportAction = libraryExportAction.register;
export const restoreFromDriveHandler = createLibrarySeam<LibraryAction>();
export const registerRestoreFromDriveHandler = restoreFromDriveHandler.register;
export const shortcutSheetAction = createLibrarySeam<LibraryAction>();
export const registerShortcutSheetAction = shortcutSheetAction.register;
export const thumbnailProvider = createLibrarySeam<ComponentType<{ notebookId: string }>>();
export const registerThumbnailProvider = thumbnailProvider.register;
