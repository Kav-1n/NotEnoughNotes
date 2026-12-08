import type { JSX } from 'react';
import { Button } from '@/ui/primitives';
import { backupExportEntry, useSyncExtension } from '../extensions';
import type { SyncControls } from '../store';
import { versionsText } from './strings';

export interface BackupExportFooterButtonProps {
  readonly controls: SyncControls;
  /** Closes the popover first, as Version history does. */
  readonly onClose: () => void;
}

/**
 * The sync popover footer's Export backup (coordinator ruling, B11v Deliverable 4): one pill next to Version history,
 * shown only while B11v has registered its entry. The export's progress shows in the backup sheet.
 */
export function BackupExportFooterButton({
  controls,
  onClose,
}: BackupExportFooterButtonProps): JSX.Element | null {
  const entry = useSyncExtension(backupExportEntry);
  if (entry === null) {
    return null;
  }
  return (
    <Button
      pill
      data-sync-action="backupExport"
      onClick={() => {
        onClose();
        void controls.run('backupExport', entry);
      }}
    >
      {versionsText('sync.exportBackup')}
    </Button>
  );
}
