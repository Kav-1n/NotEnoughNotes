import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '@/app/services';
import { resetSlots } from '@/app/slots';
import { resetStatusStore, resetToasts } from '@/app/status';
import type { AuthState, LocalVersionsManager } from '@/sync';
import { createFakeOnline } from '@/sync/testing/fakes';
import { createFakeUiAuth, createFakeUiSync } from '@/test/syncHandle';
import { resetLiveRegion } from '@/ui/a11y';
import { resetOverlayStack } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { backupExportEntry, resetSyncExtensions } from '../extensions';
import { resetSyncOverlays } from '../overlays';
import { SyncSettingsSection } from '../settings/SyncSettingsSection';
import { INITIAL_SYNC_VIEW, syncViewStore, type SyncControls } from '../store';
import { installSyncUi, type InstallSyncUiDeps } from '../ui/install';
import { BackupSheet } from './BackupUi';
import { BackupExportFooterButton } from './BackupExportFooterButton';
import footerStyles from './BackupExportFooterButton.module.css';
import { runExport, runImport } from './backupJobs';
import {
  backupJob,
  resetVersionsState,
  versionsOverlay,
  versionsRuntime,
  type BackupJob,
  type VersionsRuntime,
} from './state';
import { versionsText } from './strings';
import { VersionsAndBackupSettingsSection } from './VersionsAndBackupSettingsSection';

vi.mock('./backupJobs', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runExport: vi.fn(() => Promise.resolve()),
  runImport: vi.fn(() => Promise.resolve()),
}));

/**
 * B11v Deliverable 4: Settings → Versions and backup (mounted inside B11w's `SyncSettingsSection` in every state), the
 * sync popover footer's Export backup, and the backup sheet. The jobs themselves are covered by backupJobs.test.ts.
 */

const VERIFIED: AuthState = {
  status: 'verified',
  account: { sub: 'sub-1', email: 'k@example.com' },
};
const uninstalls: (() => void)[] = [];

afterEach(() => {
  cleanup();
  while (uninstalls.length > 0) {
    uninstalls.pop()?.();
  }
  resetVersionsState();
  resetSlots();
  resetOverlayStack();
  resetLiveRegion();
  resetToasts();
  resetStatusStore();
  resetSyncExtensions();
  resetSyncOverlays();
  syncViewStore.setState(INITIAL_SYNC_VIEW, true);
});

function installRuntime(): {
  readonly runtime: VersionsRuntime;
  readonly pickFiles: ReturnType<typeof vi.fn>;
} {
  const pickFiles = vi.fn(() => Promise.resolve([] as File[]));
  const services = {
    bridge: { pickFiles },
    session: { currentNotebookId: null, lastNotebookId: 'nb-1' },
  } as unknown as AppServices;
  const runtime: VersionsRuntime = {
    services,
    appVersion: '1.0.0',
    local: {} as LocalVersionsManager,
    drive: null,
  };
  versionsRuntime.set(runtime);
  return { runtime, pickFiles };
}

/** Installs B11w's sync UI (a client id): signed out (sync off) or signed in (sync on). */
function installSync(auth: AuthState): void {
  const services = {
    device: { get: () => 'right' },
    library: { accessor: { notebooks: { get: () => ({ title: 'Physics' }) } } },
    clock: { now: () => Date.UTC(2026, 11, 8, 9) },
  } as unknown as InstallSyncUiDeps['services'];
  uninstalls.push(
    installSyncUi({
      auth: createFakeUiAuth(auth),
      sync: createFakeUiSync({ state: auth.status === 'signedOut' ? 'off' : 'synced' }),
      online: createFakeOnline(true),
      services,
      library: null,
      record: () => undefined,
    }),
  );
}

function backupCard(): Promise<HTMLElement> {
  return waitFor(() => {
    const card = document.querySelector<HTMLElement>('[data-versions-backup="backup"]');
    expect(card).not.toBeNull();
    return card ?? document.body;
  });
}

function versionsRow(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-versions-backup="versions"]');
}

function backupAction(root: HTMLElement, id: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(`[data-backup-action="${id}"]`);
  if (element === null) {
    throw new Error(`no ${id} action`);
  }
  return element;
}

