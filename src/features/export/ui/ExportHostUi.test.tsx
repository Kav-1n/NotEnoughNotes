// @vitest-environment jsdom
/**
 * The export host UI (B7 items 10 and 11): the sheet of the open request, which holds the editor installs while it is
 * open and remounts with a fresh hold for every request, and the PDF backups pill (progress with Cancel that stays
 * until the run ends, then the outcome until it times out).
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACTION_TOAST_MIN_MS, DEFAULT_TOAST_MS, resetNotificationsRegion } from '@/ui/overlays';
import { t } from '@/ui/strings';
import '@/ui/strings/registerEditor';
import {
  backupState,
  finishBackupRun,
  reportBackup,
  resetBackupStoreForTests,
  startBackupRun,
} from '../backupStore';
import { exportRequest, openExportRequest, resetExportHostForTests } from '../host';
import { resetExportRuntimeForTests, setExportDeps, type ExportRuntimeDeps } from '../runtime';
import { ExportHostUi } from './ExportHostUi';
import type { ExportSheetProps } from './ExportSheet';

interface MountedSheet {
  readonly id: number;
  readonly installsReady: () => Promise<void>;
  readonly onClose: () => void;
}

const sheets = vi.hoisted(() => ({
  mounted: [] as MountedSheet[],
  unmounted: [] as number[],
}));

vi.mock('./ExportSheet', async () => {
  const { useEffect } = await import('react');
  function FakeExportSheet({ request, installsReady, onClose }: ExportSheetProps): JSX.Element {
    useEffect(() => {
      sheets.mounted.push({ id: request.id, installsReady, onClose });
      return () => {
        sheets.unmounted.push(request.id);
      };
    }, [request.id, installsReady, onClose]);
    return (
      <div role="dialog" aria-label={`Export ${request.notebookIds.join(', ')}`}>
        <button type="button" onClick={onClose}>
          Done
        </button>
      </div>
    );
  }
  return { ExportSheet: FakeExportSheet };
});

/** Editor installs that load when the test says so. */
function controlledInstalls(): {
  readonly load: () => Promise<() => void>;
  readonly loads: number;
  finish(index: number, release: () => void): void;
} {
  const pending: ((release: () => void) => void)[] = [];
  return {
    load: () =>
      new Promise((resolve) => {
        pending.push(resolve);
      }),
    get loads() {
      return pending.length;
    },
    finish(index, release) {
      pending[index]?.(release);
    },
  };
}

function depsWith(loadEditorInstalls: () => Promise<() => void>): ExportRuntimeDeps {
  return {
    createWorker: () => {
      throw new Error('the host starts no worker');
    },
    services: () => {
      throw new ReferenceError('no services in these tests');
    },
    loadEditorInstalls,
  };
}

function openFor(notebookId: string): void {
  act(() => {
    openExportRequest({
      notebookIds: [notebookId],
      pageIds: null,
      currentPageId: null,
      source: 'library',
    });
  });
}

function lastSheet(): MountedSheet {
  const sheet = sheets.mounted.at(-1);
  if (sheet === undefined) throw new Error('no sheet mounted');
  return sheet;
}

function pill(): HTMLElement {
  return screen.getByTestId('nen-toast-pill');
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  resetExportHostForTests();
  resetExportRuntimeForTests();
  resetBackupStoreForTests();
  resetNotificationsRegion();
  sheets.mounted.length = 0;
  sheets.unmounted.length = 0;
});

describe('ExportHostUi', () => {
  it('shows nothing until a request arrives with the late dependencies in place', () => {
    const { container } = render(<ExportHostUi />);
    expect(container.innerHTML).toBe('');
    openFor('nb-1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('holds the editor installs while the sheet is open and lets them go when it closes', async () => {
    const installs = controlledInstalls();
    setExportDeps(depsWith(installs.load));
    render(<ExportHostUi />);
    openFor('nb-1');

    expect(screen.getByRole('dialog', { name: 'Export nb-1' })).toBeTruthy();
    expect(installs.loads).toBe(1);
    const sheet = lastSheet();
    let ready = false;
    void sheet.installsReady().then(() => {
      ready = true;
    });
    await Promise.resolve();
    expect(ready).toBe(false);

    const release = vi.fn<() => void>();
    installs.finish(0, release);
    await vi.waitFor(() => {
      expect(ready).toBe(true);
    });
    expect(release).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(exportRequest()).toBeNull();
    expect(release).toHaveBeenCalledTimes(1);
    await expect(sheet.installsReady()).rejects.toThrow('The export host is closed.');
  });

  it('remounts with a fresh hold for a new request, and an old sheet cannot close the new one', async () => {
    const installs = controlledInstalls();
    setExportDeps(depsWith(installs.load));
    render(<ExportHostUi />);
    openFor('nb-1');
    const first = lastSheet();
    openFor('nb-2');

    expect(screen.getByRole('dialog', { name: 'Export nb-2' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Export nb-1' })).toBeNull();
    expect(sheets.unmounted).toEqual([first.id]);
    expect(installs.loads).toBe(2);

    // The first hold ended before its installs loaded: they are let go as soon as they arrive.
    const firstRelease = vi.fn<() => void>();
    installs.finish(0, firstRelease);
    await vi.waitFor(() => {
      expect(firstRelease).toHaveBeenCalledTimes(1);
    });

    act(() => {
      first.onClose();
    });
    expect(screen.getByRole('dialog', { name: 'Export nb-2' })).toBeTruthy();
    expect(exportRequest()?.notebookIds).toEqual(['nb-2']);
  });

  it('keeps the backups pill with Cancel until the run ends, then shows the outcome until it times out', () => {
    vi.useFakeTimers();
    render(<ExportHostUi />);
    const run: { signal: AbortSignal | null } = { signal: null };
    act(() => {
      run.signal = startBackupRun(3);
    });
    expect(screen.getByTestId('export-host-pills')).toBeTruthy();
    const notifications = screen.getByRole('region', { name: 'Notifications' });
    expect(notifications.contains(screen.getByTestId('export-host-pills'))).toBe(true);
    expect(pill().textContent).toContain(t('export.backupProgress', { done: 0, total: 3 }));

    act(() => {
      reportBackup(1, 1);
    });
    expect(pill().textContent).toContain(t('export.backupProgress', { done: 1, total: 3 }));
    act(() => {
      vi.advanceTimersByTime(ACTION_TOAST_MIN_MS + 1000);
    });
    expect(pill().textContent).toContain(t('export.backupProgress', { done: 1, total: 3 }));

    fireEvent.click(screen.getByRole('button', { name: t('common.cancel') }));
    expect(run.signal?.aborted).toBe(true);
    expect(pill().textContent).toContain(t('export.backupProgress', { done: 1, total: 3 }));

    act(() => {
      finishBackupRun('cancelled');
    });
    expect(pill().textContent).toContain(t('export.backupPartial', { done: 1, total: 3 }));
    expect(pill().getAttribute('data-toast-tone')).toBe('warning');
    expect(screen.queryByRole('button', { name: t('common.cancel') })).toBeNull();

    act(() => {
      vi.advanceTimersByTime(DEFAULT_TOAST_MS);
    });
    expect(backupState()).toBeNull();
    expect(screen.queryByTestId('export-host-pills')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();

    act(() => {
      startBackupRun(2);
      reportBackup(2, 2);
      finishBackupRun('done');
    });
    expect(pill().textContent).toContain(t('export.backupDone'));
    expect(pill().getAttribute('data-toast-tone')).toBe('success');
  });
});
