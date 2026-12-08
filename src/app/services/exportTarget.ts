import {
  compareHlc,
  isPurgeValid,
  isTrashed,
  type LibraryAccessor,
  type NotebookEntry,
} from '@/model';
import type { AppSession } from './session';

/**
 * Resolves the target notebook entry in B2w §6 priority order:
 * 1. Explicit `notebookId` when supplied
 * 2. `session.currentNotebookId` (current `#/n/<id>` route)
 * 3. `session.lastNotebookId` (last opened in this tab this session)
 * 4. Most recently modified live notebook in `lib`
 * Returns `null` when no exportable notebook exists.
 */
export function resolveExportTarget(options: {
  readonly explicitId?: string | undefined;
  readonly session: Pick<AppSession, 'currentNotebookId' | 'lastNotebookId'>;
  readonly library: LibraryAccessor;
}): NotebookEntry | null {
  const { explicitId, session, library } = options;

  if (explicitId !== undefined) {
    const direct = library.notebooks.get(explicitId);
    return direct !== null && !isPurgeValid(direct) ? direct : null;
  }

  if (session.currentNotebookId !== null) {
    const current = library.notebooks.get(session.currentNotebookId);
    if (current !== null && !isPurgeValid(current)) {
      return current;
    }
  }

  if (session.lastNotebookId !== null) {
    const last = library.notebooks.get(session.lastNotebookId);
    if (last !== null && !isPurgeValid(last) && !isTrashed(last)) {
      return last;
    }
  }

  const live = library.notebooks.list();
  if (live.length === 0) {
    return null;
  }

  const sorted = [...live].sort((a, b) => {
    const modA = a.lastModifiedMs ?? a.createdAt.ms;
    const modB = b.lastModifiedMs ?? b.createdAt.ms;
    if (modB !== modA) {
      return modB - modA;
    }
    const hlcCmp = compareHlc(b.createdAt, a.createdAt);
    if (hlcCmp !== 0) {
      return hlcCmp;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return sorted[0] ?? null;
}
