import { afterEach, describe, expect, it, vi } from 'vitest';
import { createActionRegistry, type ActionContext } from '@/engine/actions';
import type { Engine, EngineExtensionContext } from '@/engine/types';
import type { ModelContext } from '@/model';
import type { DocStore, LocalStore } from '@/storage';
import type { FindExtensionDeps } from './extension';
import type { FindController, OpenOptions } from './findBinding';

const SHORTCUT: ActionContext = { screen: 'editor', source: 'keyboard' };

function setup(notebookId = 'nb-find') {
  const actions = createActionRegistry();
  const engine = {} as Engine;
  const ctx = {
    notebookId,
    engine,
    actions,
    overlay: { element: { ownerDocument: { defaultView: null }, parentElement: null } },
  } as unknown as EngineExtensionContext;
  const deps: FindExtensionDeps = {
    search: {
      find: () => Promise.resolve({ pages: [], partial: false }),
      subscribeIndex: () => () => undefined,
    },
    docStore: {} as Pick<DocStore, 'open' | 'release'>,
    store: {} as LocalStore,
    model: {} as ModelContext,
  };
  return { actions, engine, ctx, deps };
}

describe('[T14l] lazy Find extension', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('keeps Find unloaded before use, coalesces shortcuts pressed while loading into one open, and recovers from failure', async () => {
    let attempts = 0;
    const openSpy = vi.fn<(opts?: OpenOptions) => void>();
    const destroySpy = vi.fn();
    let resolveLoad!: (mod: unknown) => void;
    const secondLoad = new Promise((resolve) => {
      resolveLoad = resolve;
    });

    vi.doMock('./extension', () => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline');
      return secondLoad;
    });

    await import('@/ui/strings/registerEditor');
    const [{ createLazyFindExtension }, { peekFindExtension }] = await Promise.all([
      import('./lazyExtension'),
      import('./findLoader'),
    ]);

    const h = setup();
    const ext = createLazyFindExtension(h.deps)(h.ctx);
    expect(peekFindExtension()).toBeNull();
    expect(h.actions.get('find.inNotebook')?.enabled(SHORTCUT)).toBe(true);
    expect(h.actions.get('find.next')?.enabled(SHORTCUT)).toBe(false);
    expect(h.actions.get('find.prev')?.enabled(SHORTCUT)).toBe(false);

    // First attempt fails: no throw, next attempt retries.
    await h.actions.invoke('find.inNotebook', SHORTCUT, { query: 'first' });
    expect(attempts).toBe(1);
    expect(openSpy).not.toHaveBeenCalled();

    // Two shortcuts pressed while the chunk is still loading open Find ONCE with the latest args.
    const p1 = h.actions.invoke('find.inNotebook', SHORTCUT, { query: 'alpha' });
    const p2 = h.actions.invoke('find.inNotebook', SHORTCUT, { query: 'beta' });
    const fakeController = {
      getSnapshot: () => ({
        open: true,
        query: '',
        total: 0,
        index: -1,
        pending: false,
        partial: false,
        focusSeq: 1,
      }),
      subscribe: () => () => undefined,
      open: openSpy,
      setQuery: () => undefined,
      next: () => undefined,
      prev: () => undefined,
      close: () => undefined,
      hits: () => [],
      current: () => null,
      destroy: () => undefined,
    } satisfies FindController;
    resolveLoad({
      mountFindRuntime: () => ({
        controller: fakeController,
        destroy: destroySpy,
      }),
    });
    await Promise.all([p1, p2]);

    expect(attempts).toBe(2);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith({ query: 'beta' });

    // Once loaded, subsequent opens run synchronously.
    await h.actions.invoke('find.inNotebook', SHORTCUT, { query: 'gamma' });
    expect(openSpy).toHaveBeenCalledTimes(2);
    expect(openSpy).toHaveBeenLastCalledWith({ query: 'gamma' });

    ext.destroy();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('loads Find and opens with pending reveal when opened from a Library search result', async () => {
    const openSpy = vi.fn<(opts?: OpenOptions) => void>();
    vi.doMock('./extension', () => ({
      mountFindRuntime: () => ({
        controller: {
          getSnapshot: () => ({
            open: true,
            query: 'needle',
            total: 1,
            index: 0,
            pending: false,
            partial: false,
            focusSeq: 1,
          }),
          subscribe: () => () => undefined,
          open: openSpy,
          setQuery: () => undefined,
          next: () => undefined,
          prev: () => undefined,
          close: () => undefined,
          hits: () => [],
          current: () => null,
          destroy: () => undefined,
        } satisfies FindController,
        destroy: () => undefined,
      }),
    }));

    await import('@/ui/strings/registerEditor');
    const [{ createLazyFindExtension }, { setPendingReveal }] = await Promise.all([
      import('./lazyExtension'),
      import('./reveal'),
    ]);

    setPendingReveal({ notebookId: 'nb-reveal', pageId: 'p2', query: 'needle' });
    const h = setup('nb-reveal');
    const ext = createLazyFindExtension(h.deps)(h.ctx);

    await vi.waitFor(() => {
      expect(openSpy).toHaveBeenCalledTimes(1);
    });
    expect(openSpy).toHaveBeenCalledWith({ query: 'needle', pageId: 'p2' });
    ext.destroy();
  });

  it.each(['a shortcut', 'a Library search reveal'])(
    'mounts nothing when closed while Find is still loading after %s',
    async (opener) => {
      let resolveLoad!: (mod: unknown) => void;
      vi.doMock(
        './extension',
        () =>
          new Promise<unknown>((resolve) => {
            resolveLoad = resolve;
          }),
      );
      const mountFindRuntime = vi.fn();

      await import('@/ui/strings/registerEditor');
      const [{ createLazyFindExtension }, { setPendingReveal }, { loadFindExtension }] =
        await Promise.all([import('./lazyExtension'), import('./reveal'), import('./findLoader')]);

      const reveal = opener === 'a Library search reveal';
      if (reveal) setPendingReveal({ notebookId: 'nb-closed', pageId: 'p2', query: 'needle' });
      const h = setup('nb-closed');
      const ext = createLazyFindExtension(h.deps)(h.ctx);
      const opened = reveal ? undefined : h.actions.invoke('find.inNotebook', SHORTCUT);
      await vi.waitFor(() => {
        expect(resolveLoad).toBeDefined();
      });

      ext.destroy();
      resolveLoad({ mountFindRuntime });
      await loadFindExtension();
      await opened;

      expect(mountFindRuntime).not.toHaveBeenCalled();
    },
  );
});
