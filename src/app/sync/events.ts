import type { LibraryAccessor } from '@/model';
import type { SyncEvent } from '@/sync';
import { showToast } from '../status';

/**
 * The engine's `onEvent` (B11w Deliverable 4; ia.md S10): a notebook another device moved to Trash gets exactly one
 * `showToast` call with a Restore action. The engine reports the event after the pull applied it, so the notebook is
 * already in this device's Trash; Restore uses B9's `restoreTrashedNotebook`, which shows B9's own restored toast.
 */

export interface SyncEventHandlerDeps {
  readonly library: () => Pick<LibraryAccessor, 'notebooks'>;
  /** B9's `restoreTrashedNotebook(services, notebookId)`, bound to the services. */
  readonly restore: (notebookId: string) => Promise<void>;
  /** "Untitled", for a notebook whose synced title is empty. */
  readonly untitled: string;
  readonly toast?: typeof showToast;
  readonly onDiagnostic?: ((code: string) => void) | undefined;
}

export function createSyncEventHandler(deps: SyncEventHandlerDeps): (event: SyncEvent) => void {
  const toast = deps.toast ?? showToast;
  const trashedElsewhere = (notebookId: string): void => {
    const notebook = deps.library().notebooks.get(notebookId);
    if (notebook === null) {
      deps.onDiagnostic?.('app.trashedElsewhereMissing');
      return;
    }
    const title = notebook.title.trim();
    toast({
      key: 'sync.movedToTrashToast',
      params: { title: title.length > 0 ? title : deps.untitled },
      action: {
        key: 'library.restore',
        run: () => {
          deps.restore(notebookId).catch(() => {
            deps.onDiagnostic?.('app.restoreFailed');
          });
        },
      },
    });
  };
  // `SyncEvent` has one type today (`trashedElsewhere`); a new type with another shape fails to compile here.
  return (event) => {
    trashedElsewhere(event.notebookId);
  };
}
