import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import type { Engine, EngineExtensionContext, HistoryMeta, ItemKind, PagesApi } from '@/engine';
import { TOOL, encodeStroke } from '@/ink';
import {
  DEFAULT_PAGE_SIZE,
  MAX_BOOKMARK_LABEL_LENGTH,
  createNotebookHistory,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  type PageAccessor,
} from '@/model';
import { runBlobGc } from '@/storage/blobGc';
import { createTestServices } from '@/test/services';
import {
  MAX_CUSTOM_TEMPLATE_BYTES,
  deleteCustomTemplate,
  getPdfTemplateImporter,
  importImageTemplate,
  registerPdfTemplateImporter,
  subscribePdfTemplateImporter,
  toCustomTemplateSpec,
} from './custom';
import { clearActiveEditorRuntime, setActiveTemplatesRuntime } from './editorRuntime';
import { createTemplatesExtensionFactory } from './extension';
import { getActiveTemplatesRuntime, getActiveThumbnailService } from './index';
import { install } from './fullInstall';
import { setActiveThumbnailService } from './runtime';
import type { ThumbnailService } from './thumbnails';
import {
  applyPaperAndTemplate,
  setBookmarkLabel,
  toggleBookmark,
  toggleRightMargin,
} from './operations';
import { getPageMarginGeometry } from './sizes';
import { templatesControllerOf, templatesStateOf } from './state';

function makeSampleStroke(x0: number, y0: number, x1: number, y1: number): Uint8Array {
  return encodeStroke({
    algorithmVersion: 1,
    tool: TOOL.ballpoint,
    style: { color: '#191820ff', width: 2, stabiliser: 20, dashed: false, nibAngle: 'auto' },
    samples: {
      x: new Float64Array([x0, x1]),
      y: new Float64Array([y0, y1]),
      t: new Float64Array([0, 16]),
    },
    createdAt: { ms: 1000, counter: 0 },
    pressureMode: 'none',
  });
}

async function setupHarness(options?: { readonly readOnly?: boolean }) {
  const { services, clock, frames } = await createTestServices();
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
    maxDepth: 50,
  });
  history.attach(nbDocId, nbDoc);
  const actions = services.actions;
  const items = services.items;
  const announcements: string[] = [];
  const errors: string[] = [];
  const scrolledTo: string[] = [];
  let currentId: string | null = p1.id;
  const pageListeners = new Set<() => void>();
  const enginePageListeners = new Set<() => void>();
  const statusListeners = new Set<() => void>();
  const openPageAccessors = new Map<string, PageAccessor>();

  nb.observe(() => {
    for (const cb of pageListeners) cb();
  });

  const engine = {
    mount: () => Promise.resolve(),
    destroy: () => Promise.resolve(),
    history,
    subscribe(topic: string, cb: () => void) {
      if (topic === 'status') {
        statusListeners.add(cb);
        return () => statusListeners.delete(cb);
      }
      if (topic === 'page') {
        enginePageListeners.add(cb);
        return () => enginePageListeners.delete(cb);
      }
      return () => undefined;
    },
    getSnapshot(topic: string) {
      if (topic === 'status') {
        return {
          mounted: true,
          readOnly: options?.readOnly === true,
          localEditCount: 0,
          decodeFailures: 0,
          pageUnavailable: false,
        };
      }
      if (topic === 'page') {
        const list = nb.pages.list();
        const idx = currentId ? list.findIndex((p) => p.id === currentId) : -1;
        return { index: idx, total: list.length, pageId: currentId };
      }
      return { zoom: 1, fitWidth: true, topPt: 0 };
    },
  } as unknown as Engine;

  const pages: PagesApi = {
    list: () => nb.pages.list(),
    record: (id) => nb.pages.get(id),
    indexOf: (id) => nb.pages.list().findIndex((p) => p.id === id),
    currentId: () => currentId,
    page: (id) => openPageAccessors.get(id) ?? null,
    notebook: () => nb,
    bounds: () => ({ x: 0, y: 0, w: DEFAULT_PAGE_SIZE.w, h: DEFAULT_PAGE_SIZE.h }),
    pageAt: (pt) =>
      pt.y > 500
        ? { pageId: p2.id, at: { x: 10, y: 10 } }
        : { pageId: p1.id, at: { x: 10, y: 10 } },
    scrollToPage: (id) => {
      currentId = id;
      scrolledTo.push(id);
      for (const cb of enginePageListeners) cb();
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
    actions,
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
    overlay: { element: {} as HTMLElement, request: () => undefined },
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
    items,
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
    announce: (msg) => announcements.push(msg),
  };

  const factory = createTemplatesExtensionFactory({
    docStore: services.docStore,
    device: services.device,
    onNotifyError: (key) => errors.push(key),
  });
  const ext = factory(ctx);

  const cleanup = async () => {
    ext.destroy();
    history.destroy();
    services.docStore.release(nbDocId);
    await services.dispose();
  };

  return {
    services,
    clock,
    frames,
    notebookId,
    nbDocId,
    nb,
    p1,
    p2,
    history,
    actions,
    items,
    engine,
    ctx,
    ext,
    announcements,
    errors,
    scrolledTo,
    openPageAccessors,
    setCurrentId(id: string | null) {
      currentId = id;
      for (const cb of enginePageListeners) cb();
    },
    emitPagesChange() {
      for (const cb of pageListeners) cb();
    },
    cleanup,
  };
}

