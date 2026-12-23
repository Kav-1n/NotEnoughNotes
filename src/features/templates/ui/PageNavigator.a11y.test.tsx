// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Engine, EngineExtensionContext, HistoryMeta, PagesApi } from '@/engine';
import { DEFAULT_PAGE_SIZE, createNotebookHistory, notebookDocId, notebookOf } from '@/model';
import { createTestServices } from '@/test/services';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import * as strings from '@/ui/strings';
import { createTemplatesExtensionFactory } from '../extension';
import { templatesControllerOf } from '../state';
import {
  clearThumbnailRuntime,
  setThumbnailServiceFactory,
  ensureThumbnailService,
} from '../runtime';
import type { ThumbnailService } from '../thumbnails';
import { PageNavigator } from './PageNavigator';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function setupNavigatorHarness(pageCount: number) {
  const { services } = await createTestServices();
  const notebookId = services.ids.newId();
  const nbDocId = notebookDocId(notebookId);
  const nbDoc = await services.docStore.open(nbDocId);
  const nb = notebookOf(nbDoc, services.model);
  nb.ensureMeta(
    {
      notebookId,
      defaults: {
        size: DEFAULT_PAGE_SIZE,
        template: { kind: 'lined', spacing: 'college', showMargin: true },
        paper: 'white',
      },
    },
    'local',
  );
  const pageIds: string[] = [];
  for (let i = 0; i < pageCount; i += 1) {
    const p = nb.pages.create({ order: `a${String(i).padStart(3, '0')}` }, 'local');
    pageIds.push(p.id);
  }
  const history = createNotebookHistory<HistoryMeta>({
    docs: services.docStore,
    origins: services.origins,
  });
  history.attach(nbDocId, nbDoc);

  const currentId = pageIds[0] ?? null;
  const pageListeners = new Set<() => void>();
  const statusSnap = {
    mounted: true,
    readOnly: false,
    localEditCount: 0,
    decodeFailures: 0,
    pageUnavailable: false,
  };
  const viewportSnap = { zoom: 1, fitWidth: true, topPt: 0 };
  const pageSnap = { index: 0, total: pageCount, pageId: currentId };

  const engine = {
    mount: () => Promise.resolve(),
    destroy: () => Promise.resolve(),
    history,
    subscribe: () => () => undefined,
    getSnapshot: (topic: string) => {
      if (topic === 'status') return statusSnap;
      if (topic === 'page') return pageSnap;
      return viewportSnap;
    },
  } as unknown as Engine;

  const pages: PagesApi = {
    list: () => nb.pages.list(),
    record: (id) => nb.pages.get(id),
    indexOf: (id) => nb.pages.list().findIndex((p) => p.id === id),
    currentId: () => currentId,
    page: () => null,
    notebook: () => nb,
    bounds: () => ({ x: 0, y: 0, w: DEFAULT_PAGE_SIZE.w, h: DEFAULT_PAGE_SIZE.h }),
    pageAt: () => null,
    scrollToPage: () => undefined,
    invalidateBackground: () => undefined,
    itemEnv: () => null,
    edit: () => null,
    excludeFromTiles: () => () => undefined,
    hold: () => ({ ready: Promise.resolve(null), release: () => undefined }),
    subscribe: (cb) => {
      pageListeners.add(cb);
      return () => pageListeners.delete(cb);
    },
  };

  const ctx: EngineExtensionContext = {
    engine,
    notebookId,
    tools: { activeId: () => null, select: () => false },
    actions: services.actions,
    history,
    camera: {
      state: () => ({ pageId: currentId ?? '', topPt: 0, zoom: 1, fitWidth: true }),
      zoom: () => 1,
      fitWidthZoom: () => 1,
      isFitWidth: () => true,
      minZoom: () => 0.25,
      maxZoom: () => 8,
      setZoom: () => undefined,
      setFitWidth: () => undefined,
      zoomBy: () => undefined,
      scrollTo: () => undefined,
      scrollBy: () => undefined,
      pageAtPoint: () => null,
      clientToPage: () => null,
      pageToClient: () => null,
      subscribe: () => () => undefined,
    },
    pages,
    events: { emit: () => undefined, on: () => () => undefined },
    input: { setMode: () => undefined },
    viewport: () => ({
      width: 1180,
      height: 820,
      dpr: 1,
      element: document.createElement('div'),
    }),
    services,
  } as unknown as EngineExtensionContext;

  const factory = createTemplatesExtensionFactory({
    docStore: services.docStore,
    device: services.device,
  });
  factory(ctx);
  const controller = templatesControllerOf(engine);
  if (!controller) throw new Error('missing templates controller');
  return { engine, ctx, controller, notebookId, pageIds, services };
}

