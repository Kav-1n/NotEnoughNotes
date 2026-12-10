import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Engine, EngineExtensionContext, HistoryMeta, PagesApi } from '@/engine';
import { CANVAS_CONTROL_ATTRIBUTE } from '@/engine';
import { DEFAULT_PAGE_SIZE, createNotebookHistory, notebookDocId, notebookOf } from '@/model';
import { createTestServices } from '@/test/services';
import { registerOutlineSource } from '../custom';
import { createTemplatesExtensionFactory } from '../extension';
import { templatesControllerOf } from '../state';
import { AddPageEndCard } from './AddPageEndCard';
import { LibraryCoverThumbnail } from './LibraryCoverThumbnail';
import { PageIndicatorPill } from './PageIndicatorPill';
import { PagesOverlay } from './PagesOverlay';

afterEach(() => {
  cleanup();
});

async function setupUiHarness() {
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
  const p1 = nb.pages.create({ order: 'a0' }, 'local');
  const p2 = nb.pages.create({ order: 'a1' }, 'local');
  const history = createNotebookHistory<HistoryMeta>({
    docs: services.docStore,
    origins: services.origins,
  });
  history.attach(nbDocId, nbDoc);

  let currentId: string | null = p1.id;
  const pageListeners = new Set<() => void>();
  const statusSnap = {
    mounted: true,
    readOnly: false,
    localEditCount: 0,
    decodeFailures: 0,
    pageUnavailable: false,
  };
  const viewportSnap = { zoom: 1, fitWidth: true, topPt: 0 };
  let pageSnap: { index: number; total: number; pageId: string | null } = {
    index: 0,
    total: 2,
    pageId: currentId,
  };
  const refreshPageSnap = () => {
    const list = nb.pages.list();
    const idx = currentId ? list.findIndex((p) => p.id === currentId) : -1;
    pageSnap = { index: idx, total: list.length, pageId: currentId };
    for (const cb of pageListeners) cb();
  };
  nb.observe(refreshPageSnap);

  const engine = {
    mount: () => Promise.resolve(),
    destroy: () => Promise.resolve(),
    history,
    subscribe(topic: string, cb: () => void) {
      if (topic === 'page') {
        pageListeners.add(cb);
        return () => pageListeners.delete(cb);
      }
      return () => undefined;
    },
    getSnapshot(topic: string) {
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
    scrollToPage: (id) => {
      currentId = id;
      refreshPageSnap();
    },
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
      state: () => ({ pageId: currentId ?? p1.id, topPt: 0, zoom: 1, fitWidth: true }),
      zoom: () => 1,
      fitWidthZoom: () => 1,
      isFitWidth: () => true,
      minZoom: () => 0.25,
      maxZoom: () => 8,
      setZoom: () => undefined,
      zoomBy: () => undefined,
      fitWidth: () => undefined,
      panBy: () => undefined,
      restore: () => undefined,
      reveal: () => undefined,
      toClient: () => ({ x: 0, y: 0 }),
      reducedMotion: false,
      subscribe: () => () => undefined,
    },
    pages,
    hit: {
      strokesAt: () => [],
      strokesInRect: () => [],
      strokesTouching: () => [],
      stroke: () => null,
      itemsAt: () => [],
    },
    overlay: { element: document.createElement('div'), request: () => undefined },
    selection: {
      get: () => ({
        empty: true,
        pageId: null,
        strokeIds: [],
        itemIds: [],
        bounds: null,
        kinds: [],
        hasInk: false,
        hasPen: false,
        highlighterOnly: false,
        penWidth: null,
        inkColor: null,
        shape: null,
        phase: 'idle',
        preview: null,
        shapeDraft: null,
        filtersActive: false,
      }),
      set: () => undefined,
      clear: () => undefined,
      toMeta: () => null,
      restore: () => undefined,
      subscribe: () => () => undefined,
      registerPasteSource: () => () => undefined,
      registerTapHandler: () => () => undefined,
      renderSelection: () => Promise.reject(new Error('no canvas')),
    },
    items: services.items,
    model: services.model,
    prefs: services.prefs.accessor,
    device: {
      oneFingerMode: 'scroll',
      palm: {},
      hoverPreview: true,
      handedness: 'right',
      penSeen: false,
      edgeProtection: 'bottom',
      markPenSeen: () => undefined,
      subscribe: () => () => undefined,
    },
    ids: services.ids,
    hlc: services.hlc,
    clock: services.clock,
    strings: {} as EngineExtensionContext['strings'],
    announce: vi.fn(),
  };

  const factory = createTemplatesExtensionFactory({
    docStore: services.docStore,
    device: services.device,
  });
  const ext = factory(ctx);

  const dispose = async () => {
    ext.destroy();
    history.destroy();
    services.docStore.release(nbDocId);
    await services.dispose();
  };

  return { services, notebookId, nb, p1, p2, engine, ctx, dispose };
}