describe('[PAGE-4] Custom templates, validation, D5 ordering & blobPins GC safety', () => {
  it('accepts <= 20 MiB and rejects 20 MiB + 1 B, invalid MIME, and undecodable files', async () => {
    const { services } = await createTestServices();
    try {
      const okFile = new Blob([new Uint8Array(16)], { type: 'image/png' });
      const resOk = await importImageTemplate(okFile, 'My Grid', {
        blobStore: services.blobStore,
        device: services.device,
        ids: services.ids,
        clock: services.clock,
        reencode: () =>
          Promise.resolve({
            blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }),
            mime: 'image/png' as const,
            naturalSize: { w: 800, h: 1000 },
          }),
      });
      expect(resOk.ok).toBe(true);
      if (resOk.ok) {
        expect(services.device.get('pages.customTemplates')).toHaveLength(1);
        expect(await services.blobStore.has(resOk.record.blob)).toBe(true);
      }

      // Exact boundary: 20,971,520 B passes, 20,971,521 B rejects
      const exactMax = { size: MAX_CUSTOM_TEMPLATE_BYTES, type: 'image/jpeg' } as Blob;
      const resMax = await importImageTemplate(exactMax, 'Max', {
        blobStore: services.blobStore,
        device: services.device,
        ids: services.ids,
        clock: services.clock,
        reencode: () =>
          Promise.resolve({
            blob: new Blob([new Uint8Array([9])], { type: 'image/jpeg' }),
            mime: 'image/jpeg' as const,
            naturalSize: { w: 100, h: 100 },
          }),
      });
      expect(resMax.ok).toBe(true);

      const overMax = { size: MAX_CUSTOM_TEMPLATE_BYTES + 1, type: 'image/jpeg' } as Blob;
      const resOver = await importImageTemplate(overMax, 'TooBig', {
        blobStore: services.blobStore,
        device: services.device,
        ids: services.ids,
        clock: services.clock,
      });
      expect(resOver).toEqual({ ok: false, errorKey: 'pages.customTemplateTooLarge' });

      const badMime = new Blob(['hello'], { type: 'text/plain' });
      const resMime = await importImageTemplate(badMime, 'Bad', {
        blobStore: services.blobStore,
        device: services.device,
        ids: services.ids,
        clock: services.clock,
      });
      expect(resMime).toEqual({ ok: false, errorKey: 'pages.customTemplateInvalidType' });

      const undecodable = new Blob([new Uint8Array([0, 1, 2])], { type: 'image/png' });
      const resDecode = await importImageTemplate(undecodable, 'Corrupt', {
        blobStore: services.blobStore,
        device: services.device,
        ids: services.ids,
        clock: services.clock,
        reencode: () => Promise.reject(new Error('corrupt image')),
      });
      expect(resDecode).toEqual({ ok: false, errorKey: 'pages.customTemplateInvalidType' });
    } finally {
      await services.dispose();
    }
  });

  it('keeps pinned picker blobs and page-referenced blobs safe from runBlobGc after picker deletion', async () => {
    const h = await setupHarness();
    try {
      const unsubPin = h.services.blobPins.register(() =>
        h.services.device.get('pages.customTemplates').map((r) => r.blob),
      );

      const res = await importImageTemplate(
        new Blob([new Uint8Array([5, 6, 7])], { type: 'image/png' }),
        'Pinned',
        {
          blobStore: h.services.blobStore,
          device: h.services.device,
          ids: h.services.ids,
          clock: h.services.clock,
          reencode: () =>
            Promise.resolve({
              blob: new Blob([new Uint8Array([5, 6, 7])], { type: 'image/png' }),
              mime: 'image/png' as const,
              naturalSize: { w: 400, h: 600 },
            }),
        },
      );
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      const runGcWithFrames = async () => {
        const timer = setInterval(() => {
          h.frames.flushAll();
        }, 5);
        try {
          await runBlobGc({
            store: h.services.store,
            docs: h.services.docStore,
            scheduler: h.services.scheduler,
            clock: h.services.clock,
            pinned: () => h.services.blobPins.collect(),
          });
        } finally {
          clearInterval(timer);
        }
      };

      // Advance clock beyond GC grace window and run GC while pinned only in picker
      h.clock.advance(48 * 60 * 60 * 1000);
      await runGcWithFrames();
      expect(await h.services.blobStore.has(res.record.blob)).toBe(true);

      // Apply to p1, then delete from picker: p1 still references it and GC keeps it
      applyPaperAndTemplate(h.ctx, {
        scope: 'current',
        pageId: h.p1.id,
        template: toCustomTemplateSpec(res.record),
      });
      await deleteCustomTemplate(res.record.id, h.services.device);
      expect(h.services.device.get('pages.customTemplates')).toHaveLength(0);
      expect(h.nb.asset(res.record.blob)).not.toBeNull();
      await h.services.docStore.flush();

      h.clock.advance(48 * 60 * 60 * 1000);
      await runGcWithFrames();
      expect(await h.services.blobStore.has(res.record.blob)).toBe(true);
      unsubPin();
    } finally {
      await h.cleanup();
    }
  });
});

