import type { AppSession } from '@/app/services';
import type { Clock } from '@/lib/clock';
import type { Scheduler } from '@/lib/scheduler';
import type { DocStore } from '@/storage';

/**
 * The engine's `editorActivity` (B11w Deliverable 4; coordinator ruling 8): while a notebook is open it returns the
 * `clock.now()` captured at the latest editor signal, otherwise `null`. The signals are a contact start or end (a
 * `scheduler.subscribe` callback in which `inContact` changed; ARCH §4) and a local commit
 * (`docStore.subscribeCommitted` with `local: true`; B2). Remote commits from a pull are not editor input.
 */

export interface EditorActivityDeps {
  readonly clock: Pick<Clock, 'now'>;
  readonly scheduler: Pick<Scheduler, 'inContact' | 'subscribe'>;
  readonly docStore: Pick<DocStore, 'subscribeCommitted'>;
  readonly session: Pick<AppSession, 'currentNotebookId'>;
}

export interface EditorActivity {
  /** `SyncEngineDeps.editorActivity`: wall-clock ms of the latest signal, or `null` with no notebook open. */
  readonly read: () => number | null;
  readonly dispose: () => void;
}

export function createEditorActivity(deps: EditorActivityDeps): EditorActivity {
  let last: number | null = null;
  let inContact = deps.scheduler.inContact;
  const mark = (): void => {
    last = deps.clock.now();
  };
  const unsubscribeScheduler = deps.scheduler.subscribe(() => {
    const next = deps.scheduler.inContact;
    if (next !== inContact) {
      inContact = next;
      mark();
    }
  });
  const unsubscribeCommitted = deps.docStore.subscribeCommitted((event) => {
    if (event.local) {
      mark();
    }
  });
  return {
    read: () => (deps.session.currentNotebookId === null ? null : last),
    dispose: () => {
      unsubscribeScheduler();
      unsubscribeCommitted();
    },
  };
}
