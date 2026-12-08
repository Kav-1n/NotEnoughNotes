import { useRef, type JSX } from 'react';
import type { SlotMap } from '@/app/slots';
import { closeTopOverlay, type AnchorRect } from '@/ui/overlays';
import { Button } from '@/ui/primitives';
import { ReconnectChip } from '@/ui/status/ReconnectChip';
import { SyncStatusIndicator } from '@/ui/status/SyncStatusIndicator';
import { t } from '@/ui/strings';
import { anchorOf, openDriveConnect, openSyncPopover, useSyncOverlays } from '../overlays';
import { useSyncView } from '../store';
import styles from './SyncUi.module.css';

/** Marks the header chip or icon, so a row in the drawer can point the popover at it. */
const HEADER_ANCHOR = 'library-header';

/**
 * B9 renders the sidebar row in the pinned sidebar and, below 1024 pt, in its overlay drawer (a modal dialog that
 * stacks above the sheet and popover layers). A row inside the drawer closes it first, as B9's own drawer rows do,
 * and says whether it did.
 */
function closeContainingDrawer(element: Element | null): boolean {
  const drawer = element?.closest('[role="dialog"][aria-modal="true"]') ?? null;
  if (drawer === null) {
    return false;
  }
  closeTopOverlay();
  return true;
}

/** The header control, the one left on screen once the drawer closes; `null` centres the popover. */
function headerAnchor(): AnchorRect | null {
  return anchorOf(document.querySelector(`[data-sync-anchor="${HEADER_ANCHOR}"]`));
}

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
        onClick={(event) => {
          closeContainingDrawer(event.currentTarget);
          openDriveConnect();
        }}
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
    <span
      ref={anchorRef}
      className={styles.anchor}
      data-sync-anchor={presentation === 'sidebarRow' ? undefined : HEADER_ANCHOR}
    >
      <SyncStatusIndicator
        state={state}
        pendingCount={pendingCount}
        presentation={presentation === 'sidebarRow' ? 'moreRow' : presentation}
        expanded={expanded}
        onActivate={() => {
          const fromDrawer = closeContainingDrawer(anchorRef.current);
          openSyncPopover('library', fromDrawer ? headerAnchor() : anchorOf(anchorRef.current));
        }}
      />
    </span>
  );
}