describe('[PAGE-2][HIST-1] 12 actions, positional insert, duplicate, reorder & soft delete', () => {
  it('registers all 12 actions without Escape/Space and removes them on destroy', async () => {
    const h = await setupHarness();
    try {
      const expected = [
        'page.insertAfter',
        'page.insertBefore',
        'page.delete',
        'page.paperTemplate',
        'page.duplicate',
        'page.moveUp',
        'page.moveDown',
        'page.reorder',
        'page.goTo',
        'page.toggleBookmark',
        'page.navigatorToggle',
        'page.toggleRightMargin',
      ];
      for (const id of expected) {
        const act = h.actions.get(id);
        expect(act).toBeDefined();
        const keys = act?.shortcuts?.map((s) => s.key) ?? [];
        expect(keys).not.toContain('Escape');
        expect(keys).not.toContain(' ');
      }
      expect(templatesStateOf(h.engine)).not.toBeNull();
    } finally {
      await h.cleanup();
    }
    expect(templatesStateOf(h.engine)).toBeNull();
    expect(h.actions.get('page.insertAfter')).toBeUndefined();
  });

  it('inserts pages before/after using ctx.point via pages.pageAt and undoes in 1 step', async () => {
    const h = await setupHarness();
    try {
      await h.actions.invoke('page.insertAfter', {
        screen: 'editor',
        source: 'menu',
        point: { x: 100, y: 600 }, // hits p2
      });
      expect(h.nb.pages.list()).toHaveLength(3);
      expect(h.nb.pages.list()[1]?.id).toBe(h.p2.id);

      h.history.undo();
      expect(h.nb.pages.list()).toHaveLength(2);
    } finally {
      await h.cleanup();
    }
  });

  it('duplicates strokes with new ids and items via capture/prepareClone in 1 history.run, and aborts cleanly on rejection (N8)', async () => {
    const h = await setupHarness();
    try {
      const p1DocId = pageDocId(h.p1.id);
      const p1Doc = await h.services.docStore.open(p1DocId);
      const p1Acc = pageOf(p1Doc, h.services.model);
      p1Acc.ensureMeta({ pageId: h.p1.id, notebookId: h.notebookId }, 'local');
      p1Acc.setStroke('s-orig', makeSampleStroke(10, 10, 50, 50), 'local');
      p1Acc.createItem(
        {
          id: 'item-text',
          kind: 'text',
          frame: { x: 20, y: 20, w: 100, h: 40, rot: 0 },
          style: { color: '#191820' },
          autoWidth: false,
        },
        'local',
      );
      p1Acc.createItem(
        {
          id: 'item-unknown',
          kind: 'future-widget',
          frame: { x: 30, y: 80, w: 80, h: 30, rot: 0 },
          extra: { futureProp: 'preserved' },
        },
        'local',
      );

      const captureSpy = vi.fn(() => ({ captured: true }));
      const prepareSpy = vi.fn<NonNullable<ItemKind['prepareClone']>>((item, o) =>
        Promise.resolve({
          kind: 'text' as const,
          frame: { ...item.frame },
          style: { color: '#7151B8', fromPayload: o.payload },
          autoWidth: false,
        }),
      );
      const fakeTextKind: ItemKind = {
        kind: 'text',
        layer: 'dom',
        bounds: (item) => ({ x: item.frame.x, y: item.frame.y, w: item.frame.w, h: item.frame.h }),
        hitTest: () => false,
        transform: (item) => ({ frame: item.frame }),
        exportPart: () =>
          Promise.resolve({
            kind: 'text' as const,
            frame: { x: 0, y: 0, w: 1, h: 1, rot: 0 },
            runs: [],
          }),
        capture: captureSpy,
        prepareClone: prepareSpy,
      };
      h.items.register(fakeTextKind);

      await h.actions.invoke(
        'page.duplicate',
        { screen: 'editor', source: 'menu' },
        { pageIds: [h.p1.id] },
      );

      const listAfter = h.nb.pages.list();
      expect(listAfter).toHaveLength(3);
      expect(captureSpy).toHaveBeenCalledTimes(1);
      expect(prepareSpy).toHaveBeenCalledTimes(1);

      const copyEntry = listAfter[1];
      if (!copyEntry) throw new Error('expected duplicated page');
      const copyDocId = pageDocId(copyEntry.id);
      const copyDoc = await h.services.docStore.open(copyDocId);
      const copyAcc = pageOf(copyDoc, h.services.model);
      const copyStrokes = copyAcc.strokeIds();
      expect(copyStrokes).toHaveLength(1);
      expect(copyStrokes[0]).not.toBe('s-orig');
      const copyItems = copyAcc.items();
      expect(copyItems).toHaveLength(2);
      const unknownCopy = copyItems.find((i) => i.kind === 'future-widget');
      expect(unknownCopy?.unknownFields?.futureProp).toBe('preserved');

      // 1 Undo removes the duplicated page
      h.history.undo();
      expect(h.nb.pages.list()).toHaveLength(2);

      // Now test rejection: writes nothing and notifies pages.duplicateFailed
      prepareSpy.mockRejectedValueOnce(new Error('clone boom'));
      await h.actions.invoke(
        'page.duplicate',
        { screen: 'editor', source: 'menu' },
        { pageIds: [h.p1.id] },
      );
      expect(h.nb.pages.list()).toHaveLength(2);
      expect(h.errors).toContain('pages.duplicateFailed');

      h.services.docStore.release(copyDocId);
      h.services.docStore.release(p1DocId);
    } finally {
      await h.cleanup();
    }
  });

  it('reorders via moveUp/moveDown with announcements and soft-deletes with 1-step Undo restore (N7)', async () => {
    const h = await setupHarness();
    try {
      await h.actions.invoke(
        'page.moveDown',
        { screen: 'editor', source: 'menu' },
        { pageId: h.p1.id },
      );
      expect(h.nb.pages.list().map((p) => p.id)).toEqual([h.p2.id, h.p1.id]);
      expect(h.announcements.some((a) => a.includes('Moved page'))).toBe(true);

      await h.actions.invoke(
        'page.moveUp',
        { screen: 'editor', source: 'menu' },
        { pageId: h.p1.id },
      );
      expect(h.nb.pages.list().map((p) => p.id)).toEqual([h.p1.id, h.p2.id]);

      // Put a stroke on p2, soft-delete p2, then Undo in 1 step and verify stroke & page return
      const p2DocId = pageDocId(h.p2.id);
      const p2Doc = await h.services.docStore.open(p2DocId);
      const p2Acc = pageOf(p2Doc, h.services.model);
      p2Acc.ensureMeta({ pageId: h.p2.id, notebookId: h.notebookId }, 'local');
      p2Acc.setStroke('keep-me', makeSampleStroke(10, 10, 20, 20), 'local');

      await h.actions.invoke(
        'page.delete',
        { screen: 'editor', source: 'menu' },
        { pageIds: [h.p2.id] },
      );
      expect(h.nb.pages.list().map((p) => p.id)).toEqual([h.p1.id]);
      // Cannot delete the last remaining page
      await h.actions.invoke(
        'page.delete',
        { screen: 'editor', source: 'menu' },
        { pageIds: [h.p1.id] },
      );
      expect(h.nb.pages.list()).toHaveLength(1);

      h.history.undo();
      expect(h.nb.pages.list().map((p) => p.id)).toEqual([h.p1.id, h.p2.id]);
      expect(p2Acc.stroke('keep-me')).not.toBeNull();

      // Insert before, reorder to end, goTo by pageNumber, navigatorToggle with tab/gridManager, apply default scope
      await h.actions.invoke(
        'page.insertBefore',
        { screen: 'editor', source: 'menu' },
        { pageId: h.p1.id },
      );
      expect(h.nb.pages.list()).toHaveLength(3);
      await h.actions.invoke(
        'page.reorder',
        { screen: 'editor', source: 'gesture' },
        { pageId: h.p1.id, beforePageId: null },
      );
      await h.actions.invoke(
        'page.goTo',
        { screen: 'editor', source: 'menu' },
        { pageNumber: 2, recordReturn: true },
      );
      await h.actions.invoke(
        'page.navigatorToggle',
        { screen: 'editor', source: 'menu' },
        { tab: 'bookmarks', gridManager: true },
      );
      expect(templatesStateOf(h.engine)?.getSnapshot().gridOpen).toBe(true);
      expect(templatesStateOf(h.engine)?.getSnapshot().tab).toBe('bookmarks');

      applyPaperAndTemplate(h.ctx, {
        scope: 'default',
        paper: 'lavenderMist',
        template: { kind: 'dot', spacing: 'narrow' },
        size: { w: 612, h: 792 },
      });
      expect(h.nb.meta()?.defaults.size).toEqual({ w: 612, h: 792 });
      expect(h.services.prefs.accessor.get('defaults')).toBeNull();

      // PDF template importer seam registration & unsubscribe
      let pdfEvents = 0;
      const unsubSub = subscribePdfTemplateImporter(() => {
        pdfEvents++;
      });
      const unsubImp = registerPdfTemplateImporter(() =>
        Promise.resolve({ ok: false as const, errorKey: 'state.importError' }),
      );
      expect(getPdfTemplateImporter()).not.toBeNull();
      expect(pdfEvents).toBe(1);
      unsubImp();
      expect(getPdfTemplateImporter()).toBeNull();
      unsubSub();

      // Verify install(deps) wires backgrounds, extensions, blobPins, thumbnails and library seams
      const libReg = vi.fn(() => () => undefined);
      const thumbReg = vi.fn(() => () => undefined);
      const unsubInstall = install({
        backgrounds: h.services.backgrounds,
        extensions: h.services.extensions,
        blobPins: h.services.blobPins,
        store: h.services.store,
        docStore: h.services.docStore,
        blobStore: h.services.blobStore,
        model: h.services.model,
        prefs: h.services.prefs.accessor,
        device: h.services.device,
        scheduler: h.services.scheduler,
        clock: h.services.clock,
        ids: h.services.ids,
        bridge: h.services.bridge,
        createWorker: () => ({ terminate: () => undefined }) as unknown as Worker,
        registerLibraryTemplates: libReg,
        registerThumbnailProvider: thumbReg,
      });
      expect(libReg).toHaveBeenCalledTimes(1);
      expect(thumbReg).toHaveBeenCalledTimes(1);
      expect(getActiveThumbnailService()).not.toBeNull();
      expect(getActiveTemplatesRuntime().device).toBe(h.services.device);
      unsubInstall();
      expect(getActiveThumbnailService()).toBeNull();

      h.services.docStore.release(p2DocId);
    } finally {
      await h.cleanup();
    }
  });
});

