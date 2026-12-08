import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  pdfBackupExporter,
  registerPdfBackupExporter,
  registerSyncSettingsLink,
  registerVersionHistoryEntry,
  resetSyncExtensions,
  syncSettingsLink,
  versionHistoryEntry,
} from './extensions';
import {
  anchorOf,
  closeDriveConnect,
  closeSignOutConfirm,
  closeSyncPopover,
  openDriveConnect,
  openSignOutConfirm,
  openSyncPopover,
  resetSyncOverlays,
  setMergeAnswered,
  syncOverlayStore,
} from './overlays';

afterEach(() => {
  resetSyncOverlays();
  resetSyncExtensions();
});

describe('sync overlays', () => {
  it('opens and closes the popover with its source and anchor', () => {
    const anchorRect = { left: 1, top: 2, right: 3, bottom: 4, width: 2, height: 2 };
    openSyncPopover('chip', anchorRect);
    expect(syncOverlayStore.getState().popover).toEqual({ source: 'chip', anchorRect });
    closeSyncPopover();
    expect(syncOverlayStore.getState().popover).toBeNull();
  });

  it('opens the connect sheet in place of the popover', () => {
    openSyncPopover('library', null);
    openDriveConnect();
    expect(syncOverlayStore.getState()).toMatchObject({ connectOpen: true, popover: null });
    closeDriveConnect();
    expect(syncOverlayStore.getState().connectOpen).toBe(false);
  });

  it('stacks the sign-out confirmation above the popover', () => {
    openSyncPopover('moreRow', null);
    openSignOutConfirm();
    expect(syncOverlayStore.getState()).toMatchObject({
      signOutOpen: true,
      popover: { source: 'moreRow', anchorRect: null },
    });
    closeSignOutConfirm();
    expect(syncOverlayStore.getState().signOutOpen).toBe(false);
  });

  it('notifies a merge answer only when it changes', () => {
    const listener = vi.fn();
    const unsubscribe = syncOverlayStore.subscribe(listener);
    setMergeAnswered(false);
    expect(listener).not.toHaveBeenCalled();
    setMergeAnswered(true);
    setMergeAnswered(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(syncOverlayStore.getState().mergeAnswered).toBe(true);
    unsubscribe();
  });

  it('resets every overlay', () => {
    openSyncPopover('settings', null);
    openDriveConnect();
    openSignOutConfirm();
    setMergeAnswered(true);
    resetSyncOverlays();
    expect(syncOverlayStore.getState()).toEqual({
      popover: null,
      connectOpen: false,
      signOutOpen: false,
      mergeAnswered: false,
    });
  });

  it('anchors to the first button inside an element and copies its rect', () => {
    expect(anchorOf(null)).toBeNull();
    const rect = { left: 10, top: 20, right: 54, bottom: 64, width: 44, height: 44, x: 10, y: 20 };
    const button = { getBoundingClientRect: () => rect };
    const element = {
      querySelector: (selector: string) => (selector === 'button, a' ? button : null),
      getBoundingClientRect: () => ({ ...rect, left: 0 }),
    } as unknown as Element;
    const anchor = anchorOf(element);
    expect(anchor).toEqual({ left: 10, top: 20, right: 54, bottom: 64, width: 44, height: 44 });
    const bare = {
      querySelector: () => null,
      getBoundingClientRect: () => rect,
    } as unknown as Element;
    expect(anchorOf(bare)?.left).toBe(10);
  });
});

describe('sync extensions', () => {
  it('holds one value per extension and notifies on change', () => {
    const listener = vi.fn();
    const unsubscribe = versionHistoryEntry.subscribe(listener);
    const entry = vi.fn();
    const unregister = registerVersionHistoryEntry(entry);
    expect(versionHistoryEntry.get()).toBe(entry);
    expect(listener).toHaveBeenCalledTimes(1);
    unregister();
    expect(versionHistoryEntry.get()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('never lets a late unregister remove a newer registration', () => {
    const first = vi.fn();
    const second = vi.fn();
    const unregisterFirst = registerPdfBackupExporter(first);
    registerPdfBackupExporter(second);
    unregisterFirst();
    expect(pdfBackupExporter.get()).toBe(second);
  });

  it('resets every extension without notifying', () => {
    const listener = vi.fn();
    registerSyncSettingsLink(vi.fn());
    registerVersionHistoryEntry(vi.fn());
    registerPdfBackupExporter(vi.fn());
    const unsubscribe = syncSettingsLink.subscribe(listener);
    resetSyncExtensions();
    expect(listener).not.toHaveBeenCalled();
    expect([syncSettingsLink.get(), versionHistoryEntry.get(), pdfBackupExporter.get()]).toEqual([
      null,
      null,
      null,
    ]);
    unsubscribe();
  });
});
