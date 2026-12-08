import { createLibrarySeam } from './seam';

export interface LibraryActionHandlers {
  focusSearch(): void;
  toggleSidebar(): void;
  quickNote(): void;
}

export const libraryActionHandlers = createLibrarySeam<LibraryActionHandlers>();
export const getLibraryActionHandlers = libraryActionHandlers.get;
