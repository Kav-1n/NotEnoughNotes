import { createLibrarySeam } from './seam';

export interface NotebookProblems {
  readonly readOnly?: boolean;
  readonly syncUpdate?: boolean;
  readonly quarantined?: boolean;
}

export interface NotebookProblemSource {
  get(notebookId: string): NotebookProblems | undefined;
  subscribe(listener: () => void): () => void;
  retry?(notebookId: string): void | Promise<void>;
}

export const notebookProblemSource = createLibrarySeam<NotebookProblemSource>();
export const registerNotebookProblemSource = notebookProblemSource.register;
