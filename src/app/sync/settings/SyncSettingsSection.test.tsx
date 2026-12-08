import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetSlots } from '@/app/slots';
import { resetStatusStore, resetToasts, statusStore } from '@/app/status';
import type { AuthState, SyncStatus } from '@/sync';
import { createFakeOnline } from '@/sync/testing/fakes';
import { createFakeUiAuth, createFakeUiSync, type FakeUiSync } from '@/test/syncHandle';
import { resetLiveRegion } from '@/ui/a11y';
import { resetOverlayStack } from '@/ui/overlays';
import { t } from '@/ui/strings';
import {
  registerPdfBackupExporter,
  registerVersionHistoryEntry,
  resetSyncExtensions,
} from '../extensions';
import { resetSyncOverlays, syncOverlayStore } from '../overlays';
import { INITIAL_SYNC_VIEW, syncViewStore } from '../store';
import { syncText } from '../strings';
import { installSyncUi, type InstallSyncUiDeps } from '../ui/install';
import { stateBadge } from '../viewText';
import { SyncSettingsSection, useSyncAvailable } from './SyncSettingsSection';

const EMAIL = 'kav1n@example.com';
const VERIFIED: AuthState = { status: 'verified', account: { sub: 'sub-1', email: EMAIL } };
const NOW = Date.UTC(2026, 11, 8, 9, 0, 0);

const uninstalls: (() => void)[] = [];

interface Installed {
  readonly sync: FakeUiSync;
  readonly recorded: string[];
}

function install(auth: AuthState = VERIFIED, status: Partial<SyncStatus> = {}): Installed {
  const sync = createFakeUiSync({
    state: auth.status === 'signedOut' ? 'off' : 'synced',
    ...status,
  });
  const recorded: string[] = [];
  const services = {
    device: { get: () => 'right' },
    library: { accessor: { notebooks: { get: () => ({ title: 'Physics' }) } } },
    clock: { now: () => NOW },
  } as unknown as InstallSyncUiDeps['services'];
  uninstalls.push(
    installSyncUi({
      auth: createFakeUiAuth(auth),
      sync,
      online: createFakeOnline(true),
      services,
      library: null,
      record: (code) => recorded.push(code),
    }),
  );
  return { sync, recorded };
}

function section(): HTMLElement {
  const element = document.querySelector<HTMLElement>('[data-sync-settings]');
  if (element === null) {
    throw new Error('no Sync settings section');
  }
  return element;
}

function action(id: string): HTMLElement {
  const element = section().querySelector<HTMLElement>(`[data-sync-action="${id}"]`);
  if (element === null) {
    throw new Error(`no ${id} action`);
  }
  return element;
}

function Availability(): JSX.Element {
  return <p data-testid="available">{String(useSyncAvailable())}</p>;
}

afterEach(() => {
  cleanup();
  while (uninstalls.length > 0) {
    uninstalls.pop()?.();
  }
  resetSlots();
  resetOverlayStack();
  resetLiveRegion();
  resetToasts();
  resetStatusStore();
  resetSyncExtensions();
  resetSyncOverlays();
  syncViewStore.setState(INITIAL_SYNC_VIEW, true);
});

describe('SyncSettingsSection', () => {
  it('renders nothing with no client id, and says sync is unavailable', () => {
    const { container } = render(
      <>
        <SyncSettingsSection />
        <Availability />
      </>,
    );
    expect(container.querySelector('[data-sync-settings]')).toBeNull();
    expect(screen.getByTestId('available').textContent).toBe('false');
    act(() => {
      install();
    });
    expect(screen.getByTestId('available').textContent).toBe('true');
  });

  it('offers Turn on sync while off', () => {
    install({ status: 'signedOut', account: null });
    render(<SyncSettingsSection />);
    expect(section().getAttribute('data-sync-settings')).toBe('off');
    expect(within(section()).getByRole('heading', { level: 2 }).textContent).toBe(t('sync.off'));
    expect(within(section()).getByText(syncText('sync.offBody'))).toBeTruthy();
    fireEvent.click(action('turnOn'));
    expect(syncOverlayStore.getState().connectOpen).toBe(true);
  });

  it('shows the account, the state and what is backed up while signed in', () => {
    const { sync } = install(VERIFIED, { lastSyncAt: NOW - 3 * 60 * 60_000 });
    render(<SyncSettingsSection />);
    const card = section();
    expect(card.getAttribute('data-sync-settings')).toBe('on');
    expect(within(card).getByRole('heading', { level: 2 }).textContent).toBe(t('sync.panelTitle'));
    expect(within(card).getByText(EMAIL)).toBeTruthy();
    expect(within(card).getByText(stateBadge('synced', null)?.label ?? '')).toBeTruthy();
    expect(within(card).getByText(t('sync.savedOnIpad'))).toBeTruthy();
    expect(within(card).getByText(t('sync.backedUpAt', { time: '3 hours ago' }))).toBeTruthy();
    expect(card.querySelector('[data-sync-action="exportPdfBackups"]')).toBeNull();
    expect(card.querySelector('[data-sync-action="versions"]')).toBeNull();
    fireEvent.click(action('syncNow'));
    expect(sync.calls).toEqual(['syncNow']);
    fireEvent.click(action('signOut'));
    expect(syncOverlayStore.getState().signOutOpen).toBe(true);
  });

  it('leaves out the saved line while saving fails', () => {
    install();
    act(() => {
      statusStore.getState().setSave('error');
    });
    render(<SyncSettingsSection />);
    expect(within(section()).queryByText(t('sync.savedOnIpad'))).toBeNull();
  });

  it('shows problems with their actions', () => {
    const { sync } = install(VERIFIED, {
      state: 'error',
      problem: { code: 'sync.driveFull', actions: ['retryNow'], since: NOW },
    });
    render(<SyncSettingsSection />);
    expect(section().querySelector('[data-sync-problem="engine:sync.driveFull"]')).not.toBeNull();
    expect(within(section()).getByText(t('sync.driveFullBadge'))).toBeTruthy();
    // Sync now clears the backoff through retryNow when the problem offers Retry.
    fireEvent.click(action('syncNow'));
    expect(sync.calls).toEqual(['resolve:retryNow']);
  });

  it('runs the PDF backup export and version history while they are registered', async () => {
    const { recorded } = install();
    const versions = vi.fn();
    const exporter = vi.fn(() => Promise.reject(new Error('export failed')));
    render(<SyncSettingsSection />);
    act(() => {
      registerVersionHistoryEntry(versions);
      registerPdfBackupExporter(exporter);
    });
    fireEvent.click(action('versions'));
    fireEvent.click(action('exportPdfBackups'));
    await waitFor(() => {
      expect(recorded).toEqual(['app.action.exportPdfBackupsFailed']);
    });
    expect(versions).toHaveBeenCalledTimes(1);
    expect(exporter).toHaveBeenCalledTimes(1);
  });
});
