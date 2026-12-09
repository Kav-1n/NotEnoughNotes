import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  registerRestoreFromDriveHandler,
  restoreFromDriveHandler,
  type LibraryActionContext,
} from '@/app/library/extensions';
import { notebookProblemSource, registerNotebookProblemSource } from '@/app/library/problems';
import { resetSlots, Slot } from '@/app/slots';
import { getActiveToast, resetStatusStore, resetToasts, statusStore } from '@/app/status';
import type { AuthState, SyncStatus } from '@/sync';
import type { AuthProblem, AuthRedirectResult } from '@/sync/auth';
import { createFakeOnline, type FakeOnline } from '@/sync/testing/fakes';
import {
  createFakeUiAuth,
  createFakeUiSync,
  type FakeUiAuth,
  type FakeUiSync,
} from '@/test/syncHandle';
import { getLiveRegionSnapshot, resetLiveRegion } from '@/ui/a11y';
import { OverlayHost, registerOverlay, resetOverlayStack } from '@/ui/overlays';
import { t } from '@/ui/strings';
import {
  registerSyncSettingsLink,
  registerVersionHistoryEntry,
  resetSyncExtensions,
} from '../extensions';
import {
  openDriveConnect,
  openSyncPopover,
  resetSyncOverlays,
  setMergeAnswered,
  syncOverlayStore,
} from '../overlays';
import { INITIAL_SYNC_VIEW, syncViewStore, type SyncControls } from '../store';
import { syncText } from '../strings';
import { BACKED_UP_REFRESH_MS, stateBadge } from '../viewText';
import { installSyncUi, type InstallSyncUiDeps, type SyncLibrarySeams } from './install';

const EMAIL = 'kav1n@example.com';
const VERIFIED: AuthState = { status: 'verified', account: { sub: 'sub-1', email: EMAIL } };
const SIGNED_OUT: AuthState = { status: 'signedOut', account: null };
const RECONNECT: AuthState = { ...VERIFIED, status: 'reconnect' };
const CANDIDATE: AuthState = {
  status: 'unverified',
  account: { sub: 'sub-2', email: 'other@example.com' },
};
const INTERACTIVE_OK: AuthRedirectResult = { handled: true, outcome: 'ok', mode: 'interactive' };
const NOW = Date.UTC(2026, 11, 8, 9, 0, 0);
/** B9's seams, the functions `@/app/library` re-exports (compose takes them from that chunk). */
const LIBRARY: SyncLibrarySeams = {
  registerNotebookProblemSource,
  registerRestoreFromDriveHandler,
};

interface Setup {
  readonly auth?: AuthState;
  readonly authProblem?: AuthProblem | null;
  readonly status?: Partial<SyncStatus>;
  readonly online?: boolean;
  readonly redirectResult?: AuthRedirectResult;
  /** `null`: the library chunk failed to load. */
  readonly library?: SyncLibrarySeams | null;
}

interface Harness {
  readonly auth: FakeUiAuth;
  readonly sync: FakeUiSync;
  readonly online: FakeOnline;
  readonly recorded: string[];
  readonly uninstall: () => void;
  readonly controls: () => SyncControls;
  now: number;
}

const TITLES: Readonly<Record<string, string>> = { 'nb-1': 'Physics', 'nb-blank': '   ' };
const uninstalls: (() => void)[] = [];

/** The three services install reads, as plain fakes (no IndexedDB): the hand, notebook titles and the clock. */
function fakeServices(h: { now: number }): InstallSyncUiDeps['services'] {
  return {
    device: { get: () => 'left' },
    library: {
      accessor: {
        notebooks: {
          get: (notebookId: string) =>
            notebookId in TITLES ? { title: TITLES[notebookId] } : undefined,
        },
      },
    },
    clock: { now: () => h.now },
  } as unknown as InstallSyncUiDeps['services'];
}

function install(setup: Setup = {}): Harness {
  const auth = createFakeUiAuth(setup.auth ?? VERIFIED, setup.authProblem ?? null);
  const sync = createFakeUiSync({
    state: setup.auth?.status === 'signedOut' ? 'off' : 'synced',
    ...setup.status,
  });
  const online = createFakeOnline(setup.online ?? true);
  const recorded: string[] = [];
  const clock = { now: NOW };
  const uninstall = installSyncUi({
    auth,
    sync,
    online,
    services: fakeServices(clock),
    library: setup.library === undefined ? LIBRARY : setup.library,
    record: (code) => recorded.push(code),
    redirectResult: setup.redirectResult,
  });
  uninstalls.push(uninstall);
  const harness: Harness = {
    auth,
    sync,
    online,
    recorded,
    uninstall,
    controls: () => {
      const { controls } = syncViewStore.getState();
      if (controls === null) {
        throw new Error('sync UI is not installed');
      }
      return controls;
    },
    get now() {
      return clock.now;
    },
    set now(value: number) {
      clock.now = value;
    },
  };
  return harness;
}

