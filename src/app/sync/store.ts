import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type {
  AuthState,
  OnlineSource,
  SyncEngine,
  SyncHandle,
  SyncState,
  SyncStatus,
} from '@/sync';
import type { AuthProblem, WebTokenAuth } from '@/sync/auth';
import type { WritingHand } from '@/ui/overlays';
import { announceSyncTransition } from '@/ui/status/SyncStatusIndicator';
import { statusStore } from '../status';

/**
 * The sync view (B11w Deliverable 5; ADR-0004 §14; ia.md §4.1): one module-level store that every sync surface reads
 * (the editor chip, the More row, the Library row, the popover, the dialogs and the Settings section). Step 6 binds
 * it to the sign-in provider, the engine and the online source; with no client id it stays unbound, `controls` stays
 * `null`, and every surface renders nothing, so no sign-in entry shows anywhere.
 *
 * This module holds no runtime import from `@/sync`, so the light `src/app/sync` barrel can export the Settings
 * section without pulling the engine into the chunk that imports it.
 */

/** `SyncHandle.resolve`'s actions (B11 does not export the union by name). */
export type SyncResolveAction = Parameters<SyncHandle['resolve']>[0];

/**
 * What the sync surfaces may do. Every member resolves (never rejects): a failure is recorded as a diagnostic
 * (`app.action.<name>Failed`) and the engine's status shows the outcome.
 */
export interface SyncControls {
  /** The interactive sign-in redirect (Connect, Reconnect, S8 Try again). */
  readonly signIn: () => Promise<void>;
  /** S15: signs out; local notebooks and the account binding stay. */
  readonly signOut: () => Promise<void>;
  /** Sync now; clears the retry backoff first when the current problem offers Retry. */
  readonly syncNow: () => Promise<void>;
  readonly resolve: (action: SyncResolveAction) => Promise<void>;
  /** S7 Merge: confirm the new account, adopt it, start the engine, then announce. */
  readonly confirmMerge: () => Promise<void>;
  /** S7 Cancel (also Escape or the scrim): signs out, so sync stays off and nothing is deleted. */
  readonly cancelMerge: () => Promise<void>;
  /** The writing hand, so popovers open toward the non-writing side. */
  readonly hand: () => WritingHand;
  /** A notebook's title for problem rows ("Untitled" when empty or unknown). */
  readonly notebookTitle: (notebookId: string) => string;
  /** The wall clock in ms, for relative times such as "Backed up 5 minutes ago". */
  readonly now: () => number;
  /**
   * Runs another task's registered entry (B7's PDF backup export, B11v's version history, B13's settings link); a
   * throw or rejection is recorded as `app.action.<name>Failed`, never rethrown.
   */
  readonly run: (name: string, task: () => void | Promise<void>) => Promise<void>;
}

export interface SyncView {
  /** One of the six states; never `synced` until auth is verified and a pull has succeeded. */
  readonly state: SyncState;
  /** The engine's status; `null` while unbound. */
  readonly status: SyncStatus | null;
  readonly auth: AuthState;
  readonly authProblem: AuthProblem | null;
  readonly online: boolean;
  /** The pending count the chips and the offline announcement show (changes waiting to back up). */
  readonly chipPendingCount: number;
  /** `null` while unbound (no client id, no Web Locks, or the sync chunk failed to load). */
  readonly controls: SyncControls | null;
}

const SIGNED_OUT: AuthState = { status: 'signedOut', account: null };

export const INITIAL_SYNC_VIEW: SyncView = {
  state: 'off',
  status: null,
  auth: SIGNED_OUT,
  authProblem: null,
  online: true,
  chipPendingCount: 0,
  controls: null,
};

export const syncViewStore = createStore<SyncView>(() => INITIAL_SYNC_VIEW);

/** The whole view, or one slice of it (select primitives: a new object per call re-renders every time). */
export function useSyncView(): SyncView;
export function useSyncView<T>(selector: (view: SyncView) => T): T;
export function useSyncView<T>(selector?: (view: SyncView) => T): T | SyncView {
  return useStore(syncViewStore, (view): T | SyncView => (selector ? selector(view) : view));
}

