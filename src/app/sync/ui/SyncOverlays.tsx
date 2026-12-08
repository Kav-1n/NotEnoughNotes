import { useEffect, type JSX } from 'react';
import { Popover } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { closeSyncPopover, useSyncOverlays } from '../overlays';
import { useSyncView } from '../store';
import { AccountMergeDialog } from './AccountMergeDialog';
import { DriveConnectSheet } from './DriveConnectSheet';
import { SignOutConfirm } from './SignOutConfirm';
import { SyncPanel } from './SyncPanel';

/**
 * The one `app.overlay` fill (B11w Deliverable 6): the sync popover (a sheet at compact width), DriveConnectSheet,
 * S15 and S7. Surfaces only ask `overlays.ts` to open them, so closing the More menu or collapsing the Library sidebar
 * never takes an open dialog with it. Renders nothing with no client id.
 */
export function SyncOverlays(): JSX.Element | null {
  const controls = useSyncView((view) => view.controls);
  const off = useSyncView((view) => view.state === 'off');
  const popover = useSyncOverlays((overlays) => overlays.popover);
  const popoverOpen = popover !== null && controls !== null && !off;

  useEffect(() => {
    if (popover !== null && !popoverOpen) {
      closeSyncPopover();
    }
  }, [popover, popoverOpen]);

  if (controls === null) {
    return null;
  }
  return (
    <>
      <Popover
        open={popoverOpen}
        onClose={closeSyncPopover}
        title={t('sync.panelTitle')}
        anchorRect={popover?.anchorRect ?? null}
        hand={controls.hand()}
      >
        <SyncPanel controls={controls} onClose={closeSyncPopover} />
      </Popover>
      <DriveConnectSheet />
      <SignOutConfirm />
      <AccountMergeDialog />
    </>
  );
}
