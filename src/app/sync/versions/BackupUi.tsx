import { useId, type JSX } from 'react';
import { Icon } from '@/ui/icons';
import { ProgressIndicator, Sheet } from '@/ui/overlays';
import { Button, ListRow } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { useSyncView } from '../store';
import { progressPercent, runExport, runImport, type BackupOrigin } from './backupJobs';
import {
  backupJob,
  openVersionHistory,
  pickBackupFile,
  useBackupJob,
  type VersionsRuntime,
} from './state';
import { versionsText } from './strings';
import styles from './Versions.module.css';

interface BackupControlsProps {
  readonly runtime: VersionsRuntime;
  readonly origin: BackupOrigin;
}

/** Import and Export; while a job runs (from anywhere), its progress and Cancel instead. */
function BackupControls({ runtime, origin }: BackupControlsProps): JSX.Element {
  const job = useBackupJob();
  if (job !== null) {
    const label = versionsText(
      job.kind === 'export' ? 'settings.backupExporting' : 'settings.backupImporting',
    );
    return (
      <div className={styles.progress} data-backup-progress={job.kind}>
        <ProgressIndicator
          label={label}
          value={progressPercent(job.progress) ?? 0}
          showLabel
          className={styles.progressBar ?? ''}
        />
        <Button
          pill
          data-backup-action="cancel"
          onClick={() => {
            job.cancel();
          }}
        >
          {t('common.cancel')}
        </Button>
      </div>
    );
  }
  return (
    <div className={styles.actions}>
      <Button
        pill
        icon="download"
        data-backup-action="import"
        onClick={() => {
          // The picker opens inside the tap (Safari needs the user gesture); the job starts once a file is picked.
          void runImport(pickBackupFile(runtime.services), { origin });
        }}
      >
        {t('settings.backupImport')}
      </Button>
      <Button
        pill
        icon="upload"
        data-backup-action="export"
        onClick={() => {
          void runExport(origin);
        }}
      >
        {t('settings.backupExport')}
      </Button>
    </div>
  );
}

export interface BackupSheetProps {
  readonly runtime: VersionsRuntime;
  readonly onClose: () => void;
}

/**
 * The backup sheet: the progress of an export started from the sync popover's footer, or of an import started from
 * the Library "+" menu. It closes when the job ends; closing it first cancels the job (nothing is lost: an export saves
 * nothing, and an import keeps only the notebooks it finished).
 */
export function BackupSheet({ runtime, onClose }: BackupSheetProps): JSX.Element {
  return (
    <Sheet
      open
      onClose={() => {
        backupJob.get()?.cancel();
        onClose();
      }}
      title={t('settings.libraryBackupTitle')}
      detent="medium"
    >
      <div className={styles.sheetBody} data-versions-backup="sheet">
        <p className={styles.body}>{t('settings.libraryBackupSub')}</p>
        <BackupControls runtime={runtime} origin="sheet" />
      </div>
    </Sheet>
  );
}

export interface VersionsAndBackupSettingsContentProps {
  readonly runtime: VersionsRuntime;
}

/**
 * Settings → Versions and backup's content (11-settings; B11v Deliverable 4): the Library backup card, and a Version
 * history row while sync is off or unavailable. With sync on, B11w's card shows its own Version history button, so
 * the row is left out and the entry never shows twice.
 */
export function VersionsAndBackupSettingsContent({
  runtime,
}: VersionsAndBackupSettingsContentProps): JSX.Element {
  const titleId = useId();
  const showVersions = useSyncView((view) => view.controls === null || view.state === 'off');
  return (
    <div className={styles.stack} data-versions-backup="">
      <section className={styles.card} aria-labelledby={titleId} data-versions-backup="backup">
        <div className={styles.head}>
          <span className={styles.headIcon}>
            <Icon name="shield-check" size="sm" />
          </span>
          <div className={styles.headText}>
            <h2 id={titleId} className={styles.title}>
              {t('settings.libraryBackupTitle')}
            </h2>
            <p className={styles.body}>{t('settings.libraryBackupSub')}</p>
          </div>
        </div>
        <BackupControls runtime={runtime} origin="card" />
      </section>
      {showVersions ? (
        <div className={styles.list} data-versions-backup="versions">
          <ListRow
            icon="clock"
            title={t('sync.versionsTitle')}
            subtitle={versionsText('sync.versionsSettingsBody')}
            chevron
            onClick={openVersionHistory}
          />
        </div>
      ) : null}
    </div>
  );
}
