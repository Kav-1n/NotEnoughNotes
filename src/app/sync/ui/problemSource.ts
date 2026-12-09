import type { NotebookProblems, NotebookProblemSource } from '@/app/library/problems';
import type { NotebookProblem } from '@/sync';
import { syncViewStore, type SyncControls } from '../store';

/**
 * B9's notebook problem feed (B11w Deliverable 5): the engine's `status.problems` as Library badges
 * (`library.badgeQuarantined`, `badgeSyncUpdate`, `badgeReadOnly`). Listeners hear only real changes to the set of
 * problems, not every status tick, so the Library does not re-render while a transfer counts up.
 */

function problemsKey(problems: readonly NotebookProblem[] | undefined): string {
  return (problems ?? []).map((problem) => `${problem.code}:${problem.notebookId}`).join('|');
}

interface MutableProblems {
  readOnly?: boolean;
  syncUpdate?: boolean;
  quarantined?: boolean;
}

export function createSyncProblemSource(
  controls: Pick<SyncControls, 'resolve'>,
): NotebookProblemSource {
  return {
    get: (notebookId): NotebookProblems | undefined => {
      let result: MutableProblems | undefined;
      for (const problem of syncViewStore.getState().status?.problems ?? []) {
        if (problem.notebookId !== notebookId) {
          continue;
        }
        result ??= {};
        switch (problem.code) {
          case 'quarantined':
            result.quarantined = true;
            break;
          case 'notebookUpdateRequired':
            result.syncUpdate = true;
            break;
          case 'readOnly':
            result.readOnly = true;
            break;
        }
      }
      return result;
    },
    subscribe: (listener) => {
      let key = problemsKey(syncViewStore.getState().status?.problems);
      return syncViewStore.subscribe((view) => {
        const next = problemsKey(view.status?.problems);
        if (next !== key) {
          key = next;
          listener();
        }
      });
    },
    // A quarantined notebook's Retry clears the backoff for the whole engine; the next cycle retries every notebook.
    retry: () => controls.resolve('retryNow'),
  };
}