describe('[PAGE-1][PAGE-2][PAGE-3] Pages UI components', () => {
  it('renders PageIndicatorPill with WCAG 2.5.3 name and persistent Back-to-page pill', async () => {
    const h = await setupUiHarness();
    try {
      const ctrl = templatesControllerOf(h.engine);
      if (!ctrl) throw new Error('expected templates controller');
      render(
        <PageIndicatorPill
          engine={h.engine}
          notebookId={h.notebookId}
          widthClass="expanded"
          hand="right"
        />,
      );
      const pill = screen.getByRole('button', { name: /1 of 2, page navigator/i });
      expect(pill.getAttribute('aria-expanded')).toBe('false');

      fireEvent.click(pill);
      expect(ctrl.getSnapshot().navigatorOpen).toBe(true);

      // Jump with recordReturn: true shows persistent Back to page pill
      await h.ctx.actions.invoke(
        'page.goTo',
        { screen: 'editor', source: 'menu' },
        { pageId: h.p2.id, recordReturn: true },
      );
      expect(screen.getByRole('button', { name: /Back to page 1/i })).toBeTruthy();
    } finally {
      await h.dispose();
    }
  });

  it('renders AddPageEndCard and inserts a new page on click', async () => {
    const h = await setupUiHarness();
    try {
      render(<AddPageEndCard engine={h.engine} notebookId={h.notebookId} />);
      // HF7: both buttons are canvas controls, so a finger or Pencil tap inside the canvas presses them.
      for (const name of [/Add new page/i, /Choose template/i]) {
        expect(screen.getByRole('button', { name }).hasAttribute(CANVAS_CONTROL_ATTRIBUTE)).toBe(
          true,
        );
      }
      fireEvent.click(screen.getByRole('button', { name: /Add new page/i }));
      await waitFor(() => {
        expect(h.nb.pages.list()).toHaveLength(3);
      });
    } finally {
      await h.dispose();
    }
  });

  it('hides Outlines tab without sources, shows it with a source, omits Rotate row, and opens PaperTemplateSheet', async () => {
    const h = await setupUiHarness();
    try {
      const ctrl = templatesControllerOf(h.engine);
      if (!ctrl) throw new Error('expected templates controller');
      ctrl.setNavigatorOpen(true);

      const { rerender } = render(
        <PagesOverlay
          engine={h.engine}
          notebookId={h.notebookId}
          widthClass="expanded"
          hand="right"
        />,
      );

      expect(screen.getByTestId('page-navigator-drawer')).toBeTruthy();
      expect(screen.queryByRole('tab', { name: 'Outlines' })).toBeNull();

      // Register a fake outline source -> Outlines tab appears
      const unsubOutline = registerOutlineSource({
        id: 'fake-pdf-toc',
        getEntries: () => [
          { id: 'o1', title: 'Introduction', pageId: h.p2.id, pageNumber: 2, level: 0 },
        ],
      });
      rerender(
        <PagesOverlay
          engine={h.engine}
          notebookId={h.notebookId}
          widthClass="expanded"
          hand="right"
        />,
      );
      const outlinesTab = screen.getByRole('tab', { name: 'Outlines' });
      fireEvent.click(outlinesTab);
      expect(screen.getByText('Introduction')).toBeTruthy();
      unsubOutline();

      // Switch back to Pages tab, open per-page menu: no Rotate row, Move down present
      fireEvent.click(screen.getByRole('tab', { name: 'Pages' }));
      fireEvent.click(screen.getByRole('button', { name: 'Actions for page 1' }));
      expect(screen.queryByRole('menuitem', { name: /Rotate/i })).toBeNull();
      expect(screen.getByRole('menuitem', { name: 'Move down' })).toBeTruthy();

      // Open Paper & template sheet from per-page menu
      fireEvent.click(screen.getByRole('menuitem', { name: 'Paper & template' }));
      expect(screen.getByTestId('paper-template-sheet')).toBeTruthy();
      fireEvent.click(screen.getByRole('radio', { name: 'Ivory' }));
      expect(h.nb.pages.get(h.p1.id)?.paper).toBe('ivory');

      // Exercise PaperTemplateSheet controls: template selection, spacing, contrast, scope, size, orientation, margin
      fireEvent.click(screen.getByRole('radio', { name: 'Grid' }));
      fireEvent.click(screen.getByRole('radio', { name: 'Strong' }));
      fireEvent.click(screen.getByRole('radio', { name: 'All pages' }));
      fireEvent.click(screen.getByRole('radio', { name: 'Letter' }));
      fireEvent.click(screen.getByRole('radio', { name: 'Landscape' }));
      fireEvent.click(screen.getByRole('radio', { name: 'Custom…' }));
      fireEvent.change(screen.getByLabelText('Width'), { target: { value: '10' } });
      expect(screen.getByRole('alert')).toBeTruthy();
      fireEvent.change(screen.getByLabelText('Width'), { target: { value: '500' } });
      fireEvent.click(screen.getByRole('tab', { name: 'Custom' }));
      expect(screen.getByText(/No custom templates/i)).toBeTruthy();
      fireEvent.click(screen.getByRole('switch', { name: 'Expand right margin (+50%)' }));
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    } finally {
      await h.dispose();
    }
  });

  it('supports compact Sheet mode, Grid Manager, select mode, bookmarks editing, Go-to-page, conditional actions & LibraryCoverThumbnail', async () => {
    const h = await setupUiHarness();
    try {
      // Register conditional page.clear and export.pages actions
      const clearSpy = vi.fn();
      const exportSpy = vi.fn();
      h.ctx.actions.register({
        id: 'page.clear',
        title: 'Clear page',
        group: 'pages',
        enabled: () => true,
        run: clearSpy,
      });
      h.ctx.actions.register({
        id: 'export.pages',
        title: 'Export selected',
        group: 'pages',
        enabled: () => true,
        run: exportSpy,
      });

      const ctrl = templatesControllerOf(h.engine);
      if (!ctrl) throw new Error('expected templates controller');
      ctrl.setNavigatorOpen(true);

      const { rerender } = render(
        <>
          <PagesOverlay
            engine={h.engine}
            notebookId={h.notebookId}
            widthClass="compact"
            hand="left"
          />
          <LibraryCoverThumbnail notebookId={h.notebookId} />
        </>,
      );

      // Compact mode renders Sheet (no drawer testid)
      expect(screen.queryByTestId('page-navigator-drawer')).toBeNull();

      // Open Go to page form and jump to page 2
      fireEvent.click(screen.getByRole('button', { name: 'Go to page…' }));
      fireEvent.change(screen.getByLabelText(/Page number/i), { target: { value: '2' } });
      fireEvent.click(screen.getByRole('button', { name: 'Go' }));

      // Open per-page menu: Clear page appears because page.clear is registered
      fireEvent.click(screen.getByRole('button', { name: 'Actions for page 1' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Clear page' }));
      expect(clearSpy).toHaveBeenCalledTimes(1);

      // Bookmark page 1 and edit label in Bookmarks tab
      fireEvent.click(screen.getByRole('button', { name: 'Actions for page 1' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Bookmark page' }));
      fireEvent.click(screen.getByRole('tab', { name: 'Bookmarks' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Change…' }));
      fireEvent.change(screen.getByLabelText('Bookmark label'), {
        target: { value: 'Key formula' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(h.nb.pages.get(h.p1.id)?.bookmarkLabel).toBe('Key formula');

      // Switch back to Pages, enter Select mode, select page 1 and click Export
      fireEvent.click(screen.getByRole('tab', { name: 'Pages' }));
      fireEvent.click(screen.getByRole('button', { name: 'Select' }));
      const checkboxes = screen.getAllByRole('checkbox');
      const firstCb = checkboxes[0];
      if (firstCb) fireEvent.click(firstCb);
      fireEvent.click(screen.getByRole('button', { name: 'Export' }));
      expect(exportSpy).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));

      // Open margin shrink confirm dialog and confirm
      ctrl.openMarginShrinkConfirm(h.p1.id);
      rerender(
        <PagesOverlay
          engine={h.engine}
          notebookId={h.notebookId}
          widthClass="expanded"
          hand="right"
        />,
      );
      expect(screen.getByRole('alertdialog')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Turn off margin' }));
    } finally {
      await h.dispose();
    }
  });

  it('virtualises 100 pages, exposes aria-setsize/posinset, navigates with End/Home, and includes bookmark in card name (Ruling 3, Minor 14)', async () => {
    const h = await setupUiHarness();
    try {
      // Expand notebook to 100 pages total (harness starts with 2 pages)
      let prev = h.p2.id;
      for (let i = 3; i <= 100; i++) {
        const created = h.nb.pages.create({}, 'local');
        prev = created.id;
      }
      expect(h.nb.pages.list()).toHaveLength(100);
      expect(prev).toBeTruthy();

      // Bookmark page 2 with a label
      h.nb.pages.update(h.p2.id, { bookmarked: true, bookmarkLabel: 'Chapter 1' }, 'local');

      const ctrl = templatesControllerOf(h.engine);
      if (!ctrl) throw new Error('expected controller');
      ctrl.setNavigatorOpen(true);

      render(
        <PagesOverlay
          engine={h.engine}
          notebookId={h.notebookId}
          widthClass="expanded"
          hand="right"
        />,
      );

      const list = screen.getByRole('list', { name: 'Pages' });
      const mountedCards = list.querySelectorAll('[data-page-id]');
      // Virtualised: far fewer than 100 cards mounted at once
      expect(mountedCards.length).toBeGreaterThan(0);
      expect(mountedCards.length).toBeLessThan(30);

      const firstCard = mountedCards[0];
      expect(firstCard?.getAttribute('aria-setsize')).toBe('100');
      expect(firstCard?.getAttribute('aria-posinset')).toBe('1');

      // Card accessible name carries bookmark state & label (Minor 14)
      expect(screen.getByRole('button', { name: '2 of 100, bookmarked: Chapter 1' })).toBeTruthy();

      // Press End on first page button -> mounts & focuses page 100
      const p1Btn = screen.getByRole('button', { name: '1 of 100' });
      p1Btn.focus();
      fireEvent.keyDown(p1Btn, { key: 'End' });
      const p100Btn = await screen.findByRole('button', { name: '100 of 100' });
      expect(document.activeElement).toBe(p100Btn);

      // Press Home -> mounts & focuses page 1
      fireEvent.keyDown(p100Btn, { key: 'Home' });
      const backToP1 = await screen.findByRole('button', { name: '1 of 100' });
      expect(document.activeElement).toBe(backToP1);
    } finally {
      await h.dispose();
    }
  });

  // B7 (R5c): the per-page "Insert PDF…" row follows B7's `pdf.insertPages` action.
  it('shows Insert PDF… while pdf.insertPages is registered and enabled, and runs it with afterPageId', async () => {
    const h = await setupUiHarness();
    try {
      const ctrl = templatesControllerOf(h.engine);
      if (!ctrl) throw new Error('expected templates controller');
      ctrl.setNavigatorOpen(true);
      render(
        <PagesOverlay
          engine={h.engine}
          notebookId={h.notebookId}
          widthClass="expanded"
          hand="right"
        />,
      );
      const openPageMenu = (): void => {
        fireEvent.click(screen.getByRole('button', { name: 'Actions for page 1' }));
      };

      // Not registered: no row.
      openPageMenu();
      expect(screen.getByRole('menuitem', { name: 'Insert page after' })).toBeTruthy();
      expect(screen.queryByRole('menuitem', { name: 'Insert PDF…' })).toBeNull();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

      // Registered but disabled: still no row.
      let enabled = false;
      const run = vi.fn();
      const unregister = h.ctx.actions.register<{ readonly afterPageId?: string } | undefined>({
        id: 'pdf.insertPages',
        title: 'Insert PDF…',
        group: 'pages',
        enabled: () => enabled,
        run,
      });
      openPageMenu();
      expect(screen.queryByRole('menuitem', { name: 'Insert PDF…' })).toBeNull();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

      // Enabled: the row sits right after "Insert page after" and runs with this page as `afterPageId`.
      enabled = true;
      h.ctx.actions.changed();
      openPageMenu();
      const items = screen.getAllByRole('menuitem').map((item) => item.textContent);
      const after = items.findIndex((label) => label.includes('Insert page after'));
      expect(items[after + 1]).toContain('Insert PDF…');
      fireEvent.click(screen.getByRole('menuitem', { name: 'Insert PDF…' }));
      await waitFor(() => {
        expect(run).toHaveBeenCalledTimes(1);
      });
      expect(run.mock.calls[0]?.[1]).toEqual({ afterPageId: h.p1.id });

      // Unregistered: gone again.
      unregister();
      openPageMenu();
      expect(screen.queryByRole('menuitem', { name: 'Insert PDF…' })).toBeNull();
    } finally {
      await h.dispose();
    }
  });
});
