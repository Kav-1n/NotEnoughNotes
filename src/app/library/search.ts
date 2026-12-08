import type { ComponentType } from 'react';
import { createLibrarySeam } from './seam';

export interface LibrarySearchProps {
  readonly query: string;
  open(notebookId: string, pageId?: string): void;
}

export const librarySearchProvider = createLibrarySeam<ComponentType<LibrarySearchProps>>();
export const registerLibrarySearchProvider = librarySearchProvider.register;