describe('[PAGE-5][PAGE-6] Margin shrink warning & bookmark label lifecycle', () => {
  it('warns before shrinking right margin when strokes extend into margin and shrinks non-destructively', async () => {
    const h = await setupHarness();
    try {
      const ctrl = templatesControllerOf(h.engine);
      if (!ctrl) throw new Error('expected templates controller');
      const expanded = await toggleRightMargin(
        h.ctx,
        { docStore: h.services.docStore },
        ctrl,
        h.p1.id,
      );
      expect(expanded).toBe('expanded');
      const expandedPage = h.nb.pages.get(h.p1.id);
      if (!expandedPage) throw new Error('expected expanded page');
      expect(getPageMarginGeometry(expandedPage).active).toBe(true);
      expect(expandedPage.size.w).toBeCloseTo(DEFAULT_PAGE_SIZE.w * 1.5, 1);

      // Draw a stroke in the right margin area (x > DEFAULT_PAGE_SIZE.w)
      const p1DocId = pageDocId(h.p1.id);
      const p1Doc = await h.services.docStore.open(p1DocId);
      const p1Acc = pageOf(p1Doc, h.services.model);
      p1Acc.ensureMeta({ pageId: h.p1.id, notebookId: h.notebookId }, 'local');
      p1Acc.setStroke('margin-stroke', makeSampleStroke(650, 100, 700, 150), 'local');

      const shrinkCheck = await toggleRightMargin(
        h.ctx,
        { docStore: h.services.docStore },
        ctrl,
        h.p1.id,
      );
      expect(shrinkCheck).toBe('confirm-required');
      expect(ctrl.getSnapshot().marginShrinkConfirmPageId).toBe(h.p1.id);

      // Confirmed shrink is non-destructive: stroke stays in pg: doc
      const shrunk = await toggleRightMargin(
        h.ctx,
        { docStore: h.services.docStore },
        ctrl,
        h.p1.id,
        {
          force: true,
        },
      );
      expect(shrunk).toBe('shrunk');
      expect(h.nb.pages.get(h.p1.id)?.size.w).toBeCloseTo(DEFAULT_PAGE_SIZE.w, 1);
      expect(p1Acc.stroke('margin-stroke')).not.toBeNull();

      h.services.docStore.release(p1DocId);
    } finally {
      await h.cleanup();
    }
  });

  it('bookmarks with <= 120 UTF-16 label, clears label on un-bookmark (1 Undo restores both), and survives template change', async () => {
    const h = await setupHarness();
    try {
      const longLabel = 'x'.repeat(200);
      toggleBookmark(h.ctx, h.p1.id, longLabel);
      expect(h.nb.pages.get(h.p1.id)?.bookmarked).toBe(true);
      expect(h.nb.pages.get(h.p1.id)?.bookmarkLabel?.length).toBe(MAX_BOOKMARK_LABEL_LENGTH);

      setBookmarkLabel(h.ctx, h.p1.id, 'Chapter 1');
      expect(h.nb.pages.get(h.p1.id)?.bookmarkLabel).toBe('Chapter 1');

      // Template change does not wipe bookmarkLabel
      applyPaperAndTemplate(h.ctx, {
        scope: 'current',
        pageId: h.p1.id,
        template: { kind: 'grid', spacing: 'wide' },
      });
      expect(h.nb.pages.get(h.p1.id)?.bookmarkLabel).toBe('Chapter 1');

      // Un-bookmark clears bookmarkLabel in same history.run; 1 Undo restores both
      toggleBookmark(h.ctx, h.p1.id);
      expect(h.nb.pages.get(h.p1.id)?.bookmarked).toBe(false);
      expect(h.nb.pages.get(h.p1.id)?.bookmarkLabel).toBeUndefined();

      h.history.undo();
      expect(h.nb.pages.get(h.p1.id)?.bookmarked).toBe(true);
      expect(h.nb.pages.get(h.p1.id)?.bookmarkLabel).toBe('Chapter 1');
    } finally {
      await h.cleanup();
    }
  });
});

