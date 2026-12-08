import { useEffect, useId, useRef, useState, type JSX } from 'react';
import { showToast } from '@/app/status';
import { listLocalVersions, type LocalVersionSummary } from '@/storage/versions';
import {
  restoreVersionAsCopy,
  type DriveVersionEntry,
  type VersionRestoreDeps,
  type VersionRestoreSource,
} from '@/sync';
import { Icon, type IconName } from '@/ui/icons';
import { ProgressIndicator, Sheet } from '@/ui/overlays';
import { Button } from '@/ui/primitives';
import { formatDate, t } from '@/ui/strings';
import { useSyncView } from '../store';
import { openNotebook } from './navigate';
import type { VersionsOverlay, VersionsRuntime } from './state';
import { versionsText } from './strings';
import styles from './Versions.module.css';

/** What `openVersionHistory` asked for. */
export type VersionHistoryRequest = Extract<VersionsOverlay, { readonly kind: 'history' }>;

export interface VersionHistorySheetProps {
  readonly runtime: VersionsRuntime;
  readonly request: VersionHistoryRequest;
  readonly onClose: () => void;
}

const DATE_FORMAT: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
};

/** A version's date as its row and the restored copy's title show it (V10). */
export function versionDate(ms: number): string {
  return formatDate(ms, DATE_FORMAT);
}

interface NotebookOption {
  readonly id: string;
  readonly title: string;
}

function displayTitle(title: string): string {
  return title.trim() === '' ? t('library.untitled') : title;
}

