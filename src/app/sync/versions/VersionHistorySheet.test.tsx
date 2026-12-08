import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '@/app/services';
import { getActiveToast, getToastQueueLength, resetToasts } from '@/app/status';
import { listLocalVersions, type LocalVersionSummary } from '@/storage/versions';
import {
  restoreVersionAsCopy,
  type DriveVersionEntry,
  type DriveVersionsReader,
  type LocalVersionsManager,
  type VersionRestoreResult,
} from '@/sync';
import { resetLiveRegion } from '@/ui/a11y';
import { resetOverlayStack } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { INITIAL_SYNC_VIEW, syncViewStore, type SyncControls, type SyncView } from '../store';
import type { VersionsDrive, VersionsRuntime } from './state';
import { versionsText } from './strings';
import {
  VersionHistorySheet,
  versionDate,
  type VersionHistoryRequest,
} from './VersionHistorySheet';

vi.mock('@/storage/versions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listLocalVersions: vi.fn(),
}));
vi.mock('@/sync', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  restoreVersionAsCopy: vi.fn(),
}));

/**
 * B11v Deliverable 2: the version history sheet lists this iPad's versions and, while sync is on, the notebook's
 * Drive versions; each row restores its version as a new notebook and the toast opens it. The data paths are mocked
 * here (they have their own tests); this file covers what the sheet shows and does.
 */

const AT = Date.UTC(2026, 11, 6, 15, 40);
const NOTEBOOKS = [
  { id: 'nb-mech', title: 'Mechanics' },
  { id: 'nb-alg', title: 'Algebra' },
];

const listLocal = vi.mocked(listLocalVersions);
const restore = vi.mocked(restoreVersionAsCopy);
/** The local versions manager's pin (retention keeps the listed rows) and the unpin each call returns. */
const unpins: ReturnType<typeof vi.fn<() => void>>[] = [];
const pin = vi.fn<LocalVersionsManager['pin']>(() => {
  const unpin = vi.fn<() => void>();
  unpins.push(unpin);
  return unpin;
});

afterEach(() => {
  cleanup();
  pin.mockClear();
  unpins.length = 0;
  resetOverlayStack();
  resetLiveRegion();
  resetToasts();
  syncViewStore.setState(INITIAL_SYNC_VIEW, true);
  window.location.hash = '';
});

function summary(notebookId: string, versionId: string, createdAt: number): LocalVersionSummary {
  return {
    notebookId,
    versionId,
    createdAt,
    deviceId: 'dev-1',
    deviceName: 'iPad',
    title: 'Mechanics',
    bytes: 100,
    docCount: 2,
    blobs: [],
    editedAt: null,
  };
}

function driveEntry(notebookId: string, fileId: string, createdAt: number): DriveVersionEntry {
  return {
    fileId,
    manifest: {
      versionId: `ver-${fileId}`,
      notebookId,
      title: 'Mechanics',
      createdAt,
      deviceId: 'dev-2',
      deviceName: 'Mac',
      snapshots: {},
      blobs: [],
    },
  };
}

function runtime(
  drive: VersionsDrive | null = null,
  notebooks: readonly { id: string; title: string }[] = NOTEBOOKS,
): VersionsRuntime {
  const services = {
    store: { name: 'store' },
    docStore: { name: 'docStore' },
    blobStore: { name: 'blobStore' },
    model: { name: 'model' },
    scheduler: { name: 'scheduler' },
    library: {
      accessor: {
        notebooks: {
          list: () => notebooks.map((notebook) => ({ ...notebook })),
          get: (id: string) => notebooks.find((notebook) => notebook.id === id) ?? null,
        },
      },
    },
  } as unknown as AppServices;
  return {
    services,
    appVersion: '1.0.0',
    local: { pin } as unknown as LocalVersionsManager,
    drive,
  };
}

function fakeDrive(list: DriveVersionsReader['list']): VersionsDrive & {
  readonly list: ReturnType<typeof vi.fn<DriveVersionsReader['list']>>;
} {
  const listFn = vi.fn(list);
  return {
    list: listFn,
    reader: {
      list: listFn,
      loadStates: () => Promise.reject(new Error('not used')),
    },
    fetchBlob: () => Promise.resolve(true),
  };
}

