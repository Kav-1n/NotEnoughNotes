import { describe, expect, it, vi } from 'vitest';
import type { AuthState } from '@/sync';
import { createSyncSession } from './session';

const ACCOUNT = { sub: 'sub-1', email: 'a@example.com' };

function setup(initial: AuthState) {
  let state = initial;
  const listeners = new Set<() => void>();
  const captured: (() => void)[] = [];
  const engine = {
    start: vi.fn(),
    stop: vi.fn(() => Promise.resolve()),
  };
  const diagnostics: string[] = [];
  const auth = {
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      captured.push(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const session = createSyncSession({
    auth,
    engine,
    onDiagnostic: (code) => {
      diagnostics.push(code);
    },
  });
  return {
    engine,
    session,
    diagnostics,
    listeners,
    captured,
    set(next: AuthState) {
      state = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

describe('createSyncSession', () => {
  it('starts the engine once when the account is verified', () => {
    const s = setup({ status: 'signedOut', account: null });
    expect(s.engine.start).not.toHaveBeenCalled();
    s.set({ status: 'unverified', account: ACCOUNT });
    expect(s.engine.start).not.toHaveBeenCalled();
    s.set({ status: 'verified', account: ACCOUNT });
    s.set({ status: 'verified', account: ACCOUNT });
    expect(s.engine.start).toHaveBeenCalledTimes(1);
  });

  it('never stops an engine it did not start (signed out at boot)', () => {
    const s = setup({ status: 'signedOut', account: null });
    s.set({ status: 'signedOut', account: null });
    expect(s.engine.stop).not.toHaveBeenCalled();
  });

  it('starts on reconnect with a known account so the status shows Reconnect, and holds without one', () => {
    const known = setup({ status: 'reconnect', account: ACCOUNT });
    expect(known.engine.start).toHaveBeenCalledTimes(1);
    const unknown = setup({ status: 'reconnect', account: null });
    expect(unknown.engine.start).not.toHaveBeenCalled();
    expect(unknown.engine.stop).not.toHaveBeenCalled();
  });

  it('keeps the engine as it is while unverified (mismatch or missing permission)', () => {
    const s = setup({ status: 'verified', account: ACCOUNT });
    s.set({ status: 'unverified', account: ACCOUNT });
    expect(s.engine.stop).not.toHaveBeenCalled();
    s.set({ status: 'verified', account: ACCOUNT });
    expect(s.engine.start).toHaveBeenCalledTimes(1);
  });

  it('stops a started engine on sign-out and starts it again on the next verified state', () => {
    const s = setup({ status: 'verified', account: ACCOUNT });
    s.set({ status: 'signedOut', account: null });
    expect(s.engine.stop).toHaveBeenCalledTimes(1);
    s.set({ status: 'verified', account: ACCOUNT });
    expect(s.engine.start).toHaveBeenCalledTimes(2);
  });

  it('records a failed stop without throwing', async () => {
    const s = setup({ status: 'verified', account: ACCOUNT });
    s.engine.stop.mockImplementationOnce(() => Promise.reject(new Error('closed')));
    s.set({ status: 'signedOut', account: null });
    await Promise.resolve();
    await Promise.resolve();
    expect(s.diagnostics).toEqual(['app.stopFailed']);
  });

  it('ignores auth changes after dispose', () => {
    const s = setup({ status: 'signedOut', account: null });
    s.session.dispose();
    expect(s.listeners.size).toBe(0);
    s.set({ status: 'verified', account: ACCOUNT });
    // A listener the provider was already calling when dispose ran.
    for (const listener of s.captured) listener();
    expect(s.engine.start).not.toHaveBeenCalled();
  });
});
