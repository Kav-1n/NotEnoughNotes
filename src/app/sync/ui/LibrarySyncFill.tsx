import { useRef, type JSX } from 'react';
import type { SlotMap } from '@/app/slots';
import { Button } from '@/ui/primitives';
import { ReconnectChip, SyncStatusIndicator } from '@/ui/status';
import { t } from '@/ui/strings';
import { anchorOf, openDriveConnect, openSyncPopover, useSyncOverlays } from '../overlays';
import { useSyncView } from '../store';
import styles from './SyncUi.module.css';

/**
 * `library.sync` (B11w Deliverable 5) in B9's three presentations. In `off` only the sidebar row renders: a quiet
 * secondary Turn on sync row (no chip, no status icon) that opens DriveConnectSheet; the toolbar chip and icon render
 * nothing. With no client id nothing renders anywhere, so no sign-in entry shows.
 */
export function LibrarySyncFill({ presentation }: SlotMap['library.sync']): JSX.Element | null {
  const state = useSyncView((view) => view.state);
  const pendingCount = useSyncView((view) => view.chipPendingCount);
  const controls = useSyncView((view) => view.controls);
  const expanded = useSyncOverlays((overlays) => overlays.popover?.source === 'library');
  const anchorRef = useRef<HTMLSpanElement>(null);
  if (controls === null) {
    return null;
  }
  if (state === 'off') {
    return presentation === 'sidebarRow' ? (
      <Button
        className={styles.turnOnRow ?? ''}
        data-sync-action="turnOn"
        onClick={openDriveConnect}
      >
        {t('sync.turnOn')}
      </Button>
    ) : null;
  }
  if (state === 'reconnect' && presentation !== 'sidebarRow') {
    return (
      <ReconnectChip
        presentation={presentation}
        onReconnect={() => {
          void controls.signIn();
        }}
      />
    );
  }
  return (
    <span ref={anchorRef} className={styles.anchor}>
      <SyncStatusIndicator
        state={state}
        pendingCount={pendingCount}
        presentation={presentation === 'sidebarRow' ? 'moreRow' : presentation}
        expanded={expanded}
        onActivate={() => {
          openSyncPopover('library', anchorOf(anchorRef.current));
        }}
      />
    </span>
  );
}