describe('D3: unknown item kinds and unknown fields preserved across page duplicate', () => {
  it('preserves unknown fields and unknown item kinds on duplicate', async () => {
    const h = await setupHarness();
    try {
      const p1DocId = pageDocId(h.p1.id);
      const p1Doc = await h.services.docStore.open(p1DocId);
      const p1Acc = pageOf(p1Doc, h.services.model);
      p1Acc.ensureMeta({ pageId: h.p1.id, notebookId: h.notebookId }, 'local');
      p1Acc.createItem(
        {
          id: 'u1',
          kind: 'alien-kind-v9',
          frame: { x: 1, y: 2, w: 30, h: 40, rot: 0 },
          extra: { version: 9, nested: { ok: true } },
        },
        'local',
      );
      await h.actions.invoke(
        'page.duplicate',
        { screen: 'editor', source: 'menu' },
        { pageIds: [h.p1.id] },
      );
      const copy = h.nb.pages.list()[1];
      if (!copy) throw new Error('expected duplicated page');
      const copyDocId = pageDocId(copy.id);
      const copyDoc = await h.services.docStore.open(copyDocId);
      const copied = pageOf(copyDoc, h.services.model).items()[0];
      expect(copied?.kind).toBe('alien-kind-v9');
      expect(copied?.unknownFields).toEqual({ version: 9, nested: { ok: true } });
      h.services.docStore.release(copyDocId);
      h.services.docStore.release(p1DocId);
    } finally {
      await h.cleanup();
    }
  });
});