function setSync(state: SyncView['state'] | 'unavailable'): void {
  syncViewStore.setState(
    {
      ...INITIAL_SYNC_VIEW,
      state: state === 'unavailable' ? 'off' : state,
      controls: state === 'unavailable' ? null : ({} as SyncControls),
    },
    true,
  );
}

const EDITOR: VersionHistoryRequest = { kind: 'history', notebookId: 'nb-mech', selector: false };

function renderSheet(
  options: {
    readonly runtime?: VersionsRuntime;
    readonly request?: VersionHistoryRequest;
  } = {},
): { readonly onClose: ReturnType<typeof vi.fn>; readonly unmount: () => void } {
  const onClose = vi.fn();
  const { unmount } = render(
    <VersionHistorySheet
      runtime={options.runtime ?? runtime()}
      request={options.request ?? EDITOR}
      onClose={onClose}
    />,
  );
  return { onClose, unmount };
}

function section(kind: 'local' | 'drive'): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-versions-section="${kind}"]`);
}

async function rows(kind: 'local' | 'drive', count: number): Promise<HTMLElement[]> {
  return waitFor(() => {
    const found = [...(section(kind)?.querySelectorAll<HTMLElement>('[data-version-row]') ?? [])];
    expect(found).toHaveLength(count);
    return found;
  });
}

function restoreButton(row: HTMLElement): HTMLButtonElement {
  return within(row).getByRole('button', { name: t('sync.restoreAsCopy') });
}

function restoreCall(): Parameters<typeof restoreVersionAsCopy> {
  const call = restore.mock.calls[0];
  if (call === undefined) {
    throw new Error('restoreVersionAsCopy was not called');
  }
  return call;
}

function restored(notebookId: string, title: string): VersionRestoreResult {
  return { notebookId, title, pageIds: [] };
}

describe('VersionHistorySheet', () => {
  it("lists this iPad's versions of the editor's notebook, with their date and device", async () => {
    listLocal.mockResolvedValue([
      summary('nb-mech', 'v2', AT + 60_000),
      summary('nb-mech', 'v1', AT),
    ]);
    renderSheet();

    expect(screen.getByRole('dialog', { name: t('sync.versionsTitle') })).toBeTruthy();
    expect(screen.getByText('Mechanics')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    const [newest, oldest] = await rows('local', 2);
    expect(newest?.textContent).toContain(versionDate(AT + 60_000));
    expect(oldest?.textContent).toContain(versionDate(AT));
    expect(newest?.textContent).toContain('iPad');
    expect(listLocal).toHaveBeenCalledWith({ name: 'store' }, 'nb-mech');
    // Local-only: no Drive section at all.
    expect(section('drive')).toBeNull();
  });

  it('says when this iPad has no versions yet', async () => {
    listLocal.mockResolvedValue([]);
    renderSheet();
    expect(await screen.findByText(versionsText('sync.versionsLocalEmpty'))).toBeTruthy();
  });

  it('restores a version as a new notebook, closes, and the toast opens the copy', async () => {
    listLocal.mockResolvedValue([summary('nb-mech', 'v1', AT)]);
    restore.mockResolvedValue(restored('nb-copy', 'Mechanics (restored Dec 6)'));
    const { onClose } = renderSheet();
    const [row] = await rows('local', 1);
    if (row === undefined) {
      throw new Error('no row');
    }

    fireEvent.click(restoreButton(row));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    expect(restore).toHaveBeenCalledTimes(1);
    const [restoreDeps, source, signal] = restoreCall();
    expect(source).toEqual({ kind: 'local', notebookId: 'nb-mech', versionId: 'v1' });
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(restoreDeps.fetchBlob).toBeUndefined();
    // V10: "{title} (restored {date})", the date as the row shows it.
    expect(restoreDeps.restoredTitle('Mechanics', AT)).toBe(
      versionsText('sync.restoredNotebookTitle', { title: 'Mechanics', date: versionDate(AT) }),
    );
    expect(restoreDeps.restoredTitle('  ', AT)).toContain(t('library.untitled'));

    const toast = getActiveToast();
    expect(toast?.message).toBe(t('sync.versionRestored', { title: 'Mechanics (restored Dec 6)' }));
    expect(toast?.tone).toBe('success');
    expect(toast?.action?.label).toBe(t('sync.openRestored'));
    act(() => {
      toast?.action?.onAction();
    });
    expect(window.location.hash).toBe('#/n/nb-copy');
  });

  it('keeps the sheet open with a danger toast when a restore fails', async () => {
    listLocal.mockResolvedValue([summary('nb-mech', 'v1', AT)]);
    restore.mockRejectedValue(new Error('corrupt'));
    const { onClose } = renderSheet();
    const [row] = await rows('local', 1);
    if (row === undefined) {
      throw new Error('no row');
    }

    fireEvent.click(restoreButton(row));
    await waitFor(() => {
      expect(getActiveToast()?.message).toBe(t('sync.versionRestoreFailed'));
    });
    expect(getActiveToast()?.tone).toBe('danger');
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(restoreButton(row).disabled).toBe(false);
    });
  });

  it('cancels a running restore when the sheet closes, without a toast', async () => {
    listLocal.mockResolvedValue([summary('nb-mech', 'v1', AT)]);
    let seen: AbortSignal | undefined;
    restore.mockImplementation(
      (_deps, _source, signal) =>
        new Promise((_resolve, reject) => {
          seen = signal;
          signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );
    const { unmount } = renderSheet();
    const [row] = await rows('local', 1);
    if (row === undefined) {
      throw new Error('no row');
    }

    fireEvent.click(restoreButton(row));
    // While it runs, every row waits and the active one says so.
    expect(row.textContent).toContain(versionsText('sync.versionsRestoring'));
    expect(row.querySelector<HTMLButtonElement>('[data-version-action="restore"]')?.disabled).toBe(
      true,
    );
    unmount();
    expect(seen?.aborted).toBe(true);
    await Promise.resolve();
    expect(getToastQueueLength()).toBe(0);
  });

  it('hides On Google Drive while sync is off or unavailable', async () => {
    listLocal.mockResolvedValue([]);
    const drive = fakeDrive(() => Promise.resolve([]));
    setSync('off');
    renderSheet({ runtime: runtime(drive) });
    await screen.findByText(versionsText('sync.versionsLocalEmpty'));
    expect(section('drive')).toBeNull();

    act(() => {
      setSync('unavailable');
    });
    expect(section('drive')).toBeNull();
    expect(drive.list).not.toHaveBeenCalled();
  });

  it('lists Drive versions while sync is on, and explains offline and reconnect', async () => {
    listLocal.mockResolvedValue([]);
    const drive = fakeDrive(() =>
      Promise.resolve([driveEntry('nb-mech', 'f2', AT + 1), driveEntry('nb-mech', 'f1', AT)]),
    );
    setSync('synced');
    renderSheet({ runtime: runtime(drive) });

    const [first] = await rows('drive', 2);
    expect(first?.textContent).toContain('Mac');
    expect(drive.list).toHaveBeenCalledWith('nb-mech', expect.any(AbortSignal));
    expect(
      within(section('drive') ?? document.body).getByRole('heading', { level: 3 }).textContent,
    ).toBe(t('sync.versionsOnDrive'));

    act(() => {
      setSync('offline');
    });
    expect(
      within(section('drive') ?? document.body).getByText(
        versionsText('sync.versionsDriveOffline'),
      ),
    ).toBeTruthy();
    act(() => {
      setSync('reconnect');
    });
    expect(
      within(section('drive') ?? document.body).getByText(
        versionsText('sync.versionsDriveReconnect'),
      ),
    ).toBeTruthy();
  });

  it('restores a Drive version with on-demand blob downloads', async () => {
    listLocal.mockResolvedValue([]);
    const drive = fakeDrive(() => Promise.resolve([driveEntry('nb-mech', 'f1', AT)]));
    restore.mockResolvedValue(restored('nb-copy', 'Mechanics (restored)'));
    setSync('synced');
    const { onClose } = renderSheet({ runtime: runtime(drive) });
    const [row] = await rows('drive', 1);
    if (row === undefined) {
      throw new Error('no row');
    }

    fireEvent.click(restoreButton(row));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    const [deps, source] = restoreCall();
    expect(deps.fetchBlob).toBe(drive.fetchBlob);
    expect(source).toMatchObject({
      kind: 'drive',
      notebookId: 'nb-mech',
      title: 'Mechanics',
      createdAt: AT,
    });
  });

  it('offers Retry when the Drive list fails', async () => {
    listLocal.mockResolvedValue([]);
    const drive = fakeDrive(() => Promise.reject(new Error('network')));
    setSync('synced');
    renderSheet({ runtime: runtime(drive) });

    const retry = await screen.findByRole('button', { name: t('state.retry') });
    expect(screen.getByText(versionsText('sync.versionsDriveError'))).toBeTruthy();
    drive.list.mockResolvedValue([]);
    fireEvent.click(retry);
    expect(await screen.findByText(versionsText('sync.versionsDriveEmpty'))).toBeTruthy();
    expect(drive.list).toHaveBeenCalledTimes(2);
  });

  it('offers a notebook selector outside the editor', async () => {
    listLocal.mockImplementation((_store, notebookId) =>
      Promise.resolve(notebookId === 'nb-mech' ? [summary('nb-mech', 'v1', AT)] : []),
    );
    renderSheet({ request: { kind: 'history', notebookId: null, selector: true } });

    const select = screen.getByRole<HTMLSelectElement>('combobox', {
      name: versionsText('sync.versionsNotebookLabel'),
    });
    // Sorted by title; with no notebook opened in this tab, the first one.
    expect([...select.options].map((option) => option.textContent)).toEqual([
      'Algebra',
      'Mechanics',
    ]);
    expect(select.value).toBe('nb-alg');
    expect(await screen.findByText(versionsText('sync.versionsLocalEmpty'))).toBeTruthy();

    fireEvent.change(select, { target: { value: 'nb-mech' } });
    await rows('local', 1);
    expect(listLocal).toHaveBeenLastCalledWith({ name: 'store' }, 'nb-mech');
  });

  it('pins the rows it lists until it shows another notebook or closes (fix round 1)', async () => {
    listLocal.mockImplementation((_store, notebookId) =>
      Promise.resolve(
        notebookId === 'nb-mech'
          ? [summary('nb-mech', 'v2', AT + 60_000), summary('nb-mech', 'v1', AT)]
          : [summary('nb-alg', 'a1', AT)],
      ),
    );
    const { unmount } = renderSheet({
      request: { kind: 'history', notebookId: 'nb-mech', selector: true },
    });
    await rows('local', 2);
    expect(pin.mock.calls).toEqual([['nb-mech', ['v2', 'v1']]]);

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'nb-alg' } });
    await rows('local', 1);
    expect(pin.mock.calls).toEqual([
      ['nb-mech', ['v2', 'v1']],
      ['nb-alg', ['a1']],
    ]);
    expect(unpins.map((unpin) => unpin.mock.calls.length)).toEqual([1, 0]);

    unmount();
    expect(unpins.map((unpin) => unpin.mock.calls.length)).toEqual([1, 1]);
  });

  it('starts the selector at the last notebook opened in this tab', async () => {
    listLocal.mockResolvedValue([]);
    renderSheet({ request: { kind: 'history', notebookId: 'nb-mech', selector: true } });
    expect(screen.getByRole<HTMLSelectElement>('combobox').value).toBe('nb-mech');
    await screen.findByText(versionsText('sync.versionsLocalEmpty'));
  });

  it('says so when there are no notebooks', () => {
    renderSheet({
      runtime: runtime(null, []),
      request: { kind: 'history', notebookId: null, selector: true },
    });
    expect(screen.getByText(versionsText('sync.versionsNoNotebooks'))).toBeTruthy();
    expect(section('local')).toBeNull();
    expect(listLocal).not.toHaveBeenCalled();
  });
});
