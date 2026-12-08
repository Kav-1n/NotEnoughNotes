import type { SyncEngine } from '@/sync';
import type { AuthProvider } from '@/sync/auth';

/**
 * Starts and stops the engine from the sign-in state (B11w Deliverable 4). The engine runs only for a verified
 * account; `reconnect` with a known account also starts it, so the status shows Reconnect (not Off) when a token
 * expired before boot. `unverified` changes nothing: a mismatch (S7) or a missing permission (S8) keeps local data and
 * the old binding, and the UI reads them from `auth.problem()`. `signedOut` stops an engine this session started; at
 * boot (the provider reads its stored state after the first render may begin) it calls nothing.
 */

export interface SyncSessionDeps {
  readonly auth: Pick<AuthProvider, 'state' | 'subscribe'>;
  readonly engine: Pick<SyncEngine, 'start' | 'stop'>;
  /** A failed `engine.stop()`; the engine reports its own diagnostics, so this is only a code. */
  readonly onDiagnostic?: ((code: string) => void) | undefined;
}

export interface SyncSession {
  readonly dispose: () => void;
}

type Mode = 'run' | 'stop' | 'hold';

function modeOf(state: ReturnType<AuthProvider['state']>): Mode {
  switch (state.status) {
    case 'verified':
      return 'run';
    case 'reconnect':
      return state.account !== null ? 'run' : 'hold';
    case 'signedOut':
      return 'stop';
    case 'unverified':
      return 'hold';
  }
}

export function createSyncSession(deps: SyncSessionDeps): SyncSession {
  let mode: Mode | null = null;
  let disposed = false;
  const evaluate = (): void => {
    if (disposed) {
      return;
    }
    const next = modeOf(deps.auth.state());
    if (next === 'hold' || next === mode) {
      return;
    }
    const started = mode === 'run';
    mode = next;
    if (next === 'run') {
      deps.engine.start();
    } else if (started) {
      deps.engine.stop().catch(() => {
        deps.onDiagnostic?.('app.stopFailed');
      });
    }
  };
  const unsubscribe = deps.auth.subscribe(evaluate);
  evaluate();
  return {
    dispose: () => {
      disposed = true;
      unsubscribe();
    },
  };
}