describe('Ruling 1 (P8): page.moveUp / page.moveDown work on non-current target page', () => {
  it('moves p3 up while p1 is current, moves p1 down while p3 is current, and refuses at boundaries', async () => {
    const h = await setupHarness();
    try {
      const actCtx = { screen: 'editor', source: 'menu' } as const;
      // Add p3 after p2; currentId remains p1 (index 0)
      const p3 = h.nb.pages.create({ order: 'a2' }, 'local');
      expect(h.ctx.pages.currentId()).toBe(h.p1.id);
      expect(h.nb.pages.list().map((p) => p.id)).toEqual([h.p1.id, h.p2.id, p3.id]);

      // With > 1 page, both actions are enabled even when currentId is at index 0
      expect(h.actions.get('page.moveUp')?.enabled(actCtx)).toBe(true);
      expect(h.actions.get('page.moveDown')?.enabled(actCtx)).toBe(true);

      // Move p3 up while p1 is current
      await h.actions.invoke('page.moveUp', actCtx, { pageId: p3.id });
      expect(h.nb.pages.list().map((p) => p.id)).toEqual([h.p1.id, p3.id, h.p2.id]);

      // Boundary no-op: moving index-0 page up does nothing
      await h.actions.invoke('page.moveUp', actCtx, { pageId: h.p1.id });
      expect(h.nb.pages.list().map((p) => p.id)).toEqual([h.p1.id, p3.id, h.p2.id]);

      // Boundary no-op: moving last page down does nothing
      await h.actions.invoke('page.moveDown', actCtx, { pageId: h.p2.id });
      expect(h.nb.pages.list().map((p) => p.id)).toEqual([h.p1.id, p3.id, h.p2.id]);

      // Move p1 down explicitly
      await h.actions.invoke('page.moveDown', actCtx, { pageId: h.p1.id });
      expect(h.nb.pages.list().map((p) => p.id)).toEqual([p3.id, h.p1.id, h.p2.id]);

      // Single page: both disabled
      h.nb.pages.trash(h.p2.id, 'local');
      h.nb.pages.trash(p3.id, 'local');
      expect(h.actions.get('page.moveUp')?.enabled(actCtx)).toBe(false);
      expect(h.actions.get('page.moveDown')?.enabled(actCtx)).toBe(false);
    } finally {
      await h.cleanup();
    }
  });
});

describe('D4: read-only notebook blocks all mutating page actions', () => {
  it('disables all mutating page actions when status.readOnly is true', async () => {
    const h = await setupHarness({ readOnly: true });
    try {
      const actCtx = { screen: 'editor', source: 'menu' } as const;
      expect(h.actions.get('page.insertAfter')?.enabled(actCtx)).toBe(false);
      expect(h.actions.get('page.insertBefore')?.enabled(actCtx)).toBe(false);
      expect(h.actions.get('page.delete')?.enabled(actCtx)).toBe(false);
      expect(h.actions.get('page.duplicate')?.enabled(actCtx)).toBe(false);
      expect(h.actions.get('page.paperTemplate')?.enabled(actCtx)).toBe(false);
      expect(h.actions.get('page.toggleBookmark')?.enabled(actCtx)).toBe(false);
      expect(h.actions.get('page.toggleRightMargin')?.enabled(actCtx)).toBe(false);
      // Navigation remains enabled in read-only mode
      expect(h.actions.get('page.goTo')?.enabled(actCtx)).toBe(true);
      expect(h.actions.get('page.navigatorToggle')?.enabled(actCtx)).toBe(true);
    } finally {
      await h.cleanup();
    }
  });
});

describe('D5: custom template asset registered in nb.assets before PageEntry.template references it', () => {
  it('writes nb.assets entry before updating PageEntry.template', async () => {
    const h = await setupHarness();
    try {
      const order: string[] = [];
      const origRegister = h.nb.registerAsset.bind(h.nb);
      const origUpdate = h.nb.pages.update.bind(h.nb.pages);
      vi.spyOn(h.nb, 'registerAsset').mockImplementation((input, origin) => {
        order.push('registerAsset');
        return origRegister(input, origin);
      });
      vi.spyOn(h.nb.pages, 'update').mockImplementation((id, patch, origin) => {
        order.push('pages.update');
        return origUpdate(id, patch, origin);
      });

      applyPaperAndTemplate(h.ctx, {
        scope: 'current',
        pageId: h.p1.id,
        template: {
          kind: 'custom',
          customId: 'c1',
          name: 'Custom',
          blob: 'b'.repeat(64),
          mime: 'image/png',
          bytes: 123,
          sourceKind: 'image',
          naturalSize: { w: 500, h: 700 },
        },
      });
      expect(order).toEqual(['registerAsset', 'pages.update']);
    } finally {
      await h.cleanup();
    }
  });
});

