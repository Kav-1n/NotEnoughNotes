import type { JSX } from 'react';
import type { SlotMap } from '@/app/slots';
import type { NotebookProblem } from '@/sync';
import { SafetyBanner } from '@/ui/status/SafetyBanner';
import { t } from '@/ui/strings';
import { useSyncView } from '../store';

const NO_PROBLEMS: readonly NotebookProblem[] = [];

/**
 * `editor.banner` (B11w Deliverable 5): the open notebook's sync problems as U1 SafetyBanner notices (S4).
 * `quarantined` offers Retry now; `notebookUpdateRequired` has no action. `readOnly` is not rendered here: the
 * editor shows its own read-only banner from the notebook's status.
 */
export function SyncBannerFill({ notebookId }: SlotMap['editor.banner']): JSX.Element | null {
  const controls = useSyncView((view) => view.controls);
  const problems = useSyncView((view) => view.status?.problems ?? NO_PROBLEMS);
  if (controls === null) {
    return null;
  }
  const quarantined = problems.some(
    (problem) => problem.notebookId === notebookId && problem.code === 'quarantined',
  );
  const updateRequired = problems.some(
    (problem) => problem.notebookId === notebookId && problem.code === 'notebookUpdateRequired',
  );
  if (!quarantined && !updateRequired) {
    return null;
  }
  const title = controls.notebookTitle(notebookId);
  return (
    <>
      {quarantined ? (
        <SafetyBanner
          variant={{
            kind: 'notice',
            id: 'b11w.quarantined',
            tone: 'danger',
            icon: 'cloud-exclamation-point',
            title: t('sync.quarantinedTitle', { title }),
            body: t('sync.quarantinedBody'),
            actions: [
              {
                label: t('sync.retryNow'),
                onPress: () => {
                  void controls.resolve('retryNow');
                },
              },
            ],
          }}
        />
      ) : null}
      {updateRequired ? (
        <SafetyBanner
          variant={{
            kind: 'notice',
            id: 'b11w.updateRequired',
            tone: 'info',
            icon: 'info',
            title: t('sync.notebookUpdateRequired'),
          }}
        />
      ) : null}
    </>
  );
}
