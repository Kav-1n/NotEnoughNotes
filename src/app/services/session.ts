import { createEmitter, type Unsubscribe } from '@/lib/emitter';
import type { Route, Router } from '../router';

export interface AppSession {
  readonly currentNotebookId: string | null;
  readonly lastNotebookId: string | null;
  subscribe(cb: () => void): Unsubscribe;
}

export interface SessionController {
  readonly session: AppSession;
  applyRoute(route: Route): void;
  bindRouter(router: Router): Unsubscribe;
  dispose(): void;
}

/**
 * Tracks `currentNotebookId` (from `#/n/<id>` via the router's `subscribe`) and
 * `lastNotebookId` (last notebook opened in this tab during this session) for Export (B2w §4).
 */
export function createSessionController(): SessionController {
  let currentNotebookId: string | null = null;
  let lastNotebookId: string | null = null;
  const emitter = createEmitter();
  let routerUnsub: Unsubscribe | null = null;
  let disposed = false;

  const applyRoute = (route: Route): void => {
    if (disposed) return;
    const nextCurrent = route.kind === 'editor' ? route.notebookId : null;
    const nextLast = route.kind === 'editor' ? route.notebookId : lastNotebookId;
    if (nextCurrent !== currentNotebookId || nextLast !== lastNotebookId) {
      currentNotebookId = nextCurrent;
      lastNotebookId = nextLast;
      emitter.emit();
    }
  };

  return {
    session: {
      get currentNotebookId(): string | null {
        return currentNotebookId;
      },
      get lastNotebookId(): string | null {
        return lastNotebookId;
      },
      subscribe(cb: () => void): Unsubscribe {
        return emitter.subscribe(cb);
      },
    },

    applyRoute,

    bindRouter(router: Router): Unsubscribe {
      routerUnsub?.();
      applyRoute(router.current());
      const unsub = router.subscribe(() => {
        applyRoute(router.current());
      });
      routerUnsub = unsub;
      return () => {
        if (routerUnsub === unsub) {
          routerUnsub = null;
        }
        unsub();
      };
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      routerUnsub?.();
      routerUnsub = null;
      emitter.clear();
    },
  };
}