describe('Ruling 4 (P9) & Nits 22-24: notebook defaults, surrogate-safe clamp, multi-duplicate order, split LWW margin', () => {
  it('P9: New page default writes nb.meta.defaults via setDefaults, leaves prefs.defaults untouched, and toast Undo restores previous defaults', async () => {
    const h = await setupHarness();
    const { setActiveTemplatesRuntime } = await import('./editorRuntime');
    const undoState: { run: (() => void) | null } = { run: null };
    setActiveTemplatesRuntime({
      device: h.services.device,
      blobStore: h.services.blobStore,
      ids: h.services.ids,
      clock: h.services.clock,
      onToast: (opts) => {
        if (opts.action) undoState.run = opts.action.run;
        return () => undefined;
      },
    });
    try {
      const prefsBefore = h.services.prefs.accessor.get('defaults');
      const applied = applyPaperAndTemplate(h.ctx, {
        scope: 'default',
        paper: 'ivory',
        template: { kind: 'grid', spacing: 'college', showMargin: false, lineTint: 'default' },
      });
      expect(applied).toBe(true);
      expect(h.services.prefs.accessor.get('defaults')).toEqual(prefsBefore);

      // Inserting a new page uses the updated notebook defaults
      await h.actions.invoke('page.insertAfter', { screen: 'editor', source: 'menu' });
      const created = h.nb.pages.list()[1];
      expect(created?.paper).toBe('ivory');
      const createdTpl = created?.template as { kind?: string } | undefined;
      expect(createdTpl?.kind).toBe('grid');

      // Toast Undo restores previous defaults
      expect(undoState.run).not.toBeNull();
      undoState.run?.();
      expect(h.nb.meta()?.defaults.paper).toBe('white');
      const restoredTpl = h.nb.meta()?.defaults.template as { kind?: string } | undefined;
      expect(restoredTpl?.kind).toBe('lined');
    } finally {
      await h.cleanup();
    }
  });

  it('Nit 22: clampBookmarkLabel never splits a UTF-16 surrogate pair at 120 units', async () => {
    const { clampBookmarkLabel } = await import('./operations');
    // 119 ASCII chars + 1 emoji (2 UTF-16 code units = 121 total) -> drops the emoji cleanly (119 units, no lone high surrogate)
    const raw = `${'a'.repeat(119)}😀`;
    const clamped = clampBookmarkLabel(raw);
    expect(clamped).toBe('a'.repeat(119));
    expect(clamped.length).toBe(119);
  });

  it('Nit 23: duplicating multiple selected pages places each copy immediately after its own source', async () => {
    const h = await setupHarness();
    try {
      const p3 = h.nb.pages.create({}, 'local');
      // Pages are [p1, p2, p3]; duplicate p1 and p3 -> [p1, copy(p1), p2, p3, copy(p3)]
      await h.actions.invoke(
        'page.duplicate',
        { screen: 'editor', source: 'menu' },
        { pageIds: [h.p1.id, p3.id] },
      );
      const ids = h.nb.pages.list().map((p) => p.id);
      expect(ids).toHaveLength(5);
      expect(ids[0]).toBe(h.p1.id);
      expect(ids[2]).toBe(h.p2.id);
      expect(ids[3]).toBe(p3.id);
    } finally {
      await h.cleanup();
    }
  });

  it('Nit 24: expanding right margin on split LWW state reuses finite baseWidthPt instead of widening 2.25x', async () => {
    const h = await setupHarness();
    try {
      // Simulate split LWW: template has baseWidthPt=600 & marginRight50=true, but size.w=800 (fails 0.5pt guard)
      h.nb.pages.update(
        h.p1.id,
        {
          size: { w: 800, h: 841.89 },
          template: { kind: 'lined', baseWidthPt: 600, marginRight50: true },
        },
        'local',
      );
      const ctrl = templatesControllerOf(h.engine);
      if (!ctrl) throw new Error('expected controller');
      await toggleRightMargin(h.ctx, { docStore: h.services.docStore }, ctrl, h.p1.id);
      const updated = h.nb.pages.get(h.p1.id);
      expect(updated?.size.w).toBe(900); // 600 * 1.5, NOT 800 * 1.5 = 1200
    } finally {
      await h.cleanup();
    }
  });

  it('Nit 27: importImageTemplate accepts empty file.type via PNG magic-byte sniffing', async () => {
    const h = await setupHarness();
    try {
      const pngMagic = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const emptyTypeBlob = new Blob([pngMagic], { type: '' });
      const res = await importImageTemplate(emptyTypeBlob, 'Sniffed PNG', {
        blobStore: h.services.blobStore,
        device: h.services.device,
        ids: h.services.ids,
        clock: h.services.clock,
        reencode: () =>
          Promise.resolve({
            blob: new Blob([pngMagic], { type: 'image/png' }),
            mime: 'image/png',
            naturalSize: { w: 100, h: 100 },
          }),
      });
      expect(res.ok).toBe(true);
    } finally {
      await h.cleanup();
    }
  });

  it('Minor 8: Back pill clears after jump target is reached and page subsequently changes another way', async () => {
    const h = await setupHarness();
    try {
      const p3 = h.nb.pages.create({}, 'local');
      // Jump from p1 to p2 with recordReturn
      await h.actions.invoke(
        'page.goTo',
        { screen: 'editor', source: 'menu' },
        { pageId: h.p2.id, recordReturn: true },
      );
      expect(templatesStateOf(h.engine)?.getSnapshot().returnTarget?.pageId).toBe(h.p1.id);

      // Navigate manually to p3 -> Back pill clears
      h.ctx.pages.scrollToPage(p3.id);
      expect(templatesStateOf(h.engine)?.getSnapshot().returnTarget).toBeNull();
    } finally {
      await h.cleanup();
    }
  });

  it('Minor 15: runBlobGc keeps custom template blob referenced by a closed notebook', async () => {
    const h = await setupHarness();
    try {
      const bytes = new Uint8Array([1, 2, 3, 4]);
      const sha = await h.services.blobStore.put(
        new Blob([bytes], { type: 'image/png' }),
        'image/png',
      );
      applyPaperAndTemplate(h.ctx, {
        scope: 'current',
        pageId: h.p1.id,
        template: {
          kind: 'custom',
          customId: 'c-closed',
          name: 'Closed',
          blob: sha,
          mime: 'image/png',
          bytes: bytes.byteLength,
          sourceKind: 'image',
          naturalSize: { w: 400, h: 600 },
        },
      });
      // Register notebook in lib so blob GC scans it while closed
      h.services.library.accessor.create(
        { id: h.notebookId, title: 'Closed NB', folder: null, cover: { kind: 'page1' } },
        'local',
      );
      // Flush and close notebook doc completely
      await h.services.docStore.flush();
      h.services.docStore.release(notebookDocId(h.notebookId));

      // Advance clock > 24h past grace window and run GC with notebook closed
      h.clock.advance(25 * 60 * 60 * 1000);
      const timer = setInterval(() => {
        h.frames.flushAll();
      }, 5);
      try {
        await runBlobGc({
          store: h.services.store,
          docs: h.services.docStore,
          scheduler: h.services.scheduler,
          clock: h.clock,
          pinned: () => h.services.blobPins.collect(),
        });
      } finally {
        clearInterval(timer);
      }
      expect(await h.services.blobStore.has(sha)).toBe(true);

      // Re-open so h.cleanup() releases cleanly
      await h.services.docStore.open(notebookDocId(h.notebookId));
    } finally {
      await h.cleanup();
    }
  });

  it('page.moveDown moves p1 down even while the last page p3 is current (Ruling 8 #1)', async () => {
    const h = await setupHarness();
    try {
      const p3 = h.nb.pages.create({ order: 'a2' }, 'local');
      h.setCurrentId(p3.id);
      expect(h.ctx.pages.currentId()).toBe(p3.id);

      const moveDown = h.actions.get('page.moveDown');
      expect(moveDown).toBeDefined();
      expect(moveDown?.enabled({ screen: 'editor', source: 'menu' })).toBe(true);

      await h.actions.invoke(
        'page.moveDown',
        { screen: 'editor', source: 'menu' },
        { pageId: h.p1.id },
      );

      expect(h.nb.pages.list().map((p) => p.id)).toEqual([h.p2.id, h.p1.id, p3.id]);
    } finally {
      await h.cleanup();
    }
  });

  it('syncFreshness calls invalidatePage on metadata fingerprint change and open PageAccessor stroke update (Ruling 7)', async () => {
    const h = await setupHarness();
    const invalidated: string[] = [];
    const fakeThumbs = {
      invalidatePage: (page: { readonly id: string }) => {
        invalidated.push(page.id);
      },
    } as unknown as ThumbnailService;
    setActiveThumbnailService(fakeThumbs);
    try {
      // 1. Metadata fingerprint change (paper/template/size)
      applyPaperAndTemplate(h.ctx, {
        scope: 'current',
        pageId: h.p1.id,
        paper: 'ivory',
      });
      expect(invalidated).toContain(h.p1.id);

      // 2. Open PageAccessor mutation (stroke added on p1)
      invalidated.length = 0;
      const p1DocId = pageDocId(h.p1.id);
      const p1Doc = await h.services.docStore.open(p1DocId);
      try {
        const accessor = pageOf(p1Doc, h.services.model);
        accessor.ensureMeta({ pageId: h.p1.id, notebookId: h.notebookId }, 'local');
        h.openPageAccessors.set(h.p1.id, accessor);
        h.emitPagesChange();

        accessor.setStroke('s-fresh', new Uint8Array([1, 2, 3]), 'local');
        expect(invalidated).toContain(h.p1.id);
      } finally {
        h.openPageAccessors.delete(h.p1.id);
        h.services.docStore.release(p1DocId);
      }
    } finally {
      setActiveThumbnailService(null);
      await h.cleanup();
    }
  });

  it('dismisses default-changed toast on extension destroy and guards Undo callback (Nit R10)', async () => {
    const h = await setupHarness();
    let dismissed = 0;
    let undoFn: (() => void) | null = null;
    setActiveTemplatesRuntime({
      device: h.services.device,
      blobStore: h.services.blobStore,
      ids: h.services.ids,
      clock: h.clock,
      onToast: (opts) => {
        undoFn = opts.action?.run ?? null;
        return () => {
          dismissed += 1;
        };
      },
    });
    try {
      applyPaperAndTemplate(h.ctx, {
        scope: 'default',
        paper: 'ivory',
      });
      expect(dismissed).toBe(0);
      expect(undoFn).not.toBeNull();
      // Destroy extension -> toast must be dismissed
      h.ext.destroy();
      expect(dismissed).toBe(1);
    } finally {
      clearActiveEditorRuntime({
        device: h.services.device,
        blobStore: h.services.blobStore,
        ids: h.services.ids,
        clock: h.clock,
      });
      await h.cleanup();
    }
  });
});