function Surfaces(): JSX.Element {
  return (
    <>
      <OverlayHost />
      <div data-testid="chip">
        <Slot name="editor.documentPill.sync" presentation="chipFull" />
      </div>
      <div data-testid="more">
        <Slot name="editor.more.statusRow" />
      </div>
      <div data-testid="banner">
        <Slot name="editor.banner" notebookId="nb-1" />
      </div>
      <div data-testid="sidebar">
        <Slot name="library.sync" presentation="sidebarRow" />
      </div>
      <div data-testid="toolbar">
        <Slot name="library.sync" presentation="chipFull" />
      </div>
      <div data-testid="icon">
        <Slot name="library.sync" presentation="icon" />
      </div>
      <Slot name="app.overlay" />
    </>
  );
}

function surface(testId: string): HTMLElement {
  return screen.getByTestId(testId);
}

function popoverDialog(): HTMLElement | null {
  return screen.queryByRole('dialog', { name: t('sync.panelTitle') });
}

function action(root: HTMLElement, id: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(`[data-sync-action="${id}"]`);
  if (element === null) {
    throw new Error(`no ${id} action`);
  }
  return element;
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
  vi.useRealTimers();
});

describe('installSyncUi', () => {
  it('renders no sync surface and no sign-in entry while not installed (no client id)', () => {
    render(<Surfaces />);
    for (const id of ['chip', 'more', 'banner', 'sidebar', 'toolbar', 'icon']) {
      expect(surface(id).innerHTML).toBe('');
    }
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(restoreFromDriveHandler.get()).toBeNull();
    expect(notebookProblemSource.get()).toBeNull();
  });

  it('registers the fills and the problem feed, and uninstalls all of it once', () => {
    const h = install();
    render(<Surfaces />);
    expect(surface('chip').querySelector('[data-sync-presentation="chipFull"]')).not.toBeNull();
    expect(surface('more').querySelector('[data-sync-presentation="moreRow"]')).not.toBeNull();
    expect(notebookProblemSource.get()).not.toBeNull();
    expect(statusStore.getState().syncState).toBe('synced');
    cleanup();
    h.uninstall();
    h.uninstall();
    expect(notebookProblemSource.get()).toBeNull();
    expect(syncViewStore.getState()).toEqual(INITIAL_SYNC_VIEW);
    expect(statusStore.getState().syncState).toBe('off');
    expect(h.auth.listeners()).toBe(0);
    expect(h.sync.listeners()).toBe(0);
    // Registering again after an uninstall never trips the duplicate-fill check.
    expect(() => install()).not.toThrow();
  });

  it('names notebooks for problem rows and passes the hand and the clock', () => {
    const h = install();
    const controls = h.controls();
    expect(controls.notebookTitle('nb-1')).toBe('Physics');
    expect(controls.notebookTitle('nb-blank')).toBe(t('library.untitled'));
    expect(controls.notebookTitle('nb-missing')).toBe(t('library.untitled'));
    expect(controls.notebookTitle('lib')).toBe(t('nav.allNotebooks'));
    expect(controls.notebookTitle('prefs')).toBe(t('nav.settings'));
    expect(controls.hand()).toBe('left');
    expect(controls.now()).toBe(NOW);
  });

  it('offers Restore from Google Drive only while signed out, and it opens the connect sheet', () => {
    const h = install({ auth: SIGNED_OUT });
    const handler = restoreFromDriveHandler.get();
    expect(handler).not.toBeNull();
    void handler?.({} as LibraryActionContext);
    expect(syncOverlayStore.getState().connectOpen).toBe(true);
    act(() => {
      h.auth.set(VERIFIED);
    });
    expect(restoreFromDriveHandler.get()).toBeNull();
    act(() => {
      h.auth.set(SIGNED_OUT);
    });
    expect(restoreFromDriveHandler.get()).not.toBeNull();
    h.uninstall();
    expect(restoreFromDriveHandler.get()).toBeNull();
  });

  it('installs the fills but no B9 feed when the library chunk failed to load', () => {
    const h = install({ library: null });
    render(<Surfaces />);
    expect(surface('chip').querySelector('[data-sync-presentation="chipFull"]')).not.toBeNull();
    expect(notebookProblemSource.get()).toBeNull();
    act(() => {
      h.auth.set(SIGNED_OUT);
    });
    expect(restoreFromDriveHandler.get()).toBeNull();
    h.uninstall();
    expect(syncViewStore.getState()).toEqual(INITIAL_SYNC_VIEW);
  });

  it('forgets an answered merge question once the mismatch ends', () => {
    const h = install({ auth: CANDIDATE, authProblem: 'mismatch' });
    setMergeAnswered(true);
    act(() => {
      h.auth.set(CANDIDATE, 'mismatch');
    });
    expect(syncOverlayStore.getState().mergeAnswered).toBe(true);
    act(() => {
      h.auth.set(VERIFIED);
    });
    expect(syncOverlayStore.getState().mergeAnswered).toBe(false);
  });

  describe('S8 after an interactive sign-in', () => {
    it('opens the missing-permission sheet once verify finds no drive.file', () => {
      const h = install({ auth: SIGNED_OUT, redirectResult: INTERACTIVE_OK });
      render(<Surfaces />);
      // The stored state is still loading: signed out does not end the wait.
      act(() => {
        h.auth.set(CANDIDATE);
      });
      expect(syncOverlayStore.getState().connectOpen).toBe(false);
      act(() => {
        h.auth.set(CANDIDATE, 'missingPermission');
      });
      const sheet = screen.getByRole('dialog', { name: t('sync.missingPermissionHeading') });
      expect(within(sheet).getByText(t('sync.missingPermissionTitle'))).toBeTruthy();
      fireEvent.click(action(sheet, 'tryAgain'));
      expect(h.sync.calls).toEqual(['signIn']);
    });

    it('does not open after verify succeeded first', () => {
      const h = install({ auth: CANDIDATE, redirectResult: INTERACTIVE_OK });
      act(() => {
        h.auth.set(VERIFIED);
      });
      act(() => {
        h.auth.set(CANDIDATE, 'missingPermission');
      });
      expect(syncOverlayStore.getState().connectOpen).toBe(false);
    });

    it('does not open after a silent renewal or without a redirect', () => {
      install({
        auth: CANDIDATE,
        authProblem: 'missingPermission',
        redirectResult: { handled: true, outcome: 'ok', mode: 'silent' },
      });
      expect(syncOverlayStore.getState().connectOpen).toBe(false);
    });
  });
});

