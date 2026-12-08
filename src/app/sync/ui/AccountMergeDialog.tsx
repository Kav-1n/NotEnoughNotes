import { useRef, type JSX } from 'react';
import { Dialog } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { setMergeAnswered, useSyncOverlays } from '../overlays';
import { useSyncView } from '../store';
import styles from './SyncUi.module.css';

/**
 * S7 (ia.md S7; ADR-0004 §10; B11w Deliverable 6): the user signed in with a different Google account than this
 * iPad's notes are bound to. An alertdialog with focus on Cancel; never answered silently or automatically.
 * Merge confirms, adopts and starts sync; Cancel, Escape and the scrim sign out, so sync stays off and nothing is
 * deleted.
 */
export function AccountMergeDialog(): JSX.Element | null {
  const controls = useSyncView((view) => view.controls);
  const mismatch = useSyncView((view) => view.authProblem === 'mismatch');
  const email = useSyncView((view) => view.auth.account?.email ?? '');
  const answered = useSyncOverlays((overlays) => overlays.mergeAnswered);
  // U1's Dialog calls onConfirm then onClose; this tells a confirm's close apart from Cancel.
  const confirmedRef = useRef(false);
  if (controls === null) {
    return null;
  }
  return (
    <Dialog
      open={mismatch && !answered}
      title={t('sync.accountMergeHeading')}
      body={
        <div className={styles.mergeText}>
          <p className={styles.mergeTitle}>{t('sync.accountMergeTitle', { email })}</p>
          <p className={styles.mergeBody}>{t('sync.accountMergeBody')}</p>
        </div>
      }
      confirmLabel={t('sync.accountMergeCta')}
      onConfirm={() => {
        confirmedRef.current = true;
        setMergeAnswered(true);
        void controls.confirmMerge();
      }}
      onClose={() => {
        if (confirmedRef.current) {
          confirmedRef.current = false;
          return;
        }
        setMergeAnswered(true);
        void controls.cancelMerge();
      }}
    />
  );
}