describe('fast-check: undo o redo identity on page operations', () => {
  it('preserves page list identity across undo then redo', async () => {
    const h = await setupHarness();
    try {
      await fc.assert(
        fc.asyncProperty(
          fc.array(
            fc.constantFrom<'insert' | 'bookmark' | 'paper'>('insert', 'bookmark', 'paper'),
            {
              minLength: 1,
              maxLength: 5,
            },
          ),
          async (ops) => {
            for (const op of ops) {
              if (op === 'insert') {
                await h.actions.invoke('page.insertAfter', { screen: 'editor', source: 'menu' });
              } else if (op === 'bookmark') {
                toggleBookmark(h.ctx, h.p1.id);
              } else {
                applyPaperAndTemplate(h.ctx, {
                  scope: 'current',
                  pageId: h.p1.id,
                  paper: 'ivory',
                });
              }
            }
            const beforeUndo = h.nb.pages
              .list()
              .map((p) => `${p.id}:${p.paper}:${String(p.bookmarked)}`);
            h.history.undo();
            h.history.redo();
            const afterRedo = h.nb.pages
              .list()
              .map((p) => `${p.id}:${p.paper}:${String(p.bookmarked)}`);
            expect(afterRedo).toEqual(beforeUndo);
          },
        ),
        { numRuns: 15 },
      );
    } finally {
      await h.cleanup();
    }
  });
});