describe('sync slot fills', () => {
  it('shows only the quiet Turn on sync row in off, and it opens the connect sheet', () => {
    install({ auth: SIGNED_OUT });
    render(<Surfaces />);
    for (const id of ['chip', 'more', 'banner', 'toolbar', 'icon']) {
      expect(surface(id).innerHTML).toBe('');
    }
    const turnOn = within(surface('sidebar')).getByRole('button', { name: t('sync.turnOn') });
    expect(surface('sidebar').querySelector('[data-sync-state]')).toBeNull();
    fireEvent.click(turnOn);
    expect(screen.getByRole('dialog', { name: t('sync.connectTitle') })).toBeTruthy();
  });

  it('opens the popover from the editor chip and marks it expanded', () => {
    install();
    render(<Surfaces />);
    const chip = within(surface('chip')).getByRole('button');
    expect(chip.getAttribute('data-sync-state')).toBe('synced');
    fireEvent.click(chip);
    expect(syncOverlayStore.getState().popover?.source).toBe('chip');
    expect(popoverDialog()).toBeTruthy();
    expect(within(surface('chip')).getByRole('button').getAttribute('aria-expanded')).toBe('true');
  });

  it('signs in from the Reconnect chips and opens the details from the rows', () => {
    const h = install({ auth: RECONNECT });
    render(<Surfaces />);
    fireEvent.click(within(surface('chip')).getByRole('button', { name: t('sync.reconnect') }));
    fireEvent.click(within(surface('toolbar')).getByRole('button', { name: t('sync.reconnect') }));
    fireEvent.click(within(surface('icon')).getByRole('button', { name: t('sync.reconnect') }));
    expect(h.sync.calls).toEqual(['signIn', 'signIn', 'signIn']);
    fireEvent.click(within(surface('more')).getByRole('button'));
    expect(syncOverlayStore.getState().popover?.source).toBe('moreRow');
    const sidebarRow = within(surface('sidebar')).getByRole('button');
    expect(sidebarRow.getAttribute('data-sync-presentation')).toBe('moreRow');
    fireEvent.click(sidebarRow);
    expect(syncOverlayStore.getState().popover?.source).toBe('library');
  });

  describe("rows in B9's overlay drawer", () => {
    function Drawer(): JSX.Element {
      return (
        <>
          <div data-testid="toolbar">
            <Slot name="library.sync" presentation="chipFull" />
          </div>
          <div data-testid="pinned">
            <Slot name="library.sync" presentation="sidebarRow" />
          </div>
          <div data-testid="drawer" role="dialog" aria-modal="true">
            <Slot name="library.sync" presentation="sidebarRow" />
          </div>
          <Slot name="app.overlay" />
        </>
      );
    }

    function openDrawer(): ReturnType<typeof vi.fn> {
      const close = vi.fn();
      registerOverlay({ id: 'library-drawer', onClose: close, returnFocusTo: null });
      return close;
    }

    it('close the drawer before Turn on sync opens the connect sheet', () => {
      install({ auth: SIGNED_OUT });
      const closeDrawer = openDrawer();
      render(<Drawer />);
      fireEvent.click(within(surface('drawer')).getByRole('button', { name: t('sync.turnOn') }));
      expect(closeDrawer).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('dialog', { name: t('sync.connectTitle') })).toBeTruthy();
    });

    it('close the drawer and point the popover at the header control; the pinned row closes nothing', () => {
      install();
      const closeDrawer = openDrawer();
      render(<Drawer />);
      const header = within(surface('toolbar')).getByRole('button');
      const rect = { left: 600, top: 20, right: 720, bottom: 64, width: 120, height: 44 };
      vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
        ...rect,
        x: rect.left,
        y: rect.top,
        toJSON: () => rect,
      });

      fireEvent.click(within(surface('pinned')).getByRole('button'));
      expect(closeDrawer).not.toHaveBeenCalled();
      expect(syncOverlayStore.getState().popover?.anchorRect).not.toEqual(rect);

      act(() => {
        resetSyncOverlays();
      });
      fireEvent.click(within(surface('drawer')).getByRole('button'));
      expect(closeDrawer).toHaveBeenCalledTimes(1);
      expect(syncOverlayStore.getState().popover).toEqual({ source: 'library', anchorRect: rect });
    });

    it('centre the popover when the header shows the Reconnect chip instead', () => {
      install({ auth: RECONNECT });
      openDrawer();
      render(<Drawer />);
      fireEvent.click(within(surface('drawer')).getByRole('button'));
      expect(syncOverlayStore.getState().popover).toEqual({ source: 'library', anchorRect: null });
    });
  });

  it('keeps the More row in every state but off', () => {
    const h = install({ status: { state: 'error' } });
    render(<Surfaces />);
    expect(within(surface('more')).getByRole('button').getAttribute('data-sync-state')).toBe(
      'error',
    );
    act(() => {
      h.online.setOnline(false);
      h.sync.setStatus({ state: 'offline' });
    });
    expect(within(surface('more')).getByRole('button').getAttribute('data-sync-state')).toBe(
      'offline',
    );
    act(() => {
      h.auth.set(SIGNED_OUT);
    });
    expect(surface('more').innerHTML).toBe('');
  });

  it("shows the open notebook's quarantine and update notices, and retries", () => {
    const h = install({
      status: {
        problems: [
          { notebookId: 'nb-1', code: 'quarantined' },
          { notebookId: 'nb-1', code: 'notebookUpdateRequired' },
          { notebookId: 'nb-2', code: 'quarantined' },
        ],
      },
    });
    render(<Surfaces />);
    const banner = surface('banner');
    const quarantined = banner.querySelector<HTMLElement>('[data-notice-id="b11w.quarantined"]');
    expect(quarantined).not.toBeNull();
    expect(within(banner).getByText(t('sync.quarantinedTitle', { title: 'Physics' }))).toBeTruthy();
    expect(banner.querySelector('[data-notice-id="b11w.updateRequired"]')).not.toBeNull();
    expect(banner.querySelectorAll('[data-notice-id]')).toHaveLength(2);
    fireEvent.click(within(banner).getByRole('button', { name: t('sync.retryNow') }));
    expect(h.sync.calls).toEqual(['resolve:retryNow']);
  });

  it('leaves the read-only banner to the editor', () => {
    install({ status: { problems: [{ notebookId: 'nb-1', code: 'readOnly' }] } });
    render(<Surfaces />);
    expect(surface('banner').innerHTML).toBe('');
  });
});

