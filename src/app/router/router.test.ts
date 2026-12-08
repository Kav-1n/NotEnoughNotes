import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
  createRouter,
  formatRoute,
  parseHash,
  parseHashDetailed,
  SETTINGS_SECTIONS,
  type Route,
  type RouterWindowLike,
} from './index';

function createMockRouterWindow(initialHash = '#/'): {
  win: RouterWindowLike;
  pushed: { state: unknown; url: string }[];
  replaced: { state: unknown; url: string }[];
  dispatchHashChange(hash: string): void;
  listenerCount(): number;
} {
  let currentHash = initialHash;
  let currentState: unknown = null;
  const pushed: { state: unknown; url: string }[] = [];
  const replaced: { state: unknown; url: string }[] = [];
  const listeners = new Map<string, Set<() => void>>();

  const extractHash = (url: string | URL | null | undefined): string => {
    const str = String(url ?? '');
    const idx = str.indexOf('#');
    return idx === -1 ? '' : str.slice(idx);
  };

  const win: RouterWindowLike = {
    location: {
      get hash() {
        return currentHash;
      },
      pathname: '/',
      search: '',
    },
    history: {
      get state() {
        return currentState;
      },
      pushState(data, _unused, url) {
        currentState = data;
        currentHash = extractHash(url);
        pushed.push({ state: data, url: String(url ?? '') });
      },
      replaceState(data, _unused, url) {
        currentState = data;
        currentHash = extractHash(url);
        replaced.push({ state: data, url: String(url ?? '') });
      },
    },
    addEventListener(type, listener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
  };

  return {
    win,
    pushed,
    replaced,
    dispatchHashChange(hash: string) {
      currentHash = hash;
      for (const fn of [...(listeners.get('hashchange') ?? [])]) {
        fn();
      }
    },
    listenerCount() {
      let total = 0;
      for (const set of listeners.values()) {
        total += set.size;
      }
      return total;
    },
  };
}

const nonEmptyId = fc.string({ minLength: 1, maxLength: 24 }).filter((s) => s.trim().length > 0);

const routeArb: fc.Arbitrary<Route> = fc.oneof(
  fc.record({ kind: fc.constant('library' as const) }),
  fc.record({ kind: fc.constant('library' as const), folderId: nonEmptyId }),
  fc.record({ kind: fc.constant('library' as const), query: nonEmptyId }),
  fc.record({ kind: fc.constant('library' as const), folderId: nonEmptyId, query: nonEmptyId }),
  fc.record({ kind: fc.constant('tag' as const), tagId: nonEmptyId }),
  // region B9b
  fc.record({ kind: fc.constant('view' as const), viewId: nonEmptyId }),
  // endregion B9b
  fc.constant({ kind: 'starred' as const }),
  fc.constant({ kind: 'recent' as const }),
  fc.constant({ kind: 'trash' as const }),
  fc.record({ kind: fc.constant('editor' as const), notebookId: nonEmptyId }),
  fc.record({ kind: fc.constant('editor' as const), notebookId: nonEmptyId, pageId: nonEmptyId }),
  fc.record({
    kind: fc.constant('settings' as const),
    section: fc.constantFrom(...SETTINGS_SECTIONS),
  }),
);

describe('src/app/router — parseHash / formatRoute', () => {
  it('round-trips every ADR-0002 §4 route under fast-check including special characters', () => {
    fc.assert(
      fc.property(routeArb, (route) => {
        const hash = formatRoute(route);
        const parsed = parseHash(hash);
        expect(parsed).toEqual(route);
      }),
      { numRuns: 200 },
    );
  });

  it('drops unknown params, redirects garbage to #/, normalizes invalid settings section, and gates gallery', () => {
    expect(parseHash('#/?folder=abc&unknown=1&other=2')).toEqual({
      kind: 'library',
      folderId: 'abc',
    });
    expect(parseHash('#/n/nb123?page=p1&extra=99')).toEqual({
      kind: 'editor',
      notebookId: 'nb123',
      pageId: 'p1',
    });

    const garbage = parseHashDetailed('#/completely/bogus/path');
    expect(garbage.route).toEqual({ kind: 'library' });
    expect(garbage.normalized).toBe(true);

    const badPercent = parseHashDetailed('#/tag/%E0%A4%A');
    expect(badPercent.route).toEqual({ kind: 'library' });
    expect(badPercent.normalized).toBe(true);

    // region B9b
    const emptyView = parseHashDetailed('#/view/');
    expect(emptyView.route).toEqual({ kind: 'library' });
    expect(emptyView.normalized).toBe(true);

    const bareView = parseHashDetailed('#/view');
    expect(bareView.route).toEqual({ kind: 'library' });
    expect(bareView.normalized).toBe(true);

    const badViewPercent = parseHashDetailed('#/view/%E0%A4%A');
    expect(badViewPercent.route).toEqual({ kind: 'library' });
    expect(badViewPercent.normalized).toBe(true);
    // endregion B9b

    const badSettings = parseHashDetailed('#/settings/does-not-exist');
    expect(badSettings.route).toEqual({ kind: 'settings', section: 'general' });
    expect(badSettings.normalized).toBe(true);

    // Gallery rejected unless allowGallery is true
    expect(parseHash('#/__gallery/toolbar?focus=1', { allowGallery: false })).toEqual({
      kind: 'library',
    });
    expect(parseHash('#/__gallery/toolbar?focus=1', { allowGallery: true })).toEqual({
      kind: 'gallery',
      fixture: 'toolbar',
      params: { focus: '1' },
    });
  });
});

describe('src/app/router — createRouter deterministic Back, state index & lifecycle', () => {
  it('replaces garbage initial hash with #/ and tracks history.state index deterministically', () => {
    const mock = createMockRouterWindow('#/garbage');
    const router = createRouter(mock.win);
    router.start();

    expect(router.current()).toEqual({ kind: 'library' });
    expect(mock.replaced.length).toBeGreaterThanOrEqual(1);
    expect(mock.replaced[mock.replaced.length - 1]?.url).toBe('/#/');
    expect((mock.win.history.state as { index?: number }).index).toBe(0);

    // Navigate library -> folder -> editor -> settings -> back -> back -> back
    router.setFolderParentLookup((id) => (id === 'sub-2' ? 'root-1' : null));
    router.navigate({ kind: 'library', folderId: 'root-1' });
    router.navigate({ kind: 'library', folderId: 'sub-2' });
    router.navigate({ kind: 'editor', notebookId: 'nb-1', pageId: 'pg-2' });
    expect((mock.win.history.state as { index?: number }).index).toBe(3);

    // Settings preserves editor as inert base
    router.navigate({ kind: 'settings', section: 'sync' });
    expect(router.base()).toEqual({ kind: 'editor', notebookId: 'nb-1', pageId: 'pg-2' });

    // Back from settings -> base (editor)
    router.back();
    expect(router.current()).toEqual({ kind: 'editor', notebookId: 'nb-1', pageId: 'pg-2' });

    // Back from editor -> previous library route (sub-2)
    router.back();
    expect(router.current()).toEqual({ kind: 'library', folderId: 'sub-2' });

    // Back from nested folder -> parent folder (root-1) -> root (#/)
    router.back();
    expect(router.current()).toEqual({ kind: 'library', folderId: 'root-1' });
    router.back();
    expect(router.current()).toEqual({ kind: 'library' });

    // Back from tag/view/starred/recent/trash -> #/
    for (const r of [
      { kind: 'tag', tagId: 'calculus' } as const,
      // region B9b
      { kind: 'view', viewId: 'sv-1' } as const,
      // endregion B9b
      { kind: 'starred' } as const,
      { kind: 'recent' } as const,
      { kind: 'trash' } as const,
    ]) {
      router.navigate(r);
      router.back();
      expect(router.current()).toEqual({ kind: 'library' });
    }

    // region B9b
    // Editor Back returns to Smart View
    router.navigate({ kind: 'view', viewId: 'sv-1' });
    router.navigate({ kind: 'editor', notebookId: 'nb-1' });
    router.back();
    expect(router.current()).toEqual({ kind: 'view', viewId: 'sv-1' });
    // endregion B9b

    router.dispose();
    expect(mock.listenerCount()).toBe(0);
  });

  it('cold-opened editor or settings falls back to #/ on Back and start() is idempotent', () => {
    const mock = createMockRouterWindow('#/n/deepLinkNb');
    const router = createRouter(mock.win);
    router.start();
    router.start(); // idempotent (StrictMode-safe)
    expect(mock.listenerCount()).toBe(2); // 1 hashchange + 1 popstate

    const onChange = vi.fn();
    router.subscribe(onChange);
    router.back();
    expect(router.current()).toEqual({ kind: 'library' });
    expect(onChange).toHaveBeenCalledTimes(1);

    router.dispose();
    expect(mock.listenerCount()).toBe(0);
  });
});