function follows(first: Element, second: Element): boolean {
  return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

describe('VersionsAndBackupSettingsSection', () => {
  it('renders nothing until B11v is installed', () => {
    const { container } = render(<VersionsAndBackupSettingsSection />);
    expect(container.innerHTML).toBe('');
  });

  it('shows the library backup card and version history with no client id', async () => {
    installRuntime();
    render(<SyncSettingsSection />);

    const card = await backupCard();
    expect(document.querySelector('[data-sync-settings]')).toBeNull();
    expect(within(card).getByRole('heading', { level: 2 }).textContent).toBe(
      t('settings.libraryBackupTitle'),
    );
    expect(screen.getByRole('region', { name: t('settings.libraryBackupTitle') })).toBe(card);
    expect(backupAction(card, 'import').textContent).toBe(t('settings.backupImport'));
    expect(backupAction(card, 'export').textContent).toBe(t('settings.backupExport'));

    const row = versionsRow();
    expect(row?.textContent).toContain(t('sync.versionsTitle'));
    expect(row?.textContent).toContain(versionsText('sync.versionsSettingsBody'));
    fireEvent.click(within(row ?? document.body).getByRole('button'));
    // Outside the editor: the last notebook opened in this tab, with a selector.
    expect(versionsOverlay.get()).toEqual({ kind: 'history', notebookId: 'nb-1', selector: true });
  });

  it('follows Turn on sync while sync is off, with version history', async () => {
    installRuntime();
    installSync({ status: 'signedOut', account: null });
    render(<SyncSettingsSection />);

    const card = await backupCard();
    const syncCard = document.querySelector('[data-sync-settings]');
    expect(syncCard?.getAttribute('data-sync-settings')).toBe('off');
    expect(follows(syncCard ?? document.body, card)).toBe(true);
    expect(versionsRow()).not.toBeNull();
  });

  it('leaves version history to the sync card while sync is on, so it never shows twice', async () => {
    installRuntime();
    installSync(VERIFIED);
    render(<SyncSettingsSection />);

    const card = await backupCard();
    const syncCard = document.querySelector('[data-sync-settings]');
    expect(syncCard).not.toBeNull();
    expect(follows(syncCard ?? document.body, card)).toBe(true);
    expect(versionsRow()).toBeNull();
  });

  it('opens the file picker inside the tap, and exports from the card', async () => {
    const { pickFiles } = installRuntime();
    render(<VersionsAndBackupSettingsSection />);
    const card = await backupCard();

    fireEvent.click(backupAction(card, 'import'));
    // Synchronously, in the click: Safari opens a picker only during the user gesture.
    expect(pickFiles).toHaveBeenCalledWith({ accept: ['.nen', '.nenbackup'], multiple: false });
    expect(vi.mocked(runImport)).toHaveBeenCalledWith(expect.any(Promise), { origin: 'card' });

    fireEvent.click(backupAction(card, 'export'));
    expect(vi.mocked(runExport)).toHaveBeenCalledWith('card');
  });

  it("shows a running job's progress and Cancel instead of the buttons", async () => {
    installRuntime();
    const cancel = vi.fn();
    const job: BackupJob = {
      kind: 'export',
      progress: { phase: 'pack', done: 1, total: 2 },
      cancel,
    };
    act(() => {
      backupJob.set(job);
    });
    render(<VersionsAndBackupSettingsSection />);
    const card = await backupCard();

    expect(card.querySelector('[data-backup-progress="export"]')).not.toBeNull();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('55');
    expect(card.querySelector('[data-backup-action="export"]')).toBeNull();
    fireEvent.click(backupAction(card, 'cancel'));
    expect(cancel).toHaveBeenCalledTimes(1);

    act(() => {
      backupJob.set(null);
    });
    expect(backupAction(card, 'export')).toBeTruthy();
  });
});

describe('BackupExportFooterButton', () => {
  function controls(): SyncControls & { readonly run: ReturnType<typeof vi.fn> } {
    return { run: vi.fn(() => Promise.resolve()) } as unknown as SyncControls & {
      readonly run: ReturnType<typeof vi.fn>;
    };
  }

  it('shows only while B11v has registered the export', () => {
    const onClose = vi.fn();
    const sync = controls();
    render(<BackupExportFooterButton controls={sync} onClose={onClose} />);
    expect(document.querySelector('[data-sync-action="backupExport"]')).toBeNull();

    const entry = vi.fn();
    act(() => {
      backupExportEntry.register(entry);
    });
    const button = screen.getByRole('button', { name: versionsText('sync.exportBackup') });
    // A line of its own in the footer row (three pills in one line of the 320 pt popover cut the labels short).
    const footerClass = footerStyles.footerButton ?? '';
    expect(footerClass).not.toBe('');
    expect(button.classList.contains(footerClass)).toBe(true);
    fireEvent.click(button);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(sync.run).toHaveBeenCalledWith('backupExport', entry);
  });

  it('resetSyncExtensions clears the registered export, and the button goes (fix round 1)', () => {
    render(<BackupExportFooterButton controls={controls()} onClose={vi.fn()} />);
    act(() => {
      backupExportEntry.register(vi.fn());
    });
    expect(document.querySelector('[data-sync-action="backupExport"]')).not.toBeNull();
    resetSyncExtensions();
    expect(backupExportEntry.get()).toBeNull();
    cleanup();
    render(<BackupExportFooterButton controls={controls()} onClose={vi.fn()} />);
    expect(document.querySelector('[data-sync-action="backupExport"]')).toBeNull();
  });
});

describe('BackupSheet', () => {
  it('shows the running job, and closing it cancels the job', () => {
    const { runtime } = installRuntime();
    const cancel = vi.fn();
    act(() => {
      backupJob.set({ kind: 'import', progress: null, cancel });
    });
    const onClose = vi.fn();
    render(<BackupSheet runtime={runtime} onClose={onClose} />);

    const dialog = screen.getByRole('dialog', { name: t('settings.libraryBackupTitle') });
    expect(dialog.querySelector('[data-backup-progress="import"]')).not.toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: t('common.close') }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
