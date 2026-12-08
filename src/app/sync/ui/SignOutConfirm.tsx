import { useEffect, type JSX } from 'react';
import { Dialog } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { closeSignOutConfirm, closeSyncPopover, useSyncOverlays } from '../overlays';
import { useSyncView } from '../store';

/**
 * S15 (ia.md S15; B11w Deliverable 6): signing out stops sync; local notebooks and the account binding stay, so
 * signing in again with the same account simply resumes.
 */
export function SignOutConfirm(): JSX.Element | null {
  const open = useSyncOverlays((overlays) => overlays.signOutOpen);
  const controls = useSyncView((view) => view.controls);
  const signedOut = useSyncView((view) => view.auth.status === 'signedOut');
  const eligible = controls !== null && !signedOut;

  useEffect(() => {
    if (open && !eligible) {
      closeSignOutConfirm();
    }
  }, [open, eligible]);

  if (controls === null) {
    return null;
  }
  return (
    <Dialog
      open={open && eligible}
      title={t('sync.signOutConfirmTitle')}
      body={t('sync.signOutConfirmBody')}
      confirmLabel={t('sync.signOut')}
      onConfirm={() => {
        closeSyncPopover();
        void controls.signOut();
      }}
      onClose={closeSignOutConfirm}
    />
  );
}
