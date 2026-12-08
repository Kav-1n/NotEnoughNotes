import type { AuthAccount, AuthProvider, AuthState } from '../auth/types';
import type { FakeDrive } from './fakeDrive';

/**
 * Scriptable `AuthProvider` over a `FakeDrive` account (B11 Deliverable 10). It never navigates;
 * tokens come from `FakeDrive.issueToken`, so revoking or expiring them exercises the engine's
 * 401 → `renewSilently()` → `reconnect` path.
 */
export interface FakeAuth extends AuthProvider {
  setStatus(status: AuthState['status']): void;
  setAccount(account: AuthAccount | null): void;
  /** Result of the next `renewSilently()` calls (default `'renewed'`). */
  setRenewResult(result: 'renewed' | 'navigating' | 'unavailable'): void;
  /** Issue tokens without the `drive.file` scope (→ `sync.missingPermission`). */
  setInsufficientScope(value: boolean): void;
  /** Replace the current token with a fresh one (e.g. after `drive.expireTokens()`). */
  refreshToken(): void;
  readonly calls: { renew: number; signIn: number; signOut: number; token: number };
}

export interface FakeAuthOptions {
  readonly drive: FakeDrive;
  readonly account: AuthAccount | null;
  readonly status?: AuthState['status'];
}

export function createFakeAuth(options: FakeAuthOptions): FakeAuth {
  const { drive } = options;
  let account = options.account;
  let status: AuthState['status'] = options.status ?? (account === null ? 'signedOut' : 'verified');
  let renewResult: 'renewed' | 'navigating' | 'unavailable' = 'renewed';
  let insufficientScope = false;
  let token: string | null = null;
  const listeners = new Set<() => void>();
  const calls = { renew: 0, signIn: 0, signOut: 0, token: 0 };

  const notify = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };
  const issue = (): void => {
    token = account === null ? null : drive.issueToken(account.sub, { insufficientScope });
  };
  if (status === 'verified' || status === 'unverified') {
    issue();
  }

  return {
    kind: 'web-token',
    calls,
    state() {
      return { status, account: status === 'signedOut' ? null : account };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getAccessToken() {
      calls.token++;
      return Promise.resolve(status === 'verified' || status === 'unverified' ? token : null);
    },
    renewSilently() {
      calls.renew++;
      if (renewResult === 'renewed') {
        issue();
      } else if (renewResult === 'unavailable') {
        status = 'reconnect';
        notify();
      }
      return Promise.resolve(renewResult);
    },
    signIn() {
      calls.signIn++;
      status = account === null ? 'signedOut' : 'verified';
      issue();
      notify();
      return Promise.resolve();
    },
    signOut() {
      calls.signOut++;
      status = 'signedOut';
      token = null;
      notify();
      return Promise.resolve();
    },
    setStatus(next) {
      status = next;
      if ((next === 'verified' || next === 'unverified') && token === null) {
        issue();
      }
      notify();
    },
    setAccount(next) {
      account = next;
      issue();
      notify();
    },
    setRenewResult(result) {
      renewResult = result;
    },
    setInsufficientScope(value) {
      insufficientScope = value;
      issue();
    },
    refreshToken() {
      issue();
    },
  };
}