/** The bound controls, or `null` with no client id. */
export function useSyncControls(): SyncControls | null {
  return useStore(syncViewStore, (view) => view.controls);
}

export interface DeriveSyncStateInput {
  readonly auth: AuthState;
  readonly authProblem: AuthProblem | null;
  readonly status: SyncStatus | null;
  readonly online: boolean;
}

/**
 * The one state the UI shows (ADR-0004 §14; ia.md §4.1 precedence `error > reconnect > offline > syncing > synced`).
 * - `signedOut` → `off`.
 * - `unverified` (tokens stored, userinfo, `drive.file` or the binding not yet confirmed) → `syncing` online and
 *   `offline` offline, never an engine state. Missing permission is `error` instead: the user must act (S8), and a
 *   spinner would never end. A mismatch stays `syncing` while S7 asks.
 * - `reconnect` → `reconnect`, unless the engine reports `error` (it wins by precedence).
 * - `verified` → the engine's state; while the engine has not started yet, `syncing` or `offline`.
 */
export function deriveSyncState({
  auth,
  authProblem,
  status,
  online,
}: DeriveSyncStateInput): SyncState {
  const waiting: SyncState = online ? 'syncing' : 'offline';
  switch (auth.status) {
    case 'signedOut':
      return 'off';
    case 'unverified':
      return authProblem === 'missingPermission' ? 'error' : waiting;
    case 'reconnect':
      return status?.state === 'error' ? 'error' : 'reconnect';
    case 'verified':
      return status === null || status.state === 'off' ? waiting : status.state;
  }
}

export interface SyncViewSources {
  readonly auth: Pick<WebTokenAuth, 'state' | 'problem' | 'subscribe'>;
  readonly engine: Pick<SyncEngine, 'status' | 'subscribe'>;
  readonly online: OnlineSource;
  readonly controls: SyncControls;
  /** U1's B11w-only statusStore setter (B1b passes `syncState` to EditorChrome for the compact More badge). */
  readonly setSyncState?: (state: SyncState) => void;
  /** U1's polite announcements; the first state after binding is the baseline and never announces. */
  readonly announceTransition?: (prev: SyncState, next: SyncState, pendingCount: number) => void;
}

const defaultSetSyncState = (state: SyncState): void => {
  statusStore.getState().setSyncState(state);
};

/**
 * Binds the view to its sources and returns the unbind, which resets the view and sets statusStore's `syncState`
 * back to `off`. Every source change recomputes the view; a state change goes to statusStore and, after the
 * baseline, to one polite announcement (`offline`, `reconnect` and `error` only; `syncing` never announces).
 */
export function bindSyncView(sources: SyncViewSources): () => void {
  const setSyncState = sources.setSyncState ?? defaultSetSyncState;
  const announceTransition = sources.announceTransition ?? announceSyncTransition;
  let bound = true;
  let baseline = true;
  const recompute = (): void => {
    if (!bound) {
      return;
    }
    const auth = sources.auth.state();
    const authProblem = sources.auth.problem();
    const status = sources.engine.status();
    const online = sources.online.online();
    const state = deriveSyncState({ auth, authProblem, status, online });
    const previous = syncViewStore.getState().state;
    const chipPendingCount = status.pendingChanges;
    syncViewStore.setState(
      { state, status, auth, authProblem, online, chipPendingCount, controls: sources.controls },
      true,
    );
    if (baseline || state !== previous) {
      setSyncState(state);
    }
    if (!baseline && state !== previous) {
      announceTransition(previous, state, chipPendingCount);
    }
    baseline = false;
  };
  const unsubscribes = [
    sources.auth.subscribe(recompute),
    sources.engine.subscribe(recompute),
    sources.online.subscribe(recompute),
  ];
  recompute();
  return () => {
    if (!bound) {
      return;
    }
    bound = false;
    for (const unsubscribe of unsubscribes) {
      unsubscribe();
    }
    syncViewStore.setState(INITIAL_SYNC_VIEW, true);
    setSyncState('off');
  };
}
