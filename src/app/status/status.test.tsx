import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveRegion, resetLiveRegion } from '@/ui/a11y';
import { resetOverlayStack } from '@/ui/overlays';
import {
  announceSyncTransition,
  ReconnectChip,
  SafetyBanner,
  SaveIndicator,
  SyncStatusIndicator,
} from '@/ui/status';
import {
  getActiveToast,
  resetStatusStore,
  resetToasts,
  showToast,
  StatusHost,
  statusStore,
} from './index';

afterEach(() => {
  cleanup();
  resetStatusStore();
  resetToasts();
  resetOverlayStack();
  resetLiveRegion();
  vi.useRealTimers();
});

describe('src/ui/status & src/app/status', () => {
  it('SaveIndicator distinguishes Saved (on this iPad) from Saving and Error', () => {
    const { rerender } = render(<SaveIndicator state="saved" verbose />);
    expect(screen.getByText('Saved on this iPad')).toBeTruthy();

    rerender(<SaveIndicator state="saving" />);
    expect(screen.getByText('Saving…')).toBeTruthy();

    rerender(<SaveIndicator state="error" />);
    expect(screen.getByText("Can't save")).toBeTruthy();
  });

  it('SyncStatusIndicator renders all 6 ADR-0004 §14 states, omits off, and respects label-in-name', () => {
    const onActivate = vi.fn();
    const { rerender, container } = render(
      <SyncStatusIndicator state="off" presentation="chipFull" onActivate={onActivate} />,
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <SyncStatusIndicator state="synced" presentation="chipShort" onActivate={onActivate} />,
    );
    const syncedBtn = screen.getByRole('button', { name: 'Synced, sync details' });
    expect(syncedBtn.textContent).toBe('Synced');

    rerender(
      <SyncStatusIndicator state="reconnect" presentation="chipShort" onActivate={onActivate} />,
    );
    const recShort = screen.getByRole('button', { name: 'Reconnect, Google Drive' });
    expect(recShort.textContent).toBe('Reconnect');

    rerender(
      <SyncStatusIndicator state="error" presentation="chipShort" onActivate={onActivate} />,
    );
    const errShort = screen.getByRole('button', {
      name: 'Sync issue, sync needs attention, sync details',
    });
    expect(errShort.textContent).toBe('Sync issue');

    rerender(
      <SyncStatusIndicator
        state="offline"
        pendingCount={4}
        presentation="moreRow"
        onActivate={onActivate}
      />,
    );
    expect(screen.getByText('Offline · 4 changes saved on this iPad')).toBeTruthy();

    rerender(<SyncStatusIndicator state="syncing" presentation="icon" onActivate={onActivate} />);
    fireEvent.click(screen.getByRole('button', { name: 'Syncing…, sync details' }));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('announceSyncTransition announces error, reconnect, and offline politely, never syncing', () => {
    render(<LiveRegion />);
    const region = screen.getByRole('status');

    act(() => {
      announceSyncTransition('synced', 'syncing');
    });
    expect(region.textContent).toBe('');

    act(() => {
      announceSyncTransition('syncing', 'offline', 3);
    });
    expect(region.textContent.replaceAll('\u200B', '')).toBe(
      'Offline. 3 changes saved on this iPad.',
    );

    act(() => {
      announceSyncTransition('offline', 'reconnect');
    });
    expect(region.textContent.replaceAll('\u200B', '')).toContain('Reconnect Google Drive');

    act(() => {
      announceSyncTransition('reconnect', 'error');
    });
    expect(region.textContent.replaceAll('\u200B', '')).toContain('Sync needs attention');
  });

  it('statusStore preempts with Can’t save (role=alert, ARCH §9 D7 Export reachable) and queues others in arrival order', () => {
    const onExport = vi.fn();
    const onRetry = vi.fn();
    const onReload = vi.fn();

    statusStore.getState().setHandlers({
      onExportNotebook: onExport,
      onRetrySave: onRetry,
      onReload,
    });

    render(
      <>
        <LiveRegion />
        <StatusHost />
      </>,
    );

    // Arrival order: updateReady first, then anotherTab
    act(() => {
      statusStore.getState().setUpdateReady(true);
      statusStore.getState().setAnotherTab(true);
    });
    expect(statusStore.getState().activeBanner()).toBe('updateReady');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(within(screen.getByTestId('nen-status-host')).getByText('Update ready')).toBeTruthy();

    // Can't save immediately preempts (no second 2s timer) with role="alert" and Export notebook reachable (D7)
    act(() => {
      statusStore.getState().setSave('error');
    });
    expect(statusStore.getState().activeBanner()).toBe('cantSave');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain("Changes aren't saving to this iPad");

    fireEvent.click(screen.getByRole('button', { name: 'Export notebook' }));
    expect(onExport).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    // Clearing save error returns to arrival-order queue (updateReady -> later -> anotherTab)
    act(() => {
      statusStore.getState().setSave('saved');
    });
    expect(within(screen.getByTestId('nen-status-host')).getByText('Update ready')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(statusStore.getState().activeBanner()).toBe('anotherTab');
    expect(
      within(screen.getByTestId('nen-status-host')).getByText(
        'NotEnoughNotes was updated in another tab',
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(onReload).toHaveBeenCalledTimes(1);

    // StorageFullSheet opens modal and takes focus without deleting anything
    act(() => {
      statusStore.getState().setStorageFull(true);
    });
    expect(screen.getByRole('dialog', { name: 'iPad storage is full' })).toBeTruthy();
  });

  it('ReconnectChip and read-only SafetyBanner render with WCAG 2.5.3 names', () => {
    const onReconnect = vi.fn();
    const onExportPdf = vi.fn();
    render(
      <>
        <ReconnectChip onReconnect={onReconnect} />
        <SafetyBanner variant={{ kind: 'readOnly', onExportPdf }} />
      </>,
    );

    const chip = screen.getByRole('button', { name: 'Reconnect Google Drive' });
    fireEvent.click(chip);
    expect(onReconnect).toHaveBeenCalledTimes(1);

    // Read-only never uses role="alert"
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Update NotEnoughNotes to edit this notebook')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }));
    expect(onExportPdf).toHaveBeenCalledTimes(1);
  });

  it('manages syncState on statusStore and FIFO app-wide toasts via showToast() & resetToasts()', () => {
    vi.useFakeTimers();
    const onRestore = vi.fn();

    expect(statusStore.getState().syncState).toBe('off');
    act(() => {
      statusStore.getState().setSyncState('reconnect');
    });
    expect(statusStore.getState().syncState).toBe('reconnect');

    render(
      <>
        <LiveRegion />
        <StatusHost />
      </>,
    );

    let dismissFirst!: () => void;
    act(() => {
      dismissFirst = showToast({
        key: 'sync.movedToTrashToast',
        params: { title: 'Bio 101' },
        tone: 'warning',
        action: { key: 'library.restore', run: onRestore },
      });
      showToast({ key: 'library.restoredToLibrary', tone: 'success' });
    });

    // Only the first toast is visible (FIFO, one ToastPill at a time)
    expect(
      within(screen.getByTestId('nen-toast-pill')).getByText(
        'Bio 101 was moved to Trash on another device',
      ),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('nen-toast-pill')).queryByText(
        'Restored to Library because its folder was deleted',
      ),
    ).toBeNull();

    // Action toast stays >= 8s
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(
      within(screen.getByTestId('nen-toast-pill')).getByText(
        'Bio 101 was moved to Trash on another device',
      ),
    ).toBeTruthy();

    // Dismissing first advances FIFO queue to second toast & announces politely once
    act(() => {
      dismissFirst();
    });
    expect(
      within(screen.getByTestId('nen-toast-pill')).getByText(
        'Restored to Library because its folder was deleted',
      ),
    ).toBeTruthy();
    expect(screen.getByTestId('nen-live-region').textContent.replaceAll('\u200B', '')).toBe(
      'Restored to Library because its folder was deleted',
    );

    act(() => {
      resetToasts();
    });
    expect(screen.queryByTestId('nen-toast-pill')).toBeNull();
  });

  it("F7: Can't save banner renders its Export button only while handlers.onExportNotebook is defined", () => {
    const onExport = vi.fn();

    render(
      <>
        <LiveRegion />
        <StatusHost />
      </>,
    );

    // Without onExportNotebook handler: Can't save alert renders, Export button is omitted
    act(() => {
      statusStore.getState().setSave('error');
    });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export notebook' })).toBeNull();

    // Once B2w sets onExportNotebook: Export button renders and calls handler
    act(() => {
      statusStore.getState().setHandlers({ onExportNotebook: onExport });
    });
    const exportBtn = screen.getByRole('button', { name: 'Export notebook' });
    fireEvent.click(exportBtn);
    expect(onExport).toHaveBeenCalledTimes(1);
  });

  it('showToast uses the shared lookup: an unregistered key with params gives the raw key, never throws (P11)', () => {
    const options = { key: 'nope.notRegistered', params: { title: 'x' } } as never;
    expect(() => showToast(options)).not.toThrow();
    expect(getActiveToast()?.message).toBe('nope.notRegistered');
  });

  it('showToast interpolates a registered key and resolves the action label', () => {
    showToast({
      key: 'sync.movedToTrashToast',
      params: { title: 'Bio 101' },
      action: { key: 'library.restore', run: vi.fn() },
    });
    expect(getActiveToast()?.message).toBe('Bio 101 was moved to Trash on another device');
    expect(getActiveToast()?.action?.label).toBe('Restore');
  });
});