describe('sync popover', () => {
  function openPopover(): HTMLElement {
    act(() => {
      openSyncPopover('settings', null);
    });
    const dialog = popoverDialog();
    if (dialog === null) {
      throw new Error('popover did not open');
    }
    return dialog;
  }

  it('shows the account, the state, what is saved and when it was backed up', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const h = install({ status: { lastSyncAt: NOW - 5 * 60_000 } });
    render(<Surfaces />);
    const panel = openPopover();
    expect(within(panel).getByText(EMAIL)).toBeTruthy();
    expect(within(panel).getByText(stateBadge('synced', null)?.label ?? '')).toBeTruthy();
    expect(within(panel).getByText(t('sync.savedOnIpad'))).toBeTruthy();
    expect(within(panel).getByText(t('sync.backedUpAt', { time: '5 minutes ago' }))).toBeTruthy();
    // The open panel re-renders every 30 s, so the relative time stays true.
    h.now = NOW + 55 * 60_000;
    act(() => {
      vi.advanceTimersByTime(BACKED_UP_REFRESH_MS);
    });
    expect(within(panel).getByText(t('sync.backedUpAt', { time: '1 hour ago' }))).toBeTruthy();
    fireEvent.click(action(panel, 'syncNow'));
    expect(h.sync.calls).toEqual(['syncNow']);
  });

  it('shows one card per problem and leaves out a second Sync now', () => {
    install({
      status: {
        state: 'error',
        problem: { code: 'sync.failing', actions: ['retryNow'], since: NOW },
        problems: [{ notebookId: 'nb-1', code: 'readOnly' }],
      },
    });
    render(<Surfaces />);
    const panel = openPopover();
    expect(panel.querySelector('[data-sync-problem="engine:sync.failing"]')).not.toBeNull();
    expect(panel.querySelector('[data-sync-problem="notebook:readOnly:nb-1"]')).not.toBeNull();
    expect(panel.querySelectorAll('[data-sync-action="syncNow"]')).toHaveLength(1);
  });

  it('closes itself before a sign-in from a problem card', () => {
    const h = install({ auth: RECONNECT });
    render(<Surfaces />);
    const panel = openPopover();
    expect(panel.querySelector('[data-sync-action="syncNow"]')).toBeNull();
    fireEvent.click(action(panel, 'reconnect'));
    expect(h.sync.calls).toEqual(['signIn']);
    expect(popoverDialog()).toBeNull();
  });

  it("links a full Drive to Google's storage page in a new context", () => {
    install({
      status: {
        state: 'error',
        problem: { code: 'sync.driveFull', actions: ['retryNow'], since: NOW },
      },
    });
    render(<Surfaces />);
    const link = action(openPopover(), 'manageStorage');
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('lists pending work behind a disclosure while offline', () => {
    install({ online: false, status: { state: 'offline', pendingChanges: 2, pendingFiles: 1 } });
    render(<Surfaces />);
    const panel = openPopover();
    const disclosure = within(panel).getByRole('button', { name: t('sync.viewPending') });
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    const list = document.getElementById(disclosure.getAttribute('aria-controls') ?? '');
    expect(list).not.toBeNull();
    expect(list?.hidden).toBe(true);
    fireEvent.click(disclosure);
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
    expect(list?.hidden).toBe(false);
  });

  it('shows version history and the settings link once registered', async () => {
    const versions = vi.fn();
    const settings = vi.fn();
    install();
    registerVersionHistoryEntry(versions);
    registerSyncSettingsLink(settings);
    render(<Surfaces />);
    let panel = openPopover();
    expect(panel.querySelector('[data-sync-action="signOut"]')).toBeNull();
    fireEvent.click(action(panel, 'versions'));
    await waitFor(() => {
      expect(versions).toHaveBeenCalledTimes(1);
    });
    expect(popoverDialog()).toBeNull();
    panel = openPopover();
    fireEvent.click(action(panel, 'syncSettings'));
    await waitFor(() => {
      expect(settings).toHaveBeenCalledTimes(1);
    });
    expect(popoverDialog()).toBeNull();
  });

  it('asks before signing out (S15), then signs out and closes', async () => {
    const h = install();
    render(<Surfaces />);
    fireEvent.click(action(openPopover(), 'signOut'));
    const confirm = screen.getByRole('alertdialog', { name: t('sync.signOutConfirmTitle') });
    fireEvent.click(within(confirm).getByRole('button', { name: t('sync.signOut') }));
    await waitFor(() => {
      expect(getLiveRegionSnapshot().message).toBe(syncText('sync.announceMergeCancelled'));
    });
    expect(h.sync.calls).toEqual(['signOut']);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(popoverDialog()).toBeNull();
  });

  it('closes S15 and the popover when the account signs out elsewhere', () => {
    const h = install();
    render(<Surfaces />);
    fireEvent.click(action(openPopover(), 'signOut'));
    act(() => {
      h.auth.set(SIGNED_OUT);
      h.sync.setStatus({ state: 'off' });
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(syncOverlayStore.getState()).toMatchObject({ popover: null, signOutOpen: false });
  });
});

describe('DriveConnectSheet', () => {
  it('starts sign-in from Connect and closes from Not now', () => {
    const h = install({ auth: SIGNED_OUT });
    render(<Surfaces />);
    act(() => {
      openDriveConnect();
    });
    const sheet = screen.getByRole('dialog', { name: t('sync.connectTitle') });
    expect(within(sheet).getByText(t('sync.connectBulletScopeTitle'))).toBeTruthy();
    fireEvent.click(action(sheet, 'connect'));
    expect(h.sync.calls).toEqual(['signIn']);
    fireEvent.click(within(sheet).getByRole('button', { name: t('sync.connectSkip') }));
    expect(screen.queryByRole('dialog', { name: t('sync.connectTitle') })).toBeNull();
  });

  it('stays put offline and says why', async () => {
    const h = install({ auth: SIGNED_OUT, online: false });
    render(<Surfaces />);
    act(() => {
      openDriveConnect();
    });
    fireEvent.click(action(screen.getByRole('dialog'), 'connect'));
    await waitFor(() => {
      expect(getActiveToast()?.message).toBe(t('sync.signInOffline'));
      expect(h.recorded).toEqual(['app.signInOffline']);
      expect(h.sync.calls).toEqual([]);
    });
  });

  it('closes itself once sign-in no longer applies', () => {
    const h = install({ auth: SIGNED_OUT });
    render(<Surfaces />);
    act(() => {
      openDriveConnect();
    });
    act(() => {
      h.auth.set(VERIFIED);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(syncOverlayStore.getState().connectOpen).toBe(false);
  });
});

describe('AccountMergeDialog (S7)', () => {
  function mergeDialog(): HTMLElement {
    return screen.getByRole('alertdialog', { name: t('sync.accountMergeHeading') });
  }

  it('asks with focus on Cancel and merges on Merge', async () => {
    const h = install({ auth: CANDIDATE, authProblem: 'mismatch' });
    render(<Surfaces />);
    const dialog = mergeDialog();
    expect(
      within(dialog).getByText(t('sync.accountMergeTitle', { email: 'other@example.com' })),
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      within(dialog).getByRole('button', { name: t('common.cancel') }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: t('sync.accountMergeCta') }));
    await waitFor(() => {
      expect(h.sync.calls).toEqual(['resolve:adoptAccount', 'start']);
    });
    expect(h.auth.confirmCalls()).toBe(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(getLiveRegionSnapshot().message).toBe(
      syncText('sync.announceMergeConfirmed', { email: 'other@example.com' }),
    );
  });

  it('signs out on Cancel and asks only once per mismatch', async () => {
    const h = install({ auth: CANDIDATE, authProblem: 'mismatch' });
    render(<Surfaces />);
    fireEvent.click(within(mergeDialog()).getByRole('button', { name: t('common.cancel') }));
    await waitFor(() => {
      expect(getLiveRegionSnapshot().message).toBe(syncText('sync.announceMergeCancelled'));
    });
    expect(h.sync.calls).toEqual(['signOut']);
    act(() => {
      h.auth.set(CANDIDATE, 'mismatch');
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // A later sign-in with another account asks again.
    act(() => {
      h.auth.set(SIGNED_OUT);
    });
    act(() => {
      h.auth.set(CANDIDATE, 'mismatch');
    });
    expect(mergeDialog()).toBeTruthy();
  });

  it('treats Escape as Cancel', async () => {
    const h = install({ auth: CANDIDATE, authProblem: 'mismatch' });
    render(<Surfaces />);
    expect(mergeDialog()).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(h.sync.calls).toEqual(['signOut']);
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