it('retries thumbnails on reopen, requests visible pages when ready and reuses the warm service', async () => {
  const { engine, ctx, controller, notebookId, pageIds } = await setupNavigatorHarness(1);
  const requestPage = vi.fn();
  const service = {
    requestPage,
    get: () => null,
    subscribe: () => () => undefined,
    setMinEntries: vi.fn(),
    destroy: vi.fn(),
  } as unknown as ThumbnailService;
  let finish!: (value: ThumbnailService) => void;
  const pending = new Promise<ThumbnailService>((resolve) => {
    finish = resolve;
  });
  const factory = vi
    .fn<() => Promise<ThumbnailService>>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockReturnValueOnce(pending);
  setThumbnailServiceFactory(factory);
  const open = () =>
    render(
      <PageNavigator
        engine={engine}
        ctx={ctx}
        controller={controller}
        notebookId={notebookId}
        widthClass="regular"
        hand="right"
        open
        tab="pages"
        gridOpen={false}
      />,
    );
  try {
    const first = open();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(await ensureThumbnailService()).toBeNull();
    first.unmount();
    const retry = open();
    expect(factory).toHaveBeenCalledTimes(2);
    expect(requestPage).not.toHaveBeenCalled();
    await act(async () => {
      finish(service);
      await pending;
    });
    expect(requestPage).toHaveBeenCalledWith(expect.objectContaining({ id: pageIds[0] }));
    retry.unmount();
    requestPage.mockClear();
    const warm = open();
    expect(requestPage).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledTimes(2);
    warm.unmount();
  } finally {
    clearThumbnailRuntime({ factory });
  }
});

