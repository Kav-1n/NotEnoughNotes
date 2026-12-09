import { useCallback, useEffect, useRef, useSyncExternalStore, type JSX } from 'react';
import { NotificationsPortal, ToastPill } from '@/ui/overlays';
import { t } from '@/ui/strings';
import '@/ui/strings/registerEditor';
import {
  backupState,
  cancelBackups,
  dismissBackups,
  subscribeBackup,
  type BackupState,
} from '../backupStore';
import { closeExport, exportRequest, subscribeExportRequest } from '../host';
import { holdEditorInstalls, type InstallsHold } from '../installsHold';
import { exportDeps, type ExportRequestState, type ExportRuntimeDeps } from '../runtime';
import { ExportSheet } from './ExportSheet';
import styles from './ExportSheet.module.css';

/** The progress pill stays until the run ends: its timeout and its Cancel do not hide it. */
const keepOpen = (): void => undefined;

/**
 * The export host UI (B7 items 10 and 11): the export sheet of the open request, which holds the editor installs
 * while it is open, and the PDF backups pill (one row above the app's toast position, like the PDF import pills).
 */
export function ExportHostUi(): JSX.Element {
  const request = useSyncExternalStore(subscribeExportRequest, exportRequest, exportRequest);
  const backup = useSyncExternalStore(subscribeBackup, backupState, backupState);
  const deps = exportDeps();
  return (
    <>
      {request !== null && deps !== null ? (
        <ExportSession key={request.id} request={request} deps={deps} />
      ) : null}
      {backup !== null ? (
        <NotificationsPortal>
          <div className={styles.pills} data-testid="export-host-pills">
            <BackupPill key={backup.id} state={backup} />
          </div>
        </NotificationsPortal>
      ) : null}
    </>
  );
}

function ExportSession({
  request,
  deps,
}: {
  readonly request: ExportRequestState;
  readonly deps: ExportRuntimeDeps;
}): JSX.Element {
  const holdRef = useRef<InstallsHold | null>(null);
  const { loadEditorInstalls } = deps;
  useEffect(() => {
    const hold = holdEditorInstalls(loadEditorInstalls);
    holdRef.current = hold;
    return () => {
      hold.release();
      if (holdRef.current === hold) holdRef.current = null;
    };
  }, [loadEditorInstalls]);
  const installsReady = useCallback(
    (): Promise<void> =>
      holdRef.current?.ready ?? Promise.reject(new Error('The export host is closed.')),
    [],
  );
  const close = useCallback((): void => {
    closeExport(request.id);
  }, [request.id]);
  return (
    <ExportSheet request={request} deps={deps} installsReady={installsReady} onClose={close} />
  );
}

function BackupPill({ state }: { readonly state: BackupState }): JSX.Element {
  if (state.phase === 'running') {
    return (
      <ToastPill
        open
        inline
        className={styles.pill ?? ''}
        icon="file-text"
        message={t('export.backupProgress', { done: state.done, total: state.total })}
        action={{ label: t('common.cancel'), onAction: cancelBackups }}
        durationMs={0}
        onDismiss={keepOpen}
      />
    );
  }
  const complete = state.phase === 'done';
  return (
    <ToastPill
      open
      inline
      className={styles.pill ?? ''}
      tone={complete ? 'success' : 'warning'}
      message={
        complete
          ? t('export.backupDone')
          : t('export.backupPartial', { done: state.exported, total: state.total })
      }
      onDismiss={dismissBackups}
    />
  );
}