function listNotebooks(runtime: VersionsRuntime): NotebookOption[] {
  return runtime.services.library.accessor.notebooks
    .list()
    .map((entry) => ({ id: entry.id, title: displayTitle(entry.title) }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** The editor's notebook as asked; elsewhere the last notebook opened, else the first one listed. */
function initialNotebook(
  request: VersionHistoryRequest,
  options: readonly NotebookOption[],
): string | null {
  const wanted = request.notebookId;
  if (wanted !== null && (!request.selector || options.some((option) => option.id === wanted))) {
    return wanted;
  }
  return request.selector ? (options[0]?.id ?? null) : null;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

interface VersionRow {
  readonly key: string;
  readonly createdAt: number;
  readonly deviceName: string;
  readonly source: VersionRestoreSource;
}

function localRows(versions: readonly LocalVersionSummary[]): VersionRow[] {
  return versions.map((version) => ({
    key: `local:${version.versionId}`,
    createdAt: version.createdAt,
    deviceName: version.deviceName,
    source: { kind: 'local', notebookId: version.notebookId, versionId: version.versionId },
  }));
}

function driveRows(
  entries: readonly DriveVersionEntry[],
  drive: NonNullable<VersionsRuntime['drive']>,
): VersionRow[] {
  return entries.map(({ fileId, manifest }) => ({
    key: `drive:${fileId}`,
    createdAt: manifest.createdAt,
    deviceName: manifest.deviceName,
    source: {
      kind: 'drive',
      notebookId: manifest.notebookId,
      title: manifest.title,
      createdAt: manifest.createdAt,
      loadStates: (signal) => drive.reader.loadStates(manifest, signal),
    },
  }));
}

/** A result for one notebook (and, for Drive, one attempt); a stale one reads as still loading. */
interface Loaded<T> {
  readonly key: string;
  readonly value: T | 'error';
}

type DriveMode = 'hidden' | 'offline' | 'reconnect' | 'ready';

function Note({
  icon,
  children,
}: {
  readonly icon: IconName;
  readonly children: JSX.Element | string;
}): JSX.Element {
  return (
    <div className={styles.note}>
      <Icon name={icon} size="sm" />
      <span className={styles.noteText}>{children}</span>
    </div>
  );
}

interface RowListProps {
  readonly rows: readonly VersionRow[];
  readonly restoring: string | null;
  readonly onRestore: (row: VersionRow) => void;
}

function VersionRowItem({
  row,
  restoring,
  onRestore,
}: Omit<RowListProps, 'rows'> & { readonly row: VersionRow }): JSX.Element {
  const id = useId();
  const dateId = `${id}-date`;
  const deviceId = `${id}-device`;
  const device = row.deviceName.trim();
  return (
    <li className={styles.row} data-version-row="">
      <span className={styles.rowText}>
        <span id={dateId} className={styles.rowDate}>
          {versionDate(row.createdAt)}
        </span>
        {device === '' ? null : (
          <span id={deviceId} className={styles.rowDevice}>
            {device}
          </span>
        )}
      </span>
      <Button
        pill
        className={styles.rowAction}
        data-version-action="restore"
        aria-describedby={device === '' ? dateId : `${dateId} ${deviceId}`}
        disabled={restoring !== null}
        onClick={() => {
          onRestore(row);
        }}
      >
        {restoring === row.key ? versionsText('sync.versionsRestoring') : t('sync.restoreAsCopy')}
      </Button>
    </li>
  );
}

function RowList({ rows, restoring, onRestore }: RowListProps): JSX.Element {
  return (
    <ul className={styles.list}>
      {rows.map((row) => (
        <VersionRowItem key={row.key} row={row} restoring={restoring} onRestore={onRestore} />
      ))}
    </ul>
  );
}

/**
 * VersionHistorySheet (08-sync-storage §3; B11v Deliverable 2). On this iPad: the local versions, offline. On Google
 * Drive: the notebook's version manifests, listed on demand while sync is on and online (an offline or reconnect
 * note otherwise; hidden while sync is off or unavailable). Each row restores its version as a new notebook; the
 * source is never changed. Opened in the editor it shows that notebook; elsewhere it offers a notebook selector.
 */
export function VersionHistorySheet({
  runtime,
  request,
  onClose,
}: VersionHistorySheetProps): JSX.Element {
  const { services, drive } = runtime;
  const [options] = useState(() => listNotebooks(runtime));
  const [selectedId, setSelectedId] = useState(() => initialNotebook(request, options));
  const [local, setLocal] = useState<Loaded<readonly LocalVersionSummary[]> | null>(null);
  const [driveAttempt, setDriveAttempt] = useState(0);
  const [driveList, setDriveList] = useState<Loaded<readonly DriveVersionEntry[]> | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const restoreRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);
  const selectId = useId();
  const localTitleId = useId();
  const driveTitleId = useId();
  const driveMode = useSyncView((view): DriveMode => {
    if (view.controls === null || view.state === 'off') {
      return 'hidden';
    }
    if (view.state === 'offline') {
      return 'offline';
    }
    return view.state === 'reconnect' ? 'reconnect' : 'ready';
  });
  const driveKey = `${selectedId ?? ''}\n${String(driveAttempt)}`;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Closing the sheet cancels a restore that has not written anything yet.
      restoreRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (selectedId === null) {
      return undefined;
    }
    let live = true;
    const pinned = { unpin: (): void => undefined };
    listLocalVersions(services.store, selectedId).then(
      (value) => {
        if (live) {
          // Retention keeps the listed rows while they show, so a Restore here never meets a pruned row.
          pinned.unpin = runtime.local.pin(
            selectedId,
            value.map((version) => version.versionId),
          );
          setLocal({ key: selectedId, value });
        }
      },
      () => {
        if (live) {
          setLocal({ key: selectedId, value: 'error' });
        }
      },
    );
    return () => {
      live = false;
      pinned.unpin();
    };
  }, [services.store, runtime.local, selectedId]);

  useEffect(() => {
    if (drive === null || driveMode !== 'ready' || selectedId === null) {
      return undefined;
    }
    const controller = new AbortController();
    drive.reader.list(selectedId, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) {
          setDriveList({ key: driveKey, value });
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setDriveList({ key: driveKey, value: 'error' });
        }
      },
    );
    return () => {
      controller.abort();
    };
  }, [drive, driveMode, selectedId, driveKey]);

  const restore = (row: VersionRow): void => {
    if (restoreRef.current !== null) {
      return;
    }
    const controller = new AbortController();
    restoreRef.current = controller;
    setRestoring(row.key);
    const deps: VersionRestoreDeps = {
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      model: services.model,
      scheduler: services.scheduler,
      ...(drive === null ? {} : { fetchBlob: drive.fetchBlob }),
      restoredTitle: (title, createdAt) =>
        versionsText('sync.restoredNotebookTitle', {
          title: displayTitle(title),
          date: versionDate(createdAt),
        }),
    };
    void restoreVersionAsCopy(deps, row.source, controller.signal)
      .then(
        (result) => {
          showToast({
            key: 'sync.versionRestored',
            params: { title: result.title },
            tone: 'success',
            action: {
              key: 'sync.openRestored',
              run: () => {
                openNotebook(result.notebookId);
              },
            },
          });
          if (mountedRef.current) {
            onClose();
          }
        },
        (error: unknown) => {
          if (!isAbortError(error)) {
            showToast({ key: 'sync.versionRestoreFailed', tone: 'danger' });
          }
        },
      )
      .finally(() => {
        if (restoreRef.current === controller) {
          restoreRef.current = null;
        }
        if (mountedRef.current) {
          setRestoring(null);
        }
      });
  };

  let localBody: JSX.Element | null = null;
  if (selectedId !== null && local !== null && local.key === selectedId) {
    if (local.value === 'error') {
      localBody = <Note icon="info">{versionsText('sync.versionsLocalError')}</Note>;
    } else if (local.value.length === 0) {
      localBody = <Note icon="clock">{versionsText('sync.versionsLocalEmpty')}</Note>;
    } else {
      localBody = (
        <RowList rows={localRows(local.value)} restoring={restoring} onRestore={restore} />
      );
    }
  }

  let driveBody: JSX.Element | null = null;
  if (drive !== null && driveMode !== 'hidden' && selectedId !== null) {
    if (driveMode === 'offline') {
      driveBody = <Note icon="cloud-off">{versionsText('sync.versionsDriveOffline')}</Note>;
    } else if (driveMode === 'reconnect') {
      driveBody = <Note icon="info">{versionsText('sync.versionsDriveReconnect')}</Note>;
    } else if (driveList?.key !== driveKey) {
      const loading = versionsText('sync.versionsDriveLoading');
      driveBody = (
        <div className={styles.note}>
          <ProgressIndicator label={loading} />
          <span className={styles.noteText} aria-hidden="true">
            {loading}
          </span>
        </div>
      );
    } else if (driveList.value === 'error') {
      driveBody = (
        <div className={styles.note}>
          <Icon name="cloud-off" size="sm" />
          <span className={styles.noteText}>{versionsText('sync.versionsDriveError')}</span>
          <Button
            pill
            icon="refresh-cw"
            data-version-action="retryDrive"
            onClick={() => {
              setDriveAttempt((attempt) => attempt + 1);
            }}
          >
            {t('state.retry')}
          </Button>
        </div>
      );
    } else if (driveList.value.length === 0) {
      driveBody = <Note icon="cloud-check">{versionsText('sync.versionsDriveEmpty')}</Note>;
    } else {
      driveBody = (
        <RowList
          rows={driveRows(driveList.value, drive)}
          restoring={restoring}
          onRestore={restore}
        />
      );
    }
  }

  const contextTitle =
    selectedId === null
      ? null
      : displayTitle(services.library.accessor.notebooks.get(selectedId)?.title ?? '');

  return (
    <Sheet open onClose={onClose} title={t('sync.versionsTitle')}>
      <div className={styles.sheetBody} data-versions-sheet="">
        {request.selector && options.length > 0 ? (
          <div className={styles.field}>
            <label htmlFor={selectId} className={styles.label}>
              {versionsText('sync.versionsNotebookLabel')}
            </label>
            <div className={styles.selectWrap}>
              <select
                id={selectId}
                className={styles.select}
                value={selectedId ?? ''}
                disabled={restoring !== null}
                onChange={(event) => {
                  setSelectedId(event.target.value);
                }}
              >
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.title}
                  </option>
                ))}
              </select>
              <Icon name="chevron-down" size="sm" className={styles.selectChevron ?? ''} />
            </div>
          </div>
        ) : null}
        {selectedId === null ? (
          <p className={styles.context}>{versionsText('sync.versionsNoNotebooks')}</p>
        ) : null}
        {!request.selector && contextTitle !== null ? (
          <p className={styles.context}>{contextTitle}</p>
        ) : null}

        {selectedId === null ? null : (
          <section
            className={styles.section}
            aria-labelledby={localTitleId}
            data-versions-section="local"
          >
            <h3 id={localTitleId} className={styles.sectionTitle}>
              {t('sync.versionsOnIpad')}
            </h3>
            <p className={styles.hint}>{versionsText('sync.versionsOnIpadHint')}</p>
            {localBody}
          </section>
        )}

        {driveBody === null ? null : (
          <section
            className={styles.section}
            aria-labelledby={driveTitleId}
            data-versions-section="drive"
          >
            <h3 id={driveTitleId} className={styles.sectionTitle}>
              {t('sync.versionsOnDrive')}
            </h3>
            <p className={styles.hint}>{versionsText('sync.versionsOnDriveHint')}</p>
            {driveBody}
          </section>
        )}
      </div>
    </Sheet>
  );
}
