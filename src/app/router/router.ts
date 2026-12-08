import type { Unsubscribe } from '@/platform';
import {
  formatRoute,
  isLibraryFamilyRoute,
  parseHashDetailed,
  routesEqual,
  type Route,
} from './routes';

export interface RouterOptions {
  readonly allowGallery?: boolean;
  /** Optional lookup supplied by B9 for deterministic folder Back navigation. */
  readonly getFolderParent?: (folderId: string) => string | null;
}

export interface NavigateOptions {
  readonly replace?: boolean;
}

interface RouterHistoryState {
  readonly nenRouter: true;
  readonly index: number;
  readonly lastLibraryHash?: string;
  readonly baseHash?: string;
}

export interface RouterWindowLike {
  readonly location: {
    readonly hash: string;
    readonly pathname: string;
    readonly search: string;
  };
  readonly history: {
    readonly state: unknown;
    pushState(data: unknown, unused: string, url?: string | URL | null): void;
    replaceState(data: unknown, unused: string, url?: string | URL | null): void;
  };
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface Router {
  current(): Route;
  /** Underlying non-settings route rendered inert behind Settings. */
  base(): Route;
  subscribe(listener: () => void): Unsubscribe;
  navigate(route: Route, options?: NavigateOptions): void;
  back(): void;
  setFolderParentLookup(fn: ((folderId: string) => string | null) | null): void;
  start(): void;
  dispose(): void;
}

function readRouterState(raw: unknown): RouterHistoryState | null {
  if (
    typeof raw === 'object' &&
    raw !== null &&
    (raw as { nenRouter?: unknown }).nenRouter === true &&
    typeof (raw as { index?: unknown }).index === 'number'
  ) {
    return raw as RouterHistoryState;
  }
  return null;
}

/**
 * Deterministic hash router with `history.state` index tracking (never `history.length`).
 * Boot step 2 (`completeAuthRedirect`) runs before `router.start()`.
 */
export function createRouter(win: RouterWindowLike = window, options: RouterOptions = {}): Router {
  const allowGallery = options.allowGallery === true;
  let folderParentLookup: ((folderId: string) => string | null) | null =
    options.getFolderParent ?? null;

  let currentRoute: Route = { kind: 'library' };
  let baseRoute: Route = { kind: 'library' };
  let lastLibraryRoute: Route = { kind: 'library' };
  let historyIndex = 0;
  let started = false;
  const listeners = new Set<() => void>();

  const emit = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const buildUrl = (hash: string): string => {
    const pathname = win.location.pathname || '/';
    const search = win.location.search || '';
    return `${pathname}${search}${hash}`;
  };

  const makeState = (idx: number): RouterHistoryState => ({
    nenRouter: true,
    index: idx,
    lastLibraryHash: formatRoute(lastLibraryRoute),
    baseHash: formatRoute(baseRoute),
  });

  const applyParsedFromLocation = (initial: boolean): void => {
    const parsed = parseHashDetailed(win.location.hash, { allowGallery });
    const nextRoute = parsed.route;
    const savedState = readRouterState(win.history.state);

    if (savedState) {
      historyIndex = savedState.index;
      if (savedState.lastLibraryHash) {
        const parsedLib = parseHashDetailed(savedState.lastLibraryHash, { allowGallery }).route;
        if (isLibraryFamilyRoute(parsedLib)) {
          lastLibraryRoute = parsedLib;
        }
      }
      if (savedState.baseHash) {
        const parsedBase = parseHashDetailed(savedState.baseHash, { allowGallery }).route;
        if (parsedBase.kind !== 'settings') {
          baseRoute = parsedBase;
        }
      }
    } else if (initial) {
      historyIndex = 0;
    } else {
      historyIndex += 1;
    }

    if (isLibraryFamilyRoute(nextRoute)) {
      lastLibraryRoute = nextRoute;
    }
    if (nextRoute.kind !== 'settings') {
      baseRoute = nextRoute;
    }

    const changed = !routesEqual(currentRoute, nextRoute);
    currentRoute = nextRoute;

    if (parsed.normalized || !savedState) {
      const canonical = formatRoute(nextRoute);
      win.history.replaceState(makeState(historyIndex), '', buildUrl(canonical));
    }

    if (changed || initial) {
      emit();
    }
  };

  const onLocationChange = (): void => {
    applyParsedFromLocation(false);
  };

  const navigate = (route: Route, navOpts: NavigateOptions = {}): void => {
    const replace = navOpts.replace === true;
    const targetHash = formatRoute(route);
    const same = routesEqual(currentRoute, route);

    if (isLibraryFamilyRoute(route)) {
      lastLibraryRoute = route;
    }
    if (route.kind !== 'settings') {
      baseRoute = route;
    }

    if (same && !replace) {
      return;
    }

    currentRoute = route;
    if (replace) {
      win.history.replaceState(makeState(historyIndex), '', buildUrl(targetHash));
    } else {
      historyIndex += 1;
      win.history.pushState(makeState(historyIndex), '', buildUrl(targetHash));
    }
    emit();
  };

  const back = (): void => {
    switch (currentRoute.kind) {
      case 'editor': {
        const dest: Route = isLibraryFamilyRoute(lastLibraryRoute)
          ? lastLibraryRoute
          : { kind: 'library' };
        navigate(dest, { replace: false });
        return;
      }
      case 'settings': {
        const dest: Route = baseRoute.kind === 'settings' ? { kind: 'library' } : baseRoute;
        navigate(dest, { replace: false });
        return;
      }
      case 'tag':
      case 'view': // region B9b / endregion B9b
      case 'starred':
      case 'recent':
      case 'trash':
      case 'gallery': {
        navigate({ kind: 'library' }, { replace: false });
        return;
      }
      case 'library': {
        if (currentRoute.folderId) {
          const parentId = folderParentLookup?.(currentRoute.folderId) ?? null;
          navigate(parentId ? { kind: 'library', folderId: parentId } : { kind: 'library' }, {
            replace: false,
          });
        }
      }
    }
  };

  return {
    current() {
      return currentRoute;
    },
    base() {
      return baseRoute;
    },
    subscribe(listener): Unsubscribe {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    navigate,
    back,
    setFolderParentLookup(fn) {
      folderParentLookup = fn;
    },
    start() {
      if (started) return;
      started = true;
      applyParsedFromLocation(true);
      win.addEventListener('hashchange', onLocationChange);
      win.addEventListener('popstate', onLocationChange);
    },
    dispose() {
      if (!started) return;
      started = false;
      win.removeEventListener('hashchange', onLocationChange);
      win.removeEventListener('popstate', onLocationChange);
      listeners.clear();
    },
  };
}
