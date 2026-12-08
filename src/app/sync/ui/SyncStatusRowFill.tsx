import { useRef, type JSX } from 'react';
import { SyncStatusIndicator } from '@/ui/status/SyncStatusIndicator';
import { anchorOf, openSyncPopover } from '../overlays';
import { useSyncView } from '../store';
import styles from './SyncUi.module.css';

/**
 * `editor.more.statusRow` (B11w Deliverable 5): the compact More menu's sync row, U1's `moreRow` presentation. It
 * opens the details (a sheet at compact width) in every state but `off`, so Reconnect, every problem action and
 * Sign out stay one tap away.
 */
export function SyncStatusRowFill(): JSX.Element | null {
  const state = useSyncView((view) => view.state);
  const pendingCount = useSyncView((view) => view.chipPendingCount);
  const controls = useSyncView((view) => view.controls);
  const anchorRef = useRef<HTMLSpanElement>(null);
  if (controls === null || state === 'off') {
    return null;
  }
  return (
    <span ref={anchorRef} className={styles.anchor}>
      <SyncStatusIndicator
        state={state}
        pendingCount={pendingCount}
        presentation="moreRow"
        onActivate={() => {
          openSyncPopover('moreRow', anchorOf(anchorRef.current));
        }}
      />
    </span>
  );
}