describe('[PAGE-2] Q2 PageNavigator accessibility & drag-reorder regressions', () => {
  it('uses catalogue key toolOptions.clearPage as fallback when page.clear has no title', async () => {
    const { engine, ctx, controller, notebookId } = await setupNavigatorHarness(2);
    const tSpy = vi.spyOn(strings, 't');
    const origGet = ctx.actions.get.bind(ctx.actions);
    vi.spyOn(ctx.actions, 'get').mockImplementation((id) => {
      if (id === 'page.clear') {
        return {
          id: 'page.clear',
          title: undefined,
          group: 'page',
          enabled: () => true,
          run: () => undefined,
        } as unknown as ReturnType<typeof origGet>;
      }
      return origGet(id);
    });

    render(
      <PageNavigator
        engine={engine}
        ctx={ctx}
        controller={controller}
        notebookId={notebookId}
        widthClass="regular"
        hand="right"
        open
        tab="pages"
        gridOpen={false}
      />,
    );

    const actionsBtn = screen.getByRole('button', { name: 'Actions for page 1' });
    fireEvent.click(actionsBtn);

    const clearItem = screen.getByRole('menuitem', { name: 'Clear page' });
    expect(clearItem).toBeTruthy();
    expect(tSpy).toHaveBeenCalledWith('toolOptions.clearPage');
  });

  it('guards end-drop card getData in try/catch when WebKit synthetic drop has throwing dataTransfer', async () => {
    const { engine, ctx, controller, notebookId, pageIds } = await setupNavigatorHarness(3);
    const invokeSpy = vi.spyOn(ctx.actions, 'invoke').mockResolvedValue(true);

    render(
      <PageNavigator
        engine={engine}
        ctx={ctx}
        controller={controller}
        notebookId={notebookId}
        widthClass="regular"
        hand="right"
        open
        tab="pages"
        gridOpen={false}
      />,
    );

    const card1 = document.querySelector<HTMLElement>(`[data-page-id="${pageIds[0] ?? ''}"]`);
    expect(card1).not.toBeNull();
    if (!card1) throw new Error('missing card1');
    fireEvent.dragStart(card1);

    const endDrop = screen.getByTestId('navigator-end-drop');
    const throwingDrop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(throwingDrop, 'dataTransfer', {
      value: {
        types: ['text/plain'],
        getData: () => {
          throw new Error('synthetic WebKit dataTransfer error');
        },
      },
    });
    expect(() => endDrop.dispatchEvent(throwingDrop)).not.toThrow();
    expect(invokeSpy).toHaveBeenCalledWith(
      'page.reorder',
      { screen: 'editor', source: 'gesture' },
      { pageId: pageIds[0], beforePageId: null },
    );
  });

  it('pins the dragged card in the DOM when scrolled out of the virtual window and rejects foreign drops after a cancelled drag', async () => {
    const { engine, ctx, controller, notebookId, pageIds } = await setupNavigatorHarness(40);
    const invokeSpy = vi.spyOn(ctx.actions, 'invoke').mockResolvedValue(true);

    render(
      <PageNavigator
        engine={engine}
        ctx={ctx}
        controller={controller}
        notebookId={notebookId}
        widthClass="regular"
        hand="right"
        open
        tab="pages"
        gridOpen={false}
      />,
    );

    const p1 = pageIds[0] ?? '';
    const card1 = document.querySelector<HTMLElement>(`[data-page-id="${p1}"]`);
    expect(card1).not.toBeNull();
    if (!card1) throw new Error('missing card1');
    fireEvent.dragStart(card1);

    // Scroll far past page 1 so page 1 leaves the visible window
    const list = screen.getByRole('list', { name: 'Pages' });
    const scrollBody = list.parentElement;
    if (!scrollBody) throw new Error('missing scrollBody');
    Object.defineProperty(scrollBody, 'scrollTop', { value: 4000, writable: true });
    fireEvent.scroll(scrollBody);

    // Fix 4 & A6: dragged card stays mounted so its own dragend can fire, and is inert / unfocusable
    const pinnedCard1 = document.querySelector<HTMLElement>(`[data-page-id="${p1}"]`);
    expect(pinnedCard1).toBe(card1);
    expect(pinnedCard1?.hasAttribute('inert')).toBe(true);
    const pinnedButtons = Array.from(pinnedCard1?.querySelectorAll('button') ?? []);
    expect(pinnedButtons.length).toBeGreaterThanOrEqual(2);
    for (const btn of pinnedButtons) {
      expect(btn.tabIndex).toBe(-1);
    }

    // Cancel drag: dragleave out of body + dragend outside it
    fireEvent.dragLeave(scrollBody, { relatedTarget: document.body });
    fireEvent(document.body, new Event('dragend', { bubbles: true, cancelable: true }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });

    // A5: foreign dragover and drop on a card are cancelled (so browser cannot open the file) and reorder nothing
    const targetCard = document.querySelector<HTMLElement>(
      `[data-page-id]:not([data-page-id="${p1}"])`,
    );
    expect(targetCard).not.toBeNull();
    if (!targetCard) throw new Error('missing targetCard');

    const foreignDragOver = new Event('dragover', { bubbles: true, cancelable: true });
    Object.defineProperty(foreignDragOver, 'dataTransfer', {
      value: { types: ['Files'], getData: () => '' },
    });
    targetCard.dispatchEvent(foreignDragOver);
    expect(foreignDragOver.defaultPrevented).toBe(true);

    const foreignDrop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(foreignDrop, 'dataTransfer', {
      value: { types: ['Files'], getData: () => '' },
    });
    targetCard.dispatchEvent(foreignDrop);
    expect(foreignDrop.defaultPrevented).toBe(true);
    expect(invokeSpy).not.toHaveBeenCalledWith(
      'page.reorder',
      expect.anything(),
      expect.anything(),
    );
  });

  it('portals the page actions menu inside the named region in drawer mode and inside the modal Sheet with data-sheet-menu-open in compact mode (Q2c M1 & m1)', async () => {
    const { engine, ctx, controller, notebookId } = await setupNavigatorHarness(2);

    // 1. Drawer mode (regular): menu portals into named region landmark, name announced once
    const { unmount } = render(
      <>
        <OverlayHost />
        <div role="region" aria-label="Additional options" data-testid="overlay-landmark">
          <PageNavigator
            engine={engine}
            ctx={ctx}
            controller={controller}
            notebookId={notebookId}
            widthClass="regular"
            hand="right"
            open
            tab="pages"
            gridOpen={false}
          />
        </div>
      </>,
    );

    const drawerTrigger = screen.getByRole('button', { name: 'Actions for page 1' });
    drawerTrigger.focus();
    fireEvent.click(drawerTrigger);

    const landmark = screen.getByTestId('overlay-landmark');
    const drawerMenus = screen.getAllByRole('menu', { name: 'Actions for page 1' });
    expect(drawerMenus).toHaveLength(1);
    const [drawerMenu] = drawerMenus;
    if (!drawerMenu) throw new Error('Expected Actions for page 1 menu');
    expect(landmark.contains(drawerMenu)).toBe(true);
    expect(screen.queryAllByRole('region', { name: 'Actions for page 1' })).toHaveLength(0);
    expect(document.documentElement.getAttribute('data-sheet-menu-open')).toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Actions for page 1' })).toBeNull();
    unmount();
    resetOverlayStack();

    // 2. Sheet mode (compact): menu portals inside the modal dialog and sets data-sheet-menu-open
    const { unmount: unmountCompact } = render(
      <>
        <OverlayHost />
        <div role="region" aria-label="Additional options">
          <PageNavigator
            engine={engine}
            ctx={ctx}
            controller={controller}
            notebookId={notebookId}
            widthClass="compact"
            hand="right"
            open
            tab="pages"
            gridOpen={false}
          />
        </div>
      </>,
    );

    const compactTrigger = screen.getByRole('button', { name: 'Actions for page 1' });
    compactTrigger.focus();
    fireEvent.click(compactTrigger);

    const modalDialog = screen.getByRole('dialog', { name: 'Page navigator' });
    expect(modalDialog.getAttribute('aria-modal')).toBe('true');
    const compactMenu = screen.getByRole('menu', { name: 'Actions for page 1' });
    expect(modalDialog.contains(compactMenu)).toBe(true);
    expect(document.documentElement.getAttribute('data-sheet-menu-open')).toBe('true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Actions for page 1' })).toBeNull();
    expect(document.documentElement.getAttribute('data-sheet-menu-open')).toBeNull();
    unmountCompact();
    resetOverlayStack();
  });
});
