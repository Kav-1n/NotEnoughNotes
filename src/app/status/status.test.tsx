import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line nen/import-boundaries -- test-only integration check of StatusHost with PdfHostUi and ExportHostUi sharing one Notifications landmark
import { pdfHostStore, resetPdfHostForTests } from '@/features/pdf/hostStore';
// eslint-disable-next-line nen/import-boundaries -- test-only integration check of StatusHost with PdfHostUi and ExportHostUi sharing one Notifications landmark
import { PdfHostUi } from '@/features/pdf/ui/PdfHostUi';
import {
  dismissBackups,
  finishBackupRun,
  resetBackupStoreForTests,
  startBackupRun,
  // eslint-disable-next-line nen/import-boundaries -- test-only integration check of StatusHost with PdfHostUi and ExportHostUi sharing one Notifications landmark
} from '@/features/export/backupStore';
// eslint-disable-next-line nen/import-boundaries -- test-only integration check of StatusHost with PdfHostUi and ExportHostUi sharing one Notifications landmark
import { ExportHostUi } from '@/features/export/ui/ExportHostUi';
import { getLiveRegionSnapshot, LiveRegion, resetLiveRegion } from '@/ui/a11y';
import { resetNotificationsRegion, resetOverlayStack } from '@/ui/overlays';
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
  resetNotificationsRegion();
  resetPdfHostForTests();
  resetBackupStoreForTests();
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

  it('T10a: renders no Notifications landmark while empty, wraps toast and every banner kind in Notifications, and keeps StorageFullSheet outside', () => {
    render(
      <>
        <button type="button">Outside control</button>
        <LiveRegion />
        <StatusHost />
      </>,
    );

    const outsideBtn = screen.getByRole('button', { name: 'Outside control' });
    outsideBtn.focus();
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();

    // Toast sits inside Notifications, announces politely once via LiveRegion, and does not steal focus
    let dismiss!: () => void;
    act(() => {
      dismiss = showToast({ key: 'library.restoredToLibrary', tone: 'success' });
    });
    const toastRegion = screen.getByRole('region', { name: 'Notifications' });
    const toastPill = screen.getByTestId('nen-toast-pill');
    expect(toastRegion.contains(toastPill)).toBe(true);
    expect(toastPill.getAttribute('aria-live')).toBeNull();
    expect(toastPill.getAttribute('role')).toBeNull();
    expect(document.activeElement).toBe(outsideBtn);
    expect(screen.getByTestId('nen-live-region').textContent.replaceAll('\u200B', '')).toBe(
      'Restored to Library because its folder was deleted',
    );

    act(() => {
      dismiss();
    });
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();

    // Each StatusHost banner kind sits inside Notifications, with .host inside <section>
    act(() => {
      statusStore.getState().setSave('error');
    });
    let region = screen.getByRole('region', { name: 'Notifications' });
    expect(region.contains(screen.getByTestId('nen-status-host'))).toBe(true);
    expect(region.contains(screen.getByRole('alert'))).toBe(true);
    act(() => {
      statusStore.getState().setSave('saved');
    });
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();

    act(() => {
      statusStore.getState().setAnotherTab(true);
    });
    region = screen.getByRole('region', { name: 'Notifications' });
    expect(region.contains(screen.getByTestId('nen-status-host'))).toBe(true);
    expect(within(region).getByText('NotEnoughNotes was updated in another tab')).toBeTruthy();
    act(() => {
      statusStore.getState().setAnotherTab(false);
    });

    act(() => {
      statusStore.getState().setStorageAlmostFull({ freeBytes: 50_000_000 });
    });
    region = screen.getByRole('region', { name: 'Notifications' });
    expect(region.contains(screen.getByTestId('nen-status-host'))).toBe(true);
    act(() => {
      statusStore.getState().setStorageAlmostFull(null);
    });

    act(() => {
      statusStore.getState().setUpdateReady(true);
    });
    region = screen.getByRole('region', { name: 'Notifications' });
    expect(region.contains(screen.getByTestId('nen-status-host'))).toBe(true);
    expect(within(region).getByText('Update ready')).toBeTruthy();

    // StorageFullSheet stays outside the Notifications landmark
    act(() => {
      statusStore.getState().setStorageFull(true);
    });
    const sheetDialog = screen.getByRole('dialog', { name: 'iPad storage is full' });
    expect(region.contains(sheetDialog)).toBe(false);
  });

  it('T10a: StatusHost, PdfHostUi, and ExportHostUi share one Notifications landmark, preserve DOM order, and keep focus across arrivals', () => {
    const { container } = render(
      <>
        <LiveRegion />
        <StatusHost />
        <PdfHostUi />
        <ExportHostUi />
      </>,
    );

    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();

    // Start a PDF import pill first (while StatusHost is idle) and focus its Cancel button
    let progress!: ReturnType<typeof pdfHostStore.startProgress>;
    act(() => {
      progress = pdfHostStore.startProgress(4, vi.fn());
    });
    expect(screen.getAllByRole('region', { name: 'Notifications' })).toHaveLength(1);
    const pdfCancel = within(screen.getByTestId('pdf-host-pills')).getByRole('button', {
      name: 'Cancel',
    });
    pdfCancel.focus();
    expect(document.activeElement).toBe(pdfCancel);

    // Bring up StatusHost banner + StatusHost toast + ExportHostUi backup pill simultaneously
    let dismissToastFn!: () => void;
    act(() => {
      statusStore.getState().setUpdateReady(true);
      dismissToastFn = showToast({ key: 'library.restoredToLibrary', tone: 'success' });
      startBackupRun(2);
    });

    // Exactly ONE Notifications landmark contains all four
    const regions = screen.getAllByRole('region', { name: 'Notifications' });
    expect(regions).toHaveLength(1);
    const region = regions[0];
    if (!region) {
      throw new Error('Expected Notifications region');
    }
    const statusHost = screen.getByTestId('nen-status-host');
    const pdfPills = screen.getByTestId('pdf-host-pills');
    const exportPills = screen.getByTestId('export-host-pills');
    expect(region.contains(statusHost)).toBe(true);
    expect(region.contains(pdfPills)).toBe(true);
    expect(region.contains(exportPills)).toBe(true);
    expect(
      within(region).getByText('Restored to Library because its folder was deleted'),
    ).toBeTruthy();

    // Section wraps .host (never inside .host), with both pill stacks outside .host and following it
    expect(statusHost.className).toContain('host');
    expect(statusHost.parentElement).toBe(region);
    expect(region.parentElement).toBe(container);
    expect(statusHost.contains(pdfPills)).toBe(false);
    expect(statusHost.contains(exportPills)).toBe(false);

    const pdfPos = statusHost.compareDocumentPosition(pdfPills);
    expect(pdfPos & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pdfPos & Node.DOCUMENT_POSITION_CONTAINED_BY).toBe(0);

    const exportPos = statusHost.compareDocumentPosition(exportPills);
    expect(exportPos & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(exportPos & Node.DOCUMENT_POSITION_CONTAINED_BY).toBe(0);

    // Focus stayed on PDF Cancel button across all arrivals (no remount)
    expect(document.activeElement).toBe(pdfCancel);

    // Dismissing banner, toast, and backup pill keeps focus on PDF Cancel button
    act(() => {
      statusStore.getState().setUpdateReady(false);
      dismissToastFn();
      finishBackupRun('done');
    });
    expect(document.activeElement).toBe(pdfCancel);

    // Clearing remaining notifications removes the Notifications landmark completely
    act(() => {
      progress.end();
      dismissBackups();
    });
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
  });

  it('T10a: StatusHost banner and toast never remount and each message announces exactly once as pills come and go', () => {
    render(
      <>
        <LiveRegion />
        <StatusHost />
        <PdfHostUi />
        <ExportHostUi />
      </>,
    );

    const seq0 = getLiveRegionSnapshot().seq;

    act(() => {
      statusStore.getState().setUpdateReady(true);
    });
    expect(getLiveRegionSnapshot().seq).toBe(seq0 + 1);

    let dismissToastFn!: () => void;
    act(() => {
      dismissToastFn = showToast({ key: 'library.restoredToLibrary', tone: 'success' });
    });
    expect(getLiveRegionSnapshot().seq).toBe(seq0 + 2);

    const toastEl = screen.getByTestId('nen-toast-pill');
    const laterBtn = screen.getByRole('button', { name: 'Later' });
    laterBtn.focus();
    expect(document.activeElement).toBe(laterBtn);

    let progress!: ReturnType<typeof pdfHostStore.startProgress>;
    act(() => {
      progress = pdfHostStore.startProgress(4, vi.fn());
    });
    expect(getLiveRegionSnapshot().seq).toBe(seq0 + 3);
    expect(screen.getAllByTestId('nen-toast-pill')[0]).toBe(toastEl);
    expect(document.activeElement).toBe(laterBtn);

    act(() => {
      startBackupRun(2);
    });
    expect(getLiveRegionSnapshot().seq).toBe(seq0 + 4);
    expect(screen.getAllByTestId('nen-toast-pill')[0]).toBe(toastEl);
    expect(document.activeElement).toBe(laterBtn);

    act(() => {
      finishBackupRun('done');
    });
    expect(getLiveRegionSnapshot().seq).toBe(seq0 + 5);
    expect(screen.getAllByTestId('nen-toast-pill')[0]).toBe(toastEl);
    expect(document.activeElement).toBe(laterBtn);

    act(() => {
      progress.end();
      dismissBackups();
    });
    expect(getLiveRegionSnapshot().seq).toBe(seq0 + 5);
    expect(screen.getByTestId('nen-toast-pill')).toBe(toastEl);
    expect(document.activeElement).toBe(laterBtn);

    act(() => {
      statusStore.getState().setUpdateReady(false);
      dismissToastFn();
    });
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
  });

  it('[APP-1] publishes ceiled --nen-status-height via ResizeObserver on mount, updates on resize, and removes on unmount', () => {
    const origResizeObserver = globalThis.ResizeObserver;
    let observedEl: Element | null = null;
    let observerCb: ResizeObserverCallback | null = null;
    const disconnectSpy = vi.fn();

    class StubResizeObserver implements ResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        observerCb = cb;
      }
      observe(target: Element): void {
        observedEl = target;
      }
      unobserve(): void {
        // no-op
      }
      disconnect(): void {
        disconnectSpy();
      }
    }

    globalThis.ResizeObserver = StubResizeObserver;
    let nextRafId = 1;
    const pendingRafs = new Map<number, FrameRequestCallback>();
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId;
      nextRafId += 1;
      pendingRafs.set(id, cb);
      return id;
    });
    const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      pendingRafs.delete(id);
    });
    const flushRafs = (): void => {
      const cbs = Array.from(pendingRafs.values());
      pendingRafs.clear();
      for (const cb of cbs) cb(0);
    };
    const getBcrSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      width: 400,
      height: 61.2,
      top: 0,
      right: 400,
      bottom: 61.2,
      left: 0,
      toJSON: () => ({}),
    });

    try {
      const { unmount } = render(
        <>
          <LiveRegion />
          <StatusHost />
        </>,
      );

      expect(document.documentElement.style.getPropertyValue('--nen-status-height')).toBe('');

      act(() => {
        statusStore.getState().setUpdateReady(true);
      });

      const host = screen.getByTestId('nen-status-host');
      expect(observedEl).toBe(host);
      expect(document.documentElement.style.getPropertyValue('--nen-status-height')).toBe('62px');

      act(() => {
        observerCb?.(
          [
            {
              target: host,
              borderBoxSize: [{ blockSize: 129.4, inlineSize: 320 }],
            } as unknown as ResizeObserverEntry,
          ],
          {} as ResizeObserver,
        );
        flushRafs();
      });
      expect(document.documentElement.style.getPropertyValue('--nen-status-height')).toBe('130px');

      // Queue a resize rAF and unmount before it fires; cleanup must cancel it so no late write lands.
      act(() => {
        observerCb?.(
          [
            {
              target: host,
              borderBoxSize: [{ blockSize: 199.1, inlineSize: 320 }],
            } as unknown as ResizeObserverEntry,
          ],
          {} as ResizeObserver,
        );
      });
      expect(pendingRafs.size).toBe(1);

      unmount();
      expect(disconnectSpy).toHaveBeenCalledTimes(1);
      expect(cafSpy).toHaveBeenCalledTimes(1);
      expect(pendingRafs.size).toBe(0);
      flushRafs();
      expect(document.documentElement.style.getPropertyValue('--nen-status-height')).toBe('');
    } finally {
      rafSpy.mockRestore();
      cafSpy.mockRestore();
      getBcrSpy.mockRestore();
      globalThis.ResizeObserver = origResizeObserver;
      document.documentElement.style.removeProperty('--nen-status-height');
    }
  });

  it('[APP-1] re-measures --nen-status-height synchronously when the banner variant switches with rAF held', () => {
    const origResizeObserver = globalThis.ResizeObserver;
    const pendingRafs = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    let measuredHeight = 61.2;

    globalThis.ResizeObserver = class MockResizeObserver {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    };

    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId++;
      pendingRafs.set(id, cb);
      return id;
    });
    const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      pendingRafs.delete(id);
    });
    const getBcrSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => ({
        x: 0,
        y: 0,
        width: 400,
        height: measuredHeight,
        top: 0,
        right: 400,
        bottom: measuredHeight,
        left: 0,
        toJSON: () => ({}),
      }));

    try {
      const { unmount } = render(
        <>
          <LiveRegion />
          <StatusHost />
        </>,
      );

      act(() => {
        statusStore.getState().setUpdateReady(true);
      });
      expect(document.documentElement.style.getPropertyValue('--nen-status-height')).toBe('62px');

      // Switch banner kind (updateReady -> cantSave) while rAF is held and no RO callback fires:
      // the variantKind layout effect must commit the new height in the same frame.
      measuredHeight = 148.3;
      act(() => {
        statusStore.getState().setSave('error');
      });
      expect(document.documentElement.style.getPropertyValue('--nen-status-height')).toBe('149px');
      expect(pendingRafs.size).toBe(0);

      unmount();
    } finally {
      rafSpy.mockRestore();
      cafSpy.mockRestore();
      getBcrSpy.mockRestore();
      globalThis.ResizeObserver = origResizeObserver;
      document.documentElement.style.removeProperty('--nen-status-height');
    }
  });
});
