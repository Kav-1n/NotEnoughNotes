import type { ComponentType } from 'react';
import type { AppServices } from '../services';
import type { Router } from '../router';
import { createLibrarySeam } from './seam';

export interface LibraryActionContext {
  readonly services: AppServices;
  readonly router: Router;
  readonly folderId: string | null;
}

export type LibraryAction = (context: LibraryActionContext) => void | Promise<void>;

export type LibraryImportKind = 'pdf' | 'images' | 'notebook';

type LibraryImportSnapshot = Readonly<Partial<Record<LibraryImportKind, LibraryAction>>>;

const EMPTY_IMPORTS: LibraryImportSnapshot = Object.freeze({});

function createLibraryImportRegistry(): {
  readonly get: () => LibraryImportSnapshot;
  readonly subscribe: (listener: () => void) => () => void;
  readonly register: (kind: LibraryImportKind, action: LibraryAction) => () => void;
} {
  const actions = new Map<LibraryImportKind, LibraryAction>();
  const listeners = new Set<() => void>();
  let snapshot: LibraryImportSnapshot = EMPTY_IMPORTS;

  const publish = (): void => {
    if (actions.size === 0) {
      snapshot = EMPTY_IMPORTS;
    } else {
      const next: Partial<Record<LibraryImportKind, LibraryAction>> = {};
      for (const [kind, action] of actions) next[kind] = action;
      snapshot = Object.freeze(next);
    }
    for (const listener of listeners) listener();
  };

  return {
    get: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    register: (kind, action) => {
      if (actions.get(kind) !== action) {
        actions.set(kind, action);
        publish();
      }
      return () => {
        if (actions.get(kind) === action) {
          actions.delete(kind);
          publish();
        }
      };
    },
  };
}

export const libraryImportAction = createLibraryImportRegistry();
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
