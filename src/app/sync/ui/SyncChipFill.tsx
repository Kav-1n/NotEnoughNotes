import { useRef, type JSX } from 'react';
import type { SlotMap } from '@/app/slots';
import { ReconnectChip } from '@/ui/status/ReconnectChip';
import { SyncStatusIndicator } from '@/ui/status/SyncStatusIndicator';
import { anchorOf, openSyncPopover, useSyncOverlays } from '../overlays';
import { useSyncView } from '../store';
import styles from './SyncUi.module.css';

/**
 * `editor.documentPill.sync` (B11w Deliverable 5): U1's indicator in the presentation DocumentPill measured; it
 * opens the popover. In `reconnect` U1's ReconnectChip signs in directly (08 §2.3: chips act, details open from
 * rows). Nothing renders in `off` or with no client id.
 */
export function SyncChipFill({
  presentation,
}: SlotMap['editor.documentPill.sync']): JSX.Element | null {
  const state = useSyncView((view) => view.state);
  const pendingCount = useSyncView((view) => view.chipPendingCount);
  const controls = useSyncView((view) => view.controls);
  const expanded = useSyncOverlays((overlays) => overlays.popover?.source === 'chip');
  const anchorRef = useRef<HTMLSpanElement>(null);
  if (controls === null || state === 'off') {
    return null;
  }
  if (state === 'reconnect') {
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
        presentation={presentation}
        expanded={expanded}
        onActivate={() => {
          openSyncPopover('chip', anchorOf(anchorRef.current));
        }}
      />
    </span>
  );
}
